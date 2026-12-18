// 주문·결제·이용권 지급의 단일 경로.
// 핵심 불변식
//  1) 성공 URL 은 승인 증거가 아니다. 서버 승인/조회 결과를 주문번호·금액·통화·상점과 대조한 뒤에만 지급한다.
//  2) 리다이렉트·웹훅·대조 작업 모두 settle() 한 곳으로 모인다. 이용권은 grantKey UNIQUE 로 주문당 한 번만 생긴다.
//  3) 외부(PG) 호출은 DB 트랜잭션 밖에서 한다. 결제 확정·이용권·outbox 는 한 트랜잭션에 쓴다.
//  4) 승인 응답을 못 받으면(CONFIRMING) 재청구하지 않고 조회로 복구한다.
import { and, db, desc, eq, inArray, isUniqueViolation, lt, sql, t, type Tx } from '@kdna/db';
import { SPECS, inputComplete, parseServiceInput, type ServiceCode } from '@kdna/engines/services';
import {
  PaymentDeclinedError, PaymentUnknownError, sameMoney, type CheckoutStart, type PaymentProvider, type ProviderId,
  type ProviderPayment,
} from '@kdna/payments';
import { randomBytes } from 'node:crypto';
import { hashToken, type SessionInfo } from './auth';
import { env } from './env';
import { paymentProviders } from './infra';

export class OrderError extends Error {
  override name = 'OrderError';
  constructor(public code: 'sales_locked' | 'not_found' | 'forbidden' | 'expired' | 'already_paid' | 'verifying' | 'provider_unavailable' | 'currency_not_approved' | 'invalid_state' | 'invalid_coupon', message?: string) { super(message ?? code); }
}

export async function audit(actor: string, action: string, target: string | null, detail?: unknown, tx?: Tx): Promise<void> {
  await (tx ?? db()).insert(t.auditEvents).values({ actor, action, target, detail: detail ?? null });
}

// ───────────── 상품 ─────────────
export type Sellable = {
  productId: string; kind: 'SINGLE' | 'BUNDLE' | 'SUBSCRIPTION'; serviceCode: string | null; tier: string;
  versionId: string; version: number; currency: string; amountMinor: number; spec: Record<string, unknown>;
  lockReason: string | null;
  components: { productId: string; serviceCode: string | null; tier: string; lockReason: string | null; amountMinor: number }[];
};

async function latestVersion(productId: string) {
  const [v] = await db().select().from(t.productVersions)
    .where(and(eq(t.productVersions.productId, productId), lt(t.productVersions.effectiveFrom, sql`now() + interval '1 second'`)))
    .orderBy(desc(t.productVersions.version)).limit(1);
  return v ?? null;
}

/** 상품과 현재 가격. 잠금 사유는 그대로 돌려준다(화면은 "준비 중"으로 보여주고 결제는 거부한다). */
export async function getProduct(productId: string): Promise<Sellable | null> {
  const [p] = await db().select().from(t.products).where(eq(t.products.id, productId));
  if (!p) return null;
  const v = await latestVersion(productId);
  if (!v) return null;
  const comps = await db().select({ c: t.products }).from(t.productComponents)
    .innerJoin(t.products, eq(t.products.id, t.productComponents.componentId))
    .where(eq(t.productComponents.bundleId, productId));
  const components: Sellable['components'] = [];
  for (const { c } of comps) {
    const cv = await latestVersion(c.id);
    components.push({ productId: c.id, serviceCode: c.serviceCode, tier: c.tier, lockReason: c.active ? c.salesLockReason : '판매 중지', amountMinor: cv?.amountMinor ?? 0 });
  }
  // 묶음 상품은 구성품 하나라도 잠겨 있으면 함께 잠긴다(미승인 카테고리를 묶음으로 우회하지 못하게).
  const lockReason = !p.active ? '판매 중지' : p.salesLockReason ?? components.find((c) => c.lockReason)?.lockReason ?? null;
  return {
    productId: p.id, kind: p.kind, serviceCode: p.serviceCode, tier: p.tier, versionId: v.id, version: v.version,
    currency: v.currency, amountMinor: v.amountMinor, spec: v.spec, lockReason, components,
  };
}

export async function listProducts(): Promise<Sellable[]> {
  const rows = await db().select({ id: t.products.id }).from(t.products).orderBy(t.products.sortOrder);
  const out: Sellable[] = [];
  for (const r of rows) {
    const p = await getProduct(r.id);
    if (p) out.push(p);
  }
  return out;
}

// ───────────── 주문 생성 ─────────────
function newPublicNo(): string {
  const d = new Date();
  const ymd = `${String(d.getUTCFullYear()).slice(2)}${String(d.getUTCMonth() + 1).padStart(2, '0')}${String(d.getUTCDate()).padStart(2, '0')}`;
  const alphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const rnd = [...randomBytes(8)].map((b) => alphabet[b % alphabet.length]).join('');
  return `KD-${ymd}-${rnd}`;
}

const ORDER_TTL_MIN = 60;

export type OrderLine = { productId: string; input: Record<string, unknown> };

