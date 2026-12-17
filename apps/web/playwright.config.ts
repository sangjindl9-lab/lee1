import { defineConfig } from '@playwright/test';
import { config } from 'dotenv';
import { existsSync } from 'node:fs';

config({ path: '../../.env', quiet: true });
const chrome = [process.env.CHROME_PATH, '/usr/bin/google-chrome', '/usr/bin/chromium'].find((p) => p && existsSync(p));

// 사전 조건: pnpm services:up, 웹(3100)과 워커가 실행 중이어야 한다(README 의 E2E 절 참고).
export default defineConfig({
  testDir: './e2e',
  timeout: 120_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['json', { outputFile: '../../evidence/e2e-report.json' }]],
  use: {
    baseURL: process.env.APP_URL ?? 'http://localhost:3100',
    launchOptions: { executablePath: chrome, args: ['--no-sandbox'] },
    viewport: { width: 1440, height: 900 },
    trace: 'retain-on-failure',
  },
});
