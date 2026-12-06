"use server";

import { revalidatePath } from "next/cache";
import prisma from "@/lib/db";
import { PLANS, type PlanId } from "@/lib/plans";
import { adminPlayApi, playConfigured, recomputeFamilyPlan, verifyAndApply, markRevoked } from "@/lib/play-billing";
import { getPlanOverrides, savePlanOverrides, type PlanOverrides } from "@/lib/settings";
import { adminLog, requireAdminAction, SUB_STATE_KO } from "./_lib";

const GB = 1024 ** 3;
const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();

export type ActionResult = { ok: boolean; message: string };

// ───────────── 회원 ─────────────

export async function setUserSuspended(userId: string, suspend: boolean, reason?: string): Promise<ActionResult> {
  await requireAdminAction();
  const u = await prisma.user.findUnique({ where: { id: userId } });
  if (!u) return { ok: false, message: "회원을 찾을 수 없습니다." };
  if (u.email === "admin") return { ok: false, message: "관리자 계정은 정지할 수 없습니다." };
  await prisma.user.update({
    where: { id: userId },
    data: suspend ? { suspendedAt: new Date(), suspendReason: reason?.trim() || null } : { suspendedAt: null, suspendReason: null },
  });
  if (suspend) await prisma.session.deleteMany({ where: { userId } });
  await adminLog(suspend ? "회원 정지" : "회원 정지 해제", u.email, reason);
  revalidatePath("/admin/users");
  return { ok: true, message: suspend ? "정지했습니다. 바로 로그아웃됩니다." : "정지를 풀었습니다." };
}

export async function setUserAdmin(userId: string, admin: boolean): Promise<ActionResult> {
  await requireAdminAction();
  const u = await prisma.user.findUnique({ where: { id: userId } });
  if (!u) return { ok: false, message: "회원을 찾을 수 없습니다." };
  if (u.email === "admin" && !admin) return { ok: false, message: "기본 관리자 계정의 권한은 뺄 수 없습니다." };
  await prisma.user.update({ where: { id: userId }, data: { isAdmin: admin } });
  await adminLog(admin ? "관리자 권한 부여" : "관리자 권한 해제", u.email);
  revalidatePath("/admin/users");
  return { ok: true, message: admin ? "관리자 권한을 줬습니다." : "관리자 권한을 뺐습니다." };
}

// ───────────── 가족 · 요금제 직접 부여 ─────────────

export async function grantFamilyPlan(familyId: string, plan: string, days: number, note: string): Promise<ActionResult> {
  await requireAdminAction();
  if (!(plan in PLANS) || plan === "FREE") return { ok: false, message: "요금제를 골라 주세요." };
  if (!Number.isFinite(days) || days < 1 || days > 3660) return { ok: false, message: "기간은 1~3660일로 넣어 주세요." };
  const fam = await prisma.family.findUnique({ where: { id: familyId } });
  if (!fam) return { ok: false, message: "가족을 찾을 수 없습니다." };
  const until = new Date(Date.now() + days * 24 * 3600 * 1000);
  await prisma.family.update({ where: { id: familyId }, data: { grantPlan: plan, grantUntil: until, grantNote: note.trim() || null } });
  await recomputeFamilyPlan(familyId);
  await adminLog("요금제 직접 부여", fam.name, { plan, days, note });
  revalidatePath(`/admin/families/${familyId}`);
  return { ok: true, message: `${PLANS[plan as PlanId].name}을(를) ${days}일 동안 줬습니다.` };
}

export async function clearFamilyGrant(familyId: string): Promise<ActionResult> {
  await requireAdminAction();
  const fam = await prisma.family.findUnique({ where: { id: familyId } });
  if (!fam) return { ok: false, message: "가족을 찾을 수 없습니다." };
  await prisma.family.update({ where: { id: familyId }, data: { grantPlan: null, grantUntil: null, grantNote: null } });
  await recomputeFamilyPlan(familyId);
  await adminLog("직접 부여 요금제 회수", fam.name);
  revalidatePath(`/admin/families/${familyId}`);
  return { ok: true, message: "직접 준 요금제를 거둬들였습니다. (Google 구독은 그대로)" };
}

// ───────────── 요금제 설정 ─────────────

export async function savePlans(form: FormData): Promise<ActionResult> {
  await requireAdminAction();
  const current = await getPlanOverrides();
  const next: PlanOverrides = { ...current };
  for (const id of Object.keys(PLANS) as PlanId[]) {
    const quotaGb = Number(str(form, `${id}.quotaGb`));
    const video = str(form, `${id}.maxVideoMin`);
    const prices: Record<string, { priceKRW?: number; label?: string }> = {};
    for (const p of PLANS[id].prices) {
      const priceKRW = Number(str(form, `${id}.${p.basePlanId}.price`).replace(/[^0-9]/g, ""));
      prices[p.basePlanId] = { priceKRW: priceKRW > 0 ? priceKRW : undefined, label: str(form, `${id}.${p.basePlanId}.label`) || undefined };
    }
    next[id] = {
      name: str(form, `${id}.name`) || undefined,
      quotaBytes: quotaGb > 0 ? Math.round(quotaGb * GB) : undefined,
      perks: str(form, `${id}.perks`).split("\n").map((s) => s.trim()).filter(Boolean),
      maxVideoSec: video === "" ? null : Math.max(1, Math.round(Number(video) * 60)),
      keepOriginals: form.get(`${id}.keepOriginals`) === "on",
      prices,
    };
  }
  await savePlanOverrides(next);
  await adminLog("요금제 설정 저장", null, next);
  revalidatePath("/admin/plans");
  return { ok: true, message: "저장했습니다. 앱·웹 화면에 바로(최대 30초) 반영됩니다." };
}

