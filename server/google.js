// Google Play 결제 검증 — 서비스 계정으로 Android Publisher API 를 호출한다.
// 필요한 환경변수: GOOGLE_SERVICE_ACCOUNT_JSON (서비스 계정 키 JSON 전체), ANDROID_PACKAGE (앱 패키지명)
// 결제 토큰은 민감정보다: 이 파일은 토큰을 로그에 남기지 않는다.
import crypto from 'node:crypto';

const PKG = process.env.ANDROID_PACKAGE || '';
let sa = null;
try { sa = JSON.parse(process.env.GOOGLE_SERVICE_ACCOUNT_JSON || 'null'); } catch { sa = null; }
export const googleReady = !!(sa?.client_email && sa?.private_key && PKG);

const TIMEOUT_MS = 10e3;
const b64 = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
let cached = { token: '', exp: 0 };

// 사용자에게 보여줄 오류. retry=true 이면 잠시 뒤 다시 시도해도 되는 오류(네트워크·5xx).
export class PayError extends Error { constructor(msg, { retry = false, code = '' } = {}) { super(msg); this.retry = retry; this.code = code; } }

async function call(url, opt = {}, tries = 3) {
  let last;
  for (let i = 0; i < tries; i++) {
    const ac = new AbortController();
    const t = setTimeout(() => ac.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, { ...opt, signal: ac.signal });
      if (res.status >= 500 || res.status === 429) { last = new PayError('Google 서버가 잠시 응답하지 않습니다. 잠시 후 다시 시도해 주세요.', { retry: true, code: `http${res.status}` }); }
      else return res;
    } catch (e) {
      last = new PayError('Google 결제 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.', { retry: true, code: e?.name === 'AbortError' ? 'timeout' : 'network' });
    } finally { clearTimeout(t); }
    if (i < tries - 1) await new Promise((r) => setTimeout(r, 500 * 2 ** i));
  }
  throw last;
}

async function accessToken() {
  if (cached.token && Date.now() < cached.exp - 60e3) return cached.token;
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })}`;
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url');
  const res = await call('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) throw new PayError('Google 인증에 실패했습니다. 서비스 계정 설정을 확인해 주세요.', { retry: true, code: 'auth' });
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return cached.token;
}

const base = () => `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodeURIComponent(PKG)}/purchases`;
const auth = async () => ({ authorization: `Bearer ${await accessToken()}` });

// 1단계: 일회성 상품 결제 확인만 한다(소모하지 않는다).
// 반환 { orderId, test, consumed, acknowledged, accountId } / 실패 시 PayError
export async function verifyPurchase({ sku, token }) {
  const res = await call(`${base()}/productsv2/tokens/${encodeURIComponent(token)}`, { headers: await auth() });
  if (res.status === 404 || res.status === 400 || res.status === 410) throw new PayError('확인되지 않는 결제입니다.', { code: 'invalid' });
  if (!res.ok) throw new PayError('Google 결제 확인 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.', { retry: res.status === 401 || res.status === 403, code: `http${res.status}` });
  const j = await res.json();
  const state = j.purchaseStateContext?.purchaseState;
  if (state === 'PENDING') throw new PayError('결제가 아직 완료되지 않았습니다. 완료되면 충전 화면을 다시 열어 주세요.', { code: 'pending' });
  if (state === 'CANCELLED' || state === 'CANCELED') throw new PayError('취소된 결제입니다.', { code: 'cancelled' });
  if (state !== 'PURCHASED') throw new PayError('완료된 결제가 아닙니다.', { code: 'state' });
  const line = (j.productLineItem || []).find((x) => x.productId === sku);
  if (!line) throw new PayError('결제한 상품이 일치하지 않습니다.', { code: 'sku' });
  return {
    orderId: j.orderId || '', test: !!j.testPurchaseContext,
    consumed: line.productOfferDetails?.consumptionState === 'CONSUMPTION_STATE_CONSUMED',
    acknowledged: j.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_ACKNOWLEDGED',
    accountId: j.obfuscatedExternalAccountId || '',
  };
}

// 2단계: 포인트 지급을 저장한 다음에만 호출한다. 이미 소모됐으면 성공으로 본다.
export async function consumePurchase({ sku, token }) {
  const res = await call(`${base()}/products/${encodeURIComponent(sku)}/tokens/${encodeURIComponent(token)}:consume`, { method: 'POST', headers: await auth() });
  if (res.ok) return true;
  const j = await res.json().catch(() => ({}));
  const reason = JSON.stringify(j?.error || {});
  if (res.status === 400 && /consum/i.test(reason)) return true; // 이미 소모된 토큰
  throw new PayError('결제 소모 처리에 실패했습니다.', { retry: true, code: `http${res.status}` });
}

// 정기결제(구독) 확인: { state, active, expiry, orderId, test, acknowledged, autoRenew }
export const SUB_ACTIVE = ['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD', 'SUBSCRIPTION_STATE_CANCELED'];
export async function verifySubscription({ sku, token }) {
  const res = await call(`${base()}/subscriptionsv2/tokens/${encodeURIComponent(token)}`, { headers: await auth() });
  if (res.status === 404 || res.status === 400 || res.status === 410) throw new PayError('확인되지 않는 구독입니다.', { code: 'invalid' });
  if (!res.ok) throw new PayError('Google 구독 확인 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.', { retry: true, code: `http${res.status}` });
  const j = await res.json();
  const item = (j.lineItems || []).find((x) => x.productId === sku);
  if (!item) throw new PayError('구독한 상품이 일치하지 않습니다.', { code: 'sku' });
  const state = j.subscriptionState || 'SUBSCRIPTION_STATE_UNSPECIFIED';
  if (state === 'SUBSCRIPTION_STATE_PENDING') throw new PayError('결제가 아직 완료되지 않았습니다.', { code: 'pending' });
  const expiry = Date.parse(item.expiryTime) || 0;
  return {
    state, expiry, active: SUB_ACTIVE.includes(state) && expiry > Date.now(),
    orderId: item.latestSuccessfulOrderId || j.latestOrderId || '', test: !!j.testPurchase,
    acknowledged: j.acknowledgementState !== 'ACKNOWLEDGEMENT_STATE_PENDING',
    autoRenew: !!item.autoRenewingPlan?.autoRenewEnabled,
  };
}

// 구독 승인(acknowledge): 지급 내용을 저장한 다음 호출한다. 3일 안에 하지 않으면 Google 이 환불한다.
export async function acknowledgeSubscription({ sku, token }) {
  const res = await call(`${base()}/subscriptions/${encodeURIComponent(sku)}/tokens/${encodeURIComponent(token)}:acknowledge`, { method: 'POST', headers: { ...(await auth()), 'content-type': 'application/json' }, body: '{}' });
  if (res.ok) return true;
  const j = await res.json().catch(() => ({}));
  if (res.status === 400 && /acknowledg/i.test(JSON.stringify(j?.error || {}))) return true;
  throw new PayError('구독 승인 처리에 실패했습니다.', { retry: true, code: `http${res.status}` });
}

// 서버 시작 시 키가 맞는지 Google 로그인으로 한 번 확인한다.
export async function googleSelfCheck() {
  if (!googleReady) return;
  try { await accessToken(); console.log('Google 결제 검증 준비 완료: 서비스 계정 로그인 성공'); }
  catch (e) { console.log('Google 결제 검증 경고: ' + e.message); }
}
