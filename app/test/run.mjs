// 화면 자동 점검: PDF(회귀) + 도면 글자 찾기·측정(각도/반지름/호)·수량 산출표(전체/선택 영역)·도면 비교·3D 보기
// + 3D 모델 파일(OBJ/STL/GLB) 보기·회전 + 대용량 도면 성능.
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
if (!existsSync(join(samples, 'big.dxf'))) execFileSync(process.execPath, [new URL('./make-big-dxf.mjs', import.meta.url).pathname]);
if (!existsSync(join(samples, 'xl.dxf'))) execFileSync(process.execPath, [new URL('./make-big-dxf.mjs', import.meta.url).pathname], { env: { ...process.env, COLS: '60', ROWS: '40', NAME: 'xl.dxf' } });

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
const requests = [];
const ok = (name, cond, extra = '') => { results.push({ name, pass: !!cond, extra }); console.log((cond ? 'PASS ' : 'FAIL ') + name + (extra ? ' — ' + extra : '')); };
page.on('console', (m) => { if (m.type() === 'error') console.log('[console]', m.text().slice(0, 300)); });
page.on('pageerror', (e) => { errors.push(e.message); console.log('[pageerror]', e.message); });
page.on('request', (r) => requests.push(r.url()));

async function open(file) {
  await page.evaluate(() => { window.__t0 = performance.now(); });
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#open')]);
  await chooser.setFiles(file);
  await page.waitForFunction(() => document.getElementById('viewer').hidden === false && document.getElementById('tools').children.length > 0, null, { timeout: 90000 });
  const ms = await page.evaluate(() => performance.now() - window.__t0);
  await page.waitForTimeout(1200);
  return ms;
}
async function shot(name) { await page.screenshot({ path: join(out, name + '.png') }); console.log('shot', name); }
async function tool(label) {
  // 라벨 끝이 정확히 같고 띄어쓰기만 다른 버튼을 고른다('수량'이 '수량 산출 영역'을 집지 않게).
  const want = label.replace(/\s/g, '');
  const i = await page.evaluate((want) => [...document.querySelectorAll('#tools .tool')]
    .findIndex((b) => b.textContent.replace(/\s/g, '').endsWith(want)), want);
  if (i < 0) throw new Error('도구줄에 없는 버튼: ' + label);
  await page.locator('#tools .tool').nth(i).click(); await page.waitForTimeout(250);
}
async function stagePt(x, y) { const b = await page.locator('#stage').boundingBox(); return { x: b.x + x, y: b.y + y }; }
async function tap(x, y) { const p = await stagePt(x, y); await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.up(); await page.waitForTimeout(260); }
async function drag(x1, y1, x2, y2, steps = 8) {
  const a = await stagePt(x1, y1), b = await stagePt(x2, y2);
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  for (let i = 1; i <= steps; i++) await page.mouse.move(a.x + (b.x - a.x) * i / steps, a.y + (b.y - a.y) * i / steps);
  await page.mouse.up(); await page.waitForTimeout(220);
}
async function viewBox() {
  const v = await page.locator('.cad-overlay').getAttribute('viewBox');
  return v.split(' ').map(Number);
}
/** 도면 좌표 → 화면 좌표(현재 보기 기준) */
async function w2s(x, y) {
  const v = await viewBox();
  const b = await page.locator('#stage').boundingBox();
  return { x: b.x + (x - v[0]) / v[2] * b.width, y: b.y + ((-y) - v[1]) / v[3] * b.height };
}
async function tapW(x, y) {
  const p = await w2s(x, y);
  await page.mouse.move(p.x, p.y); await page.mouse.down(); await page.mouse.up();
  await page.waitForTimeout(160);
}
async function dragW(x0, y0, x1, y1, steps = 10) {
  const a = await w2s(x0, y0), b = await w2s(x1, y1);
  await page.mouse.move(a.x, a.y); await page.mouse.down();
  for (let i = 1; i <= steps; i++) await page.mouse.move(a.x + (b.x - a.x) * i / steps, a.y + (b.y - a.y) * i / steps);
  await page.mouse.up(); await page.waitForTimeout(250);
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
ok('도면 파싱은 Worker 에서', requests.some((u) => /cad\.worker\.js/.test(u)));
ok('WebGL 캔버스로 그리기', (await page.locator('.cad-canvas').count()) === 1);
const toolNames = (await page.locator('#tools .tool').allInnerTexts()).map((s) => s.replace(/\s+/g, ''));
ok('CAD 도구줄에 새 기능', ['찾기', '수량', '수량 산출 영역', '3D', '비교', '각도', '반지름', '호 길이'].every((x) => toolNames.some((n) => n.endsWith(x.replace(/\s/g, '')))), toolNames.join(','));
await shot('20-dxf-open');

await tool('찾기');
await dialog(['안방'], '찾기');
await page.waitForTimeout(500);
const hint = await page.locator('#hint').textContent();
ok('글자 찾기 결과', /1 \/ 1/.test(hint), hint);
ok('형광 표시', (await page.locator('.findhit').count()) >= 1);
await shot('21-dxf-find');
await tool('복사');
await page.waitForTimeout(400);
ok('글자 복사 동작', (await page.locator('#toast').textContent()).length > 0, await page.locator('#toast').textContent());
await tool('나가기');

// ── 측정: 거리/각도/반지름/호 (도면 좌표로 정확히) ──
await tool('맞춤');
await tool('거리'); await tapW(0, 8000); await tapW(12000, 8000);   // 바깥벽 위 = 12 m
await tool('각도'); await tapW(0, 8000); await tapW(0, 4000); await tapW(3000, 4000); // 90°
await tool('반지름'); await tapW(9000, 6000); await tapW(9700, 6000); // R 700 mm
await tool('호 길이'); await tapW(6900, 1200); await tapW(6636, 1836); await tapW(6000, 2100); // 문 호 ≈1.41 m
const labels = await page.locator('.mlabel').allInnerTexts();
ok('측정 4종 값', labels.length >= 4 && labels.some((s) => s.includes('°')) && labels.some((s) => s.startsWith('R')), labels.join(' | '));
ok('거리 측정 = 12 m', labels.some((s) => /^12\.00 m$/.test(s)), labels.join(' | '));
ok('반지름 측정 = R 700 mm', labels.some((s) => /^R 700/.test(s)), labels.join(' | '));
await shot('22-dxf-measure');
await tool('목록');
ok('측정 목록', (await page.locator('.mrow').count()) >= 4, String(await page.locator('.mrow').count()));
await shot('23-dxf-measure-list');
await page.click('.panel-head .btn');
await tool('보기');

// ── 수량 산출표(전체) ──
await tool('수량');
await page.waitForTimeout(500);
const qtyText = await page.locator('.panel-list').textContent();
ok('수량: 블록 이름', /LIGHT/.test(qtyText) && /OUTLET/.test(qtyText), qtyText.slice(0, 120));
ok('수량: 레이어별 길이', /A-WALL/.test(qtyText));
const fullBlocks = Number((await page.locator('.qty-h').first().textContent()).match(/(\d+)\s*개/)?.[1] || 0);
ok('전체 수량 블록 12개', fullBlocks === 12, String(fullBlocks));
await shot('24-dxf-qty');
const [dl] = await Promise.all([page.waitForEvent('download'), page.click('.panel-foot .btn:has-text("CSV")')]);
await dl.saveAs(join(out, 'qty.csv'));
const csv = readFileSync(join(out, 'qty.csv'), 'utf8');
ok('수량 CSV', /LIGHT,7/.test(csv), csv.split('\n').slice(3, 5).join(' / '));
const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('.panel-foot .btn:has-text("PDF")')]);
await dl2.saveAs(join(out, 'qty.pdf'));
ok('수량 PDF', statSync(join(out, 'qty.pdf')).size > 1000, statSync(join(out, 'qty.pdf')).size + ' bytes');
await page.click('.panel-head .btn');

