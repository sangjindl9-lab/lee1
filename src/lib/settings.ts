/**
 * 관리자 설정: 요금제 이름·용량·혜택 문구·동영상 길이·표시 가격을 DB(AppSetting)에 두고 PLANS 에 덮어쓴다.
 * - 상품 ID(Play 구독 상품)는 바꾸지 않는다.
 * - 실제 결제 금액은 Google Play Console 가격이 기준이다. 여기의 가격은 웹 화면 표시와 손익 계산용.
 * - 여러 곳에서 PLANS 를 동기적으로 읽으므로, 30초마다(또는 저장 즉시) 다시 읽어 제자리에서 바꾼다.
 */
import prisma from "./db";
import { PLANS, type PlanDef, type PlanId } from "./plans";

const BASE: Record<PlanId, PlanDef> = structuredClone(PLANS);
const TTL_MS = 30_000;
let loadedAt = 0;

export type PlanOverride = {
  name?: string;
  quotaBytes?: number;
  perks?: string[];
  maxVideoSec?: number | null;
  keepOriginals?: boolean;
  prices?: Record<string, { priceKRW?: number; label?: string }>;
};
export type PlanOverrides = Partial<Record<PlanId, PlanOverride>>;

export function planDefaults(): Record<PlanId, PlanDef> {
  return structuredClone(BASE);
}

export function applyPlanOverrides(overrides: PlanOverrides) {
  for (const id of Object.keys(BASE) as PlanId[]) {
    const base = BASE[id];
    const ov = overrides[id] ?? {};
    const target = PLANS[id];
    target.name = ov.name?.trim() || base.name;
    target.quotaBytes = ov.quotaBytes && ov.quotaBytes > 0 ? ov.quotaBytes : base.quotaBytes;
    target.perks = ov.perks && ov.perks.length ? [...ov.perks] : [...base.perks];
    target.maxVideoSec = ov.maxVideoSec === undefined ? base.maxVideoSec : ov.maxVideoSec;
    target.keepOriginals = ov.keepOriginals ?? base.keepOriginals;
    target.prices = base.prices.map((p) => {
      const o = ov.prices?.[p.basePlanId];
      return {
        ...p,
        priceKRW: o?.priceKRW && o.priceKRW > 0 ? o.priceKRW : p.priceKRW,
        label: o?.label?.trim() || p.label,
      };
    });
  }
}

export async function getPlanOverrides(): Promise<PlanOverrides> {
  const row = await prisma.appSetting.findUnique({ where: { key: "plans" } });
  if (!row) return {};
  try {
    return JSON.parse(row.value) as PlanOverrides;
  } catch {
    return {};
  }
}

/** 요청을 처리하기 전에 불러 최신 설정을 PLANS 에 반영한다 (30초 캐시). DB 오류면 기존 값을 그대로 쓴다. */
export async function ensureSettings(force = false) {
  if (!force && Date.now() - loadedAt < TTL_MS) return;
  loadedAt = Date.now();
  try {
    applyPlanOverrides(await getPlanOverrides());
  } catch {
    /* 설정을 못 읽어도 서비스는 기본값으로 계속 */
  }
}

export async function savePlanOverrides(overrides: PlanOverrides) {
  await prisma.appSetting.upsert({
    where: { key: "plans" },
    update: { value: JSON.stringify(overrides) },
    create: { key: "plans", value: JSON.stringify(overrides) },
  });
  applyPlanOverrides(overrides);
  loadedAt = Date.now();
}
