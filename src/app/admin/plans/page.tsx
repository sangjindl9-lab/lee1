import { PLANS, formatBytes, type PlanId } from "@/lib/plans";
import { adminPlayApi, playConfigured } from "@/lib/play-billing";
import { planDefaults } from "@/lib/settings";
import { requireAdminPage, won } from "../_lib";
import { resetPlans, savePlans } from "../actions";
import { ActionButton, ActionForm } from "../ActionButton";

export const dynamic = "force-dynamic";

const GB = 1024 ** 3;
const CONSOLE = "https://play.google.com/console/u/0/developers/9163870041867487943/app/4975722503027873588/subscriptions/s";

type PlayProduct = {
  basePlans?: Array<{ basePlanId: string; state?: string; regionalConfigs?: Array<{ regionCode: string; price?: { units?: string; nanos?: number } }> }>;
  listings?: Array<{ languageCode: string; title?: string }>;
};

/** Play Console 에 등록된 실제 한국 가격 (읽기만) */
async function playPrices(productId: string): Promise<{ title?: string; prices: Record<string, number | null> } | null> {
  const api = adminPlayApi();
  if (!api.getProduct || !playConfigured()) return null;
  try {
    const p = (await Promise.race([api.getProduct(productId), new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 6000))])) as PlayProduct;
    const prices: Record<string, number | null> = {};
    for (const b of p.basePlans ?? []) {
      const kr = b.regionalConfigs?.find((r) => r.regionCode === "KR");
      prices[b.basePlanId] = kr?.price?.units ? Number(kr.price.units) : null;
    }
    return { title: p.listings?.find((l) => l.languageCode.startsWith("ko"))?.title ?? p.listings?.[0]?.title, prices };
  } catch {
    return null;
  }
}

