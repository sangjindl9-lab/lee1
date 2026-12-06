// 이음챗 부하 테스트(로컬 전용). 임시 폴더에 서버를 띄우고 동시 접속 50/100/300/500/1000 단계별로 측정한다.
// 운영 서버에는 절대 돌리지 않는다. 사용: node scripts/loadtest.mjs [50,100,300,500,1000]
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const STEPS = (process.argv[2] || '50,100,300,500,1000').split(',').map(Number);
const REGIONS = ['서울', '경기', '인천', '부산', '대구', '대전', '광주', '울산', '세종', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'];
const PORT = 4900 + Math.floor(Math.random() * 90);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eum-load-'));
const pct = (a, p) => (a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : 0);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const srv = spawn(process.execPath, ['server/index.js'], { cwd: root, env: { ...process.env, DATA_DIR: dir, PORT: String(PORT), MAX_CONN_PER_IP: '100000', ADMIN_PASSWORD: 'load' }, stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; srv.stdout.on('data', (d) => { log += d; }); srv.stderr.on('data', (d) => { log += d; });
while (!log.includes('서버 실행')) { await sleep(100); if (srv.exitCode !== null) { console.log(log); process.exit(1); } }

const tick = () => Number(fs.readFileSync('/proc/self/stat', 'utf8').split(' ')[13]); // 미사용(자기 자신)
const procStat = () => {
  try {
    const st = fs.readFileSync(`/proc/${srv.pid}/stat`, 'utf8').split(') ')[1].split(' ');
    const rss = Number(fs.readFileSync(`/proc/${srv.pid}/status`, 'utf8').match(/VmRSS:\s+(\d+)/)[1]) * 1024;
    return { cpuTicks: Number(st[11]) + Number(st[12]), rss };
  } catch { return { cpuTicks: 0, rss: 0 }; }
};
void tick;
const HZ = 100;

let uid = 0;
function client() {
  return new Promise((ok) => {
    const t0 = Date.now();
    const w = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
    const c = { w, t0, readyMs: 0, err: '', bytes: 0, msgs: 0 };
    const to = setTimeout(() => { c.err = 'timeout'; ok(c); }, 30e3);
    w.on('message', (raw) => {
      c.bytes += raw.length; c.msgs += 1;
      if (!c.readyMs && raw.toString().startsWith('{"t":"ready"')) { c.readyMs = Date.now() - t0; clearTimeout(to); ok(c); }
    });
    w.on('open', () => {
      const n = ++uid;
      w.send(JSON.stringify({ t: 'hello', token: `load-${n}-${Math.random().toString(36).slice(2)}-pad`, profile: { nick: `부하${n}`, gender: n % 2 ? 'M' : 'F', age: '30대', region: REGIONS[n % REGIONS.length] } }));
    });
    w.on('error', (e) => { c.err = e.message; clearTimeout(to); ok(c); });
  });
}
const rtt = (c) => new Promise((ok) => {
  const t0 = Date.now();
  const to = setTimeout(() => { c.w.off('message', on); ok(-1); }, 15e3);
  const on = (raw) => { if (raw.toString() === '{"t":"pong"}') { clearTimeout(to); c.w.off('message', on); ok(Date.now() - t0); } };
  c.w.on('message', on);
  try { c.w.send('{"t":"ping"}'); } catch { ok(-1); }
});
const actRtt = (c, i) => new Promise((ok) => {
  const rid = `L${i}-${Math.random().toString(36).slice(2, 8)}`; const t0 = Date.now();
  const to = setTimeout(() => { c.w.off('message', on); ok(-1); }, 15e3);
  const on = (raw) => { const s = raw.toString(); if (s.includes('"t":"ack"') && s.includes(rid)) { clearTimeout(to); c.w.off('message', on); ok(Date.now() - t0); } };
  c.w.on('message', on);
  try { c.w.send(JSON.stringify({ t: 'talk.add', text: `부하 테스트 토크 ${i}`, rid })); } catch { ok(-1); }
});

const results = [];
for (const N of STEPS) {
  const s0 = procStat(); const w0 = Date.now();
  const clients = [];
  for (let i = 0; i < N; i += 50) clients.push(...await Promise.all(Array.from({ length: Math.min(50, N - i) }, client)));
  const connectSec = (Date.now() - w0) / 1000;
  await sleep(2000); // 회원 목록 방송이 모두 나간 뒤
  const okC = clients.filter((c) => c.readyMs && !c.err);
  const pings = (await Promise.all(okC.map(rtt))).filter((x) => x >= 0);
  const talkers = okC.slice(0, Math.min(okC.length, 100));
  const acts = (await Promise.all(talkers.map((c, i) => actRtt(c, i)))).filter((x) => x >= 0);
  await sleep(1500);
  const s1 = procStat(); const sec = (Date.now() - w0) / 1000;
  const r = {
    connections: N, connected: okC.length, failed: N - okC.length,
    connectSec: +connectSec.toFixed(1),
    readyP50: pct(okC.map((c) => c.readyMs), 0.5), readyP95: pct(okC.map((c) => c.readyMs), 0.95),
    pingP50: pct(pings, 0.5), pingP95: pct(pings, 0.95), pingLost: okC.length - pings.length,
    actP50: pct(acts, 0.5), actP95: pct(acts, 0.95), actLost: talkers.length - acts.length,
    rssMB: Math.round(s1.rss / 1048576), cpuPct: Math.round(((s1.cpuTicks - s0.cpuTicks) / HZ / sec) * 100),
    mbPerClient: +(okC.reduce((n, c) => n + c.bytes, 0) / Math.max(1, okC.length) / 1048576).toFixed(2),
  };
  results.push(r);
  console.log(JSON.stringify(r));
  clients.forEach((c) => { try { c.w.close(); } catch { /* 무시 */ } });
  await sleep(3000);
}

srv.kill('SIGTERM');
const code = await new Promise((r) => srv.on('exit', r));
const dbBytes = fs.statSync(path.join(dir, 'db.json')).size;
const out = { at: new Date().toISOString(), node: process.version, cpus: os.cpus().length, cpuModel: os.cpus()[0]?.model, memGB: Math.round(os.totalmem() / 1073741824), shutdownCode: code, savedOnShutdown: /DB 저장 완료/.test(log), dbMB: +(dbBytes / 1048576).toFixed(1), results };
fs.mkdirSync(path.join(root, 'docs'), { recursive: true });
fs.writeFileSync(path.join(root, 'docs', 'loadtest-result.json'), JSON.stringify(out, null, 2));
console.log(`종료 코드 ${code}, 종료 시 저장 ${out.savedOnShutdown ? '확인' : '실패'}, DB ${out.dbMB}MB → docs/loadtest-result.json`);
fs.rmSync(dir, { recursive: true, force: true });
