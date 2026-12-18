import { canTestLocked, env, listCart, paymentProviders } from '@kdna/core';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { CartView } from '@/components/cart-view';
import { Footer, Header } from '@/components/chrome';
import { Link } from '@/i18n/navigation';
import { formatMoney } from '@/lib/format';
import { productLabel } from '@/lib/product-label';
import { readSession } from '@/lib/server';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false }, title: 'Cart — KOREA DNA' };

export default async function CartPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const session = await readSession();
  const lines = await listCart(session);
  // 지금 살 수 없게 된 상품(운영 잠금 등)은 목록에서 빼고 보여 준다. 결제할 때 서버가 다시 검사한다.
  const mode = env().APP_MODE;
  const buyable = lines.filter((l) => !l.product.lockReason || canTestLocked(l.product, mode));
  const currency = buyable[0]?.product.currency ?? 'USD';
  const anyLocked = buyable.some((l) => !!l.product.lockReason);
  const providers = buyable.length === 0 ? [] : [...paymentProviders().values()].filter((p) => p.merchantFor(currency) && (!anyLocked || p.isTestDouble)).map((p) => ({ id: p.id, isTest: p.isTestDouble }));
  const total = buyable.reduce((n, l) => n + l.product.amountMinor, 0);
  return (
    <>
      <Header testMode={mode !== 'production'} />
      <main id="main" className="wrap pb-24 pt-8 lg:pt-12">
        <h1 className="text-[36px] leading-[1.12] tracking-[-0.02em]">{t('cart.title')}</h1>
        {buyable.length === 0 ? (
          <div className="mt-8">
            <p className="text-[17px] leading-7 text-fg-2">{t('cart.empty')}</p>
            <Link href="/#services" className="btn btn-primary mt-6">{t('cart.browse')}</Link>
          </div>
        ) : (
          <CartView
            items={buyable.map((l) => ({ id: l.id, label: productLabel(t, l.product), price: formatMoney(l.product.amountMinor, l.product.currency, locale) }))}
            total={formatMoney(total, currency, locale)} chargeCurrency={currency} providers={providers}
          />
        )}
      </main>
      <Footer />
    </>
  );
}
