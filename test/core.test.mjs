import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCore, join, admin, addBot } from './helpers.mjs';

test('같은 요청 ID(rid)는 한 번만 처리되고 ack 를 받는다', () => {
  const core = makeCore();
  const a = join(core);
  a.send({ t: 'talk.add', text: '안녕하세요 반가워요', rid: 'r1' });
  a.send({ t: 'talk.add', text: '안녕하세요 반가워요', rid: 'r1' }); // 재전송
  assert.equal(core.db.talks.filter((t) => t.uid === a.id).length, 1);
  assert.equal(a.got.filter((m) => m.t === 'ack' && m.rid === 'r1').length, 2);
});

test('포인트가 걸린 요청도 재전송으로 두 번 차감되지 않음(대화 신청)', () => {
  const core = makeCore();
  const a = join(core); const b = join(core);
  const before = core.db.users[a.id].points;
  a.send({ t: 'conv.request', to: b.id, text: '안녕', rid: 'q1' });
  a.send({ t: 'conv.request', to: b.id, text: '안녕', rid: 'q1' });
  assert.equal(core.db.users[a.id].points, before - core.db.config.requestCost);
  assert.equal(Object.values(core.db.convs).length, 1);
});

test('block.set 은 몇 번 보내도 결과가 같다(멱등)', () => {
  const core = makeCore();
  const a = join(core); const b = join(core);
  a.send({ t: 'block.set', uid: b.id, on: true });
  a.send({ t: 'block.set', uid: b.id, on: true });
  assert.deepEqual(core.db.users[a.id].blocks, [b.id]);
  a.send({ t: 'block.set', uid: b.id, on: false });
  a.send({ t: 'block.set', uid: b.id, on: false });
  assert.deepEqual(core.db.users[a.id].blocks, []);
  a.send({ t: 'block.toggle', uid: b.id }); // 예전 앱 호환
  assert.deepEqual(core.db.users[a.id].blocks, [b.id]);
});

test('차단 관계: 신청·수락·메시지·선물·전체쪽지·추천 모두 막힘', () => {
  const core = makeCore();
  const a = join(core); const b = join(core);
  a.send({ t: 'conv.request', to: b.id, text: '하이' });
  const conv = Object.values(core.db.convs)[0];
  b.send({ t: 'block.set', uid: a.id, on: true });
  assert.equal(conv.status, 'closed'); // 대기 신청 자동 종료
  b.send({ t: 'conv.accept', id: conv.id });
  assert.notEqual(conv.status, 'open');
  a.send({ t: 'conv.request', to: b.id, text: '다시' });
  assert.ok(a.toasts().some((t) => t.includes('차단')));
  a.send({ t: 'gift', to: b.id, amount: 10 });
  assert.ok(a.toasts().some((t) => t.includes('차단')));
  a.send({ t: 'mass.count', region: '', gender: '', key: 'k' });
  assert.equal(a.last('mass.count').n, 0);
});

test('신고: 유형 필수, 기타는 내용 필수, 중복 방지, 하루 한도, 신고하면 차단', () => {
  const core = makeCore();
  const a = join(core); const b = join(core); const c = join(core);
  a.send({ t: 'report', uid: b.id, reason: '아무거나' });
  assert.equal(core.db.reports.length, 0);
  a.send({ t: 'report', uid: b.id, reason: '기타', memo: '짧' });
  assert.equal(core.db.reports.length, 0);
  a.send({ t: 'report', uid: b.id, reason: '욕설·비방', memo: '' });
  a.send({ t: 'report', uid: b.id, reason: '욕설·비방', memo: '' });
  assert.equal(core.db.reports.length, 1);
  assert.equal(core.db.reports[0].status, 'open');
  assert.ok(core.db.users[a.id].blocks.includes(b.id));
  core.db.config.reportDayMax = 2;
  a.send({ t: 'report', uid: c.id, reason: '광고·홍보' });
  a.send({ t: 'report', uid: c.id, reason: '음란·선정성' });
  assert.equal(core.db.reports.length, 2);
});

test('관리자 신고 처리 단계와 작업 기록(audit)', () => {
  const core = makeCore();
  const a = join(core); const b = join(core);
  a.send({ t: 'report', uid: b.id, reason: '욕설·비방' });
  const ad = admin(core);
  assert.ok(ad.ok);
  const id = core.db.reports[0].id;
  ad.send({ t: 'admin.report', id, status: 'reviewing', note: '확인 중' });
  return new Promise((r) => setTimeout(r, 10)).then(() => {
    assert.equal(core.db.reports[0].status, 'reviewing');
    assert.equal(core.db.reports[0].note, '확인 중');
    assert.ok(core.db.audit.some((x) => x.t === 'admin.report' && x.id === id));
  });
});

