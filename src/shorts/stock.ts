/** 무료 실사 스톡(Pexels·Pixabay) 검색·다운로드 — 씬 배경용 세로 영상/사진 */
import fs from 'node:fs';
import path from 'node:path';
import type { MediaQuery } from './types.ts';

export type StockProviderId = 'pexels' | 'pixabay';

export interface StockItem {
  provider: StockProviderId;
  id: string;
  kind: 'video' | 'photo';
  url: string;
  width: number;
  height: number;
  durationSec: number | null;
  credit: string | null;
  pageUrl: string | null;
}

export interface StockFetchResult {
  ok: boolean;
  kind: 'video' | 'photo' | 'none';
  file: string | null;
  provider: StockProviderId | null;
  credit: string | null;
  warning: string | null;
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36';

function cleanQuery(query: string, max = 60): string {
  return query.replace(/[^\p{L}\p{N}\s'-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max) || 'abstract background';
}

function portraitScore(width: number, height: number): number {
  if (!width || !height) return 0;
  if (height < width) return 0;
  return Math.abs(width / height - 9 / 16);
}

interface PexelsVideo {
  id?: number;
  width?: number;
  height?: number;
  duration?: number;
  url?: string;
  user?: { name?: string };
  video_files?: { link?: string; width?: number; height?: number; file_type?: string; quality?: string }[];
}

export async function searchPexelsVideos(
  query: string,
  apiKey: string,
  options: { perPage?: number; timeoutMs?: number; baseUrl?: string } = {},
): Promise<StockItem[]> {
  const base = options.baseUrl ?? 'https://api.pexels.com';
  const perPage = options.perPage ?? 12;
  const url = `${base}/videos/search?query=${encodeURIComponent(cleanQuery(query))}&orientation=portrait&size=medium&per_page=${perPage}`;
  const res = await fetch(url, {
    headers: { Authorization: apiKey, 'User-Agent': UA },
    signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
  });
  if (!res.ok) throw new Error(`Pexels 영상 검색 ${res.status}`);
  const data = (await res.json()) as { videos?: PexelsVideo[] };
  const items: StockItem[] = [];
  for (const video of data.videos ?? []) {
    if (!video.id) continue;
    const files = (video.video_files ?? []).filter((file) => file.link && (!file.file_type || file.file_type === 'video/mp4'));
    if (files.length === 0) continue;
    const portrait = files.filter((file) => (file.width ?? 0) > 0 && (file.height ?? 0) >= (file.width ?? 0));
    const pool = portrait.length > 0 ? portrait : files;
    const score = (file: { width?: number; height?: number }): number => {
      const width = file.width ?? 0;
      const height = file.height ?? 0;
      const tooSmall = width < 720 ? 10_000 : 0;
      return tooSmall + Math.abs(height - 1920) / 10;
    };
    const best = pool.slice().sort((a, b) => score(a) - score(b))[0] ?? pool[0];
    items.push({
      provider: 'pexels',
      id: String(video.id),
      kind: 'video',
      url: best.link as string,
      width: best.width ?? video.width ?? 0,
      height: best.height ?? video.height ?? 0,
      durationSec: typeof video.duration === 'number' ? video.duration : null,
      credit: video.user?.name ?? null,
      pageUrl: video.url ?? null,
    });
  }
  return items.sort((a, b) => {
    const aOk = (a.durationSec ?? 0) >= 3 ? 0 : 1;
    const bOk = (b.durationSec ?? 0) >= 3 ? 0 : 1;
    if (aOk !== bOk) return aOk - bOk;
    return portraitScore(a.width, a.height) - portraitScore(b.width, b.height);
  });
}

export async function searchPexelsPhotos(
  query: string,
  apiKey: string,
  options: { perPage?: number; timeoutMs?: number; baseUrl?: string } = {},
): Promise<StockItem[]> {
  const base = options.baseUrl ?? 'https://api.pexels.com';
  const url = `${base}/v1/search?query=${encodeURIComponent(cleanQuery(query))}&orientation=portrait&size=large&per_page=${options.perPage ?? 12}`;
  const res = await fetch(url, {
    headers: { Authorization: apiKey, 'User-Agent': UA },
    signal: AbortSignal.timeout(options.timeoutMs ?? 15_000),
  });
  if (!res.ok) throw new Error(`Pexels 사진 검색 ${res.status}`);
  const data = (await res.json()) as {
    photos?: { id?: number; width?: number; height?: number; url?: string; photographer?: string; src?: Record<string, string> }[];
  };
  return (data.photos ?? [])
    .filter((photo) => photo.id && photo.src)
    .map((photo) => {
      const src = photo.src ?? {};
      const link = src.portrait || src.large2x || src.original || src.large || '';
      return {
        provider: 'pexels' as const,
        id: String(photo.id),
        kind: 'photo' as const,
        url: link,
        width: photo.width ?? 0,
        height: photo.height ?? 0,
        durationSec: null,
        credit: photo.photographer ?? null,
        pageUrl: photo.url ?? null,
      };
    })
    .filter((item) => item.url)
    .sort((a, b) => portraitScore(a.width, a.height) - portraitScore(b.width, b.height));
}

export async function searchPixabayVideos(
  query: string,
  apiKey: string,
  options: { perPage?: number; timeoutMs?: number; baseUrl?: string } = {},
): Promise<StockItem[]> {
  const base = options.baseUrl ?? 'https://pixabay.com/api';
  const url = `${base}/videos/?key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(cleanQuery(query))}&video_type=film&orientation=vertical&per_page=${options.perPage ?? 15}&safesearch=true`;
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(options.timeoutMs ?? 15_000) });
  if (!res.ok) throw new Error(`Pixabay 영상 검색 ${res.status}`);
  const data = (await res.json()) as {
    hits?: {
      id?: number;
      duration?: number;
      pageURL?: string;
      user?: string;
      videos?: Record<string, { url?: string; width?: number; height?: number }>;
    }[];
  };
  return (data.hits ?? [])
    .filter((hit) => hit.id && hit.videos)
    .map((hit) => {
      const videos = hit.videos ?? {};
      const candidates = ['large', 'medium', 'small', 'tiny']
        .map((key) => videos[key])
        .filter((value): value is { url?: string; width?: number; height?: number } => Boolean(value?.url));
      const best = candidates.find((file) => (file.width ?? 0) < (file.height ?? 0)) ?? candidates[0];
      return {
        provider: 'pixabay' as const,
        id: String(hit.id),
        kind: 'video' as const,
        url: best?.url ?? '',
        width: best?.width ?? 0,
        height: best?.height ?? 0,
        durationSec: typeof hit.duration === 'number' ? hit.duration : null,
        credit: hit.user ?? null,
        pageUrl: hit.pageURL ?? null,
      };
    })
    .filter((item) => item.url)
    .sort((a, b) => {
      const aOk = (a.durationSec ?? 0) >= 3 ? 0 : 1;
      const bOk = (b.durationSec ?? 0) >= 3 ? 0 : 1;
      if (aOk !== bOk) return aOk - bOk;
      return portraitScore(a.width, a.height) - portraitScore(b.width, b.height);
    });
}

export async function searchPixabayPhotos(
  query: string,
  apiKey: string,
  options: { perPage?: number; timeoutMs?: number; baseUrl?: string } = {},
): Promise<StockItem[]> {
  const base = options.baseUrl ?? 'https://pixabay.com/api';
  const url = `${base}/?key=${encodeURIComponent(apiKey)}&q=${encodeURIComponent(cleanQuery(query))}&image_type=photo&orientation=vertical&per_page=${options.perPage ?? 15}&safesearch=true`;
  const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(options.timeoutMs ?? 15_000) });
  if (!res.ok) throw new Error(`Pixabay 사진 검색 ${res.status}`);
  const data = (await res.json()) as {
    hits?: { id?: number; largeImageURL?: string; webformatURL?: string; imageWidth?: number; imageHeight?: number; user?: string; pageURL?: string }[];
  };
  return (data.hits ?? [])
    .filter((hit) => hit.id && (hit.largeImageURL || hit.webformatURL))
    .map((hit) => ({
      provider: 'pixabay' as const,
      id: String(hit.id),
      kind: 'photo' as const,
      url: hit.largeImageURL || hit.webformatURL || '',
      width: hit.imageWidth ?? 0,
      height: hit.imageHeight ?? 0,
      durationSec: null,
      credit: hit.user ?? null,
      pageUrl: hit.pageURL ?? null,
    }))
    .sort((a, b) => portraitScore(a.width, a.height) - portraitScore(b.width, b.height));
}

