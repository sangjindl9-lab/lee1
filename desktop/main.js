// 이음 CAD 데스크톱 (Windows)
// 화면 파일은 두 곳 중 새 버전을 씁니다:
//   1) 설치 폴더에 들어 있는 기본판 (web/)
//   2) 업데이트 폴더: 문서\EumCAD\web  ← 새 버전 파일이 들어오면 자동 적용
// update.json 에 "url" 을 넣으면 인터넷 주소에서도 새 버전을 받아옵니다.
const { app, BrowserWindow, protocol, shell, dialog, Menu } = require('electron');
const path = require('path');
const fs = require('fs');

protocol.registerSchemesAsPrivileged([
  { scheme: 'eumcad', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

const BUNDLED = path.join(__dirname, 'web');
const UPDATE_DIR = path.join(app.getPath('documents'), 'EumCAD', 'web');
const REMOTE_DIR = path.join(app.getPath('userData'), 'web-remote');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.json': 'application/json', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };

const readVer = (dir) => { try { return String(JSON.parse(fs.readFileSync(path.join(dir, 'version.json'), 'utf8')).version || '0'); } catch { return '0'; } };
const usable = (dir) => fs.existsSync(path.join(dir, 'index.html'));
function newestDir() {
  let best = BUNDLED, v = readVer(BUNDLED);
  for (const d of [UPDATE_DIR, REMOTE_DIR]) { const dv = readVer(d); if (usable(d) && dv > v) { best = d; v = dv; } }
  return { dir: best, ver: v };
}
let current = newestDir();
let win = null;

function serve(request) {
  const u = new URL(request.url);
  let p = decodeURIComponent(u.pathname || '/');
  if (p === '/' || p === '') p = '/index.html';
  const file = path.normalize(path.join(current.dir, p));
  if (!file.startsWith(current.dir)) return new Response('forbidden', { status: 403 });
  try {
    const data = fs.readFileSync(file);
    return new Response(data, { headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream', 'cache-control': 'no-cache' } });
  } catch {
    return new Response('not found', { status: 404 });
  }
}

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 900, minHeight: 600, backgroundColor: '#121c24', show: false,
    title: `이음 CAD (v${current.ver})`, autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true, spellcheck: false },
  });
  Menu.setApplicationMenu(null);
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.loadURL('eumcad://app/index.html');
  win.webContents.on('page-title-updated', (e) => { e.preventDefault(); win.setTitle(`이음 CAD (v${current.ver})`); });
  // 바깥 링크는 기본 브라우저로
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('eumcad://')) { e.preventDefault(); if (/^https?:/.test(url)) shell.openExternal(url); } });
  // 단축키: F11 전체화면, Ctrl+Shift+I 개발자도구, Ctrl+R 다시 불러오기
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11') { win.setFullScreen(!win.isFullScreen()); e.preventDefault(); }
    if (input.control && input.shift && input.key.toLowerCase() === 'i') { win.webContents.toggleDevTools(); e.preventDefault(); }
    if (input.control && !input.shift && input.key.toLowerCase() === 'r') { win.reload(); e.preventDefault(); }
  });
}

// 새 버전 감시
let asking = false, skipped = null;
async function checkUpdate() {
  const next = newestDir();
  if (next.ver <= current.ver || next.ver === skipped || asking || !win) return;
  asking = true;
  const r = await dialog.showMessageBox(win, { type: 'info', buttons: ['지금 적용', '나중에'], defaultId: 0, cancelId: 1, title: '이음 CAD 업데이트', message: `새 버전(v${next.ver})이 있습니다.`, detail: '지금 적용하면 화면을 다시 불러옵니다. 그리던 도면은 자동 저장되어 그대로 남습니다.' });
  asking = false;
  if (r.response === 0) { current = next; win.setTitle(`이음 CAD (v${current.ver})`); win.reload(); }
  else skipped = next.ver;
}

// 인터넷 주소에서 새 버전 받기 (update.json 의 url 이 있을 때)
async function pullRemote() {
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'update.json'), 'utf8')); } catch { return; }
  const base = String(cfg.url || '').replace(/\/$/, ''); if (!base) return;
  try {
    const rv = await (await fetch(base + '/version.json', { cache: 'no-store' })).json();
    if (!rv || String(rv.version) <= newestDir().ver) return;
    const tmp = REMOTE_DIR + '.tmp'; fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
    for (const f of ['index.html', 'libredwg-web.js', 'libredwg-web.wasm']) {
      const res = await fetch(base + '/' + f, { cache: 'no-store' }); if (!res.ok) throw new Error(f);
      fs.writeFileSync(path.join(tmp, f), Buffer.from(await res.arrayBuffer()));
    }
    fs.writeFileSync(path.join(tmp, 'version.json'), JSON.stringify(rv));
    fs.rmSync(REMOTE_DIR, { recursive: true, force: true }); fs.renameSync(tmp, REMOTE_DIR);
    checkUpdate();
  } catch { /* 인터넷이 없으면 다음에 다시 */ }
}

const single = app.requestSingleInstanceLock();
if (!single) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    try { fs.mkdirSync(UPDATE_DIR, { recursive: true }); } catch { /* 무시 */ }
    protocol.handle('eumcad', serve);
    createWindow();
    fs.watchFile(path.join(UPDATE_DIR, 'version.json'), { interval: 3000 }, () => setTimeout(checkUpdate, 1500));
    pullRemote(); setInterval(pullRemote, 30 * 60 * 1000);
  });
  app.on('window-all-closed', () => app.quit());
}
