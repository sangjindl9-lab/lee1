// 결제·복구 통합 시험(T04·T05·T10 일부). 실제 PostgreSQL·Redis 와 모의 결제사(우리 DB 와 독립된 상태 보관)를 쓴다.
// 실행: pnpm test:int  (pnpm services:up 필요, 테스트 DB kdna_test 를 매번 비우고 마이그레이션한다)
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.DATABASE_URL = (process.env.DATABASE_URL ?? 'postgresql://kdna:kdna@127.0.0.1:54329/kdna').replace(/\/kdna$/, '/kdna_test');
process.env.APP_MODE = 'local';
process.env.PAYMENT_PROVIDERS = 'mock';

const { closeDb, db, eq, sql, t } = await import('@kdna/db');
const core = await import('./index');
type Mock = ReturnType<typeof import('@kdna/payments').createMockProvider>;
const mock = () => core.paymentProviders().get('mock') as Mock;

let seq = 0;
async function newPaidableOrder() {
  const email = `int-${Date.now()}-${seq++}@example.test`;
  const { session } = await core.createGuestSession(email, 'en', null);
  const order = await core.createOrder({ session, productId: 'kname', locale: 'en', input: { kname: { originalName: 'Emma Wilson', themes: ['wisdom'] } }, consents: [{ kind: 'terms', version: 't' }] });
  const { attemptId, start } = await core.startPayment(order.id, 'mock', session);
  return { email, session, order, attemptId, start };
}
/** 결제창에서 승인까지(카드 인증 완료) 하고, 브라우저가 들고 돌아올 쿼리 값을 돌려준다. */
async function authorize(orderNo: string) {
  const { redirectUrl } = await mock().authorize(orderNo, true);
  return Object.fromEntries(new URL(redirectUrl).searchParams);
}
async function counts(orderId: string) {
  const r = await db().execute<{ ents: number; jobs: number; fulfill: number; mails: number; status: string }>(sql`select
    (select count(*) from entitlements where order_id = ${orderId})::int as ents,
    (select count(*) from generation_jobs j join entitlements e on e.id = j.entitlement_id where e.order_id = ${orderId})::int as jobs,
    (select count(*) from outbox_events o where o.topic = 'fulfill' and o.payload->>'jobId' in (select j.id::text from generation_jobs j join entitlements e on e.id = j.entitlement_id where e.order_id = ${orderId}))::int as fulfill,
    (select count(*) from outbox_events o where o.topic = 'email.order_paid' and o.payload->>'orderId' = ${orderId})::int as mails,
    (select status::text from orders where id = ${orderId}) as status`);
  return r.rows[0]!;
}
const attemptStatus = async (id: string) => (await db().select().from(t.paymentAttempts).where(eq(t.paymentAttempts.id, id)))[0]!.status;
function webhookBody(orderNo: string, paymentKey: string, eventId: string) {
  const body = JSON.stringify({ eventId, eventType: 'PAYMENT_STATUS_CHANGED', orderId: orderNo, paymentKey });
  return { body, headers: { 'x-mock-signature': mock().signWebhook(body) } };
}

beforeAll(() => {
  const opts = { cwd: new URL('../../db', import.meta.url).pathname, env: process.env, stdio: 'pipe' as const };
  execFileSync('npx', ['tsx', 'src/reset.ts'], opts);
  execFileSync('npx', ['tsx', 'src/migrate.ts'], opts);
  execFileSync('npx', ['tsx', 'src/seed.ts'], opts);
}, 120_000);
afterAll(async () => { await closeDb(); core.redis().disconnect(); });

