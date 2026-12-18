import { env } from '@kdna/core';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Footer, Header } from '@/components/chrome';
import { FeedbackForm } from '@/components/feedback-form';

export const dynamic = 'force-dynamic';
export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: `${t('feedback.title')} — KOREA DNA`, robots: { index: false, follow: true } };
}

export default async function FeedbackPage({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ from?: string }> }) {
  const { locale } = await params;
  const { from } = await searchParams;
  setRequestLocale(locale);
  const t = await getTranslations();
  return (
    <>
      <Header testMode={env().APP_MODE !== 'production'} />
      <main id="main" className="wrap pb-24 pt-8 lg:pt-12">
        <div className="max-w-[640px]">
          <h1 className="text-[36px] leading-[1.12] tracking-[-0.02em]">{t('feedback.title')}</h1>
          <p className="mt-4 text-[17px] leading-7 text-fg-2">{t('feedback.notice')}</p>
          <FeedbackForm from={from} />
        </div>
      </main>
      <Footer />
    </>
  );
}
