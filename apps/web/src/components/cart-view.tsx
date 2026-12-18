'use client';

import { Trash2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRouter } from '@/i18n/navigation';

type Item = { id: string; label: string; price: string };

export function CartView({ items, total, chargeCurrency, providers }: { items: Item[]; total: string; chargeCurrency: string; providers: { id: string; isTest: boolean }[] }) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const provider = providers[0];
  async function post(url: string, body: unknown, method = 'POST') {
    const res = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: string };
    if (!res.ok) throw new Error(json.error ?? 'generic');
    return json;
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError(null);
    try { await fn(); } catch (e) {
      const code = (e as Error).message;
      setError(code === 'consents' ? t('errors.consents') : t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic'));
    } finally { setBusy(false); }
  }
  const remove = (id: string) => run(async () => { await post('/api/cart', { id }, 'DELETE'); router.refresh(); });
  const pay = () => run(async () => {
    if (!terms || !privacy) throw new Error('consents');
    const { orderNo } = (await post('/api/cart/checkout', { locale, consents: { terms, privacy } })) as { orderNo: string };
    const { start } = (await post(`/api/orders/${orderNo}/pay`, { provider: provider!.id })) as { start: { kind: string; url: string } };
    // 결제 화면으로 이동한다. 돌아온 뒤의 결과는 서버가 결제사에 직접 확인한다.
    if (start.kind === 'redirect' || start.kind === 'paypal_approve') window.location.assign(start.url);
    else throw new Error('generic');
  });
  return (
    <div className="mt-8 max-w-[640px]">
      <ul className="border-t border-line">
        {items.map((i) => (
          <li key={i.id} className="flex min-h-[64px] items-center justify-between gap-4 border-b border-line py-3">
            <span className="text-[17px] leading-7">{i.label}</span>
            <span className="flex items-center gap-4">
              <span className="tnum">{i.price}</span>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => remove(i.id)} disabled={busy} aria-label={`${t('cart.remove')}: ${i.label}`}><Trash2 size={16} strokeWidth={1.5} aria-hidden="true" />{t('cart.remove')}</button>
            </span>
          </li>
        ))}
      </ul>
      <dl className="mt-4 grid grid-cols-[1fr_auto] gap-x-6 gap-y-2 text-[15px] leading-6">
        <dt className="text-fg-2">{t('checkout.currency')}</dt><dd className="text-end">{chargeCurrency}</dd>
        <dt className="text-fg-2">{t('checkout.tax')}</dt><dd className="text-end">{t('checkout.taxNone')}</dd>
        <dt className="font-medium">{t('cart.total')}</dt><dd className="tnum text-end text-[20px] font-medium">{total}</dd>
      </dl>
      <p className="mt-4 text-[13px] leading-5 text-fg-3">{t('cart.note')}</p>
      <div className="mt-6 grid gap-3">
        {([['terms', terms, setTerms, t('checkout.consentTerms')], ['privacy', privacy, setPrivacy, t('checkout.consentPrivacy')]] as const).map(([key, val, setter, label]) => (
          <label key={key} className="flex cursor-pointer items-start gap-3 text-[14px] leading-5">
            <input type="checkbox" checked={val} onChange={(e) => setter(e.target.checked)} className="mt-[2px] h-4 w-4 shrink-0 accent-[var(--color-seal)]" />
            <span>{label}</span>
          </label>
        ))}
      </div>
      {error && <p className="mt-6 text-[14px] leading-5 text-seal-deep" role="alert">{error}</p>}
      <button type="button" className="btn btn-primary mt-8" onClick={pay} disabled={busy || !provider}>{busy ? t('checkout.paying') : t('cart.checkout', { price: total })}</button>
      <p className="mt-4 text-[13px] leading-5 text-fg-3">{!provider ? t('checkout.noProvider') : provider.isTest ? t('checkout.testProvider') : t('checkout.secureNote')}</p>
    </div>
  );
}
