/**
 * 자동 홍보 파이프라인 — 순위·앱 정보를 스스로 확인해 홍보 자산을 만들고 SEO 허브로 발행합니다.
 *
 * 1) 순위 점검 결과에서 변동 신호(급락·30위권 이탈·신규 기회)를 뽑아 ASO 개선안과 홍보 이벤트를 만듭니다.
 * 2) 등록 앱과 Google Play 개발자 페이지를 주기적으로 확인해 신규 앱·업데이트를 자동 감지합니다.
 * 3) 이벤트마다 홍보 초안·쇼츠 대본·ASO 초안을 생성하고, 이음 SEO 허브로 가이드 발행을 요청합니다.
 *
 * 모든 단계는 실패해도 다음 단계를 막지 않으며, 결과는 promo_events / job_runs 에 남습니다.
 */
import type { AppRow, AppSnapshotRow, PromoEventRow, Store } from './db.ts';
import type { AppConfig } from './config.ts';
import { buildAsoSuggestions, type CompetitorInput } from './aso/analysis.ts';
import { buildShortScript } from './shorts/script.ts';
import { fetchAppDetails } from './playstore/appDetails.ts';
import { fetchDeveloperApps } from './playstore/developer.ts';
import { checkRanks, generateDraft, refreshAppDetails, type RankCheckOutcome } from './service.ts';
import { hubEnabled, hubPublish } from './seohub.ts';
import { kstDateString, playStoreShareUrl, truncate } from './util.ts';

export type PromoEventKind = 'new_app' | 'app_update' | 'rank_drop' | 'rank_out' | 'rank_opportunity' | 'manual';

export const PROMO_KIND_LABEL: Record<string, string> = {
  new_app: '신규 앱',
  app_update: '업데이트',
  rank_drop: '순위 급락',
  rank_out: '30위권 이탈',
  rank_opportunity: '신규 기회',
  manual: '수동 실행',
};

export interface RankSignal {
  appId: number;
  keywordId: number;
  keyword: string;
  kind: PromoEventKind;
  previousRank: number | null;
  currentRank: number | null;
  title: string;
}

function appDisplayName(store: Store, app: AppRow): string {
  const snapshot = store.latestAppSnapshot(app.id);
  return app.label || snapshot?.title || app.package_id;
}

function primaryKeyword(store: Store, app: AppRow): string {
  const keywords = store.listKeywords(app.id, true);
  if (keywords.length > 0) return keywords[0].term;
  return appDisplayName(store, app).split(' - ')[0].trim();
}

/** 앱 스냅샷에서 캐시된 경쟁 앱 정보만 모읍니다 (네트워크 호출 없음). */
function cachedCompetitors(store: Store, app: AppRow): CompetitorInput[] {
  const rows: CompetitorInput[] = [];
  const seen = new Set<string>();
  for (const keyword of store.listKeywords(app.id, true)) {
    const latest = store.latestRank(keyword.id);
    if (!latest?.competitors_json) continue;
    try {
      const parsed = JSON.parse(latest.competitors_json) as {
        rank: number | null;
        packageId?: string;
        title: string | null;
        developer?: string | null;
        score: number | null;
      }[];
      for (const item of parsed.slice(0, 5)) {
        const id = item.packageId ?? `${item.title ?? ''}`;
        if (!id || seen.has(id)) continue;
        seen.add(id);
        const cached = item.packageId ? store.getCompetitor(item.packageId) : null;
        rows.push({
          packageId: item.packageId ?? '',
          rank: item.rank,
          title: cached?.title ?? item.title,
          developer: cached?.developer ?? item.developer ?? null,
          score: cached?.score ?? item.score,
          summary: cached?.summary ?? null,
          description: cached?.description ?? null,
          installs: cached?.installs ?? null,
        });
      }
    } catch {
      // 깨진 JSON 은 건너뜁니다.
    }
  }
  return rows;
}

/* ---------------------------------------------------------------- 1) 순위 변동 신호 */

/**
 * 점검 결과에서 자동 대응할 변동을 찾습니다.
 * - 급락: 전일 대비 3계단 이상 하락
 * - 30위권 이탈: 30위 안이었는데 권 밖으로
 * - 신규 기회: 권 밖 → 30위 안 진입, 또는 5계단 이상 상승해 30위 안
 */
