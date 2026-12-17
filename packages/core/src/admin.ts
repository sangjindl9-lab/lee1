// 관리자: 로그인(비밀번호 + TOTP MFA), 역할별 권한(서버 집행), 감사 로그, 운영 조회·조치, 내보내기.
import { verify } from '@node-rs/argon2';
import { and, db, desc, eq, gt, isNull, sql, t } from '@kdna/db';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { hashToken } from './auth';
import { env } from './env';
import { fulfillQueue } from './infra';
import { audit, OrderError } from './orders';
import { enqueueFulfill } from './outbox';

export type AdminRole = 'SUPER' | 'OPERATIONS' | 'SUPPORT' | 'CONTENT' | 'FINANCE' | 'READONLY';
export type Permission = 'dashboard.read' | 'orders.read' | 'orders.export' | 'refunds.write' | 'jobs.retry' | 'emails.resend' | 'products.read' | 'products.write' | 'tickets.read' | 'tickets.write' | 'audit.read' | 'admins.write';
const ALL: Permission[] = ['dashboard.read', 'orders.read', 'orders.export', 'refunds.write', 'jobs.retry', 'emails.resend', 'products.read', 'products.write', 'tickets.read', 'tickets.write', 'audit.read', 'admins.write'];
export const ROLE_PERMISSIONS: Record<AdminRole, readonly Permission[]> = {
  SUPER: ALL,
  OPERATIONS: ['dashboard.read', 'orders.read', 'jobs.retry', 'emails.resend', 'products.read', 'products.write', 'tickets.read', 'audit.read'],
  SUPPORT: ['dashboard.read', 'orders.read', 'emails.resend', 'tickets.read', 'tickets.write'],
  CONTENT: ['dashboard.read', 'products.read'],
  FINANCE: ['dashboard.read', 'orders.read', 'orders.export', 'refunds.write', 'audit.read'],
  READONLY: ['dashboard.read', 'orders.read', 'products.read', 'tickets.read', 'audit.read'],
};
export const can = (role: AdminRole, p: Permission) => ROLE_PERMISSIONS[role].includes(p);

export class AdminError extends Error {
  override name = 'AdminError';
  constructor(public code: 'invalid_login' | 'mfa_required' | 'invalid_code' | 'forbidden' | 'unauthenticated' | 'rate_limited') { super(code); }
}

// ── TOTP (RFC 6238: HMAC-SHA1, 30초, 6자리) ──
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32(buf: Buffer): string {
  let bits = ''; for (const b of buf) bits += b.toString(2).padStart(8, '0');
  return (bits.match(/.{1,5}/g) ?? []).map((c) => B32[parseInt(c.padEnd(5, '0'), 2)]).join('');
}
function unbase32(s: string): Buffer {
  const bits = [...s.replace(/=+$/, '').toUpperCase()].map((c) => B32.indexOf(c).toString(2).padStart(5, '0')).join('');
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}
export function totp(secretB32: string, atMs = Date.now(), step = 0): string {
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(atMs / 30000) + step));
  const h = createHmac('sha1', unbase32(secretB32)).update(counter).digest();
  const o = h[h.length - 1]! & 0xf;
  return String(((h[o]! & 0x7f) << 24 | h[o + 1]! << 16 | h[o + 2]! << 8 | h[o + 3]!) % 1_000_000).padStart(6, '0');
}
const totpOk = (secret: string, code: string) => [-1, 0, 1].some((s) => { const a = Buffer.from(totp(secret, Date.now(), s)); const b = Buffer.from(code.trim()); return a.length === b.length && timingSafeEqual(a, b); });

const key = () => createHash('sha256').update(`admin-totp:${env().APP_SECRET}`).digest();
function seal(plain: string): string {
  const iv = randomBytes(12); const c = createCipheriv('aes-256-gcm', key(), iv);
  const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return [iv, c.getAuthTag(), enc].map((b) => b.toString('base64url')).join('.');
}
function unseal(sealed: string): string {
  const [iv, tag, enc] = sealed.split('.').map((x) => Buffer.from(x, 'base64url'));
  const d = createDecipheriv('aes-256-gcm', key(), iv!); d.setAuthTag(tag!);
  return Buffer.concat([d.update(enc!), d.final()]).toString('utf8');
}

export type AdminSession = { sessionId: string; adminId: string; loginId: string; role: AdminRole; mfaEnrolled: boolean; mfaPassed: boolean };
const fails = new Map<string, { n: number; until: number }>();

