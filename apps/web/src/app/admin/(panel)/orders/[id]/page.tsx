import { adminOrderDetail, can, maskEmail, OrderError } from '@kdna/core';
import { randomUUID } from 'node:crypto';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Denied, Empty, Note, PageHead, Panel, Status, Table } from '@/components/admin-ui';
import { pageAdmin, when, won } from '@/lib/admin';
import { refundAction, rejectRefundAction, resendEmailAction, retryJobAction } from '../../../actions';

const MSG: Record<string, string> = {
  refund_confirmed: '결제사에서 환불이 확정되었습니다. 고객에게 확정 안내 메일을 보냈습니다', refund_submitted: '결제사에 환불을 넣었지만 결과가 아직 확정되지 않았습니다. 다시 누르지 말고 대조를 기다리세요',
  refund_failed: '결제사가 환불을 거절했습니다', refund_duplicate: '이미 처리된 요청입니다', refund_nothing_to_refund: '환불할 금액이 없습니다',
  rejected: '환불 요청을 반려했습니다', resent: '결과 메일을 다시 보냈습니다', reason: '환불 사유를 적어 주세요',
};

/** 주문 상세. 개인 결과 본문과 사진 원본은 여기서 보여주지 않는다(상태와 메타만). */
export default async function OrderDetail({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ msg?: string }> }) {
  const admin = await pageAdmin('orders.read');
  if (!admin) return <Denied />;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let d;
  try { d = await adminOrderDetail(id); } catch (e) { if (e instanceof OrderError) notFound(); throw e; }
  const { msg } = await searchParams;
  const { order } = d;
  const mayRefund = can(admin.role, 'refunds.write') && ['PAID', 'PARTIALLY_REFUNDED', 'REFUND_REQUESTED'].includes(order.status);
  const nonce = randomUUID(); // 한 화면에서 같은 버튼을 여러 번 눌러도 결제사 요청은 한 번
  const refunded = d.refunds.filter((r) => r.status === 'CONFIRMED').reduce((s, r) => s + r.amountMinor, 0);
  return (
    <>
      <PageHead title={order.publicNo} sub={`${maskEmail(order.email)}, ${order.locale}${(order.snapshot as { testOrder?: boolean }).testOrder ? ', 시험 주문' : ''}`}>
        <Link href="/admin/orders" className="text-fg-2 underline underline-offset-4">목록으로</Link>
      </PageHead>
      {msg && MSG[msg] && <Note>{MSG[msg]}</Note>}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="grid gap-6">
          <Panel title="구성 항목과 생성 작업" pad={false}>
            {d.entitlements.length === 0 ? <Empty>결제 전이라 지급된 항목이 없습니다</Empty> : (
              <Table head={['서비스', '이용권', '작업', '배분 금액', '마지막 오류', '']}>
                {d.entitlements.map(({ e, j }) => (
                  <tr key={e.id}>
                    <td className="font-medium">{e.serviceCode}<span className="ms-2 font-normal text-fg-3">{e.tier}</span></td>
                    <td><Status value={e.status} /></td>
                    <td>{j ? <><Status value={j.status} /><span className="ms-2 text-fg-3">{j.attempts}회</span></> : <span className="text-fg-3">없음</span>}</td>
                    <td className="tnum text-end">{won(e.allocatedMinor, order.currency)}</td>
                    <td className="max-w-[240px] truncate text-fg-2" title={j?.lastError ?? ''}>{j?.lastError}</td>
                    <td>
                      <div className="flex flex-wrap justify-end gap-2">
                        {j && can(admin.role, 'jobs.retry') && ['FAILED_FINAL', 'FAILED_RETRYABLE'].includes(j.status) && e.status !== 'REVOKED' && (
                          <form action={retryJobAction}><input type="hidden" name="jobId" value={j.id} /><button className="btn btn-quiet btn-sm">다시 실행</button></form>
                        )}
                        {e.status === 'FULFILLED' && can(admin.role, 'emails.resend') && (
                          <form action={resendEmailAction}><input type="hidden" name="orderId" value={order.id} /><input type="hidden" name="entitlementId" value={e.id} /><button className="btn btn-quiet btn-sm">메일 재발송</button></form>
                        )}
                        {mayRefund && e.status !== 'REVOKED' && d.entitlements.length > 1 && (
                          <form action={refundAction} className="flex gap-2">
                            <input type="hidden" name="orderId" value={order.id} /><input type="hidden" name="entitlementId" value={e.id} /><input type="hidden" name="nonce" value={nonce} />
                            <input name="reason" required minLength={2} placeholder="사유" aria-label={`${e.serviceCode} 환불 사유`} className="field h-8 w-[140px] text-[13px]" />
                            <button className="btn btn-quiet btn-sm">이 항목 환불</button>
                          </form>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </Table>
            )}
          </Panel>
          <Panel title="결제 시도" pad={false}>
            {d.attempts.length === 0 ? <Empty>결제 시도가 없습니다</Empty> : (
              <Table head={['결제사', '상태', '금액', '가맹점', '결제사 거래 ID', '시각']}>
                {d.attempts.map((a) => (
                  <tr key={a.id}><td>{a.provider}</td><td><Status value={a.status} /></td><td className="tnum text-end">{won(a.amountMinor, a.currency)}</td><td className="font-mono text-[12px] text-fg-2">{a.merchantId}</td><td className="max-w-[200px] truncate font-mono text-[12px] text-fg-2">{a.providerTxnId}</td><td className="tnum whitespace-nowrap text-fg-3">{when(a.updatedAt)}</td></tr>
                ))}
              </Table>
            )}
          </Panel>
          <Panel title="환불" pad={false}>
            {d.refunds.length === 0 ? <Empty>환불 기록이 없습니다</Empty> : (
              <Table head={['상태', '금액', '사유', '요청자', '결제사 환불 ID', '확정 시각']}>
                {d.refunds.map((r) => (
                  <tr key={r.id}><td><Status value={r.status} /></td><td className="tnum text-end">{won(r.amountMinor, r.currency)}</td><td className="text-fg-2">{r.reason}</td><td className="whitespace-nowrap text-fg-3">{r.requestedBy.startsWith('admin:') ? '관리자' : r.requestedBy}</td><td className="font-mono text-[12px] text-fg-2">{r.providerRefundId}</td><td className="tnum whitespace-nowrap text-fg-3">{when(r.confirmedAt)}</td></tr>
                ))}
              </Table>
            )}
          </Panel>
          <Panel title="메일" pad={false}>
            {d.emails.length === 0 ? <Empty>보낸 메일이 없습니다</Empty> : (
              <Table head={['종류', '상태', '받는 사람', '시각', '오류']}>
                {d.emails.map((m) => (
                  <tr key={m.id}><td>{m.template}</td><td><Status value={m.status} /></td><td className="text-fg-2">{maskEmail(m.toEmail)}</td><td className="tnum whitespace-nowrap text-fg-3">{when(m.sentAt ?? m.createdAt)}</td><td className="max-w-[240px] truncate text-fg-2">{m.lastError}</td></tr>
                ))}
              </Table>
            )}
          </Panel>
        </div>
        <div className="grid content-start gap-6">
          <Panel title="주문">
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
              <dt className="text-fg-3">상태</dt><dd className="text-end"><Status value={order.status} /></dd>
              <dt className="text-fg-3">결제 금액</dt><dd className="tnum text-end font-semibold">{won(order.totalMinor, order.currency)}</dd>
              <dt className="text-fg-3">환불 확정</dt><dd className="tnum text-end">{won(refunded, order.currency)}</dd>
              <dt className="text-fg-3">주문</dt><dd className="tnum text-end">{when(order.createdAt)}</dd>
              <dt className="text-fg-3">결제</dt><dd className="tnum text-end">{when(order.paidAt) || '없음'}</dd>
              <dt className="text-fg-3">보관 기한</dt><dd className="tnum text-end">{when(order.retainUntil) || '없음'}</dd>
            </dl>
          </Panel>
          {mayRefund && (
            <Panel title="전액 환불">
              <p className="text-fg-2">남은 금액 {won(order.totalMinor - refunded, order.currency)} 전부를 결제사에 환불 요청합니다. 확정되면 결과 열람이 닫히고 고객에게 안내 메일이 갑니다.</p>
              <form action={refundAction} className="mt-4 grid gap-3">
                <input type="hidden" name="orderId" value={order.id} /><input type="hidden" name="nonce" value={nonce} />
                <div><label className="label" htmlFor="reason-all">사유</label><input id="reason-all" name="reason" required minLength={2} className="field" /></div>
                <button className="btn btn-primary">전액 환불 실행</button>
              </form>
              {order.status === 'REFUND_REQUESTED' && (
                <form action={rejectRefundAction} className="mt-6 grid gap-3 border-t border-line pt-5">
                  <input type="hidden" name="orderId" value={order.id} />
                  <div><label className="label" htmlFor="reject-answer">반려 사유 (문의 답변으로 남습니다)</label><input id="reject-answer" name="answer" className="field" /></div>
                  <button className="btn btn-quiet">환불 요청 반려</button>
                </form>
              )}
            </Panel>
          )}
          <Panel title="이 주문의 기록" pad={false}>
            {d.audits.length === 0 ? <Empty>기록이 없습니다</Empty> : (
              <ul className="[&>li]:border-b [&>li]:border-line [&>li:last-child]:border-b-0">
                {d.audits.map((a) => (
                  <li key={a.id} className="px-5 py-2.5"><p className="font-mono text-[12px]">{a.action}</p><p className="tnum text-[12px] text-fg-3">{when(a.createdAt)}, {a.actor.replace(/:[0-9a-f-]{36}$/, '')}</p></li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
