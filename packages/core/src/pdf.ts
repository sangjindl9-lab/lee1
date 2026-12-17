// PDF 출력: 인쇄용 페이지를 Chromium 으로 열어 A4 로 저장한다. 글꼴은 페이지가 직접 싣는다(임베딩).
import { existsSync } from 'node:fs';
import { chromium, type Browser } from 'playwright-core';
import { env } from './env';

let browser: Browser | null = null;

function chromePath(): string | undefined {
  const candidates = [env().CHROME_PATH, process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'];
  return candidates.find((p) => p && existsSync(p)) || undefined;
}

export async function getBrowser(): Promise<Browser> {
  if (browser?.isConnected()) return browser;
  browser = await chromium.launch({ executablePath: chromePath(), args: ['--no-sandbox', '--font-render-hinting=none'] });
  return browser;
}

export async function renderPdf(url: string): Promise<Buffer> {
  const b = await getBrowser();
  const ctx = await b.newContext({ viewport: { width: 1240, height: 1754 }, deviceScaleFactor: 1 });
  try {
    const page = await ctx.newPage();
    const res = await page.goto(url, { waitUntil: 'networkidle', timeout: 45_000 });
    if (!res || !res.ok()) throw new Error(`인쇄 페이지 응답 ${res?.status() ?? '없음'}`);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    // 페이지가 글꼴·내용 준비를 끝냈다는 표시를 기다린다.
    await page.waitForSelector('[data-print-ready="1"]', { timeout: 15_000 });
    return await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true, margin: { top: '0', right: '0', bottom: '0', left: '0' } });
  } finally {
    await ctx.close();
  }
}

export async function closeBrowser(): Promise<void> {
  await browser?.close();
  browser = null;
}
