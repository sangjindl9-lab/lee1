import { notFound, redirect } from "next/navigation";
import prisma from "@/lib/db";
import { getSessionUser, type SessionUser } from "@/lib/auth";
import { isAdminUser } from "@/lib/admin";
import { ensureSettings } from "@/lib/settings";

/** 관리자 페이지 공통: 로그인 안 했으면 로그인으로. 관리자가 아니면 내용 없이(레이아웃이 안내를 보여 준다) */
export async function requireAdminPage(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login?next=/admin");
  if (!(await isAdminUser(user))) notFound();
  await ensureSettings();
  return user;
}

/** 서버 액션 공통: 관리자만 */
export async function requireAdminAction(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user || !(await isAdminUser(user))) throw new Error("관리자만 할 수 있습니다.");
  await ensureSettings();
  return user;
}

export async function adminLog(action: string, target?: string | null, detail?: unknown) {
  await prisma.adminLog
    .create({ data: { action, target: target ?? null, detail: detail === undefined ? null : typeof detail === "string" ? detail : JSON.stringify(detail) } })
    .catch(() => undefined);
}

export const won = (n: number) => `${Math.round(n).toLocaleString("ko-KR")}원`;

export const SUB_STATE_KO: Record<string, string> = {
  SUBSCRIPTION_STATE_ACTIVE: "이용 중",
  SUBSCRIPTION_STATE_IN_GRACE_PERIOD: "결제 유예",
  SUBSCRIPTION_STATE_ON_HOLD: "결제 보류",
  SUBSCRIPTION_STATE_PAUSED: "일시 중지",
  SUBSCRIPTION_STATE_CANCELED: "해지 예약",
  SUBSCRIPTION_STATE_EXPIRED: "만료",
  SUBSCRIPTION_STATE_PENDING: "결제 대기",
  REPLACED: "다른 요금제로 변경됨",
  REVOKED: "환불·취소됨",
};
