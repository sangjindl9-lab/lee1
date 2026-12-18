import { createFeedback, FeedbackError, hashToken, redis } from '@kdna/core';
import { isLocale } from '@kdna/i18n/locales';
import { NextResponse } from 'next/server';
import { assertSameOrigin, clientIp, fail } from '@/lib/server';

/** 의견·번역 제보. 로그인 없이 받되 같은 주소에서 한 시간에 5건까지만 받는다. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const b = (await req.json()) as { kind?: string; body?: string; email?: string; locale?: string; page?: string; website?: string };
    if (b.website) return NextResponse.json({ ok: true }); // 자동 입력 봇용 숨은 칸
    const ip = await clientIp();
    const key = `rl:feedback:${hashToken(ip ?? 'none')}`;
    const n = await redis().incr(key);
    if (n === 1) await redis().expire(key, 3600);
    if (n > 5) return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
    await createFeedback({ kind: String(b.kind ?? 'other'), body: String(b.body ?? ''), email: b.email ? String(b.email) : null, locale: isLocale(String(b.locale)) ? String(b.locale) : 'en', page: b.page ? String(b.page) : null });
    return NextResponse.json({ ok: true });
  } catch (e) {
    if (e instanceof FeedbackError) return NextResponse.json({ error: e.code }, { status: 422 });
    return fail(e);
  }
}
