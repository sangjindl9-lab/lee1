// 토스페이먼츠 해외 카드(+토스 경유 PayPal) 어댑터.
// 근거 문서(2026-12-17 확인):
//  - 해외 결제: https://docs.tosspayments.com/guides/v2/learn/foreign-payment
//      · MID 하나는 통화 하나만 가진다. USD MID = 해외 카드(USD)·PayPal, KRW MID = 국내 카드·해외 카드(KRW).
//      · 결제위젯 setAmount() 로 통화를 정하고 renderPaymentMethods() 에 외화결제 variantKey 를 넣는다.
//  - 웹훅: https://docs.tosspayments.com/reference/using-api/webhook-events
//      · 서명 헤더 tosspayments-webhook-signature: "{본문}:{tosspayments-webhook-transmission-time}" 을 보안 키로 HMAC-SHA256.
//        헤더의 v1: 값(쉼표로 여러 개 가능)을 base64 디코딩해 하나라도 같으면 유효. 전송 시각이 5분 넘게 차이 나면 버린다.
//      · 중복 제거는 본문 eventId. PAYMENT_STATUS_CHANGED 처럼 eventId 가 없는 이벤트가 있다 → 종류+거래+상태로 키를 만든다.
//  - 승인·조회·취소는 코어 API(/v1/payments/confirm, /v1/payments/{paymentKey}, /v1/payments/orders/{orderId}, /v1/payments/{paymentKey}/cancel).
// 상태: 계약·키가 없어 샌드박스 호출은 미검증이다(ACCEPTANCE.md T12). 키가 없으면 이 공급자는 등록되지 않아 판매가 잠긴다.
import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  PaymentDeclinedError, PaymentUnknownError, fromDecimal, toDecimalString,
  type CheckoutRequest, type CheckoutStart, type ConfirmRequest, type PaymentProvider, type ProviderPayment,
  type ProviderRefund, type RefundRequest, type WebhookEvent,
} from './types';

