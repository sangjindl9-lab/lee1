import { env } from '@kdna/core';
import type { Metadata } from 'next';
import { setRequestLocale } from 'next-intl/server';
import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/auth-forms';
import { Footer, Header } from '@/components/chrome';
import { googleEnabled } from '@/lib/google';
import { readSession } from '@/lib/server';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { robots: { index: false, follow: false }, title: 'Log in — KOREA DNA' };

export default async function Page({ params, searchParams }: { params: Promise<{ locale: string }>; searchParams: Promise<{ next?: string; reset?: string; google?: string }> }) {
  const { locale } = await params;
  const { next, reset, google } = await searchParams;
  setRequestLocale(locale);
  const session = await readSession();
  if (session?.userId && !reset) redirect(`/${locale}/account`);
  return (
    <>
      <Header testMode={env().APP_MODE !== 'production'} />
      <main id="main" className="wrap py-12 lg:py-16">
        <LoginForm next={next} google={googleEnabled()} googleFailed={google === "failed"} />
      </main>
      <Footer />
    </>
  );
}
