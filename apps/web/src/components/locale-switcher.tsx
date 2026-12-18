'use client';

import { LOCALES, LOCALE_NAMES, type Locale } from '@kdna/i18n/locales';
import { Globe } from 'lucide-react';
import { useLocale } from 'next-intl';
import { useTransition } from 'react';
import { usePathname, useRouter } from '@/i18n/navigation';

/** 언어 선택. 고른 언어는 쿠키에 남아 다음 방문에도 유지된다(브라우저 언어는 첫 방문에만 참고). */
export function LocaleSwitcher({ night, label }: { night: boolean; label: string }) {
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const [pending, start] = useTransition();
  return (
    <label className={`relative inline-flex h-9 items-center gap-2 rounded-[8px] border px-2 text-[14px] ${night ? 'border-line-night text-night' : 'border-line-strong text-fg'} ${pending ? 'opacity-60' : ''}`}>
      <Globe size={16} strokeWidth={1.5} aria-hidden="true" />
      <span className="sr-only">{label}</span>
      <select
        className="max-w-[92px] cursor-pointer appearance-none truncate bg-transparent pe-1 outline-none sm:max-w-none [&>option]:text-fg"
        value={locale}
        onChange={(e) => start(() => router.replace(pathname, { locale: e.target.value as Locale }))}
      >
        {LOCALES.map((l) => <option key={l} value={l} lang={l}>{LOCALE_NAMES[l]}</option>)}
      </select>
    </label>
  );
}
