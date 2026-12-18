// 이메일 OTP, 세션, 결과 재열람 링크. 토큰 원문은 저장하지 않는다.
import { and, db, desc, eq, gt, isNull, sql, t } from '@kdna/db';
import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { env } from './env';
import { redis } from './infra';
import { sendEmail } from './mail';

export class AuthError extends Error {
  override name = 'AuthError';
  constructor(public code: 'rate_limited' | 'invalid_code' | 'expired' | 'too_many_attempts' | 'invalid_email', message?: string) { super(message ?? code); }
}

export function hashToken(raw: string): string {
  return createHmac('sha256', env().APP_SECRET).update(raw).digest('hex');
}
export function normalizeEmail(email: string): string {
  const e = email.trim().toLowerCase();
  if (e.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) throw new AuthError('invalid_email');
  return e;
}

async function rateLimit(key: string, max: number, windowSec: number): Promise<void> {
  const r = redis();
  const n = await r.incr(key);
  if (n === 1) await r.expire(key, windowSec);
  if (n > max) throw new AuthError('rate_limited');
}

/** 시험용 고정 로그인: 운영 모드가 아니고 두 값이 모두 설정된 경우에만 동작한다. */
function isTestLogin(email: string): boolean {
  const e = env();
  return e.APP_MODE !== 'production' && !!e.TEST_LOGIN_EMAIL && /^\d{6}$/.test(e.TEST_LOGIN_CODE) && email === e.TEST_LOGIN_EMAIL.trim().toLowerCase();
}
function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(hashToken(a)), y = Buffer.from(hashToken(b));
  return timingSafeEqual(x, y);
}

const OTP_TTL_MIN = 10;
const OTP_MAX_ATTEMPTS = 5;

/** 6자리 코드를 메일로 보낸다. 코드 자체는 저장하지 않는다. */
export async function requestEmailOtp(emailRaw: string, locale: string, ip: string | null): Promise<void> {
  const email = normalizeEmail(emailRaw);
  if (isTestLogin(email)) return; // 시험용 고정 로그인은 메일을 보내지 않는다
  await rateLimit(`rl:otp:email:${hashToken(email)}`, 5, 3600);
  if (ip) await rateLimit(`rl:otp:ip:${hashToken(ip)}`, 30, 3600);
  const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
  const id = randomUUID();
  await db().insert(t.authTokens).values({
    id, purpose: 'EMAIL_OTP', email, tokenHash: hashToken(`otp:${id}:${code}`),
    expiresAt: new Date(Date.now() + OTP_TTL_MIN * 60_000), createdIp: ip ? hashToken(ip).slice(0, 16) : null,
  });
  await sendEmail({ to: email, template: 'otp', locale, dedupeKey: `otp:${id}`, vars: { code, minutes: String(OTP_TTL_MIN) } });
}

export type SessionInfo = { sessionId: string; guestId: string | null; userId: string | null; email: string };

/** 코드가 맞으면 비회원(이메일 소유 확인)을 만들고 세션 토큰 원문을 돌려준다. 코드는 한 번만 쓸 수 있다. */
export async function verifyEmailOtp(emailRaw: string, code: string, locale: string, userAgent: string | null): Promise<{ token: string; session: SessionInfo }> {
  const email = normalizeEmail(emailRaw);
  await rateLimit(`rl:otpverify:${hashToken(email)}`, 20, 3600);
  if (isTestLogin(email)) {
    if (!safeEqual(code.trim(), env().TEST_LOGIN_CODE)) throw new AuthError('invalid_code');
    return createGuestSession(email, locale, userAgent);
  }
  const [row] = await db().select().from(t.authTokens)
    .where(and(eq(t.authTokens.email, email), eq(t.authTokens.purpose, 'EMAIL_OTP'), isNull(t.authTokens.consumedAt)))
    .orderBy(desc(t.authTokens.createdAt)).limit(1);
  if (!row) throw new AuthError('invalid_code');
  if (row.expiresAt < new Date()) throw new AuthError('expired');
  if (row.attempts >= OTP_MAX_ATTEMPTS) throw new AuthError('too_many_attempts');
  if (row.tokenHash !== hashToken(`otp:${row.id}:${code.trim()}`)) {
    await db().update(t.authTokens).set({ attempts: sql`${t.authTokens.attempts} + 1` }).where(eq(t.authTokens.id, row.id));
    throw new AuthError('invalid_code');
  }
  // 조건부 갱신으로 동시 사용 경합에서도 한 번만 성공한다.
  const used = await db().update(t.authTokens).set({ consumedAt: new Date() })
    .where(and(eq(t.authTokens.id, row.id), isNull(t.authTokens.consumedAt))).returning({ id: t.authTokens.id });
  if (used.length === 0) throw new AuthError('invalid_code');
  return createGuestSession(email, locale, userAgent);
}

