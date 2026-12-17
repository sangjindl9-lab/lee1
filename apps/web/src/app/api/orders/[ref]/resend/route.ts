import { getOrderForSession, resendResultEmail } from '@kdna/core';
import { and, count, db, eq, inArray, t } from '@kdna/db';
import { NextResponse } from 'next/server';
import { HttpError, assertSameOrigin, fail, readSession } from '@/lib/server';

/** 결과 메일 재발송(하루 3회까지). 생성 API 는 다시 부르지 않는다. */
export async function POST(req: Request, { params }: { params: Promise<{ ref: string }> }) {
  try {
    assertSameOrigin(req);
    const order = await getOrderForSession((await params).ref, await readSession());
    const want = new URL(req.url).searchParams.get('item');
    const ents = await db().select().from(t.entitlements).where(and(eq(t.entitlements.orderId, order.id), eq(t.entitlements.status, 'FULFILLED')));
    const ent = want ? ents.find((e) => e.id === want) : ents[0];
    if (!ent) throw new HttpError(409, 'invalid_state');
    const [sent] = await db().select({ n: count() }).from(t.emailMessages).where(and(eq(t.emailMessages.orderId, order.id), inArray(t.emailMessages.template, ['result_ready', 'result_ready_generic'])));
    const n = sent?.n ?? 0;
    if (n >= 3 + ents.length) throw new HttpError(429, 'rate_limited');
    await resendResultEmail(ent.id, n);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
