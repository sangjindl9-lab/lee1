// 결제 공급자 공통 계약. 공급자를 바꾸거나 추가해도 주문·지급 로직은 이 인터페이스만 본다.
export type Money = { currency: string; amountMinor: number };

export type ProviderId = 'mock' | 'toss' | 'paypal';

export type Capabilities = {
  refund: boolean;
  partialRefund: boolean;
  webhook: boolean;
  /** 주문번호만으로 결제를 조회할 수 있는가(리다이렉트 누락 복구에 필요) */
  inquiryByOrder: boolean;
  subscription: boolean;
};

export type CheckoutRequest = {
  orderPublicNo: string;
  amount: Money;
  description: string;
  email: string;
  locale: string;
  successUrl: string;
  failUrl: string;
  idempotencyKey: string;
};

/** 브라우저가 결제를 이어가는 방법 */
export type CheckoutStart =
  | { kind: 'redirect'; url: string }
  | { kind: 'toss_widget'; clientKey: string; variantKey: string | null; orderId: string; amount: { currency: string; value: number }; successUrl: string; failUrl: string }
  | { kind: 'paypal_approve'; url: string; paypalOrderId: string };

export type ProviderPaymentStatus = 'APPROVED' | 'AWAITING_CONFIRM' | 'PENDING' | 'FAILED' | 'CANCELED' | 'NOT_FOUND';

/** 공급자가 알려준 결제의 사실. 우리 주문과의 대조는 호출한 쪽이 한다. */
export type ProviderPayment = {
  status: ProviderPaymentStatus;
  providerTxnId: string | null;
  orderPublicNo: string | null;
  merchantId: string | null;
  amount: Money | null;
  failureCode?: string;
  failureMessage?: string;
  raw: unknown;
};

export type ConfirmRequest = {
  orderPublicNo: string;
  amount: Money;
  /** 리다이렉트로 돌아온 값(토스 paymentKey, PayPal token 등) */
  providerRef: Record<string, string>;
  idempotencyKey: string;
};

export type RefundRequest = {
  providerTxnId: string;
  amount: Money | null; // null = 전액
  reason: string;
  idempotencyKey: string;
};
export type ProviderRefund = {
  status: 'CONFIRMED' | 'PENDING' | 'FAILED';
  providerRefundId: string | null;
  amount: Money | null;
  raw: unknown;
};

export type WebhookEvent = {
  /** 중복 제거 키. 본문에 이벤트 ID 가 없으면 (종류+거래+상태)로 만든다. */
  eventKey: string;
  eventType: string;
  orderPublicNo: string | null;
  providerTxnId: string | null;
  payload: unknown;
};

/** 응답을 받지 못했거나(타임아웃·연결 끊김) 결과가 불명확한 경우. 재청구하지 말고 조회로 확인해야 한다. */
export class PaymentUnknownError extends Error {
  override name = 'PaymentUnknownError';
}
/** 공급자가 명확히 거절한 경우 */
export class PaymentDeclinedError extends Error {
  override name = 'PaymentDeclinedError';
  constructor(public code: string, message: string) { super(message); }
}

export interface PaymentProvider {
  readonly id: ProviderId;
  readonly isTestDouble: boolean;
  readonly capabilities: Capabilities;
  /** 이 통화로 결제할 때 쓰는 가맹점 ID. 계약이 없으면 null(그 통화는 참고 표시만). */
  merchantFor(currency: string): string | null;
  createCheckout(req: CheckoutRequest): Promise<CheckoutStart>;
  confirm(req: ConfirmRequest): Promise<ProviderPayment>;
  retrieve(req: { orderPublicNo: string; providerTxnId?: string | null; providerRef?: Record<string, string> }): Promise<ProviderPayment>;
  refund(req: RefundRequest): Promise<ProviderRefund>;
  /** 서명이 맞지 않으면 null. 지원하지 않는 서명 방식을 가정하지 않는다. */
  verifyWebhook(req: { headers: Record<string, string>; rawBody: string }): Promise<WebhookEvent | null>;
}

const EXPONENT: Record<string, number> = { USD: 2, KRW: 0, JPY: 0, EUR: 2, GBP: 2, CAD: 2, AUD: 2, SGD: 2, THB: 2, BRL: 2, IDR: 2, TWD: 2 };

/** 최소화폐단위 정수 → 공급자 API 가 받는 소수 표기 */
export function toDecimalString(m: Money): string {
  const e = EXPONENT[m.currency];
  if (e === undefined) throw new Error(`지원하지 않는 통화: ${m.currency}`);
  if (e === 0) return String(m.amountMinor);
  const s = String(m.amountMinor).padStart(e + 1, '0');
  return `${s.slice(0, -e)}.${s.slice(-e)}`;
}
export function fromDecimal(value: string | number, currency: string): Money {
  const e = EXPONENT[currency];
  if (e === undefined) throw new Error(`지원하지 않는 통화: ${currency}`);
  const [int, frac = ''] = String(value).split('.');
  return { currency, amountMinor: Number(int) * 10 ** e + Number((frac + '0'.repeat(e)).slice(0, e) || 0) };
}
export function sameMoney(a: Money | null, b: Money | null): boolean {
  return !!a && !!b && a.currency === b.currency && a.amountMinor === b.amountMinor;
}
export const SUPPORTED_CURRENCIES = Object.keys(EXPONENT);
export function currencyExponent(currency: string): number {
  return EXPONENT[currency] ?? 2;
}
