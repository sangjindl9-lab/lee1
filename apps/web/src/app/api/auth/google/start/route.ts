import { env } from '@kdna/core';
import { isLocale } from '@kdna/i18n/locales';
import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { GOOGLE_COOKIE, googleEnabled, googleRedirectUri, safeNext } from '@/lib/google';

export const dynamic = 'force-dynamic';

/** Google 동의 화면으로 보낸다. state·nonce·PKCE 검증값은 10분짜리 httpOnly 쿠키에 둔다. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const locale = isLocale(url.searchParams.get('locale') ?? '') ? url.searchParams.get('locale')! : 'en';
  const origin = new URL(env().APP_URL).origin;
  if (!googleEnabled()) return NextResponse.redirect(`${origin}/${locale}/login`);
  const state = randomBytes(24).toString('base64url');
  const nonce = randomBytes(24).toString('base64url');
  const verifier = randomBytes(48).toString('base64url');
  (await cookies()).set(GOOGLE_COOKIE, JSON.stringify({ state, nonce, verifier, locale, next: safeNext(url.searchParams.get('next')) }), {
    httpOnly: true, sameSite: 'lax', secure: origin.startsWith('https://'), path: '/api/auth/google', maxAge: 600,
  });
  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.search = new URLSearchParams({
    client_id: env().GOOGLE_CLIENT_ID, redirect_uri: googleRedirectUri(), response_type: 'code', scope: 'openid email profile',
    state, nonce, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account',
  }).toString();
  return NextResponse.redirect(auth.toString());
}
