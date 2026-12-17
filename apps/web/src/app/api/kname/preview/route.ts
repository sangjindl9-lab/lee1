import { consumeFree } from '@kdna/core';
import { KNameInput, generateFreeName } from '@kdna/engines/kname';
import { NextResponse } from 'next/server';
import { assertSameOrigin, clientIp, fail } from '@/lib/server';

/** 무료 이름 1개. 결제 전에는 DB 에 유료 데이터를 만들지 않는다(사용 횟수만 센다). */
export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const body = (await req.json()) as { input?: unknown };
    const input = KNameInput.parse(body.input);
    const quota = await consumeFree('kname_preview', await clientIp());
    if (!quota.allowed) return NextResponse.json({ error: 'limit_reached' }, { status: 429 });
    const { candidate, engineVersion } = generateFreeName(input);
    return NextResponse.json({ candidate, engineVersion, remaining: quota.remaining });
  } catch (e) {
    return fail(e);
  }
}
