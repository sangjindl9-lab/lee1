import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
/** 프로세스가 살아 있는지만 답한다. */
export function GET() {
  return NextResponse.json({ ok: true });
}
