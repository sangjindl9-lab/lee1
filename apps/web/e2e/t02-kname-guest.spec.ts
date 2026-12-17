// T02 영어 비회원 K-NAME 6.99 USD:
//   결제 전 유료 데이터 0건 → 승인 후 이름 10개·PDF·메일·재열람 → 재조회 추가 AI 호출 0회.
import { expect, test } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { clearInbox, one, otpFrom, paidCounts, pool, q, resetLocalLimits, waitForMail } from './helpers';

const SHOTS = '../../evidence/t02';
mkdirSync(SHOTS, { recursive: true });
const email = `t02-${Date.now()}@example.test`; // 합성 시험 데이터

test.beforeAll(async () => { await resetLocalLimits(); await clearInbox(); });
test.afterAll(async () => { await pool.end(); });

test('T02 영어 비회원 K-NAME 주문: 무료 미리보기 → 결제 → 결과 → 재열람', async ({ page, browser }) => {
  const before = await paidCounts();

  // 1) 홈에서 무료 이름
  await page.goto('/en');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Discover Your Korean Side.');
  await page.getByRole('textbox', { name: 'Your name' }).fill('Emma Wilson');
  await page.getByRole('button', { name: 'Make my Korean name' }).click();
  await expect(page.getByText('Made for “Emma Wilson”')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/01-home-free-name.png` });

  // 2) 전체 결과로 이동: 입력이 보존되고 주소에는 이름이 없다
  await page.getByRole('link', { name: /Get all 10 names/ }).click();
  await expect(page).toHaveURL(/\/en\/name$/);
  await expect(page.getByRole('textbox', { name: 'Your name' })).toHaveValue('Emma Wilson');
  await page.getByRole('button', { name: 'wisdom' }).click();
  await page.getByRole('button', { name: 'light' }).click();
  await page.getByRole('button', { name: 'Show my free name' }).click();
  await expect(page.getByText('Your free name')).toBeVisible();
  const freeName = /[가-힣]+/.exec(await page.locator('h1').first().innerText())![0];
  await page.screenshot({ path: `${SHOTS}/02-free-preview.png` });

  // 결제 전 유료 데이터 0건
  expect(await paidCounts()).toEqual(before);

  // 3) 이메일 확인
  await page.getByRole('button', { name: /Continue to payment/ }).click();
  await page.getByLabel('Email for your result').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  const otpMail = await waitForMail(email, (m) => /is your KOREA DNA code/.test(m.subject));
  await page.getByLabel('6-digit code').fill(otpFrom(otpMail));
  await page.getByRole('button', { name: 'Confirm code' }).click();
  await expect(page.getByText(`Result will be sent to ${email}`)).toBeVisible();
  // 이메일만 확인한 시점에도 유료 데이터는 없다
  expect(await paidCounts()).toEqual(before);

  // 4) 금액·통화·보관기간 확인 후 결제
  await expect(page.getByText('Total charged')).toBeVisible();
  await expect(page.locator('dd', { hasText: '$6.99' }).last()).toBeVisible();
  await expect(page.locator('dd', { hasText: 'USD' })).toBeVisible();
  await page.getByText('I agree to the terms of service').click();
  await page.getByText('I agree to the privacy policy').click();
  await page.screenshot({ path: `${SHOTS}/03-checkout.png` });
  await page.getByRole('button', { name: 'Pay $6.99' }).click();

  // 5) 테스트 결제 화면(모의 결제사임이 표시됨)
  await expect(page).toHaveURL(/\/en\/test-payment\/KD-/);
  await expect(page.getByText('Test payment page')).toBeVisible();
  await expect(page.getByText('$6.99')).toBeVisible();
  const orderNo = /test-payment\/(KD-[\w-]+)/.exec(page.url())![1]!;
  // 결제창까지 왔지만 아직 승인 전: 이용권·작업·결과는 0건
  const mid = await paidCounts();
  expect({ e: mid.entitlements, j: mid.jobs, r: mid.results, a: mid.ai_calls, f: mid.files })
    .toEqual({ e: before.entitlements, j: before.jobs, r: before.results, a: before.ai_calls, f: before.files });
  await page.screenshot({ path: `${SHOTS}/04-test-payment.png` });
  await page.getByTestId('mock-approve').click();

  // 6) 주문 화면: 실제 단계 진행 → 결과
  await expect(page).toHaveURL(new RegExp(`/en/order/${orderNo}$`));
  await expect(page.locator('main')).toHaveAttribute('data-phase', 'ready', { timeout: 90_000 });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your result is ready');
  const names = await page.getByTestId('names').locator('> li').evaluateAll((els) => els.map((e) => e.getAttribute('data-name')));
  expect(names).toHaveLength(10);
  expect(new Set(names).size).toBe(10);
  expect(names[0]).toBe(freeName); // 무료로 본 이름이 유료 결과의 1번
  await page.screenshot({ path: `${SHOTS}/05-result.png`, fullPage: true });

  // DB 대조: 6.99 USD 승인 1건, 이용권 1건, 결과 1건
  const order = await one<{ id: string; status: string; total_minor: number; currency: string }>('select id, status, total_minor, currency from orders where public_no = $1', [orderNo]);
  expect(order).toMatchObject({ status: 'PAID', total_minor: 699, currency: 'USD' });
  const attempts = await q<{ status: string; amount_minor: number }>('select status, amount_minor from payment_attempts where order_id = $1', [order.id]);
  expect(attempts).toEqual([{ status: 'APPROVED', amount_minor: 699 }]);
  const ents = await q<{ id: string; status: string }>('select id, status from entitlements where order_id = $1', [order.id]);
  expect(ents).toHaveLength(1);
  expect(ents[0]!.status).toBe('FULFILLED');

  // 7) PDF 내려받기
  const href = await page.getByTestId('download-pdf').getAttribute('href');
  const pdf = await page.request.get(href!);
  expect(pdf.status()).toBe(200);
  expect(pdf.headers()['content-type']).toBe('application/pdf');
  const body = await pdf.body();
  expect(body.subarray(0, 5).toString()).toBe('%PDF-');
  expect(body.byteLength).toBeGreaterThan(30_000);
  (await import('node:fs')).writeFileSync(`${SHOTS}/06-result.pdf`, body);

  // 8) 메일 2통(결제 확인, 결과 준비)
  const paidMail = await waitForMail(email, (m) => m.subject.includes(`Payment received for order ${orderNo}`));
  expect(paidMail.text).toContain('$6.99');
  const readyMail = await waitForMail(email, (m) => m.subject.startsWith('Your Korean name is ready'));
  expect(readyMail.subject).toContain(freeName);
  const link = /https?:\/\/[^\s"<]+\/api\/access\/[\w-]+/.exec(readyMail.text)![0];

  // 9) 재열람: 새 브라우저(쿠키 없음)에서 메일 링크로 열고, 여러 번 다시 봐도 AI 호출이 늘지 않는다
  const aiBefore = await one<{ n: number }>('select count(*)::int as n from ai_calls');
  const ctx = await browser.newContext();
  const p2 = await ctx.newPage();
  await p2.goto(link);
  await expect(p2).toHaveURL(new RegExp(`/en/order/${orderNo}$`));
  await expect(p2.locator('main')).toHaveAttribute('data-phase', 'ready');
  for (let i = 0; i < 3; i++) await p2.reload();
  await expect(p2.getByTestId('names').locator('> li')).toHaveCount(10);
  await page.reload();
  const again = await page.request.get(href!);
  expect(again.status()).toBe(200);
  const aiAfter = await one<{ n: number }>('select count(*)::int as n from ai_calls');
  expect(aiAfter.n - aiBefore.n).toBe(0);
  const jobCalls = await one<{ n: number }>('select count(*)::int as n from ai_calls c join generation_jobs j on j.id = c.job_id where j.entitlement_id = $1', [ents[0]!.id]);
  expect(jobCalls.n).toBe(1); // 생성 때 1회뿐
  await ctx.close();

  // 10) 쿠키 없는 방문자는 결과도 파일도 볼 수 없다
  const anon = await browser.newContext();
  const p3 = await anon.newPage();
  await p3.goto(`/en/order/${orderNo}`);
  await expect(p3.getByText('Confirm your email to open this order')).toBeVisible();
  expect((await p3.request.get(href!)).status()).toBe(404);
  await anon.close();
});