describe('T04 결제 이벤트 중복·순서 역전·유실', () => {
  it('정상: 리다이렉트 복귀 → 승인 → 이용권 1건', async () => {
    const o = await newPaidableOrder();
    expect((await counts(o.order.id)).ents).toBe(0); // 결제 전 유료 데이터 0건
    const q = await authorize(o.order.publicNo);
    expect(await core.handlePaymentReturn('mock', o.order.publicNo, q)).toBe('paid');
    expect(await counts(o.order.id)).toEqual({ ents: 1, jobs: 1, fulfill: 1, mails: 1, status: 'PAID' });
  });

  it('같은 결제 이벤트 10회(웹훅 중복 + 리다이렉트 반복 + 동시 호출): 이용권 1건', async () => {
    const o = await newPaidableOrder();
    const q = await authorize(o.order.publicNo);
    const w = webhookBody(o.order.publicNo, q.paymentKey!, 'evt-dup-1');
    const results = await Promise.all([
      ...Array.from({ length: 5 }, () => core.handleWebhook('mock', w.headers, w.body)),
      ...Array.from({ length: 5 }, () => core.handlePaymentReturn('mock', o.order.publicNo, q)),
    ]);
    expect(results.filter((r) => r === 'processed').length).toBe(1); // 같은 이벤트 ID 는 한 번만 처리
    expect(results.filter((r) => r === 'duplicate').length).toBe(4);
    for (let i = 0; i < 3; i++) await core.handleWebhook('mock', w.headers, w.body);
    await core.reconcilePayments(0);
    expect(await counts(o.order.id)).toEqual({ ents: 1, jobs: 1, fulfill: 1, mails: 1, status: 'PAID' });
  });

  it('웹훅 선도착(리다이렉트보다 먼저): 웹훅이 조회·승인까지 진행, 뒤늦은 리다이렉트는 이미 결제됨', async () => {
    const o = await newPaidableOrder();
    const q = await authorize(o.order.publicNo);
    const w = webhookBody(o.order.publicNo, q.paymentKey!, 'evt-first-1');
    expect(await core.handleWebhook('mock', w.headers, w.body)).toBe('processed');
    expect((await counts(o.order.id)).status).toBe('PAID');
    expect(await core.handlePaymentReturn('mock', o.order.publicNo, q)).toBe('already_paid');
    expect((await counts(o.order.id)).ents).toBe(1);
  });

  it('리다이렉트 누락(브라우저 종료): 대조 작업이 PG 조회로 복구', async () => {
    const o = await newPaidableOrder();
    await authorize(o.order.publicNo); // 카드 인증만 끝나고 브라우저가 닫힘
    expect((await counts(o.order.id)).status).toBe('PENDING_PAYMENT');
    const r = await core.reconcilePayments(0);
    expect(r.settled).toBe(1);
    expect(await counts(o.order.id)).toEqual({ ents: 1, jobs: 1, fulfill: 1, mails: 1, status: 'PAID' });
  });

  it('승인 타임아웃(PG 는 승인, 응답 유실): 확인 중 상태로 남고 재청구를 막으며 조회로 복구', async () => {
    const o = await newPaidableOrder();
    await mock().setScenario(o.order.publicNo, 'confirm_timeout');
    const q = await authorize(o.order.publicNo);
    expect(await core.handlePaymentReturn('mock', o.order.publicNo, q)).toBe('verifying');
    expect(await attemptStatus(o.attemptId)).toBe('CONFIRMING');
    expect((await counts(o.order.id)).ents).toBe(0); // 확인 전에는 지급하지 않는다
    await expect(core.startPayment(o.order.id, 'mock', o.session)).rejects.toMatchObject({ code: 'verifying' }); // 확인 전 재청구 금지
    await mock().setScenario(o.order.publicNo, 'ok');
    expect(await core.syncAttempt(o.attemptId)).toBe('paid');
    expect(await core.syncAttempt(o.attemptId)).toBe('already_paid');
    expect((await mock().peek(o.order.publicNo))!.confirmKeys).toHaveLength(1); // PG 승인 요청은 한 번
    expect(await counts(o.order.id)).toEqual({ ents: 1, jobs: 1, fulfill: 1, mails: 1, status: 'PAID' });
  });

  it('승인 타임아웃(실제로도 미승인): 지급하지 않고, 다시 확인하면 그때 한 번만 승인', async () => {
    const o = await newPaidableOrder();
    await mock().setScenario(o.order.publicNo, 'confirm_timeout_not_approved');
    const q = await authorize(o.order.publicNo);
    expect(await core.handlePaymentReturn('mock', o.order.publicNo, q)).toBe('verifying');
    expect((await counts(o.order.id)).ents).toBe(0);
    await mock().setScenario(o.order.publicNo, 'ok');
    expect(await core.syncAttempt(o.attemptId)).toBe('paid');
    expect((await counts(o.order.id)).ents).toBe(1);
  });

  it('outbox 중계는 다시 돌아도 큐 작업을 중복으로 만들지 않는다(워커 재시작)', async () => {
    const o = await newPaidableOrder();
    const q = await authorize(o.order.publicNo);
    await core.handlePaymentReturn('mock', o.order.publicNo, q);
    const [job] = await db().select({ id: t.generationJobs.id }).from(t.generationJobs).innerJoin(t.entitlements, eq(t.entitlements.id, t.generationJobs.entitlementId)).where(eq(t.entitlements.orderId, o.order.id));
    await core.fulfillQueue().pause();
    try {
      await core.enqueueFulfill(job!.id);
      await core.enqueueFulfill(job!.id); // 중계 도중 죽었다가 다시 실행된 경우
      await db().update(t.outboxEvents).set({ dispatchedAt: null }).where(eq(t.outboxEvents.dedupeKey, `fulfill:${job!.id}`));
      await core.relayOutbox();
      const queued = (await core.fulfillQueue().getJobs(['waiting', 'prioritized', 'delayed', 'active'])).filter((j) => j.data.jobId === job!.id);
      expect(queued).toHaveLength(1);
      await queued[0]!.remove();
    } finally {
      await core.fulfillQueue().resume();
    }
  });
});

