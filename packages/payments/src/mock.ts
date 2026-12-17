// 로컬 테스트 대역 결제사. 실제 PG 처럼 "우리 DB 와 독립된 진실"을 따로 보관해(주입받은 KV) 장애 복구 시험이 가능하다.
// 운영 모드에서는 이 공급자가 설정돼 있으면 앱이 시작을 거부한다(core/env.ts).
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import {
  PaymentDeclinedError, PaymentUnknownError, sameMoney,
  type CheckoutRequest, type CheckoutStart, type ConfirmRequest, type Money, type PaymentProvider,
  type ProviderPayment, type ProviderRefund, type RefundRequest, type WebhookEvent,
} from './types';

export interface MockKv {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export type MockScenario =
  | 'ok'
  | 'decline' // 카드 거절
  | 'confirm_timeout' // PG 는 승인했지만 응답이 유실됨
  | 'confirm_timeout_not_approved' // 응답 유실 + 실제로도 승인 안 됨
  | 'tamper_amount' // PG 가 승인한 금액이 주문과 다름
  | 'tamper_currency'
  | 'tamper_merchant'
  | 'tamper_order';

type MockPayment = {
  paymentKey: string;
  orderPublicNo: string;
  merchantId: string;
  amount: Money;
  status: 'CREATED' | 'AUTHORIZED' | 'APPROVED' | 'DECLINED' | 'CANCELED';
  confirmKeys: string[];
  refunds: { id: string; key: string; amount: Money }[];
  successUrl: string;
  failUrl: string;
};

export const MOCK_MERCHANT_ID = 'mock-mid-usd';

export function createMockProvider(opts: { kv: MockKv; appUrl: string; webhookSecret: string }): PaymentProvider & {
  /** 테스트 결제창에서 "승인"을 눌렀을 때: 카드 인증 완료 상태로 바꾸고 돌아갈 주소를 준다. */
  authorize(orderPublicNo: string, approve: boolean): Promise<{ redirectUrl: string }>;
  setScenario(orderPublicNo: string, s: MockScenario): Promise<void>;
  peek(orderPublicNo: string): Promise<MockPayment | null>;
  signWebhook(body: string): string;
} {
  const { kv } = opts;
  const pKey = (no: string) => `mockpg:payment:${no}`;
  const sKey = (no: string) => `mockpg:scenario:${no}`;
  const load = async (no: string): Promise<MockPayment | null> => {
    const v = await kv.get(pKey(no));
    return v ? (JSON.parse(v) as MockPayment) : null;
  };
  const save = (p: MockPayment) => kv.set(pKey(p.orderPublicNo), JSON.stringify(p));
  const scenario = async (no: string) => ((await kv.get(sKey(no))) ?? 'ok') as MockScenario;
  const sign = (body: string) => createHmac('sha256', opts.webhookSecret).update(body).digest('hex');

  const view = async (p: MockPayment | null): Promise<ProviderPayment> => {
    if (!p) return { status: 'NOT_FOUND', providerTxnId: null, orderPublicNo: null, merchantId: null, amount: null, raw: null };
    const sc = await scenario(p.orderPublicNo);
    // 변조 시나리오: PG 가 알려주는 사실이 주문과 다르게 보이도록 한다.
    const amount = sc === 'tamper_amount' ? { ...p.amount, amountMinor: p.amount.amountMinor - 100 }
      : sc === 'tamper_currency' ? { ...p.amount, currency: 'KRW' } : p.amount;
    return {
      status: p.status === 'APPROVED' ? 'APPROVED' : p.status === 'AUTHORIZED' ? 'AWAITING_CONFIRM'
        : p.status === 'DECLINED' ? 'FAILED' : p.status === 'CANCELED' ? 'CANCELED' : 'PENDING',
      providerTxnId: p.status === 'CREATED' ? null : p.paymentKey,
      orderPublicNo: sc === 'tamper_order' ? `${p.orderPublicNo}-X` : p.orderPublicNo,
      merchantId: sc === 'tamper_merchant' ? 'someone-else-mid' : p.merchantId,
      amount,
      raw: p,
    };
  };

  return {
    id: 'mock',
    isTestDouble: true,
    capabilities: { refund: true, partialRefund: true, webhook: true, inquiryByOrder: true, subscription: false },
    merchantFor: (currency) => (currency === 'USD' ? MOCK_MERCHANT_ID : null),

    async createCheckout(req: CheckoutRequest): Promise<CheckoutStart> {
      const existing = await load(req.orderPublicNo);
      if (!existing) {
        const paymentKey = `mockpay_${randomBytes(12).toString('hex')}`;
        await kv.set(`mockpg:bykey:${paymentKey}`, req.orderPublicNo);
        await save({
          paymentKey,
          orderPublicNo: req.orderPublicNo, merchantId: MOCK_MERCHANT_ID, amount: req.amount,
          status: 'CREATED', confirmKeys: [], refunds: [], successUrl: req.successUrl, failUrl: req.failUrl,
        });
      }
      return { kind: 'redirect', url: `${opts.appUrl}/${req.locale}/test-payment/${encodeURIComponent(req.orderPublicNo)}` };
    },

    async authorize(orderPublicNo, approve) {
      const p = await load(orderPublicNo);
      if (!p) throw new Error('모의 결제를 찾을 수 없습니다.');
      const sc = await scenario(orderPublicNo);
      if (!approve || sc === 'decline') {
        if (p.status === 'CREATED') { p.status = approve ? 'DECLINED' : 'CANCELED'; await save(p); }
        const u = new URL(p.failUrl);
        u.searchParams.set('code', approve ? 'CARD_DECLINED' : 'USER_CANCEL');
        u.searchParams.set('orderId', orderPublicNo);
        return { redirectUrl: u.toString() };
      }
      if (p.status === 'CREATED') { p.status = 'AUTHORIZED'; await save(p); }
      const u = new URL(p.successUrl);
      u.searchParams.set('paymentKey', p.paymentKey);
      u.searchParams.set('orderId', orderPublicNo);
      u.searchParams.set('amount', String(p.amount.amountMinor));
      return { redirectUrl: u.toString() };
    },

    async confirm(req: ConfirmRequest): Promise<ProviderPayment> {
      const p = await load(req.orderPublicNo);
      if (!p || p.paymentKey !== req.providerRef.paymentKey) throw new PaymentDeclinedError('NOT_FOUND_PAYMENT', '결제 정보를 찾을 수 없습니다.');
      const sc = await scenario(req.orderPublicNo);
      if (sc === 'confirm_timeout_not_approved') throw new PaymentUnknownError('mock: 승인 응답 유실(미승인)');
      if (p.status === 'DECLINED' || p.status === 'CANCELED') throw new PaymentDeclinedError('REJECT_CARD_PAYMENT', '거절된 결제입니다.');
      // 실제 PG 와 같이: 요청 금액이 인증 금액과 다르면 승인하지 않는다.
      if (!sameMoney(p.amount, req.amount)) throw new PaymentDeclinedError('AMOUNT_MISMATCH', '결제 금액이 일치하지 않습니다.');
      if (p.status === 'AUTHORIZED') p.status = 'APPROVED';
      if (!p.confirmKeys.includes(req.idempotencyKey)) p.confirmKeys.push(req.idempotencyKey);
      await save(p);
      if (sc === 'confirm_timeout') throw new PaymentUnknownError('mock: 승인 응답 유실(실제로는 승인됨)');
      return view(p);
    },

    async retrieve(req) {
      return view(await load(req.orderPublicNo));
    },

    async refund(req: RefundRequest): Promise<ProviderRefund> {
      // 주문번호를 모르므로 paymentKey 로 찾는 색인을 쓴다.
      const no = await kv.get(`mockpg:bykey:${req.providerTxnId}`);
      const p = no ? await load(no) : null;
      if (!p || p.status !== 'APPROVED') return { status: 'FAILED', providerRefundId: null, amount: null, raw: { reason: 'not approved' } };
      const dup = p.refunds.find((r) => r.key === req.idempotencyKey);
      if (dup) return { status: 'CONFIRMED', providerRefundId: dup.id, amount: dup.amount, raw: dup };
      const refunded = p.refunds.reduce((s, r) => s + r.amount.amountMinor, 0);
      const amount = req.amount ?? { ...p.amount, amountMinor: p.amount.amountMinor - refunded };
      if (amount.amountMinor <= 0 || refunded + amount.amountMinor > p.amount.amountMinor) return { status: 'FAILED', providerRefundId: null, amount: null, raw: { reason: 'exceeds' } };
      const r = { id: `mockrf_${randomBytes(8).toString('hex')}`, key: req.idempotencyKey, amount };
      p.refunds.push(r);
      await save(p);
      return { status: 'CONFIRMED', providerRefundId: r.id, amount, raw: r };
    },

    async verifyWebhook({ headers, rawBody }): Promise<WebhookEvent | null> {
      const given = headers['x-mock-signature'];
      if (!given) return null;
      const a = Buffer.from(given, 'hex');
      const b = Buffer.from(sign(rawBody), 'hex');
      if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
      const body = JSON.parse(rawBody) as { eventId: string; eventType: string; orderId: string; paymentKey: string };
      return { eventKey: body.eventId, eventType: body.eventType, orderPublicNo: body.orderId, providerTxnId: body.paymentKey, payload: body };
    },

    async setScenario(orderPublicNo, s) { await kv.set(sKey(orderPublicNo), s); },
    async peek(orderPublicNo) {
      const p = await load(orderPublicNo);
      if (p) await kv.set(`mockpg:bykey:${p.paymentKey}`, orderPublicNo);
      return p;
    },
    signWebhook: sign,
  };
}