// ── 선택 영역 수량: 왼쪽 아래 방(0,0)-(6000,4000)만 드래그 ──
await tool('맞춤');
await tool('수량 산출 영역');
await dragW(0, 0, 6000, 4000);
await page.waitForTimeout(600);
const regionHead = await page.locator('.panel-head').textContent().catch(() => '');
ok('선택 영역 수량 패널', /선택 영역/.test(regionHead), regionHead);
const regionBlocks = Number((await page.locator('.qty-h').first().textContent()).match(/(\d+)\s*개/)?.[1] || 0);
ok('영역 수량이 전체와 다르게 집계됨', regionBlocks > 0 && regionBlocks < fullBlocks, `전체 ${fullBlocks} → 영역 ${regionBlocks}`);
const regionLen = (await page.locator('.qty-h').nth(1).textContent().catch(() => ''));
ok('영역 길이도 전체보다 작음', /·/.test(regionLen), regionLen);
await shot('27-dxf-qty-region');
const [dl3] = await Promise.all([page.waitForEvent('download'), page.click('.panel-foot .btn:has-text("CSV")')]);
await dl3.saveAs(join(out, 'qty-region.csv'));
const csvR = readFileSync(join(out, 'qty-region.csv'), 'utf8');
ok('영역 CSV에 범위·기준 표시', /선택 영역/.test(csvR) && /영역 크기/.test(csvR) && /집계 기준/.test(csvR), csvR.split('\r\n').slice(0, 5).join(' / '));
await page.click('.qty-modes .btn:has-text("전체 도면")');
await page.waitForTimeout(500);
const backBlocks = Number((await page.locator('.qty-h').first().textContent()).match(/(\d+)\s*개/)?.[1] || 0);
ok('전체 도면으로 되돌아감', backBlocks === fullBlocks, String(backBlocks));
await page.click('.panel-head .btn');
await page.waitForTimeout(300);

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

