import { OrderError, env } from '@kdna/core';
import { Download } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Footer, Header } from '@/components/chrome';
import { EmailGate } from '@/components/email-gate';
import { OrderLive, ResendButton } from '@/components/order-live';
import { Scroll } from '@/components/scroll';
import { Seal } from '@/components/seal';
import { Link } from '@/i18n/navigation';
import { formatDate, formatMoney } from '@/lib/format';
import { loadOrderView, type OrderView } from '@/lib/order-view';
import { readSession } from '@/lib/server';

export const dynamic = 'force-dynamic';
// 주문·개인 결과는 인증 + noindex 를 함께 적용한다.
export const metadata: Metadata = { robots: { index: false, follow: false }, title: 'Order' };

export default async function OrderPage({ params }: { params: Promise<{ locale: string; no: string }> }) {
  const { locale, no } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const session = await readSession();
  let view: OrderView | null = null;
  try {
    view = await loadOrderView(decodeURIComponent(no), session, { sync: true });
  } catch (e) {
    if (!(e instanceof OrderError)) throw e;
  }
  const testMode = env().APP_MODE !== 'production';
  if (!view) {
    return (
      <>
        <Header testMode={testMode} />
        <main id="main" className="wrap py-16">
          {session ? <p className="mx-auto max-w-[480px] text-center text-[17px] leading-7 text-fg-2">{t('order.notFound')}</p> : <EmailGate title={t('order.signIn')} />}
        </main>
        <Footer />
      </>
    );
  }
  const { order, phase, result } = view;
  const money = formatMoney(order.totalMinor, order.currency, locale);
  const heading = { awaiting: t('order.awaiting'), verifying: t('order.verifying'), failed: t('order.failed'), mismatch: t('order.mismatch'), expired: t('order.expired'), working: t('order.working'), job_failed: t('order.jobFailed'), ready: t('order.ready') }[phase];
  const first = result?.names[0];

  return (
    <>
      <Header testMode={testMode} />
      <main id="main" className="wrap pb-24 pt-8 lg:pt-12" data-phase={phase}>
        <p className="tnum text-[13px] leading-5 text-fg-3">{t('order.title', { no: order.publicNo })}</p>

        {phase !== 'ready' && (
          <div className="mt-4 max-w-[600px]">
            <h1 className="text-[36px] leading-[1.12] tracking-[-0.02em]">{heading}</h1>
            <div className="mt-8">
              {phase === 'awaiting' && (<><p className="text-[15px] leading-6 text-fg-2">{t('order.awaitingBody')}</p><Link href="/name" className="btn btn-primary mt-6">{t('order.payNow')}</Link></>)}
              {phase === 'failed' && (<><p className="text-[15px] leading-6 text-fg-2">{t('order.failedBody')}</p><Link href="/name" className="btn btn-primary mt-6">{t('common.retry')}</Link></>)}
              {phase === 'mismatch' && <p className="text-[15px] leading-6 text-fg-2">{t('order.mismatchBody')}</p>}
              {phase === 'expired' && <Link href="/name" className="btn btn-primary">{t('common.retry')}</Link>}
              {phase === 'job_failed' && <p className="text-[15px] leading-6 text-fg-2">{t('order.jobFailedBody')}</p>}
              {(phase === 'verifying' || phase === 'working') && (
                <>
                  {phase === 'working' && <p className="mb-6 flex items-center gap-3 text-[15px] leading-6"><Seal name="결제" size={28} />{t('order.paid')} <span className="tnum text-fg-3">{money}</span></p>}
                  <OrderLive orderNo={order.publicNo} initialPhase={phase} initialSteps={view.steps} initialDelayed={view.delayed} />
                </>
              )}
            </div>
          </div>
        )}

        {phase === 'ready' && result && first && (
          <>
            <div className="mt-4 grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-20">
              <div className="max-w-[600px]">
                <h1 className="text-[36px] leading-[1.12] tracking-[-0.02em] lg:text-[44px]">{t('order.ready')}</h1>
                <p className="mt-4 text-[17px] leading-7 text-fg-2">{result.intro}</p>
                <div className="mt-8 flex flex-wrap gap-3">
                  {view.pdfFileId && <a href={`/api/files/${view.pdfFileId}`} className="btn btn-primary" data-testid="download-pdf"><Download size={18} strokeWidth={1.5} aria-hidden="true" />{t('order.download')}</a>}
                  <ResendButton orderNo={order.publicNo} />
                </div>
                <p className="tnum mt-6 text-[13px] leading-5 text-fg-3">
                  {money}, {order.paidAt && t('order.paidOn', { date: formatDate(order.paidAt, locale) })}
                  {order.retainUntil && <>, {t('order.keptUntil', { date: formatDate(order.retainUntil, locale) })}</>}
                </p>
                {view.isTestDouble && <p className="mt-3 border-s-2 border-gold ps-3 text-[13px] leading-5 text-fg-2">{t('order.testResult')}</p>}
              </div>
              <Scroll className="mx-auto" name={{ fullHangul: first.fullHangul, fullHanja: first.fullHanja, romanized: first.romanized }} label={t('home.scrollLabel', { hangul: first.fullHangul, hanja: first.fullHanja })} />
            </div>

            <section className="mt-20" aria-labelledby="names-title">
              <h2 id="names-title" className="text-[28px] leading-9">{t('order.names')}</h2>
              <ol className="mt-8 border-t border-line" data-testid="names">
                {result.names.map((n) => (
                  <li key={n.rank} className="grid gap-x-8 gap-y-4 border-b border-line py-8 md:grid-cols-[32px_minmax(200px,260px)_minmax(0,1fr)_auto]" data-name={n.fullHangul}>
                    <span className="tnum font-[family-name:var(--font-display)] text-[20px] leading-10 text-fg-3" aria-label={`${t('order.rank')} ${n.rank}`}>{n.rank}</span>
                    <div>
                      <p className="font-[family-name:var(--font-display)] text-[32px] leading-10" lang="ko">{n.fullHangul}</p>
                      <p className="mt-1 text-[22px] leading-8 text-fg-2" style={{ fontFamily: 'var(--font-hanja)' }} lang="ko-Hani">{n.fullHanja}</p>
                      <p className="mt-1 text-[15px] leading-6 text-fg-2" lang="en">{n.romanized}</p>
                    </div>
                    <div className="max-w-[560px]">
                      <p className="text-[15px] leading-6">{n.reason}</p>
                      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[14px] leading-6 text-fg-2">
                        {n.syllables.map((s) => (
                          <div key={s.hanja} className="contents">
                            <dt style={{ fontFamily: 'var(--font-hanja)' }} className="text-[18px] text-fg" lang="ko-Hani">{s.hanja}</dt>
                            <dd lang="en">{s.definition}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                    <Seal name={n.fullHangul} size={64} className="-rotate-2 justify-self-start md:justify-self-end" />
                  </li>
                ))}
              </ol>
              <p className="mt-8 max-w-[640px] text-[15px] leading-6 text-fg-2">{result.howToUse}</p>
              <p className="mt-4 max-w-[640px] text-[13px] leading-5 text-fg-3">{t('report.sourceLine')} {t('report.disclaimer')}</p>
            </section>
          </>
        )}
      </main>
      <Footer />
    </>
  );
}