/** 한 상품의 주문 가능 여부와 입력을 서버에서 검증한다. 장바구니에 담을 때와 주문을 만들 때 같은 검사를 쓴다. */
export async function validateLine(line: OrderLine): Promise<{ product: Sellable; input: Record<string, unknown>; services: string[]; testOrder: boolean }> {
  const product = await getProduct(line.productId);
  if (!product) throw new OrderError('not_found');
  // 잠긴 상품은 운영에서 주문할 수 없다. 테스트 모드에서는 구현된 서비스에 한해 모의 결제로만 시험 주문을 받는다.
  if (product.lockReason && !canTestLocked(product, env().APP_MODE)) throw new OrderError('sales_locked', product.lockReason);
  // 서버에서 입력을 다시 검증한다(클라이언트가 보낸 가격·권한은 받지 않는다). 지원하지 않는 입력은 결제 전에 여기서 막힌다.
  const services = [...new Set(product.kind === 'BUNDLE' ? product.components.map((c) => c.serviceCode!) : [product.serviceCode!])];
  const input: Record<string, unknown> = {};
  for (const svc of services) {
    const raw = line.input[svc];
    // 사진 서비스는 결제한 뒤에 사진을 올린다(입력 없이 주문하고, 이용권이 입력 대기로 생긴다).
    if (raw === undefined || raw === null) { if (product.kind !== 'BUNDLE' && !SPECS[svc as ServiceCode]?.photos) throw new OrderError('invalid_state', 'input required'); continue; }
    input[svc] = parseServiceInput(svc as ServiceCode, raw);
  }
  return { product, input, services, testOrder: !!product.lockReason };
}

export async function createOrder(args: {
  session: SessionInfo; productId: string; locale: string; country?: string | null;
  input: Record<string, unknown>; consents: { kind: string; version: string }[]; ip?: string | null; couponCode?: string | null;
}): Promise<{ id: string; publicNo: string }> {
  return createOrderLines({ ...args, lines: [{ productId: args.productId, input: args.input }] });
}

/** 여러 상품을 한 주문·한 번의 결제로 묶는다(장바구니). 같은 서비스가 두 상품에 겹치면 입력이 섞이므로 받지 않는다. 쿠폰은 한 상품 주문에만 쓴다. */
export async function createOrderLines(args: {
  session: SessionInfo; lines: OrderLine[]; locale: string; country?: string | null;
  consents: { kind: string; version: string }[]; ip?: string | null; couponCode?: string | null;
}): Promise<{ id: string; publicNo: string }> {
  if (args.lines.length === 0 || args.lines.length > 12) throw new OrderError('invalid_state', 'lines');
  const checked: Awaited<ReturnType<typeof validateLine>>[] = [];
  const seen = new Set<string>();
  const input: Record<string, unknown> = {};
  for (const line of args.lines) {
    const v = await validateLine(line);
    for (const svc of v.services) { if (seen.has(svc)) throw new OrderError('invalid_state', 'duplicate service'); seen.add(svc); }
    Object.assign(input, v.input);
    checked.push(v);
  }
  const currency = checked[0]!.product.currency;
  if (checked.some((c) => c.product.currency !== currency)) throw new OrderError('invalid_state', 'mixed currency');
  const single = checked.length === 1 ? checked[0]!.product : null;
  const subtotal = checked.reduce((n, c) => n + c.product.amountMinor, 0);
  const retainDays = Math.max(...checked.map((c) => Number(c.product.spec.retainDays ?? 365)));
  // 쿠폰: 금액은 서버가 계산한다. 사용 횟수는 주문을 만들 때 잡아 두고, 결제 없이 만료되면 돌려준다.
  if (args.couponCode && !single) throw new OrderError('invalid_coupon');
  const quote = args.couponCode && single ? await quoteCoupon(args.couponCode, single) : null;
  if (args.couponCode && !quote) throw new OrderError('invalid_coupon');
  const total = subtotal - (quote?.discountMinor ?? 0);
  const snapshot = {
    capturedAt: new Date().toISOString(),
    items: checked.map(({ product }) => ({ productId: product.productId, versionId: product.versionId, version: product.version, unitAmountMinor: product.amountMinor, spec: product.spec })),
    displayCurrency: currency,
    chargeCurrency: currency,
    fx: null, // 표시 통화와 청구 통화가 같다. 다른 통화 표시는 참고용이며 청구하지 않는다.
    tax: { amountMinor: 0, note: '세금 미징수(국가별 검토표 확정 전)' },
    discounts: quote ? [{ code: quote.code, amountMinor: quote.discountMinor }] : [],
    retainDays,
    testOrder: checked.some((c) => c.testOrder),
  };
  return db().transaction(async (tx) => {
    if (quote) {
      const took = await tx.update(t.coupons).set({ redeemed: sql`${t.coupons.redeemed} + 1` })
        .where(and(eq(t.coupons.id, quote.id), sql`(${t.coupons.maxRedemptions} is null or ${t.coupons.redeemed} < ${t.coupons.maxRedemptions})`)).returning({ id: t.coupons.id });
      if (took.length === 0) throw new OrderError('invalid_coupon');
    }
    const [order] = await tx.insert(t.orders).values({
      publicNo: newPublicNo(), guestId: args.session.guestId, userId: args.session.userId, email: args.session.email,
      locale: args.locale, country: args.country ?? null, currency,
      subtotalMinor: subtotal, discountMinor: quote?.discountMinor ?? 0, totalMinor: total, snapshot, input,
      expiresAt: new Date(Date.now() + ORDER_TTL_MIN * 60_000),
    }).returning({ id: t.orders.id, publicNo: t.orders.publicNo });
    for (const { product } of checked) {
      await tx.insert(t.orderItems).values({
        orderId: order!.id, productId: product.productId, productVersionId: product.versionId,
        unitAmountMinor: product.amountMinor, totalMinor: single ? total : product.amountMinor,
      });
    }
    for (const c of args.consents) {
      await tx.insert(t.consents).values({ guestId: args.session.guestId, userId: args.session.userId, kind: c.kind, version: c.version, granted: true, locale: args.locale, ip: args.ip ?? null });
    }
    await audit(actorOf(args.session), 'order.created', order!.id, { products: checked.map((c) => c.product.productId), totalMinor: total, coupon: quote?.code ?? null }, tx);
    return order!;
  });
}

