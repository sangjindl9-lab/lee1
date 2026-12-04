// 이음챗 서버 — 빌드된 화면(dist)을 내려주고 /ws 로 실시간 채팅을 처리한다.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocketServer } from 'ws';
import { createCore } from '../shared/core.js';
import { verifyPurchase, verifySubscription, googleReady, googleSelfCheck } from './google.js';
import webpush from 'web-push';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA_DIR = process.env.DATA_DIR || path.join(root, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');
fs.mkdirSync(DATA_DIR, { recursive: true });

let data;
try { data = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { data = undefined; }

let timer = null;
const save = (db) => {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    fs.writeFile(DB_FILE + '.tmp', JSON.stringify(db), (e) => { if (!e) fs.rename(DB_FILE + '.tmp', DB_FILE, () => {}); });
  }, 1000);
};

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
if (!ADMIN_PASSWORD) console.log('ADMIN_PASSWORD 가 없어 관리자 화면(/admin)은 잠겨 있습니다.');
googleSelfCheck();
if (!googleReady) console.log('GOOGLE_SERVICE_ACCOUNT_JSON / ANDROID_PACKAGE 가 없어 Google 결제 검증이 꺼져 있습니다.');
// 휴대폰 알림(웹 푸시). 키는 Railway 변수 VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY.
const VAPID_PUBLIC = process.env.VAPID_PUBLIC_KEY || '';
const VAPID_PRIVATE = process.env.VAPID_PRIVATE_KEY || '';
let sendPush = null;
if (VAPID_PUBLIC && VAPID_PRIVATE) {
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:pm999@naver.com', VAPID_PUBLIC, VAPID_PRIVATE);
  sendPush = (sub, payload) => webpush.sendNotification(sub, JSON.stringify(payload), { TTL: 6 * 3600, urgency: 'high' });
} else console.log('VAPID 키가 없어 휴대폰 알림이 꺼져 있습니다.');
let core = null;
// 가상 회원(주변 사람)이 대화 신청을 받으면 잠시 뒤 수락하고, 인사를 받으면 답한다.
// 실제 회원끼리의 대화에는 전혀 관여하지 않는다.
const BOT_GREETS = [
  '안녕하세요! 신청 주셔서 반가워요.', '안녕하세요~ 잘 부탁드려요!', '반가워요. 오늘 하루 어떠셨어요?',
  '안녕하세요! 동네 이야기 많이 나눠요.', '와 주셨네요. 편하게 말 걸어 주세요.',
];
const BOT_REPLIES = [
  '반가워요! 오늘 하루 어떠셨어요?', '오 그렇군요. 저도 비슷해요.', '재밌네요, 조금 더 얘기해 주세요.',
  '저는 요즘 날씨가 좋아서 자주 걸어요.', '그건 처음 들어봐요. 어떤 건가요?', '맞아요, 공감합니다.',
  '주말에는 보통 뭐 하세요?', '좋은 생각이네요!', '동네에 그런 곳이 있었네요.',
  '저도 한번 가 보고 싶어요.', '오늘은 좀 어땠어요?', '얘기 들으니 저도 기분이 좋아지네요.',
  '그럼 다음에 같이 가요.', '혹시 근처에 조용한 카페 아세요?', '고마워요, 좋은 하루 보내세요!',
];
const pickOne = (a) => a[Math.floor(Math.random() * a.length)];
const later = (fn, ms) => { const t = setTimeout(() => { try { fn(); } catch { /* 무시 */ } }, ms); if (t.unref) t.unref(); };
const isBot = (id) => !!core?.db.users[id]?.bot;
const hook = (e) => {
  if (!core || !e?.conv) return;
  const c = e.conv;
  if (e.type === 'conv.request' && isBot(c.b)) {
    later(() => core.act(c.b, { t: 'conv.accept', id: c.id }), 6000 + Math.random() * 12000);
    later(() => core.act(c.b, { t: 'conv.send', id: c.id, text: pickOne(BOT_GREETS) }), 12000 + Math.random() * 12000);
  } else if (e.type === 'conv.msg' && e.msg && !isBot(e.msg.uid)) {
    const bot = c.a === e.msg.uid ? c.b : c.a;
    if (!isBot(bot)) return;
    later(() => core.act(bot, { t: 'conv.read', id: c.id }), 1500 + Math.random() * 2500);
    later(() => core.act(bot, { t: 'conv.send', id: c.id, text: pickOne(BOT_REPLIES) }), 4000 + Math.random() * 5000);
  }
};
core = createCore({ data, save, adminPassword: ADMIN_PASSWORD, verifyPurchase: googleReady ? verifyPurchase : null, verifySubscription: googleReady ? verifySubscription : null, sendPush, pushKey: VAPID_PUBLIC, hook });
// 지역마다 30~60명의 주변 사람을 채운다(이미 있으면 부족한 만큼만).
try {
  const seed = core.ensureNearby();
  const total = Object.values(seed.targets).reduce((n, v) => n + v, 0);
  console.log(`주변 사람 시드: 지역 ${Object.keys(seed.targets).length}곳 · 목표 ${total}명 · 추가 ${seed.added}명`);
} catch (e) { console.log('주변 사람 시드 실패:', e.message); }
// 라운지에 가상 회원의 글·댓글을 채운다(처음 한 번은 기본 글, 이후에는 시간표만 당기고 새 글을 조금씩 올린다).
try {
  const lounge = core.ensureLounge();
  console.log(`라운지 시드: 글 ${lounge.total}개(시드 ${lounge.seed}개) · 추가 ${lounge.added}개`);
} catch (e) { console.log('라운지 시드 실패:', e.message); }