export default async function AdminPlans() {
  await requireAdminPage();
  const defaults = planDefaults();
  const ids = Object.keys(PLANS) as PlanId[];
  const play = Object.fromEntries(
    await Promise.all(ids.map(async (id) => [id, PLANS[id].productId ? await playPrices(PLANS[id].productId!) : null] as const)),
  );

  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-black text-slate-900">요금제 설정</h1>
          <p className="max-w-2xl text-xs text-slate-500">
            이름·용량·혜택 문구·동영상 길이·원본 보관은 저장 즉시 앱과 웹에 반영됩니다. <b>실제 결제 금액은 Google Play Console 가격이 기준</b>이라,
            금액을 바꾸려면 오른쪽 위 ‘Play에서 가격 바꾸기’로 Play Console에서도 같이 바꿔 주세요. 여기 금액은 웹 화면 표시와 손익 계산에 쓰입니다.
          </p>
        </div>
        <ActionButton action={resetPlans} label="기본값으로 되돌리기" confirmText="모든 요금제 설정을 처음 값으로 되돌릴까요?" />
      </div>

      <ActionForm action={savePlans} submitLabel="요금제 설정 저장" confirmText="요금제 설정을 저장할까요? 용량을 줄이면 넘는 가족은 새로 올리기가 막힙니다.">
        <div className="grid gap-4 lg:grid-cols-2">
          {ids.map((id) => {
            const pl = PLANS[id];
            const d = defaults[id];
            const pp = play[id];
            return (
              <fieldset key={id} className="rounded-2xl bg-white p-4 ring-1 ring-slate-200">
                <legend className="px-1 text-xs font-bold text-slate-500">
                  {id === "FREE" ? "무료" : `Play 상품 ${pl.productId}`}
                </legend>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label className="col-span-2">
                    <span className="text-slate-500">표시 이름</span>
                    <input name={`${id}.name`} defaultValue={pl.name} placeholder={d.name} className="mt-0.5 w-full rounded-lg border border-slate-200 px-2 py-1.5" />
                  </label>
                  <label>
                    <span className="text-slate-500">용량 (GB)</span>
                    <input
                      name={`${id}.quotaGb`}
                      type="number"
                      step="0.1"
                      min="0.1"
                      defaultValue={Math.round((pl.quotaBytes / GB) * 10) / 10}
                      className="mt-0.5 w-full rounded-lg border border-slate-200 px-2 py-1.5"
                    />
                  </label>
                  <label>
                    <span className="text-slate-500">동영상 최대 길이 (분, 비우면 제한 없음)</span>
                    <input
                      name={`${id}.maxVideoMin`}
                      type="number"
                      step="0.5"
                      min="0.5"
                      defaultValue={pl.maxVideoSec ? pl.maxVideoSec / 60 : ""}
                      className="mt-0.5 w-full rounded-lg border border-slate-200 px-2 py-1.5"
                    />
                  </label>
                  <label className="col-span-2 flex items-center gap-2">
                    <input type="checkbox" name={`${id}.keepOriginals`} defaultChecked={pl.keepOriginals} />
                    <span>사진·동영상 원본 그대로 보관 (끄면 고화질 압축본·720p)</span>
                  </label>
                  {pl.prices.map((pr) => (
                    <div key={pr.basePlanId} className="col-span-2 grid grid-cols-2 gap-2 rounded-xl bg-slate-50 p-2">
                      <label>
                        <span className="text-slate-500">{pr.basePlanId === "yearly" ? "연간" : "월간"} 금액 (원)</span>
                        <input
                          name={`${id}.${pr.basePlanId}.price`}
                          type="number"
                          min="100"
                          defaultValue={pr.priceKRW}
                          className="mt-0.5 w-full rounded-lg border border-slate-200 px-2 py-1.5"
                        />
                      </label>
                      <label>
                        <span className="text-slate-500">표시 문구</span>
                        <input name={`${id}.${pr.basePlanId}.label`} defaultValue={pr.label} className="mt-0.5 w-full rounded-lg border border-slate-200 px-2 py-1.5" />
                      </label>
                      <p className="col-span-2 text-[11px]">
                        Play Console 실제 가격:{" "}
                        {pp ? (
                          pp.prices[pr.basePlanId] != null ? (
                            <b className={pp.prices[pr.basePlanId] === pr.priceKRW ? "text-emerald-600" : "text-red-600"}>
                              {won(pp.prices[pr.basePlanId]!)}
                              {pp.prices[pr.basePlanId] === pr.priceKRW ? " (일치)" : " (다름 — Play Console에서 맞춰 주세요)"}
                            </b>
                          ) : (
                            <span className="text-slate-400">한국 가격 없음</span>
                          )
                        ) : (
                          <span className="text-slate-400">불러오지 못함</span>
                        )}
                      </p>
                    </div>
                  ))}
                  <label className="col-span-2">
                    <span className="text-slate-500">혜택 문구 (한 줄에 하나)</span>
                    <textarea
                      name={`${id}.perks`}
                      rows={4}
                      defaultValue={pl.perks.join("\n")}
                      className="mt-0.5 w-full rounded-lg border border-slate-200 px-2 py-1.5"
                    />
                  </label>
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                  <span>
                    기본값: {d.name} · {formatBytes(d.quotaBytes)}
                    {d.prices.map((x) => ` · ${x.label}`).join("")}
                  </span>
                  {pl.productId && (
                    <a href={`${CONSOLE}/${pl.productId}`} target="_blank" rel="noreferrer" className="font-bold text-rose-600 underline">
                      Play에서 가격 바꾸기 ↗
                    </a>
                  )}
                </div>
                {pp?.title && pp.title !== pl.name && (
                  <p className="mt-1 text-[11px] text-amber-600">Play 결제창 이름은 ‘{pp.title}’입니다. 같게 하려면 Play Console에서 이름도 바꿔 주세요.</p>
                )}
              </fieldset>
            );
          })}
        </div>
      </ActionForm>
    </div>
  );
}
