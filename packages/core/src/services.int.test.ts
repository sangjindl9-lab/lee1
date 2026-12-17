// 서비스·묶음·환불·관리자 통합 시험(T03·T06·T07·T10 일부). 실제 PostgreSQL(kdna_test)·Redis 와 모의 결제사를 쓴다.
// PDF 는 실행 중인 웹 서버가 필요하므로 여기서는 PDF 직전까지(계산·해설·검증)만 확인한다. 끝까지 가는 경로는 fulfill.int.test 와 E2E 가 본다.
import { hash } from '@node-rs/argon2';
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.DATABASE_URL = (process.env.DATABASE_URL ?? 'postgresql://kdna:kdna@127.0.0.1:54329/kdna').replace(/\/kdna$/, '/kdna_test');
process.env.APP_MODE = 'local';
process.env.PAYMENT_PROVIDERS = 'mock';

const { closeDb, db, eq, and, t } = await import('@kdna/db');
const core = await import('./index');
const { ServiceInputError } = await import('@kdna/engines/services');
type Mock = ReturnType<typeof import('@kdna/payments').createMockProvider>;
const mock = () => core.paymentProviders().get('mock') as Mock;

const INPUT: Record<string, Record<string, unknown>> = {
  kname: { originalName: 'Emma Wilson', themes: ['wisdom'] },
  ksaju: { calendar: 'solar', date: '1990-05-15', time: '14:30', timeZone: 'Asia/Seoul', sex: 'female', name: 'Emma' },
  klove: { relation: 'couple', calendar: 'solar', date: '1990-05-15', time: '14:30', timeZone: 'Asia/Seoul' },
  kdream: { text: 'I saw a dragon rising from clear water beside a mountain, and a magpie sang.', symbols: ['dragon'], mood: 'calm' },
  khistory: { name: 'Emma', q_morning: 'read', q_gift: 'words', q_trouble: 'plan', q_place: 'library', q_praise: 'fair', q_night: 'stars' },
  ktravel: { days: 3, cities: ['seoul', 'gyeongju'], pace: 'standard', interests: ['history', 'food'], transport: 'public', party: 2, budget: 'mid', diets: ['vegetarian'] },
};
const PARTNER = { calendar: 'solar', date: '1992-11-03', timeZone: 'Europe/Paris' };

let seq = 0;
async function paidOrder(productId: string, input: Record<string, unknown>, locale = 'en') {
  const email = `svc-${Date.now()}-${seq++}@example.test`;
  const { session } = await core.createGuestSession(email, locale, null);
  const order = await core.createOrder({ session, productId, locale, input, consents: [{ kind: 'terms', version: 't' }] });
  await core.startPayment(order.id, 'mock', session);
  const { redirectUrl } = await mock().authorize(order.publicNo, true);
  expect(await core.handlePaymentReturn('mock', order.publicNo, Object.fromEntries(new URL(redirectUrl).searchParams))).toBe('paid');
  return { email, session, order };
}
const ents = async (orderId: string) => db().select().from(t.entitlements).where(eq(t.entitlements.orderId, orderId)).orderBy(t.entitlements.grantKey);
const jobOf = async (entId: string) => (await db().select().from(t.generationJobs).where(eq(t.generationJobs.entitlementId, entId)))[0];
const orderRow = async (id: string) => (await db().select().from(t.orders).where(eq(t.orders.id, id)))[0]!;
const STOP = new Error('PDF 직전에서 멈춤(시험)');
/** 계산·해설·검증까지 실행하고 검증을 통과한 보고서를 돌려준다. */
async function runUntilPdf(jobId: string) {
  await expect(core.runFulfillJob(jobId, { before: (s) => { if (s === 'pdf') throw STOP; } })).rejects.toBe(STOP);
  const [job] = await db().select().from(t.generationJobs).where(eq(t.generationJobs.id, jobId));
  expect(job!.steps).toMatchObject({ compute: 'done', narrate: 'done', validate: 'done' });
  return core.Report.parse((job!.scratch as { report: unknown }).report);
}

