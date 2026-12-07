/** 외부 AI 영상 프로바이더 어댑터 — Fal / Replicate / Luma / Runway / Higgsfield / 커스텀 */
import fs from 'node:fs';
import { sleep } from '../util.ts';
import type { VideoProviderId } from './types.ts';

export interface ExternalClipResult {
  ok: boolean;
  file: string | null;
  provider: VideoProviderId;
  label: string;
  warning: string | null;
  requestId: string | null;
  elapsedMs: number;
}

const LABELS: Record<VideoProviderId, string> = {
  builtin: '내장 타이포 모션',
  auto: '무료 스톡 자동',
  pexels: 'Pexels',
  pixabay: 'Pixabay',
  higgsfield: 'Higgsfield AI',
  runway: 'Runway',
  fal: 'Fal.ai',
  replicate: 'Replicate',
  luma: 'Luma Dream Machine',
  veo: 'Google Veo',
  openai: 'OpenAI Sora',
  kling: 'Kling',
  custom: '커스텀 영상 API',
};

const DEFAULT_ENDPOINTS: Partial<Record<VideoProviderId, string>> = {
  higgsfield: 'https://api.higgsfield.ai/bytedance/seedance-2.0/text-to-video',
  runway: 'https://api.dev.runwayml.com/v1/text_to_video',
  fal: 'https://fal.run',
  replicate: 'https://api.replicate.com/v1/models',
  luma: 'https://api.lumalabs.ai/dream-machine/v1/generations',
  kling: '',
  custom: '',
};

export function providerLabel(provider: VideoProviderId): string {
  return LABELS[provider] ?? provider;
}

function findVideoUrl(value: unknown, depth = 0): string | null {
  if (depth > 6 || value === null || value === undefined) return null;
  if (typeof value === 'string') {
    if (/\.(mp4|mov|webm)(\?|$)/i.test(value) || /^https:\/\/.*\/(videos?|assets)\//i.test(value)) return value;
    return null;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      const found = findVideoUrl(item, depth + 1);
      if (found) return found;
    }
    return null;
  }
  if (typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    for (const key of ['video', 'video_url', 'url', 'output', 'outputs', 'result', 'data', 'videos', 'assets', 'generation']) {
      if (key in obj) {
        const found = findVideoUrl(obj[key], depth + 1);
        if (found) return found;
      }
    }
  }
  return null;
}

async function download(url: string, target: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(180_000) });
    if (!res.ok) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length < 20_000) return false;
    fs.writeFileSync(target, buf);
    return true;
  } catch {
    return false;
  }
}

interface SubmitOptions {
  provider: VideoProviderId;
  apiKey: string;
  endpoint: string;
  model: string;
  prompt: string;
  outFile: string;
  pollTimeoutMs: number;
}

interface SubmitPlan {
  url: string;
  headers: Record<string, string>;
  body: unknown;
  pollUrl?: string;
  statusUrlFromResponse?: (payload: Record<string, unknown>) => string | null;
}

function planFor(options: SubmitOptions, endpoint: string): SubmitPlan {
  const { provider, apiKey, model, prompt } = options;
  const json = { 'Content-Type': 'application/json' };
  if (provider === 'fal') {
    const url = `${endpoint.replace(/\/$/, '')}/${model || 'fal-ai/kling-video/v2/master/text-to-video'}`;
    return {
      url,
      headers: { ...json, Authorization: `Key ${apiKey}` },
      body: { prompt, aspect_ratio: '9:16', duration: '5', resolution: '720p' },
    };
  }
  if (provider === 'replicate') {
    const base = endpoint.replace(/\/$/, '');
    const url = base.includes('/models/') ? `${base}/${model}/predictions` : `${base}/${model}/predictions`;
    return {
      url,
      headers: { ...json, Authorization: `Token ${apiKey}`, Prefer: 'wait=60' },
      body: { input: { prompt, aspect_ratio: '9:16', duration: 5 } },
      statusUrlFromResponse: (payload) => {
        const urls = payload.urls as { get?: string } | undefined;
        return urls?.get ?? null;
      },
    };
  }
  if (provider === 'luma') {
    return {
      url: endpoint,
      headers: { ...json, Authorization: `Bearer ${apiKey}` },
      body: { prompt, aspect_ratio: '9:16', model: model || 'ray-2' },
      statusUrlFromResponse: (payload) =>
        typeof payload.id === 'string' ? `${endpoint.replace(/\/$/, '')}/${payload.id}` : null,
    };
  }
  if (provider === 'runway') {
    return {
      url: endpoint,
      headers: { ...json, Authorization: `Bearer ${apiKey}`, 'X-Runway-Version': '2024-11-06' },
      body: { model: model || 'gen4_turbo', promptText: prompt, ratio: '720:1280', duration: 5 },
      statusUrlFromResponse: (payload) =>
        typeof payload.id === 'string' ? `https://api.dev.runwayml.com/v1/tasks/${payload.id}` : null,
    };
  }
  if (provider === 'higgsfield') {
    return {
      url: endpoint,
      headers: { ...json, Authorization: `Key ${apiKey}` },
      body: { prompt, duration: 5, aspect_ratio: '9:16', resolution: '720p', generate_audio: false, ...(model ? { model } : {}) },
    };
  }
  return {
    url: endpoint,
    headers: { ...json, Authorization: `Bearer ${apiKey}` },
    body: { prompt, duration: 5, aspect_ratio: '9:16', resolution: '720p', ...(model ? { model } : {}) },
  };
}

