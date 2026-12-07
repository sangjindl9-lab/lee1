import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { loadConfig, type AppConfig } from './config.ts';
import { Store } from './db.ts';
import {
  asoSuggestions,
  checkRanks,
  generateDraft,
  importDeveloperApps,
  keywordOverview,
  overview,
  refreshAppDetails,
  resolveOpenAiKey,
  resolveRankDepth,
} from './service.ts';
import { CHANNELS, channelLabel, type Channel } from './content/templates.ts';
import { sendTestWebhook, deliverDraft } from './webhook.ts';
import { computeNextContentRun, computeNextPipelineRun, computeNextRankRun, runContentJob, runRankJob, startScheduler } from './scheduler.ts';
import { PROMO_KIND_LABEL, processPromoEvents, republishMissedEvents, runAutoPipeline, scanPlayStore } from './pipeline.ts';
import { hubBaseUrl, hubEnabled, hubState, hubToken } from './seohub.ts';
import { extractPackageId, isValidPackageId, kstDateString, kstDateTimeString } from './util.ts';
import { createShortsRunner, shortToJson } from './shorts/index.ts';
import { ffmpegEnv, resolveMedia, run } from './shorts/ffmpeg.ts';
import { providerKey, providerSettingsView, resolveProviders, writeProviderKey, writeProviderMeta } from './shorts/providers.ts';
import { testProvider } from './shorts/provider-test.ts';
import { generateScriptWithAi } from './shorts/llm.ts';
import { buildShortScript, buildTopicScript, normalizeScript } from './shorts/script.ts';
import {
  MOODS,
  SCRIPT_PROVIDERS,
  TTS_PROVIDERS,
  VIDEO_PROVIDERS,
  type Mood,
  type ScriptProviderId,
  type TtsProviderId,
  type VideoProviderId,
} from './shorts/types.ts';

const VERSION = '1.2.0';
const COOKIE_NAME = 'eum_promo_session';

function signToken(secret: string, expiresAt: number): string {
  const payload = `v1.${expiresAt}`;
  const sig = crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyToken(secret: string, token: string | undefined): boolean {
  if (!token) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [, expiresRaw, sig] = parts;
  const expiresAt = Number(expiresRaw);
  if (!Number.isFinite(expiresAt) || expiresAt < Date.now()) return false;
  const expected = crypto.createHmac('sha256', secret).update(`v1.${expiresRaw}`).digest('base64url');
  try {
    return crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
  } catch {
    return false;
  }
}

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function maskSecret(value: string | null | undefined): string {
  if (!value) return '';
  if (value.length <= 8) return '••••';
  return `${value.slice(0, 3)}••••${value.slice(-4)}`;
}

type AsyncHandler = (req: Request, res: Response) => Promise<unknown> | unknown;

function asyncRoute(handler: AsyncHandler) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(handler(req, res)).catch(next);
  };
}

export interface CreatedServer {
  app: express.Express;
  store: Store;
  config: AppConfig;
  close: () => Promise<void>;
}