beforeAll(() => {
  const opts = { cwd: new URL('../../db', import.meta.url).pathname, env: process.env, stdio: 'pipe' as const };
  execFileSync('npx', ['tsx', 'src/reset.ts'], opts);
  execFileSync('npx', ['tsx', 'src/migrate.ts'], opts);
  execFileSync('npx', ['tsx', 'src/seed.ts'], opts);
}, 120_000);
afterAll(async () => { await closeDb(); core.redis().disconnect(); });

describe('T10 판매 잠금', () => {
  it('잠긴 상품은 운영 모드에서 어떤 것도 주문할 수 없다', async () => {
    const locked = (await core.listProducts()).filter((p) => p.lockReason);
    expect(locked.length).toBeGreaterThan(10);
    for (const p of locked) expect(core.canTestLocked(p, 'production')).toBe(false);
  });

  it('구독 상품은 테스트 모드에서도 주문할 수 없다', async () => {
    const { session } = await core.createGuestSession(`lock-${Date.now()}@example.test`, 'en', null);
    for (const productId of ['sub_plus', 'sub_premium', 'sub_vip']) {
      await expect(core.createOrder({ session, productId, locale: 'en', input: {}, consents: [] })).rejects.toMatchObject({ code: 'sales_locked' });
    }
  });

  it('잠긴 서비스의 시험 주문은 모의 결제로만 결제할 수 있다', async () => {
    const { session } = await core.createGuestSession(`lock2-${Date.now()}@example.test`, 'en', null);
    const order = await core.createOrder({ session, productId: 'kdream', locale: 'en', input: { kdream: INPUT.kdream }, consents: [] });
    expect(((await orderRow(order.id)).snapshot as { testOrder: boolean }).testOrder).toBe(true);
    for (const provider of ['toss', 'paypal']) await expect(core.startPayment(order.id, provider, session)).rejects.toMatchObject({ code: 'sales_locked' });
  });

  it('지원하지 않는 입력은 결제 전에 막히고 주문이 만들어지지 않는다', async () => {
    const email = `bad-${Date.now()}@example.test`;
    const { session } = await core.createGuestSession(email, 'en', null);
    const bad = [
      { ...INPUT.ksaju, date: '1850-01-01' }, // 지원 범위 밖
      { ...INPUT.ksaju, date: '2024-03-10', time: '02:30', timeZone: 'America/New_York' }, // 서머타임으로 존재하지 않는 시각
      { ...INPUT.ksaju, calendar: 'lunar', leapMonth: true, date: '2024-05-10' }, // 없는 음력 날짜(2024년에는 윤달이 없다)
    ];
    for (const ksaju of bad) await expect(core.createOrder({ session, productId: 'ksaju_basic', locale: 'en', input: { ksaju }, consents: [] })).rejects.toBeInstanceOf(ServiceInputError);
    expect(await db().select().from(t.orders).where(eq(t.orders.email, email))).toHaveLength(0);
  });
});

