"use client";

import { useEffect, useState } from "react";

/** 관리자 공지: 닫으면 그 공지는 이 기기에서 다시 안 보인다 */
export default function NoticeBanner({ notice }: { notice: { id: string; title: string; body: string } | null }) {
  const [hidden, setHidden] = useState(true);
  useEffect(() => {
    if (!notice) return;
    try {
      setHidden(localStorage.getItem("fa_notice_closed") === notice.id);
    } catch {
      setHidden(false);
    }
  }, [notice]);
  if (!notice || hidden) return null;
  return (
    <div className="border-b border-sky-100 bg-sky-50">
      <div className="mx-auto flex max-w-6xl items-start gap-3 px-4 py-2 text-xs text-sky-900">
        <span>📢</span>
        <div className="flex-1">
          <b>{notice.title}</b>
          {notice.body && <p className="mt-0.5 whitespace-pre-wrap text-sky-800">{notice.body}</p>}
        </div>
        <button
          className="font-bold text-sky-700"
          onClick={() => {
            try {
              localStorage.setItem("fa_notice_closed", notice.id);
            } catch {
              /* 무시 */
            }
            setHidden(true);
          }}
        >
          닫기
        </button>
      </div>
    </div>
  );
}
