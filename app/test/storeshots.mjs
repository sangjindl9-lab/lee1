// 구글 플레이 스토어용 스크린샷(한국어, 1080×1920): 글자 찾기 · 측정(각도/반지름/호) · 수량 산출표 · 도면 비교 · 3D.
// 사용: node test/storeshots.mjs [출력폴더]
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';

const out = process.argv[2] || new URL('./store-out', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
const root = new URL('../www', import.meta.url).pathname;
const samples = new URL('./samples', import.meta.url).pathname;
const server = createServer((req, res) => {
  const p = join(root, req.url === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
  if (!existsSync(p) || statSync(p).isDirectory()) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.png': 'image/png' }[extname(p)] || 'application/octet-stream');
  res.end(readFileSync(p));
}).listen(8781);

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/workspace/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell', args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 540, height: 960 }, deviceScaleFactor: 2, hasTouch: true, locale: 'ko-KR', timezoneId: 'Asia/Seoul' });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
const shot = (n) => page.screenshot({ path: join(out, n + '.png') });

await page.goto('http://localhost:8781/');
await page.route(/railway\.app/, (r) => r.abort());
await page.evaluate(() => localStorage.setItem('eumviewer.recents', JSON.stringify([
  { uri: 'x:1', name: '3층 전기 평면도.dxf', t: Date.now() - 3600000 },
  { uri: 'x:2', name: '1단계 검측요청서.pdf', t: Date.now() - 86400000 },
])));
await page.reload();
await page.waitForTimeout(700);

async function open(file, asName) {
  const [ch] = await Promise.all([page.waitForEvent('filechooser'), page.click('#open')]);
  await ch.setFiles({ name: asName, mimeType: 'application/octet-stream', buffer: readFileSync(file) });
  await page.waitForFunction(() => !document.getElementById('viewer').hidden && document.getElementById('tools').children.length > 0, null, { timeout: 60000 });
  await page.waitForTimeout(1800);
  await page.evaluate(() => document.querySelector('.dialog .primary')?.click());
  await page.waitForTimeout(400);
}
const tool = async (label) => { await page.click(`#tools .tool:has-text("${label}")`); await page.waitForTimeout(300); };
/** 도면 좌표 → 화면 좌표 */
async function at(dx, dy) {
  return page.evaluate(([dx, dy]) => {
    const svg = document.querySelector('.cad svg');
    const r = svg.getBoundingClientRect();
    const vb = svg.getAttribute('viewBox').split(' ').map(Number);
    return { x: r.left + (dx - vb[0]) / vb[2] * r.width, y: r.top + (-dy - vb[1]) / vb[3] * r.height };
  }, [dx, dy]);
}
async function tapD(dx, dy) { const p = await at(dx, dy); await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(220); }

// ── 1. 도면 글자 찾기 ──
async function home() {
  await page.click('#back');
  await page.waitForTimeout(400);
  const d = page.locator('.dialog .primary');
  if (await d.count()) await d.click();
  else {
    const s2 = page.locator('.sheet-item:has-text("저장하지 않고")');
    if (await s2.count()) await s2.click();
  }
  await page.waitForTimeout(600);
}

await open(join(samples, 'plan-a.dxf'), '3층 전기 평면도.dxf');
await tool('찾기');
await page.waitForSelector('.dialog');
await page.fill('.dialog input', '안방');
await page.click('.dialog .btn:has-text("찾기")');
await page.waitForTimeout(1400);
await shot('01-find-text');
await home();

// ── 2. 각도·반지름·호 길이 측정 ──
await open(join(samples, 'plan-a.dxf'), '3층 전기 평면도.dxf');
await tool('각도');
await tapD(3000, 4000); await tapD(6000, 4000); await tapD(6000, 7000);
await tool('반지름');
await tapD(9000, 6000); await tapD(8300, 6000);
await tool('호 길이');
await tapD(6900, 1200); await tapD(6636, 1836); await tapD(6000, 2100);
await page.waitForTimeout(800);
await shot('02-measure-angle-radius-arc');
await home();

// ── 3. 수량 산출표 ──
await open(join(samples, 'plan-a.dxf'), '3층 전기 평면도.dxf');
await tool('수량');
await page.waitForTimeout(900);
await shot('03-quantity-takeoff');
await page.click('.panel-head .btn');
await home();

// ── 4. 도면 비교(개정 전후) ──
await open(join(samples, 'plan-a.dxf'), '3층 전기 평면도.dxf');
const [ch2] = await Promise.all([page.waitForEvent('filechooser'), page.click('#tools .tool:has-text("비교")')]);
await ch2.setFiles(join(samples, 'plan-b.dxf'));
await page.waitForTimeout(2600);
await shot('04-drawing-diff');
await page.click('.diff-x');
await home();

// ── 5. 3D 보기 ──
await open(join(samples, 'plan-a.dxf'), '3층 전기 평면도.dxf');
await tool('3D');
await page.waitForTimeout(2600);
await shot('05-3d-view');
await page.click('.cad3d-bar .btn');

await browser.close();
server.close();
console.log('storeshots →', out);
