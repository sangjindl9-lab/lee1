// KOREA DNA 관계형 스키마 (Drizzle ORM).
// 규칙: 모든 시각은 UTC timestamptz, 금액은 통화별 최소화폐단위 정수, 컬럼명은 snake_case(casing 옵션).
import { sql } from 'drizzle-orm';
import {
  boolean, char, index, integer, jsonb, pgEnum, pgTable, primaryKey, text, timestamp, unique, uuid,
} from 'drizzle-orm/pg-core';

const id = () => uuid().primaryKey().defaultRandom();
const ts = () => timestamp({ withTimezone: true, mode: 'date', precision: 3 });
const createdAt = () => ts().notNull().defaultNow();
const updatedAt = () => ts().notNull().defaultNow().$onUpdate(() => new Date());

// ───────────── 사용자·인증 ─────────────
export const users = pgTable('users', {
  id: id(),
  email: text().notNull().unique(),
  emailVerifiedAt: ts(),
  displayName: text(),
  /** argon2 해시. 소셜·코드 로그인만 쓰는 회원은 비어 있다. */
  passwordHash: text(),
  locale: text().notNull().default('en'),
  marketingOptIn: boolean().notNull().default(false),
  googleSub: text().unique(),
  appleSub: text().unique(),
  deletedAt: ts(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** 비회원: 이메일 소유 확인만 된 주체. 재인증 후 users 와 연결된다. */
export const guests = pgTable('guests', {
  id: id(),
  email: text().notNull().unique(),
  verifiedAt: ts(),
  linkedUserId: uuid().references(() => users.id, { onDelete: 'set null' }),
  locale: text().notNull().default('en'),
  createdAt: createdAt(),
});

export const authTokenPurpose = pgEnum('auth_token_purpose', ['EMAIL_OTP', 'MAGIC_LINK', 'RESULT_ACCESS', 'LOVE_INVITE']);

/** OTP·매직링크·재열람 링크. 원문은 저장하지 않고 해시만 둔다. consumedAt 으로 재사용을 막는다. */
export const authTokens = pgTable('auth_tokens', {
  id: id(),
  purpose: authTokenPurpose().notNull(),
  email: text().notNull(),
  tokenHash: text().notNull().unique(),
  orderId: uuid(),
  attempts: integer().notNull().default(0),
  expiresAt: ts().notNull(),
  consumedAt: ts(),
  createdAt: createdAt(),
  createdIp: text(),
}, (t) => [index().on(t.email, t.purpose, t.createdAt)]);

export const sessions = pgTable('sessions', {
  id: id(),
  tokenHash: text().notNull().unique(),
  userId: uuid().references(() => users.id, { onDelete: 'cascade' }),
  guestId: uuid().references(() => guests.id, { onDelete: 'cascade' }),
  expiresAt: ts().notNull(),
  revokedAt: ts(),
  createdAt: createdAt(),
  userAgent: text(),
}, (t) => [index().on(t.userId), index().on(t.guestId)]);

export const consents = pgTable('consents', {
  id: id(),
  userId: uuid().references(() => users.id, { onDelete: 'cascade' }),
  guestId: uuid().references(() => guests.id, { onDelete: 'cascade' }),
  kind: text().notNull(), // terms | privacy | cross_border | photo_processing | marketing
  version: text().notNull(),
  granted: boolean().notNull(),
  locale: text().notNull(),
  ip: text(),
  createdAt: createdAt(),
}, (t) => [index().on(t.userId, t.kind), index().on(t.guestId, t.kind)]);

// ───────────── 상품 ─────────────
export const productKind = pgEnum('product_kind', ['SINGLE', 'BUNDLE', 'SUBSCRIPTION']);

export const products = pgTable('products', {
  id: text().primaryKey(), // kname, saju_basic, bundle_complete ...
  kind: productKind().notNull(),
  serviceCode: text(), // SINGLE 일 때 엔진 코드
  tier: text().notNull().default('standard'),
  active: boolean().notNull().default(true),
  /** 판매 잠금 사유(미검증 엔진, 계약 미체결 등). 값이 있으면 결제 불가. */
  salesLockReason: text(),
  sortOrder: integer().notNull().default(0),
  createdAt: createdAt(),
});

/** 가격·구성은 버전으로 남기고 주문은 버전을 참조한다(주문 당시 기준 보존). */
export const productVersions = pgTable('product_versions', {
  id: id(),
  productId: text().notNull().references(() => products.id),
  version: integer().notNull(),
  currency: char({ length: 3 }).notNull(),
  amountMinor: integer().notNull(),
  spec: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  effectiveFrom: ts().notNull().defaultNow(),
  createdBy: text(),
  createdAt: createdAt(),
}, (t) => [unique().on(t.productId, t.version), index().on(t.productId, t.effectiveFrom)]);

export const productComponents = pgTable('product_components', {
  bundleId: text().notNull().references(() => products.id),
  componentId: text().notNull().references(() => products.id),
  quantity: integer().notNull().default(1),
}, (t) => [primaryKey({ columns: [t.bundleId, t.componentId] })]);

export const coupons = pgTable('coupons', {
  id: id(),
  code: text().notNull().unique(),
  percentOff: integer(),
  amountOffMinor: integer(),
  currency: char({ length: 3 }),
  maxRedemptions: integer(),
  redeemed: integer().notNull().default(0),
  stackable: boolean().notNull().default(false),
  startsAt: ts(),
  endsAt: ts(),
  active: boolean().notNull().default(true),
  createdAt: createdAt(),
});

// ───────────── 주문·결제 ─────────────
export const orderStatus = pgEnum('order_status', [
  'PENDING_PAYMENT', 'PAID', 'CANCELED', 'EXPIRED', 'REFUND_REQUESTED', 'PARTIALLY_REFUNDED', 'REFUNDED', 'DISPUTED',
]);

export const orders = pgTable('orders', {
  id: id(),
  publicNo: text().notNull().unique(), // 고객에게 보이는 주문번호(PG orderId 로도 사용)
  userId: uuid().references(() => users.id),
  guestId: uuid().references(() => guests.id),
  email: text().notNull(),
  locale: text().notNull(), // 생성 언어: 주문에 고정
  country: char({ length: 2 }),
  status: orderStatus().notNull().default('PENDING_PAYMENT'),
  currency: char({ length: 3 }).notNull(),
  subtotalMinor: integer().notNull(),
  discountMinor: integer().notNull().default(0),
  taxMinor: integer().notNull().default(0),
  totalMinor: integer().notNull(),
  /** 결제 직전 서버가 검증한 가격·환율·세금·할인 스냅샷 */
  snapshot: jsonb().$type<Record<string, unknown>>().notNull(),
  /** 서비스별 입력. 민감 정보는 URL 에 넣지 않고 여기에만 둔다. */
  input: jsonb().$type<Record<string, unknown>>().notNull(),
  paidAt: ts(),
  expiresAt: ts(),
  retainUntil: ts(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index().on(t.email, t.createdAt), index().on(t.status, t.createdAt)]);

export const orderItems = pgTable('order_items', {
  id: id(),
  orderId: uuid().notNull().references(() => orders.id, { onDelete: 'cascade' }),
  productId: text().notNull().references(() => products.id),
  productVersionId: uuid().notNull().references(() => productVersions.id),
  quantity: integer().notNull().default(1),
  unitAmountMinor: integer().notNull(),
  totalMinor: integer().notNull(),
}, (t) => [index().on(t.orderId)]);

export const paymentAttemptStatus = pgEnum('payment_attempt_status', [
  'CREATED', 'REDIRECTED',
  'CONFIRMING', // 승인 요청을 보냈지만 응답을 받지 못한 상태 → 조회로 복구
  'APPROVED', 'FAILED', 'CANCELED',
  'MISMATCH', // 금액·통화·주문·상점 불일치
]);

export const paymentAttempts = pgTable('payment_attempts', {
  id: id(),
  orderId: uuid().notNull().references(() => orders.id),
  provider: text().notNull(), // mock | toss | paypal
  merchantId: text().notNull(), // 통화별 MID
  idempotencyKey: text().notNull().unique(),
  status: paymentAttemptStatus().notNull().default('CREATED'),
  currency: char({ length: 3 }).notNull(),
  amountMinor: integer().notNull(),
  /** PG 거래 ID. (provider, providerTxnId) 고유 제약으로 같은 거래의 중복 반영을 막는다. */
  providerTxnId: text(),
  failureCode: text(),
  failureMessage: text(),
  rawResponse: jsonb(),
  approvedAt: ts(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [unique().on(t.provider, t.providerTxnId), index().on(t.orderId), index().on(t.status, t.updatedAt)]);

/** 웹훅·리다이렉트 등 외부 이벤트. (provider, eventKey) 고유 제약으로 중복을 제거한다. */
export const paymentEvents = pgTable('payment_events', {
  id: id(),
  provider: text().notNull(),
  eventKey: text().notNull(),
  eventType: text().notNull(),
  orderPublicNo: text(),
  payload: jsonb().notNull(),
  verified: boolean().notNull().default(false),
  processedAt: ts(),
  receivedAt: ts().notNull().defaultNow(),
}, (t) => [unique().on(t.provider, t.eventKey), index().on(t.orderPublicNo)]);

export const refundStatus = pgEnum('refund_status', ['REQUESTED', 'SUBMITTED', 'CONFIRMED', 'REJECTED', 'FAILED']);

export const refunds = pgTable('refunds', {
  id: id(),
  orderId: uuid().notNull().references(() => orders.id),
  paymentAttemptId: uuid().notNull().references(() => paymentAttempts.id),
  /** 같은 사유로 두 번 환불되지 않게 하는 키 (auto:<jobId>, admin:<requestId> 등) */
  dedupeKey: text().notNull().unique(),
  status: refundStatus().notNull().default('REQUESTED'),
  amountMinor: integer().notNull(),
  currency: char({ length: 3 }).notNull(),
  reason: text().notNull(),
  providerRefundId: text(),
  allocation: jsonb(), // 구성품별 환불 배분
  requestedBy: text().notNull(), // customer | system | admin:<id>
  createdAt: createdAt(),
  confirmedAt: ts(),
}, (t) => [unique().on(t.paymentAttemptId, t.providerRefundId), index().on(t.orderId)]);

export const subscriptions = pgTable('subscriptions', {
  id: id(),
  userId: uuid().notNull().references(() => users.id),
  productId: text().notNull().references(() => products.id),
  provider: text().notNull(),
  providerSubId: text(),
  status: text().notNull(), // active | past_due | canceled | expired
  currentPeriodStart: ts().notNull(),
  currentPeriodEnd: ts().notNull(),
  cancelAtPeriodEnd: boolean().notNull().default(false),
  usage: jsonb().$type<Record<string, number>>().notNull().default({}),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [unique().on(t.provider, t.providerSubId), index().on(t.userId)]);

// ───────────── 이용권·포인트 원장 ─────────────
export const entitlementStatus = pgEnum('entitlement_status', [
  'WAITING_INPUT', // 패키지 결제 후 입력 대기
  'READY', 'IN_PROGRESS', 'FULFILLED', 'FAILED',
  'REVOKED', // 환불·차지백
]);

/** 주문 품목의 구성품 1개 = 이용권 1행. grantKey 고유 제약으로 주문별 단일 지급을 보장한다. */
export const entitlements = pgTable('entitlements', {
  id: id(),
  orderId: uuid().notNull().references(() => orders.id),
  grantKey: text().notNull().unique(), // <orderId>:<productId>:<serviceCode>:<seq>
  serviceCode: text().notNull(),
  tier: text().notNull().default('standard'),
  status: entitlementStatus().notNull().default('READY'),
  input: jsonb().$type<Record<string, unknown>>(),
  allocatedMinor: integer().notNull().default(0), // 환불 배분 기준 금액
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index().on(t.orderId), index().on(t.status)]);

export const pointLedger = pgTable('point_ledger', {
  id: id(),
  userId: uuid().notNull().references(() => users.id),
  delta: integer().notNull(),
  reason: text().notNull(),
  refKey: text().notNull().unique(),
  createdAt: createdAt(),
}, (t) => [index().on(t.userId, t.createdAt)]);

// ───────────── 생성 작업·결과·파일 ─────────────
export const jobStatus = pgEnum('job_status', ['QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED_RETRYABLE', 'FAILED_FINAL', 'CANCELED']);

export type StepState = 'pending' | 'running' | 'done' | 'failed';

export const generationJobs = pgTable('generation_jobs', {
  id: id(),
  entitlementId: uuid().notNull().unique().references(() => entitlements.id),
  serviceCode: text().notNull(),
  status: jobStatus().notNull().default('QUEUED'),
  /** 단계별 상태: compute → narrate → validate → pdf → store → email */
  steps: jsonb().$type<Record<string, StepState>>().notNull().default({}),
  /** 단계 사이에 넘기는 중간 산출물(재시도 시 완료 단계는 다시 실행하지 않는다) */
  scratch: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  engineVersion: text(),
  promptVersion: text(),
  attempts: integer().notNull().default(0),
  lastError: text(),
  reservedCostCents: integer().notNull().default(0),
  actualCostCents: integer().notNull().default(0),
  startedAt: ts(),
  finishedAt: ts(),
  heartbeatAt: ts(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index().on(t.status, t.updatedAt)]);

/** 유료 공급자 호출 1회 = 1행. 재열람은 여기에 행을 만들지 않는다(T02 검증 기준). */
export const aiCalls = pgTable('ai_calls', {
  id: id(),
  jobId: uuid().notNull().references(() => generationJobs.id),
  step: text().notNull(),
  provider: text().notNull(),
  model: text().notNull(),
  /** 공급자 작업 ID 또는 요청 멱등키: 응답이 불명확하면 이것으로 먼저 대조한다. */
  requestKey: text().notNull().unique(),
  status: text().notNull(), // started | succeeded | failed
  inputTokens: integer(),
  outputTokens: integer(),
  costCents: integer().notNull().default(0),
  costIsEstimate: boolean().notNull().default(false),
  error: text(),
  createdAt: createdAt(),
  finishedAt: ts(),
}, (t) => [index().on(t.jobId), index().on(t.createdAt)]);

export const results = pgTable('results', {
  id: id(),
  entitlementId: uuid().notNull().unique().references(() => entitlements.id),
  serviceCode: text().notNull(),
  locale: text().notNull(),
  schemaVersion: text().notNull(),
  engineVersion: text().notNull(),
  promptVersion: text().notNull(),
  inputHash: text().notNull(),
  /** 스키마 검증을 통과한 구조화 결과. 재열람은 이 값만 읽는다. */
  data: jsonb().notNull(),
  isTestDouble: boolean().notNull().default(false),
  deletedAt: ts(),
  createdAt: createdAt(),
});

export const fileObjects = pgTable('file_objects', {
  id: id(),
  resultId: uuid().references(() => results.id),
  kind: text().notNull(), // pdf | seal_svg | card_png | upload_original | zip ...
  bucket: text().notNull(),
  objectKey: text().notNull(),
  mime: text().notNull(),
  bytes: integer().notNull(),
  sha256: text().notNull(),
  expiresAt: ts(),
  deletedAt: ts(),
  createdAt: createdAt(),
}, (t) => [unique().on(t.bucket, t.objectKey), index().on(t.resultId, t.kind)]);

// ───────────── 메일·outbox·감사 ─────────────
export const emailStatus = pgEnum('email_status', ['QUEUED', 'SENT', 'FAILED', 'BOUNCED']);

export const emailMessages = pgTable('email_messages', {
  id: id(),
  orderId: uuid().references(() => orders.id),
  toEmail: text().notNull(),
  template: text().notNull(),
  locale: text().notNull(),
  /** 같은 메일이 두 번 나가지 않게 하는 키. 재발송은 새 키(…:resend:<n>)를 쓴다. */
  dedupeKey: text().notNull().unique(),
  status: emailStatus().notNull().default('QUEUED'),
  attempts: integer().notNull().default(0),
  lastError: text(),
  providerMessageId: text(),
  sentAt: ts(),
  createdAt: createdAt(),
}, (t) => [index().on(t.orderId), index().on(t.status, t.createdAt)]);

/** 결제 확정과 같은 트랜잭션에서 쓰는 outbox. 워커가 큐로 옮긴다. */
export const outboxEvents = pgTable('outbox_events', {
  id: id(),
  topic: text().notNull(),
  dedupeKey: text().notNull().unique(),
  payload: jsonb().$type<Record<string, unknown>>().notNull(),
  dispatchedAt: ts(),
  attempts: integer().notNull().default(0),
  createdAt: createdAt(),
}, (t) => [index().on(t.dispatchedAt, t.createdAt)]);

export const auditEvents = pgTable('audit_events', {
  id: id(),
  actor: text().notNull(), // system | guest:<id> | user:<id> | admin:<id>
  action: text().notNull(),
  target: text(),
  detail: jsonb(),
  ip: text(),
  createdAt: createdAt(),
}, (t) => [index().on(t.action, t.createdAt), index().on(t.target)]);

/** 무료 체험 횟수 제한(서버 집행) */
export const freeUsage = pgTable('free_usage', {
  id: id(),
  subject: text().notNull(), // ip 해시 또는 guest/user id
  feature: text().notNull(),
  day: text().notNull(), // YYYY-MM-DD (UTC)
  count: integer().notNull().default(0),
  updatedAt: updatedAt(),
}, (t) => [unique().on(t.subject, t.feature, t.day)]);

// ───────────── 관리자·설정·후기 ─────────────
export const adminRole = pgEnum('admin_role', ['SUPER', 'OPERATIONS', 'SUPPORT', 'CONTENT', 'FINANCE', 'READONLY']);

export const adminUsers = pgTable('admin_users', {
  id: id(),
  loginId: text().notNull().unique(),
  passwordHash: text().notNull(),
  role: adminRole().notNull(),
  totpSecretEnc: text(),
  mfaEnabledAt: ts(),
  disabledAt: ts(),
  lastLoginAt: ts(),
  createdAt: createdAt(),
});

export const settings = pgTable('settings', {
  key: text().primaryKey(),
  value: jsonb().notNull(),
  updatedBy: text(),
  updatedAt: updatedAt(),
});

/** 검증된 후기만 노출한다(주문과 연결되고 운영자가 확인한 것). */
export const reviews = pgTable('reviews', {
  id: id(),
  orderId: uuid().notNull().unique().references(() => orders.id),
  locale: text().notNull(),
  rating: integer().notNull(),
  body: text().notNull(),
  displayName: text().notNull(),
  verifiedAt: ts(),
  publishedAt: ts(),
  createdAt: createdAt(),
});

/** 꿈 일기: 이메일을 확인한 본인만 본다. */
export const dreamEntries = pgTable('dream_entries', {
  id: id(),
  guestId: uuid().references(() => guests.id, { onDelete: 'cascade' }),
  userId: uuid().references(() => users.id, { onDelete: 'cascade' }),
  dreamDate: text().notNull(), // YYYY-MM-DD
  body: text().notNull(),
  symbols: jsonb().$type<string[]>().notNull().default([]),
  createdAt: createdAt(),
}, (t) => [index().on(t.guestId, t.dreamDate), index().on(t.userId, t.dreamDate)]);

/** 올린 사진(재인코딩·EXIF 제거본). 처리가 끝나면 원본을 지우고 deletedAt 을 채운다. 만료되면 정리 작업이 지운다. */
export const uploads = pgTable('uploads', {
  id: id(),
  guestId: uuid().references(() => guests.id, { onDelete: 'cascade' }),
  userId: uuid().references(() => users.id, { onDelete: 'cascade' }),
  purpose: text().notNull(), // kface | kpalm | kbeauty | kphoto
  objectKey: text().notNull().unique(),
  mime: text().notNull(),
  bytes: integer().notNull(),
  width: integer().notNull(),
  height: integer().notNull(),
  quality: jsonb().$type<Record<string, unknown>>().notNull().default({}),
  consentVersion: text().notNull(),
  entitlementId: uuid(),
  expiresAt: ts().notNull(),
  deletedAt: ts(),
  createdAt: createdAt(),
}, (t) => [index().on(t.guestId), index().on(t.expiresAt)]);

/** 장바구니. 이메일을 확인한 주체(guest 행, 회원은 연결된 guest)에 묶인다. 가격은 담을 때가 아니라 결제할 때 다시 읽는다. */
export const cartItems = pgTable('cart_items', {
  id: id(),
  guestId: uuid().notNull().references(() => guests.id, { onDelete: 'cascade' }),
  productId: text().notNull().references(() => products.id),
  /** 서비스 코드별 입력(주문의 input 과 같은 모양) */
  input: jsonb().$type<Record<string, unknown>>().notNull(),
  createdAt: createdAt(),
}, (t) => [unique().on(t.guestId, t.productId)]);

/** 고객 문의·환불 접수 */
export const tickets = pgTable('tickets', {
  id: id(),
  orderId: uuid().references(() => orders.id),
  email: text().notNull(),
  kind: text().notNull(), // question | refund
  body: text().notNull(),
  status: text().notNull().default('open'), // open | answered | closed
  answer: text(),
  locale: text().notNull().default('en'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index().on(t.status, t.createdAt), index().on(t.orderId)]);

/** 관리자 세션(고객 세션과 분리). MFA 를 통과해야 mfaPassedAt 이 채워진다. */
export const adminSessions = pgTable('admin_sessions', {
  id: id(),
  adminId: uuid().notNull().references(() => adminUsers.id, { onDelete: 'cascade' }),
  tokenHash: text().notNull().unique(),
  mfaPassedAt: ts(),
  expiresAt: ts().notNull(),
  revokedAt: ts(),
  createdAt: createdAt(),
});

export const nowSql = sql`now()`;
