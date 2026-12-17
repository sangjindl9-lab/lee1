import { DEFAULT_LOCALE, LOCALES } from '@kdna/i18n/locales';
import { defineRouting } from 'next-intl/routing';

// URL 의 언어와 사용자가 고른 언어(쿠키)를 존중하고, 처음 방문할 때만 브라우저 언어를 참고한다.
export const routing = defineRouting({
  locales: LOCALES,
  defaultLocale: DEFAULT_LOCALE,
  localePrefix: 'always',
  localeDetection: true,
  localeCookie: { name: 'kdna_locale', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' },
});
