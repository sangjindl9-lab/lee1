import { startPayment } from '@kdna/core';
import { NextResponse } from 'next/server';
import { HttpError, assertSameOrigin, fail, readSession } from '@/lib/server';

export async function POST(req: Request, { params }: { params: Promise<{ ref: string }> }) {
  try {
    assertSameOrigin(req);
    const session = await readSession();
    if (!session) throw new HttpError(401, 'unauthenticated');
    const { provider } = (await req.json()) as { provider?: string };
    const { start } = await startPayment((await params).ref, String(provider ?? ''), session);
    return NextResponse.json({ start });
  } catch (e) {
    return fail(e);
  }
}
