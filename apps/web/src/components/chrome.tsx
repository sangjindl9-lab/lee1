import { cartCount } from '@kdna/core';
import { ShoppingBag, UserRound } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import { readSession } from '@/lib/server';
import { Link } from '@/i18n/navigation';
import { LocaleSwitcher } from './locale-switcher';
import { SealMark } from './seal';

export function Wordmark({ night = false }: { night?: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      <SealMark />
      <span className={`text-[16px] font-semibold tracking-[0.06em] ${night ? 'text-night' : 'text-fg'}`}>KOREA DNA</span>
    </span>
  );
}

export async function Header({ night = false, testMode }: { night?: boolean; testMode: boolean }) {
  const t = await getTranslations();
  const session = await readSession().catch(() => null);
  const inCart = session ? await cartCount(session).catch(() => 0) : 0;
  const link = night ? 'text-night-2 hover:text-night' : 'text-fg-2 hover:text-fg';
  const nav = [
    { href: '/#services', label: t('nav.services') },
    { href: '/#pricing', label: t('nav.pricing') },
    { href: '/#how', label: t('nav.how') },
    { href: '/#faq', label: t('nav.faq') },
  ];
  return (
    <div className={night ? 'on-night' : ''}>
      {testMode && (
        <p className="bg-ink-deep px-4 py-2 text-center text-[12px] leading-4 text-night-2" role="status">{t('common.testBanner')}</p>
      )}
      <header className="wrap flex h-16 items-center justify-between gap-4">
        <Link href="/" aria-label={t('common.brand')} className="shrink-0 whitespace-nowrap"><Wordmark night={night} /></Link>
        <nav className="hidden items-center gap-8 md:flex" aria-label={t('common.menu')}>
          {nav.map((n) => (
            <Link key={n.href} href={n.href} className={`text-[14px] transition-colors ${link}`}>{n.label}</Link>
          ))}
        </nav>
        <div className="flex min-w-0 items-center gap-1 sm:gap-3">
          <Link href="/cart" className={`relative inline-flex h-10 w-10 items-center justify-center transition-colors ${link}`} aria-label={inCart ? `${t('cart.title')} (${inCart})` : t('cart.title')}>
            <ShoppingBag size={20} strokeWidth={1.5} aria-hidden="true" />
            {inCart > 0 && <span className="tnum absolute end-0 top-0 inline-flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-seal px-1 text-[11px] font-medium leading-none text-white">{inCart}</span>}
          </Link>
          <Link href={session ? '/account' : '/login'} className={`inline-flex h-10 items-center gap-2 whitespace-nowrap text-[14px] transition-colors ${link}`} aria-label={session ? t('member.mypage') : t('member.login')}>
            <UserRound size={20} strokeWidth={1.5} aria-hidden="true" className="sm:hidden" />
            <span className="hidden sm:inline">{session ? t('member.mypage') : t('member.login')}</span>
          </Link>
          {!session && <Link href="/signup" className={`hidden whitespace-nowrap text-[14px] transition-colors md:inline ${link}`}>{t('member.signup')}</Link>}
          <LocaleSwitcher night={night} label={t('common.language')} />
        </div>
      </header>
    </div>
  );
}

export async function Footer() {
  const t = await getTranslations();
  return (
    <footer className="on-night bg-ink text-night-2">
      <div className="wrap grid gap-8 py-12 md:grid-cols-[1fr_auto] md:items-end">
        <div className="max-w-[560px]">
          <Wordmark night />
          <p className="mt-4 font-[family-name:var(--font-display)] text-[20px] leading-7 text-night">{t('common.tagline')}</p>
          <p className="mt-4 text-[13px] leading-5 text-night-3">{t('footer.dna')}</p>
          <p className="mt-2 text-[13px] leading-5 text-night-3">{t('feedback.notice')}</p>
        </div>
        <nav className="flex flex-wrap gap-x-6 gap-y-2 text-[14px]">
          <Link href="/legal/privacy" className="hover:text-night">{t('footer.privacy')}</Link>
          <Link href="/legal/terms" className="hover:text-night">{t('footer.terms')}</Link>
          <Link href="/orders" className="hover:text-night">{t('nav.orders')}</Link>
          <Link href="/account" className="hover:text-night">{t('nav.account')}</Link>
          <Link href="/feedback" className="hover:text-night">{t('feedback.link')}</Link>
        </nav>
      </div>
    </footer>
  );
}