export const MIN_CHARGE_MINOR = 50;
/** 쿠폰 견적. 쓸 수 없는 쿠폰이면 null. 할인 뒤 금액이 최소 결제액 아래로 내려가지 않게 자른다. */
export async function quoteCoupon(codeRaw: string, product: Pick<Sellable, 'amountMinor' | 'currency'>): Promise<{ id: string; code: string; discountMinor: number; totalMinor: number } | null> {
  const code = codeRaw.trim().toUpperCase();
  if (!/^[A-Z0-9-]{3,32}$/.test(code)) return null;
  const [c] = await db().select().from(t.coupons).where(eq(t.coupons.code, code));
  const now = new Date();
  if (!c || !c.active || (c.startsAt && c.startsAt > now) || (c.endsAt && c.endsAt < now) || (c.maxRedemptions !== null && c.redeemed >= c.maxRedemptions)) return null;
  if (c.amountOffMinor && c.currency !== product.currency) return null;
  const raw = c.percentOff ? Math.floor((product.amountMinor * c.percentOff) / 100) : c.amountOffMinor ?? 0;
  const discountMinor = Math.max(0, Math.min(raw, product.amountMinor - MIN_CHARGE_MINOR));
  return discountMinor > 0 ? { id: c.id, code, discountMinor, totalMinor: product.amountMinor - discountMinor } : null;
}

/** 입력부터 결과까지 구현된 서비스. 여기에 없는 서비스는 테스트 모드에서도 주문할 수 없다. */
export const IMPLEMENTED_SERVICES: readonly string[] = ['kname', 'ksaju', 'klove', 'kdream', 'khistory', 'ktravel', 'kface', 'kpalm', 'kbeauty', 'kphoto'];
export function canTestLocked(product: Pick<Sellable, 'kind' | 'serviceCode' | 'components'>, mode: string): boolean {
  if (mode === 'production' || product.kind === 'SUBSCRIPTION') return false;
  const services = product.kind === 'BUNDLE' ? product.components.map((c) => c.serviceCode) : [product.serviceCode];
  return services.every((c) => !!c && IMPLEMENTED_SERVICES.includes(c));
}

/** 결제가 끝났고 아직 전액 환불되지 않은 주문 상태. 회수되지 않은 이용권은 이 상태들에서 계속 진행된다. */
export const ACTIVE_ORDER_STATUSES: readonly string[] = ['PAID', 'PARTIALLY_REFUNDED', 'REFUND_REQUESTED'];

export const actorOf = (s: SessionInfo) => (s.userId ? `user:${s.userId}` : `guest:${s.guestId}`);

export async function getOrderForSession(orderRef: string, session: SessionInfo | null) {
  const isUuid = /^[0-9a-f-]{36}$/i.test(orderRef);
  const [order] = await db().select().from(t.orders).where(isUuid ? eq(t.orders.id, orderRef) : eq(t.orders.publicNo, orderRef));
  if (!order) throw new OrderError('not_found');
  // 타인 주문 접근 차단: 세션의 주체가 주문의 주체와 같아야 한다. 존재 여부도 알려주지 않는다.
  const owns = !!session && ((order.guestId && order.guestId === session.guestId) || (order.userId && order.userId === session.userId));
  if (!owns) throw new OrderError('not_found');
  return order;
}

// ───────────── 결제 시작 ─────────────
function provider(id: string): PaymentProvider {
  const p = paymentProviders().get(id as ProviderId);
  if (!p) throw new OrderError('provider_unavailable');
  return p;
}

export async function startPayment(orderId: string, providerId: string, session: SessionInfo): Promise<{ attemptId: string; start: CheckoutStart }> {
  const order = await getOrderForSession(orderId, session);
  if (order.status === 'PAID') throw new OrderError('already_paid');
  if (order.status !== 'PENDING_PAYMENT') throw new OrderError('invalid_state');
  if (order.expiresAt && order.expiresAt < new Date()) throw new OrderError('expired');
  // 시험 주문은 모의 결제로만 받는다(미승인 상품의 실판매 차단).
  if ((order.snapshot as { testOrder?: boolean }).testOrder && providerId !== 'mock') throw new OrderError('sales_locked');
  const p = provider(providerId);
  const merchantId = p.merchantFor(order.currency);
  if (!merchantId) throw new OrderError('currency_not_approved');

  const attempts = await db().select().from(t.paymentAttempts).where(eq(t.paymentAttempts.orderId, order.id)).orderBy(desc(t.paymentAttempts.createdAt));
  // 승인 결과를 확인 중인 시도가 있으면 새로 청구하지 않는다.
  if (attempts.some((a) => a.status === 'CONFIRMING')) throw new OrderError('verifying');
  let attempt = attempts.find((a) => a.provider === providerId && (a.status === 'CREATED' || a.status === 'REDIRECTED'));
  if (!attempt) {
    [attempt] = await db().insert(t.paymentAttempts).values({
      orderId: order.id, provider: providerId, merchantId, currency: order.currency, amountMinor: order.totalMinor,
      idempotencyKey: `pay:${order.id}:${attempts.length + 1}`,
    }).returning();
  }
  const base = `${env().APP_URL}/api/payments/return/${providerId}`;
  const start = await p.createCheckout({
    orderPublicNo: order.publicNo, amount: { currency: order.currency, amountMinor: order.totalMinor },
    description: `KOREA DNA ${order.publicNo}`, email: order.email, locale: order.locale,
    successUrl: `${base}?result=success&o=${order.publicNo}`, failUrl: `${base}?result=fail&o=${order.publicNo}`,
    idempotencyKey: attempt!.idempotencyKey,
  });
  await db().update(t.paymentAttempts).set({
    status: 'REDIRECTED',
    rawResponse: start.kind === 'paypal_approve' ? { providerRef: { paypalOrderId: start.paypalOrderId } } : attempt!.rawResponse,
  }).where(and(eq(t.paymentAttempts.id, attempt!.id), inArray(t.paymentAttempts.status, ['CREATED', 'REDIRECTED'])));
  return { attemptId: attempt!.id, start };
}

