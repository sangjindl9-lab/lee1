import { requestRefund } from '@kdna/core';
import { NextResponse } from 'next/server';
import { HttpError, assertSameOrigin, fail, readSession } from '@/lib/server';

/** 환불 요청 접수. 여기서는 돈이 움직이지 않는다: 담당자가 확인한 뒤 결제사에 환불을 넣는다. */
export async function POST(req: Request, { params }: { params: Promise<{ ref: string }> }) {
  try {
    assertSameOrigin(req);
    const body = (await req.json()) as { reason?: string; locale?: string };
    const reason = String(body.reason ?? '').trim();
    if (reason.length < 5) throw new HttpError(400, 'invalid');
    const r = await requestRefund((await params).ref, await readSession(), reason, String(body.locale ?? 'en').slice(0, 8));
    return NextResponse.json({ ok: true, ticketId: r.ticketId });
  } catch (e) {
    return fail(e);
  }
}