export async function createGuestSession(email: string, locale: string, userAgent: string | null): Promise<{ token: string; session: SessionInfo }> {
  const [guest] = await db().insert(t.guests).values({ email, locale, verifiedAt: new Date() })
    .onConflictDoUpdate({ target: t.guests.email, set: { verifiedAt: new Date() } }).returning();
  const token = randomBytes(32).toString('base64url');
  const [s] = await db().insert(t.sessions).values({
    tokenHash: hashToken(`session:${token}`), guestId: guest!.id, userAgent: userAgent?.slice(0, 200) ?? null,
    expiresAt: new Date(Date.now() + 30 * 24 * 3600_000),
  }).returning();
  return { token, session: { sessionId: s!.id, guestId: guest!.id, userId: null, email } };
}

export async function getSession(token: string | undefined | null): Promise<SessionInfo | null> {
  if (!token) return null;
  const [row] = await db().select({ s: t.sessions, guestEmail: t.guests.email, userEmail: t.users.email })
    .from(t.sessions)
    .leftJoin(t.guests, eq(t.guests.id, t.sessions.guestId))
    .leftJoin(t.users, eq(t.users.id, t.sessions.userId))
    .where(and(eq(t.sessions.tokenHash, hashToken(`session:${token}`)), isNull(t.sessions.revokedAt), gt(t.sessions.expiresAt, new Date())))
    .limit(1);
  if (!row) return null;
  const email = row.userEmail ?? row.guestEmail;
  if (!email) return null;
  return { sessionId: row.s.id, guestId: row.s.guestId, userId: row.s.userId, email };
}

export async function revokeSession(token: string): Promise<void> {
  await db().update(t.sessions).set({ revokedAt: new Date() }).where(eq(t.sessions.tokenHash, hashToken(`session:${token}`)));
}

const RESULT_LINK_DAYS = 7;

/** 메일에 넣는 만료형 재열람 링크 토큰(영구 공개 URL 을 쓰지 않는다). */
export async function issueResultAccessToken(orderId: string, email: string): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + RESULT_LINK_DAYS * 24 * 3600_000);
  await db().insert(t.authTokens).values({ purpose: 'RESULT_ACCESS', email, orderId, tokenHash: hashToken(`access:${token}`), expiresAt });
  return { token, expiresAt };
}

/** 링크 토큰 → 비회원 세션. 만료·삭제된 토큰은 거부한다. */
export async function redeemResultAccessToken(token: string, locale: string, userAgent: string | null): Promise<{ token: string; session: SessionInfo; orderId: string } | null> {
  const [row] = await db().select().from(t.authTokens)
    .where(and(eq(t.authTokens.tokenHash, hashToken(`access:${token}`)), eq(t.authTokens.purpose, 'RESULT_ACCESS'), isNull(t.authTokens.consumedAt)))
    .limit(1);
  if (!row || row.expiresAt < new Date() || !row.orderId) return null;
  const s = await createGuestSession(row.email, locale, userAgent);
  return { ...s, orderId: row.orderId };
}

/** 주문 삭제·환불 시 그 주문의 재열람 링크를 모두 무효화한다. */
export async function invalidateAccessTokens(orderId: string): Promise<void> {
  await db().update(t.authTokens).set({ consumedAt: new Date() })
    .where(and(eq(t.authTokens.orderId, orderId), eq(t.authTokens.purpose, 'RESULT_ACCESS'), isNull(t.authTokens.consumedAt)));
}

/** 내부 렌더링(PDF) 요청용 단기 서명. */
export function signInternal(payload: string, ttlSec = 300): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  return `${exp}.${createHmac('sha256', env().APP_SECRET).update(`internal:${payload}:${exp}`).digest('base64url')}`;
}
export function verifyInternal(payload: string, sig: string | undefined | null): boolean {
  if (!sig) return false;
  const [expStr, mac] = sig.split('.');
  const exp = Number(expStr);
  if (!mac || !Number.isFinite(exp) || exp < Date.now() / 1000) return false;
  return mac === createHmac('sha256', env().APP_SECRET).update(`internal:${payload}:${exp}`).digest('base64url');
}
