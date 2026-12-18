import { adminListTickets, can, maskEmail } from '@kdna/core';
import Link from 'next/link';
import { Denied, Empty, Note, PageHead, Panel, Status } from '@/components/admin-ui';
import { pageAdmin, when } from '@/lib/admin';
import { answerTicketAction } from '../../actions';

export default async function Tickets({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const admin = await pageAdmin('tickets.read');
  if (!admin) return <Denied />;
  const { msg } = await searchParams;
  const tickets = await adminListTickets();
  const write = can(admin.role, 'tickets.write');
  return (
    <>
      <PageHead title="문의·환불 요청" sub={`열림 ${tickets.filter((x) => x.status === 'open').length}건`} />
      {msg === 'saved' && <Note>답변을 저장했습니다</Note>}
      <Panel pad={false}>
        {tickets.length === 0 ? <Empty>들어온 문의가 없습니다</Empty> : (
          <ul className="[&>li]:border-b [&>li]:border-line [&>li:last-child]:border-b-0">
            {tickets.map((k) => (
              <li key={k.id} className="grid gap-3 px-5 py-4 lg:grid-cols-[180px_minmax(0,1fr)_minmax(0,1fr)]">
                <div>
                  <p className="font-medium">{k.kind === 'refund' ? '환불 요청' : k.kind === 'feedback:translation' ? '번역 제보' : k.kind === 'feedback:bug' ? '오류 제보' : k.kind.startsWith('feedback') ? '의견' : '문의'} <Status value={k.status} /></p>
                  <p className="text-[13px] text-fg-2">{k.email ? maskEmail(k.email) : '이메일 없음'}, {k.locale}</p>
                  <p className="tnum text-[12px] text-fg-3">{when(k.createdAt)}</p>
                  {k.orderId && <Link href={`/admin/orders/${k.orderId}`} className="text-[13px] underline underline-offset-4">주문 보기</Link>}
                </div>
                <p className="whitespace-pre-line">{k.body}</p>
                <div>
                  {k.answer && <p className="whitespace-pre-line text-fg-2">{k.answer}</p>}
                  {write && k.status === 'open' && k.kind !== 'refund' && (
                    <form action={answerTicketAction} className="grid gap-2">
                      <input type="hidden" name="ticketId" value={k.id} />
                      <textarea name="answer" required minLength={2} aria-label="답변" className="field min-h-[72px] text-[13px]" />
                      <button className="btn btn-quiet btn-sm justify-self-start">답변 저장</button>
                    </form>
                  )}
                  {k.status === 'open' && k.kind === 'refund' && <p className="text-[13px] text-fg-3">환불 실행·반려는 주문 화면에서 합니다</p>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </>
  );
}