export function detectRankSignals(store: Store, outcomes: RankCheckOutcome[], now: Date = new Date()): RankSignal[] {
  const signals: RankSignal[] = [];
  const seen = new Set<string>();
  for (const outcome of outcomes) {
    const app = store.getApp(outcome.appId);
    if (!app) continue;
    for (const item of outcome.items) {
      if (item.status === 'error') continue;
      const history = store.rankHistory(item.keywordId, 30);
      if (history.length < 2) continue; // 첫 점검은 비교 기준이 없습니다.
      const previous = history[history.length - 2];
      const previousRank = typeof previous.rank === 'number' ? previous.rank : null;
      const currentRank = typeof item.rank === 'number' ? item.rank : null;
      if (previousRank === null && currentRank === null) continue;

      let kind: PromoEventKind | null = null;
      if (previousRank !== null && currentRank === null && previousRank <= 30) kind = 'rank_out';
      else if (previousRank !== null && currentRank !== null && currentRank - previousRank >= 3) kind = 'rank_drop';
      else if (currentRank !== null && previousRank === null && currentRank <= 30) kind = 'rank_opportunity';
      else if (previousRank !== null && currentRank !== null && previousRank - currentRank >= 5 && currentRank <= 30) {
        kind = 'rank_opportunity';
      }
      if (!kind) continue;
      const dedupe = `${kind}:${app.id}:${item.keywordId}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);

      const before = previousRank === null ? '권 밖' : `${previousRank}위`;
      const after = currentRank === null ? '권 밖' : `${currentRank}위`;
      signals.push({
        appId: app.id,
        keywordId: item.keywordId,
        keyword: item.term,
        kind,
        previousRank,
        currentRank,
        title: `${appDisplayName(store, app)} · '${item.term}' ${before} → ${after}`,
      });
    }
  }
  return signals;
}

/** 신호를 promo_events 로 저장합니다 (같은 날 중복은 signature 로 걸러집니다). */
export function recordRankSignals(store: Store, signals: RankSignal[], now: Date = new Date()): PromoEventRow[] {
  const created: PromoEventRow[] = [];
  for (const signal of signals) {
    const event = store.insertPromoEvent({
      appId: signal.appId,
      kind: signal.kind,
      keyword: signal.keyword,
      signature: `${signal.kind}:${signal.appId}:${signal.keywordId}:${kstDateString(now)}`,
      title: signal.title,
      detail: { previousRank: signal.previousRank, currentRank: signal.currentRank, keywordId: signal.keywordId },
    });
    if (event) created.push(event);
  }
  return created;
}

/* ---------------------------------------------------------------- 2) Play 신작·업데이트 감지 */

export interface ScanResult {
  scanned: number;
  newApps: PromoEventRow[];
  updates: PromoEventRow[];
  errors: string[];
}

export async function scanPlayStore(store: Store, config: AppConfig, now: Date = new Date()): Promise<ScanResult> {
  const result: ScanResult = { scanned: 0, newApps: [], updates: [], errors: [] };

  // (a) 등록 앱 정보 갱신 — 버전·업데이트 날짜·제목 변화 감지
  for (const app of store.listApps(true)) {
    const before = store.latestAppSnapshot(app.id);
    const refreshed = await refreshAppDetails(store, config, app);
    result.scanned += 1;
    if (refreshed.error || !refreshed.details) {
      result.errors.push(`${app.package_id}: ${refreshed.error ?? '정보 없음'}`);
      continue;
    }
    const after = store.latestAppSnapshot(app.id);
    if (!before || !after) continue;
    if (before.captured_at === after.captured_at && before.version === after.version && before.updated_ts === after.updated_ts) {
      // 같은 날 다시 찍은 스냅샷이면 비교 의미가 없습니다.
      continue;
    }
    const versionChanged = Boolean(before.version && after.version && before.version !== after.version);
    const updatedChanged = Boolean(before.updated_ts && after.updated_ts && before.updated_ts !== after.updated_ts);
    const titleChanged = Boolean(before.title && after.title && before.title !== after.title);
    if (!versionChanged && !updatedChanged && !titleChanged) continue;

    const signature = `app_update:${app.package_id}:${after.version ?? ''}:${after.updated_ts ?? ''}`;
    const previousSnapshot: AppSnapshotRow | null = before;
    const event = store.insertPromoEvent({
      appId: app.id,
      kind: 'app_update',
      keyword: primaryKeyword(store, app),
      signature,
      title:
        `${appDisplayName(store, app)} 업데이트` +
        (versionChanged ? ` v${after.version}` : '') +
        (titleChanged ? ' · 스토어 제목 변경' : ''),
      detail: {
        version: after.version,
        previousVersion: previousSnapshot?.version ?? null,
        updatedTs: after.updated_ts,
        previousUpdatedTs: previousSnapshot?.updated_ts ?? null,
        title: after.title,
        previousTitle: previousSnapshot?.title ?? null,
      },
    });
    if (event) result.updates.push(event);
  }

  // (b) 개발자 페이지에서 새로 공개된 앱 찾기
  const developer = (store.getSetting('auto_pipeline_developer') || '이음소프트웨어').trim();
  if (developer) {
    try {
      const items = await fetchDeveloperApps(developer, config.locale.hl, config.locale.gl);
      for (const item of items) {
        if (store.getAppByPackage(item.packageId)) continue;
        let details = null;
        try {
          details = await fetchAppDetails(item.packageId, config.locale.hl, config.locale.gl);
        } catch (err) {
          // 아직 공개 전(404)이거나 일시 오류 — 다음 점검에서 다시 확인합니다.
          result.errors.push(`${item.packageId}: ${err instanceof Error ? err.message : String(err)}`);
          continue;
        }
        const label = details.title ?? item.title ?? item.packageId;
        const app = store.upsertApp(item.packageId, label, null);
        store.saveAppSnapshot(app.id, {
          title: details.title,
          developer: details.developer,
          genre: details.genre,
          score: details.score,
          ratings: details.ratings,
          reviews: details.reviews,
          installs: details.installs,
          min_installs: details.minInstalls,
          max_installs: details.maxInstalls,
          updated_ts: details.updatedTs,
          version: details.version,
          summary: details.summary,
          description: details.description,
          icon: details.icon,
          price_text: details.priceText,
          extra_json: JSON.stringify({ contentRating: details.contentRating, released: details.released }),
        });
        // 브랜드 키워드를 넣어 두면 바로 순위 추적·홍보 초안 재료가 됩니다.
        const brand = label.split(' - ')[0].trim();
        if (brand.length >= 2) store.addKeyword(app.id, brand);
        const event = store.insertPromoEvent({
          appId: app.id,
          kind: 'new_app',
          keyword: brand,
          signature: `new_app:${item.packageId}`,
          title: `${label} 신규 공개`,
          detail: { developer, version: details.version, updatedTs: details.updatedTs, genre: details.genre },
        });
        if (event) result.newApps.push(event);
      }
    } catch (err) {
      result.errors.push(`개발자 페이지(${developer}): ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return result;
}

/* ---------------------------------------------------------------- 3) 홍보 자산 생성 + 허브 발행 */

export interface EventProcessResult {
  eventId: number;
  kind: string;
  title: string;
  draftId: number | null;
  shortId: number | null;
  asoPlanId: number | null;
  hubStatus: string;
  hubUrl: string | null;
  message: string;
}

export interface ProcessResult {
  processed: number;
  drafts: number;
  shorts: number;
  asoPlans: number;
  published: number;
  duplicates: number;
  failed: number;
  results: EventProcessResult[];
}

function buildAsoPlanForEvent(store: Store, app: AppRow, event: PromoEventRow): number | null {
  try {
    const snapshot = store.latestAppSnapshot(app.id);
    const keywords = store.listKeywords(app.id, true).map((k) => k.term);
    const suggestion = buildAsoSuggestions(
      {
        title: snapshot?.title ?? null,
        summary: snapshot?.summary ?? null,
        description: snapshot?.description ?? null,
        name: appDisplayName(store, app),
        packageId: app.package_id,
      },
      cachedCompetitors(store, app),
      keywords,
    );
    const title = suggestion.titleCandidates[0]?.text ?? appDisplayName(store, app);
    const summary =
      suggestion.shortDescriptionCandidates.find((c) => c.ok)?.text ??
      suggestion.shortDescriptionCandidates[0]?.text ??
      snapshot?.summary ??
      '';
    if (!title || !summary) return null;
    const plan = store.saveAsoPlan({
      appId: app.id,
      title: truncate(title, 30),
      summary: truncate(summary, 80),
      descriptionHead: suggestion.descriptionOutline,
      keywords: keywords.slice(0, 8),
      rationale: `자동 감지(${PROMO_KIND_LABEL[event.kind] ?? event.kind}) — ${event.title}`,
    });
    return plan.id;
  } catch {
    return null;
  }
}

function createScriptAsset(store: Store, app: AppRow, event: PromoEventRow): number | null {
  try {
    const snapshot = store.latestAppSnapshot(app.id);
    const keywords = store.listKeywords(app.id, true).map((k) => k.term);
    const script = buildShortScript({
      app,
      snapshot,
      keywords,
      mood: 'bright',
      seed: `${event.signature}-short`,
    });
    const row = store.createShort({
      appId: app.id,
      mood: 'bright',
      engine: '대본 자동',
      videoProvider: 'builtin',
      ttsProvider: 'builtin',
    });
    store.updateShort(row.id, {
      status: 'script',
      stage: 'script',
      progress: 25,
      title: script.title,
      description: script.description,
      hashtags: script.hashtags.join(' '),
      script_json: JSON.stringify({ ...script, event: { id: event.id, kind: event.kind, title: event.title } }),
      warnings_json: JSON.stringify(script.warnings ?? []),
    });
    return row.id;
  } catch {
    return null;
  }
}

/** 대기 중인 이벤트를 홍보 자산으로 바꾸고 SEO 허브로 발행합니다. */
export async function processPromoEvents(
  store: Store,
  config: AppConfig,
  options: { limit?: number; maxPublish?: number } = {},
): Promise<ProcessResult> {
  const limit = Math.min(20, Math.max(1, options.limit ?? 6));
  const maxPublish = Math.min(10, Math.max(0, options.maxPublish ?? Number(store.getSetting('auto_pipeline_max_publish') || 3)));
  const wantShorts = store.getSetting('auto_pipeline_shorts') === 'true';
  const pending = store.pendingPromoEvents(limit);
  const result: ProcessResult = {
    processed: 0,
    drafts: 0,
    shorts: 0,
    asoPlans: 0,
    published: 0,
    duplicates: 0,
    failed: 0,
    results: [],
  };
  let publishAttempts = 0;

  for (const event of pending) {
    const app = store.getApp(event.app_id);
    if (!app) {
      store.updatePromoEvent(event.id, { status: 'failed', hub_message: '앱을 찾을 수 없습니다.', processed_at: new Date().toISOString() });
      result.failed += 1;
      continue;
    }
    const channel = event.kind === 'rank_drop' || event.kind === 'rank_out' ? 'community' : 'naver_blog';
    let draftId: number | null = null;
    let shortId: number | null = null;
    let asoPlanId: number | null = null;
    let message = '';

    try {
      const draft = await generateDraft(store, config, {
        appId: app.id,
        channel: channel as never,
        variantSeed: event.signature,
        useAi: false,
      });
      draftId = draft.draftId;
      result.drafts += 1;
    } catch (err) {
      message = `홍보 초안 실패: ${err instanceof Error ? err.message : String(err)}`;
    }

    if (wantShorts && (event.kind === 'new_app' || event.kind === 'app_update')) {
      shortId = createScriptAsset(store, app, event);
      if (shortId) result.shorts += 1;
    }

    if (event.kind === 'rank_drop' || event.kind === 'rank_out') {
      asoPlanId = buildAsoPlanForEvent(store, app, event);
      if (asoPlanId) result.asoPlans += 1;
    }

    let hubStatus = 'off';
    let hubUrl: string | null = null;
    let hubMessage = '';
    const keyword = (event.keyword || primaryKeyword(store, app)).trim();
    if (hubEnabled(store) && publishAttempts < maxPublish && keyword) {
      publishAttempts += 1;
      const published = await hubPublish(store, {
        appName: appDisplayName(store, app),
        storeUrl: playStoreShareUrl(app.package_id),
        keyword,
        description: store.latestAppSnapshot(app.id)?.summary ?? null,
      });
      hubMessage = published.message;
      if (published.ok) {
        hubStatus = 'published';
        hubUrl = published.url ?? null;
        result.published += 1;
      } else if (published.reason === 'duplicate') {
        hubStatus = 'duplicate';
        result.duplicates += 1;
      } else {
        hubStatus = 'failed';
        result.failed += 1;
      }
    }

    const status = draftId && (hubStatus === 'published' || hubStatus === 'duplicate' || hubStatus === 'off') ? 'done' : 'partial';
    store.updatePromoEvent(event.id, {
      status,
      draft_id: draftId,
      short_id: shortId,
      aso_plan_id: asoPlanId,
      hub_status: hubStatus,
      hub_url: hubUrl,
      hub_message: [hubMessage, message].filter(Boolean).join(' · ') || null,
      processed_at: new Date().toISOString(),
    });
    result.processed += 1;
    result.results.push({
      eventId: event.id,
      kind: event.kind,
      title: event.title,
      draftId,
      shortId,
      asoPlanId,
      hubStatus,
      hubUrl,
      message: [hubMessage, message].filter(Boolean).join(' · '),
    });
  }

  return result;
}

/** 연동을 나중에 켰거나 일시 오류로 못 보낸 이벤트를 다시 발행합니다. */
export async function republishMissedEvents(
  store: Store,
  options: { limit?: number } = {},
): Promise<{
  attempted: number;
  published: number;
  duplicates: number;
  failed: number;
  results: { id: number; title: string; hubStatus: string; url: string | null; message: string }[];
}> {
  const out = {
    attempted: 0,
    published: 0,
    duplicates: 0,
    failed: 0,
    results: [] as { id: number; title: string; hubStatus: string; url: string | null; message: string }[],
  };
  if (!hubEnabled(store)) return out;
  const targets = store.promoEventsNeedingPublish(Math.min(10, Math.max(1, options.limit ?? 3)));
  for (const event of targets) {
    const app = store.getApp(event.app_id);
    if (!app) continue;
    const keyword = (event.keyword || primaryKeyword(store, app)).trim();
    if (!keyword) continue;
    out.attempted += 1;
    const published = await hubPublish(store, {
      appName: appDisplayName(store, app),
      storeUrl: playStoreShareUrl(app.package_id),
      keyword,
      description: store.latestAppSnapshot(app.id)?.summary ?? null,
    });
    const hubStatus = published.ok ? 'published' : published.reason === 'duplicate' ? 'duplicate' : 'failed';
    if (published.ok) out.published += 1;
    else if (hubStatus === 'duplicate') out.duplicates += 1;
    else out.failed += 1;
    store.updatePromoEvent(event.id, {
      hub_status: hubStatus,
      hub_url: published.url ?? event.hub_url ?? null,
      hub_message: published.message,
    });
    out.results.push({ id: event.id, title: event.title, hubStatus, url: published.url ?? null, message: published.message });
  }
  return out;
}

/* ---------------------------------------------------------------- 4) 순위 점검 + 신호 처리 */

export async function runRankCheckJob(store: Store, config: AppConfig): Promise<{ ok: boolean; message: string; signals: number }> {
  const jobId = store.startJob('rank_check', { date: kstDateString() });
  try {
    const outcomes = await checkRanks(store, config);
    const total = outcomes.reduce((sum, o) => sum + o.items.length, 0);
    const errors = outcomes.reduce((sum, o) => sum + o.errors.length, 0);
    let signals = 0;
    let note = '';
    try {
      const detected = detectRankSignals(store, outcomes);
      const created = recordRankSignals(store, detected);
      signals = created.length;
      if (created.length > 0) {
        const processed = await processPromoEvents(store, config);
        note = ` · 변동 ${created.length}건 감지 → 초안 ${processed.drafts}·발행 ${processed.published}`;
      }
    } catch (err) {
      note = ` · 변동 대응 실패: ${err instanceof Error ? err.message : String(err)}`;
    }
    const message = `키워드 ${total}개 점검 완료${errors ? ` · 오류 ${errors}개` : ''}${note}`;
    store.finishJob(jobId, errors > 0 && total === errors ? 'failed' : 'success', message);
    return { ok: true, message, signals };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    store.finishJob(jobId, 'failed', message);
    return { ok: false, message, signals: 0 };
  }
}

/* ---------------------------------------------------------------- 5) 전체 파이프라인 */

export interface PipelineRunResult {
  ok: boolean;
  source: string;
  message: string;
  scanned: number;
  newApps: string[];
  updates: string[];
  signals: number;
  drafts: number;
  shorts: number;
  asoPlans: number;
  published: number;
  duplicates: number;
  failed: number;
  errors: string[];
  hub: { enabled: boolean; published: number; duplicates: number };
}

/**
 * 파이프라인 1회 실행.
 * - scan: 등록 앱 정보 + 개발자 페이지 확인
 * - rankCheck: 순위 점검과 변동 신호 처리 (옵션)
 * - process: 이미 쌓인 이벤트 처리
 */
export async function runAutoPipeline(
  store: Store,
  config: AppConfig,
  options: { source?: string; rankCheck?: boolean; scan?: boolean } = {},
): Promise<PipelineRunResult> {
  const source = options.source ?? 'manual';
  const doScan = options.scan !== false;
  const doRank = Boolean(options.rankCheck);
  const jobId = store.startJob('auto_pipeline', { source, scan: doScan, rankCheck: doRank });
  const result: PipelineRunResult = {
    ok: true,
    source,
    message: '',
    scanned: 0,
    newApps: [],
    updates: [],
    signals: 0,
    drafts: 0,
    shorts: 0,
    asoPlans: 0,
    published: 0,
    duplicates: 0,
    failed: 0,
    errors: [],
    hub: { enabled: hubEnabled(store), published: 0, duplicates: 0 },
  };

  try {
    if (doRank) {
      const rank = await runRankCheckJob(store, config);
      result.signals += rank.signals;
      if (!rank.ok) result.errors.push(`순위 점검: ${rank.message}`);
    }
    if (doScan) {
      const scan = await scanPlayStore(store, config);
      result.scanned = scan.scanned;
      result.newApps = scan.newApps.map((e) => e.title);
      result.updates = scan.updates.map((e) => e.title);
      result.errors.push(...scan.errors);
    }
    const processed = await processPromoEvents(store, config);
    result.drafts = processed.drafts;
    result.shorts = processed.shorts;
    result.asoPlans = processed.asoPlans;
    result.published = processed.published;
    result.duplicates = processed.duplicates;
    result.failed += processed.failed;

    // 연동을 방금 켰거나 일시 오류로 못 보낸 이벤트도 이어서 발행
    if (hubEnabled(store)) {
      const maxPublish = Math.min(10, Math.max(1, Number(store.getSetting('auto_pipeline_max_publish') || 3)));
      const missed = await republishMissedEvents(store, { limit: maxPublish });
      result.published += missed.published;
      result.duplicates += missed.duplicates;
      result.failed += missed.failed;
    }
    result.hub.published = result.published;
    result.hub.duplicates = result.duplicates;

    const parts = [
      doScan ? `앱 ${result.scanned}개 확인` : null,
      result.newApps.length ? `신규 ${result.newApps.length}` : null,
      result.updates.length ? `업데이트 ${result.updates.length}` : null,
      result.signals ? `순위 변동 ${result.signals}` : null,
      `초안 ${result.drafts}`,
      result.shorts ? `쇼츠 대본 ${result.shorts}` : null,
      result.asoPlans ? `ASO ${result.asoPlans}` : null,
      result.hub.enabled ? `허브 발행 ${result.published}${result.duplicates ? `(중복 ${result.duplicates})` : ''}` : '허브 꺼짐',
    ].filter(Boolean);
    result.message = parts.join(' · ');
    const failed = result.errors.length > 0 && !result.drafts && !result.published;
    store.finishJob(jobId, failed ? 'failed' : 'success', result.message.slice(0, 400));
    result.ok = !failed;
    return result;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    store.finishJob(jobId, 'failed', message.slice(0, 400));
    result.ok = false;
    result.message = message;
    return result;
  }
}
