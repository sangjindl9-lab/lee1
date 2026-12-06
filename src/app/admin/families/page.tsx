import Link from "next/link";
import prisma from "@/lib/db";
import { PLANS, formatBytes, planOf, type PlanId } from "@/lib/plans";
import { formatKstDate } from "@/lib/date";
import { requireAdminPage } from "../_lib";

export const dynamic = "force-dynamic";

const PAGE = 50;

export default async function AdminFamilies({ searchParams }: { searchParams: Promise<{ q?: string; plan?: string; page?: string; sort?: string }> }) {
  await requireAdminPage();
  const { q = "", plan = "", page = "1", sort = "recent" } = await searchParams;
  const p = Math.max(1, Number(page) || 1);
  const where = {
    ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" as const } }, { members: { some: { email: { contains: q, mode: "insensitive" as const } } } }] } : {}),
    ...(plan === "GRANT" ? { grantUntil: { gt: new Date() } } : plan === "RETENTION" ? { retentionUntil: { not: null } } : plan ? { plan } : {}),
  };
  const [total, families] = await Promise.all([
    prisma.family.count({ where }),
    prisma.family.findMany({
      where,
      orderBy: sort === "usage" ? { usedBytes: "desc" } : { createdAt: "desc" },
      skip: (p - 1) * PAGE,
      take: PAGE,
      include: { _count: { select: { members: true, children: true, media: true } } },
    }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE));

  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900">가족 관리</h1>
          <p className="text-xs text-slate-500">전체 {total.toLocaleString()}가족 · 가족을 누르면 요금제 직접 부여·구독 내역을 볼 수 있어요</p>
        </div>
        <form className="flex flex-wrap gap-2">
          <input name="q" defaultValue={q} placeholder="가족 이름·회원 이메일" className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs" />
          <select name="plan" defaultValue={plan} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs">
            <option value="">모든 요금제</option>
            {(Object.keys(PLANS) as PlanId[]).map((id) => (
              <option key={id} value={id}>
                {PLANS[id].name}
              </option>
            ))}
            <option value="GRANT">관리자가 준 요금제</option>
            <option value="RETENTION">보관 기한 걸린 가족</option>
          </select>
          <select name="sort" defaultValue={sort} className="rounded-lg border border-slate-200 px-2 py-1.5 text-xs">
            <option value="recent">최근 가입순</option>
            <option value="usage">사용량순</option>
          </select>
          <button className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white">검색</button>
        </form>
      </div>

      <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
        <table className="w-full min-w-[760px] text-xs">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="px-3 py-2">가족</th>
              <th>요금제</th>
              <th>사용량</th>
              <th>구성원 · 아이 · 사진</th>
              <th>가입일</th>
              <th>비고</th>
            </tr>
          </thead>
          <tbody>
            {families.map((f) => {
              const pl = planOf(f.plan);
              const used = Number(f.usedBytes);
              const pct = Math.min(100, Math.round((used / pl.quotaBytes) * 100));
              return (
                <tr key={f.id} className="border-t border-slate-100">
                  <td className="px-3 py-2">
                    <Link href={`/admin/families/${f.id}`} className="font-semibold text-rose-600 underline">
                      {f.name}
                    </Link>
                  </td>
                  <td>{pl.name}</td>
                  <td>
                    {formatBytes(used)} / {formatBytes(pl.quotaBytes)}
                    <span className={`ml-1 ${pct >= 100 ? "font-bold text-red-600" : "text-slate-400"}`}>({pct}%)</span>
                  </td>
                  <td>
                    {f._count.members}명 · {f._count.children}명 · {f._count.media.toLocaleString()}개
                  </td>
                  <td className="text-slate-500">{formatKstDate(f.createdAt)}</td>
                  <td className="space-x-1">
                    {f.grantUntil && f.grantUntil > new Date() && <span className="rounded bg-violet-100 px-1.5 py-0.5 font-bold text-violet-700">직접 부여</span>}
                    {f.retentionUntil && <span className="rounded bg-amber-100 px-1.5 py-0.5 font-bold text-amber-700">보관 기한 {formatKstDate(f.retentionUntil)}</span>}
                  </td>
                </tr>
              );
            })}
            {families.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-slate-400">
                  가족이 없습니다.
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
              href={`/admin/families?q=${encodeURIComponent(q)}&plan=${plan}&sort=${sort}&page=${n}`}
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
