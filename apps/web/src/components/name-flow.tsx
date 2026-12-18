'use client';

import { Check, ShoppingBag, Volume2 } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { loadDraft, saveDraft, type KNameDraft } from '@/lib/draft';
import { Scroll, type ScrollName } from './scroll';

const THEMES = ['wisdom', 'kindness', 'beauty', 'light', 'nature', 'water', 'sky', 'strength', 'joy', 'truth', 'prosperity', 'peace', 'art', 'nobility'] as const;
const VIBES = ['soft', 'strong', 'bright', 'calm'] as const;

type Candidate = ScrollName & { soundEcho: string | null; given: { hangul: string; syllables: { hangul: string; hanja: string; definition: string }[] } };
type Stage = 'input' | 'preview' | 'checkout';
type Props = {
  price: string; retainDays: number; chargeCurrency: string; providers: { id: string; isTest: boolean }[]; surnames: { hangul: string; common: string }[];
  example: ScrollName; signedInEmail: string | null;
};

/** K-NAME 흐름: 입력 → 무료 미리보기 → 유료 구성·보관기간 확인 → 이메일 확인 → 결제. */
export function NameFlow(p: Props) {
  const t = useTranslations();
  const locale = useLocale();
  const uid = useId();
  const [stage, setStage] = useState<Stage>('input');
  const [d, setD] = useState<KNameDraft>({ originalName: '', themes: [], vibe: null, style: 'n', surname: 'auto', length: 3, pronunciation: '', birthDate: null });
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cand, setCand] = useState<Candidate | null>(null);
  const [koVoice, setKoVoice] = useState<boolean | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);

  // 이전 단계·홈에서 입력한 값을 되살린다.
  useEffect(() => {
    const saved = loadDraft();
    if (saved) setD((cur) => ({ ...cur, ...saved }));
  }, []);
  useEffect(() => {
    if (typeof speechSynthesis === 'undefined') { setKoVoice(false); return; }
    const check = () => setKoVoice(speechSynthesis.getVoices().some((v) => v.lang.toLowerCase().startsWith('ko')));
    check();
    speechSynthesis.addEventListener?.('voiceschanged', check);
    return () => speechSynthesis.removeEventListener?.('voiceschanged', check);
  }, []);

  const set = (patch: Partial<KNameDraft>) => setD((cur) => { const next = { ...cur, ...patch }; saveDraft(next); return next; });
  const toggleTheme = (th: string) => {
    const cur = d.themes ?? [];
    set({ themes: cur.includes(th) ? cur.filter((x) => x !== th) : cur.length < 3 ? [...cur, th] : cur });
  };
  const inputPayload = () => ({
    originalName: d.originalName.trim(), pronunciation: d.pronunciation?.trim() ?? '', themes: d.themes ?? [], vibe: d.vibe ?? null,
    style: d.style ?? 'n', surname: d.surname ?? 'auto', length: d.length ?? 3, birthDate: d.birthDate || null,
  });

  async function preview(e: React.FormEvent) {
    e.preventDefault();
    if (!d.originalName.trim() || busy) return;
    setBusy(true); setError(null);
    try {
      const res = await fetch('/api/kname/preview', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input: inputPayload() }) });
      const json = await res.json();
      if (!res.ok) { setError(json.error === 'limit_reached' ? t('kname.limitReached') : json.error === 'invalid' ? t('kname.invalid') : t('errors.generic')); return; }
      setCand(json.candidate);
      setStage('preview');
      requestAnimationFrame(() => previewRef.current?.focus());
    } catch {
      setError(navigator.onLine ? t('errors.generic') : t('errors.offline'));
    } finally { setBusy(false); }
  }

  function speak() {
    if (!cand) return;
    const u = new SpeechSynthesisUtterance(cand.fullHangul);
    u.lang = 'ko-KR'; u.rate = 0.85;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  }

  const steps = [t('kname.stepInput'), t('kname.stepPreview'), t('kname.stepPay'), t('kname.stepResult')];
  const stageIndex = stage === 'input' ? 0 : stage === 'preview' ? 1 : 2;
  const shown: ScrollName = cand ?? p.example;

  return (
    <div className="grid gap-12 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-20">
      <div className="max-w-[600px]">
        <ol className="flex flex-wrap gap-x-6 gap-y-2 text-[13px] leading-5" aria-label={t('kname.title')}>
          {steps.map((s, i) => (
            <li key={s} aria-current={i === stageIndex ? 'step' : undefined} className={`flex items-center gap-2 ${i === stageIndex ? 'font-medium text-fg' : 'text-fg-3'}`}>
              <span className={`tnum inline-flex h-5 w-5 items-center justify-center rounded-full text-[12px] ${i < stageIndex ? 'bg-jade text-white' : i === stageIndex ? 'bg-ink text-night' : 'border border-line-strong'}`}>
                {i < stageIndex ? <Check size={12} strokeWidth={2} aria-hidden="true" /> : i + 1}
              </span>
              {s}
            </li>
          ))}
        </ol>

        {stage === 'input' && (
          <form onSubmit={preview} className="mt-10" noValidate>
            <h1 className="text-[36px] leading-[1.12] tracking-[-0.02em] lg:text-[44px]">{t('kname.title')}</h1>
            <p className="mt-4 text-[17px] leading-7 text-fg-2">{t('kname.lead')}</p>

            <div className="mt-10">
              <label className="label" htmlFor={`${uid}-name`}>{t('kname.fName')}</label>
              <input id={`${uid}-name`} className="field" value={d.originalName} onChange={(e) => set({ originalName: e.target.value })} maxLength={60} autoComplete="name" required aria-describedby={`${uid}-name-h`} />
              <p className="hint" id={`${uid}-name-h`}>{t('kname.fNameHint')}</p>
            </div>

            <fieldset className="mt-8">
              <legend className="label">{t('kname.fThemes')}</legend>
              <div className="flex flex-wrap gap-2">
                {THEMES.map((th) => {
                  const idx = (d.themes ?? []).indexOf(th);
                  return (
                    <button key={th} type="button" className="chip" aria-pressed={idx >= 0} onClick={() => toggleTheme(th)}>
                      {t(`themes.${th}`)}{idx >= 0 && <span className="chip-order">{idx + 1}</span>}
                    </button>
                  );
                })}
              </div>
              <p className="hint">{t('kname.fThemesHint')}</p>
            </fieldset>

            <fieldset className="mt-8">
              <legend className="label">{t('kname.fStyle')}</legend>
              <div className="flex flex-wrap gap-2" role="radiogroup">
                {(['n', 'f', 'm'] as const).map((s) => (
                  <button key={s} type="button" role="radio" className="chip" aria-checked={d.style === s} onClick={() => set({ style: s })}>{t(`kname.style_${s}`)}</button>
                ))}
              </div>
            </fieldset>

            {!more ? (
              <button type="button" className="mt-8 text-[14px] font-medium underline decoration-line-strong underline-offset-4 hover:decoration-fg" onClick={() => setMore(true)}>{t('kname.showMore')}</button>
            ) : (
              <div className="mt-8 grid gap-8">
                <div>
                  <label className="label" htmlFor={`${uid}-pron`}>{t('kname.fPron')}</label>
                  <input id={`${uid}-pron`} className="field" value={d.pronunciation ?? ''} onChange={(e) => set({ pronunciation: e.target.value })} maxLength={60} aria-describedby={`${uid}-pron-h`} />
                  <p className="hint" id={`${uid}-pron-h`}>{t('kname.fPronHint')}</p>
                </div>
                <fieldset>
                  <legend className="label">{t('kname.fVibe')}</legend>
                  <div className="flex flex-wrap gap-2" role="radiogroup">
                    <button type="button" role="radio" className="chip" aria-checked={!d.vibe} onClick={() => set({ vibe: null })}>{t('kname.vibeAny')}</button>
                    {VIBES.map((v) => <button key={v} type="button" role="radio" className="chip" aria-checked={d.vibe === v} onClick={() => set({ vibe: v })}>{t(`kname.vibe_${v}`)}</button>)}
                  </div>
                </fieldset>
                <div className="grid gap-8 sm:grid-cols-2">
                  <div>
                    <label className="label" htmlFor={`${uid}-sur`}>{t('kname.fSurname')}</label>
                    <select id={`${uid}-sur`} className="field" value={d.surname ?? 'auto'} onChange={(e) => set({ surname: e.target.value })}>
                      <option value="auto">{t('kname.surnameAuto')}</option>
                      {p.surnames.map((s) => <option key={s.hangul} value={s.hangul}>{s.hangul} {s.common}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="label" htmlFor={`${uid}-len`}>{t('kname.fLength')}</label>
                    <select id={`${uid}-len`} className="field" value={d.length ?? 3} onChange={(e) => set({ length: Number(e.target.value) as 2 | 3 })}>
                      <option value={3}>{t('kname.length3')}</option>
                      <option value={2}>{t('kname.length2')}</option>
                    </select>
                  </div>
                </div>
                <div className="sm:max-w-[280px]">
                  <label className="label" htmlFor={`${uid}-birth`}>{t('kname.fBirth')}</label>
                  <input id={`${uid}-birth`} type="date" className="field" value={d.birthDate ?? ''} onChange={(e) => set({ birthDate: e.target.value || null })} min="1900-01-01" max={new Date().toISOString().slice(0, 10)} aria-describedby={`${uid}-birth-h`} />
                  <p className="hint" id={`${uid}-birth-h`}>{t('kname.fBirthHint')}</p>
                </div>
              </div>
            )}

            {error && <p className="mt-6 text-[14px] leading-5 text-seal-deep" role="alert">{error}</p>}
            <button type="submit" className="btn btn-primary mt-8" disabled={busy || !d.originalName.trim()}>{busy ? t('kname.submitBusy') : t('kname.submit')}</button>
          </form>
        )}

        {stage === 'preview' && cand && (
          <div className="mt-10" ref={previewRef} tabIndex={-1} style={{ outline: 'none' }}>
            <p className="text-[14px] text-fg-3">{t('kname.previewTitle')}</p>
            <h1 className="mt-2 text-[44px] leading-[1.1] tracking-[-0.02em]" lang="ko">{cand.fullHangul}
              <span className="ms-4 text-[28px] text-fg-2" style={{ fontFamily: 'var(--font-hanja)' }} lang="ko-Hani">{cand.fullHanja}</span>
            </h1>
            <p className="mt-3 text-[17px] leading-7 text-fg-2">{t('kname.previewRead', { roman: cand.romanized })}</p>
            <ul className="mt-6 border-t border-line">
              {cand.given.syllables.map((s) => (
                <li key={s.hanja} className="flex gap-4 border-b border-line py-3">
                  <span className="w-8 shrink-0 text-[24px] leading-8" style={{ fontFamily: 'var(--font-hanja)' }} lang="ko-Hani">{s.hanja}</span>
                  <span className="text-[15px] leading-6 text-fg-2"><span className="font-medium text-fg" lang="ko">{s.hangul}</span> <span lang="en">{s.definition}</span></span>
                </li>
              ))}
            </ul>
            {cand.soundEcho && <p className="mt-4 text-[15px] leading-6 text-fg-2">{t('kname.previewEcho')}</p>}
            <div className="mt-6 flex flex-wrap gap-3">
              <button type="button" className="btn btn-quiet btn-sm" onClick={speak} disabled={!koVoice} title={koVoice === false ? t('kname.listenUnavailable') : undefined}>
                <Volume2 size={16} strokeWidth={1.5} aria-hidden="true" />{t('kname.listen')}
              </button>
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => setStage('input')}>{t('kname.edit')}</button>
            </div>

            <section className="card mt-10 p-6" aria-labelledby={`${uid}-paid`}>
              <h2 id={`${uid}-paid`} className="text-[22px] leading-7">{t('kname.paidTitle')}</h2>
              <p className="mt-2 text-[15px] leading-6 text-fg-2">{t('kname.paidBody', { days: p.retainDays })}</p>
              <button type="button" className="btn btn-primary mt-6" onClick={() => setStage('checkout')}>{t('kname.paidCta', { price: p.price })}</button>
            </section>
          </div>
        )}

        {stage === 'checkout' && (
          <Checkout {...p} locale={locale} productId="kname" serviceCode="kname" itemLabel={t('checkout.item')} input={inputPayload()} onBack={() => setStage('preview')} />
        )}
      </div>

      <aside className="flex flex-col items-center gap-4 lg:sticky lg:top-10 lg:self-start">
        <Scroll name={shown} size="md" revealKey={cand ? cand.fullHangul : undefined} label={t('home.scrollLabel', { hangul: shown.fullHangul, hanja: shown.fullHanja })} />
        {!cand && <p className="max-w-[232px] text-center text-[13px] leading-5 text-fg-3">{t('common.example')}</p>}
      </aside>
    </div>
  );
}

