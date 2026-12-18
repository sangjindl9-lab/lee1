'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

const KINDS = ['translation', 'bug', 'other'] as const;

export function FeedbackForm({ from }: { from?: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const [kind, setKind] = useState<(typeof KINDS)[number]>('translation');
  const [body, setBody] = useState('');
  const [email, setEmail] = useState('');
  const [website, setWebsite] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [err, setErr] = useState('');
  if (state === 'done') return <p className="mt-8 border-l-2 border-seal pl-4 text-[17px] leading-7" role="status">{t('feedback.sent')}</p>;
  const label = { translation: t('feedback.kindTranslation'), bug: t('feedback.kindBug'), other: t('feedback.kindOther') };
  return (
    <form className="mt-8 grid max-w-[600px] gap-6" noValidate onSubmit={async (e) => {
      e.preventDefault();
      if (body.trim().length < 5) { setErr(t('feedback.error')); return; }
      setErr(''); setState('busy');
      const res = await fetch('/api/feedback', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ kind, body, email, locale, page: from, website }) }).catch(() => null);
      if (res?.ok) { setState('done'); return; }
      const code = res ? ((await res.json().catch(() => ({}))) as { error?: string }).error : 'offline';
      setErr(code === 'too_short' ? t('feedback.error') : code === 'invalid_email' ? t('errors.invalid_email') : code === 'rate_limited' ? t('errors.rate_limited') : code === 'offline' ? t('errors.offline') : t('errors.generic'));
      setState('idle');
    }}>
      <fieldset>
        <legend className="label">{t('feedback.kind')}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {KINDS.map((k) => (
            <label key={k} className={`cursor-pointer rounded-[10px] border px-4 py-2 text-[15px] leading-6 transition-colors ${kind === k ? 'border-ink bg-ink text-night' : 'border-line-strong hover:border-ink has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-seal'}`}>
              <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} className="sr-only" />
              {label[k]}
            </label>
          ))}
        </div>
      </fieldset>
      <div>
        <label className="label" htmlFor="fb-body">{t('feedback.message')}</label>
        <textarea id="fb-body" className="field min-h-[160px]" maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} aria-describedby="fb-hint" aria-invalid={!!err} />
        <p id="fb-hint" className="mt-2 text-[13px] leading-5 text-fg-3">{t('feedback.messageHint')}</p>
      </div>
      <div>
        <label className="label" htmlFor="fb-email">{t('feedback.email')}</label>
        <input id="fb-email" type="email" className="field" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      </div>
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" value={website} onChange={(e) => setWebsite(e.target.value)} />
      {err && <p className="text-[14px] leading-5 text-seal-deep" role="alert">{err}</p>}
      <button type="submit" className="btn btn-primary justify-self-start" disabled={state === 'busy'}>{state === 'busy' ? t('feedback.sending') : t('feedback.send')}</button>
    </form>
  );
}