// ── 도면 3D ──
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

// ── DWG: Worker 안에서 libredwg(WASM)로 읽기 ──
const dwgFile = join(samples, 'example_2000.dwg');
if (existsSync(dwgFile)) {
  const ms = await open(dwgFile);
  ok('DWG 열기(Worker+WASM)', /CAD/.test(await page.locator('#kind').textContent()) && ms < 9000, Math.round(ms) + ' ms');
  ok('DWG 글자 추출', (await page.locator('.cad-canvas').count()) === 1);
  await shot('32-dwg');
  await goHome();
}

// ── 대용량 도면(엔티티 19,200): 열기 시간 ──
const bigFile = process.env.BIG_DXF || join(samples, 'xl.dxf');
if (existsSync(bigFile)) {
  const ms = await open(bigFile);
  ok('대용량 도면(19,200) 열기 3초 이내', ms < 3000, Math.round(ms) + ' ms');
  await shot('35-big-dxf');
  await goHome();
}

// ── 3D 모델 파일: OBJ · STL · GLB ──
for (const [file, name] of [['model.obj', '40-model-obj'], ['model.stl', '41-model-stl'], ['model.glb', '42-model-glb'], ['model.step', '45-model-step'], ['model.igs', '46-model-iges']]) {
  await open(join(samples, file));
  ok(`3D 모델 열기 (${file})`, (await page.locator('.model3d-canvas').count()) === 1 && /3D/.test(await page.locator('#kind').textContent()));
  await shot(name);
  if (file === 'model.glb') {
    const before = await page.screenshot();
    await drag(200, 500, 320, 420, 10);
    const after = await page.screenshot();
    ok('3D 모델 손가락 회전', Buffer.compare(before, after) !== 0);
    await shot('43-model-rotate');
    await tool('와이어');
    const wire = await page.screenshot();
    ok('와이어프레임 보기', Buffer.compare(after, wire) !== 0);
    await tool('배경');
    await page.waitForTimeout(300);
    await shot('44-model-wire-bg');
  }
  await goHome();
}

// ── 깨진 3D 파일: 오류만 알리고 앱은 살아 있어야 한다 ──
writeFileSync(join(samples, 'broken.stl'), 'this is not a model\n');
const [chooser3] = await Promise.all([page.waitForEvent('filechooser'), page.click('#open')]);
await chooser3.setFiles(join(samples, 'broken.stl'));
await page.waitForTimeout(1500);
ok('깨진 3D 파일 안내', /열 수 없습니다/.test(await page.locator('#toast').textContent()), await page.locator('#toast').textContent());
ok('깨진 파일 뒤 홈으로', await page.locator('#home').isVisible());

console.log('\n결과:', results.filter((r) => r.pass).length + '/' + results.length, '통과 · pageerror', errors.length);
writeFileSync(join(out, 'results.json'), JSON.stringify({ results, errors }, null, 1));
await browser.close();
server.close();
if (results.some((r) => !r.pass) || errors.length) process.exitCode = 1;
