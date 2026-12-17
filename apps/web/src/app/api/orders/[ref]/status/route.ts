import { NextResponse } from 'next/server';
import { loadOrderView } from '@/lib/order-view';
import { fail, readSession } from '@/lib/server';

/** 진행 상태 폴링. 본인 주문만 보인다. 여기서는 AI 를 부르지 않는다. */
export async function GET(_req: Request, { params }: { params: Promise<{ ref: string }> }) {
  try {
    const view = await loadOrderView((await params).ref, await readSession(), { sync: true });
    return NextResponse.json({ phase: view.phase, steps: view.steps, delayed: view.delayed, sig: view.sig }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (e) {
    return fail(e);
  }
}
