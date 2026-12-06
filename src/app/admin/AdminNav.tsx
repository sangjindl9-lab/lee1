"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const ITEMS = [
  { href: "/admin", label: "대시보드" },
  { href: "/admin/users", label: "회원" },
  { href: "/admin/families", label: "가족" },
  { href: "/admin/plans", label: "요금제" },
  { href: "/admin/billing", label: "구글 결제·구독" },
  { href: "/admin/inquiries", label: "문의" },
  { href: "/admin/notices", label: "공지" },
  { href: "/admin/logs", label: "작업 기록" },
];

export default function AdminNav() {
  const path = usePathname();
  return (
    <nav className="flex flex-1 items-center gap-1 overflow-x-auto">
      {ITEMS.map((it) => {
        const active = it.href === "/admin" ? path === "/admin" : path.startsWith(it.href);
        return (
          <Link
            key={it.href}
            href={it.href}
            className={`whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold ${active ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
          >
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}
