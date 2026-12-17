import { addDreamEntry, deleteDreamEntry } from '@kdna/core';
import { NextResponse } from 'next/server';
import { HttpError, assertSameOrigin, fail, readSession } from '@/lib/server';

/** 꿈 일기 쓰기·지우기. 이메일을 확인한 본인의 일기만 다룬다. */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const session = await readSession();
    if (!session) throw new HttpError(401, 'unauthenticated');
    const row = await addDreamEntry(session, (await req.json()) as Record<string, unknown>);
    return NextResponse.json({ id: row.id, symbols: row.symbols });
  } catch (e) {
    return fail(e);
  }
}
export async function DELETE(req: Request) {
  try {
    assertSameOrigin(req);
    const session = await readSession();
    if (!session) throw new HttpError(401, 'unauthenticated');
    const id = new URL(req.url).searchParams.get('id') ?? '';
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new HttpError(404, 'not_found');
    await deleteDreamEntry(session, id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
