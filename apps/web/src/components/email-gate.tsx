'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { useRouter } from '@/i18n/navigation';

/** 이메일 소유 확인(6자리 코드). 확인되면 같은 화면을 다시 그린다. */
export function EmailGate({ title }: { title: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const router = useRouter();
  const uid = useId();
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [phase, setPhase] = useState<'email' | 'code'>('email');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function call(url: string, body: unknown, then: () => void) {
    if (busy) return;
    setBusy(true); setError(null);
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) setError(t.has(`errors.${json.error}`) ? t(`errors.${json.error}`) : t('errors.generic'));
      else then();
    } catch { setError(t('errors.offline')); } finally { setBusy(false); }
  }
  return (
    <div className="card mx-auto max-w-[480px] p-6">
      <h1 className="text-[24px] leading-8">{title}</h1>
      <div className="mt-6">
        <label className="label" htmlFor={`${uid}-e`}>{t('checkout.emailLabel')}</label>
        <input id={`${uid}-e`} type="email" autoComplete="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} disabled={phase === 'code'} />
        {phase === 'email' ? (
          <button type="button" className="btn btn-primary mt-4" disabled={busy || !email.includes('@')} onClick={() => call('/api/auth/otp/request', { email, locale }, () => setPhase('code'))}>{busy ? t('checkout.sendingCode') : t('checkout.sendCode')}</button>
        ) : (
          <div className="mt-6">
            <label className="label" htmlFor={`${uid}-c`}>{t('checkout.codeLabel')}</label>
            <input id={`${uid}-c`} className="field tnum max-w-[200px]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
            <p className="hint">{t('checkout.codeSent', { email })}</p>
            <button type="button" className="btn btn-primary mt-4" disabled={busy || code.length !== 6} onClick={() => call('/api/auth/otp/verify', { email, code, locale }, () => router.refresh())}>{busy ? t('checkout.verifying') : t('checkout.verify')}</button>
          </div>
        )}
        {error && <p className="mt-4 text-[14px] leading-5 text-seal-deep" role="alert">{error}</p>}
      </div>
    </div>
  );
}
