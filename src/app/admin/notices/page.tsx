import prisma from "@/lib/db";
import { formatKstDateTime } from "@/lib/date";
import { requireAdminPage } from "../_lib";
import { createNotice, deleteNotice, setNoticeActive } from "../actions";
import { ActionButton, ActionForm } from "../ActionButton";

export const dynamic = "force-dynamic";

export default async function AdminNotices() {
  await requireAdminPage();
  const rows = await prisma.notice.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
  return (
    <div className="space-y-4 text-sm">
      <div>
        <h1 className="text-xl font-black text-slate-900">공지</h1>
        <p className="text-xs text-slate-500">켜 둔 공지 중 가장 최근 것 하나가 앱 상단에 보입니다. 회원이 닫으면 그 공지는 다시 안 보여요.</p>
      </div>
      <section className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
        <h2 className="font-bold">새 공지</h2>
        <ActionForm action={createNotice} submitLabel="공지 올리기" className="mt-2 space-y-2">
          <input name="title" placeholder="제목" className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs" />
          <textarea name="body" rows={3} placeholder="내용 (선택)" className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs" />
        </ActionForm>
      </section>
      <ul className="space-y-2">
        {rows.map((n) => (
          <li key={n.id} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-slate-900">
                {n.title}
                <span className={`ml-2 rounded px-1.5 py-0.5 text-[10px] ${n.active ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                  {n.active ? "게시 중" : "내림"}
                </span>
              </p>
              <span className="text-[11px] text-slate-400">{formatKstDateTime(n.createdAt)}</span>
            </div>
            {n.body && <p className="mt-1 whitespace-pre-wrap text-xs text-slate-600">{n.body}</p>}
            <div className="mt-2 flex gap-2">
              <ActionButton action={setNoticeActive.bind(null, n.id, !n.active)} label={n.active ? "내리기" : "다시 게시"} />
              <ActionButton action={deleteNotice.bind(null, n.id)} label="삭제" tone="danger" confirmText="이 공지를 삭제할까요?" />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
