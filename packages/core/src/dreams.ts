// 꿈 일기: 본인(세션 주체)만 읽고 쓴다. 상징 찾기는 사전 대조이며 언어 모델을 쓰지 않는다.
import { and, db, desc, eq, t } from '@kdna/db';
import { DREAM_SYMBOLS, detectSymbols, monthlyDreamReport } from '@kdna/engines/services';
import type { SessionInfo } from './auth';
import { OrderError } from './orders';

const owner = (s: SessionInfo) => (s.userId ? eq(t.dreamEntries.userId, s.userId) : eq(t.dreamEntries.guestId, s.guestId!));
const KNOWN = new Set(DREAM_SYMBOLS.map((x) => x.id));

export async function addDreamEntry(session: SessionInfo, raw: { dreamDate?: unknown; body?: unknown; symbols?: unknown }) {
  const dreamDate = String(raw.dreamDate ?? '');
  const body = String(raw.body ?? '').trim().slice(0, 4000);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dreamDate) || Number.isNaN(Date.parse(dreamDate)) || body.length < 3) throw new OrderError('invalid_state', 'invalid dream entry');
  const picked = (Array.isArray(raw.symbols) ? raw.symbols : []).map(String).filter((x) => KNOWN.has(x));
  const symbols = [...new Set([...picked, ...detectSymbols(body)])].slice(0, 12);
  const [row] = await db().insert(t.dreamEntries).values({ guestId: session.userId ? null : session.guestId, userId: session.userId, dreamDate, body, symbols }).returning();
  return row!;
}
export async function listDreamEntries(session: SessionInfo) {
  return db().select().from(t.dreamEntries).where(owner(session)).orderBy(desc(t.dreamEntries.dreamDate), desc(t.dreamEntries.createdAt)).limit(200);
}
export async function deleteDreamEntry(session: SessionInfo, id: string): Promise<void> {
  await db().delete(t.dreamEntries).where(and(eq(t.dreamEntries.id, id), owner(session)));
}
export async function dreamMonth(session: SessionInfo, month: string) {
  const rows = await listDreamEntries(session);
  return monthlyDreamReport(rows.map((r) => ({ date: r.dreamDate, symbols: r.symbols })), month);
}
