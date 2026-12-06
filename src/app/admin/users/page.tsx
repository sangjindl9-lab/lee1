import Link from "next/link";
import prisma from "@/lib/db";
import { planOf } from "@/lib/plans";
import { formatKstDateTime } from "@/lib/date";
import { requireAdminPage } from "../_lib";
import { setUserAdmin, setUserSuspended, suspendUserForm } from "../actions";
import { ActionButton, ActionForm } from "../ActionButton";

export const dynamic = "force-dynamic";

const PAGE = 50;
const ROLE_KO: Record<string, string> = { PARENT: "부모", GRANDPARENT: "조부모", FAMILY: "가족" };

export default async function AdminUsers({ searchParams }: { searchParams: Promise<{ q?: string; page?: string; filter?: string }> }) {
  await requireAdminPage();
  const { q = "", page = "1", filter = "" } = await searchParams;
  const p = Math.max(1, Number(page) || 1);
  const where = {
    NOT: { email: { endsWith: "@deleted.local" } },
    ...(q ? { OR: [{ email: { contains: q, mode: "insensitive" as const } }, { name: { contains: q, mode: "insensitive" as const } }] } : {}),
    ...(filter === "suspended" ? { suspendedAt: { not: null } } : filter === "admin" ? { isAdmin: true } : {}),
  };
  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (p - 1) * PAGE,
      take: PAGE,
      include: { family: { select: { id: true, name: true, plan: true } } },
    }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900">회원 관리</h1>
          <p className="text-xs text-slate-500">전체 {total.toLocaleString()}명 (탈퇴 제외)</p>
        </div>
        <form className="flex flex-wrap gap-2">
          <input name="q" defaultValue={q} placeholder="이메일·이름 검색" className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs" />
          <select name="filter" defaultValue={filter} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs">
            <option value="">전체</option>
            <option value="suspended">정지된 회원</option>
            <option value="admin">관리자</option>
          </select>
          <button className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white">검색</button>
        </form>
      </div>

      <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
        <table className="w-full min-w-[820px] text-xs">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="px-3 py-2">회원</th>
              <th>역할</th>
              <th>가족 · 요금제</th>
              <th>가입일</th>
              <th>상태</th>
              <th className="px-3">관리</th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t border-slate-100 align-top">
                <td className="px-3 py-2">
                  <p className="font-semibold text-slate-900">{u.name}</p>
                  <p className="text-slate-500">{u.email}</p>
                </td>
                <td className="py-2">
                  {ROLE_KO[u.role] ?? u.role}
                  {u.relation ? ` · ${u.relation}` : ""}
                </td>
                <td className="py-2">
                  {u.family ? (
                    <Link href={`/admin/families/${u.family.id}`} className="font-semibold text-rose-600 underline">
                      {u.family.name}
                    </Link>
                  ) : (
                    <span className="text-slate-400">없음</span>
                  )}
                  {u.family && <p className="text-slate-500">{planOf(u.family.plan).name}</p>}
                </td>
                <td className="py-2 text-slate-500">{formatKstDateTime(u.createdAt)}</td>
                <td className="py-2">
                  {u.suspendedAt ? (
                    <span className="rounded bg-red-100 px-1.5 py-0.5 font-bold text-red-700">정지</span>
                  ) : (
                    <span className="rounded bg-emerald-50 px-1.5 py-0.5 font-bold text-emerald-700">정상</span>
                  )}
                  {u.isAdmin && <span className="ml-1 rounded bg-slate-900 px-1.5 py-0.5 font-bold text-white">관리자</span>}
                  {u.suspendReason && <p className="mt-1 text-slate-400">사유: {u.suspendReason}</p>}
                </td>
                <td className="px-3 py-2">
                  <div className="flex flex-col items-start gap-1.5">
                    {u.suspendedAt ? (
                      <ActionButton action={setUserSuspended.bind(null, u.id, false, undefined)} label="정지 해제" />
                    ) : (
                      u.email !== "admin" && (
                        <details>
                          <summary className="cursor-pointer text-[11px] font-bold text-red-600">이용 정지</summary>
                          <ActionForm action={suspendUserForm.bind(null, u.id)} submitLabel="정지하기" confirmText={`${u.email} 계정을 정지할까요? 바로 로그아웃됩니다.`}>
                            <input name="reason" placeholder="사유 (선택)" className="mt-1 w-48 rounded border border-slate-200 px-2 py-1" />
                          </ActionForm>
                        </details>
                      )
                    )}
                    {u.email !== "admin" &&
                      (u.isAdmin ? (
                        <ActionButton action={setUserAdmin.bind(null, u.id, false)} label="관리자 권한 빼기" confirmText="관리자 권한을 뺄까요?" />
                      ) : (
                        <ActionButton action={setUserAdmin.bind(null, u.id, true)} label="관리자로 지정" confirmText={`${u.email}에게 관리자 권한을 줄까요?`} />
                      ))}
                  </div>
                </td>
              </tr>
            ))}
            {users.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-slate-400">
                  회원이 없습니다.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {pages > 1 && (
        <div className="flex gap-1 text-xs">
          {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
            <Link
              key={n}
              href={`/admin/users?q=${encodeURIComponent(q)}&filter=${filter}&page=${n}`}
              className={`rounded px-2 py-1 ${n === p ? "bg-slate-900 text-white" : "bg-white ring-1 ring-slate-200"}`}
            >
              {n}
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
