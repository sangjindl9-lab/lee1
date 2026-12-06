import Link from "next/link";
import prisma from "@/lib/db";
import { formatKstDateTime } from "@/lib/date";
import { requireAdminPage } from "../_lib";
import { answerInquiryForm } from "../actions";
import { ActionForm } from "../ActionButton";

export const dynamic = "force-dynamic";

export default async function AdminInquiries({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireAdminPage();
  const { status = "OPEN" } = await searchParams;
  const [open, rows] = await Promise.all([
    prisma.inquiry.count({ where: { status: "OPEN" } }),
    prisma.inquiry.findMany({
      where: status === "ALL" ? {} : { status },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: { user: { select: { email: true, name: true, family: { select: { id: true, name: true } } } } },
    }),
  ]);
  return (
    <div className="space-y-4 text-sm">
      <div>
        <h1 className="text-xl font-black text-slate-900">문의</h1>
        <p className="text-xs text-slate-500">답변 대기 {open}건 · 답변은 회원의 설정 화면 문의 목록에 보입니다</p>
      </div>
      <div className="flex gap-1 text-xs">
        {[
          ["OPEN", "답변 대기"],
          ["ANSWERED", "답변 완료"],
          ["ALL", "전체"],
        ].map(([k, v]) => (
          <Link key={k} href={`/admin/inquiries?status=${k}`} className={`rounded-full px-3 py-1 ${status === k ? "bg-slate-900 text-white" : "bg-white ring-1 ring-slate-200"}`}>
            {v}
          </Link>
        ))}
      </div>
      <ul className="space-y-3">
        {rows.map((r) => (
          <li key={r.id} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
            <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-500">
              <span>
                <b className="text-slate-900">{r.user.name}</b> {r.user.email}
                {r.user.family && (
                  <Link href={`/admin/families/${r.user.family.id}`} className="ml-1 text-rose-600 underline">
                    {r.user.family.name}
                  </Link>
                )}
              </span>
              <span>{formatKstDateTime(r.createdAt)}</span>
            </div>
            <p className="mt-2 whitespace-pre-wrap text-slate-800">{r.message}</p>
            {r.answer && (
              <p className="mt-2 whitespace-pre-wrap rounded-xl bg-emerald-50 p-3 text-xs text-emerald-900">
                <b>답변</b> ({formatKstDateTime(r.answeredAt)}) {r.answer}
              </p>
            )}
            <ActionForm action={answerInquiryForm.bind(null, r.id)} submitLabel={r.answer ? "답변 고치기" : "답변 저장"} className="mt-2">
              <textarea name="answer" rows={2} defaultValue={r.answer ?? ""} placeholder="답변을 입력하세요" className="w-full rounded-lg border border-slate-200 px-2 py-1.5 text-xs" />
            </ActionForm>
          </li>
        ))}
        {rows.length === 0 && <li className="rounded-2xl bg-white p-8 text-center text-xs text-slate-400 ring-1 ring-slate-200">문의가 없습니다.</li>}
      </ul>
    </div>
  );
}