/** 한 편 생성: 제출 → (필요 시) 폴링 → MP4 다운로드 */
export async function generateExternalClip(options: SubmitOptions): Promise<ExternalClipResult> {
  const started = Date.now();
  const { provider, apiKey, model, outFile, pollTimeoutMs } = options;
  const endpoint = options.endpoint.trim() || DEFAULT_ENDPOINTS[provider] || '';
  const label = providerLabel(provider);
  const fail = (warning: string, requestId: string | null = null): ExternalClipResult => ({
    ok: false,
    file: null,
    provider,
    label,
    warning,
    requestId,
    elapsedMs: Date.now() - started,
  });

  if (provider === 'veo' || provider === 'openai') {
    return fail(
      `${label}는 이 화면에서 아직 자동 생성하지 않습니다. Fal.ai의 Veo/Sora 모델을 고르거나 커스텀 API를 쓰면 바로 생성됩니다.`,
    );
  }
  if (!endpoint) return fail(`${label} 엔드포인트가 설정되지 않았습니다.`);
  if (!apiKey) return fail(`${label} API 키가 설정되지 않았습니다.`);

  const plan = planFor(options, endpoint);
  let submit: Response;
  try {
    submit = await fetch(plan.url, {
      method: 'POST',
      headers: plan.headers,
      body: JSON.stringify(plan.body),
      signal: AbortSignal.timeout(90_000),
    });
  } catch (err) {
    return fail(`${label} 요청 실패: ${err instanceof Error ? err.message : String(err)}`);
  }
  const submitText = await submit.text();
  if (!submit.ok) return fail(`${label} 응답 ${submit.status}: ${submitText.slice(0, 240)}`);

  let payload: unknown;
  try {
    payload = JSON.parse(submitText);
  } catch {
    return fail(`${label} 응답을 해석하지 못했습니다.`);
  }
  const obj = payload as Record<string, unknown>;
  const requestId = typeof obj.request_id === 'string' ? obj.request_id : typeof obj.id === 'string' ? obj.id : null;
  const statusUrl =
    plan.statusUrlFromResponse?.(obj) ||
    (typeof obj.status_url === 'string' && obj.status_url) ||
    (typeof obj.statusUrl === 'string' && obj.statusUrl) ||
    (requestId ? endpoint.replace(/\/[^/]+$/, `/requests/${requestId}/status`) : '');

  let direct = findVideoUrl(payload);
  const deadline = Date.now() + pollTimeoutMs;
  while (!direct && statusUrl && Date.now() < deadline) {
    const status = String(obj.status ?? obj.state ?? '').toLowerCase();
    if (['failed', 'error', 'canceled', 'cancelled', 'nsfw'].includes(status)) {
      return fail(`${label} 생성 실패(${status}): ${JSON.stringify(payload).slice(0, 220)}`, requestId);
    }
    await sleep(5_000);
    try {
      const res = await fetch(statusUrl, { headers: plan.headers, signal: AbortSignal.timeout(30_000) });
      if (!res.ok) continue;
      payload = await res.json();
      direct = findVideoUrl(payload);
      const status2 = String((payload as Record<string, unknown>).status ?? (payload as Record<string, unknown>).state ?? '').toLowerCase();
      if (!direct && ['failed', 'error', 'canceled', 'cancelled', 'nsfw'].includes(status2)) {
        return fail(`${label} 생성 실패(${status2})`, requestId);
      }
    } catch {
      // 계속 폴링
    }
  }

  if (!direct) {
    return fail(`${label} 결과 영상 URL을 받지 못했습니다(대기 ${Math.round(pollTimeoutMs / 1000)}초).`, requestId);
  }
  if (!(await download(direct, outFile))) {
    return fail(`${label} 영상 다운로드에 실패했습니다.`, requestId);
  }
  return { ok: true, file: outFile, provider, label, warning: null, requestId, elapsedMs: Date.now() - started };
}

/** 훅 장면용 프롬프트 (한국어 주제를 영어 장면 묘사로) */
export function heroPrompt(appName: string, category: string, mood: string): string {
  const style =
    mood === 'impact'
      ? 'bold high-contrast lighting, punchy motion, energetic'
      : mood === 'focus'
        ? 'calm minimal studio light, slow cinematic dolly, clean desk'
        : 'bright airy lighting, smooth camera glide, subtle blue and cyan glow';
  return [
    `Vertical 9:16 short-form b-roll about "${category}" (${appName}).`,
    `No text, no letters, no logos in frame.`,
    style + ', premium commercial feel, shallow depth of field, 4k detail.',
  ].join(' ');
}
