// 시드: 상품·가격(초기 USD 비교용 값, 관리자가 수정 가능)·패키지 구성·최고관리자. 몇 번 실행해도 결과가 같다.
import './env';
import { hash } from '@node-rs/argon2';
import { and, eq, sql } from 'drizzle-orm';
import { createDb } from './index';
import * as t from './schema';

type Seed = {
  id: string; kind: 'SINGLE' | 'BUNDLE' | 'SUBSCRIPTION'; serviceCode?: string; tier?: string;
  usdCents: number; sortOrder: number; lock?: string; spec?: Record<string, unknown>;
};

// 판매 잠금: 엔진 검증·외부 계약이 끝나지 않은 상품은 사유와 함께 잠근다(지시서 05·06·07).
const NOT_BUILT = '엔진 구현·검증 전';
const SUB_LOCK = '이용량 한도·연간 가격·정기결제 계약·수익성 검토 미확정';

const PRODUCTS: Seed[] = [
  { id: 'kname', kind: 'SINGLE', serviceCode: 'kname', usdCents: 699, sortOrder: 10, spec: { retainDays: 365, deliverables: ['names10', 'reasons', 'romanization', 'calligraphy', 'seal_svg', 'certificate', 'pdf'] } },
  { id: 'ksaju_basic', kind: 'SINGLE', serviceCode: 'ksaju', tier: 'basic', usdCents: 999, sortOrder: 20, lock: NOT_BUILT },
  { id: 'ksaju_premium', kind: 'SINGLE', serviceCode: 'ksaju', tier: 'premium', usdCents: 1999, sortOrder: 21, lock: NOT_BUILT },
  { id: 'kface', kind: 'SINGLE', serviceCode: 'kface', usdCents: 699, sortOrder: 30, lock: NOT_BUILT },
  { id: 'kpalm', kind: 'SINGLE', serviceCode: 'kpalm', usdCents: 699, sortOrder: 31, lock: NOT_BUILT },
  { id: 'klove', kind: 'SINGLE', serviceCode: 'klove', usdCents: 999, sortOrder: 40, lock: NOT_BUILT },
  { id: 'kdream', kind: 'SINGLE', serviceCode: 'kdream', usdCents: 399, sortOrder: 50, lock: NOT_BUILT },
  { id: 'kbeauty', kind: 'SINGLE', serviceCode: 'kbeauty', usdCents: 1499, sortOrder: 60, lock: NOT_BUILT },
  { id: 'kphoto_5', kind: 'SINGLE', serviceCode: 'kphoto', usdCents: 999, sortOrder: 70, lock: NOT_BUILT, spec: { images: 5 } },
  { id: 'khistory', kind: 'SINGLE', serviceCode: 'khistory', usdCents: 799, sortOrder: 80, lock: NOT_BUILT },
  { id: 'ktravel', kind: 'SINGLE', serviceCode: 'ktravel', usdCents: 999, sortOrder: 90, lock: NOT_BUILT },
  { id: 'bundle_starter', kind: 'BUNDLE', usdCents: 1499, sortOrder: 100, lock: '구성품(기본 사주) 미구현' },
  { id: 'bundle_destiny', kind: 'BUNDLE', usdCents: 2999, sortOrder: 101, lock: '구성품 미구현' },
  { id: 'bundle_beauty', kind: 'BUNDLE', usdCents: 2499, sortOrder: 102, lock: '구성품 미구현' },
  { id: 'bundle_complete', kind: 'BUNDLE', usdCents: 4999, sortOrder: 103, lock: '구성품 미구현' },
  { id: 'sub_plus', kind: 'SUBSCRIPTION', usdCents: 799, sortOrder: 200, lock: SUB_LOCK },
  { id: 'sub_premium', kind: 'SUBSCRIPTION', usdCents: 1499, sortOrder: 201, lock: SUB_LOCK },
  { id: 'sub_vip', kind: 'SUBSCRIPTION', usdCents: 2999, sortOrder: 202, lock: SUB_LOCK },
];

