import { env, handlePaymentReturn } from '@kdna/core';
import { db, eq, t } from '@kdna/db';
import { NextResponse } from 'next/server';

/**
 * 결제 후 브라우저가 돌아오는 곳. 여기 도착했다는 사실은 승인 증거가 아니다.
 * 서버가 PG 에 승인·조회를 요청하고 주문번호·금액·통화·상점을 대조한 뒤에만 결제를 확정한다.
 */
export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const url = new URL(req.url);
  const q = Object.fromEntries(url.searchParams);
  const orderNo = q.o ?? q.orderId ?? '';
  const [order] = await db().select({ locale: t.orders.locale }).from(t.orders).where(eq(t.orders.publicNo, orderNo));
  const dest = new URL(`${env().APP_URL}/${order?.locale ?? 'en'}/order/${encodeURIComponent(orderNo)}`);
  if (!order) return NextResponse.redirect(new URL(`${env().APP_URL}/en`), 303);
  if (q.result === 'success') {
    try {
      await handlePaymentReturn((await params).provider, orderNo, q);
    } catch (e) {
      console.error('payment return', e);
    }
  }
  // 결과는 주문 화면이 DB 상태로 보여준다(주소에 결과를 싣지 않는다).
  return NextResponse.redirect(dest, 303);
}
