import { getOrderForSession, resendResultEmail } from '@kdna/core';
import { and, count, db, eq, t } from '@kdna/db';
import { NextResponse } from 'next/server';
import { HttpError, assertSameOrigin, fail, readSession } from '@/lib/server';

/** 결과 메일 재발송(하루 3회까지). 생성 API 는 다시 부르지 않는다. */
export async function POST(req: Request, { params }: { params: Promise<{ ref: string }> }) {
  try {
    assertSameOrigin(req);
    const order = await getOrderForSession((await params).ref, await readSession());
    const [ent] = await db().select().from(t.entitlements).where(and(eq(t.entitlements.orderId, order.id), eq(t.entitlements.status, 'FULFILLED')));
    if (!ent) throw new HttpError(409, 'invalid_state');
    const [sent] = await db().select({ n: count() }).from(t.emailMessages).where(and(eq(t.emailMessages.orderId, order.id), eq(t.emailMessages.template, 'result_ready')));
    const n = sent?.n ?? 0;
    if (n >= 4) throw new HttpError(429, 'rate_limited');
    await resendResultEmail(ent.id, n);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