// ───────────── 결제 확정(단일 경로) ─────────────
export type SettleOutcome = 'paid' | 'already_paid' | 'mismatch' | 'duplicate_canceled' | 'pending' | 'failed' | 'verifying';

type AttemptRow = typeof t.paymentAttempts.$inferSelect;
type OrderRow = typeof t.orders.$inferSelect;

function providerRefOf(a: AttemptRow): Record<string, string> {
  return ((a.rawResponse as { providerRef?: Record<string, string> } | null)?.providerRef) ?? {};
}

/** 이용권 지급 목록: 단품은 1개, 묶음은 구성품마다 1개. 입력이 없으면 WAITING_INPUT 으로 대기한다. */
async function plannedEntitlements(order: OrderRow, tx: Tx) {
  const items = await tx.select().from(t.orderItems).where(eq(t.orderItems.orderId, order.id));
  const out: { grantKey: string; serviceCode: string; tier: string; input: Record<string, unknown> | null; ready: boolean; allocatedMinor: number }[] = [];
  for (const item of items) {
    const [p] = await tx.select().from(t.products).where(eq(t.products.id, item.productId));
    const parts = p!.kind === 'BUNDLE'
      ? (await tx.select({ c: t.products }).from(t.productComponents).innerJoin(t.products, eq(t.products.id, t.productComponents.componentId)).where(eq(t.productComponents.bundleId, p!.id))).map((x) => x.c)
      : [p!];
    // 환불 배분: 품목 금액을 구성품 수로 나누고 나머지는 앞에서부터 1씩 더한다(주문 당시 기준으로 저장).
    const base = Math.floor(item.totalMinor / parts.length);
    let rest = item.totalMinor - base * parts.length;
    parts.forEach((c, i) => {
      const svc = c.serviceCode!;
      const input = (order.input as Record<string, Record<string, unknown> | undefined>)[svc] ?? null;
      out.push({ grantKey: `${order.id}:${item.productId}:${svc}:${i}`, serviceCode: svc, tier: c.tier, input, ready: inputComplete(svc as ServiceCode, input), allocatedMinor: base + (rest-- > 0 ? 1 : 0) });
    });
  }
  return out;
}

/**
 * PG 가 알려준 사실(pp)을 주문과 대조하고, 맞으면 결제 확정 + 이용권 지급 + outbox 를 한 트랜잭션으로 기록한다.
 * 몇 번을, 어떤 순서로 불러도 이용권은 한 번만 생긴다.
 */
