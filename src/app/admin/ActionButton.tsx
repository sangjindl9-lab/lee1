"use client";

import { useState, useTransition } from "react";
import type { ActionResult } from "./actions";

/** 서버 작업 버튼: 필요하면 확인창을 띄우고, 결과 메시지를 옆에 보여 준다 */
export function ActionButton({
  action,
  label,
  confirmText,
  tone = "default",
}: {
  action: () => Promise<ActionResult>;
  label: string;
  confirmText?: string;
  tone?: "default" | "danger" | "primary";
}) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<ActionResult | null>(null);
  const cls =
    tone === "danger"
      ? "bg-red-50 text-red-700 ring-red-200 hover:bg-red-100"
      : tone === "primary"
        ? "bg-slate-900 text-white ring-slate-900 hover:bg-slate-700"
        : "bg-white text-slate-700 ring-slate-200 hover:bg-slate-50";
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        disabled={pending}
        className={`rounded-lg px-2.5 py-1 text-[11px] font-bold ring-1 disabled:opacity-50 ${cls}`}
        onClick={() => {
          if (confirmText && !window.confirm(confirmText)) return;
          start(async () => setMsg(await action()));
        }}
      >
        {pending ? "처리 중…" : label}
      </button>
      {msg && <span className={`text-[11px] ${msg.ok ? "text-emerald-600" : "text-red-600"}`}>{msg.message}</span>}
    </span>
  );
}

/** 서버 작업 폼: 제출 후 결과 메시지 표시 */
export function ActionForm({
  action,
  children,
  submitLabel,
  confirmText,
  className,
}: {
  action: (form: FormData) => Promise<ActionResult>;
  children: React.ReactNode;
  submitLabel: string;
  confirmText?: string;
  className?: string;
}) {
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<ActionResult | null>(null);
  return (
    <form
      className={className}
      onSubmit={(e) => {
        e.preventDefault();
        if (confirmText && !window.confirm(confirmText)) return;
        const fd = new FormData(e.currentTarget);
        start(async () => setMsg(await action(fd)));
      }}
    >
      {children}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="submit" disabled={pending} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50">
          {pending ? "처리 중…" : submitLabel}
        </button>
        {msg && <span className={`text-xs ${msg.ok ? "text-emerald-600" : "text-red-600"}`}>{msg.message}</span>}
      </div>
    </form>
  );
}
