// 이음 방문자 카운터 — 여러 사이트의 하루 방문자(순방문자·페이지뷰)를 모으는 작은 서버
// 의존성 없음 (Node 20+). 데이터는 DATA_DIR/stats.json 하나에 날짜별로 쌓인다.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const PORT = Number(process.env.PORT || 8080);
const DATA_DIR = process.env.DATA_DIR || './data';
const FILE = path.join(DATA_DIR, 'stats.json');
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/$/, '');
// "도메인|이름" 을 쉼표로 — 여기 적힌 도메인에서 온 방문만 센다
// "도메인|이름|app" — 세 번째 칸이 app 이면 앱 서버가 /api/app-hit 로 알려 주는 앱(사용자 수 기준)
const SITES = (process.env.SITES || 'ieumerp.kr|이음ERP 소개,free.ieumerp.kr|포샵 (free),fm2.ieumerp.kr|파일관리자2,eumchat-production.up.railway.app|이음챗,eumtalk.app|이음톡|app')
  .split(',').map((s) => s.trim()).filter(Boolean).map((s) => { const [host, name, kind] = s.split('|'); return { host: host.trim().toLowerCase(), name: (name || host).trim(), app: (kind || '').trim() === 'app' }; });
const APP_HIT_KEY = process.env.APP_HIT_KEY || '';
const HOSTS = new Set(SITES.map((s) => s.host));
const MAX_KEYS = 300; // 하루·사이트당 페이지·유입경로 종류 상한
const BOT = /bot|crawl|spider|slurp|headless|lighthouse|pagespeed|preview|facebookexternalhit|yeti|daum(oa)?|bingpreview|python|curl|wget|axios|node-fetch|go-http|java\/|phantom|puppeteer|playwright|selenium|monitor|uptime/i;

fs.mkdirSync(DATA_DIR, { recursive: true });
let db = { salt: crypto.randomBytes(16).toString('hex'), days: {}, uniq: {} };
try { db = { ...db, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch {}
const uniqSets = new Map(); // "날짜|사이트" -> Set(해시)
for (const [day, bySite] of Object.entries(db.uniq || {})) for (const [s, arr] of Object.entries(bySite)) uniqSets.set(`${day}|${s}`, new Set(arr));
const recent = []; // 최근 방문 몇 건 (메모리만, 화면의 라이브 표시용)

let dirty = false;
function save() {
  if (!dirty) return;
  dirty = false;
  // 순방문자 판별용 해시는 오늘·어제 것만 남긴다
  const keep = new Set([kstDay(0), kstDay(-1)]);
  const uniq = {};
  for (const [k, set] of uniqSets) {
    const [day, s] = k.split('|');
    if (!keep.has(day)) { uniqSets.delete(k); continue; }
    (uniq[day] ||= {})[s] = [...set];
  }
  db.uniq = uniq;
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, FILE);
}
setInterval(save, 10_000).unref();
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { try { dirty = true; save(); } finally { process.exit(0); } });

function kstNow() { return new Date(Date.now() + 9 * 3600_000); }
function kstDay(offset = 0) { return new Date(Date.now() + 9 * 3600_000 + offset * 86400_000).toISOString().slice(0, 10); }

function normHost(h) { return String(h || '').toLowerCase().replace(/^www\./, '').replace(/:\d+$/, ''); }
function refLabel(ref, site) {
  if (!ref) return '직접 방문';
  let u; try { u = new URL(ref); } catch { return '직접 방문'; }
  const h = normHost(u.hostname);
  if (h === site) return null; // 같은 사이트 안에서 이동
  if (/naver\.com$/.test(h)) return h.startsWith('blog.') ? '네이버 블로그' : h.startsWith('cafe.') ? '네이버 카페' : '네이버';
  if (/google\./.test(h)) return '구글';
  if (/daum\.net$|kakao\.com$/.test(h)) return h.includes('kakao') ? '카카오' : '다음';
  if (/bing\.com$/.test(h)) return '빙';
  if (/youtube\.com$|youtu\.be$/.test(h)) return '유튜브';
  if (/facebook\.com$|instagram\.com$/.test(h)) return h.includes('insta') ? '인스타그램' : '페이스북';
  if (/tistory\.com$/.test(h)) return '티스토리';
  if (HOSTS.has(h)) return h; // 우리 다른 사이트에서 넘어옴
  return h;
}
function bump(obj, key, n = 1) {
  if (key == null) return;
  if (!(key in obj) && Object.keys(obj).length >= MAX_KEYS) key = '(기타)';
  obj[key] = (obj[key] || 0) + n;
}

function record(req, body) {
  const ua = String(req.headers['user-agent'] || '');
  if (!ua || BOT.test(ua)) return;
  const site = normHost(body.h);
  if (!HOSTS.has(site) || SITES.find((s) => s.host === site)?.app) return;
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  count(site, `${ip}|${ua}`, body, /mobi|android|iphone|ipad/i.test(ua) ? '모바일' : 'PC');
}

// 앱 서버가 알려 주는 접속: { app, uid, platform } — 같은 사용자는 하루 1명, 접속은 서버가 10분에 한 번만 보낸다
function recordApp(body) {
  const site = String(body.app || '').toLowerCase();
  const conf = SITES.find((s) => s.host === site);
  if (!conf?.app || !body.uid) return false;
  const plat = String(body.platform || '').toLowerCase();
  count(site, `uid|${body.uid}`, { p: plat ? `/${plat}` : '/앱', r: '', u: '', lbl: '앱 실행' }, plat === 'ios' ? 'iOS' : plat === 'web' ? '웹' : plat === 'android' ? 'Android' : '앱');
  return true;
}

