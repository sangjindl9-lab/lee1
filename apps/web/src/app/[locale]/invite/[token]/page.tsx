import { env, peekLoveInvite } from '@kdna/core';
import { SPECS } from '@kdna/engines/services';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Footer, Header } from '@/components/chrome';
import { PartnerForm } from '@/components/partner-form';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: 'no-referrer' };

/** 궁합 초대: 상대가 직접 동의하고 입력한다. 초대한 사람의 정보는 이 화면에 나오지 않는다. */
export default async function InvitePage({ params }: { params: Promise<{ locale: string; token: string }> }) {
  const { locale, token } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const invite = await peekLoveInvite(token);
  return (
    <>
      <Header testMode={env().APP_MODE !== 'production'} />
      <main id="main" className="wrap pb-24 pt-8 lg:pt-12">
        <div className="max-w-[600px]">
          {invite ? (
            <>
              <p className="text-[14px] leading-5 text-fg-3">{t('services.klove.name')}</p>
              <h1 className="mt-2 text-[36px] leading-[1.12] tracking-[-0.02em]">{t('svc.common.partnerTitle')}</h1>
              <p className="mt-4 text-[17px] leading-7 text-fg-2">{t('svc.common.partnerLead')}</p>
              <div className="mt-10"><PartnerForm token={token} fields={SPECS.klove.fields.filter((f) => f.name !== 'relation')} /></div>
            </>
          ) : (
            <h1 className="text-[28px] leading-9">{t('svc.common.partnerInvalid')}</h1>
          )}
        </div>
      </main>
      <Footer />
    </>
  );
}
