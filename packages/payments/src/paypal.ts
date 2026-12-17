// PayPal 직접 연동 어댑터(Orders v2 REST). 토스 경유 PayPal 과 별개로 교체 가능하게 둔다.
// 근거: PayPal REST API — OAuth2 client_credentials(/v1/oauth2/token), 주문 생성·조회·캡처(/v2/checkout/orders),
//       환불(/v2/payments/captures/{id}/refund), 웹훅 서명 검증(/v1/notifications/verify-webhook-signature),
//       멱등 헤더 PayPal-Request-Id.
// 상태: 앱 키가 없어 샌드박스 호출은 미검증이다(ACCEPTANCE.md T12). 키가 없으면 등록되지 않아 판매가 잠긴다.
import {
  PaymentDeclinedError, PaymentUnknownError, fromDecimal, toDecimalString,
  type CheckoutRequest, type CheckoutStart, type ConfirmRequest, type PaymentProvider, type ProviderPayment,
  type ProviderRefund, type RefundRequest, type WebhookEvent,
} from './types';

export type PayPalConfig = {
  env: 'sandbox' | 'live';
  clientId: string;
  clientSecret: string;
  webhookId: string | null;
  /** PayPal 은 가맹점 계정 하나가 여러 통화를 받는다. 승인된 통화만 나열한다. */
  currencies: string[];
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
};

type PPOrder = {
  id: string; status: string;
  purchase_units?: {
    custom_id?: string; reference_id?: string; payee?: { merchant_id?: string };
    amount?: { currency_code: string; value: string };
    payments?: { captures?: { id: string; status: string; amount: { currency_code: string; value: string } }[] };
  }[];
  links?: { rel: string; href: string }[];
};

