import { env } from '@kdna/core';
import { TRANSLATION_STATUS, isLocale } from '@kdna/i18n/locales';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { Footer, Header } from '@/components/chrome';

export const dynamic = 'force-dynamic';
const DOCS = { privacy: 'p', terms: 't' } as const;

/** 개인정보 안내·약관. 법률 검수 전 초안임을 화면에 밝힌다(검수 상태는 @kdna/i18n 의 TRANSLATION_STATUS 와 판매 국가 검토표에서 관리). */
export default async function LegalPage({ params }: { params: Promise<{ locale: string; doc: string }> }) {
  const { locale, doc } = await params;
  if (!(doc in DOCS)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('legal');
  const k = DOCS[doc as keyof typeof DOCS];
  return (
    <>
      <Header testMode={env().APP_MODE !== 'production'} />
      <main id="main" className="wrap py-12 lg:py-16">
        <article className="max-w-[680px]">
          <h1 className="text-[36px] leading-[1.12] tracking-[-0.02em]">{t(`${doc}Title`)}</h1>
          <p className="mt-4 border-s-2 border-gold ps-3 text-[14px] leading-5 text-fg-2" data-review-status={isLocale(locale) ? TRANSLATION_STATUS[locale] : 'machine'}>{t('draftNote')}</p>
          {[1, 2, 3, 4, 5].map((n) => (
            <section key={n} className="mt-10">
              <h2 className="font-[family-name:var(--font-sans)] text-[17px] font-medium leading-6">{t(`${k}${n}h`)}</h2>
              <p className="mt-2 text-[15px] leading-7 text-fg-2">{t(`${k}${n}`)}</p>
            </section>
          ))}
        </article>
      </main>
      <Footer />
    </>
  );
}