/** 1단계: 아이디·비밀번호. 성공해도 MFA 를 통과하기 전까지는 아무 권한이 없다. */
export async function adminLogin(loginId: string, password: string): Promise<{ token: string }> {
  const f = fails.get(loginId);
  if (f && f.n >= 5 && f.until > Date.now()) throw new AdminError('rate_limited');
  const [a] = await db().select().from(t.adminUsers).where(and(eq(t.adminUsers.loginId, loginId), isNull(t.adminUsers.disabledAt)));
  if (!a || !(await verify(a.passwordHash, password))) {
    fails.set(loginId, { n: (f?.n ?? 0) + 1, until: Date.now() + 10 * 60_000 });
    await audit(`admin-login:${loginId.slice(0, 40)}`, 'admin.login_failed', null);
    throw new AdminError('invalid_login');
  }
  fails.delete(loginId);
  const token = randomBytes(32).toString('base64url');
  await db().insert(t.adminSessions).values({ adminId: a.id, tokenHash: hashToken(`admin:${token}`), expiresAt: new Date(Date.now() + 8 * 3600_000) });
  return { token };
}

export async function getAdminSession(token: string | undefined | null): Promise<AdminSession | null> {
  if (!token) return null;
  const [row] = await db().select({ s: t.adminSessions, a: t.adminUsers }).from(t.adminSessions).innerJoin(t.adminUsers, eq(t.adminUsers.id, t.adminSessions.adminId))
    .where(and(eq(t.adminSessions.tokenHash, hashToken(`admin:${token}`)), isNull(t.adminSessions.revokedAt), gt(t.adminSessions.expiresAt, new Date()), isNull(t.adminUsers.disabledAt)));
  if (!row) return null;
  return { sessionId: row.s.id, adminId: row.a.id, loginId: row.a.loginId, role: row.a.role, mfaEnrolled: !!row.a.mfaEnabledAt, mfaPassed: !!row.s.mfaPassedAt };
}

/** MFA 등록 시작: 인증 앱에 넣을 비밀값을 만든다(아직 등록되지 않은 계정만). */
export async function adminMfaBegin(token: string): Promise<{ secret: string; uri: string }> {
  const s = await getAdminSession(token);
  if (!s) throw new AdminError('unauthenticated');
  if (s.mfaEnrolled) throw new AdminError('forbidden');
  const secret = base32(randomBytes(20));
  await db().update(t.adminUsers).set({ totpSecretEnc: seal(secret) }).where(eq(t.adminUsers.id, s.adminId));
  return { secret, uri: `otpauth://totp/KOREA%20DNA:${encodeURIComponent(s.loginId)}?secret=${secret}&issuer=KOREA%20DNA` };
}

/** 2단계: TOTP 코드 확인. 첫 확인이면 등록을 마친다. */
export async function adminMfaVerify(token: string, code: string): Promise<void> {
  const s = await getAdminSession(token);
  if (!s) throw new AdminError('unauthenticated');
  const [a] = await db().select().from(t.adminUsers).where(eq(t.adminUsers.id, s.adminId));
  if (!a?.totpSecretEnc || !totpOk(unseal(a.totpSecretEnc), code)) { await audit(`admin:${s.adminId}`, 'admin.mfa_failed', null); throw new AdminError('invalid_code'); }
  if (!a.mfaEnabledAt) await db().update(t.adminUsers).set({ mfaEnabledAt: new Date() }).where(eq(t.adminUsers.id, a.id));
  await db().update(t.adminSessions).set({ mfaPassedAt: new Date() }).where(eq(t.adminSessions.id, s.sessionId));
  await db().update(t.adminUsers).set({ lastLoginAt: new Date() }).where(eq(t.adminUsers.id, a.id));
  await audit(`admin:${s.adminId}`, 'admin.login', null);
}

export async function adminLogout(token: string): Promise<void> {
  await db().update(t.adminSessions).set({ revokedAt: new Date() }).where(eq(t.adminSessions.tokenHash, hashToken(`admin:${token}`)));
}

/** 모든 관리자 기능의 입구: MFA 를 통과한 세션이고 역할에 권한이 있어야 한다. */
export async function requireAdmin(token: string | undefined | null, permission: Permission): Promise<AdminSession> {
  const s = await getAdminSession(token);
  if (!s) throw new AdminError('unauthenticated');
  if (!s.mfaPassed) throw new AdminError('mfa_required');
  if (!can(s.role, permission)) { await audit(`admin:${s.adminId}`, 'admin.forbidden', permission); throw new AdminError('forbidden'); }
  return s;
}

