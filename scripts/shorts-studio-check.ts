/**
 * 쇼츠 스튜디오 v2 실화면 검증 — 데스크톱(1440×900) + 모바일(390×844).
 * 주제 입력 → 대본 자동 생성 → 대본 수정 → MP4 렌더 → 미리보기 / 설정 화면 API 목록.
 * 실행: node scripts/shorts-studio-check.ts
 */
import fs from 'node:fs';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright-core';
import { createServer } from '../src/server.ts';

const PORT = Number(process.env.SHORTS_CHECK_PORT ?? 3121);
const outDir = path.resolve(process.cwd(), '..', 'downloads', 'eum-promo', 'shorts-upgrade');
fs.mkdirSync(outDir, { recursive: true });

const executablePath =
  process.env.CHROMIUM_PATH ??
  '/workspace/.cache/ms-playwright/chromium_headless_shell-1187/chrome-linux/headless_shell';

const failures: string[] = [];
const notes: string[] = [];
function check(ok: boolean, label: string, detail = ''): void {
  if (ok) console.log(`✔ ${label}${detail ? ` — ${detail}` : ''}`);
  else {
    console.log(`✖ ${label}${detail ? ` — ${detail}` : ''}`);
    failures.push(`${label}${detail ? `: ${detail}` : ''}`);
  }
}

async function shot(page: Page, name: string, fullPage = true): Promise<string> {
  const file = path.join(outDir, `${name}.png`);
  try {
    await page.screenshot({ path: file, fullPage, timeout: 20_000 });
  } catch {
    await page.screenshot({ path: file, timeout: 20_000 });
  }
  console.log(`  · ${path.relative(process.cwd(), file)}`);
  return file;
}

async function noHorizontalScroll(page: Page): Promise<{ ok: boolean; detail: string }> {
  const result = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  const overflow = result.scrollWidth - result.clientWidth;
  return { ok: overflow <= 1, detail: `${result.clientWidth}px 화면 / ${result.scrollWidth}px 문서` };
}

async function waitForShortDone(page: Page, timeoutMs = 240_000): Promise<{ ok: boolean; detail: string }> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const status = await page.evaluate(() => {
      const note = document.getElementById('shorts-progress-note')?.textContent ?? '';
      const card = document.querySelector('#shorts-list .short-card');
      const pill = card?.querySelector('.pill')?.textContent?.trim() ?? '';
      return { note, pill };
    });
    if (status.pill === '완료') return { ok: true, detail: '완료' };
    if (status.pill === '실패' || status.note.startsWith('오류')) return { ok: false, detail: status.note };
    await page.waitForTimeout(2000);
  }
  return { ok: false, detail: '시간 초과' };
}

async function openShorts(page: Page): Promise<void> {
  await page.goto(`${base}/#shorts`, { waitUntil: 'networkidle' });
  await page.waitForSelector('#shorts-script-build', { timeout: 15_000 });
  await page.waitForTimeout(600);
}

async function buildScript(page: Page, topic: string): Promise<void> {
  await page.fill('#shorts-topic', topic);
  await page.selectOption('#shorts-scene-count', '6');
  await page.click('#shorts-script-build');
  await page.waitForSelector('#shorts-script-panel:not(.hidden)', { timeout: 30_000 });
  await page.waitForSelector('#shorts-scenes .scene-card', { timeout: 15_000 });
}

let base = '';

