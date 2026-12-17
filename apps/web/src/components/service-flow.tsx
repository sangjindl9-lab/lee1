'use client';

import type { Report } from '@kdna/core';
import { TIME_ZONES, type Field, type ServiceSpec } from '@kdna/engines/specs';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';
import { Checkout, type CheckoutProps } from './name-flow';
import { ReportView, type ReportLabels } from './report-view';

type Values = Record<string, unknown>;
type Product = { id: string; tier: string; price: string; retainDays: number };
type Props = {
  spec: ServiceSpec; products: Product[]; optionLabels: Record<string, Record<string, string>>; labels: ReportLabels;
  serviceName: string; lockedTest: boolean; entitlementId?: string;
} & Pick<CheckoutProps, 'chargeCurrency' | 'providers' | 'signedInEmail'>;

/** 서비스 공통 흐름: 입력 → 검증 → (무료 미리보기) → 유료 구성·보관기간 확인 → 결제. 입력은 이 탭에만 보존하고 주소에 넣지 않는다. */
export function ServiceFlow(p: Props) {
  const t = useTranslations();
  const locale = useLocale();
  const uid = useId();
  const code = p.spec.code;
  const storeKey = `kdna.svc.${code}`;
  const [v, setV] = useState<Values>(() => Object.fromEntries(p.spec.fields.filter((f) => f.type === 'radio' && f.required).map((f) => [f.name, f.options![0]])));
  const [stage, setStage] = useState<'input' | 'preview' | 'checkout' | 'done'>('input');
  const [preview, setPreview] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [askFold, setAskFold] = useState(false);
  const [productId, setProductId] = useState(p.products[p.products.length - 1]!.id);
  const product = p.products.find((x) => x.id === productId)!;

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(storeKey);
      const base: Values = saved ? JSON.parse(saved) : {};
      if (p.spec.fields.some((f) => f.type === 'tz') && !base.timeZone) {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
        base.timeZone = (TIME_ZONES as readonly string[]).includes(tz) ? tz : 'Asia/Seoul';
      }
      setV((cur) => ({ ...cur, ...base }));
    } catch { /* 저장소를 쓸 수 없으면 화면 상태로만 */ }
  }, [storeKey, p.spec.fields]);
  const set = (name: string, value: unknown) => setV((cur) => {
    const next = { ...cur, [name]: value };
    try { sessionStorage.setItem(storeKey, JSON.stringify(next)); } catch { /* 무시 */ }
    return next;
  });

  const label = (f: Field) => (t.has(`svc.${code}.f.${f.name}`) ? t(`svc.${code}.f.${f.name}`) : t.has(`svc.ksaju.f.${f.name}`) ? t(`svc.ksaju.f.${f.name}`) : f.name);
  const hint = (f: Field) => (!f.hint ? null : t.has(`svc.${code}.h.${f.name}`) ? t(`svc.${code}.h.${f.name}`) : t.has(`svc.ksaju.h.${f.name}`) ? t(`svc.ksaju.h.${f.name}`) : null);
  const opt = (f: Field, o: string) => p.optionLabels[f.name]?.[o] ?? (t.has(`svc.${code}.o.${f.name}.${o}`) ? t(`svc.${code}.o.${f.name}.${o}`) : t.has(`svc.ksaju.o.${f.name}.${o}`) ? t(`svc.ksaju.o.${f.name}.${o}`) : o);
  const visible = p.spec.fields.filter((f) => !f.showIf || v[f.showIf.field] === f.showIf.equals);
  const missing = visible.some((f) => f.required && (v[f.name] === undefined || v[f.name] === '' || (Array.isArray(v[f.name]) && (v[f.name] as unknown[]).length === 0)));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy || missing) return;
    setBusy(true); setError(null);
    try {
      const url = p.entitlementId ? `/api/entitlements/${p.entitlementId}/input` : `/api/svc/${code}/preview`;
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input: v, locale }) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (json.error === 'ambiguous_time') setAskFold(true);
        setError(t.has(`svc.err.${json.error}`) ? t(`svc.err.${json.error}`) : t('errors.generic'));
        return;
      }
      if (p.entitlementId) { setStage('done'); window.location.assign(json.next); return; }
      setPreview(json.report ?? null);
      setStage(json.report ? 'preview' : 'checkout');
    } catch { setError(navigator.onLine ? t('errors.generic') : t('errors.offline')); } finally { setBusy(false); }
  }

  if (stage === 'checkout') {
    return (
      <div className="max-w-[600px]">
        <Checkout price={product.price} retainDays={product.retainDays} chargeCurrency={p.chargeCurrency} providers={p.providers} signedInEmail={p.signedInEmail}
          locale={locale} productId={product.id} serviceCode={code} itemLabel={p.products.length > 1 ? `${p.serviceName}, ${t(product.tier === 'premium' ? 'svc.common.tierPremium' : 'svc.common.tierBasic')}` : p.serviceName}
          input={v} onBack={() => setStage(preview ? 'preview' : 'input')} />
      </div>
    );
  }
  const paid = (
    <section className="card mt-10 max-w-[600px] p-6">
      {p.products.length > 1 && (
        <fieldset className="mb-6">
          <legend className="label">{t('svc.common.tier')}</legend>
          <div className="flex flex-wrap gap-2" role="radiogroup">
            {p.products.map((x) => <button key={x.id} type="button" role="radio" className="chip" aria-checked={productId === x.id} onClick={() => setProductId(x.id)}>{t(x.tier === 'premium' ? 'svc.common.tierPremium' : 'svc.common.tierBasic')}<span className="chip-order tnum">{x.price}</span></button>)}
          </div>
        </fieldset>
      )}
      {p.lockedTest && <p className="mb-4 border-s-2 border-gold ps-3 text-[13px] leading-5 text-fg-2">{t('svc.common.lockedTest')}</p>}
      <button type="button" className="btn btn-primary" onClick={() => setStage('checkout')}>{t('svc.common.paidCta', { price: product.price })}</button>
    </section>
  );

  if (stage === 'preview' && preview) {
    return (
      <div>
        <p className="text-[14px] text-fg-3">{t('svc.common.freeTitle')}</p>
        <p className="mt-2 max-w-[640px] text-[17px] leading-7">{preview.lead}</p>
        <div className="mt-8"><ReportView report={preview} labels={p.labels} /></div>
        <p className="mt-6 max-w-[640px] text-[13px] leading-5 text-fg-3">{preview.disclaimer}</p>
        <button type="button" className="btn btn-quiet btn-sm mt-6" onClick={() => setStage('input')}>{t('svc.common.edit')}</button>
        {paid}
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="max-w-[600px]" noValidate>
      <div className="grid gap-8">
        {visible.map((f) => {
          const id = `${uid}-${f.name}`; const val = v[f.name]; const h = hint(f);
          if (f.type === 'photo' || f.type === 'lines') return null;
          if (f.type === 'radio' || f.type === 'chips') {
            const multi = f.type === 'chips'; const arr = (Array.isArray(val) ? val : []) as string[];
            return (
              <fieldset key={f.name}>
                <legend className="label">{label(f)}</legend>
                <div className="flex flex-wrap gap-2" role={multi ? undefined : 'radiogroup'}>
                  {f.options!.map((o) => {
                    const on = multi ? arr.includes(o) : val === o; const idx = arr.indexOf(o);
                    return (
                      <button key={o} type="button" className="chip" {...(multi ? { 'aria-pressed': on } : { role: 'radio', 'aria-checked': on })}
                        onClick={() => set(f.name, multi ? (on ? arr.filter((x) => x !== o) : arr.length < (f.max ?? 99) ? [...arr, o] : arr) : o)}>
                        {opt(f, o)}{multi && on && f.name === 'cities' && <span className="chip-order tnum">{idx + 1}</span>}
                      </button>
                    );
                  })}
                </div>
                {h && <p className="hint">{h}</p>}
              </fieldset>
            );
          }
          if (f.type === 'toggle') return <label key={f.name} className="flex cursor-pointer items-center gap-3 text-[15px]"><input type="checkbox" checked={val === true} onChange={(e) => set(f.name, e.target.checked)} className="h-4 w-4 accent-[var(--color-seal)]" />{label(f)}</label>;
          return (
            <div key={f.name} className={f.type === 'textarea' || f.type === 'text' ? '' : 'sm:max-w-[320px]'}>
              <label className="label" htmlFor={id}>{label(f)}</label>
              {f.type === 'textarea' ? <textarea id={id} className="field min-h-[160px]" maxLength={f.max} value={(val as string) ?? ''} onChange={(e) => set(f.name, e.target.value)} />
                : f.type === 'tz' ? <select id={id} className="field" value={(val as string) ?? ''} onChange={(e) => set(f.name, e.target.value)}>{TIME_ZONES.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}</select>
                : <input id={id} className="field" type={f.type} value={(val as string | number) ?? ''} min={f.type === 'number' ? f.min : f.type === 'date' ? '1900-01-01' : undefined} max={f.type === 'number' ? f.max : undefined} maxLength={f.type === 'text' ? f.max : undefined}
                    onChange={(e) => set(f.name, f.type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)} />}
              {h && <p className="hint">{h}</p>}
            </div>
          );
        })}
        {askFold && (
          <fieldset>
            <legend className="label">{t('svc.common.foldQ')}</legend>
            <div className="flex flex-wrap gap-2" role="radiogroup">
              {[0, 1].map((k) => <button key={k} type="button" role="radio" className="chip" aria-checked={v.fold === k} onClick={() => set('fold', k)}>{t(k === 0 ? 'svc.common.foldEarlier' : 'svc.common.foldLater')}</button>)}
            </div>
          </fieldset>
        )}
      </div>
      {error && <p className="mt-6 text-[14px] leading-5 text-seal-deep" role="alert">{error}</p>}
      <button type="submit" className="btn btn-primary mt-8" disabled={busy || missing}>
        {busy ? t('svc.common.submitBusy') : p.entitlementId ? t('svc.common.addDetails') : p.spec.freePreview ? t('svc.common.submitFree') : t('svc.common.paidCta', { price: product.price })}
      </button>
      {!p.entitlementId && p.lockedTest && <p className="mt-4 text-[13px] leading-5 text-fg-3">{t('svc.common.lockedTest')}</p>}
    </form>
  );
}
