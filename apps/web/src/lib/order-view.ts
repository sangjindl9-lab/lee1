// 주문 화면·상태 폴링이 함께 쓰는 조회. 저장된 결과만 읽으며 생성 API 를 부르지 않는다(재열람 = AI 호출 0회).
import { ACTIVE_ORDER_STATUSES, KNAME_STEPS, getOrderForSession, syncAttempt, type KNameReport, type Report, type SessionInfo } from '@kdna/core';
import { and, db, desc, eq, inArray, isNull, t } from '@kdna/db';

export type Phase = 'awaiting' | 'verifying' | 'failed' | 'mismatch' | 'expired' | 'working' | 'waiting' | 'job_failed' | 'ready' | 'refunded';
export type ItemState = 'waiting' | 'working' | 'ready' | 'failed' | 'refunded';
export type ItemView = {
  id: string; serviceCode: string; tier: string; state: ItemState;
  steps: { name: string; state: string }[];
  kname: KNameReport | null; report: Report | null; pdfFileId: string | null; isTestDouble: boolean;
  /** 궁합: 내 정보는 받았고 상대의 동의·입력을 기다린다 */
  needsPartner: boolean;
};

export type OrderView = {
  order: { publicNo: string; locale: string; currency: string; totalMinor: number; paidAt: Date | null; retainUntil: Date | null; email: string; status: string; testOrder: boolean; serviceCode: string | null };
  phase: Phase;
  items: ItemView[];
  /** 지금 만들어지고 있는 항목의 단계 */
  steps: { name: string; state: string }[];
  delayed: boolean;
  /** 항목 상태가 바뀌면 달라지는 값(폴링 화면이 새로 그릴지 판단한다) */
  sig: string;
};

export async function loadOrderView(ref: string, session: SessionInfo | null, opts: { sync?: boolean } = {}): Promise<OrderView> {
  let order = await getOrderForSession(ref, session);
  const [firstItem] = await db().select({ svc: t.products.serviceCode }).from(t.orderItems).innerJoin(t.products, eq(t.products.id, t.orderItems.productId)).where(eq(t.orderItems.orderId, order.id)).limit(1);
  const base = { items: [] as ItemView[], steps: [] as OrderView['steps'], delayed: false, sig: '' };
  const head = () => ({
    publicNo: order.publicNo, locale: order.locale, currency: order.currency, totalMinor: order.totalMinor, paidAt: order.paidAt, retainUntil: order.retainUntil, email: order.email,
    status: order.status, testOrder: (order.snapshot as { testOrder?: boolean }).testOrder === true, serviceCode: firstItem?.svc ?? null,
  });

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
  if (order.status === 'REFUNDED') return { order: head(), phase: 'refunded', ...base };
  if (!ACTIVE_ORDER_STATUSES.includes(order.status)) return { order: head(), phase: 'failed', ...base };

  const rows = await db().select({ ent: t.entitlements, job: t.generationJobs }).from(t.entitlements)
    .leftJoin(t.generationJobs, eq(t.generationJobs.entitlementId, t.entitlements.id))
    .where(eq(t.entitlements.orderId, order.id)).orderBy(t.entitlements.grantKey);
  const ids = rows.map((r) => r.ent.id);
  const results = ids.length ? await db().select().from(t.results).where(and(inArray(t.results.entitlementId, ids), isNull(t.results.deletedAt))) : [];
  const pdfs = results.length ? await db().select({ id: t.fileObjects.id, resultId: t.fileObjects.resultId }).from(t.fileObjects)
    .where(and(inArray(t.fileObjects.resultId, results.map((r) => r.id)), eq(t.fileObjects.kind, 'pdf'), isNull(t.fileObjects.deletedAt))) : [];

  const items: ItemView[] = rows.map(({ ent, job }) => {
    const res = results.find((r) => r.entitlementId === ent.id);
    const steps = KNAME_STEPS.map((name) => ({ name, state: job?.steps?.[name] ?? 'pending' }));
    const state: ItemState = ent.status === 'REVOKED' ? 'refunded'
      : res && (ent.status === 'FULFILLED' || job?.status === 'SUCCEEDED') ? 'ready'
      : ent.status === 'WAITING_INPUT' ? 'waiting'
      : ent.status === 'FAILED' || job?.status === 'FAILED_FINAL' ? 'failed' : 'working';
    const ready = state === 'ready' && res;
    return {
      id: ent.id, serviceCode: ent.serviceCode, tier: ent.tier, state, steps,
      kname: ready && ent.serviceCode === 'kname' ? (res.data as KNameReport) : null,
      report: ready && ent.serviceCode !== 'kname' ? (res.data as Report) : null,
      pdfFileId: ready ? pdfs.find((p) => p.resultId === res.id)?.id ?? null : null,
      isTestDouble: ready ? res.isTestDouble : false,
      needsPartner: state === 'waiting' && ent.serviceCode === 'klove' && !!(ent.input as { me?: unknown } | null)?.me,
    };
  });
  const live = items.filter((i) => i.state !== 'refunded');
  const working = live.find((i) => i.state === 'working');
  const phase: Phase = live.length === 0 ? 'refunded' : working ? 'working'
    : live.some((i) => i.state === 'ready') ? 'ready'
    : live.some((i) => i.state === 'waiting') ? 'waiting' : 'job_failed';
  const delayed = !!working && !!order.paidAt && Date.now() - order.paidAt.getTime() > 120_000;
  return { order: head(), phase, items, steps: working?.steps ?? [], delayed, sig: `${order.status}|${items.map((i) => `${i.id.slice(0, 8)}:${i.state}`).join(',')}` };
}