export async function settle(attemptId: string, pp: ProviderPayment): Promise<SettleOutcome> {
  const [attempt] = await db().select().from(t.paymentAttempts).where(eq(t.paymentAttempts.id, attemptId));
  if (!attempt) throw new OrderError('not_found');
  const [order] = await db().select().from(t.orders).where(eq(t.orders.id, attempt.orderId));
  if (!order) throw new OrderError('not_found');

  if (pp.status === 'FAILED' || pp.status === 'CANCELED') {
    await db().update(t.paymentAttempts).set({ status: pp.status === 'FAILED' ? 'FAILED' : 'CANCELED', failureCode: pp.failureCode ?? null, failureMessage: pp.failureMessage ?? null })
      .where(and(eq(t.paymentAttempts.id, attempt.id), inArray(t.paymentAttempts.status, ['CREATED', 'REDIRECTED', 'CONFIRMING'])));
    return 'failed';
  }
  if (pp.status !== 'APPROVED') return 'pending';

  // 대조: 주문번호·금액·통화·상점
  const expected = { currency: order.currency, amountMinor: order.totalMinor };
  const mismatches: string[] = [];
  if (pp.orderPublicNo !== order.publicNo) mismatches.push('order');
  if (!sameMoney(pp.amount, expected)) mismatches.push(pp.amount?.currency !== expected.currency ? 'currency' : 'amount');
  if (pp.merchantId !== attempt.merchantId) mismatches.push('merchant');
  if (!pp.providerTxnId) mismatches.push('txn');
  if (mismatches.length) {
    const changed = await db().update(t.paymentAttempts).set({ status: 'MISMATCH', failureCode: `MISMATCH_${mismatches.join('_').toUpperCase()}`, rawResponse: { providerRef: providerRefOf(attempt), provider: pp.raw } })
      .where(and(eq(t.paymentAttempts.id, attempt.id), inArray(t.paymentAttempts.status, ['CREATED', 'REDIRECTED', 'CONFIRMING']))).returning({ id: t.paymentAttempts.id });
    if (changed.length) {
      await audit('system', 'payment.mismatch', order.id, { attemptId, mismatches, expected, got: { order: pp.orderPublicNo, amount: pp.amount, merchant: pp.merchantId } });
      // 돈이 실제로 승인됐다면 그 거래를 취소한다(지급은 하지 않는다).
      if (pp.providerTxnId) await cancelStrayApproval(attempt, pp.providerTxnId, 'mismatch');
    }
    return 'mismatch';
  }

  try {
    const outcome = await db().transaction(async (tx): Promise<SettleOutcome> => {
      const [locked] = await tx.select().from(t.orders).where(eq(t.orders.id, order.id)).for('update');
      const [a] = await tx.select().from(t.paymentAttempts).where(eq(t.paymentAttempts.id, attempt.id)).for('update');
      if (a!.status === 'APPROVED') return 'already_paid';
      if (locked!.status !== 'PENDING_PAYMENT') {
        // 이미 다른 시도로 결제된 주문에 또 실승인이 들어왔다 → 중복분 취소 대상.
        return locked!.status === 'PAID' ? 'duplicate_canceled' : 'failed';
      }
      await tx.update(t.paymentAttempts).set({ status: 'APPROVED', providerTxnId: pp.providerTxnId, approvedAt: new Date(), rawResponse: { providerRef: providerRefOf(a!), provider: pp.raw } })
        .where(eq(t.paymentAttempts.id, a!.id));
      const retainDays = Number((locked!.snapshot as { retainDays?: number }).retainDays ?? 365);
      await tx.update(t.orders).set({ status: 'PAID', paidAt: new Date(), retainUntil: new Date(Date.now() + retainDays * 86400_000) }).where(eq(t.orders.id, locked!.id));
      for (const e of await plannedEntitlements(locked!, tx)) {
        const [ent] = await tx.insert(t.entitlements).values({
          orderId: locked!.id, grantKey: e.grantKey, serviceCode: e.serviceCode, tier: e.tier, input: e.input,
          status: e.ready ? 'READY' : 'WAITING_INPUT', allocatedMinor: e.allocatedMinor,
        }).returning({ id: t.entitlements.id });
        if (e.ready) {
          const [job] = await tx.insert(t.generationJobs).values({ entitlementId: ent!.id, serviceCode: e.serviceCode }).returning({ id: t.generationJobs.id });
          await tx.insert(t.outboxEvents).values({ topic: 'fulfill', dedupeKey: `fulfill:${job!.id}`, payload: { jobId: job!.id } });
        }
      }
      // 결제된 상품은 장바구니에서 뺀다(결제에 실패하면 장바구니는 그대로 남는다).
      if (locked!.guestId) {
        const bought = (await tx.select({ p: t.orderItems.productId }).from(t.orderItems).where(eq(t.orderItems.orderId, locked!.id))).map((x) => x.p);
        if (bought.length) await tx.delete(t.cartItems).where(and(eq(t.cartItems.guestId, locked!.guestId), inArray(t.cartItems.productId, bought)));
      }
      await tx.insert(t.outboxEvents).values({ topic: 'email.order_paid', dedupeKey: `email.order_paid:${locked!.id}`, payload: { orderId: locked!.id } });
      await audit('system', 'payment.settled', locked!.id, { attemptId: a!.id, provider: a!.provider, txn: pp.providerTxnId }, tx);
      return 'paid';
    });
    if (outcome === 'duplicate_canceled') {
      await db().update(t.paymentAttempts).set({ status: 'CANCELED', failureCode: 'DUPLICATE_APPROVAL', providerTxnId: pp.providerTxnId })
        .where(and(eq(t.paymentAttempts.id, attempt.id), inArray(t.paymentAttempts.status, ['CREATED', 'REDIRECTED', 'CONFIRMING'])));
      await cancelStrayApproval(attempt, pp.providerTxnId!, 'duplicate');
    }
    return outcome;
  } catch (e) {
    // 같은 PG 거래가 이미 다른 행에 반영됐거나 이용권이 이미 있다 → 이미 처리된 것으로 본다.
    if (isUniqueViolation(e)) return 'already_paid';
    throw e;
  }
}

/** 지급하지 않을 실승인(불일치·중복)을 PG 에서 취소하고 감사기록을 남긴다. 한 번만 실행된다. */
async function cancelStrayApproval(attempt: AttemptRow, providerTxnId: string, why: 'mismatch' | 'duplicate'): Promise<void> {
  const dedupeKey = `stray:${attempt.id}`;
  try {
    await db().insert(t.refunds).values({ orderId: attempt.orderId, paymentAttemptId: attempt.id, dedupeKey, amountMinor: attempt.amountMinor, currency: attempt.currency, reason: `자동 취소: ${why}`, requestedBy: 'system', status: 'SUBMITTED' });
  } catch (e) {
    if (isUniqueViolation(e)) return;
    throw e;
  }
  try {
    const r = await provider(attempt.provider).refund({ providerTxnId, amount: null, reason: `auto-cancel: ${why}`, idempotencyKey: dedupeKey });
    await db().update(t.refunds).set({ status: r.status === 'CONFIRMED' ? 'CONFIRMED' : r.status === 'PENDING' ? 'SUBMITTED' : 'FAILED', providerRefundId: r.providerRefundId, confirmedAt: r.status === 'CONFIRMED' ? new Date() : null })
      .where(eq(t.refunds.dedupeKey, dedupeKey));
    await audit('system', `payment.${why}_canceled`, attempt.orderId, { attemptId: attempt.id, providerTxnId, refund: r.status });
  } catch (e) {
    await db().update(t.refunds).set({ status: 'FAILED' }).where(eq(t.refunds.dedupeKey, dedupeKey));
    await audit('system', `payment.${why}_cancel_failed`, attempt.orderId, { attemptId: attempt.id, error: (e as Error).message });
  }
}

