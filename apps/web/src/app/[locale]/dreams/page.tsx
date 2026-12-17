import { dreamMonth, env, listDreamEntries } from '@kdna/core';
import { DREAM_SYMBOLS } from '@kdna/engines/services';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Footer, Header } from '@/components/chrome';
import { DeleteDream, DreamEntryForm } from '@/components/dream-diary';
import { EmailGate } from '@/components/email-gate';
import { Link } from '@/i18n/navigation';
import { formatDate } from '@/lib/format';
import { readSession } from '@/lib/server';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false }, title: 'Dream diary' };

/** 꿈 일기와 이달의 반복 상징. 본인만 열 수 있다. 집계는 저장된 기록을 세는 것이며 언어 모델을 쓰지 않는다. */
export default async function DreamsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const session = await readSession();
  const today = new Date().toISOString().slice(0, 10);
  const name = (id: string) => { const s = DREAM_SYMBOLS.find((x) => x.id === id); return s ? (locale === 'ko' ? s.name.ko : s.name.en) : id; };
  const entries = session ? await listDreamEntries(session) : [];
  const month = session ? await dreamMonth(session, today.slice(0, 7)) : null;
  return (
    <>
      <Header testMode={env().APP_MODE !== 'production'} />
      <main id="main" className="wrap pb-24 pt-8 lg:pt-12">
        {!session ? <EmailGate title={t('dreams.signIn')} /> : (
          <div className="grid gap-x-20 gap-y-16 lg:grid-cols-[minmax(0,600px)_minmax(0,1fr)]">
            <div>
              <p className="text-[14px] leading-5 text-fg-3">{t('services.kdream.name')}</p>
              <h1 className="mt-2 text-[36px] leading-[1.12] tracking-[-0.02em]">{t('dreams.title')}</h1>
              <p className="mt-4 text-[17px] leading-7 text-fg-2">{t('dreams.lead')}</p>
              <div className="mt-10"><DreamEntryForm today={today} symbols={DREAM_SYMBOLS.map((s) => ({ id: s.id, label: locale === 'ko' ? s.name.ko : s.name.en }))} /></div>
            </div>
            <div>
              {month && (
                <section className="card p-6" aria-labelledby="month-title">
                  <div className="flex items-baseline justify-between gap-4">
                    <h2 id="month-title" className="text-[20px] leading-7">{t('dreams.month')}</h2>
                    <span className="tnum text-[14px] text-fg-3">{t('dreams.monthCount', { n: month.entries })}</span>
                  </div>
                  <p className="mt-4 text-[14px] leading-5 text-fg-3">{t('dreams.recurring')}</p>
                  {month.recurring.length === 0 ? <p className="mt-1 text-[15px] leading-6 text-fg-2">{t('dreams.noRecurring')}</p> : (
                    <ul className="mt-2 grid gap-2">
                      {month.ranked.filter(([, n]) => n >= 2).map(([id, n]) => (
                        <li key={id} className="grid grid-cols-[minmax(96px,auto)_1fr_auto] items-center gap-3 text-[14px]">
                          <span>{name(id)}</span>
                          <span className="block h-3 overflow-hidden rounded-[3px] bg-raised"><span className="block h-full bg-ink" style={{ width: `${Math.round((n / Math.max(month.entries, 1)) * 100)}%` }} /></span>
                          <span className="tnum w-6 text-end">{n}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              )}
              {entries.length === 0 ? <p className="mt-8 text-[15px] leading-6 text-fg-2">{t('dreams.empty')}</p> : (
                <ul className="mt-8 border-t border-line">
                  {entries.map((e) => (
                    <li key={e.id} className="border-b border-line py-5">
                      <div className="flex items-baseline justify-between gap-4"><span className="tnum text-[14px] font-medium">{formatDate(new Date(`${e.dreamDate}T12:00:00Z`), locale)}</span><DeleteDream id={e.id} /></div>
                      <p className="mt-2 whitespace-pre-line text-[15px] leading-6">{e.body}</p>
                      {e.symbols.length > 0 && <p className="mt-2 text-[13px] leading-5 text-fg-3">{e.symbols.map(name).join(', ')}</p>}
                    </li>
                  ))}
                </ul>
              )}
              <Link href="/s/kdream" className="btn btn-quiet mt-8">{t('dreams.read')}</Link>
            </div>
          </div>
        )}
      </main>
      <Footer />
    </>
  );
}
