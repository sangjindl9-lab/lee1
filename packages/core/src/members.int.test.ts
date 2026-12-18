// 회원(가입·로그인)과 장바구니(여러 상품 한 번에 결제) 통합 시험.
import { execFileSync } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

process.env.DATABASE_URL = (process.env.DATABASE_URL ?? 'postgresql://kdna:kdna@127.0.0.1:54329/kdna').replace(/\/kdna$/, '/kdna_test');
process.env.APP_MODE = 'local';
process.env.PAYMENT_PROVIDERS = 'mock';
process.env.TEST_LOGIN_EMAIL = 'member@koreadna.test';
process.env.TEST_LOGIN_CODE = '135790';

const { closeDb, db, eq, t } = await import('@kdna/db');
const core = await import('./index');
type Mock = ReturnType<typeof import('@kdna/payments').createMockProvider>;
const mock = () => core.paymentProviders().get('mock') as Mock;
const EMAIL = 'member@koreadna.test';
const KNAME = { kname: { originalName: 'Emma Wilson', themes: ['wisdom'] } };
const KDREAM = { kdream: { text: 'I saw a dragon rising from clear water beside a mountain, and a magpie sang.', symbols: ['dragon'], mood: 'calm' } };
const SAJU = { ksaju: { calendar: 'solar', date: '1990-05-15', time: '14:30', timeZone: 'Asia/Seoul', sex: 'female', name: 'Emma' } };

beforeAll(async () => {
  const opts = { cwd: new URL('../../db', import.meta.url).pathname, env: process.env, stdio: 'pipe' as const };
  execFileSync('npx', ['tsx', 'src/reset.ts'], opts);
  execFileSync('npx', ['tsx', 'src/migrate.ts'], opts);
  execFileSync('npx', ['tsx', 'src/seed.ts'], opts);
  // 앞선 실행이 남긴 시도 횟수 제한을 지운다(같은 시험 계정을 다시 쓴다).
  const r = core.redis();
  for (const pattern of ['rl:login:*', 'rl:loginip:*', 'rl:otpverify:*']) { const keys = await r.keys(pattern); if (keys.length) await r.del(...keys); }
}, 120_000);
afterAll(async () => { await closeDb(); core.redis().disconnect(); });

describe('회원', () => {
  it('코드가 틀리면 가입되지 않고, 비밀번호가 짧으면 거부된다', async () => {
    await expect(core.registerWithCode({ email: EMAIL, code: '000000', password: 'long-enough-pw', locale: 'en', userAgent: null })).rejects.toThrow();
    await expect(core.registerWithCode({ email: EMAIL, code: '135790', password: 'short', locale: 'en', userAgent: null })).rejects.toThrow('weak_password');
    expect(await db().select().from(t.users).where(eq(t.users.email, EMAIL))).toHaveLength(0);
  });

  it('가입 전에 같은 이메일로 산 주문이 가입 뒤 구매 내역에 남는다', async () => {
    const guest = await core.createGuestSession(EMAIL, 'en', null);
    const before = await core.createOrder({ session: guest.session, productId: 'kname', locale: 'en', input: KNAME, consents: [] });
    const reg = await core.registerWithCode({ email: EMAIL, code: '135790', password: 'first-password-1', locale: 'en', userAgent: null, displayName: 'Emma' });
    expect(reg.created).toBe(true);
    expect(reg.session.userId).toBeTruthy();
    const mine = await core.listMyOrders(reg.session);
    expect(mine.map((o) => o.id)).toContain(before.id);
    expect(mine[0]!.items[0]!.productId).toBe('kname');
    // 세션 토큰으로 다시 읽어도 회원 세션이다
    expect((await core.getSession(reg.token))!.userId).toBe(reg.session.userId);
  });

  it('비밀번호 로그인: 맞으면 되고, 틀리거나 없는 계정은 같은 오류다', async () => {
    const ok = await core.loginWithPassword({ email: 'Member@koreadna.test', password: 'first-password-1', locale: 'en', userAgent: null, ip: null });
    expect(ok.session.userId).toBeTruthy();
    expect(ok.session.guestId).toBeTruthy();
    await expect(core.loginWithPassword({ email: EMAIL, password: 'wrong-password', locale: 'en', userAgent: null, ip: null })).rejects.toThrow('wrong_login');
    await expect(core.loginWithPassword({ email: 'nobody@koreadna.test', password: 'first-password-1', locale: 'en', userAgent: null, ip: null })).rejects.toThrow('wrong_login');
  });

  it('비밀번호를 다시 정하면 이전 비밀번호와 이전 로그인은 끊긴다', async () => {
    const old = await core.loginWithPassword({ email: EMAIL, password: 'first-password-1', locale: 'en', userAgent: null, ip: null });
    const reset = await core.registerWithCode({ email: EMAIL, code: '135790', password: 'second-password-2', locale: 'en', userAgent: null });
    expect(reset.created).toBe(false);
    expect(await core.getSession(old.token)).toBeNull();
    await expect(core.loginWithPassword({ email: EMAIL, password: 'first-password-1', locale: 'en', userAgent: null, ip: null })).rejects.toThrow('wrong_login');
    expect((await core.loginWithPassword({ email: EMAIL, password: 'second-password-2', locale: 'en', userAgent: null, ip: null })).session.email).toBe(EMAIL);
  });
});

