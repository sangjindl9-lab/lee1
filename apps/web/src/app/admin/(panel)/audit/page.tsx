import { adminAudit } from '@kdna/core';
import { Denied, Empty, PageHead, Panel, Table } from '@/components/admin-ui';
import { pageAdmin, when } from '@/lib/admin';

export default async function Audit() {
  if (!(await pageAdmin('audit.read'))) return <Denied />;
  const rows = await adminAudit(300);
  return (
    <>
      <PageHead title="감사 로그" sub="결제, 환불, 권한 거부, 로그인, 상품 변경이 지워지지 않게 기록됩니다" />
      <Panel pad={false}>
        {rows.length === 0 ? <Empty>기록이 없습니다</Empty> : (
          <Table head={['시각', '행위', '주체', '대상', '내용']}>
            {rows.map((a) => (
              <tr key={a.id}>
                <td className="tnum whitespace-nowrap text-fg-3">{when(a.createdAt)}</td>
                <td className="font-mono text-[12px]">{a.action}</td>
                <td className="text-fg-2">{a.actor.replace(/:([0-9a-f]{8})[0-9a-f-]{28}$/, ':$1')}</td>
                <td className="font-mono text-[12px] text-fg-3">{a.target?.slice(0, 8)}</td>
                <td className="max-w-[420px] truncate font-mono text-[12px] text-fg-2">{a.detail ? JSON.stringify(a.detail) : ''}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </>
  );
}
