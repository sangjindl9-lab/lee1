// 주문 화면·상태 폴링이 함께 쓰는 조회. 저장된 결과만 읽으며 생성 API 를 부르지 않는다(재열람 = AI 호출 0회).
import { KNAME_STEPS, getOrderForSession, syncAttempt, type KNameReport, type SessionInfo } from '@kdna/core';
import { and, db, desc, eq, isNull, t } from '@kdna/db';

export type Phase = 'awaiting' | 'verifying' | 'failed' | 'mismatch' | 'expired' | 'working' | 'job_failed' | 'ready';

export type OrderView = {
  order: { publicNo: string; locale: string; currency: string; totalMinor: number; paidAt: Date | null; retainUntil: Date | null; email: string };
  phase: Phase;
  steps: { name: string; state: string }[];
  delayed: boolean;
  result: KNameReport | null;
  pdfFileId: string | null;
  isTestDouble: boolean;
};

export async function loadOrderView(ref: string, session: SessionInfo | null, opts: { sync?: boolean } = {}): Promise<OrderView> {
  let order = await getOrderForSession(ref, session);
  const base = { steps: [] as OrderView['steps'], delayed: false, result: null, pdfFileId: null, isTestDouble: false };
  const head = () => ({ publicNo: order.publicNo, locale: order.locale, currency: order.currency, totalMinor: order.totalMinor, paidAt: order.paidAt, retainUntil: order.retainUntil, email: order.email });

  if (order.status === 'PENDING_PAYMENT') {
    const [attempt] = await db().select().from(t.paymentAttempts).where(eq(t.paymentAttempts.orderId, order.id)).orderBy(desc(t.paymentAttempts.createdAt)).limit(1);
    if (attempt?.status === 'CONFIRMING' && opts.sync) {
      // "확인 중" 화면이 열려 있는 동안 PG 조회로 복구를 시도한다(대조 작업을 기다리지 않아도 된다).
      try { await syncAttempt(attempt.id); } catch { /* 다음 폴링에서 다시 */ }
      order = await getOrderForSession(ref, session);
    }
    if (order.status === 'PENDING_PAYMENT') {
      const [a] = await db().select().from(t.paymentAttempts).where(eq(t.paymentAttempts.orderId, order.id)).orderBy(desc(t.paymentAttempts.createdAt)).limit(1);
      const phase: Phase = a?.status === 'CONFIRMING' ? 'verifying' : a?.status === 'MISMATCH' ? 'mismatch'
        : a?.status === 'FAILED' || a?.status === 'CANCELED' ? 'failed'
        : order.expiresAt && order.expiresAt < new Date() ? 'expired' : 'awaiting';
      return { order: head(), phase, ...base };
    }
  }
  if (order.status === 'EXPIRED' || order.status === 'CANCELED') return { order: head(), phase: 'expired', ...base };
  if (order.status !== 'PAID') return { order: head(), phase: 'failed', ...base };

  const [row] = await db().select({ ent: t.entitlements, job: t.generationJobs }).from(t.entitlements)
    .leftJoin(t.generationJobs, eq(t.generationJobs.entitlementId, t.entitlements.id))
    .where(eq(t.entitlements.orderId, order.id)).limit(1);
  const steps = KNAME_STEPS.map((name) => ({ name, state: row?.job?.steps?.[name] ?? 'pending' }));
  if (row?.ent.status === 'FULFILLED' || row?.job?.status === 'SUCCEEDED') {
    const [res] = await db().select().from(t.results).where(and(eq(t.results.entitlementId, row.ent.id), isNull(t.results.deletedAt)));
    const [pdf] = res ? await db().select({ id: t.fileObjects.id }).from(t.fileObjects).where(and(eq(t.fileObjects.resultId, res.id), eq(t.fileObjects.kind, 'pdf'), isNull(t.fileObjects.deletedAt))) : [];
    if (res) return { order: head(), phase: 'ready', steps, delayed: false, result: res.data as KNameReport, pdfFileId: pdf?.id ?? null, isTestDouble: res.isTestDouble };
  }
  if (row?.job?.status === 'FAILED_FINAL' || row?.ent.status === 'FAILED') return { order: head(), phase: 'job_failed', ...base, steps };
  const delayed = !!order.paidAt && Date.now() - order.paidAt.getTime() > 120_000;
  return { order: head(), phase: 'working', ...base, steps, delayed };
}