async function download(url: string, target: string, timeoutMs = 90_000): Promise<boolean> {
  try {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 2_000) return false;
    fs.writeFileSync(target, buf);
    return true;
  } catch {
    return false;
  }
}

export interface StockSearchOptions {
  provider: 'auto' | StockProviderId;
  keys: { pexels: string; pixabay: string };
  query: MediaQuery;
  perPage?: number;
  baseUrls?: { pexels?: string; pixabay?: string };
}

/** 설정된 키로 검색 가능한 공급자 순서 */
export function stockProviderOrder(options: Pick<StockSearchOptions, 'provider' | 'keys'>): StockProviderId[] {
  if (options.provider === 'pexels') return options.keys.pexels ? ['pexels'] : [];
  if (options.provider === 'pixabay') return options.keys.pixabay ? ['pixabay'] : [];
  const order: StockProviderId[] = [];
  if (options.keys.pexels) order.push('pexels');
  if (options.keys.pixabay) order.push('pixabay');
  return order;
}

/** 영상 → 사진 순으로 후보를 찾습니다. (영문 검색어 우선, 없으면 한글) */
export async function searchStock(options: StockSearchOptions): Promise<{ items: StockItem[]; warning: string | null }> {
  const order = stockProviderOrder(options);
  if (order.length === 0) return { items: [], warning: 'Pexels·Pixabay 키가 없어 스톡을 검색하지 못했습니다.' };
  const queries = [options.query.en, options.query.ko].map((q) => (q ?? '').trim()).filter(Boolean);
  const warnings: string[] = [];
  for (const provider of order) {
    const key = provider === 'pexels' ? options.keys.pexels : options.keys.pixabay;
    for (const query of queries) {
      try {
        const items =
          provider === 'pexels'
            ? await searchPexelsVideos(query, key, { perPage: options.perPage, baseUrl: options.baseUrls?.pexels })
            : await searchPixabayVideos(query, key, { perPage: options.perPage, baseUrl: options.baseUrls?.pixabay });
        if (items.length > 0) return { items, warning: warnings.join(' / ') || null };
        const photos =
          provider === 'pexels'
            ? await searchPexelsPhotos(query, key, { perPage: options.perPage, baseUrl: options.baseUrls?.pexels })
            : await searchPixabayPhotos(query, key, { perPage: options.perPage, baseUrl: options.baseUrls?.pixabay });
        if (photos.length > 0) return { items: photos, warning: warnings.join(' / ') || null };
      } catch (err) {
        warnings.push(`${provider}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }
  return { items: [], warning: warnings.join(' / ') || '검색 결과가 없습니다.' };
}

/** 씬 하나의 배경 미디어를 받아 로컬 파일로 저장합니다. */
export async function fetchSceneMedia(options: {
  provider: 'auto' | StockProviderId;
  keys: { pexels: string; pixabay: string };
  query: MediaQuery;
  cacheDir: string;
  sceneIndex: number;
  avoidIds?: Set<string>;
  baseUrls?: { pexels?: string; pixabay?: string };
}): Promise<StockFetchResult> {
  fs.mkdirSync(options.cacheDir, { recursive: true });
  const { items, warning } = await searchStock({
    provider: options.provider,
    keys: options.keys,
    query: options.query,
    baseUrls: options.baseUrls,
  });
  if (items.length === 0) return { ok: false, kind: 'none', file: null, provider: null, credit: null, warning };
  const avoid = options.avoidIds ?? new Set<string>();
  const ordered = [...items.filter((item) => !avoid.has(`${item.provider}-${item.id}`)), ...items];
  for (const item of ordered.slice(0, 4)) {
    const ext = item.kind === 'video' ? 'mp4' : 'jpg';
    const file = path.join(options.cacheDir, `${item.provider}-${item.kind}-${item.id}.${ext}`);
    if (fs.existsSync(file) && fs.statSync(file).size > 2_000) {
      avoid.add(`${item.provider}-${item.id}`);
      return { ok: true, kind: item.kind, file, provider: item.provider, credit: item.credit, warning: warning };
    }
    if (await download(item.url, file)) {
      avoid.add(`${item.provider}-${item.id}`);
      return { ok: true, kind: item.kind, file, provider: item.provider, credit: item.credit, warning: warning };
    }
  }
  return { ok: false, kind: 'none', file: null, provider: null, credit: null, warning: warning ?? '스톡 파일 다운로드에 실패했습니다.' };
}

/** 연결 테스트용: 영상 1건 검색만 수행 */
export async function testStockProvider(
  provider: StockProviderId,
  apiKey: string,
  baseUrls?: { pexels?: string; pixabay?: string },
): Promise<{ ok: boolean; detail: string }> {
  try {
    const items =
      provider === 'pexels'
        ? await searchPexelsVideos('city night', apiKey, { perPage: 3, timeoutMs: 12_000, baseUrl: baseUrls?.pexels })
        : await searchPixabayVideos('city night', apiKey, { perPage: 3, timeoutMs: 12_000, baseUrl: baseUrls?.pixabay });
    if (items.length === 0) return { ok: true, detail: '키는 유효합니다. (검색 결과 0건)' };
    return { ok: true, detail: `키 유효 · 세로 ${items[0].kind === 'video' ? '영상' : '사진'} ${items.length}건 검색됨` };
  } catch (err) {
    return { ok: false, detail: err instanceof Error ? err.message : String(err) };
  }
}
