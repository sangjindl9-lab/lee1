import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { isAdminUser } from "@/lib/admin";
import AdminNav from "./AdminNav";

export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/admin");
  if (!(await isAdminUser(user))) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-5 text-center">
        <h1 className="text-xl font-black text-slate-900">관리자 계정이 아니에요</h1>
        <p className="text-sm text-slate-500">
          지금은 {user.email} 계정으로 로그인되어 있어요. 로그아웃한 뒤 관리자 아이디(admin)로 다시 로그인해 주세요.
        </p>
        <a href="/api/auth/logout?next=/login?next=/admin" className="rounded-xl bg-rose-500 px-5 py-2 font-bold text-white">
          로그아웃하고 관리자로 로그인
        </a>
      </main>
    );
  }

  return (
    <div className="min-h-dvh bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2.5">
          <span className="whitespace-nowrap text-sm font-black text-slate-900">🍼 가족앨범 관리자</span>
          <AdminNav />
          <a href="/api/auth/logout?next=/login" className="ml-auto whitespace-nowrap text-xs font-semibold text-slate-500 hover:text-rose-600">
            로그아웃
          </a>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-6">{children}</main>
    </div>
  );
}
