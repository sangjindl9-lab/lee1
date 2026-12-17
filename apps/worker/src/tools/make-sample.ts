// 합성 주문으로 K-NAME 결과 예시를 만든다(로컬 전용): 결과 JSON, PDF, 결과 메일(HTML).
//   pnpm --filter @kdna/worker exec tsx src/tools/make-sample.ts <locale> <출력 폴더>
// 실제 파이프라인(runFulfillJob)을 그대로 돌리므로 웹 서버와 로컬 서비스가 떠 있어야 한다.
import { createGuestSession, createOrder, env, redis, runFulfillJob, storage } from '@kdna/core';
import { closeBrowser } from '@kdna/core/pdf';
import { closeDb, db, eq, t } from '@kdna/db';
import { renderEmail } from '@kdna/i18n';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

async function main() {
  if (env().APP_MODE === 'production') throw new Error('운영 모드에서는 실행할 수 없습니다.');
  const locale = process.argv[2] ?? 'en';
  const out = process.argv[3] ?? '.';
  mkdirSync(out, { recursive: true });
  const input = { originalName: 'Emma Wilson', themes: ['wisdom', 'light'] };
  const { session } = await createGuestSession(`sample-${locale}-${Date.now()}@example.test`, locale, null);
  const order = await createOrder({ session, productId: 'kname', locale, input: { kname: input }, consents: [] });
  await db().update(t.orders).set({ status: 'PAID', paidAt: new Date(), retainUntil: new Date(Date.now() + 365 * 86400_000) }).where(eq(t.orders.id, order.id));
  const [ent] = await db().insert(t.entitlements).values({ orderId: order.id, grantKey: `sample:${order.id}`, serviceCode: 'kname', input, allocatedMinor: 699 }).returning();
  const [job] = await db().insert(t.generationJobs).values({ entitlementId: ent!.id, serviceCode: 'kname' }).returning();
  console.log(locale, await runFulfillJob(job!.id));
  const [res] = await db().select().from(t.results).where(eq(t.results.entitlementId, ent!.id));
  const [file] = await db().select().from(t.fileObjects).where(eq(t.fileObjects.resultId, res!.id));
  writeFileSync(join(out, `kname-result-${locale}.json`), JSON.stringify(res!.data, null, 2));
  writeFileSync(join(out, `kname-report-${locale}.pdf`), await storage.get(file!.objectKey));
  const data = res!.data as { names: { fullHangul: string }[] };
  const mail = renderEmail('result_ready', locale, { orderNo: order.publicNo, name: data.names[0]!.fullHangul, link: `${env().APP_URL}/api/access/EXAMPLE`, expires: '2026-12-24', testMode: '1' });
  writeFileSync(join(out, `mail-result-ready-${locale}.html`), mail.html);
  writeFileSync(join(out, `mail-otp-${locale}.html`), renderEmail('otp', locale, { code: '000000', minutes: '10', testMode: '1' }).html);
  writeFileSync(join(out, `mail-order-paid-${locale}.html`), renderEmail('order_paid', locale, { orderNo: order.publicNo, total: '$6.99', date: '2026-12-17', testMode: '1' }).html);
}
main().then(async () => { await closeBrowser(); await closeDb(); redis().disconnect(); process.exit(0); }).catch((e) => { console.error(e); process.exit(1); });
