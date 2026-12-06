/**
 * 모바일(390×844) 레이아웃 검증: 앱 카드 헤더·키워드 표가 1글자씩 세로로 찌그러지지 않는지 확인합니다.
 * 실행: npm run mobile-check   (API 키·외부 서비스 없이 동작)
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Page } from 'playwright-core';
import { createServer } from '../src/server.ts';

const PORT = Number(process.env.MOBILE_CHECK_PORT ?? 3110);
const outDir = path.resolve(import.meta.dirname, '..', 'docs', 'screenshots');
fs.mkdirSync(outDir, { recursive: true });

const executablePath =
  process.env.CHROMIUM_PATH ??
  '/workspace/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell';

const steps: { step: string; ok: boolean; detail?: string }[] = [];
function record(step: string, ok: boolean, detail?: string) {
  steps.push({ step, ok, detail });
  console.log(`${ok ? '✔' : '✖'} ${step}${detail ? ` — ${detail}` : ''}`);
}

async function shot(page: Page, name: string) {
  const file = path.join(outDir, `${name}.png`);
  try {
    await page.screenshot({ path: file, fullPage: true, timeout: 15_000 });
  } catch {
    await page.screenshot({ path: file, timeout: 15_000 });
  }
  console.log(`  · screenshot ${path.relative(process.cwd(), file)}`);
  return file;
}

/** 요소 안에서 텍스트가 몇 줄로 쌓였는지 line-height 기준으로 계산 */
async function textLines(page: Page, selector: string): Promise<number> {
  return page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return -1;
    const cs = window.getComputedStyle(el as HTMLElement);
    const lh = Number.parseFloat(cs.lineHeight) || Number.parseFloat(cs.fontSize) * 1.4;
    return Math.round((el.getBoundingClientRect().height / lh) * 10) / 10;
  }, selector);
}

