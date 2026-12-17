import { requestEmailOtp } from '@kdna/core';
import { isLocale } from '@kdna/i18n/locales';
import { NextResponse } from 'next/server';
import { assertSameOrigin, clientIp, fail } from '@/lib/server';

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const { email, locale } = (await req.json()) as { email?: string; locale?: string };
    await requestEmailOtp(String(email ?? ''), isLocale(String(locale)) ? String(locale) : 'en', await clientIp());
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
