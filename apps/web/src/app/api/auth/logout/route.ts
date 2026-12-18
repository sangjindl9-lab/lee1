import { revokeSession } from '@kdna/core';
import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { SESSION_COOKIE, assertSameOrigin, clearSessionCookie, fail } from '@/lib/server';

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const token = (await cookies()).get(SESSION_COOKIE)?.value;
    if (token) await revokeSession(token);
    await clearSessionCookie();
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
