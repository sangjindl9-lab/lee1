import { ROLE_PERMISSIONS, env, getAdminSession, type Permission } from '@kdna/core';
import { ClipboardList, LayoutDashboard, LifeBuoy, LogOut, Package, ScrollText, Ticket } from 'lucide-react';
import Link from 'next/link';
import { redirect } from 'next/navigation';
import { SealMark } from '@/components/seal';
import { adminToken } from '@/lib/admin';
import { logoutAction } from '../actions';

const NAV: { href: string; label: string; icon: typeof LayoutDashboard; need: Permission }[] = [
  { href: '/admin', label: '현황', icon: LayoutDashboard, need: 'dashboard.read' },
  { href: '/admin/orders', label: '주문·결제', icon: ClipboardList, need: 'orders.read' },
  { href: '/admin/products', label: '상품·가격', icon: Package, need: 'products.read' },
  { href: '/admin/coupons', label: '쿠폰', icon: Ticket, need: 'products.read' },
  { href: '/admin/tickets', label: '문의·환불 요청', icon: LifeBuoy, need: 'tickets.read' },
  { href: '/admin/audit', label: '감사 로그', icon: ScrollText, need: 'audit.read' },
];
const ROLE_KO: Record<string, string> = { SUPER: '최고관리자', OPERATIONS: '운영', SUPPORT: '고객지원', CONTENT: '콘텐츠', FINANCE: '재무', READONLY: '읽기 전용' };

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
  const s = await getAdminSession(await adminToken());
  if (!s) redirect('/admin/login');
  if (!s.mfaPassed) redirect('/admin/login?step=mfa');
  const mode = env().APP_MODE;
  return (
    <div className="grid min-h-screen lg:grid-cols-[248px_minmax(0,1fr)]">
      <aside className="flex flex-col border-b border-line bg-white px-4 py-4 lg:border-b-0 lg:border-e">
        <div className="flex items-center gap-2 px-2"><SealMark size={20} /><span className="text-[14px] font-semibold tracking-[0.04em]">KOREA DNA</span></div>
        {mode !== 'production' && <p className="mx-2 mt-3 rounded-[6px] bg-raised px-2 py-1 text-[12px] text-fg-2">테스트 모드, 결제는 모의입니다</p>}
        <nav className="mt-6 flex gap-1 overflow-x-auto lg:flex-col lg:gap-0.5" aria-label="관리 메뉴">
          {NAV.filter((n) => ROLE_PERMISSIONS[s.role].includes(n.need)).map((n) => (
            <Link key={n.href} href={n.href} className="flex h-9 shrink-0 items-center gap-2.5 rounded-[8px] px-2 text-fg-2 hover:bg-raised hover:text-fg">
              <n.icon size={16} strokeWidth={1.5} aria-hidden="true" />{n.label}
            </Link>
          ))}
        </nav>
        <div className="mt-6 border-t border-line px-2 pt-4 lg:mt-auto">
          <p className="font-medium">{s.loginId}</p>
          <p className="text-[12px] text-fg-3">{ROLE_KO[s.role]}</p>
          <form action={logoutAction}><button className="mt-3 flex h-8 items-center gap-2 text-fg-2 hover:text-fg"><LogOut size={16} strokeWidth={1.5} aria-hidden="true" />로그아웃</button></form>
        </div>
      </aside>
      <main className="min-w-0 px-5 py-6 lg:px-8 lg:py-8"><div className="mx-auto max-w-[1280px]">{children}</div></main>
    </div>
  );
}