export function createServer(overrides: Partial<AppConfig> = {}): CreatedServer {
  const config = loadConfig(overrides);
  const store = new Store(config);
  // 배너 광고가 있는 앱의 기존 초안·ASO 개편안에 남은 "광고 없는" 문구를 바로잡습니다. (1회)
  try {
    const packages = (store.getSetting('ads_app_packages') || '')
      .split(',')
      .map((p) => p.trim())
      .filter(Boolean);
    const cleaned = store.cleanInaccurateAdClaims(packages);
    if (cleaned.plans || cleaned.drafts) {
      console.log(`[eum-promo] 부정확한 광고 문구 정리 — ASO ${cleaned.plans}건 · 초안 ${cleaned.drafts}건`);
    }
  } catch (err) {
    console.error('[eum-promo] 광고 문구 정리 실패', err);
  }
  const shorts = createShortsRunner(store, config, (message) => console.log(message));
  shorts.recover();
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  const publicCandidates = [
    path.resolve(import.meta.dirname, '..', 'public'),
    path.resolve(import.meta.dirname, '..', '..', 'public'),
  ];
  const publicDir = publicCandidates.find((dir) => fs.existsSync(path.join(dir, 'index.html'))) ?? publicCandidates[0];

  // ---------- 세션 ----------
  const authRequired = Boolean(config.adminPassword);
  const requireAuth: express.RequestHandler = (req, res, next) => {
    if (!authRequired) return next();
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
    if (verifyToken(config.authSecret, token)) return next();
    res.status(401).json({ error: '로그인이 필요합니다.', code: 'AUTH_REQUIRED' });
  };

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'eum-promo-aso-studio', version: VERSION, time: new Date().toISOString(), kst: kstDateTimeString() });
  });

  app.get('/api/session', (req, res) => {
    const token = parseCookies(req.headers.cookie)[COOKIE_NAME];
    res.json({ authRequired, authenticated: authRequired ? verifyToken(config.authSecret, token) : true });
  });

  app.post(
    '/api/login',
    asyncRoute((req, res) => {
      if (!authRequired) return res.json({ ok: true });
      const password = String(req.body?.password ?? '');
      const expected = config.adminPassword ?? '';
      const ok =
        password.length === expected.length &&
        crypto.timingSafeEqual(Buffer.from(password), Buffer.from(expected));
      if (!ok) {
        return res.status(401).json({ error: '비밀번호가 올바르지 않습니다.' });
      }
      const expiresAt = Date.now() + 30 * 24 * 3_600_000;
      res.cookie(COOKIE_NAME, signToken(config.authSecret, expiresAt), {
        httpOnly: true,
        sameSite: 'lax',
        maxAge: 30 * 24 * 3_600_000,
        path: '/',
      });
      return res.json({ ok: true });
    }),
  );

  app.post('/api/logout', (_req, res) => {
    res.clearCookie(COOKIE_NAME, { path: '/' });
    res.json({ ok: true });
  });

  app.use('/api', requireAuth);

  // ---------- 대시보드 ----------
  app.get('/api/overview', (_req, res) => {
    res.json(overview(store));
  });

  app.get('/api/channels', (_req, res) => {
    res.json({ channels: CHANNELS });
  });

  // ---------- 앱 ----------
  app.get('/api/apps', (_req, res) => {
    const apps = store.listApps().map((a) => {
      const snapshot = store.latestAppSnapshot(a.id);
      return {
        ...a,
        snapshot,
        keywordCount: store.listKeywords(a.id).length,
      };
    });
    res.json({ apps });
  });

  app.post(
    '/api/apps',
    asyncRoute(async (req, res) => {
      const packageId = extractPackageId(String(req.body?.packageId ?? ''));
      if (!isValidPackageId(packageId)) {
        return res.status(400).json({ error: '패키지명 형식이 올바르지 않습니다. 예: kr.eumsoft.viewer' });
      }
      const existing = store.getAppByPackage(packageId);
      const appRow = store.upsertApp(packageId, req.body?.label ? String(req.body.label) : null, req.body?.notes ? String(req.body.notes) : null);
      const terms: string[] = Array.isArray(req.body?.keywords) ? req.body.keywords.map((t: unknown) => String(t)) : [];
      for (const term of terms) {
        if (term.trim()) store.addKeyword(appRow.id, term);
      }
      const refresh = req.body?.fetchNow !== false;
      let fetchError: string | null = null;
      if (refresh) {
        const result = await refreshAppDetails(store, config, appRow);
        fetchError = result.error;
      }
      return res.status(existing ? 200 : 201).json({
        app: store.getApp(appRow.id),
        snapshot: store.latestAppSnapshot(appRow.id),
        existed: Boolean(existing),
        fetchError,
      });
    }),
  );

  app.get('/api/apps/:id', (req, res) => {
    const appRow = store.getApp(Number(req.params.id));
    if (!appRow) return res.status(404).json({ error: '앱을 찾을 수 없습니다.' });
    return res.json({
      app: appRow,
      snapshot: store.latestAppSnapshot(appRow.id),
      history: store.appSnapshotHistory(appRow.id, 30),
      keywords: keywordOverview(store, appRow),
    });
  });

  app.delete('/api/apps/:id', (req, res) => {
    const appRow = store.getApp(Number(req.params.id));
    if (!appRow) return res.status(404).json({ error: '앱을 찾을 수 없습니다.' });
    store.deleteApp(appRow.id);
    res.json({ ok: true });
  });

  app.post(
    '/api/apps/:id/refresh',
    asyncRoute(async (req, res) => {
      const appRow = store.getApp(Number(req.params.id));
      if (!appRow) return res.status(404).json({ error: '앱을 찾을 수 없습니다.' });
      const result = await refreshAppDetails(store, config, appRow);
      if (!result.details) return res.status(502).json({ error: result.error ?? '앱 정보를 가져오지 못했습니다.' });
      return res.json({ ok: true, details: result.details, snapshot: store.latestAppSnapshot(appRow.id) });
    }),
  );

  // ---------- 키워드 ----------
  app.post(
    '/api/apps/:id/keywords',
    asyncRoute((req, res) => {
      const appRow = store.getApp(Number(req.params.id));
      if (!appRow) return res.status(404).json({ error: '앱을 찾을 수 없습니다.' });
      const raw = req.body?.terms ?? req.body?.term;
      const terms: string[] = Array.isArray(raw) ? raw.map((t: unknown) => String(t)) : [String(raw ?? '')];
      const cleaned = terms.map((t) => t.trim().replace(/\s+/g, ' ')).filter((t) => t.length >= 2 && t.length <= 60);
      if (cleaned.length === 0) {
        return res.status(400).json({ error: '키워드를 2자 이상 입력하세요.' });
      }
      const saved = cleaned.map((term) => store.addKeyword(appRow.id, term));
      return res.status(201).json({ keywords: saved, all: keywordOverview(store, appRow) });
    }),
  );

  app.patch('/api/keywords/:id', (req, res) => {
    const keyword = store.getKeyword(Number(req.params.id));
    if (!keyword) return res.status(404).json({ error: '키워드를 찾을 수 없습니다.' });
    store.toggleKeyword(keyword.id, Boolean(req.body?.active));
    res.json({ ok: true });
  });

  app.delete('/api/keywords/:id', (req, res) => {
    const keyword = store.getKeyword(Number(req.params.id));
    if (!keyword) return res.status(404).json({ error: '키워드를 찾을 수 없습니다.' });
    store.deleteKeyword(keyword.id);
    res.json({ ok: true });
  });

  // ---------- 순위 점검 ----------
  app.post(
    '/api/apps/:id/check-ranks',
    asyncRoute(async (req, res) => {
      const appRow = store.getApp(Number(req.params.id));
      if (!appRow) return res.status(404).json({ error: '앱을 찾을 수 없습니다.' });
      const keywordIds = Array.isArray(req.body?.keywordIds) ? req.body.keywordIds.map(Number) : undefined;
      const jobId = store.startJob('rank_check_manual', { appId: appRow.id });
      try {
        const outcome = await checkRanks(store, config, { appId: appRow.id, keywordIds });
        const items = outcome.flatMap((o) => o.items);
        const errors = outcome.flatMap((o) => o.errors);
        store.finishJob(
          jobId,
          items.length && items.length === errors.length ? 'failed' : 'success',
          `${appRow.label ?? appRow.package_id} 키워드 ${items.length}개 점검${errors.length ? ` · 오류 ${errors.length}` : ''}`,
        );
        return res.json({ outcomes: outcome, keywords: keywordOverview(store, appRow) });
      } catch (err) {
        store.finishJob(jobId, 'failed', err instanceof Error ? err.message : String(err));
        throw err;
      }
    }),
  );

  app.get('/api/apps/:id/rank-history', (req, res) => {
    const appRow = store.getApp(Number(req.params.id));
    if (!appRow) return res.status(404).json({ error: '앱을 찾을 수 없습니다.' });
    const keywordId = req.query.keywordId ? Number(req.query.keywordId) : null;
    const keywords = store.listKeywords(appRow.id);
    const target = keywordId ? keywords.filter((k) => k.id === keywordId) : keywords;
    res.json({
      series: target.map((k) => ({
        keywordId: k.id,
        term: k.term,
        points: store.rankHistory(k.id, Number(req.query.days ?? 30)),
      })),
    });
  });

  // ---------- 경쟁 분석 / ASO ----------
  app.get(
    '/api/apps/:id/aso',
    asyncRoute(async (req, res) => {
      const appRow = store.getApp(Number(req.params.id));
      if (!appRow) return res.status(404).json({ error: '앱을 찾을 수 없습니다.' });
      const keywordId = req.query.keywordId ? Number(req.query.keywordId) : undefined;
      const suggestion = await asoSuggestions(store, config, appRow, keywordId);
      return res.json(suggestion);
    }),
  );

  // ---------- 저장된 ASO 개편안 ----------
  app.get('/api/apps/:id/aso-plans', (req, res) => {
    const appRow = store.getApp(Number(req.params.id));
    if (!appRow) return res.status(404).json({ error: '앱을 찾을 수 없습니다.' });
    const plans = store.listAsoPlans(appRow.id).map((plan) => ({
      ...plan,
      keywords: JSON.parse(plan.keywords_json) as string[],
      titleLength: Array.from(plan.title).length,
      summaryLength: Array.from(plan.summary).length,
    }));
    res.json({ app: { id: appRow.id, packageId: appRow.package_id }, plans });
  });

  app.post('/api/apps/:id/aso-plans', (req, res) => {
    const appRow = store.getApp(Number(req.params.id));
    if (!appRow) return res.status(404).json({ error: '앱을 찾을 수 없습니다.' });
    const title = String(req.body?.title ?? '').trim();
    const summary = String(req.body?.summary ?? '').trim();
    const descriptionHead = String(req.body?.descriptionHead ?? '').trim();
    if (!title || !summary || !descriptionHead) {
      return res.status(400).json({ error: 'title, summary, descriptionHead 는 필수입니다.' });
    }
    const keywords: string[] = Array.isArray(req.body?.keywords) ? req.body.keywords.map((k: unknown) => String(k)) : [];
    const plan = store.saveAsoPlan({
      appId: appRow.id,
      title,
      summary,
      descriptionHead,
      keywords,
      rationale: req.body?.rationale ? String(req.body.rationale) : null,
    });
    return res.status(201).json({
      plan: {
        ...plan,
        keywords,
        titleLength: Array.from(title).length,
        summaryLength: Array.from(summary).length,
      },
    });
  });

  app.delete('/api/aso-plans/:id', (req, res) => {
    store.deleteAsoPlan(Number(req.params.id));
    res.json({ ok: true });
  });

  // ---------- 콘텐츠 ----------
  app.post(
    '/api/apps/:id/content',
    asyncRoute(async (req, res) => {
      const appRow = store.getApp(Number(req.params.id));
      if (!appRow) return res.status(404).json({ error: '앱을 찾을 수 없습니다.' });
      const channel = String(req.body?.channel ?? 'naver_blog') as Channel;
      if (!CHANNELS.some((c) => c.id === channel)) {
        return res.status(400).json({ error: '지원하지 않는 채널입니다.' });
      }
      const keywordIds = Array.isArray(req.body?.keywordIds) ? req.body.keywordIds.map(Number) : undefined;
      const result = await generateDraft(store, config, {
        appId: appRow.id,
        channel,
        keywordIds,
        useAi: Boolean(req.body?.useAi),
        deliver: Boolean(req.body?.deliver),
      });
      const draft = store.getDraft(result.draftId);
      return res.status(201).json({ ...result, draft });
    }),
  );

  app.get('/api/drafts', (req, res) => {
    const appId = req.query.appId ? Number(req.query.appId) : undefined;
    const drafts = store.listDrafts(Number(req.query.limit ?? 40), appId).map((d) => ({
      ...d,
      channelLabel: channelLabel(d.channel),
    }));
    res.json({ drafts });
  });

  app.get('/api/drafts/:id', (req, res) => {
    const draft = store.getDraft(Number(req.params.id));
    if (!draft) return res.status(404).json({ error: '초안을 찾을 수 없습니다.' });
    res.json({ draft: { ...draft, channelLabel: channelLabel(draft.channel) } });
  });

  app.get('/api/drafts/:id/download', (req, res) => {
    const draft = store.getDraft(Number(req.params.id));
    if (!draft) return res.status(404).json({ error: '초안을 찾을 수 없습니다.' });
    const format = String(req.query.format ?? 'html');
    const safeTitle = draft.title.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60);
    if (format === 'md') {
      const body = [`# ${draft.title}`, '', draft.body_md, '', draft.hashtags, '', draft.cta_url].join('\n');
      res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safeTitle)}.md`);
      return res.send(body);
    }
    const html = `<!doctype html><html lang="ko"><head><meta charset="utf-8"><title>${draft.title}</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,'Malgun Gothic',sans-serif;max-width:760px;margin:40px auto;padding:0 20px;line-height:1.75;color:#1f2328}h1{font-size:26px}h2{font-size:20px;margin-top:32px}blockquote{border-left:4px solid #d0d7de;margin:16px 0;padding:4px 16px;color:#57606a}ul,ol{padding-left:22px}a{color:#0969da}hr{border:none;border-top:1px solid #d8dee4;margin:28px 0}</style>
