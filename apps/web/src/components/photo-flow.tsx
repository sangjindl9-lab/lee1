'use client';

import type { ServiceSpec } from '@kdna/engines/specs';
import { ImagePlus, Undo2, X } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useRef, useState } from 'react';
import { Checkout, type CheckoutProps } from './name-flow';

/** 사진 서비스의 결제 화면: 사진은 결제 뒤에 올린다. */
export function PayFirst(p: { product: { id: string; price: string; retainDays: number }; serviceCode: string; serviceName: string; lockedTest: boolean; note: string } & Pick<CheckoutProps, 'chargeCurrency' | 'providers' | 'signedInEmail'>) {
  const t = useTranslations('svc');
  const locale = useLocale();
  return (
    <div className="max-w-[600px]">
      <ul className="mb-8 grid gap-2 border-s-2 border-gold ps-4 text-[15px] leading-6 text-fg-2">
        <li>{t('photo.payFirst')}</li>
        <li>{p.note}</li>
        {p.lockedTest && <li>{t('common.lockedTest')}</li>}
      </ul>
      <Checkout price={p.product.price} retainDays={p.product.retainDays} chargeCurrency={p.chargeCurrency} providers={p.providers} signedInEmail={p.signedInEmail}
        locale={locale} productId={p.product.id} serviceCode={p.serviceCode} itemLabel={p.serviceName} />
    </div>
  );
}

type Pt = [number, number];
type Photo = { uploadId: string; url: string; warnings: string[] };
const GROUPS: Record<string, { id: string; min: number; max: number; line: boolean; color: string }[]> = {
  // 색은 선을 구분하기 위한 것이다(인주·옥·먹·금).
  kpalm: [{ id: 'heart', min: 2, max: 40, line: true, color: '#B33A32' }, { id: 'head', min: 2, max: 40, line: true, color: '#39766A' }, { id: 'life', min: 2, max: 40, line: true, color: '#101827' }, { id: 'fate', min: 0, max: 40, line: true, color: '#B79A62' }],
  kbeauty: [{ id: 'skin', min: 1, max: 5, line: false, color: '#B33A32' }, { id: 'hair', min: 0, max: 3, line: false, color: '#101827' }, { id: 'eye', min: 0, max: 3, line: false, color: '#39766A' }],
};