/** 브라우저가 결제 후 돌아왔을 때. 쿼리 값은 힌트일 뿐이고 금액은 우리 주문에서 가져온다. */
export async function handlePaymentReturn(providerId: string, orderPublicNo: string, params: Record<string, string>): Promise<SettleOutcome> {
  const [order] = await db().select().from(t.orders).where(eq(t.orders.publicNo, orderPublicNo));
  if (!order) throw new OrderError('not_found');
  if (order.status === 'PAID') return 'already_paid';
  const [attempt] = await db().select().from(t.paymentAttempts)
    .where(and(eq(t.paymentAttempts.orderId, order.id), eq(t.paymentAttempts.provider, providerId)))
    .orderBy(desc(t.paymentAttempts.createdAt)).limit(1);
  if (!attempt) throw new OrderError('not_found');
  if (attempt.status === 'APPROVED') return 'already_paid';
  if (attempt.status === 'MISMATCH' || attempt.status === 'FAILED' || attempt.status === 'CANCELED') return attempt.status === 'MISMATCH' ? 'mismatch' : 'failed';

  // 돌아온 주소의 금액·주문번호가 주문과 다르면 승인 요청 자체를 하지 않는다.
  if (params.amount !== undefined && Number(params.amount) !== toProviderAmount(order.totalMinor, order.currency, providerId)) {
    await db().update(t.paymentAttempts).set({ status: 'MISMATCH', failureCode: 'MISMATCH_RETURN_AMOUNT' }).where(eq(t.paymentAttempts.id, attempt.id));
    await audit('system', 'payment.mismatch', order.id, { attemptId: attempt.id, mismatches: ['return_amount'], got: params.amount });
    return 'mismatch';
  }
  if (params.orderId !== undefined && params.orderId !== order.publicNo) {
    await db().update(t.paymentAttempts).set({ status: 'MISMATCH', failureCode: 'MISMATCH_RETURN_ORDER' }).where(eq(t.paymentAttempts.id, attempt.id));
    return 'mismatch';
  }
  const providerRef = { ...providerRefOf(attempt), ...pick(params, ['paymentKey', 'token', 'PayerID']) };
  // 승인 요청 전에 "확인 중"으로 표시한다. 응답이 유실돼도 이 상태가 남아 대조 작업이 이어받는다.
  const claimed = await db().update(t.paymentAttempts).set({ status: 'CONFIRMING', rawResponse: { providerRef } })
    .where(and(eq(t.paymentAttempts.id, attempt.id), inArray(t.paymentAttempts.status, ['CREATED', 'REDIRECTED']))).returning({ id: t.paymentAttempts.id });
  if (claimed.length === 0) return syncAttempt(attempt.id);
  return confirmAndSettle(attempt.id, order, providerRef);
}

function pick(o: Record<string, string>, keys: string[]): Record<string, string> {
  return Object.fromEntries(keys.filter((k) => o[k] !== undefined).map((k) => [k, o[k]!]));
}
/** 리다이렉트 쿼리의 amount 표기(모의 결제는 최소단위 정수, 토스는 소수 표기 금액). */
function toProviderAmount(minor: number, currency: string, providerId: string): number {
  if (providerId === 'mock') return minor;
  const zero = ['KRW', 'JPY'].includes(currency);
  return zero ? minor : minor / 100;
}

async function confirmAndSettle(attemptId: string, order: OrderRow, providerRef: Record<string, string>): Promise<SettleOutcome> {
  const [attempt] = await db().select().from(t.paymentAttempts).where(eq(t.paymentAttempts.id, attemptId));
  try {
    const pp = await provider(attempt!.provider).confirm({
      orderPublicNo: order.publicNo, amount: { currency: order.currency, amountMinor: order.totalMinor },
      providerRef, idempotencyKey: attempt!.idempotencyKey,
    });
    return await settle(attemptId, pp);
  } catch (e) {
    if (e instanceof PaymentUnknownError) return 'verifying'; // CONFIRMING 유지 → 조회로 복구
    if (e instanceof PaymentDeclinedError) {
      await db().update(t.paymentAttempts).set({ status: 'FAILED', failureCode: e.code, failureMessage: e.message.slice(0, 300) })
        .where(and(eq(t.paymentAttempts.id, attemptId), eq(t.paymentAttempts.status, 'CONFIRMING')));
      return 'failed';
    }
    throw e;
  }
}

