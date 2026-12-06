// 대용량 도면 성능 측정: 열기까지 걸린 시간(ms)과 팬/줌 중 프레임 간격.
// 사용: node test/bench.mjs --tag=baseline   (www/ 빌드 후, samples/big.dxf 필요)
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';

const root = new URL('../www', import.meta.url).pathname;
const samples = new URL('./samples', import.meta.url).pathname;
const out = new URL('./out', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const tag = (process.argv.find((a) => a.startsWith('--tag=')) || '--tag=run').slice(6);
const file = process.env.BIG || join(samples, 'big.dxf');
if (!existsSync(file)) { console.error('big.dxf 없음 — node test/make-big-dxf.mjs'); process.exit(1); }

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.ttf': 'font/ttf' };
const server = createServer((req, res) => {
  const u = decodeURIComponent(req.url.split('?')[0]);
  const p = join(root, u === '/' ? 'index.html' : u);
  if (!existsSync(p) || statSync(p).isDirectory()) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', types[extname(p)] || 'application/octet-stream');
  res.end(readFileSync(p));
}).listen(8770);

const chrome = process.env.CHROME || '/workspace/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, hasTouch: true, locale: 'ko-KR' });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
await page.goto('http://localhost:8770/');
await page.waitForTimeout(600);

// 열기 시간: 파일 선택부터 도구줄이 그려질 때까지
await page.evaluate(() => { window.__t0 = performance.now(); });
const [ch] = await Promise.all([page.waitForEvent('filechooser'), page.click('#open')]);
await ch.setFiles(file);
await page.waitForFunction(() => document.getElementById('tools').children.length > 0, null, { timeout: 180000 });
const loadMs = await page.evaluate(() => performance.now() - window.__t0);
await page.waitForTimeout(1500); // 첫 화면이 실제로 그려질 시간

const info = await page.evaluate(() => {
  const t = document.getElementById('title');
  return { title: t.textContent, tools: document.getElementById('tools').children.length };
});
await page.screenshot({ path: join(out, `bench-${tag}-open.png`) });

// 팬 프레임: rAF 간격을 모은다
await page.evaluate(() => {
  window.__frames = [];
  let last = performance.now();
  window.__stop = false;
  const step = (now) => { window.__frames.push(now - last); last = now; if (!window.__stop) requestAnimationFrame(step); };
  requestAnimationFrame(step);
});
const b = await page.locator('#stage').boundingBox();
await page.mouse.move(b.x + b.width * 0.2, b.y + b.height * 0.3);
await page.mouse.down();
for (let i = 1; i <= 40; i++) await page.mouse.move(b.x + b.width * 0.2 + i * 4, b.y + b.height * 0.3 + i * 3);
await page.mouse.up();
await page.waitForTimeout(400);
// 휠 줌
for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(60); }
for (let i = 0; i < 8; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(60); }
await page.waitForTimeout(300);
const frames = await page.evaluate(() => { window.__stop = true; return window.__frames; });
const fs = frames.slice(3).sort((a, c) => a - c);
const p = (q) => fs[Math.min(fs.length - 1, Math.floor(fs.length * q))] || 0;

const stats = await page.evaluate(() => window.__cadStats || null);
const result = {
  tag, file: file.split('/').pop(), sizeMB: +(statSync(file).size / 1048576).toFixed(1),
  loadMs: Math.round(loadMs), tools: info.tools, cadStats: stats,
  frames: fs.length, frameMedianMs: +p(0.5).toFixed(1), frameP95Ms: +p(0.95).toFixed(1),
  fpsMedian: +(1000 / Math.max(1, p(0.5))).toFixed(1), p99Ms: +p(0.99).toFixed(1), maxMs: +Math.max(0, ...fs).toFixed(1),
  longFrames: fs.filter((x) => x > 100).length, veryLong: fs.filter((x) => x > 400).length,
  errors,
};
writeFileSync(join(out, `bench-${tag}.json`), JSON.stringify(result, null, 1));
console.log(JSON.stringify(result, null, 1));
await browser.close();
server.close();
