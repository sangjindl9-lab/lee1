/**
 * 관리자 기능: 요금제 직접 부여(기한·Google 구독과의 우선순위), 회원 정지(세션 차단), 요금제 설정 덮어쓰기.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import prisma from "@/lib/db";
import { createSession, resolveSession } from "@/lib/auth";
import { recomputeFamilyPlan } from "@/lib/play-billing";
import { getEffectiveUsage, reserveQuota } from "@/lib/entitlement";
import { PLANS } from "@/lib/plans";
import { ensureSettings, savePlanOverrides } from "@/lib/settings";
import { makeFamily, resetDb } from "./helpers";
import { DAY, fromNow, GB, MB } from "./mock-play";

let ctx: Awaited<ReturnType<typeof makeFamily>>;
const BASE_FREE = PLANS.FREE.quotaBytes;
const BASE_50_NAME = PLANS.FAMILY_50.name;

beforeEach(async () => {
  await resetDb();
  await savePlanOverrides({});
  ctx = await makeFamily();
});

afterAll(async () => {
  await savePlanOverrides({});
});

describe("요금제 직접 부여", () => {
  it("기한 안에는 부여한 요금제, 기한이 지나면 무료로 돌아간다", async () => {
    await prisma.family.update({ where: { id: ctx.family.id }, data: { grantPlan: "FAMILY_200", grantUntil: fromNow(10 * DAY) } });
    const r = await recomputeFamilyPlan(ctx.family.id);
    expect(r.plan).toBe("FAMILY_200");
    expect((await getEffectiveUsage(ctx.family.id)).quotaBytes).toBe(PLANS.FAMILY_200.quotaBytes);

    // 시간이 흘러 기한이 지난 상황: 부여 기한과 기록상 만료 시각이 모두 지남 → 다음 조회 때 다시 계산된다
    await prisma.family.update({ where: { id: ctx.family.id }, data: { grantUntil: fromNow(-1000), planExpiresAt: fromNow(-1000) } });
    const u = await getEffectiveUsage(ctx.family.id);
    expect(u.plan.id).toBe("FREE");
  });

  it("Google 구독이 더 높으면 구독이 이긴다", async () => {
    await prisma.subscription.create({
      data: {
        familyId: ctx.family.id,
        userId: ctx.dad.id,
        productId: "family_1tb",
        basePlanId: "monthly",
        plan: "FAMILY_1TB",
        purchaseToken: "tok-admin-1",
        state: "SUBSCRIPTION_STATE_ACTIVE",
        expiresAt: fromNow(20 * DAY),
        acknowledged: true,
      },
    });
    await prisma.family.update({ where: { id: ctx.family.id }, data: { grantPlan: "FAMILY_50", grantUntil: fromNow(60 * DAY) } });
    expect((await recomputeFamilyPlan(ctx.family.id)).plan).toBe("FAMILY_1TB");
  });

  it("부여 회수 후에는 무료", async () => {
    await prisma.family.update({ where: { id: ctx.family.id }, data: { grantPlan: "FAMILY_50", grantUntil: fromNow(DAY) } });
    expect((await recomputeFamilyPlan(ctx.family.id)).plan).toBe("FAMILY_50");
    await prisma.family.update({ where: { id: ctx.family.id }, data: { grantPlan: null, grantUntil: null } });
    expect((await recomputeFamilyPlan(ctx.family.id)).plan).toBe("FREE");
  });
});

describe("회원 정지", () => {
  it("정지하면 기존 세션이 바로 무효가 된다", async () => {
    const { token } = await createSession(ctx.mom.id);
    expect(await resolveSession(token)).not.toBeNull();
    await prisma.user.update({ where: { id: ctx.mom.id }, data: { suspendedAt: new Date() } });
    expect(await resolveSession(token)).toBeNull();
    await prisma.user.update({ where: { id: ctx.mom.id }, data: { suspendedAt: null } });
    expect(await resolveSession(token)).not.toBeNull();
  });
});

describe("요금제 설정", () => {
  it("무료 용량·이름을 바꾸면 용량 검사와 화면 값이 바로 바뀌고, 초기화하면 돌아온다", async () => {
    await savePlanOverrides({ FREE: { quotaBytes: 2 * GB }, FAMILY_50: { name: "패밀리 라이트" } });
    expect(PLANS.FREE.quotaBytes).toBe(2 * GB);
    expect(PLANS.FAMILY_50.name).toBe("패밀리 라이트");
    expect(PLANS.FAMILY_50.productId).toBe("family_50"); // 상품 ID 는 그대로
    await prisma.family.update({ where: { id: ctx.family.id }, data: { usedBytes: BigInt(BASE_FREE + 100 * MB) } });
    await expect(reserveQuota(ctx.family.id, 100 * MB)).resolves.toBeTruthy();

    await savePlanOverrides({});
    await ensureSettings(true);
    expect(PLANS.FREE.quotaBytes).toBe(BASE_FREE);
    expect(PLANS.FAMILY_50.name).toBe(BASE_50_NAME);
    await expect(reserveQuota(ctx.family.id, 100 * MB)).rejects.toMatchObject({ code: "QUOTA_EXCEEDED" });
  });
});
