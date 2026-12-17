import { env } from '@kdna/core';
import { Download } from 'lucide-react';
import type { Metadata } from 'next';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { DeleteMyData } from '@/components/account-actions';
import { Footer, Header } from '@/components/chrome';
import { EmailGate } from '@/components/email-gate';
import { Link } from '@/i18n/navigation';
import { readSession } from '@/lib/server';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false }, title: 'My data' };

export default async function AccountPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const session = await readSession();
  return (
    <>
      <Header testMode={env().APP_MODE !== 'production'} />
      <main id="main" className="wrap pb-24 pt-8 lg:pt-12">
        {!session ? <EmailGate title={t('account.signIn')} /> : (
          <div className="max-w-[600px]">
            <p className="text-[14px] leading-5 text-fg-3">{session.email}</p>
            <h1 className="mt-2 text-[36px] leading-[1.12] tracking-[-0.02em]">{t('account.title')}</h1>
            <p className="mt-4 text-[17px] leading-7 text-fg-2">{t('account.lead')}</p>
            <div className="mt-8 flex flex-wrap gap-x-6 gap-y-2 text-[15px]">
              <Link href="/orders" className="underline decoration-line-strong underline-offset-4">{t('nav.orders')}</Link>
              <Link href="/dreams" className="underline decoration-line-strong underline-offset-4">{t('dreams.title')}</Link>
            </div>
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
