'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useId, useState } from 'react';
import { Link } from '@/i18n/navigation';

function useCall() {
  const t = useTranslations();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function call(url: string, body: unknown): Promise<boolean> {
    if (busy) return false;
    setBusy(true); setError(null);
    try {
      const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (res.ok) return true;
      const code = ((await res.json().catch(() => ({}))) as { error?: string }).error;
      setError(code === 'wrong_login' ? t('member.wrongLogin') : code === 'weak_password' ? t('member.weakPassword') : code && t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic'));
      return false;
    } catch { setError(t('errors.offline')); return false; } finally { setBusy(false); }
  }
  return { busy, error, call, setError };
}

/** 로그인한 뒤에는 화면 전체를 새로 받아 머리말의 로그인 상태까지 바뀌게 한다. */
function go(locale: string, next?: string) {
  const safe = next && /^\/[a-zA-Z0-9\-_/]*$/.test(next) ? next : '/account';
  window.location.assign(`/${locale}${safe}`);
}

export function LoginForm({ next }: { next?: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const uid = useId();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const { busy, error, call } = useCall();
  return (
    <form className="card mx-auto max-w-[480px] p-6" onSubmit={async (e) => { e.preventDefault(); if (await call('/api/auth/login', { email, password, locale })) go(locale, next); }}>
      <h1 className="text-[24px] leading-8">{t('member.loginTitle')}</h1>
      <div className="mt-6">
        <label className="label" htmlFor={`${uid}-e`}>{t('checkout.emailLabel')}</label>
        <input id={`${uid}-e`} type="email" autoComplete="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} required />
      </div>
      <div className="mt-4">
        <label className="label" htmlFor={`${uid}-p`}>{t('member.password')}</label>
        <input id={`${uid}-p`} type="password" autoComplete="current-password" className="field" value={password} onChange={(e) => setPassword(e.target.value)} required />
      </div>
      {error && <p className="mt-4 text-[14px] leading-5 text-seal-deep" role="alert">{error}</p>}
      <button type="submit" className="btn btn-primary mt-6" disabled={busy || !email.includes('@') || !password}>{t('member.login')}</button>
      <div className="mt-6 grid gap-2 border-t border-line pt-4 text-[14px] leading-5">
        <p className="text-fg-2">{t('member.noAccount')} <Link href={next ? `/signup?next=${encodeURIComponent(next)}` : '/signup'} className="text-fg underline underline-offset-4">{t('member.signup')}</Link></p>
        <p><Link href="/signup?reset=1" className="text-fg-2 underline underline-offset-4 hover:text-fg">{t('member.forgot')}</Link></p>
      </div>
    </form>
  );
}

/** 가입과 비밀번호 재설정은 같은 흐름이다: 이메일로 받은 코드가 맞아야 비밀번호가 정해진다. */
export function SignupForm({ reset = false, next }: { reset?: boolean; next?: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const uid = useId();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [phase, setPhase] = useState<'form' | 'code'>('form');
  const { busy, error, call, setError } = useCall();
  const sendCode = async () => {
    if (password.length < 8) { setError(t('member.weakPassword')); return; }
    if (await call('/api/auth/otp/request', { email, locale })) setPhase('code');
  };
  const finish = async () => { if (await call('/api/auth/register', { email, code, password, locale, name })) go(locale, next); };
  return (
    <form className="card mx-auto max-w-[480px] p-6" onSubmit={(e) => { e.preventDefault(); void (phase === 'form' ? sendCode() : finish()); }}>
      <h1 className="text-[24px] leading-8">{reset ? t('member.resetTitle') : t('member.signupTitle')}</h1>
      {!reset && <p className="mt-2 text-[15px] leading-6 text-fg-2">{t('member.signupLead')}</p>}
      <div className="mt-6">
        <label className="label" htmlFor={`${uid}-e`}>{t('checkout.emailLabel')}</label>
        <input id={`${uid}-e`} type="email" autoComplete="email" className="field" value={email} onChange={(e) => setEmail(e.target.value)} disabled={phase === 'code'} required />
      </div>
      <div className="mt-4">
        <label className="label" htmlFor={`${uid}-p`}>{t('member.password')}</label>
        <input id={`${uid}-p`} type="password" autoComplete="new-password" className="field" minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} disabled={phase === 'code'} required aria-describedby={`${uid}-ph`} />
        <p id={`${uid}-ph`} className="hint">{t('member.passwordHint')}</p>
      </div>
      {!reset && (
        <div className="mt-4">
          <label className="label" htmlFor={`${uid}-n`}>{t('member.name')}</label>
          <input id={`${uid}-n`} autoComplete="name" className="field" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} disabled={phase === 'code'} />
        </div>
      )}
      {phase === 'code' && (
        <div className="mt-6 border-t border-line pt-4">
          <label className="label" htmlFor={`${uid}-c`}>{t('checkout.codeLabel')}</label>
          <input id={`${uid}-c`} className="field tnum max-w-[200px]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} autoFocus />
          <p className="hint">{t('checkout.codeSent', { email })}</p>
        </div>
      )}
      {error && <p className="mt-4 text-[14px] leading-5 text-seal-deep" role="alert">{error}</p>}
      <div className="mt-6 flex flex-wrap items-center gap-3">
        {phase === 'form'
          ? <button type="submit" className="btn btn-primary" disabled={busy || !email.includes('@') || !password}>{busy ? t('checkout.sendingCode') : t('checkout.sendCode')}</button>
          : (<>
              <button type="submit" className="btn btn-primary" disabled={busy || code.length !== 6}>{reset ? t('member.savePassword') : t('member.createAccount')}</button>
              <button type="button" className="btn btn-quiet" disabled={busy} onClick={() => { setPhase('form'); setCode(''); }}>{t('checkout.changeEmail')}</button>
            </>)}
      </div>
      <p className="mt-6 border-t border-line pt-4 text-[14px] leading-5 text-fg-2">{t('member.haveAccount')} <Link href="/login" className="text-fg underline underline-offset-4">{t('member.login')}</Link></p>
    </form>
  );
}

export function LogoutButton({ className = 'btn btn-quiet' }: { className?: string }) {
  const t = useTranslations();
  const locale = useLocale();
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className={className} disabled={busy} onClick={async () => {
      setBusy(true);
      await fetch('/api/auth/logout', { method: 'POST' }).catch(() => null);
      window.location.assign(`/${locale}`);
    }}>{t('member.logout')}</button>
  );
}