describe('T07 서비스별 입력 → 결과', () => {
  for (const [productId, code] of [['ksaju_basic', 'ksaju'], ['ksaju_premium', 'ksaju'], ['kdream', 'kdream'], ['khistory', 'khistory'], ['ktravel', 'ktravel']] as const) {
    it(`${productId}: 결제 → 계산 → 해설 → 스키마·수치 검증 통과`, async () => {
      const o = await paidOrder(productId, { [code]: INPUT[code] });
      const [ent] = await ents(o.order.id);
      expect(ent).toMatchObject({ serviceCode: code, status: 'READY' });
      const report = await runUntilPdf((await jobOf(ent!.id))!.id);
      expect(report).toMatchObject({ service: code, locale: 'en', generatedBy: { isTestDouble: true } });
      expect(report.sections.length).toBeGreaterThanOrEqual(3);
      expect(report.disclaimer.length).toBeGreaterThan(20);
    });
  }

  it('사주: 보고서의 네 기둥이 엔진 계산값과 같다(해설이 계산값을 바꾸지 못한다)', async () => {
    const { computeSaju, pillarText } = await import('@kdna/engines/saju');
    const o = await paidOrder('ksaju_premium', { ksaju: INPUT.ksaju }, 'ko');
    const [ent] = await ents(o.order.id);
    const report = await runUntilPdf((await jobOf(ent!.id))!.id);
    const chart = computeSaju(ent!.input as never, (await orderRow(o.order.id)).paidAt!.toISOString().slice(0, 10));
    const pillars = report.sections.find((s) => s.kind === 'pillars');
    expect(pillars?.kind === 'pillars' && pillars.items.map((p) => p.han)).toEqual([chart.pillars.hour, chart.pillars.day, chart.pillars.month, chart.pillars.year].filter((p) => !!p).map((p) => pillarText(p!)));
    expect(report.locale).toBe('ko');
  });

  it('무료 미리보기는 DB 에 아무것도 만들지 않고 유료 구성보다 적다', async () => {
    const before = (await db().select().from(t.results)).length;
    const free = core.previewReport('ksaju', INPUT.ksaju, 'en');
    expect(core.Report.parse(free).generatedBy.provider).toBe('engine');
    expect((await db().select().from(t.results)).length).toBe(before);
    const o = await paidOrder('ksaju_premium', { ksaju: INPUT.ksaju });
    const full = await runUntilPdf((await jobOf((await ents(o.order.id))[0]!.id))!.id);
    expect(full.sections.length).toBeGreaterThan(free.sections.length);
    expect(() => core.previewReport('ktravel', INPUT.ktravel, 'en')).toThrow(); // 무료 미리보기가 없는 서비스
  });
});

describe('T03 묶음 상품과 결제 후 입력', () => {
  it('Starter: 구성품마다 이용권 1건, 정보가 있는 것만 시작하고 금액 배분의 합은 결제액과 같다', async () => {
    const o = await paidOrder('bundle_starter', { kname: INPUT.kname });
    const list = await ents(o.order.id);
    expect(list.map((e) => [e.serviceCode, e.status])).toEqual([['kname', 'READY'], ['ksaju', 'WAITING_INPUT']]);
    expect(list.reduce((s, e) => s + e.allocatedMinor, 0)).toBe((await orderRow(o.order.id)).totalMinor);
    const waiting = list[1]!;
    expect(await jobOf(waiting.id)).toBeUndefined(); // 정보가 없으면 유료 작업을 만들지 않는다

    const { session: other } = await core.createGuestSession(`other-${Date.now()}@example.test`, 'en', null);
    await expect(core.submitEntitlementInput(waiting.id, other, INPUT.ksaju)).rejects.toMatchObject({ code: 'not_found' });
    await expect(core.submitEntitlementInput(waiting.id, o.session, { ...INPUT.ksaju, date: '1850-01-01' })).rejects.toBeInstanceOf(ServiceInputError);
    expect(await core.submitEntitlementInput(waiting.id, o.session, INPUT.ksaju)).toBe('started');
    const job = await jobOf(waiting.id);
    expect(job).toBeDefined();
    expect(await db().select().from(t.outboxEvents).where(eq(t.outboxEvents.dedupeKey, `fulfill:${job!.id}`))).toHaveLength(1);
    // 같은 항목에 다시 넣을 수 없다(작업이 두 번 만들어지지 않는다)
    await expect(core.submitEntitlementInput(waiting.id, o.session, INPUT.ksaju)).rejects.toMatchObject({ code: 'invalid_state' });
    expect(await db().select().from(t.generationJobs).where(eq(t.generationJobs.entitlementId, waiting.id))).toHaveLength(1);
    expect((await runUntilPdf(job!.id)).service).toBe('ksaju');
  });

  it('궁합: 상대가 직접 동의하고 입력해야 시작한다. 초대 링크는 한 번만 쓸 수 있다', async () => {
    const o = await paidOrder('klove', { klove: INPUT.klove });
    const [ent] = await ents(o.order.id);
    expect(ent!.status).toBe('WAITING_INPUT');
    expect(await jobOf(ent!.id)).toBeUndefined();

    const { session: other } = await core.createGuestSession(`other2-${Date.now()}@example.test`, 'en', null);
    await expect(core.createLoveInvite(ent!.id, other)).rejects.toMatchObject({ code: 'not_found' });
    const { token } = await core.createLoveInvite(ent!.id, o.session);
    // 초대받은 사람에게는 관계 종류만 보인다(초대한 사람의 출생 정보는 주지 않는다)
    expect(await core.peekLoveInvite(token)).toEqual({ relation: 'couple' });
    expect(await core.peekLoveInvite('x'.repeat(43))).toBeNull();
    await expect(core.acceptLoveInvite(token, PARTNER, false)).rejects.toMatchObject({ code: 'invalid_state' });
    expect(await jobOf(ent!.id)).toBeUndefined();

    await core.acceptLoveInvite(token, PARTNER, true);
    const job = await jobOf(ent!.id);
    expect(job).toBeDefined();
    await expect(core.acceptLoveInvite(token, PARTNER, true)).rejects.toMatchObject({ code: 'not_found' });
    expect(await core.peekLoveInvite(token)).toBeNull();
    const report = await runUntilPdf(job!.id);
    expect(report.service).toBe('klove');
    expect(report.sections.some((s) => s.kind === 'bars' || s.kind === 'table')).toBe(true);
  });
});

