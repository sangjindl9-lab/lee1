import test from 'node:test';
import assert from 'node:assert/strict';
import { mailLists } from '../shared/core.js';
import { makeCore, join, addBot } from './helpers.mjs';

const conv = (id, a, b, { status = 'pending', mass = false, text = '안녕하세요', at = Date.now() } = {}) => ({
  id, a, b, status, mass, msgs: [{ id: `m${id}`, uid: a, text, at }], read: {}, left: [], at,
});

test('쪽지 목록: 받은 신청과 대화 목록을 나눈다', () => {
  const me = 'me';
  const list = [
    conv('in1', 'other', me), // 내가 받은 신청 → 받은 신청
    conv('in2', 'other2', me, { mass: true }), // 받은 전체 쪽지도 받은 신청
    conv('out1', me, 'other3'), // 내가 보낸 일반 신청 → 대화 목록
    conv('out2', me, 'other4', { mass: true }), // 내가 보낸 전체 쪽지 → 대화 목록(수락 전에도)
    conv('open1', me, 'other5', { status: 'open' }),
    conv('closed1', 'other6', me, { status: 'closed' }),
  ];
  const { incoming, chats } = mailLists(list, me);
  assert.deepEqual(incoming.map((c) => c.id).sort(), ['in1', 'in2']);
  assert.deepEqual(chats.map((c) => c.id).sort(), ['closed1', 'open1', 'out1', 'out2']);
});

test('쪽지 목록: 최근 메시지 순으로 정렬하고 차단한 상대는 뺀다', () => {
  const me = 'me';
  const old = Date.now() - 60_000;
  const list = [
    conv('old', me, 'u1', { status: 'open', at: old }),
    conv('new', me, 'u2', { status: 'open', at: Date.now() }),
    conv('blocked', me, 'u3', { status: 'open', mass: true }),
  ];
  const { chats } = mailLists(list, me, (id) => id === 'u3');
  assert.deepEqual(chats.map((c) => c.id), ['new', 'old']);
});

test('전체 쪽지를 보내면 보낸 사람 대화 목록에 바로 내려오고, 받는 사람은 받은 신청에 뜬다', () => {
  const core = makeCore();
  const a = join(core);
  const b = join(core);
  addBot(core, { region: '부산' }); // 조건(서울·남자)에 맞지 않는 가상 회원

  a.send({ t: 'mass.count', region: '서울', gender: 'M', key: 'k1' });
  assert.equal(a.last('mass.count').n, 1);

  a.send({ t: 'mass.send', region: '서울', gender: 'M', count: 10, text: '안녕하세요, 반가워요!' });
  const sent = Object.values(core.db.convs);
  assert.equal(sent.length, 1);
  assert.ok(sent[0].mass && sent[0].status === 'pending' && sent[0].a === a.id && sent[0].b === b.id);

  // 보낸 사람: 서버가 바로 convs 를 내려주고, 수락 전이어도 대화 목록에 전체 쪽지로 남는다.
  const mine = mailLists(a.last('convs').convs, a.id);
  assert.equal(mine.incoming.length, 0);
  assert.equal(mine.chats.length, 1);
  assert.equal(mine.chats[0].id, sent[0].id);
  assert.ok(mine.chats[0].mass);
  assert.equal(mine.chats[0].msgs[0].text, '안녕하세요, 반가워요!');
  assert.ok(a.toasts().some((t) => t.includes('보낸 쪽지는 내 대화 목록에 바로 표시')));

  // 받는 사람: 받은 신청 목록에 전체 쪽지로 뜨고, 수락 전에는 답장을 보낼 수 없다.
  const theirs = mailLists(b.last('convs').convs, b.id);
  assert.equal(theirs.chats.length, 0);
  assert.equal(theirs.incoming.length, 1);
  assert.ok(theirs.incoming[0].mass);
  b.send({ t: 'conv.send', id: sent[0].id, text: '답장' });
  assert.ok(b.toasts().some((t) => t.includes('수락하면')));
});

test('전체 쪽지 받은 회원이 수락하면 대화가 열리고, 거절하면 종료된다', () => {
  const core = makeCore();
  const a = join(core);
  const b = join(core, { gender: 'F', region: '서울' });
  const c = join(core, { gender: 'F', region: '서울' });
  a.send({ t: 'mass.send', region: '서울', gender: 'F', count: 10, text: '반가워요, 이야기 나눠요!' });
  const convs = Object.values(core.db.convs);
  assert.equal(convs.length, 2);

  const first = convs.find((x) => x.b === b.id);
  b.send({ t: 'conv.accept', id: first.id });
  assert.equal(core.db.convs[first.id].status, 'open');
  b.send({ t: 'conv.send', id: first.id, text: '안녕하세요!' });
  assert.equal(core.db.convs[first.id].msgs.at(-1).text, '안녕하세요!');

  const second = convs.find((x) => x.b === c.id);
  c.send({ t: 'conv.reject', id: second.id });
  assert.equal(core.db.convs[second.id].status, 'closed');

  // 보낸 사람 목록에는 수락된 대화와 종료된 대화가 모두 남는다(내가 보낸 기록).
  const { chats } = mailLists(a.last('convs').convs, a.id);
  assert.equal(chats.length, 2);
  assert.ok(chats.every((x) => x.mass));
});
