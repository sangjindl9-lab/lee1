/**
 * 이음 SEO 허브(eum-seo-hub) 연동 — 자동 홍보 파이프라인이 가이드 발행을 요청합니다.
 *
 * 허브 쪽 연동 API: `GET /api/hooks/state`, `POST /api/hooks/app-guide`
 * 인증은 공유 토큰(`X-Api-Token`)입니다. 토큰이 비어 있으면 발행을 시도하지 않고
 * '연동 꺼짐'으로 표시합니다.
 */
import type { Store } from './db.ts';

export const DEFAULT_HUB_BASE_URL = 'https://web-production-bec9f1ef.up.railway.app';

export interface HubSite {
  id: number;
  name: string;
  url: string;
  store_url?: string;
  category?: string;
  enabled?: boolean;
  guides?: number;
}

export interface HubChannel {
  id: number;
  name: string;
  type: string;
  enabled?: boolean;
  last_status?: string;
}

export interface HubState {
  ok: boolean;
  configured: boolean;
  reachable: boolean;
  baseUrl: string;
  version?: string;
  message: string;
  sites: HubSite[];
  channels: HubChannel[];
  skippedChannels: string[];
  guides?: number;
}

export interface HubPublishResult {
  ok: boolean;
  reason: string;
  url?: string;
  slug?: string;
  guideId?: number;
  siteId?: number;
  siteName?: string;
  siteCreated?: boolean;
  source?: string;
  message: string;
}

export function hubBaseUrl(store: Store): string {
  return (store.getSetting('hub_base_url') || DEFAULT_HUB_BASE_URL).trim().replace(/\/+$/, '');
}

export function hubToken(store: Store): string {
  return (store.getSetting('hub_api_token') || '').trim();
}

export function hubEnabled(store: Store): boolean {
  return store.getSetting('auto_pipeline_hub_enabled') === 'true' && Boolean(hubToken(store));
}

