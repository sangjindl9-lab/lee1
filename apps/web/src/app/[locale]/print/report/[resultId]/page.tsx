import { env, storage, verifyInternal, type Report } from '@kdna/core';
import { and, db, eq, inArray, isNull, t as tb } from '@kdna/db';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import { ReportView } from '@/components/report-view';
import { SealMark } from '@/components/seal';
import { formatDate } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false } };

/** 서비스 결과 PDF 용 인쇄 화면(A4). 워커가 단기 서명을 붙여 열 때만 응답한다. 저장된 결과만 그린다. */
export default async function PrintReport({ params, searchParams }: { params: Promise<{ locale: string; resultId: string }>; searchParams: Promise<{ sig?: string }> }) {
  const { locale, resultId } = await params;
  const { sig } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(resultId) || !verifyInternal(`print:${resultId}`, sig)) notFound();
  setRequestLocale(locale);
  const [row] = await db().select({ res: tb.results, orderNo: tb.orders.publicNo, paidAt: tb.orders.paidAt })
    .from(tb.results).innerJoin(tb.entitlements, eq(tb.entitlements.id, tb.results.entitlementId)).innerJoin(tb.orders, eq(tb.orders.id, tb.entitlements.orderId))
    .where(eq(tb.results.id, resultId));
  if (!row || row.res.deletedAt || row.res.serviceCode === 'kname') notFound();
  const r = row.res.data as Report;
  const t = await getTranslations({ locale: r.locale });
  const labels = { tradition: t('rep.tag.tradition'), fact: t('rep.tag.fact'), fiction: t('rep.tag.fiction'), note: t('rep.tag.note'), source: t('rep.tag.source') };
  const svc = r.service === 'kpalm' ? 'kface' : r.service;
  // 인쇄 화면은 로그인 세션 없이 열리므로, 결과 이미지는 이 결과에 속한 파일만 읽어 data URL 로 넣는다.
  const ids = r.sections.flatMap((s) => (s.kind === 'images' ? s.items.map((i) => i.fileId) : []));
  const files = ids.length ? await db().select().from(tb.fileObjects).where(and(inArray(tb.fileObjects.id, ids), eq(tb.fileObjects.resultId, resultId), isNull(tb.fileObjects.deletedAt))) : [];
  const imageSrc = Object.fromEntries(await Promise.all(files.map(async (f) => [f.id, `data:${f.mime};base64,${(await storage.get(f.objectKey)).toString('base64')}`] as const)));
  // QR 은 로그인해야 열리는 주문 화면을 가리킨다(공개 주소가 아니다).
  const qr = await QRCode.toString(`${env().APP_URL}/${r.locale}/order/${row.orderNo}`, { type: 'svg', margin: 0, color: { dark: '#101827', light: '#0000' } });
  const css = (v: string) => `"${v.replace(/["\\\n]/g, ' ')}"`;
  const [pre, post = ''] = t('report.page', { n: '\u0001' }).split('\u0001');
  const marginBoxes = `
    @page { @bottom-left { content: "KOREA DNA"; font: 8.5pt/1 "Pretendard Variable", sans-serif; letter-spacing: .06em; color: #626a77; }
            @bottom-center { content: ${css(row.orderNo)}; font: 8.5pt/1 "Pretendard Variable", sans-serif; color: #626a77; }
            @bottom-right { content: ${css(pre ?? '')} counter(page) ${css(post)} " / " counter(pages); font: 8.5pt/1 "Pretendard Variable", sans-serif; color: #626a77; }
            ${r.generatedBy.isTestDouble ? '@top-right { content: "TEST"; font: 500 8pt/1 "Pretendard Variable", sans-serif; letter-spacing: .12em; color: #b33a32; }' : ''} }
    html, body { background: #fff; }`;
  return (
    <main data-print-ready="1" className="print-root text-fg" style={{ fontSize: '10.5pt', lineHeight: 1.6 }}>
      <style dangerouslySetInnerHTML={{ __html: marginBoxes }} />
      <header className="flex items-start justify-between gap-[10mm] border-b border-line-strong pb-[8mm]">
        <div>
          <div className="flex items-center gap-2"><SealMark size={18} /><span className="text-[9.5pt] font-semibold tracking-[0.08em]">KOREA DNA</span><span className="text-[9.5pt] text-fg-3">{t(`services.${svc}.name`)}</span></div>
          <h1 className="mt-[7mm] text-[24pt] leading-tight tracking-[-0.01em]">{r.title}</h1>
          {r.subject && <p className="mt-1 text-[11pt] text-fg-2">{r.subject}</p>}
          <p className="tnum mt-[3mm] text-[9pt] text-fg-3">{formatDate(row.paidAt ?? row.res.createdAt, r.locale)}</p>
        </div>
        <span className="shrink-0 font-[family-name:var(--font-brush)] text-[54pt] leading-none text-ink" lang="ko" aria-hidden="true">{t(`services.${svc}.ko`).split('·')[r.service === 'kpalm' ? 1 : 0]}</span>
      </header>
      <p className="mt-[8mm] max-w-[150mm] text-[11.5pt] leading-relaxed">{r.lead}</p>
      <div className="mt-[9mm]"><ReportView report={r} labels={labels} compact imageSrc={imageSrc} /></div>
      <footer className="print-keep mt-[12mm] flex items-end justify-between gap-[10mm] border-t border-line pt-[6mm]">
        <p className="max-w-[125mm] text-[8.5pt] leading-snug text-fg-3">{r.disclaimer}</p>
        <div className="h-[20mm] w-[20mm] shrink-0" dangerouslySetInnerHTML={{ __html: qr }} />
      </footer>
    </main>
  );
}
