import { verifyEmailOtp } from '@kdna/core';
import { isLocale } from '@kdna/i18n/locales';
import { NextResponse } from 'next/server';
import { assertSameOrigin, fail, setSessionCookie } from '@/lib/server';

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const { email, code, locale } = (await req.json()) as { email?: string; code?: string; locale?: string };
    const { token, session } = await verifyEmailOtp(String(email ?? ''), String(code ?? ''), isLocale(String(locale)) ? String(locale) : 'en', req.headers.get('user-agent'));
    await setSessionCookie(token);
    return NextResponse.json({ ok: true, email: session.email });
  } catch (e) {
    return fail(e);
  }
}
