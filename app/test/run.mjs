// 화면 자동 점검: PDF(회귀) + 도면 글자 찾기·측정(각도/반지름/호)·수량 산출표·도면 비교·3D.
// 사용: node test/run.mjs   (www/ 가 빌드되어 있어야 함, test/make-samples.mjs 로 샘플 생성)
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFileSync, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join, extname } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = new URL('../www', import.meta.url).pathname;
const samples = process.env.SAMPLES || new URL('./samples', import.meta.url).pathname;
const out = new URL('./out', import.meta.url).pathname;
mkdirSync(out, { recursive: true });
if (!existsSync(join(samples, 'plan-a.dxf'))) execFileSync(process.execPath, [new URL('./make-samples.mjs', import.meta.url).pathname]);

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.ttf': 'font/ttf', '.bcmap': 'application/octet-stream' };
const server = createServer((req, res) => {
  const p = join(root, decodeURIComponent(req.url.split('?')[0]) === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
  if (!existsSync(p) || statSync(p).isDirectory()) { res.statusCode = 404; return res.end(); }
  res.setHeader('content-type', types[extname(p)] || 'application/octet-stream');
  res.end(readFileSync(p));
}).listen(8765);

const chrome = process.env.CHROME || '/workspace/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell';
const browser = await chromium.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, hasTouch: true, acceptDownloads: true, locale: 'ko-KR' });
const errors = [];
const results = [];
const ok = (name, cond, extra = '') => { results.push({ name, pass: !!cond, extra }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' — ' + extra : '')); };
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 300)); });
page.on('pageerror', (e) => { errors.push(e.message); console.log('[pageerror]', e.message); });

async function open(file) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#open')]);
  await chooser.setFiles(file);
  await page.waitForFunction(() => document.getElementById('viewer').hidden === false && document.getElementById('tools').children.length > 0, null, { timeout: 90000 });
  await page.waitForTimeout(1200);
}
async function shot(name) { await page.screenshot({ path: join(out, name + '.png') }); console.log('shot', name); }
async function tool(label) { await page.click(`#tools .tool:has-text("${label}")`); await page.waitForTimeout(250); }
async function stagePt(x, y) { const b = await page.locator('#stage').boundingBox(); return { x: b.x + x, y: b.y + y }; }
async function tap(x, y) { const p = await stagePt(x, y); await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(260); }
async function drag(x1, y1, x2, y2) {
  const a = await stagePt(x1, y1), b = await stagePt(x2, y2);
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  for (let i = 1; i <= 8; i++) await page.mouse.move(a.x + (b.x - a.x) * i / 8, a.y + (b.y - a.y) * i / 8);
  await page.mouse.up(); await page.waitForTimeout(200);
}
async function dialog(values, okLabel = '확인') {
  await page.waitForSelector('.dialog');
  for (const [i, v] of values.entries()) {
    const inp = page.locator('.dialog input, .dialog textarea, .dialog select').nth(i);
    if (await inp.evaluate((e) => e.tagName) === 'SELECT') await inp.selectOption(String(v)); else await inp.fill(String(v));
  }
  await page.click(`.dialog .btn:has-text("${okLabel}")`);
  await page.waitForTimeout(250);
}
async function goHome() {
  await page.click('#back'); await page.waitForTimeout(400);
  if (await page.locator('.sheet').count()) await page.click('.sheet-item:has-text("저장하지 않고")');
  else if (await page.locator('.dialog').count()) await page.click('.dialog .btn.primary');
  await page.waitForTimeout(500);
}

await page.goto('http://localhost:8765/');
await shot('00-home');

// ── PDF 회귀 ──
await open(join(samples, 'sample.pdf'));
ok('PDF 열기', await page.locator('#kind').textContent() === 'PDF 편집');
await tool('펜'); await drag(120, 300, 260, 360); await drag(260, 360, 150, 420);
await tool('형광펜'); await drag(100, 125, 300, 125);
await tool('글'); await tap(100, 500); await dialog(['메모 테스트\n둘째 줄', 14]);
await tool('도형'); await drag(220, 420, 330, 520);
await tool('측정'); await tool('축척'); await dialog([100]); await tool('거리'); await tap(120, 300); await tap(260, 300); await tool('완료');
ok('PDF 측정 라벨', (await page.locator('.mlabel').count()) > 0);
await shot('10-pdf-regression');
await tool('나가기');
await goHome();

