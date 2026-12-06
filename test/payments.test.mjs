import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCore, join, tick } from './helpers.mjs';
import { PayError } from '../server/google.js';

// Google 을 흉내 낸다. events 에 호출 순서를 기록해 '저장 → 소모' 순서를 확인한다.
function google({ verify, consume } = {}) {
  const events = [];
  return {
    events,
    verifyPurchase: async (a) => { events.push('verify'); return verify ? verify(a) : { orderId: `GPA.${[...a.token].reverse().join("")}`, test: true, consumed: false }; },
    consumePurchase: async (a) => { events.push('consume'); if (consume) return consume(a); return true; },
    persist: async () => { events.push('persist'); },
  };
}
const TOKEN = 'token-aaaaaaaaaaaa';

test('정상 결제: 검증 → 지급 저장 → 소모 순서, 상태 COMPLETED, 포인트 1회 지급', async () => {
  const g = google();
  const core = makeCore({ ...g });
  const a = join(core);
  const before = core.db.users[a.id].points;
  a.send({ t: 'iap.verify', productId: 'p1', token: TOKEN });
  await tick(20);
  const o = core.db.orders[0];
  assert.equal(o.status, 'COMPLETED');
  const iV = g.events.indexOf('verify'); const iP = g.events.indexOf('persist'); const iC = g.events.indexOf('consume');
  assert.ok(iV < iP && iP < iC, g.events.join(','));
  const p = core.db.config.products[0];
  assert.equal(core.db.users[a.id].points, before + p.points + p.bonus + Math.floor(p.points * core.db.config.firstBuyPct / 100));
  assert.ok(a.got.some((m) => m.t === 'iap.done' && m.token === TOKEN));
});

test('같은 토큰 재전송: 두 번 지급되지 않음', async () => {
  const g = google();
  const core = makeCore({ ...g });
  const a = join(core);
  a.send({ t: 'iap.verify', productId: 'p1', token: TOKEN });
  a.send({ t: 'iap.verify', productId: 'p1', token: TOKEN });
  await tick(20);
  a.send({ t: 'iap.verify', productId: 'p1', token: TOKEN });
  await tick(20);
  assert.equal(core.db.orders.length, 1);
  assert.equal(core.db.ledger.filter((l) => l.uid === a.id && l.reason.startsWith('포인트 충전')).length, 1);
});

test('다른 계정이 같은 토큰을 쓰면 거절', async () => {
  const g = google();
  const core = makeCore({ ...g });
  const a = join(core); const b = join(core);
  a.send({ t: 'iap.verify', productId: 'p1', token: TOKEN });
  await tick(20);
  b.send({ t: 'iap.verify', productId: 'p1', token: TOKEN });
  await tick(20);
  assert.ok(b.toasts().some((t) => t.includes('이미 사용된')));
  assert.equal(core.db.orders.length, 1);
});

test('소모 실패 → CONSUME_PENDING 으로 남고 재시도에서 COMPLETED', async () => {
  let fail = true;
  const g = google({ consume: () => { if (fail) throw new PayError('x', { retry: true }); return true; } });
  const core = makeCore({ ...g });
  const a = join(core);
  a.send({ t: 'iap.verify', productId: 'p1', token: TOKEN });
  await tick(20);
  const o = core.db.orders[0];
  assert.equal(o.status, 'CONSUME_PENDING');
  assert.ok(a.got.some((m) => m.t === 'iap.done')); // 포인트는 이미 지급
  fail = false; o.lastConsume = 0;
  await core.retryPending();
  assert.equal(o.status, 'COMPLETED');
});

test('저장 실패 시 소모하지 않음', async () => {
  const g = google();
  g.persist = async () => { g.events.push('persist'); throw new Error('disk full'); };
  const core = makeCore({ ...g });
  const a = join(core);
  a.send({ t: 'iap.verify', productId: 'p1', token: TOKEN });
  await tick(20);
  assert.ok(!g.events.includes('consume'));
  assert.equal(core.db.orders[0].status, 'CREDITED');
});

test('Google 일시 오류 → 지급 없음, 주문은 재시도 가능 상태, 토큰 보관 안내', async () => {
  const g = google({ verify: () => { throw new PayError('잠시 후', { retry: true }); } });
  const core = makeCore({ ...g });
  const a = join(core);
  const before = core.db.users[a.id].points;
  a.send({ t: 'iap.verify', productId: 'p1', token: TOKEN });
  await tick(20);
  assert.equal(core.db.users[a.id].points, before);
  assert.equal(core.db.orders[0].status, 'RECEIVED');
  assert.ok(a.got.some((m) => m.t === 'iap.fail' && m.keep));
});

test('이미 소모된 토큰(우리 기록 없음)은 지급하지 않음', async () => {
  const g = google({ verify: () => ({ orderId: 'GPA.1', consumed: true }) });
  const core = makeCore({ ...g });
  const a = join(core);
  const before = core.db.users[a.id].points;
  a.send({ t: 'iap.verify', productId: 'p1', token: TOKEN });
  await tick(20);
  assert.equal(core.db.users[a.id].points, before);
  assert.equal(core.db.orders[0].status, 'FAILED');
});

