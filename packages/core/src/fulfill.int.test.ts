// 생성 파이프라인 통합 시험(T11, T06 일부). 개발 DB 와 실행 중인 웹 서버(인쇄 화면)를 쓴다.
// 사전 조건: pnpm services:up, 웹 서버(APP_URL) 실행. 워커와 경합하지 않도록 outbox 없이 작업을 직접 만든다.
import { afterAll, describe, expect, it } from 'vitest';

const { closeDb, db, eq, and, t } = await import('@kdna/db');
const core = await import('./index');
const { closeBrowser } = await import('./pdf');

async function paidJob(locale = 'en') {
  const email = `ful-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@example.test`;
  const { session } = await core.createGuestSession(email, locale, null);
  const order = await core.createOrder({ session, productId: 'kname', locale, input: { kname: { originalName: 'Emma Wilson', themes: ['wisdom', 'light'] } }, consents: [] });
  await db().update(t.orders).set({ status: 'PAID', paidAt: new Date(), retainUntil: new Date(Date.now() + 86400_000) }).where(eq(t.orders.id, order.id));
  const [ent] = await db().insert(t.entitlements).values({ orderId: order.id, grantKey: `test:${order.id}`, serviceCode: 'kname', input: { originalName: 'Emma Wilson', themes: ['wisdom', 'light'] }, allocatedMinor: 699 }).returning();
  const [job] = await db().insert(t.generationJobs).values({ entitlementId: ent!.id, serviceCode: 'kname' }).returning();
  return { email, order, entId: ent!.id, jobId: job!.id };
}
const aiCalls = async (jobId: string) => (await db().select().from(t.aiCalls).where(eq(t.aiCalls.jobId, jobId))).length;
const files = async (entId: string) => db().select({ id: t.fileObjects.id, sha: t.fileObjects.sha256 }).from(t.fileObjects).innerJoin(t.results, eq(t.results.id, t.fileObjects.resultId)).where(eq(t.results.entitlementId, entId));
const readyMails = async (orderId: string) => db().select().from(t.emailMessages).where(and(eq(t.emailMessages.orderId, orderId), eq(t.emailMessages.template, 'result_ready')));
const job = async (id: string) => (await db().select().from(t.generationJobs).where(eq(t.generationJobs.id, id)))[0]!;

afterAll(async () => { await closeBrowser(); await closeDb(); core.redis().disconnect(); });

describe('T11 단계별 재처리', () => {
  it('메일만 실패: 다시 실행하면 메일만 보낸다(생성 API 추가 호출 0회, PDF 재생성 없음)', async () => {
    const j = await paidJob();
    let failed = false;
    await expect(core.runFulfillJob(j.jobId, { before: (s) => { if (s === 'email' && !failed) { failed = true; throw new Error('SMTP 연결 실패(시험)'); } } })).rejects.toThrow('SMTP');
    const mid = await job(j.jobId);
    expect(mid.status).toBe('FAILED_RETRYABLE');
    expect(mid.steps).toMatchObject({ compute: 'done', narrate: 'done', validate: 'done', pdf: 'done', store: 'done', email: 'failed' });
    expect(await aiCalls(j.jobId)).toBe(1);
    const before = await files(j.entId);
    expect(before).toHaveLength(1);
    expect(await readyMails(j.order.id)).toHaveLength(0);

    const seen: string[] = [];
    expect(await core.runFulfillJob(j.jobId, { before: (s) => { seen.push(s); } })).toBe('succeeded');
    expect(seen).toEqual(['email']); // 끝난 단계는 다시 실행하지 않는다
    expect(await aiCalls(j.jobId)).toBe(1);
    expect(await files(j.entId)).toEqual(before);
    const mails = await readyMails(j.order.id);
    expect(mails.map((m) => m.status)).toEqual(['SENT']);
    // 이미 끝난 작업을 또 실행해도 아무 일도 일어나지 않는다
    expect(await core.runFulfillJob(j.jobId)).toBe('skipped');
    expect(await readyMails(j.order.id)).toHaveLength(1);
  });

  it('PDF 만 실패: 다시 실행하면 PDF 부터 이어간다(해설 재호출 없음)', async () => {
    const j = await paidJob();
    let failed = false;
    await expect(core.runFulfillJob(j.jobId, { before: (s) => { if (s === 'pdf' && !failed) { failed = true; throw new Error('렌더러 중단(시험)'); } } })).rejects.toThrow('렌더러');
    expect(await aiCalls(j.jobId)).toBe(1);
    expect(await files(j.entId)).toHaveLength(0);
    const seen: string[] = [];
    expect(await core.runFulfillJob(j.jobId, { before: (s) => { seen.push(s); } })).toBe('succeeded');
    expect(seen).toEqual(['pdf', 'store', 'email']);
    expect(await aiCalls(j.jobId)).toBe(1);
    expect(await files(j.entId)).toHaveLength(1);
  });

  it('워커가 실행 도중 죽은 작업: 하트비트가 끊기면 다른 워커가 이어받고, 살아 있으면 건드리지 않는다', async () => {
    const j = await paidJob();
    await expect(core.runFulfillJob(j.jobId, { before: (s) => { if (s === 'validate') throw new Error('프로세스 종료(시험)'); } })).rejects.toThrow();
    // 죽은 워커가 남긴 모습: RUNNING 이지만 하트비트가 최근이다 → 다른 워커는 건너뛴다
    await db().update(t.generationJobs).set({ status: 'RUNNING', heartbeatAt: new Date() }).where(eq(t.generationJobs.id, j.jobId));
    expect(await core.runFulfillJob(j.jobId)).toBe('skipped');
    // 하트비트가 5분 넘게 끊겼다 → 이어받는다
    await db().update(t.generationJobs).set({ heartbeatAt: new Date(Date.now() - 6 * 60_000) }).where(eq(t.generationJobs.id, j.jobId));
    expect(await core.runFulfillJob(j.jobId)).toBe('succeeded');
    expect(await aiCalls(j.jobId)).toBe(1);
    expect(await files(j.entId)).toHaveLength(1);
  });
});

describe('T06 환불과 작업 종료의 경합', () => {
  it('전달 직전에 환불됐으면 결과를 전달하지 않는다(메일 0통)', async () => {
    const j = await paidJob();
    const outcome = await core.runFulfillJob(j.jobId, {
      before: async (s) => { if (s === 'email') await db().update(t.orders).set({ status: 'REFUNDED' }).where(eq(t.orders.id, j.order.id)); },
    });
    expect(outcome).toBe('canceled');
    expect(await readyMails(j.order.id)).toHaveLength(0);
    expect((await job(j.jobId)).status).toBe('CANCELED');
    const [ent] = await db().select().from(t.entitlements).where(eq(t.entitlements.id, j.entId));
    expect(ent!.status).not.toBe('FULFILLED');
  });

  it('최종 실패 처리는 한 번만 기록된다', async () => {
    const j = await paidJob();
    await core.markJobFinalFailure(j.jobId, '시험');
    await core.markJobFinalFailure(j.jobId, '시험');
    expect((await job(j.jobId)).status).toBe('FAILED_FINAL');
    const alerts = await db().select().from(t.outboxEvents).where(eq(t.outboxEvents.dedupeKey, `alert:job:${j.jobId}`));
    expect(alerts).toHaveLength(1);
    const audits = await db().select().from(t.auditEvents).where(and(eq(t.auditEvents.action, 'job.failed_final'), eq(t.auditEvents.target, j.jobId)));
    expect(audits).toHaveLength(1);
  });
});