// ── 조회 ──
export async function adminDashboard() {
  const r = await db().execute<Record<string, number>>(sql`select
    (select count(*) from orders)::int as orders,
    (select count(*) from orders where status = 'PAID')::int as paid,
    (select count(*) from orders where status in ('REFUNDED','PARTIALLY_REFUNDED'))::int as refunded_orders,
    (select coalesce(sum(total_minor),0) from orders where paid_at is not null and currency = 'USD')::int as gross_usd_minor,
    (select coalesce(sum(amount_minor),0) from refunds where status = 'CONFIRMED' and currency = 'USD')::int as refunds_usd_minor,
    (select count(*) from payment_attempts where status = 'CONFIRMING')::int as confirming,
    (select count(*) from payment_attempts where status = 'MISMATCH')::int as mismatches,
    (select count(*) from generation_jobs where status in ('QUEUED','RUNNING','FAILED_RETRYABLE'))::int as jobs_open,
    (select count(*) from generation_jobs where status = 'FAILED_FINAL')::int as jobs_failed,
    (select count(*) from entitlements where status = 'WAITING_INPUT')::int as waiting_input,
    (select coalesce(sum(actual_cost_cents),0) from generation_jobs)::int as ai_cost_cents,
    (select count(*) from email_messages where status = 'FAILED')::int as emails_failed,
    (select count(*) from email_messages where status = 'SENT')::int as emails_sent,
    (select count(*) from tickets where status = 'open')::int as tickets_open,
    (select count(*) from outbox_events where dispatched_at is null)::int as outbox_pending,
    (select coalesce(sum(count),0) from free_usage where day = to_char(now() at time zone 'utc','YYYY-MM-DD'))::int as free_today`);
  const byCountry = await db().execute<{ locale: string; n: number; minor: number }>(sql`select locale, count(*)::int as n, coalesce(sum(total_minor),0)::int as minor from orders where paid_at is not null group by locale order by minor desc limit 16`);
  let queue: Record<string, number> = {};
  try { queue = await fulfillQueue().getJobCounts('waiting', 'active', 'delayed', 'failed'); } catch { /* Redis 장애 시 비워 둔다 */ }
  return { stats: r.rows[0]!, byLocale: byCountry.rows, queue };
}

export async function adminListOrders(limit = 100) {
  return db().select().from(t.orders).orderBy(desc(t.orders.createdAt)).limit(limit);
}
/** 주문 상세. 사진 원본·개인 결과 본문은 운영자에게 기본 노출하지 않는다(상태와 메타만). 이메일은 일부만 보인다. */
export async function adminOrderDetail(orderId: string) {
  const [order] = await db().select().from(t.orders).where(eq(t.orders.id, orderId));
  if (!order) throw new OrderError('not_found');
  const [attempts, entitlements, refunds, emails, audits] = await Promise.all([
    db().select().from(t.paymentAttempts).where(eq(t.paymentAttempts.orderId, orderId)).orderBy(t.paymentAttempts.createdAt),
    db().select({ e: t.entitlements, j: t.generationJobs }).from(t.entitlements).leftJoin(t.generationJobs, eq(t.generationJobs.entitlementId, t.entitlements.id)).where(eq(t.entitlements.orderId, orderId)),
    db().select().from(t.refunds).where(eq(t.refunds.orderId, orderId)).orderBy(t.refunds.createdAt),
    db().select().from(t.emailMessages).where(eq(t.emailMessages.orderId, orderId)).orderBy(t.emailMessages.createdAt),
    db().select().from(t.auditEvents).where(eq(t.auditEvents.target, orderId)).orderBy(desc(t.auditEvents.createdAt)).limit(50),
  ]);
  return { order, attempts, entitlements, refunds, emails, audits };
}
export const maskEmail = (e: string) => e.replace(/^(.{2})[^@]*(@.*)$/, '$1***$2');

/** 최종 실패한 작업을 다시 큐에 넣는다. */
export async function adminRetryJob(admin: AdminSession, jobId: string): Promise<void> {
  const changed = await db().update(t.generationJobs).set({ status: 'QUEUED', lastError: null, finishedAt: null }).where(and(eq(t.generationJobs.id, jobId), sql`${t.generationJobs.status} in ('FAILED_FINAL','FAILED_RETRYABLE','CANCELED')`)).returning({ e: t.generationJobs.entitlementId });
  if (changed.length === 0) return;
  await db().update(t.entitlements).set({ status: 'READY' }).where(and(eq(t.entitlements.id, changed[0]!.e), eq(t.entitlements.status, 'FAILED')));
  await enqueueFulfill(jobId);
  await audit(`admin:${admin.adminId}`, 'job.retry', jobId);
}

