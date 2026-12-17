// outbox → 큐. 결제 확정과 같은 트랜잭션에 쓰인 이벤트를 꺼내 처리한다.
// 큐에 넣는 일은 jobId 로 멱등이라, 여기서 죽었다가 다시 돌아도 중복 실행되지 않는다.
import { db, eq, sql, t } from '@kdna/db';
import { fulfillQueue } from './infra';
import { sendEmail } from './mail';

export async function enqueueFulfill(jobId: string): Promise<void> {
  // 같은 jobId 가 큐에 끝난 상태로 남아 있으면 새로 넣을 수 없으므로 먼저 치운다. 대기·실행 중이면 그대로 둔다.
  const existing = await fulfillQueue().getJob(`fulfill-${jobId}`);
  if (existing) {
    const state = await existing.getState();
    if (state !== 'completed' && state !== 'failed') return;
    await existing.remove();
  }
  await fulfillQueue().add('fulfill', { jobId }, {
    jobId: `fulfill-${jobId}`, attempts: 5, backoff: { type: 'exponential', delay: 5_000 },
    removeOnComplete: { age: 3600, count: 1000 }, removeOnFail: false,
  });
}

export async function relayOutbox(batch = 20): Promise<number> {
  // SKIP LOCKED: 워커가 여러 개여도 같은 이벤트를 동시에 집지 않는다.
  const picked = await db().execute<{ id: string; topic: string; payload: Record<string, string> }>(sql`
    update outbox_events set attempts = attempts + 1
    where id in (select id from outbox_events where dispatched_at is null order by created_at limit ${batch} for update skip locked)
    returning id, topic, payload`);
  let done = 0;
  for (const ev of picked.rows) {
    try {
      if (ev.topic === 'fulfill') {
        await enqueueFulfill(ev.payload.jobId!);
      } else if (ev.topic === 'email.order_paid') {
        const [order] = await db().select().from(t.orders).where(eq(t.orders.id, ev.payload.orderId!));
        if (order) {
          await sendEmail({
            orderId: order.id, to: order.email, template: 'order_paid', locale: order.locale, dedupeKey: `order_paid:${order.id}`,
            vars: { orderNo: order.publicNo, total: formatMoney(order.totalMinor, order.currency, order.locale), date: (order.paidAt ?? new Date()).toISOString().slice(0, 10) },
          });
        }
      }
      // admin.alert 등 나머지 주제는 관리자 화면이 outbox 를 직접 읽는다.
      await db().update(t.outboxEvents).set({ dispatchedAt: new Date() }).where(eq(t.outboxEvents.id, ev.id));
      done++;
    } catch {
      // dispatched_at 이 비어 있으므로 다음 주기에 다시 시도한다.
    }
  }
  return done;
}

const ZERO_DECIMAL = new Set(['KRW', 'JPY']);
export function formatMoney(minor: number, currency: string, locale: string): string {
  const value = ZERO_DECIMAL.has(currency) ? minor : minor / 100;
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(value);
}