test('관리자 로그인: 같은 IP 5번 실패하면 새 연결로도 잠김', () => {
  const core = makeCore();
  for (let i = 0; i < 5; i++) admin(core, '7.7.7.7', 'wrong');
  const late = admin(core, '7.7.7.7', 'pw');
  assert.equal(late.ok, false);
  assert.ok(late.got.some((m) => m.t === 'admin.fail' && m.locked));
  assert.equal(admin(core, '8.8.8.8', 'pw').ok, true); // 다른 IP 는 영향 없음
});

test('가상 회원: 공개 정보에 표시, 접속 중으로 꾸미지 않음, 만남 소개글 숨김', () => {
  const core = makeCore();
  const bot = addBot(core);
  const a = join(core);
  const users = a.last('users').users;
  const pb = users.find((u) => u.id === bot);
  assert.equal(pb.isVirtual, true); assert.equal(pb.accountType, 'virtual');
  assert.equal(pb.online, false); assert.equal(pb.lastSeen, 0);
  assert.ok(!pb.intro.includes('밥'));
  assert.equal(users.find((u) => u.id === a.id).accountType, 'member');
});

test('가상 회원: 대화 신청 무료, 선물 불가, 전체 쪽지·추천 대상 제외', () => {
  const core = makeCore();
  const bot = addBot(core);
  const a = join(core);
  const before = core.db.users[a.id].points;
  a.send({ t: 'conv.request', to: bot, text: '안녕' });
  assert.equal(core.db.users[a.id].points, before);
  const conv = Object.values(core.db.convs)[0];
  assert.equal(conv.cost, 0);
  conv.status = 'open';
  a.send({ t: 'gift', to: bot, amount: 10 });
  assert.equal(core.db.users[a.id].points, before);
  a.send({ t: 'mass.count', region: '', gender: '', key: 'k' });
  assert.equal(a.last('mass.count').n, 0);
});

test('가상 회원 숨김 설정: 목록·토크에서 빠지지만 데이터는 남음', async () => {
  const core = makeCore();
  const bot = addBot(core);
  core.db.talks.push({ id: 't1', uid: bot, text: '가상 토크', at: Date.now(), pinUntil: 0 });
  const ad = admin(core);
  ad.send({ t: 'admin.config', config: { ...core.db.config, virtualVisible: false } });
  await new Promise((r) => setTimeout(r, 10));
  const a = join(core);
  assert.ok(!a.last('users').users.some((u) => u.id === bot));
  assert.ok(!a.last('talks').talks.some((t) => t.uid === bot));
  assert.ok(core.db.users[bot]);
});

test('가상 회원이 보낸 알림 제목에는 [가상 회원] 이 붙음', () => {
  const core = makeCore();
  const bot = addBot(core);
  const a = join(core);
  a.send({ t: 'conv.request', to: bot, text: '안녕' });
  const conv = Object.values(core.db.convs)[0];
  core.act(bot, { t: 'conv.accept', id: conv.id });
  const n = a.got.filter((m) => m.t === 'notify').pop();
  assert.ok(n.title.startsWith('[가상 회원]'));
});

test('라운지: 자동 글은 작성 시각을 당기지 않고, 꾸민 좋아요·댓글 없이 auto 표시', () => {
  const core = makeCore();
  for (let i = 0; i < 10; i++) addBot(core);
  core.ensureLounge();
  const seeds = core.db.posts.filter((p) => p.seed);
  assert.ok(seeds.length > 0);
  assert.ok(seeds.every((p) => p.likes.length === 0 && p.comments.length === 0));
  const old = Date.now() - 5 * 3600e3;
  seeds.forEach((p) => { p.at = old; });
  core.db.lounge.postedAt = Date.now(); // 새 글 올릴 시간 아님
  core.ensureLounge();
  assert.ok(core.db.posts.filter((p) => p.seed).every((p) => p.at === old));
  const a = join(core);
  assert.ok(a.last('posts').posts.filter((p) => p.seed).every((p) => p.auto));
});

test('가상 회원 끄기: 새로 채우지 않고 기존 데이터도 지우지 않음', () => {
  const core = makeCore();
  core.ensureNearby();
  const n = Object.values(core.db.users).filter((u) => u.bot).length;
  assert.ok(n > 0);
  core.db.config.virtualEnabled = false;
  const r = core.ensureNearby();
  assert.equal(r.off, true);
  assert.equal(Object.values(core.db.users).filter((u) => u.bot).length, n);
});

test('통계에서 가상 회원 제외', () => {
  const core = makeCore();
  addBot(core); addBot(core);
  join(core);
  const ad = admin(core);
  assert.equal(ad.data().stats.users, 1);
});

test('잘못된 메시지는 무시하고 서버가 죽지 않음', () => {
  const core = makeCore();
  const a = join(core);
  for (const m of [null, 1, 'x', [], { t: 123 }, { t: 'nope' }, { t: 'conv.send' }, { t: 'gift', to: {} }, { t: 'report', uid: null }]) a.send(m);
  assert.ok(core.db.users[a.id]);
});