function count(site, who, body, device) {
  const day = kstDay(0);
  const hour = kstNow().getUTCHours();
  const d = ((db.days[day] ||= {})[site] ||= { pv: 0, uv: 0, h: Array(24).fill(0), hu: Array(24).fill(0), p: {}, r: {}, dev: {}, nw: 0 });
  const id = crypto.createHash('sha256').update(`${db.salt}|${day}|${site}|${who}`).digest('base64url').slice(0, 16);
  const key = `${day}|${site}`;
  let set = uniqSets.get(key); if (!set) uniqSets.set(key, (set = new Set()));
  const isNew = !set.has(id);
  d.pv++; d.h[hour]++;
  let p = String(body.p || '/').slice(0, 120).split('#')[0];
  p = p.split('?')[0] || '/';
  bump(d.p, p);
  if (isNew) {
    set.add(id);
    d.uv++; d.hu[hour]++;
    const utm = String(body.u || '').slice(0, 40);
    bump(d.r, body.lbl || (utm ? `utm:${utm}` : (refLabel(body.r, site) ?? '직접 방문')));
    bump(d.dev, device);
    if (body.f) d.nw++; // 이 브라우저로 처음 온 사람
  }
  recent.unshift({ t: Date.now(), s: site, p, n: isNew });
  recent.length = Math.min(recent.length, 30);
  dirty = true;
}

const TRACKER = (origin) => `(function(){try{
if(navigator.webdriver)return;var d=document,l=location,k='eum_v';
var f=0;try{if(!localStorage.getItem(k)){localStorage.setItem(k,'1');f=1}}catch(e){}
var q=new URLSearchParams(l.search);
var b=JSON.stringify({h:l.hostname,p:l.pathname,r:d.referrer,u:q.get('utm_source')||'',f:f});
var u='${origin}/hit';
if(navigator.sendBeacon&&navigator.sendBeacon(u,b))return;
fetch(u,{method:'POST',body:b,keepalive:true,mode:'no-cors'});
}catch(e){}})();`;

function json(res, code, obj) { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(obj)); }

function statsPayload(days) {
  const n = Math.max(1, Math.min(400, Number(days) || 30));
  const list = [];
  for (let i = n - 1; i >= 0; i--) {
    const day = kstDay(-i);
    const row = { day, sites: {} };
    for (const s of SITES) { const d = db.days[day]?.[s.host]; row.sites[s.host] = d || null; }
    list.push(row);
  }
  return { now: Date.now(), today: kstDay(0), sites: SITES, days: list, recent: recent.slice(0, 12), firstDay: Object.keys(db.days).sort()[0] || null };
}

const DASH = fs.readFileSync(new URL('./dashboard.html', import.meta.url), 'utf8');

http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const origin = PUBLIC_URL || `https://${req.headers.host}`;
  if (url.pathname === '/health') return json(res, 200, { ok: true });
  if (url.pathname === '/t.js') {
    res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'public, max-age=3600', 'access-control-allow-origin': '*' });
    return res.end(TRACKER(origin));
  }
  if (url.pathname === '/hit') {
    res.setHeader('access-control-allow-origin', '*');
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type' }); return res.end(); }
    if (req.method !== 'POST') { res.writeHead(405); return res.end(); }
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 4000) req.destroy(); });
    req.on('end', () => { try { record(req, JSON.parse(raw || '{}')); } catch {} res.writeHead(204); res.end(); });
    return;
  }
  if (url.pathname === '/api/app-hit' && req.method === 'POST') {
    if (!APP_HIT_KEY || req.headers['x-key'] !== APP_HIT_KEY) { res.writeHead(403); return res.end(); }
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 2000) req.destroy(); });
    req.on('end', () => { let ok = false; try { ok = recordApp(JSON.parse(raw || '{}')); } catch {} res.writeHead(ok ? 204 : 400); res.end(); });
    return;
  }
  if (url.pathname === '/api/stats') return json(res, 200, statsPayload(url.searchParams.get('days')));
  if (url.pathname === '/api/export.csv') {
    const data = statsPayload(url.searchParams.get('days') || 365);
    const head = ['날짜', ...SITES.flatMap((s) => [`${s.name} 방문자`, `${s.name} 페이지뷰`]), '합계 방문자', '합계 페이지뷰'];
    const rows = data.days.map((r) => { let uv = 0, pv = 0; const cells = SITES.flatMap((s) => { const d = r.sites[s.host]; uv += d?.uv || 0; pv += d?.pv || 0; return [d?.uv || 0, d?.pv || 0]; }); return [r.day, ...cells, uv, pv]; });
    res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="visitors-${data.today}.csv"` });
    return res.end('﻿' + [head, ...rows].map((r) => r.join(',')).join('\n'));
  }
  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache', 'x-robots-tag': 'noindex' });
    return res.end(DASH.replaceAll('__ORIGIN__', origin));
  }
  if (url.pathname === '/robots.txt') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('User-agent: *\nDisallow: /\n'); }
  res.writeHead(404); res.end('not found');
}).listen(PORT, () => console.log(`visitors on :${PORT}, sites: ${[...HOSTS].join(', ')}`));