describe('T06 환불', () => {
  const pgRefunds = async (orderNo: string) => (await mock().peek(orderNo))!.refunds;

  it('부분 환불 → 나머지 환불: 이용권 회수, PG 금액 합계 = 결제액, 같은 요청은 한 번만 나간다', async () => {
    const o = await paidOrder('bundle_starter', { kname: INPUT.kname, ksaju: INPUT.ksaju });
    const list = await ents(o.order.id);
    const total = (await orderRow(o.order.id)).totalMinor;
    const first = list[0]!;

    // 같은 환불 요청이 동시에 10번 들어와도 확정은 한 번, PG 환불도 1건이다
    const args = { orderId: o.order.id, entitlementIds: [first.id], reason: '시험', requestedBy: 'test', dedupeKey: `t:${first.id}` };
    const burst = await Promise.all(Array.from({ length: 10 }, () => core.executeRefund(args)));
    expect(burst.filter((r) => r === 'confirmed')).toHaveLength(1);
    expect(burst.filter((r) => r !== 'confirmed').every((r) => r === 'duplicate' || r === 'nothing_to_refund')).toBe(true);
    expect((await orderRow(o.order.id)).status).toBe('PARTIALLY_REFUNDED');
    expect((await ents(o.order.id)).map((e) => e.status)).toEqual(['REVOKED', 'READY']);
    expect((await pgRefunds(o.order.publicNo)).map((r) => r.amount.amountMinor)).toEqual([first.allocatedMinor]);
    // 회수된 이용권의 작업은 실행되지 않는다
    expect(await core.runFulfillJob((await jobOf(first.id))!.id)).toBe('skipped');
    expect((await jobOf(first.id))!.status).toBe('CANCELED');
    // 남은 이용권은 부분 환불 뒤에도 계속 진행된다
    expect((await runUntilPdf((await jobOf(list[1]!.id))!.id)).service).toBe('ksaju');

    // 나중에 같은 요청이 또 와도 PG 환불은 1건 그대로
    expect(['duplicate', 'nothing_to_refund']).toContain(await core.executeRefund(args));
    expect(await pgRefunds(o.order.publicNo)).toHaveLength(1);

    expect(await core.executeRefund({ orderId: o.order.id, reason: '나머지', requestedBy: 'test', dedupeKey: `t:rest:${o.order.id}` })).toBe('confirmed');
    expect((await orderRow(o.order.id)).status).toBe('REFUNDED');
    const refunds = await pgRefunds(o.order.publicNo);
    expect(refunds.reduce((s, r) => s + r.amount.amountMinor, 0)).toBe(total);
    expect(await core.executeRefund({ orderId: o.order.id, reason: '또', requestedBy: 'test', dedupeKey: `t:more:${o.order.id}` })).toBe('nothing_to_refund');
    expect(await pgRefunds(o.order.publicNo)).toHaveLength(2);
    // 전액 환불된 주문은 본인도 결과를 열 수 없다
    await expect(core.submitEntitlementInput(list[1]!.id, o.session, INPUT.ksaju)).rejects.toMatchObject({ code: 'invalid_state' });
  });

  it('최종 실패한 작업은 그 구성품 금액만 한 번 자동 환불된다', async () => {
    const o = await paidOrder('kdream', { kdream: INPUT.kdream });
    const [ent] = await ents(o.order.id);
    const job = (await jobOf(ent!.id))!;
    expect(await core.autoRefundFailedJob(job.id)).toBe('nothing_to_refund'); // 실패하지 않은 작업은 환불하지 않는다
    await core.markJobFinalFailure(job.id, '시험용 최종 실패');
    expect(await core.autoRefundFailedJob(job.id)).toBe('confirmed');
    expect(['duplicate', 'nothing_to_refund']).toContain(await core.autoRefundFailedJob(job.id));
    expect((await pgRefunds(o.order.publicNo)).map((r) => r.amount.amountMinor)).toEqual([ent!.allocatedMinor]);
    expect((await orderRow(o.order.id)).status).toBe('REFUNDED');
  });

  it('고객의 환불 요청은 접수일 뿐이다: 담당자가 확정하기 전에는 돈이 움직이지 않는다', async () => {
    const o = await paidOrder('khistory', { khistory: INPUT.khistory });
    const { session: other } = await core.createGuestSession(`other3-${Date.now()}@example.test`, 'en', null);
    await expect(core.requestRefund(o.order.publicNo, other, '남의 주문 환불 시도', 'en')).rejects.toMatchObject({ code: 'not_found' });
    await core.requestRefund(o.order.publicNo, o.session, 'It was not what I expected', 'en');
    expect((await orderRow(o.order.id)).status).toBe('REFUND_REQUESTED');
    expect(await pgRefunds(o.order.publicNo)).toHaveLength(0);
    expect(await db().select().from(t.refunds).where(eq(t.refunds.orderId, o.order.id))).toHaveLength(0);
    expect(await db().select().from(t.tickets).where(and(eq(t.tickets.orderId, o.order.id), eq(t.tickets.kind, 'refund')))).toHaveLength(1);
    await core.rejectRefundRequest(o.order.id, 'test', '결과가 이미 전달되었습니다');
    expect((await orderRow(o.order.id)).status).toBe('PAID');
    expect(await pgRefunds(o.order.publicNo)).toHaveLength(0);
  });
});

