import Link from "next/link";
import { notFound } from "next/navigation";
import prisma from "@/lib/db";
import { PAID_PLANS, PLANS, formatBytes, planOf } from "@/lib/plans";
import { formatKstDate, formatKstDateTime } from "@/lib/date";
import { requireAdminPage, SUB_STATE_KO } from "../../_lib";
import { clearFamilyGrant, grantFamilyPlanForm } from "../../actions";
import { ActionButton, ActionForm } from "../../ActionButton";
import SubActions from "../../billing/SubActions";

export const dynamic = "force-dynamic";

export default async function AdminFamilyDetail({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminPage();
  const { id } = await params;
  const f = await prisma.family.findUnique({
    where: { id },
    include: {
      members: { orderBy: { createdAt: "asc" } },
      children: { orderBy: { sortOrder: "asc" } },
      subscriptions: { orderBy: { createdAt: "desc" }, include: { user: { select: { email: true } } } },
      _count: { select: { media: true, albums: true, care: true } },
    },
  });
  if (!f) notFound();
  const trashed = await prisma.mediaAsset.count({ where: { familyId: id, deletedAt: { not: null } } });
  const pl = planOf(f.plan);
  const used = Number(f.usedBytes);
  const grantActive = f.grantPlan && f.grantUntil && f.grantUntil > new Date();

  return (
    <div className="space-y-4 text-sm">
      <div>
        <Link href="/admin/families" className="text-xs text-slate-500 underline">
          ← 가족 목록
        </Link>
        <h1 className="mt-1 text-xl font-black text-slate-900">{f.name}</h1>
        <p className="text-xs text-slate-500">
          가입 {formatKstDate(f.createdAt)} · 초대 코드 {f.inviteCode}
        </p>
      </div>

      <section className="grid gap-3 sm:grid-cols-4">
        {[
          ["지금 요금제", pl.name],
          ["만료(다음 확인)", f.planExpiresAt ? formatKstDateTime(f.planExpiresAt) : "-"],
          ["사용량", `${formatBytes(used)} / ${formatBytes(pl.quotaBytes)}`],
          ["사진·동영상", `${f._count.media.toLocaleString()}개 (휴지통 ${trashed})`],
        ].map(([k, v]) => (
          <div key={k} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
            <p className="text-[11px] text-slate-500">{k}</p>
            <p className="font-black text-slate-900">{v}</p>
          </div>
        ))}
      </section>

      {f.retentionUntil && (
        <p className="rounded-xl bg-amber-50 px-4 py-2 text-xs text-amber-800 ring-1 ring-amber-200">
          구독이 끝나 무료 용량을 넘었습니다. {formatKstDate(f.retentionUntil)}까지 보관 후 넘는 분량이 정리됩니다.
          {f.retentionDeletedCount > 0 && ` (지금까지 ${f.retentionDeletedCount}개 정리됨)`}
        </p>
      )}

      <section className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <h2 className="font-bold text-slate-900">요금제 직접 부여</h2>
        <p className="text-xs text-slate-500">
          이벤트·보상·오류 보상용. 결제 없이 정한 기간 동안 요금제를 줍니다. Google 구독이 더 높으면 그쪽이 적용됩니다.
        </p>
        {grantActive ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded bg-violet-100 px-2 py-1 font-bold text-violet-700">
              {planOf(f.grantPlan).name} · {formatKstDate(f.grantUntil)}까지
            </span>
            {f.grantNote && <span className="text-slate-500">메모: {f.grantNote}</span>}
            <ActionButton action={clearFamilyGrant.bind(null, f.id)} label="회수" tone="danger" confirmText="직접 준 요금제를 거둬들일까요?" />
          </div>
        ) : null}
        <ActionForm action={grantFamilyPlanForm.bind(null, f.id)} submitLabel={grantActive ? "다시 부여(덮어쓰기)" : "부여하기"} className="mt-3">
          <div className="flex flex-wrap gap-2 text-xs">
            <select name="plan" className="rounded-lg border border-slate-200 px-2 py-1.5">
              {PAID_PLANS.map((p) => (
                <option key={p} value={p}>
                  {PLANS[p].name}
                </option>
              ))}
            </select>
            <input name="days" type="number" min={1} max={3660} defaultValue={30} className="w-24 rounded-lg border border-slate-200 px-2 py-1.5" />
            <span className="self-center text-slate-500">일</span>
            <input name="note" placeholder="메모 (예: 오류 보상)" className="min-w-48 flex-1 rounded-lg border border-slate-200 px-2 py-1.5" />
          </div>
        </ActionForm>
      </section>

      <section className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <h2 className="mb-2 font-bold text-slate-900">구성원</h2>
        <ul className="space-y-1 text-xs">
          {f.members.map((m) => (
            <li key={m.id} className="flex flex-wrap justify-between gap-2">
              <span>
                <b>{m.name}</b> {m.relation ?? m.role} · {m.email}
                {m.suspendedAt && <span className="ml-1 rounded bg-red-100 px-1 font-bold text-red-700">정지</span>}
              </span>
              <span className="text-slate-400">{formatKstDate(m.createdAt)}</span>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-xs text-slate-500">
          아이: {f.children.map((c) => `${c.name}(${c.nickname})`).join(", ") || "없음"} · 앨범 {f._count.albums}개 · 육아기록 {f._count.care}건
        </p>
      </section>

      <section className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <h2 className="mb-2 font-bold text-slate-900">Google Play 구독 내역</h2>
        {f.subscriptions.length === 0 ? (
          <p className="text-xs text-slate-400">구독한 적이 없습니다.</p>
        ) : (
          <ul className="space-y-2 text-xs">
            {f.subscriptions.map((s) => (
              <li key={s.id} className="rounded-xl bg-slate-50 p-3">
                <p className="font-semibold">
                  {planOf(s.plan).name} · {s.basePlanId === "yearly" ? "연간" : "월간"} · {SUB_STATE_KO[s.state] ?? s.state}
                  {!s.autoRenewing && s.state === "SUBSCRIPTION_STATE_ACTIVE" ? " (자동갱신 꺼짐)" : ""}
                </p>
                <p className="text-slate-500">
                  결제자 {s.user.email} · 시작 {formatKstDate(s.createdAt)} · 만료 {s.expiresAt ? formatKstDateTime(s.expiresAt) : "-"}
                  {s.lastCheckError && <span className="ml-1 text-red-600">확인 오류: {s.lastCheckError}</span>}
                </p>
                <div className="mt-1.5">
                  <SubActions id={s.id} state={s.state} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
