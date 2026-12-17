import { handleWebhook } from '@kdna/core';
import { NextResponse } from 'next/server';

/** PG 웹훅. 서명이 맞지 않으면 무시하고, 같은 이벤트는 한 번만 처리한다. */
export async function POST(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const rawBody = await req.text();
  const headers = Object.fromEntries([...req.headers].map(([k, v]) => [k.toLowerCase(), v]));
  try {
    const outcome = await handleWebhook((await params).provider, headers, rawBody);
    if (outcome === 'ignored_invalid') return NextResponse.json({ ok: false }, { status: 401 });
    return NextResponse.json({ ok: true, outcome });
  } catch (e) {
    console.error('webhook', e);
    // 5xx 로 답해 PG 가 다시 보내게 한다. 다시 와도 중복 제거로 안전하다.
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