const BUNDLES: Record<string, string[]> = {
  bundle_starter: ['kname', 'ksaju_basic'],
  bundle_destiny: ['ksaju_premium', 'kface', 'kpalm', 'klove'],
  bundle_beauty: ['kbeauty', 'kphoto_5'],
  bundle_complete: ['kname', 'ksaju_premium', 'kface', 'kpalm', 'klove', 'kdream', 'kbeauty', 'kphoto_5', 'khistory', 'ktravel'],
};

async function main() {
  const { db, pool } = createDb();
  for (const p of PRODUCTS) {
    await db.insert(t.products)
      .values({ id: p.id, kind: p.kind, serviceCode: p.serviceCode, tier: p.tier ?? 'standard', sortOrder: p.sortOrder, salesLockReason: p.lock ?? null })
      .onConflictDoNothing(); // 이미 있으면 관리자가 바꾼 잠금·정렬을 덮어쓰지 않는다.
    const existing = await db.select({ id: t.productVersions.id }).from(t.productVersions)
      .where(and(eq(t.productVersions.productId, p.id), eq(t.productVersions.version, 1)));
    if (existing.length === 0) {
      await db.insert(t.productVersions).values({ productId: p.id, version: 1, currency: 'USD', amountMinor: p.usdCents, spec: p.spec ?? {}, createdBy: 'seed' });
    }
  }
  for (const [bundleId, parts] of Object.entries(BUNDLES)) {
    for (const componentId of parts) {
      await db.insert(t.productComponents).values({ bundleId, componentId }).onConflictDoNothing();
    }
  }

  // 최고관리자: 저장소에 기본 비밀번호를 두지 않는다. 환경변수로 받은 값만 해시해서 저장한다.
  const loginId = process.env.ADMIN_LOGIN_ID ?? 'admin';
  const pw = process.env.ADMIN_INITIAL_PASSWORD;
  const admins = await db.select({ id: t.adminUsers.id }).from(t.adminUsers).where(eq(t.adminUsers.loginId, loginId));
  if (admins.length === 0) {
    if (pw && pw.length >= 12) {
      await db.insert(t.adminUsers).values({ loginId, passwordHash: await hash(pw), role: 'SUPER' });
      console.log(`최고관리자 '${loginId}' 생성`);
    } else {
      console.log('ADMIN_INITIAL_PASSWORD(12자 이상)가 없어 최고관리자를 만들지 않았습니다.');
    }
  }
  // 시험용 회원: 운영 모드가 아니고 이메일·비밀번호가 환경변수로 주어졌을 때만 만든다(비밀번호는 해시로만 저장).
  const testEmail = (process.env.TEST_LOGIN_EMAIL ?? '').trim().toLowerCase();
  const testPw = process.env.TEST_LOGIN_PASSWORD ?? '';
  if ((process.env.APP_MODE ?? 'local') !== 'production' && testEmail && testPw.length >= 8) {
    const [u] = await db.insert(t.users).values({ email: testEmail, passwordHash: await hash(testPw), emailVerifiedAt: new Date(), displayName: 'Test' })
      .onConflictDoUpdate({ target: t.users.email, set: { passwordHash: await hash(testPw), emailVerifiedAt: new Date(), deletedAt: null } }).returning({ id: t.users.id });
    await db.insert(t.guests).values({ email: testEmail, verifiedAt: new Date(), linkedUserId: u!.id })
      .onConflictDoUpdate({ target: t.guests.email, set: { linkedUserId: u!.id, verifiedAt: new Date() } });
    console.log(`시험용 회원 '${testEmail}' 준비`);
  }
  const n = await db.execute(sql`select (select count(*) from products)::int as products, (select count(*) from product_versions)::int as versions, (select count(*) from product_components)::int as components`);
  console.log('시드 완료', n.rows[0]);
  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