/** PG 조회로 시도의 사실을 확인해 반영한다. 웹훅·대조 작업·"확인 중" 화면이 모두 이것을 부른다. */
export async function syncAttempt(attemptId: string): Promise<SettleOutcome> {
  const [attempt] = await db().select().from(t.paymentAttempts).where(eq(t.paymentAttempts.id, attemptId));
  if (!attempt) throw new OrderError('not_found');
  if (attempt.status === 'APPROVED') return 'already_paid';
  if (attempt.status === 'MISMATCH') return 'mismatch';
  const [order] = await db().select().from(t.orders).where(eq(t.orders.id, attempt.orderId));
  const p = provider(attempt.provider);
  let pp: ProviderPayment;
  try {
    pp = await p.retrieve({ orderPublicNo: order!.publicNo, providerTxnId: attempt.providerTxnId, providerRef: providerRefOf(attempt) });
  } catch (e) {
    if (e instanceof PaymentUnknownError) return 'verifying';
    throw e;
  }
  // 리다이렉트가 누락돼 승인 요청을 못 보낸 결제(카드 인증만 끝난 상태)는 여기서 승인까지 진행한다.
  if (pp.status === 'AWAITING_CONFIRM' && order!.status === 'PENDING_PAYMENT' && pp.providerTxnId) {
    const ref = { ...providerRefOf(attempt), paymentKey: pp.providerTxnId };
    await db().update(t.paymentAttempts).set({ status: 'CONFIRMING', rawResponse: { providerRef: ref } })
      .where(and(eq(t.paymentAttempts.id, attempt.id), inArray(t.paymentAttempts.status, ['CREATED', 'REDIRECTED', 'CONFIRMING'])));
    return confirmAndSettle(attempt.id, order!, ref);
  }
  if (pp.status === 'NOT_FOUND' || pp.status === 'PENDING' || pp.status === 'AWAITING_CONFIRM') {
    // 확인 중이던 시도가 PG 에 없거나 진행되지 않았고 충분히 오래됐으면 실패로 닫아 재결제를 허용한다.
    if (attempt.status === 'CONFIRMING' && Date.now() - attempt.updatedAt.getTime() > 15 * 60_000) {
      await db().update(t.paymentAttempts).set({ status: 'FAILED', failureCode: 'CONFIRM_NOT_COMPLETED' })
        .where(and(eq(t.paymentAttempts.id, attempt.id), eq(t.paymentAttempts.status, 'CONFIRMING')));
      return 'failed';
    }
    return attempt.status === 'CONFIRMING' ? 'verifying' : 'pending';
  }
  return settle(attempt.id, pp);
}

/** 웹훅: 서명 검증 → 중복 제거 → 조회로 사실 확인 후 반영. 웹훅 본문의 상태를 그대로 믿지 않는다. */
export async function handleWebhook(providerId: string, headers: Record<string, string>, rawBody: string): Promise<'ignored_invalid' | 'duplicate' | 'processed' | 'no_order'> {
  const p = provider(providerId);
  const ev = await p.verifyWebhook({ headers, rawBody });
  if (!ev) return 'ignored_invalid';
  try {
    await db().insert(t.paymentEvents).values({ provider: providerId, eventKey: ev.eventKey, eventType: ev.eventType, orderPublicNo: ev.orderPublicNo, payload: ev.payload as object, verified: true });
  } catch (e) {
    if (isUniqueViolation(e)) return 'duplicate';
    throw e;
  }
  if (!ev.orderPublicNo) return 'no_order';
  const [order] = await db().select().from(t.orders).where(eq(t.orders.publicNo, ev.orderPublicNo));
  if (!order) return 'no_order';
  const attempts = await db().select().from(t.paymentAttempts)
    .where(and(eq(t.paymentAttempts.orderId, order.id), eq(t.paymentAttempts.provider, providerId))).orderBy(desc(t.paymentAttempts.createdAt));
  for (const a of attempts) {
    if (a.status === 'CREATED' || a.status === 'REDIRECTED' || a.status === 'CONFIRMING') await syncAttempt(a.id);
  }
  await db().update(t.paymentEvents).set({ processedAt: new Date() }).where(and(eq(t.paymentEvents.provider, providerId), eq(t.paymentEvents.eventKey, ev.eventKey)));
  return 'processed';
}

/** 대조 작업: 끝나지 않은 결제 시도를 PG 와 맞추고, 기한이 지난 미결제 주문을 닫는다. */
export async function reconcilePayments(olderThanMs = 60_000): Promise<{ checked: number; settled: number; expired: number }> {
  const cutoff = new Date(Date.now() - olderThanMs);
  const pending = await db().select({ id: t.paymentAttempts.id }).from(t.paymentAttempts)
    .where(and(inArray(t.paymentAttempts.status, ['REDIRECTED', 'CONFIRMING']), lt(t.paymentAttempts.updatedAt, cutoff))).limit(100);
  let settled = 0;
  for (const a of pending) {
    try { if ((await syncAttempt(a.id)) === 'paid') settled++; } catch { /* 다음 주기에 다시 */ }
  }
  const expired = await db().update(t.orders).set({ status: 'EXPIRED' })
    .where(and(eq(t.orders.status, 'PENDING_PAYMENT'), lt(t.orders.expiresAt, new Date(Date.now() - 30 * 60_000)),
      sql`not exists (select 1 from payment_attempts pa where pa.order_id = ${t.orders.id} and pa.status in ('REDIRECTED','CONFIRMING'))`))
    .returning({ id: t.orders.id, snapshot: t.orders.snapshot });
  // 결제 없이 만료된 주문이 잡아 둔 쿠폰 사용 횟수를 돌려준다.
  for (const o of expired) for (const d of ((o.snapshot as { discounts?: { code: string }[] }).discounts ?? [])) {
    await db().update(t.coupons).set({ redeemed: sql`greatest(${t.coupons.redeemed} - 1, 0)` }).where(eq(t.coupons.code, d.code));
  }
  return { checked: pending.length, settled, expired: expired.length };
}

