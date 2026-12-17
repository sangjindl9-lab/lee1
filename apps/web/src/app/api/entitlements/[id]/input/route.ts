import { assertUploadsBelong, submitEntitlementInput } from '@kdna/core';
import { db, eq, t } from '@kdna/db';
import { isLocale } from '@kdna/i18n/locales';
import { NextResponse } from 'next/server';
import { HttpError, assertSameOrigin, fail, readSession } from '@/lib/server';

/** 결제한 묶음의 대기 항목에 정보를 채운다. 정보가 갖춰지면 그 항목의 생성이 시작된다. */
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    assertSameOrigin(req);
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, 'not_found');
    const body = (await req.json()) as { input?: unknown; locale?: string };
    // 사진 서비스: 입력에 적힌 사진이 이 항목에 올린 것인지 먼저 확인한다.
    await assertUploadsBelong(id, (body.input ?? {}) as Record<string, unknown>);
    const state = await submitEntitlementInput(id, await readSession(), body.input);
    const [row] = await db().select({ no: t.orders.publicNo }).from(t.entitlements).innerJoin(t.orders, eq(t.orders.id, t.entitlements.orderId)).where(eq(t.entitlements.id, id));
    const locale = isLocale(String(body.locale)) ? String(body.locale) : 'en';
    return NextResponse.json({ state, next: `/${locale}/order/${row!.no}` });
  } catch (e) {
    return fail(e);
  }
}
