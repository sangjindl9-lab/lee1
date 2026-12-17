import { formatMoney, getProduct, quoteCoupon } from '@kdna/core';
import { NextResponse } from 'next/server';
import { assertSameOrigin, fail } from '@/lib/server';

/** 쿠폰 견적(표시용). 실제 금액은 주문을 만들 때 서버가 다시 계산한다. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = (await req.json()) as { code?: string; productId?: string; locale?: string };
    const product = await getProduct(String(body.productId ?? ''));
    const q = product ? await quoteCoupon(String(body.code ?? ''), product) : null;
    if (!product || !q) return NextResponse.json({ error: 'invalid_coupon' }, { status: 422 });
    const loc = String(body.locale ?? 'en');
    return NextResponse.json({ code: q.code, discount: formatMoney(q.discountMinor, product.currency, loc), total: formatMoney(q.totalMinor, product.currency, loc) });
  } catch (e) {
    return fail(e);
  }
}
