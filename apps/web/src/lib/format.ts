const ZERO_DECIMAL = new Set(['KRW', 'JPY']);

export function formatMoney(minor: number, currency: string, locale: string): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(ZERO_DECIMAL.has(currency) ? minor : minor / 100);
}
export function formatDate(d: Date | string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(typeof d === 'string' ? new Date(d) : d);
}
