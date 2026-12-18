// 회원(이메일+비밀번호)과 장바구니.
// 가입·비밀번호 재설정은 이메일 코드로 소유를 확인한 뒤에만 된다. 회원 세션은 같은 이메일의 guest 행에도 묶여서,
// 가입 전에 그 이메일로 산 주문과 장바구니가 그대로 이어진다.
import { and, db, desc, eq, inArray, or, t } from '@kdna/db';
import { hash, verify } from '@node-rs/argon2';
import { randomBytes } from 'node:crypto';
import { AuthError, hashToken, normalizeEmail, verifyEmailOtp, type SessionInfo } from './auth';
import { redis } from './infra';
import { OrderError, createOrderLines, getProduct, validateLine, type Sellable } from './orders';

export class MemberError extends Error {
  override name = 'MemberError';
  constructor(public code: 'wrong_login' | 'weak_password' | 'rate_limited' | 'cart_duplicate' | 'cart_empty' | 'unauthenticated') { super(code); }
}

const okPassword = (p: string) => p.length >= 8 && p.length <= 200;

async function limit(key: string, max: number, windowSec: number): Promise<void> {
  const n = await redis().incr(key);
  if (n === 1) await redis().expire(key, windowSec);
  if (n > max) throw new MemberError('rate_limited');
}

/** 이메일 코드를 확인하고 비밀번호를 정한다. 처음이면 가입, 이미 회원이면 비밀번호 재설정이다. */
export async function registerWithCode(input: { email: string; code: string; password: string; locale: string; userAgent: string | null; displayName?: string | null }): Promise<{ token: string; session: SessionInfo; created: boolean }> {
  if (!okPassword(input.password)) throw new MemberError('weak_password');
  const { token, session } = await verifyEmailOtp(input.email, input.code, input.locale, input.userAgent); // 틀리면 여기서 끝난다
  const passwordHash = await hash(input.password);
  const [existing] = await db().select({ id: t.users.id }).from(t.users).where(eq(t.users.email, session.email));
  const name = input.displayName?.trim().slice(0, 80) || null;
  let userId: string;
  if (existing) {
    await db().update(t.users).set({ passwordHash, emailVerifiedAt: new Date(), deletedAt: null }).where(eq(t.users.id, existing.id));
    userId = existing.id;
    // 비밀번호가 바뀌면 다른 기기의 로그인은 끊는다.
    await db().update(t.sessions).set({ revokedAt: new Date() }).where(and(eq(t.sessions.userId, userId)));
  } else {
    const [u] = await db().insert(t.users).values({ email: session.email, passwordHash, emailVerifiedAt: new Date(), locale: input.locale, displayName: name }).returning({ id: t.users.id });
    userId = u!.id;
  }
  await db().update(t.guests).set({ linkedUserId: userId }).where(eq(t.guests.id, session.guestId!));
  await db().update(t.sessions).set({ userId }).where(eq(t.sessions.id, session.sessionId));
  return { token, session: { ...session, userId }, created: !existing };
}

/** 이메일+비밀번호 로그인. 틀린 이유(없는 계정·틀린 비밀번호)는 구분해서 알려주지 않는다. */
export async function loginWithPassword(input: { email: string; password: string; locale: string; userAgent: string | null; ip: string | null }): Promise<{ token: string; session: SessionInfo }> {
  let email: string;
  try { email = normalizeEmail(input.email); } catch { throw new MemberError('wrong_login'); }
  await limit(`rl:login:${hashToken(email)}`, 10, 900);
  if (input.ip) await limit(`rl:loginip:${hashToken(input.ip)}`, 60, 900);
  const [user] = await db().select().from(t.users).where(eq(t.users.email, email));
  const ok = !!user?.passwordHash && !user.deletedAt && (await verify(user.passwordHash, input.password).catch(() => false));
  if (!ok) throw new MemberError('wrong_login');
  const [guest] = await db().insert(t.guests).values({ email, locale: input.locale, verifiedAt: new Date(), linkedUserId: user!.id })
    .onConflictDoUpdate({ target: t.guests.email, set: { linkedUserId: user!.id } }).returning();
  const token = randomBytes(32).toString('base64url');
  const [s] = await db().insert(t.sessions).values({
    tokenHash: hashToken(`session:${token}`), userId: user!.id, guestId: guest!.id, userAgent: input.userAgent?.slice(0, 200) ?? null,
    expiresAt: new Date(Date.now() + 30 * 24 * 3600_000),
  }).returning();
  return { token, session: { sessionId: s!.id, guestId: guest!.id, userId: user!.id, email } };
}