describe('T05 불일치·취소·인증 실패 시 유료 작업 0건', () => {
  for (const scenario of ['tamper_amount', 'tamper_currency', 'tamper_merchant', 'tamper_order'] as const) {
    it(`PG 가 알려준 ${scenario.replace('tamper_', '')} 가 주문과 다르면 지급하지 않고 그 승인을 취소한다`, async () => {
      const o = await newPaidableOrder();
      await mock().setScenario(o.order.publicNo, scenario);
      const q = await authorize(o.order.publicNo);
      expect(await core.handlePaymentReturn('mock', o.order.publicNo, q)).toBe('mismatch');
      expect(await attemptStatus(o.attemptId)).toBe('MISMATCH');
      expect(await counts(o.order.id)).toEqual({ ents: 0, jobs: 0, fulfill: 0, mails: 0, status: 'PENDING_PAYMENT' });
      // 실제로 승인된 돈은 자동 취소되고 감사기록이 남는다. 다시 불러도 취소는 한 번.
      await core.handlePaymentReturn('mock', o.order.publicNo, q);
      const refunds = await db().select().from(t.refunds).where(eq(t.refunds.orderId, o.order.id));
      expect(refunds).toHaveLength(1);
      expect(refunds[0]!.status).toBe('CONFIRMED');
      expect((await mock().peek(o.order.publicNo))!.refunds).toHaveLength(1);
    });
  }

  it('돌아온 주소의 금액을 바꿔치기하면 승인 요청 자체를 하지 않는다', async () => {
    const o = await newPaidableOrder();
    const q = await authorize(o.order.publicNo);
    expect(await core.handlePaymentReturn('mock', o.order.publicNo, { ...q, amount: '1' })).toBe('mismatch');
    expect((await mock().peek(o.order.publicNo))!.confirmKeys).toHaveLength(0);
    expect((await counts(o.order.id)).ents).toBe(0);
  });

  it('성공 주소만 꾸며서 열어도(결제 없이) 지급되지 않는다', async () => {
    const o = await newPaidableOrder();
    expect(await core.handlePaymentReturn('mock', o.order.publicNo, { paymentKey: 'forged', orderId: o.order.publicNo, amount: '699' })).toBe('failed');
    expect(await counts(o.order.id)).toEqual({ ents: 0, jobs: 0, fulfill: 0, mails: 0, status: 'PENDING_PAYMENT' });
  });

  it('카드 거절·사용자 취소: 유료 작업 0건', async () => {
    const o = await newPaidableOrder();
    await mock().setScenario(o.order.publicNo, 'decline');
    await mock().authorize(o.order.publicNo, true);
    await core.syncAttempt(o.attemptId);
    expect(await attemptStatus(o.attemptId)).toBe('FAILED');
    expect((await counts(o.order.id)).ents).toBe(0);
  });

  it('서명이 틀린 웹훅은 무시한다', async () => {
    const o = await newPaidableOrder();
    const q = await authorize(o.order.publicNo);
    const w = webhookBody(o.order.publicNo, q.paymentKey!, 'evt-bad-sig');
    expect(await core.handleWebhook('mock', { 'x-mock-signature': 'deadbeef' }, w.body)).toBe('ignored_invalid');
    expect(await core.handleWebhook('mock', {}, w.body)).toBe('ignored_invalid');
    expect((await counts(o.order.id)).status).toBe('PENDING_PAYMENT');
  });

  it('미결제 주문의 생성 작업은 실행되지 않는다', async () => {
    const o = await newPaidableOrder();
    const [ent] = await db().insert(t.entitlements).values({ orderId: o.order.id, grantKey: `forged:${o.order.id}`, serviceCode: 'kname', input: { originalName: 'X' } }).returning();
    const [job] = await db().insert(t.generationJobs).values({ entitlementId: ent!.id, serviceCode: 'kname' }).returning();
    expect(await core.runFulfillJob(job!.id)).toBe('canceled');
    expect((await db().select().from(t.aiCalls).where(eq(t.aiCalls.jobId, job!.id)))).toHaveLength(0);
  });

  it('잠긴 상품은 운영에서 주문할 수 없고, 구독은 테스트 모드에서도 주문할 수 없다', async () => {
    const { session } = await core.createGuestSession(`lock-${Date.now()}@example.test`, 'en', null);
    for (const p of (await core.listProducts()).filter((x) => x.lockReason)) expect(core.canTestLocked(p, 'production')).toBe(false);
    for (const productId of ['sub_plus', 'sub_premium', 'sub_vip']) {
      await expect(core.createOrder({ session, productId, locale: 'en', input: {}, consents: [] })).rejects.toMatchObject({ code: 'sales_locked' });
    }
  });
});