describe('관리자 인증·권한', () => {
  it('TOTP 는 RFC 6238 시험 벡터와 같다', () => {
    const secret = core.base32(Buffer.from('12345678901234567890'));
    expect(secret).toBe('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ');
    expect(core.totp(secret, 59_000)).toBe('287082');
    expect(core.totp(secret, 1111111109_000)).toBe('081804');
    expect(core.totp(secret, 2000000000_000)).toBe('279037');
  });

  it('비밀번호만으로는 아무 권한이 없다. MFA 를 통과해야 하고, 역할 밖의 일은 서버가 거부한다', async () => {
    const pw = `pw-${Math.random().toString(36).slice(2)}-Long!`;
    await db().insert(t.adminUsers).values([{ loginId: 'boss', passwordHash: await hash(pw), role: 'SUPER' }, { loginId: 'viewer', passwordHash: await hash(pw), role: 'READONLY' }]);
    await expect(core.adminLogin('boss', 'wrong-password')).rejects.toMatchObject({ code: 'invalid_login' });
    await expect(core.adminLogin('nobody', pw)).rejects.toMatchObject({ code: 'invalid_login' });

    const { token } = await core.adminLogin('boss', pw);
    await expect(core.requireAdmin(token, 'dashboard.read')).rejects.toMatchObject({ code: 'mfa_required' });
    const { secret } = await core.adminMfaBegin(token);
    const wrong = String((Number(core.totp(secret)) + 1) % 1_000_000).padStart(6, '0');
    await expect(core.adminMfaVerify(token, wrong === core.totp(secret, Date.now(), 1) || wrong === core.totp(secret, Date.now(), -1) ? '000000' : wrong)).rejects.toMatchObject({ code: 'invalid_code' });
    await core.adminMfaVerify(token, core.totp(secret));
    expect((await core.requireAdmin(token, 'refunds.write')).role).toBe('SUPER');
    await expect(core.adminMfaBegin(token)).rejects.toMatchObject({ code: 'forbidden' }); // 등록된 뒤에는 비밀값을 다시 내주지 않는다

    const v = await core.adminLogin('viewer', pw);
    const vs = await core.adminMfaBegin(v.token);
    await core.adminMfaVerify(v.token, core.totp(vs.secret));
    expect((await core.requireAdmin(v.token, 'orders.read')).role).toBe('READONLY');
    for (const p of ['refunds.write', 'jobs.retry', 'products.write', 'orders.export', 'admins.write'] as const) await expect(core.requireAdmin(v.token, p)).rejects.toMatchObject({ code: 'forbidden' });
    await expect(core.requireAdmin('not-a-token', 'dashboard.read')).rejects.toMatchObject({ code: 'unauthenticated' });

    await core.adminLogout(token);
    await expect(core.requireAdmin(token, 'dashboard.read')).rejects.toMatchObject({ code: 'unauthenticated' });
    const actions = (await db().select().from(t.auditEvents)).map((a) => a.action);
    for (const a of ['admin.login_failed', 'admin.mfa_failed', 'admin.login', 'admin.forbidden']) expect(actions).toContain(a);
  });

  it('가격 변경은 새 버전을 만들고, 이미 만든 주문의 금액은 바뀌지 않는다', async () => {
    const admin = { sessionId: 's', adminId: (await db().select().from(t.adminUsers).where(eq(t.adminUsers.loginId, 'boss')))[0]!.id, loginId: 'boss', role: 'SUPER' as const, mfaEnrolled: true, mfaPassed: true };
    const { session } = await core.createGuestSession(`price-${Date.now()}@example.test`, 'en', null);
    const before = await core.createOrder({ session, productId: 'kname', locale: 'en', input: { kname: INPUT.kname }, consents: [] });
    const old = (await core.getProduct('kname'))!;
    await core.adminSetPrice(admin, 'kname', old.amountMinor + 100);
    const now = (await core.getProduct('kname'))!;
    expect([now.amountMinor, now.version]).toEqual([old.amountMinor + 100, old.version + 1]);
    expect((await orderRow(before.id)).totalMinor).toBe(old.amountMinor);
    await core.adminSetPrice(admin, 'kname', old.amountMinor);
  });

  it('내보내기: 수식으로 시작하는 값은 무력화하고 이메일은 가린다', async () => {
    expect(core.csvCell('=SUM(A1:A9)')).toBe("'=SUM(A1:A9)");
    expect(core.csvCell('+1 555')).toBe("'+1 555");
    expect(core.csvCell('@cmd')).toBe("'@cmd");
    expect(core.csvCell('a,"b"')).toBe('"a,""b"""');
    expect(core.maskEmail('emma.wilson@example.test')).toBe('em***@example.test');
    const csv = await core.adminOrdersCsv();
    expect(csv.split('\r\n')[0]).toContain('order_no,status');
    expect(csv).not.toMatch(/svc-\d+-\d+@example\.test/);
  });
});