</head><body><h1>${draft.title}</h1>${draft.body_html}<hr><p>${draft.hashtags}</p><p><a href="${draft.cta_url}">Play 스토어에서 보기</a></p></body></html>`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(safeTitle)}.html`);
    return res.send(html);
  });

  app.patch('/api/drafts/:id', (req, res) => {
    const draft = store.getDraft(Number(req.params.id));
    if (!draft) return res.status(404).json({ error: '초안을 찾을 수 없습니다.' });
    const status = String(req.body?.status ?? 'draft');
    if (!['draft', 'used', 'archived'].includes(status)) {
      return res.status(400).json({ error: '상태 값이 올바르지 않습니다.' });
    }
    store.updateDraftStatus(draft.id, status);
    return res.json({ ok: true });
  });

  app.delete('/api/drafts/:id', (req, res) => {
    store.deleteDraft(Number(req.params.id));
    res.json({ ok: true });
  });

  app.post(
    '/api/drafts/:id/deliver',
    asyncRoute(async (req, res) => {
      const draft = store.getDraft(Number(req.params.id));
      if (!draft) return res.status(404).json({ error: '초안을 찾을 수 없습니다.' });
      const appRow = store.getApp(draft.app_id);
      if (!appRow) return res.status(404).json({ error: '앱을 찾을 수 없습니다.' });
      const url = String(req.body?.url ?? store.getSetting('webhook_url') ?? '').trim();
      if (!url) return res.status(400).json({ error: '웹훅 URL을 먼저 설정하세요.' });
      const result = await deliverDraft(store, draft, appRow, url);
      return res.json(result);
    }),
  );

  // ---------- 웹훅 ----------
  app.post(
    '/api/webhook/test',
    asyncRoute(async (req, res) => {
      const url = String(req.body?.url ?? store.getSetting('webhook_url') ?? '').trim();
      if (!url) return res.status(400).json({ error: '웹훅 URL을 입력하세요.' });
      const result = await sendTestWebhook(store, url);
      return res.json(result);
    }),
  );

  app.get('/api/webhook/deliveries', (_req, res) => {
    res.json({ deliveries: store.recentWebhookDeliveries(20) });
  });

  // ---------- 쇼츠 스튜디오 ----------
  const clampSceneCount = (value: unknown): number => {
    const n = Number(value ?? store.getSetting('shorts_scene_count') ?? 6);
    if (!Number.isFinite(n)) return 6;
    return Math.min(7, Math.max(5, Math.round(n)));
  };

  const sanitizeTopic = (value: unknown): string => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);

  app.get(
    '/api/shorts/providers',
    asyncRoute(async (_req, res) => {
      const status = await shorts.status();
      res.json({
        ...status,
        moods: MOODS,
        scriptProviders: SCRIPT_PROVIDERS,
        videoProviders: VIDEO_PROVIDERS,
        ttsProviders: TTS_PROVIDERS,
        sceneCount: clampSceneCount(undefined),
      });
    }),
  );

  /** 주제(또는 앱) → 대본 생성. 실패하면 내장 엔진 대본으로 돌려줍니다. */
  app.post(
    '/api/shorts/script',
    asyncRoute(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const topic = sanitizeTopic(body.topic);
      const appRow = body.appId ? store.getApp(Number(body.appId)) : null;
      if (!appRow && !topic) {
        return res.status(400).json({ error: '주제를 입력하거나 앱을 선택하세요.' });
      }
      const mood = String(body.mood ?? store.getSetting('shorts_mood') ?? 'bright') as Mood;
      if (!MOODS.some((m) => m.id === mood)) return res.status(400).json({ error: '지원하지 않는 분위기입니다.' });
      const sceneCount = clampSceneCount(body.sceneCount);
      const providers = resolveProviders(store, config);
      const requested = String(body.scriptProvider ?? providers.script.id) as ScriptProviderId;
      if (!SCRIPT_PROVIDERS.some((p) => p.id === requested)) {
        return res.status(400).json({ error: '지원하지 않는 대본 AI입니다.' });
      }
      const model =
        requested === providers.script.id
          ? providers.script.model
          : (store.getSetting('shorts_script_model') ?? '') ||
            SCRIPT_PROVIDERS.find((p) => p.id === requested)?.defaultModel ||
            '';
      const apiKey = requested === providers.script.id ? providers.script.apiKey : providerKey(store, config, 'script', requested);
      const keywords = appRow ? store.listKeywords(appRow.id, true).map((k) => k.term) : [];
      const snapshot = appRow ? store.latestAppSnapshot(appRow.id) : null;
      const appName = appRow?.label ?? snapshot?.title ?? null;
      const category = (appRow?.notes ?? snapshot?.summary ?? '').split('—')[0]?.trim() || snapshot?.genre || null;
      const scriptTopic = topic || [appName, category].filter(Boolean).join(' · ') || '이음 앱 소개';

      const warnings: string[] = [];
      let script = null as ReturnType<typeof buildTopicScript> | null;
      let usedProvider: ScriptProviderId = 'template';
      let usedModel = '';
      let elapsedMs = 0;
      if (requested !== 'template') {
        const outcome = await generateScriptWithAi(
          { topic: scriptTopic, appName, category, keywords, mood, sceneCount, audience: null },
          { provider: requested, apiKey, model: apiKey ? model : '' },
        );
        elapsedMs = outcome.elapsedMs;
        if (outcome.ok) {
          const normalized = normalizeScript(
            outcome.raw,
            {
              mood,
              topic: topic || null,
              appName: appName ?? scriptTopic,
              packageId: appRow?.package_id ?? '',
              brand: appRow ? appName : null,
              sceneCount,
            },
            requested,
          );
          if (normalized) {
            script = normalized;
            usedProvider = requested;
            usedModel = outcome.model;
          } else {
            warnings.push(`${outcome.provider} 응답 형식이 맞지 않아 내장 대본 엔진으로 만들었습니다.`);
          }
        } else if (outcome.error) {
          warnings.push(`${outcome.provider} 대본 생성 실패 → 내장 엔진: ${outcome.error}`);
        }
      }
      if (!script) {
        if (appRow) {
          script = buildShortScript({ app: appRow, snapshot, keywords, mood, seed: `${appRow.package_id}-${Date.now()}` });
          script.footer = script.footer ?? 'EUM SOFTWORKS · SHORTS';
        } else {
          script = buildTopicScript({ topic: scriptTopic, mood, sceneCount, keywords });
        }
        script.warnings = [...script.warnings, ...warnings];
      }
      return res.json({
        ok: true,
        script,
        provider: usedProvider,
        model: usedModel,
        elapsedMs,
        warnings,
        sceneCount: script.scenes.length,
      });
    }),
  );

  app.get('/api/shorts', (req, res) => {
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 30)));
    const rows = store.listShorts(limit).map((row) => {
      const owner = row.app_id ? store.getApp(row.app_id) : null;
      return {
        ...shortToJson(row),
        appName: owner?.label ?? owner?.package_id ?? row.topic ?? '',
      };
    });
    res.json({ shorts: rows });
  });

  app.post(
    '/api/shorts',
    asyncRoute(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const appRow = body.appId ? store.getApp(Number(body.appId)) : null;
      if (body.appId && !appRow) return res.status(404).json({ error: '앱을 찾을 수 없습니다.' });
      const topic = sanitizeTopic(body.topic ?? (body.script as Record<string, unknown> | undefined)?.topic);
      if (!appRow && !topic) return res.status(400).json({ error: '주제를 입력하거나 앱을 선택하세요.' });
      const providers = resolveProviders(store, config);
      const mood = String(body.mood ?? store.getSetting('shorts_mood') ?? 'bright') as Mood;
      if (!MOODS.some((m) => m.id === mood)) {
        return res.status(400).json({ error: '지원하지 않는 분위기입니다.' });
      }
      const narration = body.narration === undefined ? store.getSetting('shorts_narration') !== 'false' : Boolean(body.narration);
      const videoProvider = String(body.videoProvider ?? providers.video.id) as VideoProviderId;
      const ttsProvider = String(body.ttsProvider ?? providers.tts.id) as TtsProviderId;
      if (!VIDEO_PROVIDERS.some((p) => p.id === videoProvider)) {
        return res.status(400).json({ error: '지원하지 않는 영상 소스입니다.' });
      }
      if (!TTS_PROVIDERS.some((p) => p.id === ttsProvider)) {
        return res.status(400).json({ error: '지원하지 않는 TTS 프로바이더입니다.' });
      }
      let script = null;
      if (body.script && typeof body.script === 'object') {
        const keywords = appRow ? store.listKeywords(appRow.id, true).map((k) => k.term) : [];
        script = normalizeScript(
          body.script,
          {
            mood,
            topic: topic || null,
            appName: appRow?.label ?? (topic || null),
            packageId: appRow?.package_id ?? '',
            brand: appRow ? appRow.label : null,
            sceneCount: Array.isArray((body.script as Record<string, unknown>).scenes)
              ? ((body.script as Record<string, unknown>).scenes as unknown[]).length
              : undefined,
            fallbackMedia: appRow
              ? buildShortScript({ app: appRow, snapshot: null, keywords, mood, seed: 'media' }).scenes.map((s) => s.media)
              : undefined,
          },
          'template',
        );
        if (!script) return res.status(400).json({ error: '대본 형식이 올바르지 않습니다. 대본을 다시 만들어 주세요.' });
        if (topic) script.topic = topic;
      }
      const row = shorts.enqueue({
        appId: appRow?.id ?? null,
        topic: appRow ? null : topic,
        script,
        mood,
        narration,
        videoProvider,
        ttsProvider,
      });
      return res.status(202).json({
        short: { ...shortToJson(row), appName: appRow?.label ?? topic },
        engine: row.engine,
      });
    }),
  );

  /** 설정 화면의 프로바이더 저장 — 선택·모델·키(마스킹 저장) */
  app.put(
    '/api/shorts/providers',
    asyncRoute((req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const scriptProvider = body.scriptProvider === undefined ? undefined : String(body.scriptProvider);
      const videoProvider = body.videoProvider === undefined ? undefined : String(body.videoProvider);
      const ttsProvider = body.ttsProvider === undefined ? undefined : String(body.ttsProvider);
      if (scriptProvider && !SCRIPT_PROVIDERS.some((p) => p.id === scriptProvider)) {
        return res.status(400).json({ error: '지원하지 않는 대본 AI입니다.' });
      }
      if (videoProvider && !VIDEO_PROVIDERS.some((p) => p.id === videoProvider)) {
        return res.status(400).json({ error: '지원하지 않는 영상 소스입니다.' });
      }
      if (ttsProvider && !TTS_PROVIDERS.some((p) => p.id === ttsProvider)) {
        return res.status(400).json({ error: '지원하지 않는 TTS 프로바이더입니다.' });
      }
      const clean = (value: unknown, max = 400): string => String(value ?? '').trim().slice(0, max);
      const current = resolveProviders(store, config);
      if (scriptProvider) {
        store.setSetting('shorts_script_provider', scriptProvider);
        const model = clean(body.scriptModel, 120);
        if (body.scriptModel !== undefined) {
          store.setSetting('shorts_script_model', model);
          writeProviderMeta(store, 'script', scriptProvider, { model });
        }
        if (typeof body.scriptKey === 'string' && !body.scriptKey.includes('••••')) {
          writeProviderKey(store, 'script', scriptProvider, clean(body.scriptKey));
        }
      }
      if (videoProvider) {
        store.setSetting('shorts_video_provider', videoProvider);
        if (body.videoModel !== undefined || body.videoEndpoint !== undefined) {
          const model = clean(body.videoModel, 160);
          const endpoint = clean(body.videoEndpoint, 300);
          if (body.videoModel !== undefined) store.setSetting('shorts_video_model', model);
          if (body.videoEndpoint !== undefined) store.setSetting('shorts_video_endpoint', endpoint);
          writeProviderMeta(store, 'video', videoProvider, { model, endpoint });
        }
        if (typeof body.videoKey === 'string' && !body.videoKey.includes('••••')) {
          writeProviderKey(store, 'video', videoProvider, clean(body.videoKey));
        }
      }
      if (ttsProvider) {
        store.setSetting('shorts_tts_provider', ttsProvider);
        if (body.ttsVoice !== undefined) {
          const voice = clean(body.ttsVoice, 120);
          store.setSetting('shorts_tts_voice', voice);
          writeProviderMeta(store, 'tts', ttsProvider, { voice });
        }
        if (typeof body.ttsKey === 'string' && !body.ttsKey.includes('••••')) {
          writeProviderKey(store, 'tts', ttsProvider, clean(body.ttsKey));
        }
      }
      if (body.clearKey && typeof body.clearKey === 'object') {
        const target = body.clearKey as Record<string, unknown>;
        const kind = String(target.kind ?? '');
        const provider = String(target.provider ?? '');
        if ((kind === 'script' || kind === 'video' || kind === 'tts') && provider) {
          writeProviderKey(store, kind, provider, '');
        }
      }
      if (typeof body.mood === 'string' && MOODS.some((m) => m.id === body.mood)) store.setSetting('shorts_mood', body.mood);
      if (typeof body.narration === 'boolean' || typeof body.narration === 'string') {
        store.setSetting('shorts_narration', String(body.narration === true || body.narration === 'true'));
      }
      if (body.sceneCount !== undefined) store.setSetting('shorts_scene_count', String(clampSceneCount(body.sceneCount)));
      void current;
      return res.json({ ok: true, providers: providerSettingsView(store, config) });
    }),
  );

  /** 연결 테스트 — 실제로 가벼운 API를 호출합니다 */
  app.post(
    '/api/shorts/providers/test',
    asyncRoute(async (req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const kind = String(body.kind ?? '');
      if (kind !== 'script' && kind !== 'video' && kind !== 'tts') {
        return res.status(400).json({ error: 'kind 는 script / video / tts 중 하나입니다.' });
      }
      const provider = body.provider === undefined ? undefined : String(body.provider);
      const result = await testProvider(store, config, { kind, provider });
      return res.json(result);
    }),
  );

  app.get('/api/shorts/:id', (req, res) => {
    const row = store.getShort(Number(req.params.id));
    if (!row) return res.status(404).json({ error: '쇼츠를 찾을 수 없습니다.' });
    const appRow = row.app_id ? store.getApp(row.app_id) : null;
    return res.json({ short: { ...shortToJson(row), appName: appRow?.label ?? appRow?.package_id ?? row.topic ?? '' } });
  });

  app.get('/api/shorts/:id/video', (req, res) => {
    const row = store.getShort(Number(req.params.id));
    if (!row || !row.file_path || !fs.existsSync(row.file_path)) {
      return res.status(404).json({ error: '영상 파일을 찾을 수 없습니다.' });
    }
    const stat = fs.statSync(row.file_path);
    const range = req.headers.range;
    res.setHeader('Content-Type', 'video/mp4');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'private, max-age=3600');
    if (range) {
      const match = /bytes=(\d*)-(\d*)/.exec(range);
      const start = match && match[1] ? Number(match[1]) : 0;
      const end = match && match[2] ? Math.min(Number(match[2]), stat.size - 1) : stat.size - 1;
      if (start >= stat.size) {
        res.status(416).setHeader('Content-Range', `bytes */${stat.size}`);
        return res.end();
      }
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
      res.setHeader('Content-Length', end - start + 1);
      return fs.createReadStream(row.file_path, { start, end }).pipe(res);
    }
    res.setHeader('Content-Length', stat.size);
    return fs.createReadStream(row.file_path).pipe(res);
  });

  /** 목록 미리보기용 포스터(첫 장면) — 없으면 ffmpeg로 한 장 뽑아 캐시합니다. */
  app.get(
    '/api/shorts/:id/poster',
    asyncRoute(async (req, res) => {
      const row = store.getShort(Number(req.params.id));
      if (!row || !row.file_path || !fs.existsSync(row.file_path)) {
        return res.status(404).json({ error: '영상 파일을 찾을 수 없습니다.' });
      }
      const dir = path.join(config.shortsDir, 'videos');
      fs.mkdirSync(dir, { recursive: true });
      const poster = path.join(dir, `${row.id}-poster.jpg`);
      if (!fs.existsSync(poster) || fs.statSync(poster).size < 1000) {
        const media = await resolveMedia(
          { ffmpegPath: config.ffmpegPath, ffprobePath: config.ffprobePath, font: config.shortsFont },
          dir,
        );
        if (!media.ffmpeg) return res.status(503).json({ error: '영상 엔진을 사용할 수 없습니다.' });
        const made = await run(
          media.ffmpeg,
          ['-hide_banner', '-loglevel', 'error', '-y', '-ss', '1', '-i', row.file_path, '-frames:v', '1', '-vf', 'scale=540:-2', poster],
          { timeoutMs: 30_000, env: ffmpegEnv(media) },
        );
        if (made.code !== 0 || !fs.existsSync(poster)) {
          return res.status(500).json({ error: '포스터를 만들지 못했습니다.' });
        }
      }
      res.setHeader('Content-Type', 'image/jpeg');
      res.setHeader('Cache-Control', 'private, max-age=86400');
      return fs.createReadStream(poster).pipe(res);
    }),
  );

  app.get('/api/shorts/:id/download', (req, res) => {
    const row = store.getShort(Number(req.params.id));
    if (!row || !row.file_path || !fs.existsSync(row.file_path)) {
      return res.status(404).json({ error: '영상 파일을 찾을 수 없습니다.' });
    }
    const safe = (row.title || `eum-short-${row.id}`).replace(/[\\/:*?"<>|\s#]+/g, '_').slice(0, 60);
    return res.download(row.file_path, `${safe}.mp4`);
  });

  app.delete('/api/shorts/:id', (req, res) => {
    const row = store.getShort(Number(req.params.id));
    if (!row) return res.status(404).json({ error: '쇼츠를 찾을 수 없습니다.' });
    if (row.file_path && fs.existsSync(row.file_path)) {
      try {
        fs.unlinkSync(row.file_path);
      } catch {
        // 파일이 이미 없으면 무시
      }
    }
    const posterFile = path.join(config.shortsDir, 'videos', `${row.id}-poster.jpg`);
    if (fs.existsSync(posterFile)) {
      try {
        fs.unlinkSync(posterFile);
      } catch {
        // 무시
      }
    }
    store.deleteShort(row.id);
    res.json({ ok: true });
  });

  // ---------- 설정 ----------
  app.get('/api/settings', (_req, res) => {
    const settings = store.allSettings();
    res.json({
      settings: {
        ...settings,
        openai_api_key: maskSecret(resolveOpenAiKey(store, config)),
        openai_key_set: Boolean(resolveOpenAiKey(store, config)),
        hub_api_token: maskSecret(hubToken(store)),
        hub_token_set: Boolean(hubToken(store)),
        ...providerSettingsView(store, config),
      },
      env: {
        port: config.port,
        dataDir: config.dataDir,
        adminPasswordSet: Boolean(config.adminPassword),
        openaiEnvKeySet: Boolean(config.openaiApiKey),
        rankDepth: resolveRankDepth(store, config),
        shortsDir: config.shortsDir,
      },
    });
  });

  app.put(
    '/api/settings',
    asyncRoute((req, res) => {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const allowed = [
        'rank_schedule_enabled',
        'rank_schedule_time',
        'content_schedule_enabled',
        'content_schedule_time',
        'content_schedule_frequency',
        'content_schedule_weekday',
        'content_schedule_channels',
        'webhook_enabled',
        'webhook_url',
        'openai_api_key',
        'openai_model',
        'utm_source',
        'utm_medium',
        'utm_campaign',
        'rank_depth',
        'shorts_script_provider',
        'shorts_script_model',
        'shorts_scene_count',
        'shorts_video_provider',
        'shorts_video_api_key',
        'shorts_video_endpoint',
        'shorts_video_model',
        'shorts_tts_provider',
        'shorts_tts_api_key',
        'shorts_tts_voice',
        'shorts_mood',
        'shorts_narration',
        'auto_pipeline_enabled',
        'auto_pipeline_scan_hours',
        'auto_pipeline_shorts',
        'auto_pipeline_hub_enabled',
        'auto_pipeline_max_publish',
        'auto_pipeline_developer',
        'hub_base_url',
        'hub_api_token',
        'ads_app_packages',
      ];
      for (const key of allowed) {
        if (!(key in body)) continue;
        const value = body[key];
        if (typeof value !== 'string' && typeof value !== 'boolean' && typeof value !== 'number') continue;
        const text = typeof value === 'boolean' ? String(value) : String(value);
        if (key === 'rank_schedule_time' || key === 'content_schedule_time') {
          if (!/^\d{1,2}:\d{2}$/.test(text)) return res.status(400).json({ error: `${key} 형식은 HH:MM 입니다.` });
          const [hour, minute] = text.split(':').map(Number);
          if (hour > 23 || minute > 59) return res.status(400).json({ error: `${key} 는 00:00 ~ 23:59 사이여야 합니다.` });
        }
        if (key === 'rank_depth') {
          const depth = Number.parseInt(text, 10);
          if (!Number.isFinite(depth) || depth < 5 || depth > 50) {
            return res.status(400).json({ error: '순위 탐색 깊이는 5~50 사이여야 합니다.' });
          }
        }
        if (key === 'webhook_url' && text && !/^https?:\/\//.test(text)) {
          return res.status(400).json({ error: '웹훅 URL은 http(s)로 시작해야 합니다.' });
        }
        if (key === 'hub_base_url' && text && !/^https?:\/\//.test(text)) {
          return res.status(400).json({ error: 'SEO 허브 주소는 http(s)로 시작해야 합니다.' });
        }
        if (key === 'auto_pipeline_scan_hours') {
          const hours = Number.parseFloat(text);
          if (!Number.isFinite(hours) || hours < 0.25 || hours > 168) {
            return res.status(400).json({ error: '자동 감지 주기는 0.25~168시간 사이여야 합니다.' });
          }
        }
        if (key === 'auto_pipeline_max_publish') {
          const count = Number.parseInt(text, 10);
          if (!Number.isFinite(count) || count < 0 || count > 10) {
            return res.status(400).json({ error: '회당 발행 한도는 0~10건 사이여야 합니다.' });
          }
        }
        if (key === 'openai_api_key' && text.includes('••••')) continue; // 마스킹된 값은 무시
        if (key === 'hub_api_token' && text.includes('••••')) continue;
        if (key === 'shorts_video_api_key' && text.includes('••••')) continue;
        if (key === 'shorts_tts_api_key' && text.includes('••••')) continue;
        if (key === 'shorts_video_provider' && !VIDEO_PROVIDERS.some((p) => p.id === text)) {
          return res.status(400).json({ error: '지원하지 않는 영상 프로바이더입니다.' });
        }
        if (key === 'shorts_script_provider' && !SCRIPT_PROVIDERS.some((p) => p.id === text)) {
          return res.status(400).json({ error: '지원하지 않는 대본 AI입니다.' });
        }
        if (key === 'shorts_scene_count') {
          const count = Number.parseInt(text, 10);
          if (!Number.isFinite(count) || count < 5 || count > 7) {
            return res.status(400).json({ error: '씬 수는 5~7 사이여야 합니다.' });
          }
        }
        if (key === 'shorts_tts_provider' && !TTS_PROVIDERS.some((p) => p.id === text)) {
          return res.status(400).json({ error: '지원하지 않는 TTS 프로바이더입니다.' });
        }
        if (key === 'shorts_mood' && !MOODS.some((m) => m.id === text)) {
          return res.status(400).json({ error: '지원하지 않는 분위기입니다.' });
        }
        if ((key === 'shorts_video_endpoint' || key === 'shorts_video_model') && text.length > 300) {
          return res.status(400).json({ error: '값이 너무 깁니다.' });
        }
        store.setSetting(key, text);
      }
      return res.json({ ok: true, settings: store.allSettings() });
    }),
  );

  // ---------- 스케줄러 ----------
  app.get('/api/scheduler', (_req, res) => {
    const rank = computeNextRankRun(store);
    const content = computeNextContentRun(store);
    const pipeline = computeNextPipelineRun(store);
    res.json({
      rank: {
        enabled: store.getSetting('rank_schedule_enabled') === 'true',
        time: store.getSetting('rank_schedule_time'),
        nextRun: rank ? rank.toISOString() : null,
        nextRunKst: rank ? kstDateTimeString(rank) : null,
        lastRun: store.lastJobStart('rank_check'),
      },
      content: {
        enabled: store.getSetting('content_schedule_enabled') === 'true',
        time: store.getSetting('content_schedule_time'),
        frequency: store.getSetting('content_schedule_frequency'),
        weekday: store.getSetting('content_schedule_weekday'),
        channels: store.getSetting('content_schedule_channels'),
        nextRun: content ? content.toISOString() : null,
        nextRunKst: content ? kstDateTimeString(content) : null,
      },
      pipeline: {
        enabled: store.getSetting('auto_pipeline_enabled') === 'true',
        scanHours: Number(store.getSetting('auto_pipeline_scan_hours') || 6),
        nextRun: pipeline ? pipeline.toISOString() : null,
        nextRunKst: pipeline ? kstDateTimeString(pipeline) : null,
        lastRun: store.lastJobStart('auto_pipeline'),
      },
      jobs: store.recentJobs(10),
    });
  });

  app.post(
    '/api/scheduler/run',
    asyncRoute(async (req, res) => {
      const kind = String(req.body?.kind ?? 'rank');
      const result = kind === 'content' ? await runContentJob(store, config) : await runRankJob(store, config);
      return res.json(result);
    }),
  );

  // ---------- 자동 홍보 파이프라인 ----------
  const pipelineOverview = async (): Promise<Record<string, unknown>> => {
    const now = new Date();
    const todayStart = new Date(`${kstDateString(now)}T00:00:00+09:00`);
    const events = store.listPromoEvents(12).map((event) => {
      const app = store.getApp(event.app_id);
      return {
        id: event.id,
        kind: event.kind,
        kindLabel: PROMO_KIND_LABEL[event.kind] ?? event.kind,
        title: event.title,
        keyword: event.keyword,
        status: event.status,
        hubStatus: event.hub_status,
        hubUrl: event.hub_url,
        hubMessage: event.hub_message,
        draftId: event.draft_id,
        shortId: event.short_id,
        asoPlanId: event.aso_plan_id,
        appId: event.app_id,
        appName: app ? app.label ?? store.latestAppSnapshot(app.id)?.title ?? app.package_id : '',
        createdAt: event.created_at,
        processedAt: event.processed_at,
      };
    });
    const pipelineNext = computeNextPipelineRun(store);
    return {
      enabled: store.getSetting('auto_pipeline_enabled') === 'true',
      scanHours: Number(store.getSetting('auto_pipeline_scan_hours') || 6),
      shorts: store.getSetting('auto_pipeline_shorts') === 'true',
      maxPublish: Number(store.getSetting('auto_pipeline_max_publish') || 3),
      developer: store.getSetting('auto_pipeline_developer') || '',
      nextRun: pipelineNext ? pipelineNext.toISOString() : null,
      nextRunKst: pipelineNext ? kstDateTimeString(pipelineNext) : null,
      lastRun: store.lastJobStart('auto_pipeline'),
      lastRunMessage: (() => {
        const jobs = store.recentJobs(30) as { kind: string; started_at: string; message: string | null; status: string }[];
        const found = jobs.find((job) => job.kind === 'auto_pipeline');
        return found ? { at: found.started_at, status: found.status, message: found.message ?? '' } : null;
      })(),
      rank: {
        enabled: store.getSetting('rank_schedule_enabled') === 'true',
        time: store.getSetting('rank_schedule_time'),
        lastRun: store.lastJobStart('rank_check'),
      },
      counts: {
        pending: store.pendingPromoEvents(50).length,
        today: store.countPromoEventsSince(todayStart.toISOString()),
        unpublishable: store.countPromoEventsNeedingPublish(),
      },
      events,
      hub: {
        enabled: hubEnabled(store),
        tokenSet: Boolean(hubToken(store)),
        baseUrl: hubBaseUrl(store),
        status: store.getSetting('hub_last_status') || 'unknown',
        message: store.getSetting('hub_last_message') || '',
        checkedAt: store.getSetting('hub_last_checked_at') || '',
      },
    };
  };

  app.get(
    '/api/pipeline',
    asyncRoute(async (_req, res) => {
      res.json(await pipelineOverview());
    }),
  );

  app.post(
    '/api/pipeline/run',
    asyncRoute(async (req, res) => {
      const rankCheck = req.body?.rankCheck === undefined ? true : Boolean(req.body.rankCheck);
      const scan = req.body?.scan === undefined ? true : Boolean(req.body.scan);
      const result = await runAutoPipeline(store, config, { source: 'manual', rankCheck, scan });
      return res.json({ ...result, overview: await pipelineOverview() });
    }),
  );

  app.post(
    '/api/pipeline/scan',
    asyncRoute(async (_req, res) => {
      const scan = await scanPlayStore(store, config);
      const processed = await processPromoEvents(store, config);
      return res.json({
        scanned: scan.scanned,
        newApps: scan.newApps.map((e) => e.title),
        updates: scan.updates.map((e) => e.title),
        errors: scan.errors,
        processed,
        overview: await pipelineOverview(),
      });
    }),
  );

  app.post(
    '/api/pipeline/process',
    asyncRoute(async (_req, res) => {
      const processed = await processPromoEvents(store, config);
      return res.json({ processed, overview: await pipelineOverview() });
    }),
  );

  app.post(
    '/api/pipeline/publish',
    asyncRoute(async (_req, res) => {
      const published = await republishMissedEvents(store, { limit: 5 });
      return res.json({ ...published, overview: await pipelineOverview() });
    }),
  );

  app.get(
    '/api/pipeline/hub',
    asyncRoute(async (_req, res) => {
      const state = await hubState(store);
      return res.json({ ...state, overview: await pipelineOverview() });
    }),
  );

  // ---------- 개발자 앱 일괄 가져오기 ----------
  app.post(
    '/api/import-developer',
    asyncRoute(async (req, res) => {
      const query = String(req.body?.query ?? '이음소프트웨어').trim();
      if (!query) return res.status(400).json({ error: '개발자 이름 또는 ID를 입력하세요.' });
      const result = await importDeveloperApps(store, config, query);
      return res.json(result);
    }),
  );

  // ---------- 백업 ----------
  app.get('/api/export', (req, res) => {
    const format = String(req.query.format ?? 'json');
    const apps = store.listApps().map((appRow) => ({
      ...appRow,
      keywords: store.listKeywords(appRow.id),
      snapshots: store.appSnapshotHistory(appRow.id, 90),
    }));
    const payload = { exportedAt: new Date().toISOString(), date: kstDateString(), apps };
    if (format === 'csv') {
      const rows = [['앱', '패키지', '키워드', '순위', '점검일']];
      for (const appRow of apps) {
        for (const keyword of appRow.keywords) {
          const latest = store.latestRank(keyword.id);
          rows.push([
            appRow.label ?? '',
            appRow.package_id,
            keyword.term,
            latest?.rank ? String(latest.rank) : latest?.status ?? '',
            latest?.captured_date ?? '',
          ]);
        }
      }
      const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(',')).join('\n');
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="eum-promo-${kstDateString()}.csv"`);
      return res.send('\uFEFF' + csv);
    }
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="eum-promo-${kstDateString()}.json"`);
    return res.send(JSON.stringify(payload, null, 2));
  });

  // ---------- 정적 파일 ----------
  app.use(express.static(publicDir, { index: 'index.html', extensions: ['html'] }));

  app.get('/api/*', (_req, res) => {
    res.status(404).json({ error: '없는 API 경로입니다.' });
  });

  app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    return res.sendFile(path.join(publicDir, 'index.html'));
  });

  // ---------- 오류 처리 ----------
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    const message = err instanceof Error ? err.message : String(err);
    // eslint-disable-next-line no-console
    console.error('[eum-promo]', message);
    if (res.headersSent) return;
    res.status(500).json({ error: message || '서버 오류가 발생했습니다.' });
  });

  const scheduler = config.enableScheduler ? startScheduler(store, config, (msg) => console.log(msg)) : null;

  const close = async () => {
    scheduler?.stop();
    store.close();
  };

  return { app, store, config, close };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);
if (isMain) {
  const { app, config } = createServer();
  const server = app.listen(config.port, () => {
    console.log(`이음 앱 홍보·ASO 자동화 센터: http://localhost:${config.port}  (데이터: ${config.dbFile})`);
  });
  const shutdown = () => {
    server.close(() => process.exit(0));
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

