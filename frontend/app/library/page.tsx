"use client";
import { Check, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, cx, Empty, Page, useAction } from "@/components/ui";
import { api, useApi, usd, when } from "@/lib/api";

export default function Library() {
  const { data, reload } = useApi<any[]>("/projects?status=COMPLETED");
  const [selecting, setSelecting] = useState(false);
  const [sel, setSel] = useState<string[]>([]);
  const act = useAction();
  const toggle = (id: string) => setSel(sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]);
  const remove = (ids: string[]) => {
    if (!ids.length || !confirm(`영상 ${ids.length}개를 삭제할까요? 영상·자막·장면 파일이 모두 지워지고 되돌릴 수 없습니다.`)) return;
    act.run("del", () => api("/projects/delete", { body: { ids } }).then((r) => {
      setSel([]); setSelecting(false); reload();
      if (r.skipped?.length) throw new Error(`제작 중이라 삭제하지 못한 영상 ${r.skipped.length}개`);
    }), "삭제했습니다");
  };
  const all = data || [];
  return (
    <Page title="완성 영상 보관함" meta={data ? `${data.length}개` : undefined}
      actions={all.length > 0 && (selecting ? <>
        <Button kind="ghost" onClick={() => setSel(sel.length === all.length ? [] : all.map((p) => p.id))}>{sel.length === all.length ? "선택 해제" : "전체 선택"}</Button>
        <Button kind="danger" busy={act.busy === "del"} disabled={!sel.length} onClick={() => remove(sel)}><Trash2 size={16} strokeWidth={1.5} />삭제 {sel.length || ""}</Button>
        <Button kind="ghost" onClick={() => { setSelecting(false); setSel([]); }}>취소</Button>
      </> : <Button onClick={() => setSelecting(true)}>선택해서 삭제</Button>)}>
      {act.view}
      {!data ? <Empty>불러오는 중</Empty> : !all.length ? <Empty>완성된 영상이 여기에 모입니다</Empty> : (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6 gap-x-4 gap-y-8 mt-2">
          {all.map((p) => {
            const on = sel.includes(p.id);
            const thumb = (
              <div className={cx("aspect-[9/16] rounded-xl overflow-hidden bg-card border relative transition-[border-color,opacity] duration-150", on && "border-[rgba(237,237,237,0.6)]", selecting && !on && "opacity-70")}>
                {p.thumbnail_url && <img src={p.thumbnail_url} alt="" className="w-full h-full object-cover" />}
                <span className="num absolute left-2 bottom-2 text-[12px] bg-deep/80 rounded px-1.5 py-0.5">{usd(p.actual_cost_usd)}</span>
                {selecting && <span className={cx("absolute right-2 top-2 w-6 h-6 rounded-md border flex items-center justify-center", on ? "bg-ink text-deep border-ink" : "bg-deep/70")}>{on && <Check size={14} strokeWidth={2} />}</span>}
              </div>
            );
            return (
              <div key={p.id} className="group relative">
                {selecting ? <button type="button" className="block w-full text-left" onClick={() => toggle(p.id)}>{thumb}</button> : <Link href={`/projects/${p.id}`}>{thumb}</Link>}
                {!selecting && (
                  <button aria-label="삭제" onClick={() => remove([p.id])}
                    className="absolute right-2 top-2 w-8 h-8 rounded-lg bg-deep/80 text-sub hover:text-bad flex items-center justify-center transition-colors duration-150">
                    <Trash2 size={16} strokeWidth={1.5} />
                  </button>
                )}
                <div className="mt-2 leading-5 line-clamp-2">{p.title || p.topic}</div>
                <div className="num text-mute text-[12px] mt-1">{when(p.created_at)}</div>
              </div>
            );
          })}
        </div>
      )}
    </Page>
  );
}
