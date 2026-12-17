import { adminListCoupons, can } from '@kdna/core';
import { Denied, Empty, Note, PageHead, Panel, Table } from '@/components/admin-ui';
import { pageAdmin, when, won } from '@/lib/admin';
import { couponCreateAction, couponToggleAction } from '../../actions';

const MSG: Record<string, string> = { saved: '저장했습니다', invalid: '코드는 영문 대문자·숫자 3~32자, 할인은 1~90% 또는 금액 하나만 넣어 주세요. 같은 코드는 다시 만들 수 없습니다' };

/** 쿠폰: 정률 또는 정액. 사용 횟수는 주문을 만들 때 세고, 결제 없이 만료된 주문의 몫은 돌려준다. */
export default async function Coupons({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const admin = await pageAdmin('products.read');
  if (!admin) return <Denied />;
  const { msg } = await searchParams;
  const write = can(admin.role, 'products.write');
  const coupons = await adminListCoupons();
  return (
    <>
      <PageHead title="쿠폰" sub={`사용 중 ${coupons.filter((c) => c.active).length}개`} />
      {msg && MSG[msg] && <Note>{MSG[msg]}</Note>}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <Panel pad={false}>
          {coupons.length === 0 ? <Empty>만든 쿠폰이 없습니다</Empty> : (
            <Table head={['코드', '할인', '사용', '기한', '상태', '']}>
              {coupons.map((c) => (
                <tr key={c.id}>
                  <td className="font-mono text-[13px] font-medium">{c.code}</td>
                  <td className="tnum">{c.percentOff ? `${c.percentOff}%` : won(c.amountOffMinor ?? 0, c.currency ?? 'USD')}</td>
                  <td className="tnum">{c.redeemed}{c.maxRedemptions !== null && <span className="text-fg-3"> / {c.maxRedemptions}</span>}</td>
                  <td className="tnum whitespace-nowrap text-fg-3">{when(c.endsAt) || '없음'}</td>
                  <td>{c.active ? <span className="text-jade">사용 중</span> : <span className="text-fg-3">중지</span>}</td>
                  <td className="text-end">{write && <form action={couponToggleAction}><input type="hidden" name="id" value={c.id} /><input type="hidden" name="active" value={c.active ? '0' : '1'} /><button className="btn btn-quiet btn-sm">{c.active ? '중지' : '다시 사용'}</button></form>}</td>
                </tr>
              ))}
            </Table>
          )}
        </Panel>
        {write && (
          <Panel title="쿠폰 만들기">
            <form action={couponCreateAction} className="grid gap-3">
              <div><label className="label" htmlFor="c-code">코드</label><input id="c-code" name="code" required className="field uppercase" maxLength={32} /></div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="label" htmlFor="c-pct">할인율 (%)</label><input id="c-pct" name="percent" type="number" min="1" max="90" className="field tnum" /></div>
                <div><label className="label" htmlFor="c-amt">또는 금액 (USD)</label><input id="c-amt" name="amount" type="number" min="0.01" step="0.01" className="field tnum" /></div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div><label className="label" htmlFor="c-max">최대 사용 횟수</label><input id="c-max" name="max" type="number" min="1" className="field tnum" /></div>
                <div><label className="label" htmlFor="c-end">기한</label><input id="c-end" name="endsAt" type="date" className="field" /></div>
              </div>
              <button className="btn btn-primary mt-1">만들기</button>
            </form>
          </Panel>
        )}
      </div>
    </>
  );
}
