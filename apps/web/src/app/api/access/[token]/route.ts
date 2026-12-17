import { env, redeemResultAccessToken } from '@kdna/core';
import { db, eq, t } from '@kdna/db';
import { NextResponse } from 'next/server';
import { setSessionCookie } from '@/lib/server';

/** 메일의 만료형 링크 → 세션을 만들고 주문 화면으로 보낸다. 만료·무효 링크는 이메일 확인 화면으로 보낸다. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const r = await redeemResultAccessToken((await params).token, 'en', req.headers.get('user-agent'));
  if (!r) return NextResponse.redirect(new URL(`${env().APP_URL}/en/orders?expired=1`), 303);
  const [order] = await db().select({ no: t.orders.publicNo, locale: t.orders.locale }).from(t.orders).where(eq(t.orders.id, r.orderId));
  await setSessionCookie(r.token);
  const res = NextResponse.redirect(new URL(`${env().APP_URL}/${order?.locale ?? 'en'}/order/${order?.no ?? ''}`), 303);
  res.headers.set('Referrer-Policy', 'no-referrer');
  return res;
}
