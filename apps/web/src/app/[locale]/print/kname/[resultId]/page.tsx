import { env, verifyInternal, type KNameReport } from '@kdna/core';
import { db, eq, t as tb } from '@kdna/db';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import QRCode from 'qrcode';
import { Seal, SealMark } from '@/components/seal';
import { formatDate } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false } };

/** PDF 용 인쇄 화면(A4). 워커가 단기 서명을 붙여 열 때만 응답한다. 저장된 결과만 그리며 AI 를 부르지 않는다. */
export default async function PrintKName({ params, searchParams }: { params: Promise<{ locale: string; resultId: string }>; searchParams: Promise<{ sig?: string }> }) {
  const { locale, resultId } = await params;
  const { sig } = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(resultId) || !verifyInternal(`print:${resultId}`, sig)) notFound();
  setRequestLocale(locale);
  const [row] = await db().select({ res: tb.results, orderNo: tb.orders.publicNo, paidAt: tb.orders.paidAt })
    .from(tb.results).innerJoin(tb.entitlements, eq(tb.entitlements.id, tb.results.entitlementId)).innerJoin(tb.orders, eq(tb.orders.id, tb.entitlements.orderId))
    .where(eq(tb.results.id, resultId));
  if (!row || row.res.deletedAt) notFound();
  const r = row.res.data as KNameReport;
  const t = await getTranslations({ locale: r.locale, namespace: 'report' });
  const first = r.names[0]!;
  const issued = formatDate(row.paidAt ?? row.res.createdAt, r.locale);
  // QR 은 로그인해야 열리는 주문 화면을 가리킨다(공개 주소가 아니다).
  const qr = await QRCode.toString(`${env().APP_URL}/${r.locale}/order/${row.orderNo}`, { type: 'svg', margin: 0, color: { dark: '#101827', light: '#0000' } });
  const css = (v: string) => `"${v.replace(/["\\\n]/g, ' ')}"`;
  const [pre, post = ''] = t('page', { n: '\u0001' }).split('\u0001');
  const marginBoxes = `
    @page { @bottom-left { content: "KOREA DNA"; font: 8.5pt/1 "Pretendard Variable", sans-serif; letter-spacing: .06em; color: #626a77; }
            @bottom-center { content: ${css(row.orderNo)}; font: 8.5pt/1 "Pretendard Variable", sans-serif; color: #626a77; }
            @bottom-right { content: ${css(pre ?? '')} counter(page) ${css(post)} " / " counter(pages); font: 8.5pt/1 "Pretendard Variable", sans-serif; color: #626a77; }
            ${r.generatedBy.isTestDouble ? '@top-right { content: "TEST"; font: 500 8pt/1 "Pretendard Variable", sans-serif; letter-spacing: .12em; color: #b33a32; }' : ''} }
    @page cert { @bottom-left { content: none; } @bottom-center { content: none; } @bottom-right { content: none; } @top-right { content: none; } }
    html, body { background: #fff; }`;

  return (
    <main data-print-ready="1" className="print-root text-fg" style={{ fontSize: '10.5pt', lineHeight: 1.6 }}>
      <style dangerouslySetInnerHTML={{ __html: marginBoxes }} />
      {/* 1. 인증서 */}
      <section className="print-cert">
        {r.generatedBy.isTestDouble && <div className="absolute end-[14mm] top-[13mm] rounded-[4px] border border-seal px-2 py-1 text-[8pt] font-medium tracking-[0.12em] text-seal">TEST</div>}
        <div className="absolute inset-[9mm] border border-gold" />
        <div className="absolute inset-[11mm] border border-[rgb(183_154_98_/_0.45)]" />
        <div className="relative flex h-full flex-col items-center px-[18mm] pb-[16mm] pt-[18mm] text-center">
          <div className="mt-[10mm] flex items-center gap-2"><SealMark size={22} /><span className="text-[11pt] font-semibold tracking-[0.08em]">KOREA DNA</span></div>
          <h1 className="mt-[16mm] text-[26pt] leading-tight tracking-[-0.01em]">{t('certTitle')}</h1>
          <p className="mt-[10mm] max-w-[120mm] text-[12pt] leading-relaxed text-fg-2">{t('certBody', { name: r.originalName })}</p>
          <p className="mt-[14mm] font-[family-name:var(--font-brush)] text-[120pt] leading-none text-ink" lang="ko">{first.fullHangul}</p>
          <p className="mt-[8mm] text-[30pt] leading-none tracking-[0.2em] text-fg-2" style={{ fontFamily: 'var(--font-hanja)' }} lang="ko-Hani">{first.fullHanja}</p>
          <p className="mt-[6mm] text-[14pt] tracking-[0.04em] text-fg-2" lang="en">{first.romanized}</p>
          <div className="mt-auto flex w-full items-end justify-between px-[8mm] pb-[10mm] text-start">
            <div className="text-[9.5pt] leading-relaxed text-fg-3">
              <p className="text-fg-2">{t('certDate', { date: issued })}</p>
              {r.birthDate && <p className="tnum">{r.birthDate}</p>}
              <p>{t('certNote')}</p>
            </div>
            <Seal name={first.fullHangul} size={104} className="-rotate-3" />
          </div>
        </div>
      </section>

      {/* 2. 소개·차례·말하기 */}
      <section>
        <h2 className="text-[22pt] leading-tight">{t('title')}</h2>
        <p className="mt-1 text-fg-3">{t('preparedFor', { name: r.originalName })}</p>
        <div className="mt-[10mm] grid grid-cols-[1fr_52mm] gap-[10mm]">
          <div>
            <p className="text-[11.5pt] leading-relaxed">{r.intro}</p>
            <h3 className="mt-[10mm] text-[14pt]">{t('tocUse')}</h3>
            <p className="mt-2 text-fg-2">{r.howToUse}</p>
          </div>
          <div>
            <p className="font-[family-name:var(--font-sans)] text-[9.5pt] font-medium">{t('contents')}</p>
            <ol className="mt-2 border-t border-line text-[9.5pt]">
              {[[t('tocCert'), 1], [t('tocUse'), 2], [t('tocNames'), 3]].map(([label, n]) => (
                <li key={label} className="flex justify-between border-b border-line py-[2.2mm]"><span>{label}</span><span className="tnum text-fg-3">{n}</span></li>
              ))}
            </ol>
            <div className="mt-[10mm] w-[30mm]" dangerouslySetInnerHTML={{ __html: qr }} />
            <p className="tnum mt-2 text-[8.5pt] leading-snug text-fg-3">{row.orderNo}</p>
          </div>
        </div>
        <div className="mt-[12mm] border-t border-line pt-3 text-[8.5pt] leading-relaxed text-fg-3">
          <p>{t('sourceLine')}</p>
          <p>{t('disclaimer')}</p>
        </div>
      </section>

      {/* 3~. 이름 10개: 이름 하나는 쪽 사이에서 나뉘지 않는다 */}
      <section className="print-section">
        <h2 className="mb-[6mm] text-[18pt] leading-tight">{t('tocNames')}</h2>
        <ol>
          {r.names.map((n) => (
            <li key={n.rank} className="print-keep grid grid-cols-[9mm_50mm_1fr_20mm] gap-x-[5mm] border-t border-line py-[6mm]">
              <span className="tnum font-[family-name:var(--font-display)] text-[13pt] text-fg-3">{n.rank}</span>
              <div>
                <p className="font-[family-name:var(--font-display)] text-[21pt] leading-tight" lang="ko">{n.fullHangul}</p>
                <p className="mt-1 text-[15pt] leading-tight text-fg-2" style={{ fontFamily: 'var(--font-hanja)' }} lang="ko-Hani">{n.fullHanja}</p>
                <p className="mt-1 text-[9.5pt] text-fg-2" lang="en">{n.romanized}</p>
              </div>
              <div>
                <p className="font-[family-name:var(--font-sans)] text-[8.5pt] font-medium text-fg-3">{t('whyTitle')}</p>
                <p className="mt-1">{n.reason}</p>
                <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 text-[9pt] text-fg-2">
                  {n.syllables.map((s) => (
                    <div key={s.hanja} className="contents">
                      <dt className="text-[12pt] leading-snug text-fg" style={{ fontFamily: 'var(--font-hanja)' }} lang="ko-Hani">{s.hanja}</dt>
                      <dd className="self-center" lang="en">{s.definition}</dd>
                    </div>
                  ))}
                </dl>
              </div>
              <Seal name={n.fullHangul} size={66} className="-rotate-2 justify-self-end" />
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
