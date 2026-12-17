// T10 관리자: 비밀번호 + 인증 앱(MFA) 로그인, 역할별 권한의 서버 집행, 환불 실행(T06), 감사 로그.
// 앞선 t07 시험이 남긴 "환불 요청" 주문을 처리한다. 관리자 계정은 시험이 직접 만든다(저장소에 기본 비밀번호 없음).
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { one, q, waitForMail } from './helpers';

const SHOTS = '../../evidence/t10';
mkdirSync(SHOTS, { recursive: true });
const tag = Date.now().toString(36);
const PW = `e2e-${randomBytes(9).toString('base64url')}-Aa1!`;
const BOSS = `e2e-boss-${tag}`;
const VIEWER = `e2e-view-${tag}`;

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function totp(secret: string): string {
  const bits = [...secret].map((c) => B32.indexOf(c).toString(2).padStart(5, '0')).join('');
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1]! & 0xf;
  return String((((h[o]! & 0x7f) << 24) | (h[o + 1]! << 16) | (h[o + 2]! << 8) | h[o + 3]!) % 1_000_000).padStart(6, '0');
}

test.beforeAll(async () => {
  const hash = execFileSync('node', ['-e', "require('@node-rs/argon2').hash(process.argv[1]).then((h) => process.stdout.write(h))", PW], { cwd: '../../packages/core' }).toString();
  await q('insert into admin_users (login_id, password_hash, role) values ($1, $3, $4), ($2, $3, $5)', [BOSS, VIEWER, hash, 'SUPER', 'READONLY']);
});
test.afterAll(async () => {
  // 시험용 관리자 계정은 남기지 않는다(세션은 함께 지워진다).
  await q('delete from admin_users where login_id = any($1)', [[BOSS, VIEWER]]);
});

