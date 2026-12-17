import { env, getProduct, paymentProviders } from '@kdna/core';
import { SURNAMES, generateNames } from '@kdna/engines/kname';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Footer, Header } from '@/components/chrome';
import { NameFlow } from '@/components/name-flow';
import { formatMoney } from '@/lib/format';
import { readSession } from '@/lib/server';

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const t = await getTranslations({ locale: (await params).locale, namespace: 'kname' });
  return { title: t('metaTitle') };
}

export default async function NamePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const product = (await getProduct('kname'))!;
  const session = await readSession();
  const example = generateNames({ originalName: 'Emma Wilson', themes: ['wisdom', 'light'] }).candidates[0]!;
  // 이 통화로 결제할 수 있는(가맹점 계약이 있는) 공급자만 보여준다. 상품이 잠겨 있으면 결제수단도 없다.
  const providers = product.lockReason ? [] : [...paymentProviders().values()].filter((p) => p.merchantFor(product.currency)).map((p) => ({ id: p.id, isTest: p.isTestDouble }));
  return (
    <>
      <Header testMode={env().APP_MODE !== 'production'} />
      <main id="main" className="wrap pb-24 pt-8 lg:pt-12">
        <NameFlow
          price={formatMoney(product.amountMinor, product.currency, locale)} chargeCurrency={product.currency}
          retainDays={Number(product.spec.retainDays ?? 365)} providers={providers}
          surnames={SURNAMES.slice(0, 40).map((s) => ({ hangul: s.hangul, common: s.common }))}
          example={{ fullHangul: example.fullHangul, fullHanja: example.fullHanja, romanized: example.romanized }}
          signedInEmail={session?.email ?? null}
        />
      </main>
      <Footer />
    </>
  );
}