// ───────────── 결제 후 입력(묶음 상품의 대기 이용권, 궁합 상대 초대) ─────────────
/** 대기 중인 이용권에 입력을 채우고 생성 작업을 건다. 이미 시작된 이용권에는 아무 일도 하지 않는다(한 번만 실행). */
async function activateEntitlement(entitlementId: string, input: Record<string, unknown>): Promise<boolean> {
  return db().transaction(async (tx) => {
    const changed = await tx.update(t.entitlements).set({ input, status: 'READY' })
      .where(and(eq(t.entitlements.id, entitlementId), eq(t.entitlements.status, 'WAITING_INPUT'))).returning({ id: t.entitlements.id, serviceCode: t.entitlements.serviceCode });
    if (changed.length === 0) return false;
    const [job] = await tx.insert(t.generationJobs).values({ entitlementId, serviceCode: changed[0]!.serviceCode }).onConflictDoNothing().returning({ id: t.generationJobs.id });
    if (job) await tx.insert(t.outboxEvents).values({ topic: 'fulfill', dedupeKey: `fulfill:${job.id}`, payload: { jobId: job.id } }).onConflictDoNothing();
    return true;
  });
}

async function ownedWaitingEntitlement(entitlementId: string, session: SessionInfo | null) {
  const [ent] = await db().select().from(t.entitlements).where(eq(t.entitlements.id, entitlementId));
  if (!ent) throw new OrderError('not_found');
  const order = await getOrderForSession(ent.orderId, session); // 타인 주문이면 not_found
  if (!ACTIVE_ORDER_STATUSES.includes(order.status) || ent.status !== 'WAITING_INPUT') throw new OrderError('invalid_state');
  return { ent, order };
}

/** 묶음 상품에서 아직 입력하지 않은 서비스의 정보를 채운다. 정보가 갖춰진 항목부터 자동으로 실행된다. */
export async function submitEntitlementInput(entitlementId: string, session: SessionInfo | null, raw: unknown): Promise<'started' | 'waiting'> {
  const { ent } = await ownedWaitingEntitlement(entitlementId, session);
  const input = parseServiceInput(ent.serviceCode as ServiceCode, raw);
  if (!inputComplete(ent.serviceCode as ServiceCode, input)) {
    await db().update(t.entitlements).set({ input }).where(and(eq(t.entitlements.id, ent.id), eq(t.entitlements.status, 'WAITING_INPUT')));
    return 'waiting';
  }
  await activateEntitlement(ent.id, input);
  return 'started';
}

const LOVE_INVITE_DAYS = 7;
/** 궁합: 상대가 직접 동의하고 입력할 만료형 초대 링크 토큰을 만든다. */
export async function createLoveInvite(entitlementId: string, session: SessionInfo | null): Promise<{ token: string; expiresAt: Date }> {
  const { ent, order } = await ownedWaitingEntitlement(entitlementId, session);
  if (ent.serviceCode !== 'klove') throw new OrderError('invalid_state');
  const token = randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + LOVE_INVITE_DAYS * 86400_000);
  await db().insert(t.authTokens).values({ purpose: 'LOVE_INVITE', email: order.email, orderId: ent.id, tokenHash: hashToken(`love:${token}`), expiresAt });
  return { token, expiresAt };
}

async function liveInvite(token: string) {
  const [row] = await db().select().from(t.authTokens).where(and(eq(t.authTokens.tokenHash, hashToken(`love:${token}`)), eq(t.authTokens.purpose, 'LOVE_INVITE')));
  if (!row || row.consumedAt || row.expiresAt < new Date() || !row.orderId) return null;
  const [ent] = await db().select().from(t.entitlements).where(eq(t.entitlements.id, row.orderId));
  if (!ent || ent.status !== 'WAITING_INPUT') return null;
  return { row, ent };
}
/** 초대가 유효한지와 관계 종류만 알려준다(초대한 사람의 출생 정보는 주지 않는다). */
export async function peekLoveInvite(token: string): Promise<{ relation: string } | null> {
  const inv = await liveInvite(token);
  return inv ? { relation: String((inv.ent.input as { relation?: string } | null)?.relation ?? 'couple') } : null;
}
/** 상대가 동의하고 자기 출생 정보를 입력한다. 링크는 한 번만 쓸 수 있다. */
export async function acceptLoveInvite(token: string, partnerRaw: unknown, consent: boolean): Promise<void> {
  if (!consent) throw new OrderError('invalid_state', 'consent required');
  const inv = await liveInvite(token);
  if (!inv) throw new OrderError('not_found');
  const mine = inv.ent.input as { relation: string; me: Record<string, unknown> };
  const input = parseServiceInput('klove', { ...mine.me, relation: mine.relation, sex: undefined, partner: partnerRaw });
  const used = await db().update(t.authTokens).set({ consumedAt: new Date() }).where(and(eq(t.authTokens.id, inv.row.id), sql`${t.authTokens.consumedAt} is null`)).returning({ id: t.authTokens.id });
  if (used.length === 0) throw new OrderError('not_found');
  await activateEntitlement(inv.ent.id, input);
  await audit('partner', 'love.partner_consented', inv.ent.id, { consent: true });
}
