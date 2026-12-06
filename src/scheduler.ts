import type { AppConfig } from './config.ts';
import type { Store } from './db.ts';
import { generateScheduledDrafts, parseChannels, type DraftGenerationResult } from './service.ts';
import { runAutoPipeline, runRankCheckJob } from './pipeline.ts';
import type { Channel } from './content/templates.ts';
import { kstDateTimeString, kstTimeToUtc, sleep } from './util.ts';

export interface SchedulerHandle {
  stop: () => void;
  nextRuns: () => { rank: string | null; content: string | null; pipeline: string | null };
}

/** 매일 HH:MM (KST) 다음 실행 시각 (항상 미래) */
export function nextDailyRun(hhmm: string, from: Date = new Date()): Date {
  const today = kstTimeToUtc(from, hhmm);
  if (today.getTime() > from.getTime() + 1000) return today;
  return new Date(today.getTime() + 24 * 3_600_000);
}

/** 매주 weekday(1=월 … 7=일) HH:MM (KST) 다음 실행 시각 */
export function nextWeeklyRun(hhmm: string, weekday: number, from: Date = new Date()): Date {
  const target = Math.min(7, Math.max(1, weekday));
  const shifted = new Date(from.getTime() + 9 * 3_600_000);
  const currentWeekday = shifted.getUTCDay() === 0 ? 7 : shifted.getUTCDay();
  let deltaDays = (target - currentWeekday + 7) % 7;
  let candidate = new Date(kstTimeToUtc(new Date(from.getTime() + deltaDays * 86_400_000), hhmm).getTime());
  if (deltaDays === 0 && candidate.getTime() <= from.getTime() + 1000) {
    deltaDays = 7;
    candidate = new Date(kstTimeToUtc(new Date(from.getTime() + deltaDays * 86_400_000), hhmm).getTime());
  }
  return candidate;
}

/**
 * 가장 최근에 지나간 예정 시각 (KST). 매주 주기면 가장 최근 해당 요일.
 * 지금보다 미래인 경우에는 하루(또는 한 주) 전으로 돌립니다.
 */
export function previousSlot(hhmm: string, from: Date = new Date(), weekday?: number): Date {
  const todaySlot = kstTimeToUtc(from, hhmm);
  if (weekday === undefined) {
    return todaySlot.getTime() <= from.getTime() ? todaySlot : new Date(todaySlot.getTime() - 86_400_000);
  }
  const target = Math.min(7, Math.max(1, weekday));
  return new Date(todaySlot.getTime() - backDays(from, target) * 86_400_000);
}

function weekdayOf(date: Date): number {
  const shifted = new Date(date.getTime() + 9 * 3_600_000);
  return shifted.getUTCDay() === 0 ? 7 : shifted.getUTCDay();
}

/** 며칠 전으로 가야 목표 요일이 되는지 */
function backDays(from: Date, target: number): number {
  return (weekdayOf(from) - target + 7) % 7;
}

/**
 * 예정 시각이 지났는데 그 뒤로 아직 실행 기록이 없으면 실행해야 합니다.
 *
 * 例) 매일 09:00 — 09:00 전에는 실행하지 않고, 09:00 을 넘기고 그 뒤 실행 기록이 없을 때만 실행합니다.
 *     매주 월 10:00 — 월요일 10:00 을 넘기고 그 뒤 실행 기록이 없을 때만 실행합니다.
 *
 * (기존 구현은 "다음 예정 시각"을 현재 시각과 비교해서 항상 미래라 절대 실행되지 않았습니다.)
 */
export function isRunDue(
  store: Store,
  kind: string,
  hhmm: string,
  from: Date = new Date(),
  weekday?: number,
): boolean {
  let slot: Date;
  try {
    if (weekday !== undefined && weekdayOf(from) !== Math.min(7, Math.max(1, weekday))) return false;
    slot = kstTimeToUtc(from, hhmm);
  } catch {
    return false;
  }
  if (slot.getTime() > from.getTime()) return false;
  const last = store.lastJobStart(kind);
  if (!last) return true;
  const lastTs = Date.parse(last);
  if (!Number.isFinite(lastTs)) return true;
  return lastTs < slot.getTime();
}

/** 마지막 실행으로부터 hours 시간이 지났으면 true (주기 점검용) */
export function isIntervalDue(store: Store, kind: string, hours: number, from: Date = new Date()): boolean {
  const interval = Math.max(0.25, hours);
  const last = store.lastJobStart(kind);
  if (!last) return true;
  const lastTs = Date.parse(last);
  if (!Number.isFinite(lastTs)) return true;
  return from.getTime() - lastTs >= interval * 3_600_000;
}

function rankSchedule(store: Store): { enabled: boolean; time: string } {
  return {
    enabled: store.getSetting('rank_schedule_enabled') === 'true',
    time: store.getSetting('rank_schedule_time') || '09:00',
  };
}

function contentSchedule(store: Store): { enabled: boolean; time: string; weekly: boolean; weekday: number } {
  return {
    enabled: store.getSetting('content_schedule_enabled') === 'true',
    time: store.getSetting('content_schedule_time') || '10:00',
    weekly: store.getSetting('content_schedule_frequency') === 'weekly',
    weekday: Number.parseInt(store.getSetting('content_schedule_weekday') || '1', 10),
  };
}

/** 다음 순위 점검 시각 — 이미 실행할 때가 됐으면 지금을 돌려줍니다. */
export function computeNextRankRun(store: Store, from: Date = new Date()): Date | null {
  const schedule = rankSchedule(store);
  if (!schedule.enabled) return null;
  try {
    return isRunDue(store, 'rank_check', schedule.time, from) ? from : nextDailyRun(schedule.time, from);
  } catch {
    return null;
  }
}

