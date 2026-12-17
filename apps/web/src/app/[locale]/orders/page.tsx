import { env } from '@kdna/core';
import { db, desc, eq, or, t as tb } from '@kdna/db';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Footer, Header } from '@/components/chrome';
import { EmailGate } from '@/components/email-gate';
import { Link } from '@/i18n/navigation';
import { formatDate, formatMoney } from '@/lib/format';
import { readSession } from '@/lib/server';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false } };

/** 보관함: 이메일을 확인한 본인의 주문만 보인다. */
export default async function OrdersPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const session = await readSession();
  const orders = session
    ? await db().select().from(tb.orders).where(or(session.guestId ? eq(tb.orders.guestId, session.guestId) : undefined, session.userId ? eq(tb.orders.userId, session.userId) : undefined)).orderBy(desc(tb.orders.createdAt)).limit(50)
    : [];
  return (
    <>
      <Header testMode={env().APP_MODE !== 'production'} />
      <main id="main" className="wrap py-12 lg:py-16">
        {!session ? <EmailGate title={t('order.signIn')} /> : (
          <div className="max-w-[720px]">
            <h1 className="text-[36px] leading-[1.12] tracking-[-0.02em]">{t('nav.orders')}</h1>
            {orders.length === 0 ? (
              <div className="mt-8"><p className="text-[15px] leading-6 text-fg-2">{t('order.notFound')}</p><Link href="/name" className="btn btn-primary mt-6">{t('home.cta')}</Link></div>
            ) : (
              <ul className="mt-8 border-t border-line">
                {orders.map((o) => (
                  <li key={o.id} className="border-b border-line">
                    <Link href={`/order/${o.publicNo}`} className="flex min-h-[64px] items-center justify-between gap-4 py-3 hover:bg-raised">
                      <span><span className="tnum block font-medium">{o.publicNo}</span><span className="text-[13px] text-fg-3">{formatDate(o.createdAt, locale)}</span></span>
                      <span className="tnum text-end">{formatMoney(o.totalMinor, o.currency, locale)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </main>
      <Footer />
    </>
  );
}