async function main(): Promise<void> {
  const dataDir = fs.mkdtempSync(path.join(process.cwd(), '.shorts-check-'));
  const created = createServer({ dataDir, enableScheduler: false, seedDemoData: true, adminPassword: null });
  const server = created.app.listen(PORT, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${PORT}`;
  console.log(`서버 ${base} · 데이터 ${dataDir}`);

  let browser: Browser | null = null;
  try {
    browser = await chromium.launch({ executablePath, args: ['--no-sandbox'] });

    // ---------- 데스크톱 ----------
    const desktop = await browser.newContext({ viewport: { width: 1440, height: 900 } });
    const errors: string[] = [];
    desktop.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    const page = await desktop.newPage();
    page.on('pageerror', (err) => errors.push(String(err)));

    await openShorts(page);
    await shot(page, '01-desktop-shorts-home');

    const catalog = await page.evaluate(() => {
      const options = (id: string) => [...(document.querySelectorAll(`#${id} option`) as unknown as { value: string }[])].map((o) => o.value);
      return {
        script: options('shorts-script-provider'),
        video: options('shorts-video-source'),
        tts: options('shorts-tts-source'),
        sceneCounts: options('shorts-scene-count'),
      };
    });
    check(catalog.script.includes('anthropic') && catalog.script.includes('openai') && catalog.script.includes('gemini'), '대본 AI 선택기', catalog.script.join(','));
    check(['pexels', 'pixabay', 'fal', 'replicate', 'luma', 'veo', 'runway', 'kling', 'higgsfield', 'openai', 'custom', 'builtin', 'auto'].every((id) => catalog.video.includes(id)), '영상 소스 선택기', catalog.video.join(','));
    check(['elevenlabs', 'openai', 'google', 'builtin'].every((id) => catalog.tts.includes(id)), '음성 선택기', catalog.tts.join(','));

    await buildScript(page, '중고차 살 때 놓치기 쉬운 점검 3가지');
    const sceneCount = await page.locator('#shorts-scenes .scene-card').count();
    check(sceneCount === 6, '주제 → 6씬 대본 자동 생성', `${sceneCount}씬`);
    const firstHeadline = await page.inputValue('#shorts-scenes .scene-card [data-scene-field="headline"]');
    check(/중고차/.test(firstHeadline), '훅 문장에 주제 반영', firstHeadline.replace(/\n/g, ' / '));
    const mediaEn = await page.inputValue('#shorts-scenes .scene-card [data-scene-field="mediaEn"]');
    check(/[a-z]/i.test(mediaEn), '씬별 영문 스톡 검색어', mediaEn);
    const badge = await page.textContent('#shorts-script-badge');
    notes.push(`대본 배지: ${badge}`);
    await shot(page, '02-desktop-script-editor');

    // 대본 수정 → 렌더
    await page.fill('#shorts-scenes .scene-card [data-scene-field="headline"]', '중고차,\n이거 모르면 손해');
    await page.click('#shorts-render');
    await page.waitForSelector('#shorts-progress:not(.hidden)', { timeout: 20_000 });
    await shot(page, '03-desktop-rendering');
    const done = await waitForShortDone(page);
    check(done.ok, '대본 → 1080×1920 MP4 렌더 완료', done.detail);
    if (done.ok) {
      const video = await page.evaluate(() => {
        const el = document.querySelector('#shorts-list video') as HTMLVideoElement | null;
        return el ? { ready: el.readyState, src: el.getAttribute('src') } : null;
      });
      check(Boolean(video?.src), '완성 영상 미리보기(video) 표시', video?.src ?? '없음');
      await page.waitForTimeout(1200);
      await shot(page, '04-desktop-completed-short');
    }

    const deskScroll = await noHorizontalScroll(page);
    check(deskScroll.ok, '데스크톱 가로 스크롤 0px', deskScroll.detail);

    // 설정 화면
    await page.goto(`${base}/#settings`, { waitUntil: 'networkidle' });
    await page.waitForSelector('#setting-video-provider', { timeout: 15_000 });
    await page.waitForFunction(
      () => (document.querySelectorAll('#setting-video-provider option') as unknown as unknown[]).length > 5,
      undefined,
      { timeout: 15_000 },
    );
    const settingsCatalog = await page.evaluate(() => {
      const options = (id: string) => [...(document.querySelectorAll(`#${id} option`) as unknown as { value: string }[])].map((o) => o.value);
      return {
        script: options('setting-script-provider'),
        video: options('setting-video-provider'),
        tts: options('setting-tts-provider'),
        videoDetail: document.getElementById('shorts-video-detail')?.textContent ?? '',
      };
    });
    check(settingsCatalog.video.includes('pexels') && settingsCatalog.video.includes('fal'), '설정 화면 영상 API 목록', settingsCatalog.video.slice(0, 6).join(','));
    check(settingsCatalog.script.includes('gemini'), '설정 화면 대본 AI 목록', settingsCatalog.script.join(','));
    await page.selectOption('#setting-video-provider', 'auto');
    await page.click('#shorts-video-test');
    await page.waitForFunction(
      () => {
        const text = document.getElementById('shorts-video-test-result')?.textContent ?? '';
        return text.length > 2 && !text.includes('연결 확인 중');
      },
      undefined,
      { timeout: 20_000 },
    );
    const testResult = await page.textContent('#shorts-video-test-result');
    check(Boolean(testResult && testResult.trim().length > 2), '연결 테스트 동작', (testResult ?? '').slice(0, 100));
    await shot(page, '05-desktop-settings-providers');
    const settingsScroll = await noHorizontalScroll(page);
    check(settingsScroll.ok, '설정 화면 가로 스크롤 0px', settingsScroll.detail);
    check(errors.length === 0, '데스크톱 콘솔 에러 0건', errors.slice(0, 3).join(' | '));

    // ---------- 모바일 390×844 ----------
    await desktop.close();
    const mobile = await browser.newContext({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true,
    });
    const mobileErrors: string[] = [];
    mobile.on('console', (msg) => {
      if (msg.type() === 'error') mobileErrors.push(msg.text());
    });
    const mpage = await mobile.newPage();
    mpage.on('pageerror', (err) => mobileErrors.push(String(err)));
    await openShorts(mpage);
    await shot(mpage, '06-mobile-shorts-home', false);
    let scroll = await noHorizontalScroll(mpage);
    check(scroll.ok, '모바일 쇼츠 첫 화면 가로 스크롤 0px', scroll.detail);

    await buildScript(mpage, '홈카페 라떼 맛있게 만드는 법');
    const mobileScenes = await mpage.locator('#shorts-scenes .scene-card').count();
    check(mobileScenes === 6, '모바일 주제 → 대본 생성', `${mobileScenes}씬`);
    await shot(mpage, '07-mobile-script-editor', false);
    scroll = await noHorizontalScroll(mpage);
    check(scroll.ok, '모바일 대본 편집 가로 스크롤 0px', scroll.detail);

    // 완성된 영상이 모바일 목록에도 보이는지 (앞서 데스크톱에서 만든 것)
    await mpage.click('#shorts-refresh');
    await mpage.waitForTimeout(1200);
    const mobileVideo = await mpage.evaluate(() => Boolean(document.querySelector('#shorts-list video')));
    check(mobileVideo, '모바일 완성 영상 미리보기 카드');
    await shot(mpage, '08-mobile-completed-list', false);

    await mpage.goto(`${base}/#settings`, { waitUntil: 'networkidle' });
    await mpage.waitForSelector('#setting-tts-provider', { timeout: 15_000 });
    await mpage.waitForFunction(
      () => (document.querySelectorAll('#setting-tts-provider option') as unknown as unknown[]).length > 2,
      undefined,
      { timeout: 15_000 },
    );
    await mpage.selectOption('#setting-tts-provider', 'google');
    const ttsDetail = await mpage.textContent('#shorts-tts-detail');
    check(Boolean(ttsDetail && ttsDetail.length > 4), '모바일 설정 설명 표시', (ttsDetail ?? '').slice(0, 60));
    await shot(mpage, '09-mobile-settings-providers', false);
    scroll = await noHorizontalScroll(mpage);
    check(scroll.ok, '모바일 설정 가로 스크롤 0px', scroll.detail);
    check(mobileErrors.length === 0, '모바일 콘솔 에러 0건', mobileErrors.slice(0, 3).join(' | '));

    await mobile.close();
  } finally {
    if (browser) await browser.close();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await created.close();
  }

  console.log('\n=== 결과 ===');
  console.log(`실패 ${failures.length}건`);
  for (const failure of failures) console.log(` - ${failure}`);
  const summary = { failures, notes, screenshots: fs.readdirSync(outDir).filter((f) => f.endsWith('.png')) };
  fs.writeFileSync(path.join(outDir, 'result.json'), JSON.stringify(summary, null, 2), 'utf8');
  if (failures.length > 0) process.exitCode = 1;
}

await main();