export function createPayPalProvider(cfg: PayPalConfig): PaymentProvider {
  const base = cfg.env === 'live' ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
  const f = cfg.fetchImpl ?? fetch;
  let token: { value: string; exp: number } | null = null;

  async function accessToken(): Promise<string> {
    if (token && token.exp > Date.now() + 30_000) return token.value;
    let res: Response;
    try {
      res = await f(`${base}/v1/oauth2/token`, {
        method: 'POST',
        headers: { Authorization: 'Basic ' + Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString('base64'), 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'grant_type=client_credentials', signal: AbortSignal.timeout(cfg.timeoutMs ?? 30_000),
      });
    } catch (e) { throw new PaymentUnknownError(`paypal token: ${(e as Error).message}`); }
    if (!res.ok) throw new PaymentUnknownError(`paypal token: HTTP ${res.status}`);
    const j = (await res.json()) as { access_token: string; expires_in: number };
    token = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 };
    return token.value;
  }

  async function call(method: 'GET' | 'POST', path: string, body?: unknown, requestId?: string) {
    const t = await accessToken();
    let res: Response;
    try {
      res = await f(base + path, {
        method,
        headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json', ...(requestId ? { 'PayPal-Request-Id': requestId } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(cfg.timeoutMs ?? 30_000),
      });
    } catch (e) { throw new PaymentUnknownError(`paypal ${path}: ${(e as Error).message}`); }
    let json: Record<string, unknown> = {};
    try { json = (await res.json()) as Record<string, unknown>; } catch { /* 본문 없음 */ }
    if (res.status >= 500) throw new PaymentUnknownError(`paypal ${path}: HTTP ${res.status}`);
    return { ok: res.ok, status: res.status, json };
  }

  function toPayment(o: PPOrder): ProviderPayment {
    const pu = o.purchase_units?.[0];
    const cap = pu?.payments?.captures?.[0];
    const amt = cap?.amount ?? pu?.amount;
    const status: ProviderPayment['status'] =
      cap?.status === 'COMPLETED' ? 'APPROVED'
      : cap?.status === 'PENDING' ? 'PENDING'
      : cap?.status === 'DECLINED' || cap?.status === 'FAILED' ? 'FAILED'
      : o.status === 'APPROVED' ? 'AWAITING_CONFIRM'
      : o.status === 'VOIDED' ? 'CANCELED' : 'PENDING';
    return {
      status, providerTxnId: cap?.id ?? null, orderPublicNo: pu?.custom_id ?? pu?.reference_id ?? null,
      merchantId: pu?.payee?.merchant_id ?? null,
      amount: amt ? fromDecimal(amt.value, amt.currency_code) : null, raw: o,
    };
  }

  return {
    id: 'paypal',
    isTestDouble: false,
    capabilities: { refund: true, partialRefund: true, webhook: true, inquiryByOrder: false, subscription: false },
    merchantFor: (currency) => (cfg.currencies.includes(currency) ? `paypal:${cfg.env}:${cfg.clientId.slice(0, 12)}` : null),

    async createCheckout(req: CheckoutRequest): Promise<CheckoutStart> {
      const r = await call('POST', '/v2/checkout/orders', {
        intent: 'CAPTURE',
        purchase_units: [{
          reference_id: req.orderPublicNo, custom_id: req.orderPublicNo, description: req.description.slice(0, 127),
          amount: { currency_code: req.amount.currency, value: toDecimalString(req.amount) },
        }],
        payment_source: { paypal: { experience_context: { return_url: req.successUrl, cancel_url: req.failUrl, user_action: 'PAY_NOW', shipping_preference: 'NO_SHIPPING' } } },
      }, req.idempotencyKey);
      if (!r.ok) throw new PaymentDeclinedError(String(r.json.name ?? r.status), String(r.json.message ?? 'PayPal 주문 생성 실패'));
      const o = r.json as unknown as PPOrder;
      const url = o.links?.find((l) => l.rel === 'payer-action' || l.rel === 'approve')?.href;
      if (!url) throw new PaymentUnknownError('paypal: 승인 주소가 응답에 없습니다.');
      return { kind: 'paypal_approve', url, paypalOrderId: o.id };
    },

    async confirm(req: ConfirmRequest): Promise<ProviderPayment> {
      const id = req.providerRef.token ?? req.providerRef.paypalOrderId;
      if (!id) throw new PaymentDeclinedError('INVALID_REQUEST', 'PayPal 주문 ID 가 없습니다.');
      const r = await call('POST', `/v2/checkout/orders/${encodeURIComponent(id)}/capture`, {}, req.idempotencyKey);
      if (!r.ok) {
        const issue = (r.json.details as { issue?: string }[] | undefined)?.[0]?.issue;
        if (issue === 'ORDER_ALREADY_CAPTURED') return this.retrieve({ orderPublicNo: req.orderPublicNo, providerRef: { paypalOrderId: id } });
        throw new PaymentDeclinedError(issue ?? String(r.json.name ?? r.status), String(r.json.message ?? 'PayPal 결제가 승인되지 않았습니다.'));
      }
      return toPayment(r.json as unknown as PPOrder);
    },

    async retrieve({ providerRef }): Promise<ProviderPayment> {
      // PayPal 은 우리 주문번호로 조회할 수 없다. 결제 시도에 저장해 둔 PayPal 주문 ID 로 조회한다.
      const id = providerRef?.paypalOrderId ?? providerRef?.token;
      if (!id) return { status: 'NOT_FOUND', providerTxnId: null, orderPublicNo: null, merchantId: null, amount: null, raw: null };
      const r = await call('GET', `/v2/checkout/orders/${encodeURIComponent(id)}`);
      if (r.status === 404) return { status: 'NOT_FOUND', providerTxnId: null, orderPublicNo: null, merchantId: null, amount: null, raw: r.json };
      if (!r.ok) throw new PaymentUnknownError(`paypal 조회 실패: ${r.status}`);
      return toPayment(r.json as unknown as PPOrder);
    },

    async refund(req: RefundRequest): Promise<ProviderRefund> {
      const body = req.amount ? { amount: { currency_code: req.amount.currency, value: toDecimalString(req.amount) }, note_to_payer: req.reason.slice(0, 255) } : { note_to_payer: req.reason.slice(0, 255) };
      const r = await call('POST', `/v2/payments/captures/${encodeURIComponent(req.providerTxnId)}/refund`, body, req.idempotencyKey);
      if (!r.ok) return { status: 'FAILED', providerRefundId: null, amount: null, raw: r.json };
      const j = r.json as { id: string; status: string; amount?: { currency_code: string; value: string } };
      return {
        status: j.status === 'COMPLETED' ? 'CONFIRMED' : j.status === 'PENDING' ? 'PENDING' : 'FAILED',
        providerRefundId: j.id, amount: j.amount ? fromDecimal(j.amount.value, j.amount.currency_code) : null, raw: j,
      };
    },

    async verifyWebhook({ headers, rawBody }): Promise<WebhookEvent | null> {
      if (!cfg.webhookId) return null;
      const need = ['paypal-auth-algo', 'paypal-cert-url', 'paypal-transmission-id', 'paypal-transmission-sig', 'paypal-transmission-time'];
      if (need.some((h) => !headers[h])) return null;
      const event = JSON.parse(rawBody) as { id: string; event_type: string; resource?: { id?: string; custom_id?: string; supplementary_data?: { related_ids?: { order_id?: string } } } };
      const r = await call('POST', '/v1/notifications/verify-webhook-signature', {
        auth_algo: headers['paypal-auth-algo'], cert_url: headers['paypal-cert-url'], transmission_id: headers['paypal-transmission-id'],
        transmission_sig: headers['paypal-transmission-sig'], transmission_time: headers['paypal-transmission-time'],
        webhook_id: cfg.webhookId, webhook_event: event,
      });
      if (!r.ok || r.json.verification_status !== 'SUCCESS') return null;
      return { eventKey: event.id, eventType: event.event_type, orderPublicNo: event.resource?.custom_id ?? null, providerTxnId: event.resource?.id ?? null, payload: event };
    },
  };
}