describe('T10 접근 통제·운영 차단', () => {
  it('타인의 주문은 존재 여부도 알려주지 않는다', async () => {
    const a = await newPaidableOrder();
    const { session: other } = await core.createGuestSession(`other-${Date.now()}@example.test`, 'en', null);
    await expect(core.getOrderForSession(a.order.publicNo, other)).rejects.toMatchObject({ code: 'not_found' });
    await expect(core.getOrderForSession(a.order.publicNo, null)).rejects.toMatchObject({ code: 'not_found' });
    await expect(core.startPayment(a.order.id, 'mock', other)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('OTP 는 한 번만 쓸 수 있고, 틀린 코드는 5번까지만 받는다', async () => {
    const email = `otp-${Date.now()}@example.test`;
    const { randomUUID } = await import('node:crypto');
    const mk = async (code: string) => {
      const id = randomUUID();
      await db().insert(t.authTokens).values({ id, purpose: 'EMAIL_OTP', email, tokenHash: core.hashToken(`otp:${id}:${code}`), expiresAt: new Date(Date.now() + 600_000) });
    };
    await mk('123456');
    await expect(core.verifyEmailOtp(email, '000000', 'en', null)).rejects.toMatchObject({ code: 'invalid_code' });
    expect((await core.verifyEmailOtp(email, '123456', 'en', null)).session.email).toBe(email);
    await expect(core.verifyEmailOtp(email, '123456', 'en', null)).rejects.toMatchObject({ code: 'invalid_code' }); // 재사용 차단
    await mk('654321');
    for (let i = 0; i < 5; i++) await expect(core.verifyEmailOtp(email, '111111', 'en', null)).rejects.toMatchObject({ code: 'invalid_code' });
    await expect(core.verifyEmailOtp(email, '654321', 'en', null)).rejects.toMatchObject({ code: 'too_many_attempts' });
  });

  it('만료된 재열람 링크와 무효화된 링크는 거부한다', async () => {
    const a = await newPaidableOrder();
    const live = await core.issueResultAccessToken(a.order.id, a.email);
    expect((await core.redeemResultAccessToken(live.token, 'en', null))?.orderId).toBe(a.order.id);
    await db().update(t.authTokens).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(t.authTokens.tokenHash, core.hashToken(`access:${live.token}`)));
    expect(await core.redeemResultAccessToken(live.token, 'en', null)).toBeNull();
    const second = await core.issueResultAccessToken(a.order.id, a.email);
    await core.invalidateAccessTokens(a.order.id);
    expect(await core.redeemResultAccessToken(second.token, 'en', null)).toBeNull();
    expect(await core.redeemResultAccessToken('not-a-token', 'en', null)).toBeNull();
  });

  it('운영 모드는 모의 결제·로컬 대역이 하나라도 있으면 시작을 거부한다', () => {
    const base = { APP_MODE: 'production' as const, APP_URL: 'https://koreadna.example', SMTP_HOST: 'smtp.provider.example', S3_ACCESS_KEY_ID: 'AKIA', MAILDEV_API: '' };
    expect(core.productionViolations({ ...base, providers: ['toss'], AI_TEXT_PROVIDER: 'anthropic' })).toEqual([]);
    expect(core.productionViolations({ ...base, providers: ['toss', 'mock'], AI_TEXT_PROVIDER: 'anthropic' }).length).toBe(1);
    expect(core.productionViolations({ ...base, providers: ['toss'], AI_TEXT_PROVIDER: 'template' }).length).toBe(1);
    expect(core.productionViolations({ ...base, providers: [], AI_TEXT_PROVIDER: 'anthropic' }).length).toBe(1);
    expect(core.productionViolations({ ...base, providers: ['toss'], AI_TEXT_PROVIDER: 'anthropic', SMTP_HOST: '127.0.0.1' }).length).toBe(1);
    const saved = { ...process.env };
    try {
      Object.assign(process.env, { APP_MODE: 'production', PAYMENT_PROVIDERS: 'mock' });
      core.resetEnvCache();
      expect(() => core.env()).toThrow(/운영 모드에서 시작할 수 없습니다/);
    } finally {
      process.env.APP_MODE = saved.APP_MODE; process.env.PAYMENT_PROVIDERS = saved.PAYMENT_PROVIDERS;
      core.resetEnvCache();
    }
  });
});
