import { checkoutCart } from '@kdna/core';
import { isLocale } from '@kdna/i18n/locales';
import { NextResponse } from 'next/server';
import { HttpError, assertSameOrigin, clientIp, fail, readSession } from '@/lib/server';

const CONSENT_VERSION = '2026-12-draft';

/** 장바구니 전체를 한 주문으로 만든다. 결제는 이어서 /api/orders/[ref]/pay 로 시작한다. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const session = await readSession();
    const b = (await req.json()) as { locale?: string; consents?: { terms?: boolean; privacy?: boolean } };
    if (!b.consents?.terms || !b.consents?.privacy) throw new HttpError(400, 'consents');
    const order = await checkoutCart({
      session, locale: isLocale(String(b.locale)) ? String(b.locale) : 'en', ip: await clientIp(),
      consents: [{ kind: 'terms', version: CONSENT_VERSION }, { kind: 'privacy', version: CONSENT_VERSION }, { kind: 'cross_border', version: CONSENT_VERSION }],
    });
    return NextResponse.json({ orderNo: order.publicNo });
  } catch (e) {
    return fail(e);
  }
}
