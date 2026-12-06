// 실제 서버 프로세스를 띄워 확인한다: 헬스체크, WebSocket, 요청 ID, 정상 종료 시 저장, 손상 DB 시작 거부, IP 당 연결 제한.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let port = 4300 + Math.floor(Math.random() * 500);

function start(dir, extra = {}) {
  const p = port++;
  const proc = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, DATA_DIR: dir, PORT: String(p), ADMIN_PASSWORD: 'pw', PAYMENTS_ENABLED: '', ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  proc.stdout.on('data', (d) => { out += d; }); proc.stderr.on('data', (d) => { out += d; });
  const exited = new Promise((r) => proc.on('exit', (code) => r(code)));
  const ready = new Promise((ok, no) => {
    const t = setInterval(() => { if (out.includes('서버 실행')) { clearInterval(t); ok(); } }, 50);
    exited.then((c) => { clearInterval(t); no(new Error(`exit ${c}: ${out}`)); });
  });
  return { proc, port: p, ready, exited, log: () => out };
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'eum-srv-'));
const wsOpen = (p) => new Promise((ok, no) => { const w = new WebSocket(`ws://127.0.0.1:${p}/ws`); w.once('open', () => ok(w)); w.once('error', no); w.once('close', (c) => no(new Error(`closed ${c}`))); });
const waitMsg = (w, pred, ms = 5000) => new Promise((ok, no) => {
  const t = setTimeout(() => no(new Error('timeout')), ms);
  const on = (raw) => { const m = JSON.parse(raw); if (pred(m)) { clearTimeout(t); w.off('message', on); ok(m); } };
  w.on('message', on);
});

test('헬스체크·WebSocket·요청ID·SIGTERM 저장', async () => {
  const dir = tmp();
  const s = start(dir);
  await s.ready;
  for (const p of ['/live', '/ready', '/health']) {
    const r = await fetch(`http://127.0.0.1:${s.port}${p}`);
    assert.equal(r.status, 200, p);
    const j = await r.json();
    assert.deepEqual(Object.keys(j), ['ok']); // 최소 정보만
  }
  const w = await wsOpen(s.port);
  const readyP = waitMsg(w, (m) => m.t === 'ready');
  w.send(JSON.stringify({ t: 'hello', token: 'srv-test-token-0001', profile: { nick: '테스터', gender: 'M', age: '30대', region: '서울' } }));
  await readyP;
  const ack = waitMsg(w, (m) => m.t === 'ack' && m.rid === 'x1');
  w.send(JSON.stringify({ t: 'talk.add', text: '서버 테스트 토크', rid: 'x1' }));
  await ack;
  w.send(JSON.stringify({ t: 'talk.add', text: '서버 테스트 토크', rid: 'x1' }));
  const restart = waitMsg(w, (m) => m.t === 'server.restart');
  await new Promise((r) => setTimeout(r, 200));
  s.proc.kill('SIGTERM');
  await restart; // 접속자에게 재연결 안내
  assert.equal(await s.exited, 0);
  assert.match(s.log(), /DB 저장 완료/);
  const db = JSON.parse(fs.readFileSync(path.join(dir, 'db.json'), 'utf8'));
  assert.equal(db.talks.filter((t) => t.text === '서버 테스트 토크').length, 1);
});

test('배포 교체처럼 SIGTERM 이 여러 번 와도 한 번만 종료하고 exit 0', async () => {
  const dir = tmp();
  const s = start(dir);
  await s.ready;
  s.proc.kill('SIGTERM');
  s.proc.kill('SIGTERM'); // Railway teardown 은 정지 신호를 거듭 보낼 수 있다
  assert.equal(await s.exited, 0); // 143(SIGTERM 기본 종료)이면 Railway 가 'crashed' 로 기록한다
  assert.match(s.log(), /정상 종료 \(code=0\)/);
  assert.equal((s.log().match(/\[치명\]/g) || []).length, 0);
});

test('재시작해도 데이터 유지(백업 생성 포함)', async () => {
  const dir = tmp();
  const s1 = start(dir); await s1.ready; s1.proc.kill('SIGTERM'); await s1.exited;
  const users1 = Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'db.json'), 'utf8')).users).length;
  const s2 = start(dir); await s2.ready;
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(fs.readdirSync(path.join(dir, 'backups')).length >= 1);
  s2.proc.kill('SIGTERM'); await s2.exited;
  const users2 = Object.keys(JSON.parse(fs.readFileSync(path.join(dir, 'db.json'), 'utf8')).users).length;
  assert.equal(users2, users1); // 가상 회원을 새로 만들거나 지우지 않음
});

test('손상된 DB + 백업 없음 → 시작 거부(exit 1), 원본 보존', async () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'db.json'), '{broken');
  const s = start(dir);
  await assert.rejects(s.ready);
  assert.equal(await s.exited, 1);
  assert.equal(fs.readFileSync(path.join(dir, 'db.json'), 'utf8'), '{broken');
});

test('IP 당 연결 수 제한', async () => {
  const dir = tmp();
  const s = start(dir, { MAX_CONN_PER_IP: '3' });
  await s.ready;
  const ws = [];
  for (let i = 0; i < 3; i++) ws.push(await wsOpen(s.port));
  const fourth = new WebSocket(`ws://127.0.0.1:${s.port}/ws`);
  const code = await new Promise((r) => fourth.on('close', (c) => r(c)));
  assert.equal(code, 1013);
  ws.forEach((w) => w.close());
  s.proc.kill('SIGTERM'); await s.exited;
});

test('너무 큰 메시지(64KB 초과)는 연결을 끊고 서버는 계속 동작', async () => {
  const dir = tmp();
  const s = start(dir);
  await s.ready;
  const w = await wsOpen(s.port);
  const closed = new Promise((r) => w.on('close', (c) => r(c)));
  w.send('x'.repeat(70 * 1024));
  assert.equal(await closed, 1009);
  const r = await fetch(`http://127.0.0.1:${s.port}/live`);
  assert.equal(r.status, 200);
  s.proc.kill('SIGTERM'); await s.exited;
});
