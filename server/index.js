// 이음챗 서버 — 빌드된 화면(dist)을 내려주고 /ws 로 실시간 채팅을 처리한다.
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import webpush from 'web-push';
import { createCore } from '../shared/core.js';
import { createStorage } from './storage.js';
import { verifyPurchase, consumePurchase, verifySubscription, acknowledgeSubscription, googleReady, googleSelfCheck } from './google.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const env = process.env;
const DATA_DIR = env.DATA_DIR || path.join(root, 'data');
const flag = (v, d) => (v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));
// 결제 확인 스위치. 기본은 꺼짐 — 운영에서는 PAYMENTS_ENABLED=true 를 넣어야 결제가 지급된다(문서 참고).
const PAYMENTS_ENABLED = flag(env.PAYMENTS_ENABLED, false);
const MAX_CONN_PER_IP = Number(env.MAX_CONN_PER_IP) || 20;
const MAX_CONN_TOTAL = Number(env.MAX_CONN_TOTAL) || 5000;
const SHUTDOWN_TIMEOUT_MS = Number(env.SHUTDOWN_TIMEOUT_MS) || 8000;
const startedAt = Date.now();
let errors = 0;
const logErr = (where, e) => { errors += 1; console.log(`[오류] ${where}: ${e?.message || e}`); };
process.on('unhandledRejection', (e) => logErr('unhandledRejection', e));
process.on('uncaughtException', (e) => { logErr('uncaughtException', e); }); // 한 요청의 오류로 서버 전체가 죽지 않게

// 1) 저장소: 읽기에 실패하면 빈 DB 로 시작하지 않는다(백업 복구 → 그래도 실패하면 종료).
const storage = createStorage({ dir: DATA_DIR, allowEmpty: flag(env.ALLOW_EMPTY_DB, false), keepBackups: Number(env.BACKUP_KEEP) || 48, backupEveryMin: Number(env.BACKUP_EVERY_MIN) || 60 });
let loaded;
try { loaded = storage.load(); } catch (e) { console.log(`[치명] ${e.message}`); process.exit(1); }
console.log(`DB 로드: ${loaded.state}${loaded.recoveredFrom ? ` (백업 ${loaded.recoveredFrom})` : ''}`);

const ADMIN_PASSWORD = env.ADMIN_PASSWORD || '';
if (!ADMIN_PASSWORD) console.log('ADMIN_PASSWORD 가 없어 관리자 화면(/admin)은 잠겨 있습니다.');
googleSelfCheck();
if (!googleReady) console.log('GOOGLE_SERVICE_ACCOUNT_JSON / ANDROID_PACKAGE 가 없어 Google 결제 검증이 꺼져 있습니다.');
console.log(`결제 확인: ${PAYMENTS_ENABLED ? '켜짐' : '꺼짐 (PAYMENTS_ENABLED=true 로 켬)'}`);
const VAPID_PUBLIC = env.VAPID_PUBLIC_KEY || '';
const VAPID_PRIVATE = env.VAPID_PRIVATE_KEY || '';
let sendPush = null;
if (VAPID_PUBLIC && VAPID_PRIVATE) {
  webpush.setVapidDetails(env.VAPID_SUBJECT || 'mailto:pm999@naver.com', VAPID_PUBLIC, VAPID_PRIVATE);
  sendPush = (sub, payload) => webpush.sendNotification(sub, JSON.stringify(payload), { TTL: 6 * 3600, urgency: 'high' });
} else console.log('VAPID 키가 없어 휴대폰 알림이 꺼져 있습니다.');

let wss = null;
let shuttingDown = false;
let core = null;

