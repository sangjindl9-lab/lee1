import { env, redis } from '@kdna/core';
import { db, sql } from '@kdna/db';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';
/** 의존 자원(DB·Redis)과 워커 하트비트까지 확인한다. */
export async function GET() {
  const out: Record<string, unknown> = { mode: env().APP_MODE };
  let ok = true;
  try { await db().execute(sql`select 1`); out.db = true; } catch { out.db = false; ok = false; }
  try {
    const hb = await redis().get('kdna:worker:heartbeat');
    out.redis = true;
    out.workerAgeMs = hb ? Date.now() - Number(hb) : null;
    out.worker = hb !== null;
  } catch { out.redis = false; ok = false; }
  return NextResponse.json({ ok, ...out }, { status: ok ? 200 : 503 });
}
