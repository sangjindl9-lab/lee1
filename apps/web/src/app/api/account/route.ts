import { deleteMyData, exportMyData } from '@kdna/core';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { HttpError, SESSION_COOKIE, assertSameOrigin, fail, readSession } from '@/lib/server';

/** 내 정보 사본(JSON). 이메일을 확인한 본인만. */
export async function GET() {
  try {
    const session = await readSession();
    if (!session) throw new HttpError(401, 'unauthenticated');
    return new NextResponse(JSON.stringify(await exportMyData(session), null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Disposition': 'attachment; filename="korea-dna-my-data.json"', 'Cache-Control': 'private, no-store' } });
  } catch (e) {
    return fail(e);
  }
}
/** 내 정보 삭제. 확인 문구를 함께 보내야 한다. */
export async function DELETE(req: Request) {
  try {
    assertSameOrigin(req);
    const session = await readSession();
    if (!session) throw new HttpError(401, 'unauthenticated');
    const body = (await req.json().catch(() => ({}))) as { confirm?: string };
    if (body.confirm !== 'DELETE') throw new HttpError(400, 'invalid');
    const jar = await cookies();
    const out = await deleteMyData(session, jar.get(SESSION_COOKIE)!.value);
    jar.delete(SESSION_COOKIE);
    return NextResponse.json(out);
  } catch (e) {
    return fail(e);
  }
}
