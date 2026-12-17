import { adminListOrders, can, maskEmail } from '@kdna/core';
import { Download } from 'lucide-react';
import Link from 'next/link';
import { Denied, Empty, PageHead, Panel, Status, Table } from '@/components/admin-ui';
import { pageAdmin, when, won } from '@/lib/admin';

export default async function Orders() {
  const admin = await pageAdmin('orders.read');
  if (!admin) return <Denied />;
  const orders = await adminListOrders(200);
  return (
    <>
      <PageHead title="주문·결제" sub={`최근 ${orders.length}건`}>
        {can(admin.role, 'orders.export') && <a href="/admin/export/orders" className="btn btn-quiet btn-sm"><Download size={16} strokeWidth={1.5} aria-hidden="true" />CSV 내려받기</a>}
      </PageHead>
      <Panel pad={false}>
        {orders.length === 0 ? <Empty>주문이 없습니다</Empty> : (
          <Table head={['주문번호', '상태', '금액', '언어', '이메일', '주문 시각', '결제 시각']}>
            {orders.map((o) => (
              <tr key={o.id} className="hover:bg-[#faf9f6]">
                <td><Link href={`/admin/orders/${o.id}`} className="tnum font-medium underline decoration-line-strong underline-offset-4">{o.publicNo}</Link>{(o.snapshot as { testOrder?: boolean }).testOrder && <span className="ms-2 text-[12px] text-fg-3">시험</span>}</td>
                <td><Status value={o.status} /></td>
                <td className="tnum text-end">{won(o.totalMinor, o.currency)}</td>
                <td className="font-mono text-[13px] text-fg-2">{o.locale}</td>
                <td className="text-fg-2">{maskEmail(o.email)}</td>
                <td className="tnum whitespace-nowrap text-fg-3">{when(o.createdAt)}</td>
                <td className="tnum whitespace-nowrap text-fg-3">{when(o.paidAt)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </>
  );
}