/** 결제한 뒤의 사진 입력: 동의 → 사진 올리기 → (손금: 선 따라 그리기 / 뷰티: 피부 지점 누르기) → 제출. */
export function PhotoFlow({ spec, entitlementId }: { spec: ServiceSpec; entitlementId: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const code = spec.code;
  const max = spec.photos ?? 1;
  const groups = GROUPS[code] ?? [];
  const fileRef = useRef<HTMLInputElement>(null);
  const [consent, setConsent] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [marks, setMarks] = useState<Record<string, Pt[]>>({});
  const [active, setActive] = useState(groups[0]?.id ?? '');
  const [fields, setFields] = useState<Record<string, string>>(() => Object.fromEntries(spec.fields.filter((f) => f.type === 'radio').map((f) => [f.name, f.options![0]!])));

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true); setError(null);
    for (const file of [...files].slice(0, max - (max === 1 ? 0 : photos.length))) {
      const body = new FormData();
      body.set('file', file); body.set('entitlementId', entitlementId); body.set('consent', consent ? 'yes' : 'no');
      const res = await fetch('/api/uploads', { method: 'POST', body }).catch(() => null);
      const json = await res?.json().catch(() => ({}));
      if (!res?.ok) { setError(t.has(`svc.photo.err.${json?.error}`) ? t(`svc.photo.err.${json.error}`) : t('errors.generic')); break; }
      const next = { uploadId: json.id as string, url: URL.createObjectURL(file), warnings: (json.warnings ?? []) as string[] };
      setPhotos((cur) => (max === 1 ? [next] : [...cur, next].slice(0, max)));
      if (max === 1) setMarks({});
    }
    setBusy(false);
    if (fileRef.current) fileRef.current.value = '';
  }
  const tap = (e: React.PointerEvent<HTMLDivElement>) => {
    const g = groups.find((x) => x.id === active);
    if (!g) return;
    const r = e.currentTarget.getBoundingClientRect();
    const pt: Pt = [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
    setMarks((m) => ((m[g.id]?.length ?? 0) >= g.max ? m : { ...m, [g.id]: [...(m[g.id] ?? []), pt] }));
  };
  const ready = photos.length >= 1 && groups.every((g) => (marks[g.id]?.length ?? 0) >= g.min);

  async function submit() {
    if (!ready || busy) return;
    setBusy(true); setError(null);
    const input: Record<string, unknown> = { ...fields, photo: { uploadId: photos[0]!.uploadId } };
    if (code === 'kphoto') input.photos = photos.map((p) => ({ uploadId: p.uploadId }));
    if (groups.length) input.lines = Object.fromEntries(groups.map((g) => [g.id, marks[g.id] ?? []]));
    const res = await fetch(`/api/entitlements/${entitlementId}/input`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input, locale }) }).catch(() => null);
    const json = await res?.json().catch(() => ({}));
    if (res?.ok) { window.location.assign(json.next); return; }
    setError(t('errors.generic')); setBusy(false);
  }

  return (
    <div className="max-w-[640px]">
      <div className="grid gap-8">
        {spec.fields.filter((f) => f.type === 'radio').map((f) => (
          <fieldset key={f.name}>
            <legend className="label">{t(`svc.${code}.f.${f.name}`)}</legend>
            <div className="flex flex-wrap gap-2" role="radiogroup">
              {f.options!.map((o) => <button key={o} type="button" role="radio" className="chip" aria-checked={fields[f.name] === o} onClick={() => setFields((c) => ({ ...c, [f.name]: o }))}>{t(`svc.${code}.o.${f.name}.${o}`)}</button>)}
            </div>
          </fieldset>
        ))}
        {spec.fields.filter((f) => f.type === 'text').map((f) => (
          <div key={f.name} className="sm:max-w-[320px]">
            <label className="label" htmlFor={`pf-${f.name}`}>{t(`svc.${code}.f.${f.name}`)}</label>
            <input id={`pf-${f.name}`} className="field" maxLength={f.max} value={fields[f.name] ?? ''} onChange={(e) => setFields((c) => ({ ...c, [f.name]: e.target.value }))} />
          </div>
        ))}

        <div>
          <label className="flex cursor-pointer items-start gap-3 text-[15px] leading-6">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-seal)]" />{t('svc.photo.consent')}
          </label>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" multiple={max > 1} className="sr-only" id="pf-file" data-testid="photo-input" disabled={!consent || busy} onChange={(e) => upload(e.target.files)} />
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <label htmlFor="pf-file" className={`btn ${photos.length ? 'btn-quiet' : 'btn-primary'} ${!consent || busy ? 'pointer-events-none opacity-50' : 'cursor-pointer'}`} aria-disabled={!consent || busy}>
              <ImagePlus size={18} strokeWidth={1.5} aria-hidden="true" />{busy ? t('svc.photo.uploading') : photos.length === 0 ? t('svc.photo.choose') : max > 1 && photos.length < max ? t('svc.photo.add') : t('svc.photo.replace')}
            </label>
            <span className="text-[13px] leading-5 text-fg-3">{t('svc.photo.formats')}</span>
          </div>
          <p className="hint">{t(`svc.${code}.h.photo`)}</p>
        </div>

        {photos.flatMap((p) => p.warnings).filter((w, i, a) => a.indexOf(w) === i).map((w) => <p key={w} className="border-s-2 border-gold ps-3 text-[14px] leading-5 text-fg-2">{t(`svc.photo.warn.${w}`)}</p>)}

        {photos.length > 0 && groups.length === 0 && (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {photos.map((p, i) => (
              <li key={p.uploadId} className="relative overflow-hidden rounded-[8px] border border-line bg-raised">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={p.url} alt="" className="aspect-[3/4] w-full object-cover" />
                {max > 1 && <button type="button" aria-label={t('svc.photo.clear')} className="absolute end-1 top-1 flex h-7 w-7 items-center justify-center rounded-[6px] bg-paper/90 text-fg" onClick={() => setPhotos((cur) => cur.filter((_, j) => j !== i))}><X size={16} strokeWidth={1.5} /></button>}
              </li>
            ))}
          </ul>
        )}

        {photos.length > 0 && groups.length > 0 && (
          <div>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={t('svc.photo.tapHint')}>
              {groups.map((g) => (
                <button key={g.id} type="button" role="radio" className="chip" aria-checked={active === g.id} onClick={() => setActive(g.id)}>
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: g.color }} aria-hidden="true" />{t(`svc.${code}.g.${g.id}`)}
                  <span className="chip-order tnum">{g.min === 0 && !(marks[g.id]?.length) ? t('svc.photo.optional') : t('svc.photo.points', { n: marks[g.id]?.length ?? 0 })}</span>
                </button>
              ))}
            </div>
            <p className="hint">{t(`svc.${code}.h.lines`)}</p>
            <div className="relative mt-4 cursor-crosshair touch-none select-none overflow-hidden rounded-[8px] border border-line" onPointerDown={tap} data-testid="mark-area">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={photos[0]!.url} alt="" className="block w-full" draggable={false} />
              <svg viewBox="0 0 1000 1000" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
                {groups.map((g) => {
                  const pts = marks[g.id] ?? [];
                  return (
                    <g key={g.id}>
                      {g.line && pts.length > 1 && <polyline points={pts.map(([x, y]) => `${x * 1000},${y * 1000}`).join(' ')} fill="none" stroke={g.color} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />}
                      {pts.map(([x, y], i) => <circle key={i} cx={x * 1000} cy={y * 1000} r={g.line ? 5 : 9} fill={g.color} stroke="#FCFAF4" strokeWidth="2" vectorEffect="non-scaling-stroke" />)}
                    </g>
                  );
                })}
              </svg>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button type="button" className="btn btn-quiet btn-sm" disabled={!(marks[active]?.length)} onClick={() => setMarks((m) => ({ ...m, [active]: (m[active] ?? []).slice(0, -1) }))}><Undo2 size={16} strokeWidth={1.5} aria-hidden="true" />{t('svc.photo.undo')}</button>
              <button type="button" className="btn btn-quiet btn-sm" disabled={!(marks[active]?.length)} onClick={() => setMarks((m) => ({ ...m, [active]: [] }))}>{t('svc.photo.clear')}</button>
            </div>
          </div>
        )}
      </div>
      {error && <p className="mt-6 text-[14px] leading-5 text-seal-deep" role="alert">{error}</p>}
      <button type="button" className="btn btn-primary mt-8" disabled={!ready || busy} onClick={submit}>{busy ? t('svc.common.submitBusy') : t('svc.photo.submit')}</button>
    </div>
  );
}