export async function resetPlans(): Promise<ActionResult> {
  await requireAdminAction();
  await savePlanOverrides({});
  await adminLog("요금제 설정 초기화");
  revalidatePath("/admin/plans");
  return { ok: true, message: "기본값으로 되돌렸습니다." };
}

// ───────────── Google Play 구독 ─────────────

async function findSub(id: string) {
  return prisma.subscription.findUnique({ where: { id }, include: { family: { select: { name: true } } } });
}

export async function recheckSubscription(id: string): Promise<ActionResult> {
  await requireAdminAction();
  const s = await findSub(id);
  if (!s) return { ok: false, message: "구독을 찾을 수 없습니다." };
  if (!playConfigured()) return { ok: false, message: "Google Play 연결 설정이 없습니다." };
  try {
    const r = await verifyAndApply({ purchaseToken: s.purchaseToken, source: "recheck" });
    await adminLog("구독 다시 확인", s.family.name, { id, state: r.sub.state });
    revalidatePath("/admin/billing");
    return { ok: true, message: `Google 기준으로 맞췄습니다: ${SUB_STATE_KO[r.sub.state] ?? r.sub.state}` };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "확인 실패" };
  }
}

export async function cancelSubscription(id: string): Promise<ActionResult> {
  await requireAdminAction();
  const s = await findSub(id);
  if (!s) return { ok: false, message: "구독을 찾을 수 없습니다." };
  const api = adminPlayApi();
  if (!api.cancel || !playConfigured()) return { ok: false, message: "Google Play 연결 설정이 없습니다." };
  try {
    await api.cancel(s.productId, s.purchaseToken);
    await verifyAndApply({ purchaseToken: s.purchaseToken, source: "recheck" }).catch(() => undefined);
    await adminLog("구독 자동갱신 해지", s.family.name, { id, productId: s.productId });
    revalidatePath("/admin/billing");
    return { ok: true, message: "자동 갱신을 멈췄습니다. 이미 결제한 기간까지는 계속 쓸 수 있어요." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "해지 실패" };
  }
}

export async function refundSubscription(id: string): Promise<ActionResult> {
  await requireAdminAction();
  const s = await findSub(id);
  if (!s) return { ok: false, message: "구독을 찾을 수 없습니다." };
  const api = adminPlayApi();
  if (!api.revokeWithRefund || !playConfigured()) return { ok: false, message: "Google Play 연결 설정이 없습니다." };
  try {
    await api.revokeWithRefund(s.purchaseToken);
    await markRevoked(s.purchaseToken);
    await adminLog("구독 전액 환불·즉시 종료", s.family.name, { id, productId: s.productId });
    revalidatePath("/admin/billing");
    return { ok: true, message: "전액 환불하고 바로 종료했습니다. 가족은 무료 요금제로 바뀝니다." };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "환불 실패" };
  }
}

// ───────────── 문의 · 공지 ─────────────

export async function answerInquiry(id: string, answer: string): Promise<ActionResult> {
  await requireAdminAction();
  const text = answer.trim();
  if (text.length < 2) return { ok: false, message: "답변을 입력해 주세요." };
  await prisma.inquiry.update({ where: { id }, data: { answer: text, answeredAt: new Date(), status: "ANSWERED" } });
  await adminLog("문의 답변", id);
  revalidatePath("/admin/inquiries");
  return { ok: true, message: "답변을 저장했습니다. 회원의 설정 화면에 보입니다." };
}

export async function createNotice(form: FormData): Promise<ActionResult> {
  await requireAdminAction();
  const title = str(form, "title");
  const body = str(form, "body");
  if (!title) return { ok: false, message: "제목을 입력해 주세요." };
  await prisma.notice.create({ data: { title, body } });
  await adminLog("공지 등록", title);
  revalidatePath("/admin/notices");
  return { ok: true, message: "공지를 올렸습니다. 앱 상단에 보입니다." };
}

export async function setNoticeActive(id: string, active: boolean): Promise<ActionResult> {
  await requireAdminAction();
  await prisma.notice.update({ where: { id }, data: { active } });
  await adminLog(active ? "공지 켜기" : "공지 내리기", id);
  revalidatePath("/admin/notices");
  return { ok: true, message: active ? "공지를 다시 보이게 했습니다." : "공지를 내렸습니다." };
}

export async function deleteNotice(id: string): Promise<ActionResult> {
  await requireAdminAction();
  await prisma.notice.delete({ where: { id } });
  await adminLog("공지 삭제", id);
  revalidatePath("/admin/notices");
  return { ok: true, message: "삭제했습니다." };
}

// ───────────── 폼에서 부르는 버전 ─────────────

export async function grantFamilyPlanForm(familyId: string, form: FormData): Promise<ActionResult> {
  return grantFamilyPlan(familyId, str(form, "plan"), Number(str(form, "days")), str(form, "note"));
}

export async function answerInquiryForm(id: string, form: FormData): Promise<ActionResult> {
  return answerInquiry(id, str(form, "answer"));
}

export async function suspendUserForm(userId: string, form: FormData): Promise<ActionResult> {
  return setUserSuspended(userId, true, str(form, "reason"));
}