describe('쿠폰·내 정보', () => {
  const admin = async () => ({ sessionId: 's', adminId: (await db().select().from(t.adminUsers).where(eq(t.adminUsers.loginId, 'boss')))[0]!.id, loginId: 'boss', role: 'SUPER' as const, mfaEnrolled: true, mfaPassed: true });

  it('쿠폰: 금액은 서버가 계산하고, 횟수 한도를 넘거나 중지된 코드는 거부된다. 환불 배분의 합은 할인 뒤 결제액이다', async () => {
    const a = await admin();
    await core.adminCreateCoupon(a, { code: 'hanji20', percentOff: 20, maxRedemptions: 1 });
    await expect(core.adminCreateCoupon(a, { code: 'FREE', percentOff: 100 })).rejects.toMatchObject({ code: 'invalid_state' }); // 무료 쿠폰은 만들 수 없다
    const product = (await core.getProduct('bundle_starter'))!;
    expect(await core.quoteCoupon('HANJI20', product)).toMatchObject({ discountMinor: Math.floor(product.amountMinor * 0.2) });
    expect(await core.quoteCoupon('NOPE', product)).toBeNull();

    const { session } = await core.createGuestSession(`cp-${Date.now()}@example.test`, 'en', null);
    await expect(core.createOrder({ session, productId: 'bundle_starter', locale: 'en', input: { kname: INPUT.kname }, consents: [], couponCode: 'NOPE' })).rejects.toMatchObject({ code: 'invalid_coupon' });
    const order = await core.createOrder({ session, productId: 'bundle_starter', locale: 'en', input: { kname: INPUT.kname }, consents: [], couponCode: 'hanji20' });
    const total = product.amountMinor - Math.floor(product.amountMinor * 0.2);
    expect((await orderRow(order.id)).totalMinor).toBe(total);
    // 한 번뿐인 쿠폰: 두 번째 주문은 거부
    await expect(core.createOrder({ session, productId: 'kname', locale: 'en', input: { kname: INPUT.kname }, consents: [], couponCode: 'HANJI20' })).rejects.toMatchObject({ code: 'invalid_coupon' });
    // 결제사에는 할인된 금액이 청구되고, 이용권 배분의 합도 그 금액이다
    await core.startPayment(order.id, 'mock', session);
    const { redirectUrl } = await mock().authorize(order.publicNo, true);
    expect(await core.handlePaymentReturn('mock', order.publicNo, Object.fromEntries(new URL(redirectUrl).searchParams))).toBe('paid');
    expect((await mock().peek(order.publicNo))!.amount.amountMinor).toBe(total);
    expect((await ents(order.id)).reduce((s, e) => s + e.allocatedMinor, 0)).toBe(total);
  });

  it('내 정보: 사본에는 내 것만 들어 있고, 삭제하면 결과·입력이 지워지고 결제 기록은 남는다', async () => {
    const mine = await paidOrder('kdream', { kdream: INPUT.kdream });
    const other = await paidOrder('khistory', { khistory: INPUT.khistory });
    await core.addDreamEntry(mine.session, { dreamDate: '2026-12-01', body: 'A dragon over clear water', symbols: ['dragon'] });
    const dump = await core.exportMyData(mine.session);
    expect(dump.orders.map((o) => o.orderNo)).toEqual([mine.order.publicNo]);
    expect(JSON.stringify(dump)).not.toContain(other.order.publicNo);
    expect(dump.dreamDiary).toHaveLength(1);

    const { token } = await core.createGuestSession(mine.email, 'en', null);
    const s2 = (await core.getSession(token))!;
    await core.deleteMyData(s2, token);
    expect(await core.getSession(token)).toBeNull();
    const [ent] = await ents(mine.order.id);
    expect(ent).toMatchObject({ status: 'REVOKED', input: null });
    expect((await orderRow(mine.order.id))).toMatchObject({ status: 'PAID', input: {} }); // 결제 기록은 남는다
    expect(await core.runFulfillJob((await jobOf(ent!.id))!.id)).toBe('skipped');
    // 남의 것은 그대로
    expect((await ents(other.order.id))[0]!.input).not.toBeNull();
  });
});
