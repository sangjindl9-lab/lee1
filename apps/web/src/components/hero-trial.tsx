'use client';

import { useTranslations } from 'next-intl';
import { useId, useRef, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { saveDraft } from '@/lib/draft';
import { Scroll, type ScrollName } from './scroll';

type Preview = ScrollName & { echo: boolean };

/** 첫 화면: 이름 무료 체험. 왼쪽에서 입력하면 오른쪽 족자에 한국 이름이 써진다. */
export function HeroTrial({ example, exampleFor, price }: { example: ScrollName; exampleFor: string; price: string }) {
  const t = useTranslations();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [made, setMade] = useState<{ forName: string; preview: Preview } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const value = name.trim();
    if (busy) return;
    if (!value) { inputRef.current?.focus(); return; }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/kname/preview', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ input: { originalName: value } }) });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error === 'limit_reached' ? t('kname.limitReached') : json.error === 'invalid' ? t('kname.invalid') : t('errors.generic'));
        return;
      }
      saveDraft({ originalName: value });
      setMade({ forName: value, preview: { fullHangul: json.candidate.fullHangul, fullHanja: json.candidate.fullHanja, romanized: json.candidate.romanized, echo: !!json.candidate.soundEcho } });
    } catch {
      setError(navigator.onLine ? t('errors.generic') : t('errors.offline'));
    } finally {
      setBusy(false);
    }
  }

  const shown = made?.preview ?? example;
  return (
    <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-16">
      <div className="max-w-[560px]">
        <h1 className="text-[40px] leading-[1.08] tracking-[-0.02em] text-night sm:text-[56px] lg:text-[64px] lg:tracking-[-0.03em]">{t('common.slogan')}</h1>
        <p className="mt-6 max-w-[520px] text-[18px] leading-7 text-night-2">{t('home.sub')}</p>
        <form onSubmit={submit} className="mt-8" noValidate>
          <label htmlFor={inputId} className="mb-2 block text-[14px] font-medium text-night">{t('home.nameLabel')}</label>
          <div className="flex flex-col gap-3 sm:flex-row">
            <input
              ref={inputRef} id={inputId} name="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} autoComplete="name" enterKeyHint="go"
              placeholder={t('home.namePlaceholder')} aria-describedby={`${inputId}-note`} aria-invalid={!!error}
              className="field sm:max-w-[300px] !border-transparent !bg-night"
            />
            <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? t('home.ctaBusy') : t('home.cta')}</button>
          </div>
          <p id={`${inputId}-note`} className="mt-3 text-[13px] leading-5 text-night-3" role={error ? 'alert' : undefined}>
            {error ? <span className="text-[#f0b4ae]">{error}</span> : t('home.freeNote')}
          </p>
        </form>
        {made && (
          <p className="mt-6">
            <Link href="/name" className="btn btn-night">{t('home.seeAll', { price })}</Link>
          </p>
        )}
      </div>
      <div className="relative flex flex-col items-center gap-4 lg:pe-10">
        {/* 좁은 화면에서는 풍경 속 달이 잘려 나가므로 족자 뒤에 달을 따로 건다 */}
        <div className="absolute left-1/2 top-6 -z-10 h-[300px] w-[300px] -translate-x-1/2 rounded-full lg:hidden" style={{ background: 'radial-gradient(circle at 42% 40%, #f7f3ea, #e6dcc3)' }} aria-hidden="true" />
        <Scroll name={shown} revealKey={made ? `${made.forName}:${made.preview.fullHangul}` : undefined} label={t('home.scrollLabel', { hangul: shown.fullHangul, hanja: shown.fullHanja })} />
        <p className="max-w-[288px] text-center text-[13px] leading-5 text-night-3" aria-live="polite">
          {made ? t('home.yourCaption', { name: made.forName }) : t('home.exampleCaption', { name: exampleFor })}
        </p>
      </div>
    </div>
  );
}