async function main() {
  const dataDir = path.resolve(process.cwd(), '.mobile-check-data');
  const created = createServer({ dataDir, enableScheduler: false, seedDemoData: true });
  const server = created.app.listen(PORT, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  const base = `http://127.0.0.1:${PORT}`;
  console.log(`서버: ${base} (데이터 ${created.config.dbFile})`);

  let browser;
  try {
    const apps = (await (await fetch(`${base}/api/apps`)).json()) as { apps: { id: number; package_id: string }[] };
    // 파이프라인 이벤트 카드 UI 확인용 (허브 꺼짐 → 외부 호출 없이 로컬 생성만)
    try {
      created.store.insertPromoEvent({
        appId: apps.apps[0].id,
        kind: 'app_update',
        keyword: '모바일 검증 키워드',
        signature: `mobile_check:${apps.apps[0].id}:${Date.now()}`,
        title: `${apps.apps[0].package_id} 업데이트 (모바일 검증)`,
        detail: { note: 'mobile-check' },
      });
      await fetch(`${base}/api/pipeline/process`, { method: 'POST' });
    } catch {
      // 이벤트를 못 넣어도 나머지 검증은 계속합니다.
    }
    browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });
    const context = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 3,
      isMobile: true,
      hasTouch: true,
      locale: 'ko-KR',
      timezoneId: 'Asia/Seoul',
    });
    const page = await context.newPage();
    await page.goto(`${base}/#dashboard`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#pipeline-panel', { timeout: 20_000 });
    await page.waitForSelector('#pipeline-events .pipeline-event, #pipeline-events .empty', { timeout: 20_000 });
    await page.waitForTimeout(400);

    const pipelineBox = await page.evaluate(() => {
      const panel = document.getElementById('pipeline-panel');
      const grid = panel?.querySelector('.pipeline-grid');
      const cards = panel ? Array.from(panel.querySelectorAll('.pipeline-card')) : [];
      const events = panel ? Array.from(panel.querySelectorAll('.pipeline-event')) : [];
      const rect = (el: Element | null | undefined) => (el ? Math.round(el.getBoundingClientRect().width) : -1);
      return {
        panelWidth: rect(panel),
        gridCols: grid ? window.getComputedStyle(grid).gridTemplateColumns.split(' ').length : -1,
        cardMax: cards.length ? Math.max(...cards.map((c) => Math.round(c.getBoundingClientRect().width))) : -1,
        cardMin: cards.length ? Math.min(...cards.map((c) => Math.round(c.getBoundingClientRect().width))) : -1,
        cardOverflow: cards.some((c) => c.scrollWidth - c.clientWidth > 1),
        eventCount: events.length,
        eventOverflow: events.some((e) => e.scrollWidth - e.clientWidth > 1),
        toggleDirection: panel ? window.getComputedStyle(panel.querySelector('.pipeline-toggles') as Element).flexDirection : '',
        docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        runButtonWidth: rect(document.getElementById('pipeline-run')),
      };
    });
    record('자동 홍보 파이프라인 섹션 렌더링(390px)', pipelineBox.panelWidth > 0, `패널 ${pipelineBox.panelWidth}px`);
    record('파이프라인 카드가 화면 안에 들어옴', pipelineBox.cardMax > 0 && pipelineBox.cardMax <= pipelineBox.panelWidth, `최대 카드 ${pipelineBox.cardMax}px / 패널 ${pipelineBox.panelWidth}px`);
    record('파이프라인 카드 내용 넘침 없음', pipelineBox.cardOverflow === false && pipelineBox.eventOverflow === false);
    record('좁은 화면에서 카드가 1열로 쌓임', pipelineBox.gridCols === 1, `${pipelineBox.gridCols}열`);
    record('ON/OFF 토글이 세로로 쌓임', pipelineBox.toggleDirection === 'column', pipelineBox.toggleDirection);
    record('가로 스크롤 없음(파이프라인)', pipelineBox.docOverflow <= 0, `초과 ${pipelineBox.docOverflow}px`);
    await shot(page, '13-mobile-dashboard');
    await page.locator('#pipeline-panel').screenshot({ path: path.join(outDir, '14-mobile-pipeline.png'), timeout: 20_000 });
    console.log(`  · screenshot ${path.relative(process.cwd(), path.join(outDir, '14-mobile-pipeline.png'))}`);

    await page.goto(`${base}/#apps`, { waitUntil: 'networkidle' });
    await page.waitForSelector('.app-card', { timeout: 20_000 });
    await page.waitForSelector(`#app-keywords-${apps.apps[0].id} table`, { timeout: 20_000 });
    await page.waitForTimeout(600);

    const firstCard = '.app-card';
    const h3Lines = await textLines(page, `${firstCard} .app-card-head h3`);
    record('앱 제목이 한 줄로 표시', h3Lines > 0 && h3Lines <= 1.2, `줄 수 ${h3Lines}`);

    const metaWidth = await page.evaluate((sel) => {
      const el = document.querySelector(`${sel} .app-meta`);
      return el ? Math.round(el.getBoundingClientRect().width) : -1;
    }, firstCard);
    record('제목·패키지 영역 너비 확보', metaWidth >= 160, `${metaWidth}px`);

    const titleText = await page.evaluate((sel) => {
      const el = document.querySelector(`${sel} .app-card-head h3`);
      if (!el) return '';
      const range = document.createRange();
      range.selectNodeContents(el);
      return `${range.getClientRects().length} rects`;
    }, firstCard);
    record('제목 텍스트 줄바꿈 없음(rect 1개)', titleText === '1 rects', titleText);

    const actionsBelow = await page.evaluate((sel) => {
      const head = document.querySelector(`${sel} .app-card-head`);
      const actions = document.querySelector(`${sel} .app-card-actions`);
      const meta = document.querySelector(`${sel} .app-meta`);
      if (!head || !actions || !meta) return null;
      const a = actions.getBoundingClientRect();
      const m = meta.getBoundingClientRect();
      return { actionsTop: Math.round(a.top), metaBottom: Math.round(m.bottom), pageWidth: document.documentElement.clientWidth, overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth };
    }, firstCard);
    record(
      '액션 버튼이 제목 아래로 줄바꿈',
      Boolean(actionsBelow && actionsBelow.actionsTop >= actionsBelow.metaBottom - 2),
      actionsBelow ? `버튼 top ${actionsBelow.actionsTop} ≥ 제목 bottom ${actionsBelow.metaBottom}` : '요소 없음',
    );
    record('가로 스크롤(문서 전체) 없음', Boolean(actionsBelow && actionsBelow.overflowX <= 0), `초과 ${actionsBelow?.overflowX ?? '?'}px`);

    const scanCell = await page.evaluate((id) => {
      const table = document.querySelector(`#app-keywords-${id} table`) as HTMLTableElement | null;
      if (!table) return null;
      const ths = Array.from(table.querySelectorAll('thead th')).map((th) => th.textContent ?? '');
      const scanIndex = ths.indexOf('탐색');
      const cell = table.querySelector('tbody tr')?.children[scanIndex] as HTMLElement | undefined;
      const wrap = table.parentElement as HTMLElement | null;
      let cellLines = -1;
      if (cell) {
        const range = document.createRange();
        range.selectNodeContents(cell);
        cellLines = range.getClientRects().length;
      }
      return {
        scanIndex,
        cellWidth: cell ? Math.round(cell.getBoundingClientRect().width) : -1,
        cellLines,
        tableWidth: Math.round(table.getBoundingClientRect().width),
        wrapWidth: wrap ? Math.round(wrap.getBoundingClientRect().width) : -1,
        overflow: wrap ? wrap.scrollWidth - wrap.clientWidth : -1,
        rowDisplay: table.querySelector('tbody tr') ? getComputedStyle(table.querySelector('tbody tr') as Element).display : '',
        scanTop: cell ? Math.round(cell.getBoundingClientRect().top) : -1,
        deltaTop: Math.round((table.querySelector('tbody tr td:nth-child(3)') as HTMLElement).getBoundingClientRect().top),
      };
    }, apps.apps[0].id);
    record('탐색 열이 한 줄 유지', Boolean(scanCell && scanCell.cellLines > 0 && scanCell.cellLines <= 1.2), `줄 수 ${scanCell?.cellLines}`);    record('탐색 열 너비 확보', Boolean(scanCell && scanCell.cellWidth >= 56), `${scanCell?.cellWidth}px`);
    record('키워드 표가 가로로 넘치지 않음', Boolean(scanCell && scanCell.overflow <= 1), `초과 ${scanCell?.overflow}px (행 ${scanCell?.tableWidth}px / 컨테이너 ${scanCell?.wrapWidth}px)`);
    record('키워드 행이 카드형으로 쌓임', scanCell?.rowDisplay === 'grid', `display: ${scanCell?.rowDisplay}`);
    record('탐색 값이 전일 대비와 같은 줄', Boolean(scanCell && Math.abs((scanCell.scanTop ?? 0) - (scanCell.deltaTop ?? 0)) < 6), `탐색 top ${scanCell?.scanTop} / 전일 top ${scanCell?.deltaTop}`);

    const firstKeywordLines = await textLines(page, `#app-keywords-${apps.apps[0].id} tbody tr td strong`);
    record('키워드명이 1~2줄 이내', firstKeywordLines > 0 && firstKeywordLines <= 2.2, `줄 수 ${firstKeywordLines}`);

    await shot(page, '11-mobile-apps');
    await page.locator(firstCard).first().screenshot({ path: path.join(outDir, '12-mobile-app-card.png'), timeout: 20_000 });
    console.log(`  · screenshot ${path.relative(process.cwd(), path.join(outDir, '12-mobile-app-card.png'))}`);
  } finally {
    if (browser) await browser.close();
    server.close();
  }

  const failed = steps.filter((s) => !s.ok);
  fs.writeFileSync(path.join(outDir, 'mobile-check-report.json'), JSON.stringify({ at: new Date().toISOString(), steps }, null, 2));
  console.log(`\n결과: ${steps.length - failed.length}/${steps.length} 통과`);
  if (failed.length) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