// 2) 가상 회원 자동 응답: 실제 사람처럼 만남을 약속하거나 실제 활동을 주장하지 않는다.
//    대화당 응답 횟수 제한, 종료 시 예약된 응답은 모두 취소.
const BOT_GREETS = [
  '안녕하세요! 저는 이음챗 가상 회원(자동 응답)이에요. 실제 사람은 아니지만 앱 둘러보는 걸 도와드릴게요.',
  '반가워요. 저는 자동 응답하는 가상 회원이에요. 실제 회원을 찾으시면 토크·주변 사람 목록에서 가상 회원 표시가 없는 분께 말을 걸어 보세요.',
];
const BOT_REPLIES = [
  '저는 가상 회원이라 정해진 답만 할 수 있어요.', '토크 탭에 한 줄 남기면 실제 회원들도 볼 수 있어요.',
  '라운지에서 동네 이야기를 나눠 보세요.', '오늘도 좋은 하루 보내세요!', '앱 사용 중 불편한 점은 MY > 문의하기로 알려 주세요.',
];
const BOT_MAX_REPLIES = 5;
const botTimers = new Set();
const later = (fn, ms) => {
  const t = setTimeout(() => { botTimers.delete(t); if (shuttingDown) return; try { fn(); } catch (e) { logErr('bot', e); } }, ms);
  t.unref?.(); botTimers.add(t);
};
const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
const hook = (e) => {
  if (!core || !e?.conv || shuttingDown) return;
  const c = core.cfg();
  if (c.virtualEnabled === false || c.virtualAutoReply === false) return;
  const conv = e.conv;
  if (e.type === 'conv.request' && core.isBot(conv.b)) {
    later(() => core.act(conv.b, { t: 'conv.accept', id: conv.id }), 3000 + Math.random() * 4000);
    later(() => { conv.botReplies = 1; core.act(conv.b, { t: 'conv.send', id: conv.id, text: pickOne(BOT_GREETS) }); }, 6000 + Math.random() * 4000);
  } else if (e.type === 'conv.msg' && e.msg && !core.isBot(e.msg.uid)) {
    const bot = conv.a === e.msg.uid ? conv.b : conv.a;
    if (!core.isBot(bot) || (conv.botReplies || 0) >= BOT_MAX_REPLIES) return;
    conv.botReplies = (conv.botReplies || 0) + 1;
    const text = conv.botReplies >= BOT_MAX_REPLIES ? '자동 응답은 여기까지예요. 가상 회원 표시가 없는 실제 회원과도 이야기해 보세요!' : pickOne(BOT_REPLIES);
    later(() => core.act(bot, { t: 'conv.read', id: conv.id }), 1500 + Math.random() * 1500);
    later(() => core.act(bot, { t: 'conv.send', id: conv.id, text }), 3000 + Math.random() * 3000);
  }
};

const cpu = () => os.loadavg();
core = createCore({
  data: loaded.data, save: storage.save, persist: storage.saveNow, adminPassword: ADMIN_PASSWORD,
  verifyPurchase: googleReady ? verifyPurchase : null, consumePurchase: googleReady ? consumePurchase : null,
  verifySubscription: googleReady ? verifySubscription : null, acknowledgeSubscription: googleReady ? acknowledgeSubscription : null,
  paymentsEnabled: PAYMENTS_ENABLED, rawSend: true, broadcastDelay: Number(env.BROADCAST_DELAY_MS) || 1000, sendPush, pushKey: VAPID_PUBLIC, hook, log: console.log,
  serverStatus: () => ({ uptime: Math.round(process.uptime()), memory: process.memoryUsage(), load: cpu(), cpus: os.cpus().length, ws: wss ? wss.clients.size : 0, errors, storage: storage.status(), node: process.version, startedAt }),
});
storage.start(() => core.db);
storage.backup('startup'); // 시작 직후(아직 아무것도 바꾸기 전) 한 벌 백업

try {
  const seed = core.ensureNearby();
  const total = Object.values(seed.targets).reduce((n, v) => n + v, 0);
  console.log(`가상 회원: 지역 ${Object.keys(seed.targets).length}곳 · 목표 ${total}명 · 추가 ${seed.added}명${seed.off ? ' (꺼짐)' : ''}`);
} catch (e) { logErr('가상 회원 시드', e); }
try {
  const lounge = core.ensureLounge();
  console.log(`라운지: 글 ${lounge.total ?? '-'}개(자동 글 ${lounge.seed ?? '-'}개) · 추가 ${lounge.added}개`);
} catch (e) { logErr('라운지 시드', e); }

// 3) HTTP: /live(프로세스 살아 있음) /ready(요청 받을 준비) /health(Railway 헬스체크 = ready 와 같음)
const app = express();
app.disable('x-powered-by');
const isReady = () => !shuttingDown && storage.healthy();
app.get('/live', (_q, r) => r.json({ ok: true }));
app.get('/ready', (_q, r) => r.status(isReady() ? 200 : 503).json({ ok: isReady() }));
app.get('/health', (_q, r) => r.status(isReady() ? 200 : 503).json({ ok: isReady() }));
app.get('/.well-known/assetlinks.json', (_q, r) => r.json(env.ANDROID_PACKAGE && env.ANDROID_SHA256 ? [{
  relation: ['delegate_permission/common.handle_all_urls'],
  target: { namespace: 'android_app', package_name: env.ANDROID_PACKAGE, sha256_cert_fingerprints: env.ANDROID_SHA256.split(',').map((x) => x.trim()) },
}] : []));
app.get('/sw.js', (_q, r) => { r.set('Cache-Control', 'no-cache'); r.sendFile(path.join(root, 'dist', 'sw.js')); });
app.use(express.static(path.join(root, 'dist'), { extensions: ['html'] }));
app.get('*', (_q, r) => r.sendFile(path.join(root, 'dist', 'index.html')));

