import { env, getOrderForSession, paymentProviders } from '@kdna/core';
import { NextResponse } from 'next/server';
import { HttpError, assertSameOrigin, fail, readSession } from '@/lib/server';

/** 테스트 결제 화면의 승인·거절. 모의 결제사가 등록된 환경에서만 존재한다(운영에서는 등록 자체가 거부된다). */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    if (env().APP_MODE === 'production') throw new HttpError(404, 'not_found');
    const mock = paymentProviders().get('mock') as (ReturnType<typeof import('@kdna/payments').createMockProvider>) | undefined;
    if (!mock) throw new HttpError(404, 'not_found');
    const { orderNo, approve } = (await req.json()) as { orderNo?: string; approve?: boolean };
    const order = await getOrderForSession(String(orderNo ?? ''), await readSession());
    const { redirectUrl } = await mock.authorize(order.publicNo, !!approve);
    return NextResponse.json({ redirectUrl });
  } catch (e) {
    return fail(e);
  }
}