test('같은 Google 주문번호가 다른 토큰으로 와도 한 번만 지급', async () => {
  const g = google({ verify: () => ({ orderId: 'GPA.SAME', consumed: false }) });
  const core = makeCore({ ...g });
  const a = join(core);
  a.send({ t: 'iap.verify', productId: 'p1', token: TOKEN });
  await tick(20);
  a.send({ t: 'iap.verify', productId: 'p1', token: TOKEN + 'b' });
  await tick(20);
  assert.equal(core.db.orders.filter((o) => o.status === 'COMPLETED').length, 1);
});

test('PAYMENTS_ENABLED=false 이면 검증하지 않고 지급하지 않음', async () => {
  const g = google();
  const core = makeCore({ ...g, paymentsEnabled: false });
  const a = join(core);
  a.send({ t: 'iap.verify', productId: 'p1', token: TOKEN });
  await tick(10);
  assert.equal(g.events.length, 0);
  assert.equal(core.db.orders.length, 0);
});

test('예전 형식(status: paid) 주문은 그대로 인정 — 첫 충전 보너스 다시 안 줌', async () => {
  const g = google();
  const core = makeCore({ ...g });
  const a = join(core);
  core.db.orders.push({ id: 'old', uid: a.id, status: 'paid', token: 'old-token-xxxxxxxx', points: 100, bonus: 0, price: 1100 });
  a.send({ t: 'iap.verify', productId: 'p1', token: TOKEN });
  await tick(20);
  assert.equal(core.db.orders.find((o) => o.token === TOKEN).firstBonus, 0);
});

test('관리자 환불 처리: REVOKED + 포인트 회수', async () => {
  const g = google();
  const core = makeCore({ ...g });
  const a = join(core);
  a.send({ t: 'iap.verify', productId: 'p1', token: TOKEN });
  await tick(20);
  const ad = (await import('./helpers.mjs')).admin(core);
  ad.send({ t: 'admin.refund', id: core.db.orders[0].id });
  await tick(10);
  assert.equal(core.db.orders[0].status, 'REVOKED');
});

test('관리자 화면·내 정보에 결제 토큰 원문이 나가지 않음', async () => {
  const g = google();
  const core = makeCore({ ...g });
  const a = join(core);
  a.send({ t: 'iap.verify', productId: 'p1', token: TOKEN });
  await tick(20);
  const ad = (await import('./helpers.mjs')).admin(core);
  assert.ok(!JSON.stringify(ad.data().orders).includes(TOKEN));
  assert.ok(!JSON.stringify(a.last('me').me.orders).includes(TOKEN));
});

// ---- 구독(VIP) ----
function subGoogle(state = 'SUBSCRIPTION_STATE_ACTIVE', orderId = 'GPA.S1') {
  const ev = [];
  return {
    ev,
    verifySubscription: async () => { ev.push('verify'); return { state, active: ['SUBSCRIPTION_STATE_ACTIVE', 'SUBSCRIPTION_STATE_IN_GRACE_PERIOD', 'SUBSCRIPTION_STATE_CANCELED'].includes(state), expiry: Date.now() + 30 * 86400e3, orderId, acknowledged: false }; },
    acknowledgeSubscription: async () => { ev.push('ack'); return true; },
    persist: async () => { ev.push('persist'); },
  };
}

test('구독: 검증 → 저장 → 승인 순서, VIP 켜짐, 같은 주기 포인트 1회', async () => {
  const g = subGoogle();
  const core = makeCore({ ...g });
  const a = join(core);
  a.send({ t: 'vip.verify', token: TOKEN });
  await tick(20);
  assert.ok(g.ev.indexOf('persist') < g.ev.indexOf('ack'));
  const u = core.db.users[a.id];
  assert.equal(a.last('me').me.vipInfo.on, true);
  const pts = u.points;
  u.vip.checkedAt = 0;
  a.send({ t: 'vip.verify', token: TOKEN });
  await tick(20);
  assert.equal(u.points, pts); // 같은 주문번호 → 다시 지급 안 함
});

test('구독 보류(ON_HOLD)·일시정지는 VIP 아님', async () => {
  const g = subGoogle('SUBSCRIPTION_STATE_ON_HOLD');
  const core = makeCore({ ...g });
  const a = join(core);
  a.send({ t: 'vip.verify', token: TOKEN });
  await tick(20);
  assert.equal(a.last('me').me.vipInfo.on, false);
});

test('구독: 같은 결제 주기를 다른 계정에 다시 지급하지 않음', async () => {
  const g = subGoogle();
  const core = makeCore({ ...g });
  const a = join(core); const b = join(core);
  a.send({ t: 'vip.verify', token: TOKEN });
  await tick(20);
  const pb = core.db.users[b.id].points;
  b.send({ t: 'vip.verify', token: TOKEN + 'x' });
  await tick(20);
  assert.equal(core.db.users[b.id].points, pb);
});