const server = http.createServer(app);
server.keepAliveTimeout = 65e3; server.headersTimeout = 66e3;

// 4) WebSocket: 메시지 크기 제한, IP 당 연결 수 제한, 서버 ping, 초당 메시지 제한
// 접속 IP: Railway 엣지가 넣어 주는 X-Real-IP → X-Forwarded-For 의 마지막 값(프록시가 붙인 값) → 소켓 주소
const clientIp = (req) => String(req.headers['x-real-ip'] || String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean).pop() || req.socket.remoteAddress || '').slice(0, 64);
const perIp = new Map();
wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024, perMessageDeflate: false });
wss.on('connection', (ws, req) => {
  const ip = clientIp(req);
  const n = (perIp.get(ip) || 0) + 1;
  if (shuttingDown || n > MAX_CONN_PER_IP || wss.clients.size > MAX_CONN_TOTAL) { ws.close(1013, 'busy'); return; }
  perIp.set(ip, n);
  ws.alive = true;
  const ua = String(req.headers['user-agent'] || '').slice(0, 200);
  let count = 0; let windowStart = Date.now();
  const session = core.connect((m) => { if (ws.readyState === 1) ws.send(typeof m === 'string' ? m : JSON.stringify(m)); }, { ip, ua });
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', (raw) => {
    ws.alive = true;
    const now = Date.now();
    if (now - windowStart > 10e3) { windowStart = now; count = 0; }
    if (++count > 60) return; // 10초에 60건 넘으면 버린다(재전송되면 rid 로 걸러진다)
    let m;
    try { m = JSON.parse(raw.toString()); } catch { return; }
    try { session.recv(m); } catch (e) { logErr('recv', e); }
  });
  ws.on('error', (e) => logErr('ws', e));
  ws.on('close', () => {
    const k = (perIp.get(ip) || 1) - 1; if (k <= 0) perIp.delete(ip); else perIp.set(ip, k);
    try { session.close(); } catch (e) { logErr('close', e); }
  });
});

const timers = [
  setInterval(() => { try { core.tick(); } catch (e) { logErr('tick', e); } }, 5 * 60e3),
  setInterval(() => { try { core.ensureNearby(); } catch (e) { logErr('nearby', e); } }, 30 * 60e3),
  setInterval(() => { try { core.ensureLounge(); } catch (e) { logErr('lounge', e); } }, 10 * 60e3),
  setInterval(() => { wss.clients.forEach((ws) => { if (!ws.alive) return ws.terminate(); ws.alive = false; try { ws.ping(); } catch { /* 무시 */ } }); }, 30e3),
];
timers.forEach((t) => t.unref?.());
const first = setTimeout(() => { try { core.tick(); core.retryPending().catch(() => {}); } catch (e) { logErr('tick', e); } }, 20e3);
first.unref?.();

// 5) 정상 종료(SIGTERM/SIGINT): 새 연결 거부 → 접속자에게 재연결 안내 → 타이머·예약 응답 정지 → 저장 완료 대기 → 연결 닫기 → 종료
let exiting = null;
async function shutdown(sig) {
  if (exiting) return exiting;
  shuttingDown = true;
  console.log(`${sig} 수신: 정상 종료를 시작합니다.`);
  const force = setTimeout(() => { console.log('종료 시간 초과: 강제 종료'); process.exit(1); }, SHUTDOWN_TIMEOUT_MS);
  force.unref?.();
  exiting = (async () => {
    server.close(); // 새 HTTP 연결 거부(기존 요청은 마무리)
    timers.forEach(clearInterval); clearTimeout(first);
    for (const t of botTimers) clearTimeout(t); botTimers.clear();
    for (const ws of wss.clients) { try { ws.send('{"t":"server.restart"}'); } catch { /* 무시 */ } }
    let code = 0;
    try { await storage.close(); console.log('DB 저장 완료'); } catch (e) { code = 1; console.log(`[치명] 종료 중 DB 저장 실패: ${e.message}`); }
    for (const ws of wss.clients) { try { ws.close(1012, 'restart'); } catch { /* 무시 */ } }
    wss.close();
    setTimeout(() => process.exit(code), 200).unref?.();
  })();
  return exiting;
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

const PORT = env.PORT || 3000;
server.listen(PORT, () => console.log(`이음챗 서버 실행: http://localhost:${PORT}`));
