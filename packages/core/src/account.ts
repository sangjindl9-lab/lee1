// 내 정보: 내보내기와 삭제. 본인(세션 주체)의 것만 다룬다.
// 삭제해도 결제·환불 기록은 회계·분쟁 대응을 위해 남긴다(이름·출생 정보·결과·사진·일기는 지운다).
import { and, db, eq, inArray, isNull, or, t } from '@kdna/db';
import { revokeSession, type SessionInfo } from './auth';
import { storage } from './infra';
import { audit, actorOf } from './orders';
import { purgeUploads } from './photo';

const mine = (s: SessionInfo) => or(s.guestId ? eq(t.orders.guestId, s.guestId) : undefined, s.userId ? eq(t.orders.userId, s.userId) : undefined);

export async function exportMyData(session: SessionInfo) {
  const orders = await db().select().from(t.orders).where(mine(session));
  const ids = orders.map((o) => o.id);
  const ents = ids.length ? await db().select().from(t.entitlements).where(inArray(t.entitlements.orderId, ids)) : [];
  const results = ents.length ? await db().select().from(t.results).where(and(inArray(t.results.entitlementId, ents.map((e) => e.id)), isNull(t.results.deletedAt))) : [];
  const refunds = ids.length ? await db().select().from(t.refunds).where(inArray(t.refunds.orderId, ids)) : [];
  const dreams = await db().select().from(t.dreamEntries).where(session.userId ? eq(t.dreamEntries.userId, session.userId) : eq(t.dreamEntries.guestId, session.guestId!));
  const consents = await db().select().from(t.consents).where(session.userId ? eq(t.consents.userId, session.userId) : eq(t.consents.guestId, session.guestId!));
  await audit(actorOf(session), 'account.exported', null);
  return {
    exportedAt: new Date().toISOString(), email: session.email,
    orders: orders.map((o) => ({ orderNo: o.publicNo, status: o.status, currency: o.currency, totalMinor: o.totalMinor, locale: o.locale, createdAt: o.createdAt, paidAt: o.paidAt, input: o.input })),
    items: ents.map((e) => ({ orderNo: orders.find((o) => o.id === e.orderId)!.publicNo, service: e.serviceCode, status: e.status, input: e.input, result: results.find((r) => r.entitlementId === e.id)?.data ?? null })),
    refunds: refunds.map((r) => ({ orderNo: orders.find((o) => o.id === r.orderId)!.publicNo, status: r.status, amountMinor: r.amountMinor, currency: r.currency, confirmedAt: r.confirmedAt })),
    dreamDiary: dreams.map((d) => ({ date: d.dreamDate, text: d.body, symbols: d.symbols })),
    consents: consents.map((c) => ({ kind: c.kind, version: c.version, at: c.createdAt })),
  };
}

/** 결과·파일·입력·일기·사진을 지운다. 진행 중인 작업은 취소한다. 결제·환불 기록은 남는다. */
export async function deleteMyData(session: SessionInfo, sessionToken: string): Promise<{ results: number; files: number; dreams: number }> {
  const orders = await db().select({ id: t.orders.id }).from(t.orders).where(mine(session));
  const ids = orders.map((o) => o.id);
  const ents = ids.length ? await db().select({ id: t.entitlements.id }).from(t.entitlements).where(inArray(t.entitlements.orderId, ids)) : [];
  const entIds = ents.map((e) => e.id);
  let files = 0; let results = 0;
  if (entIds.length) {
    const res = await db().select({ id: t.results.id }).from(t.results).where(and(inArray(t.results.entitlementId, entIds), isNull(t.results.deletedAt)));
    if (res.length) {
      const fs = await db().select().from(t.fileObjects).where(and(inArray(t.fileObjects.resultId, res.map((r) => r.id)), isNull(t.fileObjects.deletedAt)));
      for (const f of fs) { await storage.delete(f.objectKey).catch(() => undefined); files++; }
      await db().update(t.fileObjects).set({ deletedAt: new Date() }).where(inArray(t.fileObjects.resultId, res.map((r) => r.id)));
      await db().update(t.results).set({ deletedAt: new Date(), data: {} }).where(inArray(t.results.id, res.map((r) => r.id)));
      results = res.length;
    }
    for (const id of entIds) await purgeUploads(id);
    await db().update(t.generationJobs).set({ status: 'CANCELED', finishedAt: new Date(), scratch: {} }).where(and(inArray(t.generationJobs.entitlementId, entIds), inArray(t.generationJobs.status, ['QUEUED', 'RUNNING', 'FAILED_RETRYABLE'])));
    await db().update(t.generationJobs).set({ scratch: {} }).where(inArray(t.generationJobs.entitlementId, entIds));
    await db().update(t.entitlements).set({ input: null }).where(inArray(t.entitlements.id, entIds));
    await db().update(t.entitlements).set({ status: 'REVOKED' }).where(and(inArray(t.entitlements.id, entIds), inArray(t.entitlements.status, ['READY', 'WAITING_INPUT', 'IN_PROGRESS'])));
    await db().update(t.orders).set({ input: {} }).where(inArray(t.orders.id, ids));
  }
  const dreams = await db().delete(t.dreamEntries).where(session.userId ? eq(t.dreamEntries.userId, session.userId) : eq(t.dreamEntries.guestId, session.guestId!)).returning({ id: t.dreamEntries.id });
  await audit(actorOf(session), 'account.deleted', null, { results, files, dreams: dreams.length });
  await revokeSession(sessionToken);
  return { results, files, dreams: dreams.length };
}

/** 의견·번역 제보 접수. 로그인 없이 받는다(주소·분량 제한은 호출 쪽에서 건다). */
export async function createFeedback(input: { kind: string; body: string; email?: string | null; locale: string; page?: string | null }): Promise<string> {
  const kind = ['translation', 'bug', 'other'].includes(input.kind) ? input.kind : 'other';
  const body = input.body.trim().slice(0, 2000);
  if (body.length < 5) throw new FeedbackError('too_short');
  let email = '';
  if (input.email && input.email.trim()) {
    const e = input.email.trim().toLowerCase();
    if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) throw new FeedbackError('invalid_email');
    email = e;
  }
  const page = (input.page ?? '').replace(/[^\w\-/.]/g, '').slice(0, 120);
  const [row] = await db().insert(t.tickets).values({
    email, kind: `feedback:${kind}`, locale: input.locale, body: page ? `[${page}]\n${body}` : body,
  }).returning({ id: t.tickets.id });
  return row!.id;
}
export class FeedbackError extends Error {
  override name = 'FeedbackError';
  constructor(public code: 'too_short' | 'invalid_email' | 'rate_limited') { super(code); }
}
