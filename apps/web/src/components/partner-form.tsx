'use client';

import { TIME_ZONES, type Field } from '@kdna/engines/specs';
import { useTranslations } from 'next-intl';
import { useEffect, useId, useState } from 'react';

/** 궁합 초대를 받은 사람의 입력. 본인이 동의해야 보낼 수 있다. */
export function PartnerForm({ token, fields }: { token: string; fields: readonly Field[] }) {
  const t = useTranslations();
  const uid = useId();
  const [v, setV] = useState<Record<string, unknown>>({ calendar: 'solar', timeZone: 'Asia/Seoul' });
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);
  const [askFold, setAskFold] = useState(false);
  useEffect(() => {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if ((TIME_ZONES as readonly string[]).includes(tz)) setV((c) => ({ ...c, timeZone: tz }));
  }, []);
  const set = (k: string, val: unknown) => setV((c) => ({ ...c, [k]: val }));
  const tr = (kind: 'f' | 'h', name: string) => (t.has(`svc.ksaju.${kind}.${name}`) ? t(`svc.ksaju.${kind}.${name}`) : kind === 'f' ? name : null);
  const visible = fields.filter((f) => !f.showIf || v[f.showIf.field] === f.showIf.equals);

  if (state === 'done') return <p className="text-[17px] leading-7" role="status">{t('svc.common.partnerDone')}</p>;
  return (
    <form noValidate onSubmit={async (e) => {
      e.preventDefault();
      if (!consent || !v.date || state === 'busy') return;
      setState('busy'); setError(null);
      try {
        const res = await fetch(`/api/invite/${encodeURIComponent(token)}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input: v, consent }) });
        const json = await res.json().catch(() => ({}));
        if (res.ok) { setState('done'); return; }
        if (json.error === 'ambiguous_time') setAskFold(true);
        setError(json.error === 'not_found' ? t('svc.common.partnerInvalid') : t.has(`svc.err.${json.error}`) ? t(`svc.err.${json.error}`) : t('errors.generic'));
      } catch { setError(t('errors.generic')); }
      setState('idle');
    }}>
      <div className="grid gap-8">
        {visible.map((f) => {
          const id = `${uid}-${f.name}`; const val = v[f.name]; const hint = f.hint ? tr('h', f.name) : null;
          if (f.type === 'radio') return (
            <fieldset key={f.name}>
              <legend className="label">{tr('f', f.name)}</legend>
              <div className="flex flex-wrap gap-2" role="radiogroup">
                {f.options!.map((o) => <button key={o} type="button" role="radio" className="chip" aria-checked={val === o} onClick={() => set(f.name, o)}>{t.has(`svc.ksaju.o.${f.name}.${o}`) ? t(`svc.ksaju.o.${f.name}.${o}`) : o}</button>)}
              </div>
            </fieldset>
          );
          if (f.type === 'toggle') return <label key={f.name} className="flex cursor-pointer items-center gap-3 text-[15px]"><input type="checkbox" checked={val === true} onChange={(e) => set(f.name, e.target.checked)} className="h-4 w-4 accent-[var(--color-seal)]" />{tr('f', f.name)}</label>;
          return (
            <div key={f.name} className={f.type === 'text' ? '' : 'sm:max-w-[320px]'}>
              <label className="label" htmlFor={id}>{tr('f', f.name)}</label>
              {f.type === 'tz'
                ? <select id={id} className="field" value={(val as string) ?? ''} onChange={(e) => set(f.name, e.target.value)}>{TIME_ZONES.map((z) => <option key={z} value={z}>{z.replace(/_/g, ' ')}</option>)}</select>
                : <input id={id} className="field" type={f.type} value={(val as string) ?? ''} min={f.type === 'date' ? '1900-01-01' : undefined} maxLength={f.max} onChange={(e) => set(f.name, e.target.value)} />}
              {hint && <p className="hint">{hint}</p>}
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
        <label className="flex cursor-pointer items-start gap-3 text-[15px] leading-6">
          <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-seal)]" />{t('svc.common.partnerConsent')}
        </label>
      </div>
      {error && <p className="mt-6 text-[14px] leading-5 text-seal-deep" role="alert">{error}</p>}
      <button type="submit" className="btn btn-primary mt-8" disabled={!consent || !v.date || state === 'busy'}>{state === 'busy' ? t('svc.common.submitBusy') : t('svc.common.partnerSubmit')}</button>
    </form>
  );
}