async function request(
  store: Store,
  path: string,
  init: { method?: string; body?: unknown; timeoutMs?: number } = {},
): Promise<{ status: number; data: Record<string, unknown> | null; error: string | null }> {
  const token = hubToken(store);
  const url = `${hubBaseUrl(store)}${path}`;
  const timeoutMs = init.timeoutMs ?? 12_000;
  try {
    const response = await fetch(url, {
      method: init.method ?? 'GET',
      headers: {
        'Content-Type': 'application/json',
        'X-Api-Token': token,
        'User-Agent': 'eum-promo-pipeline/1.0',
      },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await response.text();
    let data: Record<string, unknown> | null = null;
    try {
      data = text ? (JSON.parse(text) as Record<string, unknown>) : null;
    } catch {
      data = null;
    }
    return { status: response.status, data, error: null };
  } catch (err) {
    return { status: 0, data: null, error: err instanceof Error ? err.message : String(err) };
  }
}

/** 연동 상태 조회 — 대시보드 '연동 상태' 카드용. 결과를 DB 설정에도 남깁니다. */
export async function hubState(store: Store, timeoutMs = 10_000): Promise<HubState> {
  const baseUrl = hubBaseUrl(store);
  const configured = Boolean(hubToken(store));
  const now = new Date().toISOString();
  if (!configured) {
    const state: HubState = {
      ok: false,
      configured: false,
      reachable: false,
      baseUrl,
      message: '연동 토큰이 비어 있습니다. SEO 허브 관리 비밀번호(또는 HUB_API_TOKEN)를 입력하세요.',
      sites: [],
      channels: [],
      skippedChannels: [],
    };
    store.setSetting('hub_last_status', 'unconfigured');
    store.setSetting('hub_last_message', state.message);
    store.setSetting('hub_last_checked_at', now);
    return state;
  }
  const { status, data, error } = await request(store, '/api/hooks/state', { timeoutMs });
  if (status === 200 && data && data.ok) {
    const sites = Array.isArray(data.sites) ? (data.sites as HubSite[]) : [];
    const channels = Array.isArray(data.channels) ? (data.channels as HubChannel[]) : [];
    const totals = (data.totals as { guides?: number } | undefined) ?? {};
    const state: HubState = {
      ok: true,
      configured: true,
      reachable: true,
      baseUrl,
      version: typeof data.version === 'string' ? data.version : undefined,
      message: `연결됨 · 사이트 ${sites.length}곳 · 가이드 ${totals.guides ?? 0}편`,
      sites,
      channels,
      skippedChannels: Array.isArray(data.auto_channel_skip) ? (data.auto_channel_skip as string[]) : [],
      guides: totals.guides,
    };
    store.setSetting('hub_last_status', 'ok');
    store.setSetting('hub_last_message', state.message);
    store.setSetting('hub_last_checked_at', now);
    return state;
  }
  let message: string;
  if (status === 401) message = '토큰이 맞지 않습니다 (허브가 401 반환).';
  else if (status === 503) {
    message = '허브 연동 API가 꺼져 있습니다. 허브에 HUB_API_TOKEN 또는 ADMIN_PASSWORD 환경변수가 필요합니다.';
  } else if (error) message = `허브에 연결하지 못했습니다: ${error}`;
  else message = `허브 응답 오류 (HTTP ${status})`;
  store.setSetting('hub_last_status', status === 401 ? 'unauthorized' : status === 503 ? 'disabled' : 'error');
  store.setSetting('hub_last_message', message);
  store.setSetting('hub_last_checked_at', now);
  return { ok: false, configured: true, reachable: status > 0, baseUrl, message, sites: [], channels: [], skippedChannels: [] };
}

/** 앱 홍보 이벤트 1건을 SEO 허브에 가이드로 발행 요청합니다. */
export async function hubPublish(
  store: Store,
  input: { appName: string; storeUrl: string; keyword: string; description?: string | null },
  timeoutMs = 25_000,
): Promise<HubPublishResult> {
  if (!hubEnabled(store)) {
    return { ok: false, reason: 'disabled', message: 'SEO 허브 연동이 꺼져 있습니다.' };
  }
  const { status, data, error } = await request(store, '/api/hooks/app-guide', {
    method: 'POST',
    body: {
      app_name: input.appName,
      store_url: input.storeUrl,
      keyword: input.keyword,
      description: input.description ?? '',
    },
    timeoutMs,
  });
  if (error) return { ok: false, reason: 'network', message: `허브 호출 실패: ${error}` };
  const reason = typeof data?.reason === 'string' ? data.reason : '';
  if (status === 200 && data?.ok) {
    store.setSetting('hub_last_status', 'ok');
    store.setSetting('hub_last_message', `가이드 발행: ${String(data.site_name ?? '')} · ${input.keyword}`);
    store.setSetting('hub_last_checked_at', new Date().toISOString());
    return {
      ok: true,
      reason: 'published',
      url: typeof data.url === 'string' ? data.url : undefined,
      slug: typeof data.slug === 'string' ? data.slug : undefined,
      guideId: typeof data.guide_id === 'number' ? (data.guide_id as number) : undefined,
      siteId: typeof data.site_id === 'number' ? (data.site_id as number) : undefined,
      siteName: typeof data.site_name === 'string' ? (data.site_name as string) : undefined,
      siteCreated: Boolean(data.site_created),
      source: typeof data.source === 'string' ? data.source : undefined,
      message:
        `SEO 허브에 가이드를 발행했습니다${data.site_created ? ' (앱 사이트 자동 등록)' : ''}` +
        `${Array.isArray(data.skipped_channels) && data.skipped_channels.length ? ` · ${(data.skipped_channels as string[]).join(', ')} 제외` : ''}`,
    };
  }
  if (status === 409 || reason === 'duplicate') {
    return { ok: false, reason: 'duplicate', message: '같은 키워드 가이드가 이미 있어 건너뛰었습니다.' };
  }
  const message =
    status === 401
      ? '토큰이 맞지 않습니다 (허브가 401 반환).'
      : typeof data?.detail === 'string'
        ? `허브 응답: ${data.detail}`
        : `허브 발행 실패 (HTTP ${status}${reason ? ` · ${reason}` : ''})`;
  store.setSetting('hub_last_status', status === 401 ? 'unauthorized' : 'error');
  store.setSetting('hub_last_message', message);
  store.setSetting('hub_last_checked_at', new Date().toISOString());
  return { ok: false, reason: reason || 'error', message, url: undefined };
}
