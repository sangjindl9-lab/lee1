import { acceptLoveInvite } from '@kdna/core';
import { NextResponse } from 'next/server';
import { assertSameOrigin, fail } from '@/lib/server';

/** 초대받은 사람이 동의하고 자기 출생 정보를 넣는다. 로그인은 필요 없고, 링크가 권한이다(한 번만 쓸 수 있다). */
export async function POST(req: Request, { params }: { params: Promise<{ token: string }> }) {
  try {
    assertSameOrigin(req);
    const body = (await req.json()) as { input?: unknown; consent?: boolean };
    await acceptLoveInvite((await params).token, body.input, body.consent === true);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
