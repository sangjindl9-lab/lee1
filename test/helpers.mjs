// 테스트 공용 도우미: 메모리 위의 core 와 가짜 접속(클라이언트)을 만든다.
import { createCore } from '../shared/core.js';

export function makeCore(opts = {}) {
  const core = createCore({ adminPassword: 'pw', ...opts });
  return core;
}

let seq = 0;
// 가입까지 끝낸 가짜 회원. c.got 에 받은 메시지가 쌓인다.
export function join(core, profile = {}, meta = { ip: '1.1.1.1', ua: 'test' }) {
  const got = [];
  const token = `tok-${Date.now()}-${++seq}-xxxxxxxxxxxx`;
  const s = core.connect((m) => got.push(typeof m === 'string' ? JSON.parse(m) : m), meta);
  s.recv({ t: 'hello', token, profile: { nick: `회원${seq}`, gender: 'M', age: '30대', region: '서울', intro: '', ...profile } });
  const me = [...got].reverse().find((m) => m.t === 'me')?.me;
  return { s, got, token, id: me?.id, send: (m) => s.recv(m), last: (t) => [...got].reverse().find((m) => m.t === t), toasts: () => got.filter((m) => m.t === 'toast').map((m) => m.msg) };
}

export function admin(core, ip = '9.9.9.9', pw = 'pw') {
  const got = [];
  const s = core.connect((m) => got.push(typeof m === 'string' ? JSON.parse(m) : m), { ip, ua: 'admin' });
  s.recv({ t: 'admin.login', pw });
  return { s, got, send: (m) => s.recv(m), ok: got.some((m) => m.t === 'admin.ok'), data: () => [...got].reverse().find((m) => m.t === 'admin.data')?.data };
}

export const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// 가상 회원 하나를 직접 넣는다(시드와 같은 모양).
export function addBot(core, extra = {}) {
  const id = `bot${++seq}`;
  core.db.users[id] = { id, token: null, nick: `가상${seq}`, gender: 'F', age: '30대', region: '서울', intro: '같이 밥 먹을 사람 찾아요', points: 0, attend: { last: '', streak: 0 }, friends: [], blocks: [], at: Date.now(), lastSeen: Date.now(), bot: true, seed: true, onlineUntil: Date.now() + 3600e3, ...extra };
  return id;
}
