import { addToCart, cartCount, removeFromCart } from '@kdna/core';
import { NextResponse } from 'next/server';
import { assertSameOrigin, fail, readSession } from '@/lib/server';

/** 담기. 입력은 주문과 같은 검사를 거친다(가격은 결제할 때 서버가 다시 읽는다). */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const session = await readSession();
    const b = (await req.json()) as { productId?: string; input?: Record<string, unknown> };
    await addToCart(session, String(b.productId ?? ''), b.input ?? {});
    return NextResponse.json({ ok: true, count: await cartCount(session) });
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request) {
  try {
    assertSameOrigin(req);
    const session = await readSession();
    const b = (await req.json()) as { id?: string };
    await removeFromCart(session, String(b.id ?? ''));
    return NextResponse.json({ ok: true, count: await cartCount(session) });
  } catch (e) {
    return fail(e);
  }
}