/** 가격 변경: 새 버전을 추가한다(기존 주문은 주문 당시 버전을 계속 참조). */
export async function adminSetPrice(admin: AdminSession, productId: string, amountMinor: number): Promise<void> {
  if (!Number.isInteger(amountMinor) || amountMinor < 50 || amountMinor > 100_000_00) throw new OrderError('invalid_state');
  const [last] = await db().select().from(t.productVersions).where(eq(t.productVersions.productId, productId)).orderBy(desc(t.productVersions.version)).limit(1);
  if (!last) throw new OrderError('not_found');
  await db().insert(t.productVersions).values({ productId, version: last.version + 1, currency: last.currency, amountMinor, spec: last.spec, createdBy: `admin:${admin.adminId}` });
  await audit(`admin:${admin.adminId}`, 'product.price_changed', productId, { from: last.amountMinor, to: amountMinor });
}
/** 판매 잠금·해제. 해제는 엔진 검증과 PG 계약 확인 뒤에만 해야 하므로 사유를 감사 로그에 남긴다. */
export async function adminSetLock(admin: AdminSession, productId: string, reason: string | null, note: string): Promise<void> {
  await db().update(t.products).set({ salesLockReason: reason }).where(eq(t.products.id, productId));
  await audit(`admin:${admin.adminId}`, reason ? 'product.locked' : 'product.unlocked', productId, { reason, note });
}

export async function adminListTickets() { return db().select().from(t.tickets).orderBy(desc(t.tickets.createdAt)).limit(200); }
export async function adminAnswerTicket(admin: AdminSession, id: string, answer: string): Promise<void> {
  await db().update(t.tickets).set({ answer: answer.slice(0, 4000), status: 'answered' }).where(eq(t.tickets.id, id));
  await audit(`admin:${admin.adminId}`, 'ticket.answered', id);
}
export async function adminAudit(limit = 200) { return db().select().from(t.auditEvents).orderBy(desc(t.auditEvents.createdAt)).limit(limit); }

/** CSV 칸: 수식 주입 방지(=,+,-,@,탭,CR 로 시작하면 작은따옴표를 붙인다)와 따옴표 처리. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : v instanceof Date ? v.toISOString() : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export async function adminOrdersCsv(): Promise<string> {
  const rows = await db().select().from(t.orders).orderBy(desc(t.orders.createdAt)).limit(5000);
  const head = ['order_no', 'status', 'currency', 'total_minor', 'locale', 'country', 'email', 'created_at', 'paid_at'];
  return '\uFEFF' + [head.join(','), ...rows.map((o) => [o.publicNo, o.status, o.currency, o.totalMinor, o.locale, o.country, maskEmail(o.email), o.createdAt, o.paidAt].map(csvCell).join(','))].join('\r\n');
}

export async function adminListCoupons() { return db().select().from(t.coupons).orderBy(desc(t.coupons.createdAt)).limit(200); }
/** 쿠폰 만들기: 정률(1~90%) 또는 정액 중 하나. 무료(100%) 쿠폰은 만들 수 없다(최소 결제액이 남는다). */
export async function adminCreateCoupon(admin: AdminSession, a: { code: string; percentOff?: number | null; amountOffMinor?: number | null; maxRedemptions?: number | null; endsAt?: Date | null }): Promise<void> {
  const code = a.code.trim().toUpperCase();
  const pct = a.percentOff ?? null; const amt = a.amountOffMinor ?? null;
  if (!/^[A-Z0-9-]{3,32}$/.test(code) || (pct === null) === (amt === null) || (pct !== null && (!Number.isInteger(pct) || pct < 1 || pct > 90)) || (amt !== null && (!Number.isInteger(amt) || amt < 1))) throw new OrderError('invalid_state');
  await db().insert(t.coupons).values({ code, percentOff: pct, amountOffMinor: amt, currency: amt ? 'USD' : null, maxRedemptions: a.maxRedemptions ?? null, endsAt: a.endsAt ?? null });
  await audit(`admin:${admin.adminId}`, 'coupon.created', code, { percentOff: pct, amountOffMinor: amt, maxRedemptions: a.maxRedemptions ?? null });
}
export async function adminSetCouponActive(admin: AdminSession, id: string, active: boolean): Promise<void> {
  await db().update(t.coupons).set({ active }).where(eq(t.coupons.id, id));
  await audit(`admin:${admin.adminId}`, active ? 'coupon.enabled' : 'coupon.disabled', id);
}
