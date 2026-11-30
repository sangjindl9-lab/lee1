// 이음 CAD 웹판 + 데스크톱(exe) 업데이트 서버
const http = require('http'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.json': 'application/json; charset=utf-8' };
http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/' || p === '') p = '/index.html';
  if (p === '/health') { res.writeHead(200); return res.end('ok'); }
  if (p === '/download' || p === '/EumCAD-Setup.exe' || p === '/download/EumCAD-Setup.exe') return sendSetup(res);
  const file = path.normalize(path.join(ROOT, p));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    const ext = path.extname(file);
    res.writeHead(200, { 'content-type': MIME[ext] || 'application/octet-stream', 'cache-control': ext === '.wasm' ? 'public, max-age=86400' : 'no-cache', 'access-control-allow-origin': '*' });
    res.end(data);
  });
}).listen(Number(process.env.PORT || 8080), () => console.log('eum-cad server on', process.env.PORT || 8080));

// 설치 파일: GitHub 100MB 제한 때문에 dl/ 에 조각으로 두고 이어서 보냄
function sendSetup(res) {
  const dir = path.join(__dirname, 'dl');
  let parts;
  try { parts = fs.readdirSync(dir).filter((f) => f.startsWith('EumCAD-Setup.exe.part')).sort(); } catch { parts = []; }
  if (!parts.length) { res.writeHead(404); return res.end('설치 파일 없음'); }
  const size = parts.reduce((n, f) => n + fs.statSync(path.join(dir, f)).size, 0);
  res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': size, 'content-disposition': "attachment; filename=\"EumCAD-Setup.exe\"; filename*=UTF-8''%EC%9D%B4%EC%9D%8CCAD-%EC%84%A4%EC%B9%98.exe", 'cache-control': 'no-cache' });
  let i = 0;
  const next = () => {
    if (i >= parts.length) return res.end();
    const st = fs.createReadStream(path.join(dir, parts[i++]));
    st.on('error', () => res.destroy());
    st.on('end', next);
    st.pipe(res, { end: false });
  };
  next();
}