export type CheckoutProps = Pick<Props, 'price' | 'retainDays' | 'chargeCurrency' | 'providers' | 'signedInEmail'> & { locale: string; productId: string; serviceCode: string; itemLabel: string; input?: Record<string, unknown>; onBack?: () => void };

export function Checkout(p: CheckoutProps) {
  const t = useTranslations();
  const uid = useId();
  const [email, setEmail] = useState(p.signedInEmail ?? '');
  const [phase, setPhase] = useState<'email' | 'code' | 'verified'>(p.signedInEmail ? 'verified' : 'email');
  const [code, setCode] = useState('');
  const [terms, setTerms] = useState(false);
  const [privacy, setPrivacy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const provider = p.providers[0];
  const [couponInput, setCouponInput] = useState('');
  const [coupon, setCoupon] = useState<{ code: string; discount: string; total: string } | null>(null);
  const [couponBad, setCouponBad] = useState(false);
  const total = coupon?.total ?? p.price;
  const applyCoupon = async () => {
    setCouponBad(false);
    const res = await fetch('/api/coupons/quote', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: couponInput, productId: p.productId, locale: p.locale }) }).catch(() => null);
    if (res?.ok) setCoupon(await res.json()); else { setCoupon(null); setCouponBad(true); }
  };

  async function post(url: string, body: unknown) {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error ?? 'generic');
    return json;
  }
  const errText = (code: string) => code === 'cart_duplicate' ? t('cart.duplicate') : (t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic'));
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(navigator.onLine ? errText((e as Error).message) : t('errors.offline')); } finally { setBusy(false); }
  }
  const sendCode = () => run(async () => { await post('/api/auth/otp/request', { email, locale: p.locale }); setPhase('code'); });
  const verify = () => run(async () => { await post('/api/auth/otp/verify', { email, code, locale: p.locale }); setPhase('verified'); });
  const [carted, setCarted] = useState(false);
  const addToCart = () => run(async () => {
    await post('/api/cart', { productId: p.productId, input: p.input ? { [p.serviceCode]: p.input } : {} });
    setCarted(true);
  });
  const pay = () => run(async () => {
    if (!terms || !privacy) throw new Error('consents');
    const { orderNo } = await post('/api/orders', { productId: p.productId, locale: p.locale, input: p.input ? { [p.serviceCode]: p.input } : {}, consents: { terms, privacy }, couponCode: coupon?.code });
    const { start } = await post(`/api/orders/${orderNo}/pay`, { provider: provider!.id });
    // 결제 화면으로 이동한다. 돌아온 뒤의 결과는 서버가 결제사에 직접 확인한다.
    if (start.kind === 'redirect' || start.kind === 'paypal_approve') window.location.assign(start.url);
    else throw new Error('generic');
  });

  return (
    <div className="mt-10">
      <h1 className="text-[36px] leading-[1.12] tracking-[-0.02em]">{t('checkout.title')}</h1>

      <section className="mt-8">
        {phase === 'verified' ? (
          <p className="flex items-center gap-2 text-[15px] leading-6"><Check size={18} strokeWidth={1.5} className="text-jade" aria-hidden="true" />{t('checkout.verifiedAs', { email })}</p>
        ) : (
          <>
            <label className="label" htmlFor={`${uid}-email`}>{t('checkout.emailLabel')}</label>
            <div className="flex flex-col gap-3 sm:flex-row">
              <input id={`${uid}-email`} type="email" inputMode="email" autoComplete="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} disabled={phase === 'code'} aria-describedby={`${uid}-email-h`} />
              {phase === 'email' && <button type="button" className="btn btn-quiet shrink-0" onClick={sendCode} disabled={busy || !email.includes('@')}>{busy ? t('checkout.sendingCode') : t('checkout.sendCode')}</button>}
            </div>
            <p className="hint" id={`${uid}-email-h`}>{phase === 'code' ? t('checkout.codeSent', { email }) : t('checkout.emailHint')}</p>
            {phase === 'code' && (
              <div className="mt-6">
                <label className="label" htmlFor={`${uid}-code`}>{t('checkout.codeLabel')}</label>
                <div className="flex flex-col gap-3 sm:flex-row">
                  <input id={`${uid}-code`} className="field tnum sm:max-w-[200px]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
                  <button type="button" className="btn btn-quiet shrink-0" onClick={verify} disabled={busy || code.length !== 6}>{busy ? t('checkout.verifying') : t('checkout.verify')}</button>
                </div>
                <button type="button" className="mt-3 text-[14px] underline decoration-line-strong underline-offset-4" onClick={() => { setPhase('email'); setCode(''); setError(null); }}>{t('checkout.changeEmail')}</button>
              </div>
            )}
          </>
        )}
      </section>

      <section className="card mt-8 p-6" aria-labelledby={`${uid}-sum`}>
        <h2 id={`${uid}-sum`} className="font-[family-name:var(--font-sans)] text-[15px] font-medium">{t('checkout.summary')}</h2>
        <dl className="mt-4 grid grid-cols-[1fr_auto] gap-x-6 gap-y-3 text-[15px] leading-6">
          <dt className="text-fg-2">{p.itemLabel}</dt><dd className="tnum text-end">{p.price}</dd>
          <dt className="text-fg-2">{t('checkout.keep')}</dt><dd className="text-end">{t('checkout.keepValue', { days: p.retainDays })}</dd>
          <dt className="text-fg-2">{t('checkout.currency')}</dt><dd className="text-end">{p.chargeCurrency}</dd>
          {coupon && (<><dt className="text-fg-2">{t('checkout.discount')} <span className="font-mono text-[13px]">{coupon.code}</span></dt><dd className="tnum text-end text-jade">−{coupon.discount}</dd></>)}
          <dt className="text-fg-2">{t('checkout.tax')}</dt><dd className="text-end">{t('checkout.taxNone')}</dd>
          <dt className="border-t border-line pt-3 font-medium">{t('checkout.total')}</dt><dd className="tnum border-t border-line pt-3 text-end text-[20px] font-medium">{total}</dd>
        </dl>
        <div className="mt-5 border-t border-line pt-4">
          <label className="label" htmlFor={`${uid}-coupon`}>{t('checkout.coupon')}</label>
          <div className="flex gap-3">
            <input id={`${uid}-coupon`} className="field uppercase sm:max-w-[220px]" maxLength={32} autoCapitalize="characters" value={couponInput} onChange={(e) => { setCouponInput(e.target.value); setCoupon(null); setCouponBad(false); }} />
            <button type="button" className="btn btn-quiet shrink-0" disabled={couponInput.trim().length < 3} onClick={applyCoupon}>{t('checkout.couponApply')}</button>
          </div>
          {coupon && <p className="hint text-jade" role="status">{t('checkout.couponOk', { code: coupon.code, amount: coupon.discount })}</p>}
          {couponBad && <p className="hint text-seal-deep" role="alert">{t('checkout.couponBad')}</p>}
        </div>
      </section>

      <div className="mt-6 grid gap-3">
        {([['terms', terms, setTerms, t('checkout.consentTerms')], ['privacy', privacy, setPrivacy, t('checkout.consentPrivacy')]] as const).map(([key, val, setter, label]) => (
          <label key={key} className="flex cursor-pointer items-start gap-3 text-[14px] leading-5">
            <input type="checkbox" checked={val} onChange={(e) => setter(e.target.checked)} className="mt-[2px] h-4 w-4 shrink-0 accent-[var(--color-seal)]" />
            <span>{label}</span>
          </label>
        ))}
      </div>

      {error && <p className="mt-6 text-[14px] leading-5 text-seal-deep" role="alert">{error}</p>}
      <div className="mt-8 flex flex-wrap items-center gap-3">
        <button type="button" className="btn btn-primary" onClick={pay} disabled={busy || phase !== 'verified' || !provider}>{busy && phase === 'verified' ? t('checkout.paying') : t('checkout.pay', { price: total })}</button>
        <button type="button" className="btn btn-quiet" onClick={addToCart} disabled={busy || phase !== 'verified' || carted}><ShoppingBag size={18} strokeWidth={1.5} aria-hidden="true" />{t('cart.add')}</button>
        {p.onBack && <button type="button" className="btn btn-quiet" onClick={p.onBack} disabled={busy}>{t('common.back')}</button>}
      </div>
      {carted && <p className="mt-4 text-[15px] leading-6" role="status">{t('cart.added')}. <Link href="/cart" className="underline underline-offset-4">{t('cart.go')}</Link></p>}
      {phase !== 'verified' && <p className="mt-4 text-[13px] leading-5 text-fg-3">{t('cart.needEmail')}</p>}
      <p className="mt-4 text-[13px] leading-5 text-fg-3">{!provider ? t('checkout.noProvider') : provider.isTest ? t('checkout.testProvider') : t('checkout.secureNote')}</p>
    </div>
  );
}
