// T07 사진 서비스: 결제 → 동의 → 사진 올리기 → (선 그리기·지점 누르기) → 결과 이미지·PDF, 올린 사진 삭제 확인.
// 사진은 시험이 만든 합성 이미지다(사람 사진을 쓰지 않는다).
import { expect, test, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { clearInbox, one, otpFrom, q, resetLocalLimits, waitForMail } from './helpers';

const SHOTS = '../../evidence/t07';
const TMP = '/tmp/kdna-e2e';
mkdirSync(SHOTS, { recursive: true }); mkdirSync(TMP, { recursive: true });

test.beforeAll(async () => {
  await resetLocalLimits(); await clearInbox();
  // 합성 사진 4장(살구색 바탕에 도형), 그리고 사진이 아닌 파일 1개
  const script = `const sharp=require('sharp');(async()=>{for(let i=0;i<4;i++){const hue=[['#E8B796','#B5651D'],['#D9A27E','#39766A'],['#F0C6A8','#B33A32'],['#C98F6B','#101827']][i];
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200"><rect width="900" height="1200" fill="'+hue[0]+'"/><circle cx="450" cy="520" r="260" fill="'+hue[1]+'" opacity=".35"/><path d="M150 700 Q450 520 760 640" stroke="#5b3a29" stroke-width="6" fill="none"/><path d="M170 820 Q430 700 740 800" stroke="#5b3a29" stroke-width="5" fill="none"/><path d="M330 1100 Q260 800 420 560" stroke="#5b3a29" stroke-width="6" fill="none"/>'+Array.from({length:60},(_,k)=>'<rect x="'+(k*37%900)+'" y="'+(k*91%1200)+'" width="9" height="9" fill="#000" opacity=".25"/>').join('')+'</svg>';
    await sharp(Buffer.from(svg)).jpeg({quality:90}).withMetadata({exif:{IFD0:{Make:'E2ECam',Model:'Synthetic'}}}).toFile('${TMP}/p'+i+'.jpg');}})()`;
  execFileSync('node', ['-e', script], { cwd: '../../packages/core' });
  writeFileSync(`${TMP}/not-a-photo.jpg`, '<html>not an image</html>');
});

async function payFirst(page: Page, code: string, email: string, price: string): Promise<string> {
  await page.goto(`/en/s/${code}`);
  await expect(page.getByText('Photos are uploaded after payment')).toBeVisible();
  await page.getByLabel('Email for your result').fill(email);
  await page.getByRole('button', { name: 'Send code' }).click();
  const otp = await waitForMail(email, (m) => /is your KOREA DNA code/.test(m.subject));
  await page.getByLabel('6-digit code').fill(otpFrom(otp));
  await page.getByRole('button', { name: 'Confirm code' }).click();
  await page.getByText('I agree to the terms of service').click();
  await page.getByText('I agree to the privacy policy').click();
  await page.getByRole('button', { name: `Pay ${price}` }).click();
  await expect(page).toHaveURL(/\/en\/test-payment\/KD-/);
  const orderNo = /test-payment\/(KD-[\w-]+)/.exec(page.url())![1]!;
  await page.getByTestId('mock-approve').click();
  await expect(page).toHaveURL(new RegExp(`/en/order/${orderNo}$`));
  await expect(page.locator('main')).toHaveAttribute('data-phase', 'waiting');
  await page.getByRole('link', { name: 'Add details' }).click();
  await expect(page).toHaveURL(new RegExp(`/en/s/${code}\\?e=`));
  return orderNo;
}
async function tapAt(page: Page, pts: [number, number][]) {
  const area = page.getByTestId('mark-area');
  const box = (await area.boundingBox())!;
  for (const [x, y] of pts) await area.click({ position: { x: box.width * x, y: box.height * y } });
}
async function finish(page: Page, orderNo: string, code: string, images: number) {
  await page.getByRole('button', { name: 'Make my result' }).click();
  await expect(page).toHaveURL(new RegExp(`/en/order/${orderNo}$`));
  await expect(page.locator('main')).toHaveAttribute('data-phase', 'ready', { timeout: 120_000 });
  const imgs = page.locator(`[data-item="${code}"] img`);
  await expect(imgs).toHaveCount(images);
  // 결과 이미지는 본인 세션으로만 열리고 실제 PNG 다
  const src = await imgs.first().getAttribute('src');
  const res = await page.request.get(src!);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('image/png');
  await expect.poll(async () => imgs.first().evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(500);
  const order = await one<{ id: string }>('select id from orders where public_no = $1', [orderNo]);
  // 올린 사진은 결과가 저장되면 지워진다
  const ups = await q<{ deleted: boolean; object_key: string }>('select (u.deleted_at is not null) as deleted, u.object_key from uploads u join entitlements e on e.id = u.entitlement_id where e.order_id = $1', [order.id]);
  expect(ups.length).toBeGreaterThan(0);
  expect(ups.every((u) => u.deleted)).toBe(true);
  const pdf = await page.request.get((await page.getByTestId('download-pdf').getAttribute('href'))!);
  expect((await pdf.body()).subarray(0, 5).toString()).toBe('%PDF-');
  writeFileSync(`${SHOTS}/photo-${code}.pdf`, await pdf.body());
  await page.waitForTimeout(1300);
  await page.screenshot({ path: `${SHOTS}/photo-${code}-result.png`, fullPage: true });
  return { src: src!, orderId: order.id };
}

test('K-PALM: 동의 없이는 올릴 수 없고, 사진이 아닌 파일은 거부되며, 직접 그린 선으로 결과가 만들어진다', async ({ page, browser }) => {
  const orderNo = await payFirst(page, 'kpalm', `t07-palm-${Date.now()}@example.test`, '$6.99');
  await expect(page.getByTestId('photo-input')).toBeDisabled(); // 동의 전
  await page.getByText('I agree to this photo being processed').click();
  await page.getByTestId('photo-input').setInputFiles(`${TMP}/not-a-photo.jpg`);
  await expect(page.getByText('Use a JPEG, PNG or WebP photo')).toBeVisible();
  await page.getByTestId('photo-input').setInputFiles(`${TMP}/p0.jpg`);
  await expect(page.getByTestId('mark-area')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Make my result' })).toBeDisabled(); // 선을 그리기 전
  await page.getByRole('radio', { name: /Heart line/ }).click();
  await tapAt(page, [[0.17, 0.58], [0.5, 0.47], [0.84, 0.53]]);
  await page.getByRole('radio', { name: /Head line/ }).click();
  await tapAt(page, [[0.19, 0.68], [0.48, 0.6], [0.82, 0.67]]);
  await page.getByRole('radio', { name: /Life line/ }).click();
  await tapAt(page, [[0.37, 0.91], [0.3, 0.7], [0.46, 0.47]]);
  await page.screenshot({ path: `${SHOTS}/photo-kpalm-marking.png`, fullPage: true });
  const { src } = await finish(page, orderNo, 'kpalm', 1);
  await expect(page.getByText('Heart line (감정선)')).toBeVisible();
  await expect(page.getByText('Not marked')).toBeVisible(); // 운명선은 표시하지 않았다

  // 저장된 원본에는 촬영 기기 정보가 남지 않았다(다시 인코딩): 업로드 행의 형식과 크기 확인
  const up = await one<{ mime: string; width: number; height: number }>('select mime, width, height from uploads order by created_at desc limit 1');
  expect(up).toEqual({ mime: 'image/jpeg', width: 900, height: 1200 });
  // 다른 사람은 결과 이미지를 열 수 없다
  const anon = await browser.newContext();
  expect((await (await anon.newPage()).request.get(src)).status()).toBe(404);
  await anon.close();
});

test('K-BEAUTY: 누른 지점의 색으로 팔레트가 만들어진다', async ({ page }) => {
  const orderNo = await payFirst(page, 'kbeauty', `t07-beauty-${Date.now()}@example.test`, '$14.99');
  await page.getByText('I agree to this photo being processed').click();
  await page.getByTestId('photo-input').setInputFiles(`${TMP}/p0.jpg`);
  await tapAt(page, [[0.1, 0.1], [0.9, 0.12], [0.12, 0.3]]);
  await finish(page, orderNo, 'kbeauty', 1);
  await expect(page.getByText('What was measured')).toBeVisible();
  await expect(page.getByText(/Skin in CIELAB: L \d/)).toBeVisible();
});

test('K-PHOTO: 사진 네 장으로 액자 다섯 장', async ({ page }) => {
  const orderNo = await payFirst(page, 'kphoto', `t07-photo-${Date.now()}@example.test`, '$9.99');
  await page.getByLabel('Caption').fill('서울의 봄');
  await page.getByText('I agree to this photo being processed').click();
  await page.getByTestId('photo-input').setInputFiles([0, 1, 2, 3].map((i) => `${TMP}/p${i}.jpg`));
  await expect(page.locator('ul img')).toHaveCount(4);
  await finish(page, orderNo, 'kphoto', 5);
});

test('K-FACE: 초상 카드는 얼굴에서 아무것도 읽지 않는다', async ({ page }) => {
  const faceNo = await payFirst(page, 'kface', `t07-face-${Date.now()}@example.test`, '$6.99');
  await page.getByText('I agree to this photo being processed').click();
  await page.getByTestId('photo-input').setInputFiles(`${TMP}/p2.jpg`);
  await finish(page, faceNo, 'kface', 1);
  await expect(page.getByText('Nothing was measured or inferred from your face')).toBeVisible();
});
