// 환불. 요청(접수)과 확정을 구분한다: PG 가 확정했을 때만 "환불 완료"로 기록하고 접근권을 회수한다.
// 같은 사유(dedupeKey)의 환불은 몇 번 불러도 PG 에 한 번만 요청된다.
import { and, db, eq, inArray, isUniqueViolation, sql, t } from '@kdna/db';
import type { ProviderId } from '@kdna/payments';
import { invalidateAccessTokens, type SessionInfo } from './auth';
import { paymentProviders } from './infra';
import { sendEmail } from './mail';
import { audit, getOrderForSession, OrderError } from './orders';
import { formatMoney } from './outbox';

export type RefundOutcome = 'confirmed' | 'submitted' | 'failed' | 'duplicate' | 'nothing_to_refund';

/** 고객의 환불 요청: 접수만 한다(자동으로 돈을 돌려주지 않는다). 담당자가 확인한 뒤 executeRefund 로 진행한다. */
export async function requestRefund(orderRef: string, session: SessionInfo | null, body: string, locale: string): Promise<{ ticketId: string }> {
  const order = await getOrderForSession(orderRef, session);
  if (order.status !== 'PAID' && order.status !== 'PARTIALLY_REFUNDED') throw new OrderError('invalid_state');
  const [tk] = await db().insert(t.tickets).values({ orderId: order.id, email: order.email, kind: 'refund', body: body.slice(0, 2000), locale }).returning({ id: t.tickets.id });
  await db().update(t.orders).set({ status: 'REFUND_REQUESTED' }).where(and(eq(t.orders.id, order.id), eq(t.orders.status, 'PAID')));
  await audit(`guest:${session?.guestId ?? ''}`, 'refund.requested', order.id, { ticketId: tk!.id });
  return { ticketId: tk!.id };
}

/**
 * 환불 실행. entitlementIds 를 주면 그 구성품의 배분 금액만(부분 환불), 없으면 남은 전액.
 * dedupeKey 가 같은 호출은 한 번만 PG 에 나간다.
 */
