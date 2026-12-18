import { registerWithCode } from '@kdna/core';
import { isLocale } from '@kdna/i18n/locales';
import { NextResponse } from 'next/server';
import { assertSameOrigin, fail, setSessionCookie } from '@/lib/server';

/** 가입 또는 비밀번호 재설정: 이메일 코드가 맞아야 비밀번호가 정해진다. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const b = (await req.json()) as { email?: string; code?: string; password?: string; locale?: string; name?: string };
    const { token, session, created } = await registerWithCode({
      email: String(b.email ?? ''), code: String(b.code ?? ''), password: String(b.password ?? ''),
      locale: isLocale(String(b.locale)) ? String(b.locale) : 'en', userAgent: req.headers.get('user-agent'), displayName: b.name ? String(b.name) : null,
    });
    await setSessionCookie(token);
    return NextResponse.json({ ok: true, email: session.email, created });
  } catch (e) {
    return fail(e);
  }
}