describe('Google 로그인', () => {
  it('새 Google 계정은 가입되고, 다시 로그인하면 같은 회원이다', async () => {
    const a = await core.loginWithGoogle({ sub: 'g-sub-1', email: 'Gina@example.test', emailVerified: true, name: 'Gina', locale: 'en', userAgent: null });
    expect(a.created).toBe(true);
    const b = await core.loginWithGoogle({ sub: 'g-sub-1', email: 'changed@example.test', emailVerified: true, locale: 'en', userAgent: null });
    expect(b.created).toBe(false);
    expect(b.session.userId).toBe(a.session.userId);
    expect(b.session.email).toBe('gina@example.test'); // 회원 기록의 이메일을 따른다
  });
  it('같은 이메일의 기존 회원에 연결되고 구매 내역이 이어진다', async () => {
    const g = await core.loginWithGoogle({ sub: 'g-sub-member', email: EMAIL, emailVerified: true, locale: 'en', userAgent: null });
    expect(g.created).toBe(false);
    expect((await core.listMyOrders(g.session)).length).toBeGreaterThan(0);
    // 비밀번호 로그인도 그대로 된다
    expect((await core.loginWithPassword({ email: EMAIL, password: 'second-password-2', locale: 'en', userAgent: null, ip: null })).session.userId).toBe(g.session.userId);
  });
  it('Google 이 확인하지 않은 이메일, 다른 Google 계정에 묶인 이메일은 거부한다', async () => {
    await expect(core.loginWithGoogle({ sub: 'g-sub-x', email: 'unverified@example.test', emailVerified: false, locale: 'en', userAgent: null })).rejects.toThrow('wrong_login');
    await expect(core.loginWithGoogle({ sub: 'g-sub-other', email: EMAIL, emailVerified: true, locale: 'en', userAgent: null })).rejects.toThrow('wrong_login');
    expect(await db().select().from(t.users).where(eq(t.users.email, 'unverified@example.test'))).toHaveLength(0);
  });
});

describe('장바구니', () => {
  it('담기·중복 거부·삭제, 그리고 남의 장바구니는 건드릴 수 없다', async () => {
    const me = (await core.loginWithPassword({ email: EMAIL, password: 'second-password-2', locale: 'en', userAgent: null, ip: null })).session;
    const other = (await core.createGuestSession('other@example.test', 'en', null)).session;
    await expect(core.addToCart(null, 'kname', KNAME)).rejects.toThrow('unauthenticated');
    await expect(core.addToCart(me, 'kname', { kname: { originalName: '' } })).rejects.toThrow(); // 입력 검증은 주문과 같다
    await core.addToCart(me, 'kname', KNAME);
    await core.addToCart(me, 'ksaju_basic', SAJU);
    await expect(core.addToCart(me, 'kname', KNAME)).rejects.toThrow('cart_duplicate');
    await expect(core.addToCart(me, 'ksaju_premium', SAJU)).rejects.toThrow('cart_duplicate'); // 같은 서비스의 다른 등급
    expect(await core.cartCount(me)).toBe(2);
    const lines = await core.listCart(me);
    await core.removeFromCart(other, lines[0]!.id);
    expect(await core.cartCount(me)).toBe(2);
    await core.removeFromCart(me, lines.find((l) => l.product.productId === 'ksaju_basic')!.id);
    expect(await core.cartCount(me)).toBe(1);
    expect(await core.listCart(other)).toHaveLength(0);
  });

  it('장바구니 전체가 한 주문·한 번의 결제가 되고, 결제되면 비워지며 상품마다 이용권이 생긴다', async () => {
    const me = (await core.loginWithPassword({ email: EMAIL, password: 'second-password-2', locale: 'en', userAgent: null, ip: null })).session;
    await core.addToCart(me, 'kdream', KDREAM);
    const products = await core.listProducts();
    const price = (id: string) => products.find((p) => p.productId === id)!.amountMinor;
    const order = await core.checkoutCart({ session: me, locale: 'en', consents: [{ kind: 'terms', version: 't' }] });
    const [row] = await db().select().from(t.orders).where(eq(t.orders.id, order.id));
    expect(row!.totalMinor).toBe(price('kname') + price('kdream'));
    expect(row!.userId).toBe(me.userId);
    expect(await db().select().from(t.orderItems).where(eq(t.orderItems.orderId, order.id))).toHaveLength(2);
    expect(await core.cartCount(me)).toBe(2); // 결제 전에는 그대로 남는다

    await core.startPayment(order.id, 'mock', me);
    const { redirectUrl } = await mock().authorize(order.publicNo, true);
    expect(await core.handlePaymentReturn('mock', order.publicNo, Object.fromEntries(new URL(redirectUrl).searchParams))).toBe('paid');
    expect(await core.cartCount(me)).toBe(0);
    const ents = await db().select().from(t.entitlements).where(eq(t.entitlements.orderId, order.id));
    expect(ents.map((e) => e.serviceCode).sort()).toEqual(['kdream', 'kname']);
    expect(ents.reduce((n, e) => n + e.allocatedMinor, 0)).toBe(row!.totalMinor);
    await expect(core.checkoutCart({ session: me, locale: 'en', consents: [] })).rejects.toThrow('cart_empty');
  });
});