async function login(page: Page, id: string) {
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/login/);
  await page.getByLabel('아이디').fill(id);
  await page.getByLabel('비밀번호').fill(PW);
  await page.getByRole('button', { name: '다음' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('인증 앱 등록');
  const secret = (await page.locator('p.font-mono').innerText()).trim();
  await page.getByLabel('6자리 코드').fill(totp(secret));
  await page.getByRole('button', { name: '확인' }).click();
  await expect(page).toHaveURL(/\/admin$/);
}

test('관리자: MFA 로그인 → 환불 요청 처리 → 감사 로그, 읽기 전용 역할은 조치할 수 없다', async ({ page, browser }) => {
  // 로그인하지 않으면 어떤 관리 화면도 열리지 않는다
  expect((await page.request.get('/admin/export/orders', { maxRedirects: 0 })).status()).toBe(401);
  await page.goto('/admin/orders');
  await expect(page).toHaveURL(/\/admin\/login/);

  // 틀린 비밀번호
  await page.getByLabel('아이디').fill(BOSS);
  await page.getByLabel('비밀번호').fill('wrong-password');
  await page.getByRole('button', { name: '다음' }).click();
  await expect(page.getByText('아이디 또는 비밀번호가 맞지 않습니다')).toBeVisible();

  // 비밀번호만 통과한 상태에서는 관리 화면이 열리지 않는다
  await page.getByLabel('아이디').fill(BOSS);
  await page.getByLabel('비밀번호').fill(PW);
  await page.getByRole('button', { name: '다음' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('인증 앱 등록');
  await page.screenshot({ path: `${SHOTS}/01-mfa-enroll.png` });
  await page.goto('/admin/orders');
  await expect(page).toHaveURL(/\/admin\/login\?step=mfa/);
  await page.getByLabel('6자리 코드').fill('000000');
  await page.getByRole('button', { name: '확인' }).click();
  await expect(page.getByText('인증 코드가 맞지 않습니다')).toBeVisible();
  const secret = (await page.locator('p.font-mono').innerText()).trim();
  await page.getByLabel('6자리 코드').fill(totp(secret));
  await page.getByRole('button', { name: '확인' }).click();
  await expect(page).toHaveURL(/\/admin$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('현황');
  await page.screenshot({ path: `${SHOTS}/02-dashboard.png`, fullPage: true });

  // 환불 요청이 들어온 주문
  const order = await one<{ id: string; public_no: string; total_minor: number; email: string }>("select id, public_no, total_minor, email from orders where status = 'REFUND_REQUESTED' order by updated_at desc limit 1");
  expect(order, 't07 시험이 남긴 환불 요청 주문').toBeTruthy();
  await page.goto('/admin/tickets');
  await expect(page.getByText('Synthetic test request, please ignore').first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/03-tickets.png`, fullPage: true });
  await page.goto(`/admin/orders/${order.id}`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(order.public_no);
  // 관리자 화면에는 이메일이 가려져 나온다
  await expect(page.getByText(order.email)).toHaveCount(0);
  await page.screenshot({ path: `${SHOTS}/04-order-detail.png`, fullPage: true });
  await page.getByLabel('사유', { exact: true }).fill('E2E 시험: 고객 요청 환불');
  await page.getByRole('button', { name: '전액 환불 실행' }).click();
  await expect(page.getByText('결제사에서 환불이 확정되었습니다')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/05-order-refunded.png`, fullPage: true });

  expect((await one<{ status: string }>('select status from orders where id = $1', [order.id])).status).toBe('REFUNDED');
  expect(await q('select status, amount_minor from refunds where order_id = $1', [order.id])).toEqual([{ status: 'CONFIRMED', amount_minor: order.total_minor }]);
  expect(await q('select status from entitlements where order_id = $1', [order.id])).toEqual([{ status: 'REVOKED' }]);
  expect(await q("select status from tickets where order_id = $1 and kind = 'refund'", [order.id])).toEqual([{ status: 'closed' }]);
  const mail = await waitForMail(order.email, (m) => m.subject.includes('refund is confirmed'));
  expect(mail.text).toContain(order.public_no);

  // 상품: 잠금 상태가 보이고, 근거 없이 판매를 열 수 없다
  await page.goto('/admin/products');
  await expect(page.getByText('sub_plus')).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/06-products.png`, fullPage: true });
  // 감사 로그
  await page.goto('/admin/audit');
  for (const action of ['refund.confirmed', 'refund.requested', 'admin.login', 'admin.mfa_failed', 'admin.login_failed']) await expect(page.getByText(action, { exact: true }).first()).toBeVisible();
  await page.screenshot({ path: `${SHOTS}/07-audit.png` });

  // CSV: 권한이 있으면 받고, 이메일은 가려져 있다
  const csv = await page.request.get('/admin/export/orders');
  expect(csv.status()).toBe(200);
  const text = await csv.text();
  expect(text).toContain(order.public_no);
  expect(text).not.toContain(order.email);

  // 읽기 전용 역할: 볼 수는 있지만 조치·내보내기·상품 변경은 서버가 거부한다
  const ctx = await browser.newContext();
  const ro = await ctx.newPage();
  await login(ro, VIEWER);
  const paid = await one<{ id: string }>("select id from orders where status = 'PAID' order by created_at desc limit 1");
  await ro.goto(`/admin/orders/${paid.id}`);
  await expect(ro.getByRole('heading', { name: '구성 항목과 생성 작업' })).toBeVisible();
  await expect(ro.getByRole('button', { name: '전액 환불 실행' })).toHaveCount(0);
  await expect(ro.getByRole('button', { name: '메일 재발송' })).toHaveCount(0);
  expect((await ro.request.get('/admin/export/orders')).status()).toBe(403);
  await ro.goto('/admin/products');
  await expect(ro.getByRole('button', { name: '저장' })).toHaveCount(0);
  await ro.goto('/admin/tickets');
  await expect(ro.getByRole('button', { name: '답변 저장' })).toHaveCount(0);
  expect((await one<{ n: number }>("select count(*)::int as n from audit_events where action = 'admin.forbidden'")).n).toBeGreaterThan(0);
  await ctx.close();

  // 로그아웃하면 세션이 서버에서 끊긴다
  await page.getByRole('button', { name: '로그아웃' }).click();
  await expect(page).toHaveURL(/\/admin\/login/);
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/login/);
});
