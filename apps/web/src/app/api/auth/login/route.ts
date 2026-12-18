import { loginWithPassword } from '@kdna/core';
import { isLocale } from '@kdna/i18n/locales';
import { NextResponse } from 'next/server';
import { assertSameOrigin, clientIp, fail, setSessionCookie } from '@/lib/server';

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const b = (await req.json()) as { email?: string; password?: string; locale?: string };
    const { token, session } = await loginWithPassword({
      email: String(b.email ?? ''), password: String(b.password ?? ''), locale: isLocale(String(b.locale)) ? String(b.locale) : 'en',
      userAgent: req.headers.get('user-agent'), ip: await clientIp(),
    });
    await setSessionCookie(token);
    return NextResponse.json({ ok: true, email: session.email });
  } catch (e) {
    return fail(e);
  }
}
