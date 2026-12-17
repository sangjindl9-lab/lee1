// 관리 화면의 작은 부품들. 색은 뜻이 있을 때만 쓴다(초록 = 정상, 붉은색 = 조치 필요).
export function PageHead({ title, sub, children }: { title: string; sub?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div><h1 className="font-[family-name:var(--font-sans)] text-[22px] font-semibold leading-7">{title}</h1>{sub && <p className="mt-1 text-fg-3">{sub}</p>}</div>
      {children}
    </div>
  );
}
export function Panel({ title, children, pad = true }: { title?: string; children: React.ReactNode; pad?: boolean }) {
  return (
    <section className="rounded-[12px] border border-line bg-white">
      {title && <h2 className="border-b border-line px-5 py-3 font-[family-name:var(--font-sans)] text-[14px] font-semibold">{title}</h2>}
      <div className={pad ? 'p-5' : ''}>{children}</div>
    </section>
  );
}
export function Stat({ label, value, note, alert }: { label: string; value: string | number; note?: string; alert?: boolean }) {
  return (
    <div className="rounded-[12px] border border-line bg-white px-5 py-4">
      <p className="text-[13px] text-fg-3">{label}</p>
      <p className={`tnum mt-1 text-[26px] font-semibold leading-8 ${alert ? 'text-seal-deep' : ''}`}>{value}</p>
      {note && <p className="mt-0.5 text-[12px] text-fg-3">{note}</p>}
    </div>
  );
}
const TONE: Record<string, string> = {
  PAID: 'text-jade', SUCCEEDED: 'text-jade', FULFILLED: 'text-jade', APPROVED: 'text-jade', SENT: 'text-jade', CONFIRMED: 'text-jade',
  FAILED: 'text-seal-deep', FAILED_FINAL: 'text-seal-deep', MISMATCH: 'text-seal-deep', REFUND_REQUESTED: 'text-seal-deep', DISPUTED: 'text-seal-deep', BOUNCED: 'text-seal-deep',
};
const KO: Record<string, string> = {
  PENDING_PAYMENT: '결제 대기', PAID: '결제 완료', CANCELED: '취소', EXPIRED: '만료', REFUND_REQUESTED: '환불 요청', PARTIALLY_REFUNDED: '부분 환불', REFUNDED: '환불 완료', DISPUTED: '분쟁',
  READY: '시작 대기', WAITING_INPUT: '입력 대기', IN_PROGRESS: '생성 중', FULFILLED: '전달 완료', FAILED: '실패', REVOKED: '회수',
  QUEUED: '대기', RUNNING: '실행 중', SUCCEEDED: '완료', FAILED_RETRYABLE: '재시도 예정', FAILED_FINAL: '최종 실패',
  CREATED: '생성', REDIRECTED: '결제창', CONFIRMING: '확인 중', APPROVED: '승인', MISMATCH: '금액 불일치',
  REQUESTED: '요청', SUBMITTED: '결제사 접수', CONFIRMED: '확정', REJECTED: '반려', SENT: '발송', BOUNCED: '반송',
  open: '열림', answered: '답변함', closed: '닫힘',
};
export function Status({ value }: { value: string }) {
  return <span className={`whitespace-nowrap ${TONE[value] ?? 'text-fg-2'}`}>{KO[value] ?? value}</span>;
}
export function Table({ head, children }: { head: string[]; children: React.ReactNode }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[560px] text-start">
        <thead><tr>{head.map((h) => <th key={h} scope="col" className="border-b border-line px-5 py-2.5 text-start text-[12px] font-normal text-fg-3">{h}</th>)}</tr></thead>
        <tbody className="[&_td]:border-b [&_td]:border-line [&_td]:px-5 [&_td]:py-2.5 [&_tr:last-child_td]:border-b-0">{children}</tbody>
      </table>
    </div>
  );
}
export const Denied = () => <Panel><p className="text-fg-2">이 화면을 볼 권한이 없습니다. 권한이 필요하면 최고관리자에게 요청하세요.</p></Panel>;
export const Empty = ({ children }: { children: React.ReactNode }) => <p className="px-5 py-8 text-center text-fg-3">{children}</p>;
export const Note = ({ children }: { children: React.ReactNode }) => <p className="mb-4 rounded-[8px] border border-line bg-white px-4 py-2.5" role="status">{children}</p>;
