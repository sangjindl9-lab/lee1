// 지원 언어 16개. 언어·결제 통화·판매 국가·출생지 시간대는 서로 독립이다.
export const LOCALES = ['en', 'ko', 'ja', 'zh-CN', 'zh-TW', 'es', 'fr', 'de', 'pt-BR', 'id', 'th', 'vi', 'ar', 'it', 'hi', 'ru'] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';

export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English', ko: '한국어', ja: '日本語', 'zh-CN': '简体中文', 'zh-TW': '繁體中文', es: 'Español', fr: 'Français', de: 'Deutsch',
  'pt-BR': 'Português (Brasil)', id: 'Bahasa Indonesia', th: 'ไทย', vi: 'Tiếng Việt', ar: 'العربية', it: 'Italiano', hi: 'हिन्दी', ru: 'Русский',
};

export const RTL_LOCALES: readonly Locale[] = ['ar'];
export const isRtl = (locale: string): boolean => (RTL_LOCALES as readonly string[]).includes(locale);
export const isLocale = (v: string): v is Locale => (LOCALES as readonly string[]).includes(v);

/**
 * 번역 검수 상태. machine = 기계 번역(사람 검수 전), reviewed = 원어민 검수 완료.
 * 법률·결제 문구는 reviewed 가 되기 전까지 운영 판매 국가 검토표에서 미확인으로 둔다.
 */
export const TRANSLATION_STATUS: Record<Locale, 'source' | 'author' | 'machine'> = {
  en: 'source', ko: 'author', ja: 'machine', 'zh-CN': 'machine', 'zh-TW': 'machine', es: 'machine', fr: 'machine', de: 'machine',
  'pt-BR': 'machine', id: 'machine', th: 'machine', vi: 'machine', ar: 'machine', it: 'machine', hi: 'machine', ru: 'machine',
};