// ───────────── 장바구니 ─────────────
export type CartLine = { id: string; product: Sellable; createdAt: Date };

function owner(session: SessionInfo | null): string {
  if (!session?.guestId) throw new MemberError('unauthenticated');
  return session.guestId;
}

export async function listCart(session: SessionInfo | null): Promise<CartLine[]> {
  if (!session?.guestId) return [];
  const rows = await db().select().from(t.cartItems).where(eq(t.cartItems.guestId, session.guestId)).orderBy(desc(t.cartItems.createdAt));
  const out: CartLine[] = [];
  for (const r of rows) {
    const product = await getProduct(r.productId);
    if (product) out.push({ id: r.id, product, createdAt: r.createdAt });
  }
  return out;
}

export async function cartCount(session: SessionInfo | null): Promise<number> {
  if (!session?.guestId) return 0;
  return (await db().select({ id: t.cartItems.id }).from(t.cartItems).where(eq(t.cartItems.guestId, session.guestId))).length;
}

/** 담기 전에 주문과 같은 검사를 한다. 같은 상품이나 같은 서비스가 이미 담겨 있으면 받지 않는다(입력이 섞인다). */
export async function addToCart(session: SessionInfo | null, productId: string, input: Record<string, unknown>): Promise<void> {
  const guestId = owner(session);
  const v = await validateLine({ productId, input });
  const current = await db().select().from(t.cartItems).where(eq(t.cartItems.guestId, guestId));
  if (current.length >= 12) throw new OrderError('invalid_state', 'cart full');
  for (const c of current) {
    const p = await getProduct(c.productId);
    const svcs = p ? (p.kind === 'BUNDLE' ? p.components.map((x) => x.serviceCode) : [p.serviceCode]) : [];
    if (c.productId === productId || svcs.some((s) => !!s && v.services.includes(s))) throw new MemberError('cart_duplicate');
  }
  await db().insert(t.cartItems).values({ guestId, productId, input: v.input });
}

export async function removeFromCart(session: SessionInfo | null, itemId: string): Promise<void> {
  const guestId = owner(session);
  if (!/^[0-9a-f-]{36}$/i.test(itemId)) return;
  await db().delete(t.cartItems).where(and(eq(t.cartItems.id, itemId), eq(t.cartItems.guestId, guestId)));
}

/** 장바구니 전체를 한 주문으로 만든다. 담긴 것은 결제가 확정될 때 비워진다. */
export async function checkoutCart(args: { session: SessionInfo | null; locale: string; consents: { kind: string; version: string }[]; ip?: string | null }): Promise<{ id: string; publicNo: string }> {
  const guestId = owner(args.session);
  const rows = await db().select().from(t.cartItems).where(eq(t.cartItems.guestId, guestId)).orderBy(t.cartItems.createdAt);
  if (rows.length === 0) throw new MemberError('cart_empty');
  return createOrderLines({ session: args.session!, lines: rows.map((r) => ({ productId: r.productId, input: r.input })), locale: args.locale, consents: args.consents, ip: args.ip });
}

/** 내 구매 내역(상품 이름을 붙여서). */
export async function listMyOrders(session: SessionInfo) {
  const orders = await db().select().from(t.orders)
    .where(or(session.guestId ? eq(t.orders.guestId, session.guestId) : undefined, session.userId ? eq(t.orders.userId, session.userId) : undefined))
    .orderBy(desc(t.orders.createdAt)).limit(100);
  const items = orders.length ? await db().select({ orderId: t.orderItems.orderId, productId: t.orderItems.productId, serviceCode: t.products.serviceCode, kind: t.products.kind })
    .from(t.orderItems).innerJoin(t.products, eq(t.products.id, t.orderItems.productId)).where(inArray(t.orderItems.orderId, orders.map((o) => o.id))) : [];
  return orders.map((o) => ({ ...o, items: items.filter((i) => i.orderId === o.id) }));
}
export { AuthError };
