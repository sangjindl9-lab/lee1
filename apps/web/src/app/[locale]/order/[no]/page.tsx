import { OrderError, env } from '@kdna/core';
import { Download } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Footer, Header } from '@/components/chrome';
import { EmailGate } from '@/components/email-gate';
import { NameExtras } from '@/components/name-extras';
import { LoveInvite, RefundRequest } from '@/components/order-actions';
import { OrderLive, ResendButton } from '@/components/order-live';
import { ReportView } from '@/components/report-view';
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
  const { order, phase, items } = view;
  const money = formatMoney(order.totalMinor, order.currency, locale);
  const svcPath = !order.serviceCode || order.serviceCode === 'kname' ? '/name' : `/s/${order.serviceCode}`;
  const svcName = (code: string) => t(`services.${code === 'kpalm' ? 'kface' : code}.name`);
  const labels = { tradition: t('rep.tag.tradition'), fact: t('rep.tag.fact'), fiction: t('rep.tag.fiction'), note: t('rep.tag.note'), source: t('rep.tag.source'), save: t('order.saveImage') };
  const heading = { awaiting: t('order.awaiting'), verifying: t('order.verifying'), failed: t('order.failed'), mismatch: t('order.mismatch'), expired: t('order.expired'), working: t('order.working'), waiting: t('order.waiting'), job_failed: t('order.jobFailed'), ready: t('order.ready'), refunded: t('order.refunded') }[phase];
  const paid = items.length > 0;
  const single = items.length === 1 ? items[0]! : null;
  const firstName = items.find((i) => i.kname)?.kname?.names[0];
  const lead = single?.kname?.intro ?? single?.report?.lead ?? null;
  const anyTest = items.some((i) => i.isTestDouble);
  const stateLabel = { waiting: t('order.itemWaiting'), working: t('order.itemWorking'), ready: t('order.itemReady'), failed: t('order.itemFailed'), refunded: t('order.itemRefunded') };

  return (
    <>
      <Header testMode={testMode} />
      <main id="main" className="wrap pb-24 pt-8 lg:pt-12" data-phase={phase}>
        <p className="tnum text-[13px] leading-5 text-fg-3">{t('order.title', { no: order.publicNo })}</p>

        {!paid && (
          <div className="mt-4 max-w-[600px]">
            <h1 className="text-[36px] leading-[1.12] tracking-[-0.02em]">{heading}</h1>
            <div className="mt-8">
              {phase === 'awaiting' && (<><p className="text-[15px] leading-6 text-fg-2">{t('order.awaitingBody')}</p><Link href={svcPath} className="btn btn-primary mt-6">{t('order.payNow')}</Link></>)}
              {phase === 'failed' && (<><p className="text-[15px] leading-6 text-fg-2">{t('order.failedBody')}</p><Link href={svcPath} className="btn btn-primary mt-6">{t('common.retry')}</Link></>)}
              {phase === 'mismatch' && <p className="text-[15px] leading-6 text-fg-2">{t('order.mismatchBody')}</p>}
              {phase === 'expired' && <Link href={svcPath} className="btn btn-primary">{t('common.retry')}</Link>}
              {phase === 'refunded' && <p className="text-[15px] leading-6 text-fg-2">{t('order.refundedBody')}</p>}
              {phase === 'verifying' && <OrderLive orderNo={order.publicNo} initialPhase={phase} initialSteps={view.steps} initialDelayed={view.delayed} initialSig={view.sig} />}
            </div>
          </div>
        )}

        {paid && (
          <>
            <div className="mt-4 grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-20">
              <div className="max-w-[600px]">
                <h1 className="text-[36px] leading-[1.12] tracking-[-0.02em] lg:text-[44px]">{phase === 'ready' && single?.report ? (t.has(`svc.${single.serviceCode}.title`) ? t(`svc.${single.serviceCode}.title`) : single.report.title) : heading}</h1>
                {phase === 'ready' && single?.report?.subject && <p className="mt-2 text-[17px] leading-7 text-fg-3">{single.report.subject}</p>}
                {phase === 'ready' && single?.report && <p className="mt-1 text-[14px] leading-5 text-fg-3">{svcName(single.serviceCode)}</p>}
                {phase === 'ready' && lead && <p className="mt-4 text-[17px] leading-7 text-fg-2">{lead}</p>}
                {phase === 'job_failed' && <p className="mt-4 text-[15px] leading-6 text-fg-2">{t('order.jobFailedBody')}</p>}
                {phase === 'refunded' && <p className="mt-4 text-[15px] leading-6 text-fg-2">{t('order.refundedBody')}</p>}
                {single && phase === 'ready' && (
                  <div className="mt-8 flex flex-wrap gap-3">
                    {single.pdfFileId && <a href={`/api/files/${single.pdfFileId}`} className="btn btn-primary" data-testid="download-pdf"><Download size={18} strokeWidth={1.5} aria-hidden="true" />{t('order.download')}</a>}
                    <ResendButton orderNo={order.publicNo} itemId={single.id} />
                  </div>
                )}
                <p className="tnum mt-6 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] leading-5 text-fg-3">
                  {phase !== 'ready' && <Seal name="결제" size={28} />}
                  <span>{phase !== 'ready' && <>{t('order.paid')} </>}{money}{order.paidAt && <>, {t('order.paidOn', { date: formatDate(order.paidAt, locale) })}</>}
                    {order.retainUntil && phase === 'ready' && <>, {t('order.keptUntil', { date: formatDate(order.retainUntil, locale) })}</>}</span>
                </p>
                {order.testOrder && <p className="mt-3 border-s-2 border-gold ps-3 text-[13px] leading-5 text-fg-2">{t('order.testOrder')}</p>}
                {anyTest && <p className="mt-3 border-s-2 border-gold ps-3 text-[13px] leading-5 text-fg-2">{t('order.testResult')}</p>}
                {order.status === 'REFUND_REQUESTED' && <p className="mt-3 border-s-2 border-seal ps-3 text-[13px] leading-5 text-fg-2" role="status">{t('order.refundPending')}</p>}
              </div>
              {phase === 'ready' && single?.report && (
                <div className="hidden items-end gap-6 lg:flex" aria-hidden="true">
                  <Seal name={t(`services.${single.serviceCode === 'kpalm' ? 'kface' : single.serviceCode}.ko`).split('·')[single.serviceCode === 'kpalm' ? 1 : 0]!} size={72} className="mb-3 -rotate-3" />
                  <span className="vertical select-none font-[family-name:var(--font-brush)] text-[128px] leading-none text-ink" lang="ko">{t(`services.${single.serviceCode === 'kpalm' ? 'kface' : single.serviceCode}.ko`).split('·')[single.serviceCode === 'kpalm' ? 1 : 0]}</span>
                </div>
              )}
              {firstName && <Scroll className="mx-auto" name={{ fullHangul: firstName.fullHangul, fullHanja: firstName.fullHanja, romanized: firstName.romanized }} label={t('home.scrollLabel', { hangul: firstName.fullHangul, hanja: firstName.fullHanja })} />}
            </div>

            {items.length > 1 && (
              <nav className="mt-12 max-w-[600px]" aria-label={t('order.items')}>
                <p className="text-[14px] leading-5 text-fg-3">{t('order.items')}</p>
                <ul className="mt-2 border-t border-line">
                  {items.map((i) => (
                    <li key={i.id} className="border-b border-line">
                      <a href={`#item-${i.id.slice(0, 8)}`} className="flex min-h-[44px] items-center justify-between gap-4 py-2 text-[15px] hover:bg-raised">
                        <span>{svcName(i.serviceCode)}</span>
                        <span className={`text-[13px] ${i.state === 'ready' ? 'text-jade' : i.state === 'failed' ? 'text-seal-deep' : 'text-fg-3'}`}>{stateLabel[i.state]}</span>
                      </a>
                    </li>
                  ))}
                </ul>
              </nav>
            )}

            {items.map((i) => (
              <section key={i.id} id={`item-${i.id.slice(0, 8)}`} className={items.length > 1 ? 'mt-20 scroll-mt-24 border-t border-line-strong pt-10' : 'mt-12'} data-item={i.serviceCode} data-state={i.state}>
                {items.length > 1 && (
                  <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
                    <div>
                      <p className="text-[14px] leading-5 text-fg-3">{svcName(i.serviceCode)}</p>
                      <h2 className="mt-1 text-[28px] leading-9">{i.report?.title ?? (i.kname ? t('order.names') : stateLabel[i.state])}</h2>
                    </div>
                    {i.state === 'ready' && (
                      <div className="flex flex-wrap gap-3">
                        {i.pdfFileId && <a href={`/api/files/${i.pdfFileId}`} className="btn btn-quiet"><Download size={18} strokeWidth={1.5} aria-hidden="true" />{t('order.download')}</a>}
                      </div>
                    )}
                  </div>
                )}
                {i.state === 'working' && (
                  <div className="max-w-[600px]"><OrderLive orderNo={order.publicNo} initialPhase="working" initialSteps={i.steps} initialDelayed={view.delayed} initialSig={view.sig} generic={i.serviceCode !== 'kname'} /></div>
                )}
                {i.state === 'waiting' && (i.needsPartner ? (
                  <div><h3 className="text-[22px] leading-7">{t('svc.common.inviteTitle')}</h3><div className="mt-3"><LoveInvite entitlementId={i.id} /></div></div>
                ) : (
                  <div className="max-w-[600px]"><p className="text-[15px] leading-6 text-fg-2">{t('svc.common.waitingBody')}</p><Link href={`/s/${i.serviceCode}?e=${i.id}`} className="btn btn-primary mt-4">{t('svc.common.addDetails')}</Link></div>
                ))}
                {i.state === 'failed' && <p className="max-w-[600px] text-[15px] leading-6 text-fg-2">{t('order.jobFailedBody')}</p>}
                {i.state === 'refunded' && <p className="max-w-[600px] text-[15px] leading-6 text-fg-2">{t('order.refundedBody')}</p>}
                {i.state === 'ready' && i.kname && <KNameResult result={i.kname} t={t} />}
                {i.state === 'ready' && i.report && (
                  <>
                    {items.length > 1 && <p className="mb-8 max-w-[640px] text-[17px] leading-7 text-fg-2">{i.report.lead}</p>}
                    <ReportView report={i.report} labels={labels} />
                    <p className="mt-10 max-w-[640px] text-[13px] leading-5 text-fg-3">{i.report.disclaimer}</p>
                  </>
                )}
              </section>
            ))}

            {/* 대기·진행 항목이 화면에 없더라도(예: 상대 입력 대기) 상태가 바뀌면 새로 그린다 */}
            {!items.some((i) => i.state === 'working') && items.some((i) => i.state === 'waiting') && <OrderLive quiet orderNo={order.publicNo} initialPhase={phase} initialSteps={[]} initialDelayed={false} initialSig={view.sig} />}

            {(order.status === 'PAID' || order.status === 'PARTIALLY_REFUNDED') && (
              <div className="mt-20 border-t border-line pt-6"><RefundRequest orderNo={order.publicNo} /></div>
            )}
          </>
        )}
      </main>
      <Footer />
    </>
  );
}

