import prisma from "@/lib/db";
import { formatKstDateTime } from "@/lib/date";
import { requireAdminPage } from "../_lib";

export const dynamic = "force-dynamic";

export default async function AdminLogs() {
  await requireAdminPage();
  const rows = await prisma.adminLog.findMany({ orderBy: { createdAt: "desc" }, take: 200 });
  return (
    <div className="space-y-4 text-sm">
      <div>
        <h1 className="text-xl font-black text-slate-900">작업 기록</h1>
        <p className="text-xs text-slate-500">관리자 화면에서 한 작업(정지·요금제 부여·환불·설정 변경 등) 최근 200건</p>
      </div>
      <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-slate-200">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-left text-slate-500">
            <tr>
              <th className="px-3 py-2">시각</th>
              <th>작업</th>
              <th>대상</th>
              <th className="px-3">내용</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-t border-slate-100 align-top">
                <td className="whitespace-nowrap px-3 py-2 text-slate-500">{formatKstDateTime(r.createdAt)}</td>
                <td className="py-2 font-semibold">{r.action}</td>
                <td className="py-2">{r.target ?? "-"}</td>
                <td className="max-w-md truncate px-3 py-2 text-slate-500" title={r.detail ?? ""}>
                  {r.detail ?? ""}
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={4} className="px-3 py-8 text-center text-slate-400">
                  아직 기록이 없습니다.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