export async function executeRefund(args: { orderId: string; entitlementIds?: string[]; reason: string; requestedBy: string; dedupeKey: string }): Promise<RefundOutcome> {
  const [order] = await db().select().from(t.orders).where(eq(t.orders.id, args.orderId));
  if (!order) throw new OrderError('not_found');
  const [attempt] = await db().select().from(t.paymentAttempts).where(and(eq(t.paymentAttempts.orderId, order.id), eq(t.paymentAttempts.status, 'APPROVED')));
  if (!attempt?.providerTxnId) return 'nothing_to_refund';
  const ents = await db().select().from(t.entitlements).where(eq(t.entitlements.orderId, order.id));
  const targets = (args.entitlementIds ? ents.filter((e) => args.entitlementIds!.includes(e.id)) : ents).filter((e) => e.status !== 'REVOKED');
  const [done] = await db().select({ sum: sql<number>`coalesce(sum(${t.refunds.amountMinor}), 0)::int` }).from(t.refunds)
    .where(and(eq(t.refunds.paymentAttemptId, attempt.id), inArray(t.refunds.status, ['SUBMITTED', 'CONFIRMED'])));
  const remaining = order.totalMinor - (done?.sum ?? 0);
  const amountMinor = Math.min(remaining, args.entitlementIds ? targets.reduce((s, e) => s + e.allocatedMinor, 0) : remaining);
  if (amountMinor <= 0 || targets.length === 0) return 'nothing_to_refund';
  const full = amountMinor === remaining && targets.length === ents.filter((e) => e.status !== 'REVOKED').length;

  try {
    await db().insert(t.refunds).values({
      orderId: order.id, paymentAttemptId: attempt.id, dedupeKey: args.dedupeKey, status: 'SUBMITTED', amountMinor, currency: order.currency,
      reason: args.reason.slice(0, 300), requestedBy: args.requestedBy, allocation: targets.map((e) => ({ entitlementId: e.id, serviceCode: e.serviceCode, amountMinor: e.allocatedMinor })),
    });
  } catch (e) {
    if (isUniqueViolation(e)) return 'duplicate';
    throw e;
  }
  // PG 호출은 트랜잭션 밖에서.
  let r;
  try {
    r = await paymentProviders().get(attempt.provider as ProviderId)!.refund({ providerTxnId: attempt.providerTxnId, amount: full && (done?.sum ?? 0) === 0 ? null : { currency: order.currency, amountMinor }, reason: args.reason, idempotencyKey: args.dedupeKey });
  } catch (e) {
    await audit('system', 'refund.unknown', order.id, { dedupeKey: args.dedupeKey, error: (e as Error).message });
    return 'submitted'; // 결과 불명: SUBMITTED 로 남겨 대조한다(다시 요청하지 않는다)
  }
  if (r.status === 'FAILED') {
    await db().update(t.refunds).set({ status: 'FAILED' }).where(eq(t.refunds.dedupeKey, args.dedupeKey));
    await audit('system', 'refund.failed', order.id, { dedupeKey: args.dedupeKey });
    return 'failed';
  }
  if (r.status === 'PENDING') {
    await db().update(t.refunds).set({ providerRefundId: r.providerRefundId }).where(eq(t.refunds.dedupeKey, args.dedupeKey));
    return 'submitted';
  }
  await db().transaction(async (tx) => {
    await tx.update(t.refunds).set({ status: 'CONFIRMED', providerRefundId: r.providerRefundId, confirmedAt: new Date() }).where(eq(t.refunds.dedupeKey, args.dedupeKey));
    await tx.update(t.entitlements).set({ status: 'REVOKED' }).where(inArray(t.entitlements.id, targets.map((e) => e.id)));
    // 아직 끝나지 않은 작업은 취소한다(전달 직전에도 접근권을 다시 확인하므로 경합해도 전달되지 않는다).
    await tx.update(t.generationJobs).set({ status: 'CANCELED', finishedAt: new Date() }).where(and(inArray(t.generationJobs.entitlementId, targets.map((e) => e.id)), inArray(t.generationJobs.status, ['QUEUED', 'FAILED_RETRYABLE', 'FAILED_FINAL'])));
    const left = ents.filter((e) => e.status !== 'REVOKED' && !targets.some((x) => x.id === e.id)).length;
    await tx.update(t.orders).set({ status: left === 0 ? 'REFUNDED' : 'PARTIALLY_REFUNDED' }).where(eq(t.orders.id, order.id));
    await tx.update(t.tickets).set({ status: 'closed' }).where(and(eq(t.tickets.orderId, order.id), eq(t.tickets.kind, 'refund'), eq(t.tickets.status, 'open')));
    await audit(args.requestedBy, 'refund.confirmed', order.id, { dedupeKey: args.dedupeKey, amountMinor, entitlements: targets.map((e) => e.id) }, tx);
  });
  if (full) await invalidateAccessTokens(order.id); // 결과 재열람 링크 무효화
  // 확정 안내는 PG 가 환불을 확정한 뒤에만 보낸다. 메일이 실패해도 환불 기록은 그대로다(메일만 다시 보낼 수 있다).
  await sendEmail({ orderId: order.id, to: order.email, template: 'refund_confirmed', locale: order.locale, dedupeKey: `refund_confirmed:${args.dedupeKey}`, vars: { orderNo: order.publicNo, amount: formatMoney(amountMinor, order.currency, order.locale) } }).catch(() => undefined);
  return 'confirmed';
}

/** 최종 실패한 생성 작업: 상품 정책에 따라 그 구성품 금액을 자동 환불한다. 작업당 한 번만 실행된다. */
export async function autoRefundFailedJob(jobId: string): Promise<RefundOutcome> {
  const [job] = await db().select().from(t.generationJobs).where(eq(t.generationJobs.id, jobId));
  if (!job || job.status !== 'FAILED_FINAL') return 'nothing_to_refund';
  const [ent] = await db().select().from(t.entitlements).where(eq(t.entitlements.id, job.entitlementId));
  return executeRefund({ orderId: ent!.orderId, entitlementIds: [ent!.id], reason: '결과 생성 실패에 따른 자동 환불', requestedBy: 'system', dedupeKey: `auto:${jobId}` });
}

/** 환불 요청을 받아들이지 않는다: 주문을 요청 전 상태로 되돌리고 문의에 답을 남긴다. 돈은 움직이지 않는다. */
export async function rejectRefundRequest(orderId: string, by: string, answer: string): Promise<void> {
  const [prior] = await db().select({ n: sql<number>`count(*)::int` }).from(t.refunds).where(and(eq(t.refunds.orderId, orderId), eq(t.refunds.status, 'CONFIRMED')));
  await db().update(t.orders).set({ status: (prior?.n ?? 0) > 0 ? 'PARTIALLY_REFUNDED' : 'PAID' }).where(and(eq(t.orders.id, orderId), eq(t.orders.status, 'REFUND_REQUESTED')));
  await db().update(t.tickets).set({ status: 'answered', answer: answer.slice(0, 4000) }).where(and(eq(t.tickets.orderId, orderId), eq(t.tickets.kind, 'refund'), eq(t.tickets.status, 'open')));
  await audit(by, 'refund.rejected', orderId, { answer: answer.slice(0, 200) });
}