// ── 도면: 글자 찾기 ──
await open(join(samples, 'plan-a.dxf'));
ok('DXF 열기', /CAD/.test(await page.locator('#kind').textContent() || ''));
const toolNames = (await page.locator('#tools .tool').allInnerTexts()).map((s) => s.replace(/\s+/g, ''));
ok('CAD 도구줄에 새 기능', ['찾기', '수량', '3D', '비교', '각도', '반지름', '호 길이'].every((x) => toolNames.some((n) => n.includes(x.replace(/\s/g, '')))), toolNames.join(','));
await shot('20-dxf-open');

await tool('찾기');
await dialog(['안방'], '찾기');
await page.waitForTimeout(500);
let hint = await page.locator('#hint').textContent();
ok('글자 찾기 결과', /1 \/ 1/.test(hint), hint);
ok('형광 표시', (await page.locator('.findhit').count()) >= 1);
await shot('21-dxf-find');
// 복사(브라우저 권한 없으면 toast 안내) — 오류 없이 끝나면 통과
await tool('복사');
await page.waitForTimeout(400);
ok('글자 복사 동작', (await page.locator('#toast').textContent()).length > 0, await page.locator('#toast').textContent());
await tool('나가기');

// ── 측정: 거리/각도/반지름/호 ──
await tool('거리'); await tap(120, 300); await tap(300, 300);
await tool('각도'); await tap(150, 200); await tap(250, 300); await tap(350, 200);
await tool('반지름'); await tap(260, 420); await tap(330, 420);
await tool('호 길이'); await tap(120, 500); await tap(200, 450); await tap(280, 500);
const labels = await page.locator('.mlabel').allInnerTexts();
ok('측정 4종 값', labels.length >= 4 && labels.some((s) => s.includes('°')) && labels.some((s) => s.startsWith('R')), labels.join(' | '));
await shot('22-dxf-measure');
await tool('목록');
ok('측정 목록', (await page.locator('.mrow').count()) >= 4, String(await page.locator('.mrow').count()));
await shot('23-dxf-measure-list');
await page.click('.panel-head .btn');
await tool('보기');

// ── 수량 산출표 ──
await tool('수량');
await page.waitForTimeout(500);
const qtyText = await page.locator('.panel-list').textContent();
ok('수량: 블록 이름', /LIGHT/.test(qtyText) && /OUTLET/.test(qtyText), qtyText.slice(0, 120));
ok('수량: 레이어별 길이', /A-WALL/.test(qtyText));
await shot('24-dxf-qty');
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.panel-foot .btn:has-text("CSV")')]);
await dl.saveAs(join(out, 'qty.csv'));
const csv = readFileSync(join(out, 'qty.csv'), 'utf8');
ok('수량 CSV', /LIGHT,7/.test(csv), csv.split('\n').slice(3, 5).join(' / '));
const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('.panel-foot .btn:has-text("PDF")')]);
await dl2.saveAs(join(out, 'qty.pdf'));
ok('수량 PDF', statSync(join(out, 'qty.pdf')).size > 1000, statSync(join(out, 'qty.pdf')).size + ' bytes');
await page.click('.panel-head .btn');

// ── 도면 비교 ──
const [chooser2] = await Promise.all([page.waitForEvent('filechooser'), page.click('#tools .tool:has-text("비교")')]);
await chooser2.setFiles(join(samples, 'plan-b.dxf'));
await page.waitForTimeout(2500);
const legendTxt = await page.locator('.diff-legend').textContent().catch(() => '');
ok('도면 비교 범례', /추가/.test(legendTxt) && /삭제/.test(legendTxt), legendTxt.replace(/\s+/g, ' '));
const addN = Number((await page.locator('.diff-row').nth(0).locator('b').textContent()) || 0);
const delN = Number((await page.locator('.diff-row').nth(1).locator('b').textContent()) || 0);
ok('비교 결과 개수', addN > 0 && delN > 0, `추가 ${addN} · 삭제 ${delN}`);
await shot('25-dxf-diff');

// ── 3D ──
await tool('3D');
await page.waitForTimeout(2500);
ok('3D 화면', (await page.locator('.cad3d-canvas').count()) === 1);
await shot('26-dxf-3d');
await page.click('.cad3d-bar .btn');
await page.waitForTimeout(400);

await goHome();

// ── 글자 도면 ──
await open(join(samples, 'text.dxf'));
await tool('찾기'); await dialog(['전등'], '찾기');
await page.waitForTimeout(400);
ok('글자만 있는 도면 찾기', /1 \/ 1/.test(await page.locator('#hint').textContent()));
await shot('30-text-dxf-find');
await goHome();

console.log('\n결과:', results.filter((r) => r.pass).length + '/' + results.length, '통과 · pageerror', errors.length);
writeFileSync(join(out, 'results.json'), JSON.stringify({ results, errors }, null, 1));
await browser.close();
server.close();
if (results.some((r) => !r.pass) || errors.length) process.exitCode = 1;
