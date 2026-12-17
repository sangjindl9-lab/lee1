import { can, listProducts } from '@kdna/core';
import { Denied, Note, PageHead, Panel, Table } from '@/components/admin-ui';
import { pageAdmin, won } from '@/lib/admin';
import { lockAction, priceAction } from '../../actions';

const MSG: Record<string, string> = { saved: '저장했습니다', invalid: '가격은 0.50부터 100,000.00 사이여야 합니다', note: '잠금·해제 사유를 10자 이상 적어 주세요. 감사 로그에 남습니다' };
const KIND: Record<string, string> = { SINGLE: '단품', BUNDLE: '묶음', SUBSCRIPTION: '구독' };

/** 상품·가격·판매 잠금. 가격을 바꾸면 새 버전이 생기고, 이미 만든 주문은 주문 당시 가격을 그대로 쓴다. */
export default async function Products({ searchParams }: { searchParams: Promise<{ msg?: string }> }) {
  const admin = await pageAdmin('products.read');
  if (!admin) return <Denied />;
  const { msg } = await searchParams;
  const write = can(admin.role, 'products.write');
  const products = await listProducts();
  return (
    <>
      <PageHead title="상품·가격" sub={`판매 중 ${products.filter((p) => !p.lockReason).length}개, 잠김 ${products.filter((p) => p.lockReason).length}개`} />
      {msg && MSG[msg] && <Note>{MSG[msg]}</Note>}
      <Panel pad={false}>
        <Table head={['상품', '종류', '가격', '버전', '판매 상태', write ? '가격 변경 (USD)' : '', write ? '잠금 / 해제' : '']}>
          {products.map((p) => {
            const own = !!p.lockReason && !p.components.some((c) => c.lockReason === p.lockReason);
            return (
              <tr key={p.productId} className="align-top">
                <td><span className="font-mono text-[13px] font-medium">{p.productId}</span>{p.components.length > 0 && <span className="mt-0.5 block text-[12px] text-fg-3">{p.components.map((c) => c.productId).join(', ')}</span>}</td>
                <td className="text-fg-2">{KIND[p.kind]}</td>
                <td className="tnum text-end font-medium">{won(p.amountMinor, p.currency)}</td>
                <td className="tnum text-fg-3">v{p.version}</td>
                <td className="max-w-[260px]">{p.lockReason ? <><span className="text-seal-deep">잠김</span><span className="mt-0.5 block text-[12px] text-fg-3">{p.lockReason}</span></> : <span className="text-jade">판매 중</span>}</td>
                <td>{write && (
                  <form action={priceAction} className="flex gap-2">
                    <input type="hidden" name="productId" value={p.productId} />
                    <input name="price" type="number" step="0.01" min="0.5" defaultValue={(p.amountMinor / 100).toFixed(2)} aria-label={`${p.productId} 가격`} className="field tnum h-8 w-[96px] text-[13px]" />
                    <button className="btn btn-quiet btn-sm">저장</button>
                  </form>
                )}</td>
                <td>{write && (p.lockReason && !own && p.kind === 'BUNDLE' ? <span className="text-[12px] text-fg-3">구성품이 열리면 함께 열립니다</span> : (
                  <form action={lockAction} className="flex gap-2">
                    <input type="hidden" name="productId" value={p.productId} /><input type="hidden" name="op" value={p.lockReason ? 'unlock' : 'lock'} />
                    <input name="note" required minLength={10} placeholder={p.lockReason ? '해제 근거 (검증·계약 확인)' : '잠금 사유'} aria-label={`${p.productId} 사유`} className="field h-8 w-[200px] text-[13px]" />
                    <button className="btn btn-quiet btn-sm">{p.lockReason ? '판매 시작' : '잠금'}</button>
                  </form>
                ))}</td>
              </tr>
            );
          })}
        </Table>
      </Panel>
      <p className="mt-4 max-w-[760px] text-[13px] text-fg-3">잠긴 상품은 운영 모드에서 주문 자체가 거부됩니다. 판매를 시작하기 전에 엔진 검증, 결제사 계약 범위, 약관·환불 정책 검토가 끝났는지 확인하고 그 근거를 적어 주세요.</p>
    </>
  );
}