type T = Awaited<ReturnType<typeof getTranslations>>;
function KNameResult({ result, t }: { result: NonNullable<OrderView['items'][number]['kname']>; t: T }) {
  return (
    <div aria-labelledby="names-title">
      <h2 id="names-title" className="text-[28px] leading-9">{t('order.names')}</h2>
      <ol className="mt-8 border-t border-line" data-testid="names">
        {result.names.map((n) => (
          <li key={n.rank} className="grid gap-x-8 gap-y-4 border-b border-line py-8 md:grid-cols-[32px_minmax(200px,260px)_minmax(0,1fr)_auto]" data-name={n.fullHangul}>
            <span className="tnum font-[family-name:var(--font-display)] text-[20px] leading-10 text-fg-3" aria-label={`${t('order.rank')} ${n.rank}`}>{n.rank}</span>
            <div>
              <p className="font-[family-name:var(--font-display)] text-[32px] leading-10" lang="ko">{n.fullHangul}</p>
              <p className="mt-1 text-[22px] leading-8 text-fg-2" style={{ fontFamily: 'var(--font-hanja)' }} lang="ko-Hani">{n.fullHanja}</p>
              <p className="mt-1 text-[15px] leading-6 text-fg-2" lang="en">{n.romanized}</p>
              <NameExtras hangul={n.fullHangul} sealId={`seal-${n.rank}`} />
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
            <span id={`seal-${n.rank}`} className="justify-self-start md:justify-self-end"><Seal name={n.fullHangul} size={64} className="-rotate-2" /></span>
          </li>
        ))}
      </ol>
      <p className="mt-8 max-w-[640px] text-[15px] leading-6 text-fg-2">{result.howToUse}</p>
      <p className="mt-4 max-w-[640px] text-[13px] leading-5 text-fg-3">{t('report.sourceLine')} {t('report.disclaimer')}</p>
    </div>
  );
}
