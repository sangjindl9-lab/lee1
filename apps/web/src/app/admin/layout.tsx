import type { Metadata } from 'next';
import '../globals.css';

export const metadata: Metadata = { title: 'KOREA DNA 관리', robots: { index: false, follow: false } };
export const dynamic = 'force-dynamic';

export default function AdminRoot({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body className="admin bg-[#f4f3f0] text-[14px] leading-5">{children}</body>
    </html>
  );
}
