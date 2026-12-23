// 광케이블 포설 수량 일일보고 — 의존성 없는 Node 서버
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'data.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

const DEFAULTS = {
  settings: {
    project: '',
    company: '㈜에스에스전력',
    reporter: '',
    zones: [
      { id: 'z1', name: '1공구', total: 5960 },
      { id: 'z2', name: '2공구', total: 6269 },
    ],
    // 접속 공정: 설계수량은 사용자가 설정에서 입력
    splice: { unit: '개소', totals: { z1: 0, z2: 0 } },
  },
  entries: {},
};

fs.mkdirSync(DATA_DIR, { recursive: true });
let db = JSON.parse(JSON.stringify(DEFAULTS));
if (fs.existsSync(DATA_FILE)) db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
if (!db.settings.splice) db.settings.splice = JSON.parse(JSON.stringify(DEFAULTS.settings.splice));

function save() {
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DATA_FILE);
}

const text = (v, max) => String(v == null ? '' : v).slice(0, max);

// 수량: 빈 값은 null, 그 외에는 0 이상 숫자(소수 1자리)
function qty(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 1e7) throw new Error('수량은 0 이상의 숫자여야 합니다');
  return Math.round(n * 10) / 10;
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 100000) { reject(new Error('요청이 너무 큽니다')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch (e) { reject(new Error('잘못된 요청입니다')); }
    });
    req.on('error', reject);
  });
}

function json(res, code, body) {
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };

async function api(req, res, url) {
  if (url === '/api/state' && req.method === 'GET') return json(res, 200, db);

  if (url === '/api/settings' && req.method === 'PUT') {
    const b = await readBody(req);
    const totals = b.totals || {};
    const next = db.settings.zones.map((z) => {
      const t = qty(totals[z.id]);
      if (t === null || t <= 0) throw new Error(z.name + ' 설계수량을 입력하세요');
      return t;
    });
    if (b.spliceTotals) {   // 접속 설계수량은 비워 둘 수 있음(0)
      const st = {};
      for (const z of db.settings.zones) st[z.id] = qty(b.spliceTotals[z.id]) || 0;
      db.settings.splice = { unit: text(b.spliceUnit, 10).trim() || '개소', totals: st };
    }
    db.settings.zones.forEach((z, i) => { z.total = next[i]; });
    db.settings.project = text(b.project, 100);
    db.settings.company = text(b.company, 60);
    db.settings.reporter = text(b.reporter, 40);
    save();
    return json(res, 200, db.settings);
  }

  const m = url.match(/^\/api\/entries\/(\d{4}-\d{2}-\d{2})$/);
  if (m && req.method === 'PUT') {
    const b = await readBody(req);
    const half = (src) => {
      const out = {};
      for (const z of db.settings.zones) {
        const v = (src || {})[z.id] || {};
        out[z.id] = { am: qty(v.am), pm: qty(v.pm) };
      }
      return out;
    };
    const old = db.entries[m[1]] || {};
    // 접속 칸이 없는 예전 화면에서 저장해도 이미 적어 둔 접속 수량은 지우지 않는다
    const splice = b.splice ? half(b.splice) : (old.splice || half({}));
    db.entries[m[1]] = { values: half(b.values), splice, note: text(b.note, 1000), updatedAt: new Date().toISOString() };
    save();
    return json(res, 200, db.entries[m[1]]);
  }
  if (m && req.method === 'DELETE') {
    delete db.entries[m[1]];
    save();
    return json(res, 200, { ok: true });
  }
  json(res, 404, { error: '없는 주소입니다' });
}

http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  if (url.startsWith('/api/')) {
    api(req, res, url).catch((e) => json(res, 400, { error: e.message }));
    return;
  }
  const file = path.join(PUBLIC_DIR, path.normalize(url === '/' ? '/index.html' : url));
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); res.end(); return; }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); res.end('Not found'); return; }
    const vendor = url.startsWith('/vendor/');
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': vendor ? 'public, max-age=604800' : 'no-cache',
    });
    res.end(buf);
  });
}).listen(PORT, () => console.log('cable-report listening on ' + PORT + ', data: ' + DATA_FILE));
