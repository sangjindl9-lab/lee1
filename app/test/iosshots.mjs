// App Store(6.9인치 아이폰, 1320×2868) 스크린샷: 홈 · PDF · 도면 측정 · DWG · 3D.
// 사용: CHROME=/usr/bin/google-chrome node test/iosshots.mjs <출력폴더> [ko|en|ja]
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, mkdirSync } from 'node:fs';
import { join, extname } from 'node:path';

const out = process.argv[2] || '/tmp/iosshots';
const lang = process.argv[3] || 'ko';
mkdirSync(out, { recursive: true });
const root = new URL('../www', import.meta.url).pathname;
const samples = new URL('./samples', import.meta.url).pathname;
createServer((req, res) => {
  const p = join(root, req.url === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
  if (!existsSync(p) || statSync(p).isDirectory()) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', { '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.png': 'image/png' }[extname(p)] || 'application/octet-stream');
  res.end(readFileSync(p));
}).listen(8782);

const L = {
  ko: { locale: 'ko-KR', plan: '3층 전기 평면도.dxf', pdf: '1단계 검측요청서.pdf', dwg: '기계실 배치도.dwg', step: '분전반 외함.step', dist: '거리', area: '면적' },
  en: { locale: 'en-US', plan: 'Floor 3 Electrical Plan.dxf', pdf: 'Inspection Request.pdf', dwg: 'Machine Room Layout.dwg', step: 'Panel Enclosure.step', dist: 'Distance', area: 'Area' },
  ja: { locale: 'ja-JP', plan: '3階 電気平面図.dxf', pdf: '検査依頼書.pdf', dwg: '機械室配置図.dwg', step: '分電盤筐体.step', dist: '距離', area: '面積' },
}[lang];

const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 440, height: 956 }, deviceScaleFactor: 3, hasTouch: true, locale: L.locale, timezoneId: 'Asia/Seoul' });
page.on('pageerror', (e) => console.log('[pageerror]', e.message));
await page.route(/railway\.app/, (r) => r.abort());
const shot = (n) => page.screenshot({ path: join(out, n + '.png') });

await page.goto('http://localhost:8782/');
await page.evaluate((L) => localStorage.setItem('eumviewer.recents', JSON.stringify([
  { uri: 'x:1', name: L.plan, t: Date.now() - 3600000 },
  { uri: 'x:2', name: L.pdf, t: Date.now() - 86400000 },
  { uri: 'x:3', name: L.dwg, t: Date.now() - 3 * 86400000 },
])), L);
await page.reload();
await page.waitForTimeout(800);
await shot('1-home');

async function open(file, asName) {
  const [ch] = await Promise.all([page.waitForEvent('filechooser'), page.click('#open')]);
  await ch.setFiles({ name: asName, mimeType: 'application/octet-stream', buffer: readFileSync(file) });
  await page.waitForFunction(() => !document.getElementById('viewer').hidden && document.getElementById('tools').children.length > 0, null, { timeout: 90000 });
  await page.waitForTimeout(2500);
  await page.evaluate(() => document.querySelector('.dialog .primary')?.click());
  await page.waitForTimeout(400);
}
async function home() {
  await page.click('#back');
  await page.waitForTimeout(500);
  for (const sel of ['.dialog .primary', '.sheet-item:last-child']) {
    const d = page.locator(sel);
    if (await d.count()) { await d.first().click(); break; }
  }
  await page.waitForTimeout(600);
}
const tool = async (label) => { await page.click(`#tools .tool:has-text("${label}")`); await page.waitForTimeout(300); };
const tap = async (x, y) => { await page.mouse.click(x, y); await page.waitForTimeout(250); };

await open(join(samples, 'sample.pdf'), L.pdf);
await shot('2-pdf');
await home();

await open(join(samples, 'plan-a.dxf'), L.plan);
await tool(L.dist);
await tap(18, 606); await tap(422, 606);
await tool(L.area);
await tap(220, 338); await tap(422, 338); await tap(422, 471);
await page.waitForTimeout(800);
await shot('3-cad-measure');
await home();

await open(join(samples, 'example_2000.dwg'), L.dwg);
await shot('4-dwg');
await home();

await open(join(samples, 'model.step'), L.step);
await page.waitForTimeout(2500);
await shot('5-3d');
await browser.close();
process.exit(0);
