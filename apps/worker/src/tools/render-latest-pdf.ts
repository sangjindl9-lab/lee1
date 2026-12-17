// 가장 최근 결과를 지정한 언어로 PDF 렌더링한다(조판 점검용): pnpm --filter @kdna/worker exec tsx src/tools/render-latest-pdf.ts <locale> <out.pdf>
import { signInternal, env } from '@kdna/core';
import { renderPdf, closeBrowser } from '@kdna/core/pdf';
import { db, t, desc, closeDb } from '@kdna/db';
import { writeFileSync } from 'node:fs';
const [r] = await db().select().from(t.results).orderBy(desc(t.results.createdAt)).limit(1);
const locale = process.argv[2] ?? r!.locale;
const pdf = await renderPdf(`${env().APP_URL}/${locale}/print/kname/${r!.id}?sig=${encodeURIComponent(signInternal(`print:${r!.id}`))}`);
writeFileSync(process.argv[3] ?? '/tmp/check.pdf', pdf);
console.log('bytes', pdf.byteLength);
await closeBrowser(); await closeDb();
