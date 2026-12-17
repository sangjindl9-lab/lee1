import { adminDashboard } from '@kdna/core';
import { and, db, desc, eq, inArray, t } from '@kdna/db';
import Link from 'next/link';
import { Denied, PageHead, Panel, Stat, Status, Table, Empty } from '@/components/admin-ui';
import { pageAdmin, when, won } from '@/lib/admin';

/** 현황: 지금 조치가 필요한 것을 먼저 보여준다. 수치는 모두 DB 에서 센 값이다. */
export default async function Dashboard() {
  if (!(await pageAdmin('dashboard.read'))) return <Denied />;
  const { stats: s, byLocale, queue } = await adminDashboard();
  const failed = await db().select({ job: t.generationJobs, orderId: t.entitlements.orderId }).from(t.generationJobs).innerJoin(t.entitlements, eq(t.entitlements.id, t.generationJobs.entitlementId))
    .where(eq(t.generationJobs.status, 'FAILED_FINAL')).orderBy(desc(t.generationJobs.updatedAt)).limit(8);
  const attention = await db().select().from(t.orders).where(inArray(t.orders.status, ['REFUND_REQUESTED', 'DISPUTED'])).orderBy(desc(t.orders.updatedAt)).limit(8);
  const mismatch = await db().select({ a: t.paymentAttempts, no: t.orders.publicNo }).from(t.paymentAttempts).innerJoin(t.orders, eq(t.orders.id, t.paymentAttempts.orderId))
    .where(and(eq(t.paymentAttempts.status, 'MISMATCH'))).orderBy(desc(t.paymentAttempts.updatedAt)).limit(5);
  const net = (s.gross_usd_minor ?? 0) - (s.refunds_usd_minor ?? 0);
  const top = Math.max(1, ...byLocale.map((l) => l.minor));
  const todo = failed.length + attention.length + mismatch.length;
  return (
    <>
      <PageHead title="현황" sub={`${when(new Date())} 기준`} />
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Stat label="순매출 (USD)" value={won(net)} note={`결제 ${won(s.gross_usd_minor ?? 0)}, 환불 ${won(s.refunds_usd_minor ?? 0)}`} />
        <Stat label="결제 완료 주문" value={s.paid ?? 0} note={`전체 주문 ${s.orders ?? 0}건`} />
        <Stat label="생성 중인 작업" value={s.jobs_open ?? 0} note={`큐 대기 ${queue.waiting ?? 0}, 실행 ${queue.active ?? 0}, 지연 ${queue.delayed ?? 0}`} />
        <Stat label="조치 필요" value={todo} alert={todo > 0} note="최종 실패, 환불 요청, 금액 불일치" />
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <Stat label="결제 확인 중" value={s.confirming ?? 0} />
        <Stat label="입력 대기 항목" value={s.waiting_input ?? 0} />
        <Stat label="메일 실패" value={s.emails_failed ?? 0} alert={(s.emails_failed ?? 0) > 0} note={`발송 ${s.emails_sent ?? 0}`} />
        <Stat label="열린 문의" value={s.tickets_open ?? 0} />
        <Stat label="오늘 무료 사용" value={s.free_today ?? 0} />
        <Stat label="AI 비용 (USD)" value={won(s.ai_cost_cents ?? 0)} note="기록된 실제 비용" />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <Panel title="조치가 필요한 항목" pad={false}>
          {todo === 0 ? <Empty>지금 조치할 것이 없습니다</Empty> : (
            <Table head={['종류', '대상', '내용', '시각']}>
              {failed.map(({ job, orderId }) => (
                <tr key={job.id}><td><Status value="FAILED_FINAL" /></td><td><Link className="underline underline-offset-4" href={`/admin/orders/${orderId}`}>{job.serviceCode}</Link></td><td className="max-w-[220px] truncate text-fg-2" title={job.lastError ?? ''}>{job.lastError}</td><td className="tnum whitespace-nowrap text-fg-3">{when(job.updatedAt)}</td></tr>
              ))}
              {attention.map((o) => (
                <tr key={o.id}><td><Status value={o.status} /></td><td><Link className="tnum whitespace-nowrap underline underline-offset-4" href={`/admin/orders/${o.id}`}>{o.publicNo}</Link></td><td className="tnum text-fg-2">{won(o.totalMinor, o.currency)}</td><td className="tnum whitespace-nowrap text-fg-3">{when(o.updatedAt)}</td></tr>
              ))}
              {mismatch.map(({ a, no }) => (
                <tr key={a.id}><td><Status value="MISMATCH" /></td><td><Link className="tnum underline underline-offset-4" href={`/admin/orders/${a.orderId}`}>{no}</Link></td><td className="text-fg-2">{a.provider}, {won(a.amountMinor, a.currency)}</td><td className="tnum whitespace-nowrap text-fg-3">{when(a.updatedAt)}</td></tr>
              ))}
            </Table>
          )}
        </Panel>
        <Panel title="언어별 결제">
          {byLocale.length === 0 ? <p className="text-fg-3">아직 결제가 없습니다</p> : (
            <ul className="grid gap-2.5">
              {byLocale.map((l) => (
                <li key={l.locale} className="grid grid-cols-[48px_1fr_auto] items-center gap-3">
                  <span className="font-mono text-[13px]">{l.locale}</span>
                  <span className="block h-2 overflow-hidden rounded-[2px] bg-raised"><span className="block h-full bg-ink" style={{ width: `${Math.max(2, Math.round((l.minor / top) * 100))}%` }} /></span>
                  <span className="tnum text-end">{won(l.minor)}<span className="ms-2 text-fg-3">{l.n}건</span></span>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-4 text-[12px] text-fg-3">미발행 outbox {s.outbox_pending ?? 0}건. 워커가 멈추면 이 숫자가 쌓입니다</p>
        </Panel>
      </div>
    </>
  );
}
