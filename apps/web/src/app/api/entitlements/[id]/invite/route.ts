import { createLoveInvite, env } from '@kdna/core';
import { isLocale } from '@kdna/i18n/locales';
import { NextResponse } from 'next/server';
import { HttpError, assertSameOrigin, fail, readSession } from '@/lib/server';

/** 궁합 초대 링크(7일, 한 번만 사용). 주문한 본인만 만들 수 있고, 링크는 화면에만 보여준다. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, 'not_found');
    const body = (await req.json().catch(() => ({}))) as { locale?: string };
    const inv = await createLoveInvite(id, await readSession());
    const locale = isLocale(String(body.locale)) ? String(body.locale) : 'en';
    return NextResponse.json({ url: `${env().APP_URL}/${locale}/invite/${inv.token}`, expiresAt: inv.expiresAt.toISOString() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return fail(e);
  }
}