export function computeNextContentRun(store: Store, from: Date = new Date()): Date | null {
  const schedule = contentSchedule(store);
  if (!schedule.enabled) return null;
  try {
    const due = isRunDue(
      store,
      'content_generation',
      schedule.time,
      from,
      schedule.weekly ? schedule.weekday : undefined,
    );
    if (due) return from;
    return schedule.weekly ? nextWeeklyRun(schedule.time, schedule.weekday, from) : nextDailyRun(schedule.time, from);
  } catch {
    return null;
  }
}

/** 다음 자동 감지(스캔) 시각 */
export function computeNextPipelineRun(store: Store, from: Date = new Date()): Date | null {
  if (store.getSetting('auto_pipeline_enabled') !== 'true') return null;
  const hours = Number(store.getSetting('auto_pipeline_scan_hours') ?? 6);
  const interval = Number.isFinite(hours) && hours > 0 ? hours : 6;
  const last = store.lastJobStart('auto_pipeline');
  if (!last) return from;
  const lastTs = Date.parse(last);
  if (!Number.isFinite(lastTs)) return from;
  const next = lastTs + interval * 3_600_000;
  return next <= from.getTime() ? from : new Date(next);
}

/** 순위 점검 (변동 신호 → ASO·홍보 초안 자동 대응 포함) */
export async function runRankJob(store: Store, config: AppConfig): Promise<{ ok: boolean; message: string }> {
  const result = await runRankCheckJob(store, config);
  return { ok: result.ok, message: result.message };
}

export async function runContentJob(store: Store, config: AppConfig): Promise<{ ok: boolean; message: string }> {
  const jobId = store.startJob('content_generation', { channels: store.getSetting('content_schedule_channels') });
  try {
    const channels = parseChannels(store.getSetting('content_schedule_channels'));
    const targetChannels: Channel[] = channels.length ? channels : ['naver_blog', 'community', 'shorts'];
    const drafts: DraftGenerationResult[] = await generateScheduledDrafts(store, config, targetChannels);
    const okCount = drafts.filter((d) => d.draftId > 0).length;
    const message = `홍보 초안 ${okCount}개 생성${drafts.length - okCount ? ` · 실패 ${drafts.length - okCount}개` : ''}`;
    store.finishJob(jobId, okCount > 0 ? 'success' : 'failed', message);
    return { ok: okCount > 0, message };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    store.finishJob(jobId, 'failed', message);
    return { ok: false, message };
  }
}

/**
 * 서버 내장 스케줄러. 30초마다 확인해 예정 시각이 지난 작업을 실행합니다.
 * 실행 여부는 메모리가 아니라 DB(job_runs)로 판단하므로 재시작·다중 인스턴스에서도 중복되지 않습니다.
 */
export function startScheduler(store: Store, config: AppConfig, log: (msg: string) => void = () => {}): SchedulerHandle {
  let stopped = false;
  let runningRank = false;
  let runningContent = false;
  let runningPipeline = false;

  const tick = async () => {
    if (stopped) return;
    const now = new Date();

    const rank = rankSchedule(store);
    if (rank.enabled && !runningRank && isRunDue(store, 'rank_check', rank.time, now)) {
      runningRank = true;
      log(`[스케줄러] 순위 자동 점검 시작 (${kstDateTimeString(now)})`);
      try {
        const result = await runRankJob(store, config);
        log(`[스케줄러] 순위 점검 결과: ${result.message}`);
      } finally {
        runningRank = false;
      }
    }

    const content = contentSchedule(store);
    if (
      content.enabled &&
      !runningContent &&
      isRunDue(store, 'content_generation', content.time, now, content.weekly ? content.weekday : undefined)
    ) {
      runningContent = true;
      log(`[스케줄러] 홍보 초안 자동 생성 시작 (${kstDateTimeString(now)})`);
      try {
        const result = await runContentJob(store, config);
        log(`[스케줄러] 초안 생성 결과: ${result.message}`);
      } finally {
        runningContent = false;
      }
    }

    if (store.getSetting('auto_pipeline_enabled') === 'true' && !runningPipeline) {
      const rawHours = Number(store.getSetting('auto_pipeline_scan_hours') || 6);
      const hours = Number.isFinite(rawHours) && rawHours > 0 ? rawHours : 6;
      if (isIntervalDue(store, 'auto_pipeline', hours, now)) {
        runningPipeline = true;
        log(`[스케줄러] 자동 홍보 파이프라인 시작 (${kstDateTimeString(now)})`);
        try {
          const result = await runAutoPipeline(store, config, { source: 'schedule' });
          log(`[스케줄러] 파이프라인 결과: ${result.message}`);
        } catch (err) {
          log(`[스케줄러] 파이프라인 오류: ${err instanceof Error ? err.message : String(err)}`);
        } finally {
          runningPipeline = false;
        }
      }
    }
  };

  const loop = (async () => {
    // 시작 직후 한 번 확인 (예정 시각이 이미 지났고 오늘 실행 기록이 없으면 바로 실행)
    await sleep(5_000);
    while (!stopped) {
      try {
        await tick();
      } catch (err) {
        log(`[스케줄러] 오류: ${err instanceof Error ? err.message : String(err)}`);
      }
      await sleep(30_000);
    }
  })();

  void loop;

  return {
    stop: () => {
      stopped = true;
    },
    nextRuns: () => {
      const rank = computeNextRankRun(store);
      const content = computeNextContentRun(store);
      const pipeline = computeNextPipelineRun(store);
      return {
        rank: rank ? rank.toISOString() : null,
        content: content ? content.toISOString() : null,
        pipeline: pipeline ? pipeline.toISOString() : null,
      };
    },
  };
}
