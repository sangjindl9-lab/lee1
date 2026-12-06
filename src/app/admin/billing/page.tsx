import Link from "next/link";
import prisma from "@/lib/db";
import { PLANS, monthlyNetKRW, planOf, type PlanId } from "@/lib/plans";
import { formatKstDateTime } from "@/lib/date";
import { playConfigured } from "@/lib/play-billing";
import { requireAdminPage, SUB_STATE_KO, won } from "../_lib";
import SubActions from "./SubActions";

export const dynamic = "force-dynamic";

const CONSOLE = "https://play.google.com/console/u/0/developers/9163870041867487943/app/4975722503027873588";
const PAGE = 50;
const RTDN_KO: Record<number, string> = {
  1: "복구", 2: "갱신", 3: "해지", 4: "구매", 5: "보류", 6: "유예", 7: "재시작", 8: "가격변경 동의",
  9: "갱신일 연기", 10: "일시중지", 11: "일시중지 일정", 12: "취소(환불)", 13: "만료", 20: "결제 대기 취소",
};

export default async function AdminBilling({ searchParams }: { searchParams: Promise<{ state?: string; q?: string; page?: string }> }) {
  await requireAdminPage();
  const { state = "", q = "", page = "1" } = await searchParams;
  const p = Math.max(1, Number(page) || 1);
  const where = {
    ...(state ? { state } : {}),
    ...(q ? { OR: [{ family: { name: { contains: q, mode: "insensitive" as const } } }, { user: { email: { contains: q, mode: "insensitive" as const } } }] } : {}),
  };
  const now = new Date();
  const [byState, live, total, subs, events, intents] = await Promise.all([
    prisma.subscription.groupBy({ by: ["state"], _count: { _all: true } }),
    prisma.subscription.findMany({
      where: { state: { in: ["SUBSCRIPTION_STATE_ACTIVE", "SUBSCRIPTION_STATE_IN_GRACE_PERIOD", "SUBSCRIPTION_STATE_CANCELED"] }, expiresAt: { gt: now } },
      select: { plan: true, basePlanId: true, state: true },
    }),
    prisma.subscription.count({ where }),
    prisma.subscription.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: (p - 1) * PAGE,
      take: PAGE,
      include: { family: { select: { id: true, name: true } }, user: { select: { email: true } } },
    }),
    prisma.rtdnEvent.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
    prisma.purchaseIntent.count({ where: { status: "PENDING", expiresAt: { gt: now } } }),
  ]);
  const revenue = live.reduce((s, x) => s + monthlyNetKRW(planOf(x.plan), x.basePlanId), 0);
  const pages = Math.max(1, Math.ceil(total / PAGE));
  const errors = await prisma.subscription.count({ where: { lastCheckError: { not: null } } });

  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900">구글 결제·구독</h1>
          <p className="text-xs text-slate-500">
            Google Play 연결: {playConfigured() ? <b className="text-emerald-600">정상 설정됨</b> : <b className="text-red-600">설정 안 됨</b>} · 결제 진행 중{" "}
            {intents}건 · 확인 오류 {errors}건
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <a className="rounded-lg bg-white px-3 py-1.5 font-bold ring-1 ring-slate-200" href={`${CONSOLE}/subscriptions`} target="_blank" rel="noreferrer">
            Play Console 구독 상품 ↗
          </a>
          <a className="rounded-lg bg-white px-3 py-1.5 font-bold ring-1 ring-slate-200" href="https://play.google.com/console/u/0/developers/9163870041867487943/orders" target="_blank" rel="noreferrer">
            Play 주문 관리 ↗
          </a>
        </div>
      </div>

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
          <p className="text-[11px] text-slate-500">유효 구독</p>
          <p className="text-lg font-black">{live.length}건</p>
        </div>
        <div className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
          <p className="text-[11px] text-slate-500">월 순매출(환산)</p>
          <p className="text-lg font-black">{won(revenue)}</p>
        </div>
        {(["FAMILY_50", "FAMILY_200", "FAMILY_1TB"] as PlanId[]).map((id) => (
          <div key={id} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
            <p className="text-[11px] text-slate-500">{PLANS[id].name}</p>
            <p className="text-lg font-black">{live.filter((x) => x.plan === id).length}건</p>
          </div>
        ))}
      </section>

      <div className="flex flex-wrap gap-1 text-xs">
        <Link href="/admin/billing" className={`rounded-full px-3 py-1 ${!state ? "bg-slate-900 text-white" : "bg-white ring-1 ring-slate-200"}`}>
          전체
        </Link>
        {byState.map((s) => (
          <Link
            key={s.state}
            href={`/admin/billing?state=${s.state}`}
            className={`rounded-full px-3 py-1 ${state === s.state ? "bg-slate-900 text-white" : "bg-white ring-1 ring-slate-200"}`}
          >
            {SUB_STATE_KO[s.state] ?? s.state} {s._count._all}
          </Link>
        ))}
        <form className="ml-auto flex gap-1">
          <input type="hidden" name="state" value={state} />
          <input name="q" defaultValue={q} placeholder="가족·결제자 이메일" className="rounded-lg border border-slate-200 px-2 py-1" />
          <button className="rounded-lg bg-slate-900 px-2 py-1 font-bold text-white">검색</button>
        </form>
      </div>

      <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
        <table className="w-full min-w-[900px] text-xs">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="px-3 py-2">가족 · 결제자</th>
              <th>상품</th>
              <th>상태</th>
              <th>만료</th>
              <th>마지막 확인</th>
              <th className="px-3">관리</th>
            </tr>
          </thead>
          <tbody>
            {subs.map((s) => (
              <tr key={s.id} className="border-t border-slate-100 align-top">
                <td className="px-3 py-2">
                  <Link href={`/admin/families/${s.family.id}`} className="font-semibold text-rose-600 underline">
                    {s.family.name}
                  </Link>
                  <p className="text-slate-500">{s.user.email}</p>
                </td>
                <td className="py-2">
                  {planOf(s.plan).name}
                  <p className="text-slate-500">
                    {s.productId} · {s.basePlanId === "yearly" ? "연간" : "월간"}
                  </p>
                </td>
                <td className="py-2">
                  {SUB_STATE_KO[s.state] ?? s.state}
                  {!s.acknowledged && <p className="text-amber-600">승인 대기</p>}
                  {s.lastCheckError && <p className="text-red-600">오류: {s.lastCheckError}</p>}
                </td>
                <td className="py-2">
                  {s.expiresAt ? formatKstDateTime(s.expiresAt) : "-"}
                  <p className="text-slate-500">{s.autoRenewing ? "자동갱신" : "자동갱신 꺼짐"}</p>
                </td>
                <td className="py-2 text-slate-500">{formatKstDateTime(s.lastCheckedAt)}</td>
                <td className="px-3 py-2">
                  <SubActions id={s.id} state={s.state} />
                </td>
              </tr>
            ))}
            {subs.length === 0 && (
              <tr>
                <td colSpan={6} className="px-3 py-8 text-center text-slate-400">
                  구독 내역이 없습니다.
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
              href={`/admin/billing?state=${state}&q=${encodeURIComponent(q)}&page=${n}`}
              className={`rounded px-2 py-1 ${n === p ? "bg-slate-900 text-white" : "bg-white ring-1 ring-slate-200"}`}
            >
              {n}
            </Link>
          ))}
        </div>
      )}

      <section className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <h2 className="mb-2 font-bold text-slate-900">최근 Google 실시간 알림</h2>
        {events.length === 0 ? (
          <p className="text-xs text-slate-400">아직 받은 알림이 없습니다.</p>
        ) : (
          <ul className="space-y-1 text-xs">
            {events.map((e) => (
              <li key={e.id} className="flex flex-wrap justify-between gap-2">
                <span>
                  {e.kind === "SUBSCRIPTION" ? `구독 ${RTDN_KO[e.notificationType ?? 0] ?? e.notificationType}` : e.kind}
                  <span className={`ml-2 rounded px-1 ${e.status === "DONE" ? "bg-emerald-50 text-emerald-700" : e.status === "FAILED_PERMANENT" || e.status === "RETRY" ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-500"}`}>
                    {e.status}
                  </span>
                  {e.error && <span className="ml-1 text-red-600">{e.error}</span>}
                </span>
                <span className="text-slate-400">{formatKstDateTime(e.createdAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
