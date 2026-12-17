import { createOrder } from '@kdna/core';
import { isLocale } from '@kdna/i18n/locales';
import { NextResponse } from 'next/server';
import { HttpError, assertSameOrigin, clientIp, fail, readSession } from '@/lib/server';

const CONSENT_VERSION = '2026-12-draft';

/** 주문 생성. 가격은 서버가 상품 버전에서 읽는다(클라이언트가 보낸 금액은 받지 않는다). */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const session = await readSession();
    if (!session) throw new HttpError(401, 'unauthenticated');
    const body = (await req.json()) as { productId?: string; locale?: string; input?: Record<string, unknown>; consents?: { terms?: boolean; privacy?: boolean }; couponCode?: string };
    if (!body.consents?.terms || !body.consents?.privacy) throw new HttpError(400, 'consents');
    const order = await createOrder({
      session, productId: String(body.productId ?? ''), locale: isLocale(String(body.locale)) ? String(body.locale) : 'en',
      input: body.input ?? {}, ip: await clientIp(), couponCode: body.couponCode ? String(body.couponCode) : null,
      consents: [{ kind: 'terms', version: CONSENT_VERSION }, { kind: 'privacy', version: CONSENT_VERSION }, { kind: 'cross_border', version: CONSENT_VERSION }],
    });
    return NextResponse.json({ orderNo: order.publicNo });
  } catch (e) {
    return fail(e);
  }
}