const app = express();
app.get('/health', (_q, r) => r.json({
  ok: true, users: Object.keys(core.db.users).length,
  virtual: Object.values(core.db.users).filter((u) => u.seed && !u.gone).length,
}));
// 안드로이드 앱(TWA)이 이 사이트의 주인임을 증명하는 파일
app.get('/.well-known/assetlinks.json', (_q, r) => r.json(process.env.ANDROID_PACKAGE && process.env.ANDROID_SHA256 ? [{
  relation: ['delegate_permission/common.handle_all_urls'],
  target: { namespace: 'android_app', package_name: process.env.ANDROID_PACKAGE, sha256_cert_fingerprints: process.env.ANDROID_SHA256.split(',').map((x) => x.trim()) },
}] : []));
// 서비스워커는 항상 최신을 받도록 캐시하지 않는다.
app.get('/sw.js', (_q, r) => { r.set('Cache-Control', 'no-cache'); r.sendFile(path.join(root, 'dist', 'sw.js')); });
app.use(express.static(path.join(root, 'dist'), { extensions: ['html'] })); // /privacy → privacy.html
app.get('*', (_q, r) => r.sendFile(path.join(root, 'dist', 'index.html')));

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 64 * 1024 });

wss.on('connection', (ws, req) => {
  ws.alive = true;
  // Railway 등 프록시 뒤에서는 x-forwarded-for 의 첫 값이 실제 접속 IP 다.
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const ua = String(req.headers['user-agent'] || '');
  let count = 0; let windowStart = Date.now();
  const session = core.connect((m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); }, { ip, ua });
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', (raw) => {
    const now = Date.now();
    if (now - windowStart > 10e3) { windowStart = now; count = 0; }
    if (++count > 60) return; // 10초에 60건 넘으면 버린다
    try { session.recv(JSON.parse(raw.toString())); } catch { /* 잘못된 메시지는 무시 */ }
  });
  ws.on('close', () => session.close());
});

setInterval(() => core.tick(), 5 * 60e3);
setTimeout(() => core.tick(), 20e3);
// 실제 회원이 늘면 그만큼 가상 회원을 다시 맞춘다(부족한 만큼만 채우므로 인원은 목표치를 넘지 않는다).
setInterval(() => { try { core.ensureNearby(); } catch { /* 무시 */ } }, 30 * 60e3).unref?.();
// 라운지 글이 낡지 않게 10분마다 시간표를 당기고 새 글을 올린다.
setInterval(() => { try { core.ensureLounge(); } catch { /* 무시 */ } }, 10 * 60e3).unref?.();
setInterval(() => {
  wss.clients.forEach((ws) => { if (!ws.alive) return ws.terminate(); ws.alive = false; ws.ping(); });
}, 30e3);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`이음챗 서버 실행: http://localhost:${PORT}`));
