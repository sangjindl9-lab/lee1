import { env, getOrderForSession, paymentProviders } from '@kdna/core';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Wordmark } from '@/components/chrome';
import { TestPayButtons } from '@/components/test-pay-buttons';
import { formatMoney } from '@/lib/format';
import { readSession } from '@/lib/server';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false } };

/** 결제사를 대신하는 로컬 테스트 화면. 운영 모드에는 모의 결제사가 등록되지 않으므로 이 화면도 없다. */
export default async function TestPaymentPage({ params }: { params: Promise<{ locale: string; no: string }> }) {
  const { locale, no } = await params;
  setRequestLocale(locale);
  if (env().APP_MODE === 'production' || !paymentProviders().has('mock')) notFound();
  const t = await getTranslations('testpay');
  let order;
  try { order = await getOrderForSession(decodeURIComponent(no), await readSession()); } catch { notFound(); }
  return (
    <main id="main" className="flex min-h-screen items-center justify-center bg-raised px-6 py-16">
      <div className="w-full max-w-[440px]">
        <div className="card overflow-hidden">
          <p className="bg-ink px-6 py-3 text-[13px] font-medium leading-5 text-night">{t('title')}</p>
          <div className="p-6">
            <Wordmark />
            <p className="mt-4 text-[14px] leading-5 text-fg-2">{t('notice')}</p>
            <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 border-y border-line py-4 text-[15px]">
              <dt className="text-fg-3">{t('order')}</dt><dd className="tnum text-end">{order.publicNo}</dd>
              <dt className="text-fg-3">{t('amount')}</dt><dd className="tnum text-end text-[20px] font-medium">{formatMoney(order.totalMinor, order.currency, locale)}</dd>
            </dl>
            <TestPayButtons orderNo={order.publicNo} labels={{ approve: t('approve'), decline: t('decline'), cancel: t('cancel') }} />
          </div>
        </div>
      </div>
    </main>
  );
}