export type TossConfig = {
  clientKey: string;
  secretKey: string;
  /** 통화별 MID 와 외화결제 variantKey. 계약한 통화만 넣는다. */
  merchants: Record<string, { mid: string; variantKey: string | null }>;
  webhookSecret: string | null;
  apiBase?: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

type TossPayment = {
  paymentKey: string; orderId: string; mId: string; status: string; currency: string; totalAmount: number;
  failure?: { code: string; message: string } | null;
  cancels?: { transactionKey: string; cancelAmount: number; cancelStatus?: string }[] | null;
};

export function createTossProvider(cfg: TossConfig): PaymentProvider {
  const base = cfg.apiBase ?? 'https://api.tosspayments.com';
  const f = cfg.fetchImpl ?? fetch;
  const auth = 'Basic ' + Buffer.from(`${cfg.secretKey}:`).toString('base64');

  async function call(method: 'GET' | 'POST', path: string, body?: unknown, idempotencyKey?: string): Promise<{ ok: boolean; status: number; json: Record<string, unknown> }> {
    let res: Response;
    try {
      res = await f(base + path, {
        method,
        headers: { Authorization: auth, 'Content-Type': 'application/json', ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(cfg.timeoutMs ?? 30_000),
      });
    } catch (e) {
      throw new PaymentUnknownError(`toss ${path}: ${(e as Error).message}`);
    }
    let json: Record<string, unknown> = {};
    try { json = (await res.json()) as Record<string, unknown>; } catch { /* 본문 없음 */ }
    if (res.status >= 500) throw new PaymentUnknownError(`toss ${path}: HTTP ${res.status}`);
    return { ok: res.ok, status: res.status, json };
  }

  function toPayment(p: TossPayment): ProviderPayment {
    const status: ProviderPayment['status'] =
      p.status === 'DONE' ? 'APPROVED'
      : p.status === 'CANCELED' || p.status === 'PARTIAL_CANCELED' ? (p.status === 'CANCELED' ? 'CANCELED' : 'APPROVED')
      : p.status === 'ABORTED' || p.status === 'EXPIRED' ? 'FAILED'
      : p.status === 'IN_PROGRESS' ? 'AWAITING_CONFIRM' : 'PENDING';
    return {
      status, providerTxnId: p.paymentKey, orderPublicNo: p.orderId, merchantId: p.mId,
      amount: fromDecimal(p.totalAmount, p.currency),
      failureCode: p.failure?.code, failureMessage: p.failure?.message, raw: p,
    };
  }

  return {
    id: 'toss',
    isTestDouble: false,
    capabilities: { refund: true, partialRefund: true, webhook: true, inquiryByOrder: true, subscription: false },
    merchantFor: (currency) => cfg.merchants[currency]?.mid ?? null,

    async createCheckout(req: CheckoutRequest): Promise<CheckoutStart> {
      const m = cfg.merchants[req.amount.currency];
      if (!m) throw new Error(`토스 ${req.amount.currency} MID 계약이 없습니다.`);
      // 토스는 서버에서 결제를 미리 만들지 않는다. 브라우저의 결제위젯이 이 값으로 결제창을 띄운다.
      return {
        kind: 'toss_widget', clientKey: cfg.clientKey, variantKey: m.variantKey, orderId: req.orderPublicNo,
        amount: { currency: req.amount.currency, value: Number(toDecimalString(req.amount)) },
        successUrl: req.successUrl, failUrl: req.failUrl,
      };
    },

    async confirm(req: ConfirmRequest): Promise<ProviderPayment> {
      const paymentKey = req.providerRef.paymentKey;
      if (!paymentKey) throw new PaymentDeclinedError('INVALID_REQUEST', 'paymentKey 가 없습니다.');
      const r = await call('POST', '/v1/payments/confirm',
        { paymentKey, orderId: req.orderPublicNo, amount: Number(toDecimalString(req.amount)) }, req.idempotencyKey);
      if (!r.ok) {
        const code = String(r.json.code ?? `HTTP_${r.status}`);
        // 이미 처리된 결제는 조회로 사실을 확인한다(재청구 금지).
        if (code === 'ALREADY_PROCESSED_PAYMENT') return this.retrieve({ orderPublicNo: req.orderPublicNo, providerTxnId: paymentKey });
        throw new PaymentDeclinedError(code, String(r.json.message ?? '결제가 승인되지 않았습니다.'));
      }
      return toPayment(r.json as unknown as TossPayment);
    },

    async retrieve({ orderPublicNo, providerTxnId }): Promise<ProviderPayment> {
      const r = providerTxnId
        ? await call('GET', `/v1/payments/${encodeURIComponent(providerTxnId)}`)
        : await call('GET', `/v1/payments/orders/${encodeURIComponent(orderPublicNo)}`);
      if (r.status === 404) return { status: 'NOT_FOUND', providerTxnId: null, orderPublicNo: null, merchantId: null, amount: null, raw: r.json };
      if (!r.ok) throw new PaymentUnknownError(`toss 조회 실패: ${String(r.json.code ?? r.status)}`);
      return toPayment(r.json as unknown as TossPayment);
    },

    async refund(req: RefundRequest): Promise<ProviderRefund> {
      const body: Record<string, unknown> = { cancelReason: req.reason };
      if (req.amount) body.cancelAmount = Number(toDecimalString(req.amount));
      const r = await call('POST', `/v1/payments/${encodeURIComponent(req.providerTxnId)}/cancel`, body, req.idempotencyKey);
      if (!r.ok) return { status: 'FAILED', providerRefundId: null, amount: null, raw: r.json };
      const p = r.json as unknown as TossPayment;
      const last = p.cancels?.[p.cancels.length - 1];
      // 해외 간편결제 취소는 비동기일 수 있다(CANCEL_STATUS_CHANGED 웹훅으로 확정).
      const pending = last?.cancelStatus && last.cancelStatus !== 'DONE';
      return {
        status: pending ? 'PENDING' : 'CONFIRMED', providerRefundId: last?.transactionKey ?? null,
        amount: last ? fromDecimal(last.cancelAmount, p.currency) : null, raw: p,
      };
    },

    async verifyWebhook({ headers, rawBody }): Promise<WebhookEvent | null> {
      if (!cfg.webhookSecret) return null;
      const sigHeader = headers['tosspayments-webhook-signature'];
      const time = headers['tosspayments-webhook-transmission-time'];
      if (!sigHeader || !time) return null;
      const sent = Date.parse(time);
      if (!Number.isFinite(sent) || Math.abs(Date.now() - sent) > 5 * 60_000) return null;
      const expected = createHmac('sha256', cfg.webhookSecret).update(`${rawBody}:${time}`).digest();
      const candidates = sigHeader.split(',').map((s) => s.trim()).filter((s) => s.startsWith('v1:')).map((s) => Buffer.from(s.slice(3), 'base64'));
      if (!candidates.some((c) => c.length === expected.length && timingSafeEqual(c, expected))) return null;
      const body = JSON.parse(rawBody) as { eventType: string; eventId?: string; createdAt?: string; data?: Partial<TossPayment> };
      const d = body.data ?? {};
      return {
        eventKey: body.eventId ?? `${body.eventType}:${d.paymentKey ?? ''}:${d.status ?? ''}`,
        eventType: body.eventType, orderPublicNo: d.orderId ?? null, providerTxnId: d.paymentKey ?? null, payload: body,
      };
    },
  };
}
