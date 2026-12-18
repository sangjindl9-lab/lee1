import { env, loginWithGoogle } from '@kdna/core';
import { timingSafeEqual } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { GOOGLE_COOKIE, googleEnabled, googleRedirectUri, safeNext } from '@/lib/google';
import { setSessionCookie } from '@/lib/server';

export const dynamic = 'force-dynamic';

const same = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * Google 에서 돌아온 요청. 주소의 값은 믿지 않는다: state 를 쿠키와 대조하고, 코드를 Google 토큰 엔드포인트에서
 * 직접 교환해 받은 ID 토큰의 발급자·대상·만료·nonce 를 확인한 뒤에만 로그인시킨다.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const origin = new URL(env().APP_URL).origin;
  const jar = await cookies();
  let saved: { state?: string; nonce?: string; verifier?: string; locale?: string; next?: string } = {};
  try { saved = JSON.parse(jar.get(GOOGLE_COOKIE)?.value ?? '{}'); } catch { /* 깨진 쿠키는 빈 값으로 본다 */ }
  jar.delete({ name: GOOGLE_COOKIE, path: '/api/auth/google' });
  const locale = saved.locale ?? 'en';
  const failed = () => NextResponse.redirect(`${origin}/${locale}/login?google=failed`);
  try {
    const code = url.searchParams.get('code');
    const state = url.searchParams.get('state');
    if (!googleEnabled() || !code || !state || !saved.state || !saved.nonce || !saved.verifier || !same(state, saved.state)) return failed();
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: env().GOOGLE_CLIENT_ID, client_secret: env().GOOGLE_CLIENT_SECRET, redirect_uri: googleRedirectUri(), grant_type: 'authorization_code', code_verifier: saved.verifier }),
    });
    if (!res.ok) return failed();
    const { id_token: idToken } = (await res.json()) as { id_token?: string };
    const part = idToken?.split('.')[1];
    if (!part) return failed();
    // ID 토큰은 방금 TLS 로 Google 에서 직접 받은 것이다. 내용(발급자·대상·만료·nonce)을 확인한다.
    const c = JSON.parse(Buffer.from(part, 'base64url').toString('utf8')) as { iss?: string; aud?: string; exp?: number; nonce?: string; sub?: string; email?: string; email_verified?: boolean | string; name?: string };
    const okIss = c.iss === 'https://accounts.google.com' || c.iss === 'accounts.google.com';
    if (!okIss || c.aud !== env().GOOGLE_CLIENT_ID || !c.exp || c.exp * 1000 < Date.now() || !c.nonce || !same(c.nonce, saved.nonce) || !c.sub || !c.email) return failed();
    const { token } = await loginWithGoogle({
      sub: c.sub, email: c.email, emailVerified: c.email_verified === true || c.email_verified === 'true', name: c.name ?? null,
      locale, userAgent: req.headers.get('user-agent'),
    });
    await setSessionCookie(token);
    return NextResponse.redirect(`${origin}/${locale}${safeNext(saved.next)}`);
  } catch (e) {
    console.error('google login failed', (e as Error).message);
    return failed();
  }
}
