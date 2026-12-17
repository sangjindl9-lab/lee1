import { hasLocale } from 'next-intl';
import { getRequestConfig } from 'next-intl/server';
import { routing } from './routing';

type Tree = { [k: string]: string | Tree };
function merge(base: Tree, over: Tree): Tree {
  const out: Tree = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const b = out[k];
    out[k] = typeof v === 'object' && typeof b === 'object' ? merge(b, v) : v;
  }
  return out;
}

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = hasLocale(routing.locales, requested) ? requested : routing.defaultLocale;
  const en = (await import('@kdna/i18n/messages/en.json')).default as Tree;
  const own = locale === 'en' ? {} : ((await import(`../../../../packages/i18n/messages/${locale}.json`)).default as Tree);
  // 아직 번역되지 않은 키는 영어로 보인다(누락은 pnpm i18n:check 가 보고한다).
  return { locale, messages: merge(en, own), timeZone: 'UTC' };
});
