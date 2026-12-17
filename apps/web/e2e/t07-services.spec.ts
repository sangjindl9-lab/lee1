// T07 서비스 입력 → 결과(화면 경유), T03 일부(궁합 초대), T06 일부(환불 요청 접수).
// 잠긴 서비스의 "시험 주문"으로 실행한다(테스트 모드 + 모의 결제 전용, 화면에 표시됨).
import { expect, test, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { clearInbox, one, otpFrom, paidCounts, q, resetLocalLimits, waitForMail } from './helpers';

const SHOTS = '../../evidence/t07';
mkdirSync(SHOTS, { recursive: true });

test.beforeAll(async () => { await resetLocalLimits(); await clearInbox(); });

/** 이메일 확인 → 동의 → 모의 결제 승인까지. 주문번호를 돌려준다. */
async function checkout(page: Page, email: string, price: string): Promise<string> {
  await page.getByLabel('Email for your result').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  const otp = await waitForMail(email, (m) => /is your KOREA DNA code/.test(m.subject));
  await page.getByLabel('6-digit code').fill(otpFrom(otp));
  await page.getByRole('button', { name: 'Confirm code' }).click();
  await expect(page.getByText(`Result will be sent to ${email}`)).toBeVisible();
  await page.getByText('I agree to the terms of service').click();
  await page.getByText('I agree to the privacy policy').click();
  await page.getByRole('button', { name: `Pay ${price}` }).click();
  await expect(page).toHaveURL(/\/en\/test-payment\/KD-/);
  await expect(page.getByText('Test payment page')).toBeVisible();
  const orderNo = /test-payment\/(KD-[\w-]+)/.exec(page.url())![1]!;
  await page.getByTestId('mock-approve').click();
  await expect(page).toHaveURL(new RegExp(`/en/order/${orderNo}$`));
  return orderNo;
}

test('K-SAJU 프리미엄: 지원하지 않는 시각 안내 → 무료 미리보기 → 결제 → 결과·PDF·메일', async ({ page }) => {
  const email = `t07-saju-${Date.now()}@example.test`;
  const before = await paidCounts();
  await page.goto('/en/s/ksaju');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Your four pillars');
  await expect(page.getByText('not open for sale yet').first()).toBeVisible(); // 시험 주문임을 화면에 밝힌다

  // 서머타임으로 존재하지 않는 시각: 결제 전에 막고 이유를 알려준다
  await page.getByLabel('Birth date').fill('2024-03-10');
  await page.getByLabel('Birth time').fill('02:30');
  await page.getByLabel('Time zone where you were born').selectOption('America/New_York');
  await page.getByRole('button', { name: 'Show my free preview' }).click();
  await expect(page.getByText('That time did not exist on that day')).toBeVisible();

  await page.getByLabel('Name on the report').fill('Emma Wilson');
  await page.getByLabel('Birth date').fill('1990-05-15');
  await page.getByLabel('Birth time').fill('14:30');
  await page.getByLabel('Time zone where you were born').selectOption('Asia/Seoul');
  await page.getByRole('radio', { name: 'Female' }).click();
  await page.screenshot({ path: `${SHOTS}/01-saju-form.png`, fullPage: true });
  await page.getByRole('button', { name: 'Show my free preview' }).click();
  await expect(page.getByText('Your free preview')).toBeVisible();
  await expect(page.getByText('庚午').first()).toBeVisible(); // 1990년 연주
  await page.screenshot({ path: `${SHOTS}/02-saju-free.png`, fullPage: true });
  expect(await paidCounts()).toEqual(before); // 무료 미리보기는 유료 데이터를 만들지 않는다

  await page.getByRole('radio', { name: /Premium/ }).click();
  await page.getByRole('button', { name: /Continue to payment, \$19\.99/ }).click();
  const orderNo = await checkout(page, email, '$19.99');
  await expect(page.locator('main')).toHaveAttribute('data-phase', 'ready', { timeout: 90_000 });
  await expect(page.locator('[data-item="ksaju"]')).toHaveAttribute('data-state', 'ready');
  await expect(page.getByText('庚午').first()).toBeVisible();
  await expect(page.getByText('Test order for a service that is not on sale yet')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/03-saju-result.png`, fullPage: true });

  const order = await one<{ id: string; status: string; total_minor: number; snapshot: { testOrder: boolean } }>('select id, status, total_minor, snapshot from orders where public_no = $1', [orderNo]);
  expect(order).toMatchObject({ status: 'PAID', total_minor: 1999 });
  expect(order.snapshot.testOrder).toBe(true);
  expect(await q('select provider from payment_attempts where order_id = $1', [order.id])).toEqual([{ provider: 'mock' }]);

  const href = await page.getByTestId('download-pdf').getAttribute('href');
  const pdf = await page.request.get(href!);
  expect(pdf.status()).toBe(200);
  const body = await pdf.body();
  expect(body.subarray(0, 5).toString()).toBe('%PDF-');
  writeFileSync(`${SHOTS}/04-saju-result.pdf`, body);
  const ready = await waitForMail(email, (m) => m.subject.includes('K-SAJU'));
  expect(ready.text).toMatch(/\/api\/access\/[\w-]+/);

  // 재열람은 AI 호출을 늘리지 않는다
  const ai = await one<{ n: number }>('select count(*)::int as n from ai_calls');
  for (let i = 0; i < 3; i++) await page.reload();
  expect((await one<{ n: number }>('select count(*)::int as n from ai_calls')).n).toBe(ai.n);

  // 환불 요청: 접수만 되고 돈은 움직이지 않는다
  await page.getByRole('button', { name: 'Ask for a refund' }).click();
  await page.getByLabel('What happened').fill('Synthetic test request, please ignore');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.getByText('Refund request received. It is being reviewed')).toBeVisible();
  expect((await one<{ status: string }>('select status from orders where id = $1', [order.id])).status).toBe('REFUND_REQUESTED');
  expect(await q('select id from refunds where order_id = $1', [order.id])).toHaveLength(0);
});

test('K-LOVE: 결제 뒤 상대가 초대 링크에서 직접 동의·입력해야 결과가 만들어진다', async ({ page, browser }) => {
  const email = `t07-love-${Date.now()}@example.test`;
  await page.goto('/en/s/klove');
  await page.getByRole('radio', { name: /friend/i }).click();
  await page.getByLabel('Birth date').fill('1990-05-15');
  await page.getByLabel('Time zone where you were born').selectOption('Asia/Seoul');
  await page.getByRole('button', { name: /Continue to payment, \$9\.99/ }).click();
  const orderNo = await checkout(page, email, '$9.99');

  // 결제는 끝났지만 상대 정보가 없으므로 작업은 시작되지 않는다
  await expect(page.locator('main')).toHaveAttribute('data-phase', 'waiting');
  const order = await one<{ id: string }>('select id from orders where public_no = $1', [orderNo]);
  expect(await q('select j.id from generation_jobs j join entitlements e on e.id = j.entitlement_id where e.order_id = $1', [order.id])).toHaveLength(0);
  await page.getByRole('button', { name: 'Invite the other person' }).click();
  const url = await page.getByTestId('invite-url').inputValue();
  expect(url).toMatch(/\/en\/invite\/[\w-]{40,}$/);
  await page.screenshot({ path: `${SHOTS}/05-love-invite.png` });

  // 상대: 로그인 없이 다른 브라우저에서. 초대한 사람의 정보는 보이지 않는다
  const ctx = await browser.newContext();
  const partner = await ctx.newPage();
  await partner.goto(url);
  await expect(partner.getByRole('heading', { level: 1 })).toHaveText('You have been invited');
  expect(await partner.content()).not.toContain('1990-05-15');
  expect(await partner.content()).not.toContain(email);
  await partner.getByLabel('Birth date').fill('1992-11-03');
  await partner.getByLabel('Time zone where you were born').selectOption('Europe/Paris');
  await expect(partner.getByRole('button', { name: 'Add my details' })).toBeDisabled(); // 동의 전에는 보낼 수 없다
  await partner.getByText('I agree to my birth details being used').click();
  await partner.screenshot({ path: `${SHOTS}/06-love-partner.png`, fullPage: true });
  await partner.getByRole('button', { name: 'Add my details' }).click();
  await expect(partner.getByText('Thank you. The result is being made')).toBeVisible();
  // 같은 링크는 다시 쓸 수 없다
  await partner.goto(url);
  await expect(partner.getByRole('heading', { level: 1 })).toHaveText('This invitation has expired or has already been used');
  await ctx.close();

  // 주문한 사람의 화면이 스스로 바뀐다
  await expect(page.locator('main')).toHaveAttribute('data-phase', 'ready', { timeout: 90_000 });
  await expect(page.locator('[data-item="klove"]')).toHaveAttribute('data-state', 'ready');
  await page.screenshot({ path: `${SHOTS}/07-love-result.png`, fullPage: true });
});
