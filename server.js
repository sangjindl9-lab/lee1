// ITS 터널 광케이블 계통도·선번장 — 의존성 없는 Node 서버
const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const DATA_DIR = process.env.DATA_DIR || process.env.RAILWAY_VOLUME_MOUNT_PATH || path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'data.json');
const PUBLIC_DIR = path.join(__dirname, 'public');

// 처음 열었을 때의 기본 구성: 춘천댐 삼거리 → 전기실 8곳(1공구 4·2공구 1·3공구 3) → 통합관리소 → 화천 기존터널
function defaults() {
  const nodes = [{ id: 'n0', name: '춘천댐 삼거리', zone: '', kind: 'start', len: null, passMode: '' }];
  [['1공구', ['갈월터널', '오월터널', '원평1터널', '원평3터널']], ['2공구', ['말고개터널']], ['3공구', ['현지터널', '3공구 2터널', '3공구 3터널']]].forEach(([zone, names]) => {
    names.forEach((name) => {
      nodes.push({ id: 'n' + nodes.length, name, zone, kind: 'room', len: null, passMode: '', equip: [] });
    });
  });
  nodes.push({ id: 'n9', name: '통합관리소', zone: '3공구', kind: 'center', len: null, passMode: '' });
  nodes.push({ id: 'n10', name: '화천 기존터널', zone: '', kind: 'end', len: null, passMode: '' });
  // 전기실마다 2코아(IN 계열 1 + OUT 계열 1)를 통합관리소까지
  const circuits = nodes.filter((n) => n.kind === 'room').map((n, i) => (
    { id: 'c' + (i + 1), name: '', cores: [i + 1, 24 + i + 1], from: n.id, to: 'n9', drops: [], auto: true }
  ));
  circuits.push({ id: 'c9', name: '상위망 연계', cores: [], from: 'n0', to: 'n10', drops: ['n9'], auto: false });
  return {
    project: {
      name: '', company: '㈜에스에스전력', author: '', cable: '광케이블 SM 48C',
      cores: 48, perTube: 12, inCount: 24, passMode: 'patch',
      colors: '청,등,녹,갈,회,백,적,흑,황,자,분홍,연청',
    },
    nodes, circuits, notes: {},
  };
}

fs.mkdirSync(DATA_DIR, { recursive: true });
let store = { rev: 0, data: defaults() };
if (fs.existsSync(DATA_FILE)) store = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));

function save() {
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(store));
  fs.renameSync(tmp, DATA_FILE);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 1000000) { reject(new Error('요청이 너무 큽니다')); req.destroy(); return; }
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
  if (url === '/api/data' && req.method === 'GET') return json(res, 200, store);

  if (url === '/api/data' && req.method === 'PUT') {
    const b = await readBody(req);
    // 다른 기기에서 먼저 고친 내용을 덮어쓰지 않도록 판 번호를 확인한다
    if (b.rev !== store.rev) return json(res, 409, store);
    const d = b.data;
    if (!d || !d.project || !Array.isArray(d.nodes) || !Array.isArray(d.circuits)) throw new Error('자료 형식이 맞지 않습니다');
    store = { rev: store.rev + 1, data: d };
    save();
    return json(res, 200, { rev: store.rev });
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
}).listen(PORT, () => console.log('its-fiber listening on ' + PORT + ', data: ' + DATA_FILE));
