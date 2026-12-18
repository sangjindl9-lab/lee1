import { env, listMyOrders } from '@kdna/core';
import { Download, ShoppingBag } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { DeleteMyData } from '@/components/account-actions';
import { LoginForm, LogoutButton } from '@/components/auth-forms';
import { Footer, Header } from '@/components/chrome';
import { Link } from '@/i18n/navigation';
import { formatDate, formatMoney } from '@/lib/format';
import { productLabel } from '@/lib/product-label';
import { googleEnabled } from '@/lib/google';
import { readSession } from '@/lib/server';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false }, title: 'My page — KOREA DNA' };

export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const session = await readSession();
  const orders = session ? await listMyOrders(session) : [];
  const statusLabel = (s: string) => s === 'PENDING_PAYMENT' ? t('order.awaiting') : s === 'REFUNDED' ? t('order.itemRefunded') : s === 'EXPIRED' || s === 'CANCELED' ? t('order.expired') : t('order.paid');
  return (
    <>
      <Header testMode={env().APP_MODE !== 'production'} />
      <main id="main" className="wrap pb-24 pt-8 lg:pt-12">
        {!session ? <LoginForm next="/account" google={googleEnabled()} /> : (
          <div className="max-w-[720px]">
            <p className="text-[14px] leading-5 text-fg-3">{session.email}</p>
            <h1 className="mt-2 text-[36px] leading-[1.12] tracking-[-0.02em]">{t('member.mypage')}</h1>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              <Link href="/cart" className="btn btn-quiet"><ShoppingBag size={18} strokeWidth={1.5} aria-hidden="true" />{t('cart.title')}</Link>
              <Link href="/dreams" className="btn btn-quiet">{t('dreams.title')}</Link>
              {session.userId ? <LogoutButton /> : <Link href="/signup" className="btn btn-quiet">{t('member.signup')}</Link>}
            </div>

            <section className="mt-12" aria-labelledby="acc-orders">
              <h2 id="acc-orders" className="text-[22px] leading-7">{t('member.purchases')}</h2>
              {orders.length === 0 ? (
                <div className="mt-4"><p className="text-[15px] leading-6 text-fg-2">{t('member.noPurchases')}</p><Link href="/#services" className="btn btn-primary mt-6">{t('cart.browse')}</Link></div>
              ) : (
                <ul className="mt-4 border-t border-line">
                  {orders.map((o) => (
                    <li key={o.id} className="border-b border-line">
                      <Link href={`/order/${o.publicNo}`} className="grid min-h-[72px] grid-cols-[minmax(0,1fr)_auto] items-center gap-4 py-3 hover:bg-raised">
                        <span className="min-w-0">
                          <span className="block truncate text-[17px] leading-7">{o.items.map((i) => productLabel(t, { productId: i.productId, kind: i.kind, serviceCode: i.serviceCode })).join(', ')}</span>
                          <span className="tnum text-[13px] leading-5 text-fg-3">{o.publicNo} · {formatDate(o.createdAt, locale)}</span>
                        </span>
                        <span className="text-end">
                          <span className="tnum block">{formatMoney(o.totalMinor, o.currency, locale)}</span>
                          <span className="text-[13px] leading-5 text-fg-2">{statusLabel(o.status)}</span>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="mt-12 border-t border-line pt-8">
              <h2 className="text-[22px] leading-7">{t('account.exportTitle')}</h2>
              <p className="mt-2 text-[15px] leading-6 text-fg-2">{t('account.exportBody')}</p>
              <a href="/api/account" className="btn btn-quiet mt-4"><Download size={18} strokeWidth={1.5} aria-hidden="true" />{t('account.export')}</a>
            </section>
            <section className="mt-12 border-t border-line pt-8">
              <h2 className="text-[22px] leading-7">{t('account.deleteTitle')}</h2>
              <p className="mt-2 text-[15px] leading-6 text-fg-2">{t('account.deleteBody')}</p>
              <DeleteMyData />
            </section>
          </div>
        )}
      </main>
      <Footer />
    </>
  );
}
