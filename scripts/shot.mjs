#!/usr/bin/env node
// 화면 캡처: node scripts/shot.mjs <url> <out.png> [width=1440] [height=900] [full|view] [reduce]
import { createRequire } from 'node:module';
import { existsSync } from 'node:fs';

const require = createRequire(new URL('../packages/core/package.json', import.meta.url));
const { chromium } = require('playwright-core');
const [url, out, w = '1440', h = '900', mode = 'view', reduce] = process.argv.slice(2);
const exe = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && existsSync(p));
const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
const ctx = await browser.newContext({ viewport: { width: Number(w), height: Number(h) }, deviceScaleFactor: 1, reducedMotion: reduce ? 'reduce' : 'no-preference' });
const page = await ctx.newPage();
const errors = [];
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
page.on('pageerror', (e) => errors.push(String(e)));
await page.goto(url, { waitUntil: 'networkidle', timeout: 60000 });
await page.evaluate(() => document.fonts.ready.then(() => undefined));
await page.waitForTimeout(400);
await page.screenshot({ path: out, fullPage: mode === 'full' });
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
console.log(JSON.stringify({ out, overflowX: overflow, errors: errors.slice(0, 5) }));
await browser.close();
