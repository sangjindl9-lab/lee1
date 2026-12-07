/** 프로바이더 연결 테스트 — 실제로 가벼운 API를 호출해 키·엔드포인트가 살아있는지 확인 */
import type { AppConfig } from '../config.ts';
import type { Store } from '../db.ts';
import { providerKey, resolveProviders, type ProviderKind } from './providers.ts';
import { testStockProvider, type StockProviderId } from './stock.ts';
import { SCRIPT_PROVIDERS, TTS_PROVIDERS, VIDEO_PROVIDERS, type ScriptProviderId, type TtsProviderId, type VideoProviderId } from './types.ts';

export interface ProviderTestResult {
  ok: boolean;
  kind: ProviderKind;
  provider: string;
  label: string;
  verified: 'live' | 'format' | 'none';
  status: number | null;
  detail: string;
  checkedAt: string;
}

function labelFor(kind: ProviderKind, provider: string): string {
  const list: { id: string; label: string }[] =
    kind === 'script' ? SCRIPT_PROVIDERS : kind === 'video' ? VIDEO_PROVIDERS : TTS_PROVIDERS;
  return list.find((item) => item.id === provider)?.label ?? provider;
}

async function get(url: string, headers: Record<string, string>, timeoutMs = 12_000): Promise<{ ok: boolean; status: number; text: string }> {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
    const text = await res.text();
    return { ok: res.ok, status: res.status, text: text.slice(0, 300) };
  } catch (err) {
    return { ok: false, status: 0, text: err instanceof Error ? err.message : String(err) };
  }
}

function formatOnly(kind: ProviderKind, provider: string, key: string): ProviderTestResult {
  const looksOk =
    provider === 'higgsfield' || provider === 'fal' ? key.includes(':') && key.length >= 12 : key.length >= 8;
  return {
    ok: looksOk,
    kind,
    provider,
    label: labelFor(kind, provider),
    verified: 'format',
    status: null,
    detail: looksOk
      ? '키 형식이 확인됐습니다. 이 프로바이더는 무료 확인 API가 없어 실제 생성 호출은 첫 영상 만들 때 검증됩니다.'
      : '키 형식이 올바르지 않습니다. (예: Key ID:Secret)',
    checkedAt: new Date().toISOString(),
  };
}

function result(
  ok: boolean,
  kind: ProviderKind,
  provider: string,
  status: number | null,
  detail: string,
): ProviderTestResult {
  return { ok, kind, provider, label: labelFor(kind, provider), verified: 'live', status, detail, checkedAt: new Date().toISOString() };
}

export async function testProvider(
  store: Store,
  config: AppConfig,
  input: { kind: ProviderKind; provider?: string },
): Promise<ProviderTestResult> {
  const resolved = resolveProviders(store, config);
  const kind = input.kind;

  if (kind === 'script') {
    const provider = (input.provider ?? resolved.script.id) as ScriptProviderId;
    if (provider === 'template') {
      return result(true, kind, provider, null, '내장 대본 엔진은 키 없이 동작합니다.');
    }
    const key = providerKey(store, config, 'script', provider);
    if (!key) return result(false, kind, provider, null, '저장된 키가 없습니다. 키를 먼저 넣어 주세요.');
    if (provider === 'anthropic') {
      const res = await get('https://api.anthropic.com/v1/models?limit=1', {
        'x-api-key': key,
        'anthropic-version': '2023-06-01',
      });
      return result(res.ok, kind, provider, res.status, res.ok ? 'Claude API 키가 유효합니다.' : `Anthropic ${res.status}: ${res.text}`);
    }
    if (provider === 'openai') {
      const res = await get('https://api.openai.com/v1/models', { Authorization: `Bearer ${key}` });
      return result(res.ok, kind, provider, res.status, res.ok ? 'OpenAI API 키가 유효합니다.' : `OpenAI ${res.status}: ${res.text}`);
    }
    const model = resolved.script.model || 'gemini-2.0-flash';
    const res = await get(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model.replace(/^models\//, ''))}?key=${encodeURIComponent(key)}`,
      {},
    );
    return result(res.ok, kind, provider, res.status, res.ok ? `Gemini 키 유효 · ${model} 사용 가능` : `Gemini ${res.status}: ${res.text}`);
  }

  if (kind === 'video') {
    const provider = (input.provider ?? resolved.video.id) as VideoProviderId;
    if (provider === 'builtin') return result(true, kind, provider, null, '내장 타이포 모션은 키 없이 동작합니다.');
    if (provider === 'auto') {
      const pexelsKey = providerKey(store, config, 'video', 'pexels');
      const pixabayKey = providerKey(store, config, 'video', 'pixabay');
      if (!pexelsKey && !pixabayKey) {
        return result(true, kind, provider, null, 'Pexels·Pixabay 키가 없어 타이포 모션으로 렌더링합니다. 키를 넣으면 실사 영상으로 바뀝니다.');
      }
      const details: string[] = [];
      let anyOk = false;
      if (pexelsKey) {
        const test = await testStockProvider('pexels', pexelsKey);
        anyOk = anyOk || test.ok;
        details.push(`Pexels: ${test.detail}`);
      }
      if (pixabayKey) {
        const test = await testStockProvider('pixabay', pixabayKey);
        anyOk = anyOk || test.ok;
        details.push(`Pixabay: ${test.detail}`);
      }
      return result(anyOk, kind, provider, null, details.join(' · '));
    }
    if (provider === 'pexels' || provider === 'pixabay') {
      const key = providerKey(store, config, 'video', provider);
      if (!key) return result(false, kind, provider, null, '저장된 키가 없습니다.');
      const test = await testStockProvider(provider as StockProviderId, key);
      return result(test.ok, kind, provider, null, test.detail);
    }
    const key = providerKey(store, config, 'video', provider);
    if (!key) return result(false, kind, provider, null, '저장된 키가 없습니다.');
    if (provider === 'replicate') {
      const res = await get('https://api.replicate.com/v1/account', { Authorization: `Token ${key}` });
      return result(res.ok, kind, provider, res.status, res.ok ? 'Replicate 토큰이 유효합니다.' : `Replicate ${res.status}: ${res.text}`);
    }
    if (provider === 'luma') {
      const res = await get('https://api.lumalabs.ai/dream-machine/v1/credits', { Authorization: `Bearer ${key}` });
      return result(res.ok, kind, provider, res.status, res.ok ? 'Luma API 키가 유효합니다.' : `Luma ${res.status}: ${res.text}`);
    }
    if (provider === 'runway') {
      const res = await get('https://api.dev.runwayml.com/v1/organization', {
        Authorization: `Bearer ${key}`,
        'X-Runway-Version': '2024-11-06',
      });
      return result(res.ok, kind, provider, res.status, res.ok ? 'Runway API 키가 유효합니다.' : `Runway ${res.status}: ${res.text}`);
    }
    if (provider === 'veo') {
      const res = await get(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(key)}`, {});
      return result(res.ok, kind, provider, res.status, res.ok ? 'Gemini API 키 유효 (Veo/Imagen 사용 가능)' : `Gemini ${res.status}: ${res.text}`);
    }
    if (provider === 'openai') {
      const res = await get('https://api.openai.com/v1/models', { Authorization: `Bearer ${key}` });
      const soraListed = /\bsora\b/i.test(res.text);
      return result(
        res.ok,
        kind,
        provider,
        res.status,
        res.ok
          ? soraListed
            ? 'OpenAI 키 유효 · Sora 모델이 계정에 열려 있습니다.'
            : 'OpenAI 키는 유효하지만 Sora 접근 권한은 확인되지 않았습니다.'
          : `OpenAI ${res.status}: ${res.text}`,
      );
    }
    return formatOnly(kind, provider, key);
  }

  const provider = (input.provider ?? resolved.tts.id) as TtsProviderId;
  if (provider === 'builtin') return result(true, kind, provider, null, '무료 내장 TTS는 키 없이 시도합니다.');
  const key = providerKey(store, config, 'tts', provider);
  if (!key) return result(false, kind, provider, null, '저장된 키가 없습니다.');
  if (provider === 'elevenlabs') {
    const res = await get('https://api.elevenlabs.io/v1/user', { 'xi-api-key': key });
    return result(res.ok, kind, provider, res.status, res.ok ? 'ElevenLabs 키가 유효합니다.' : `ElevenLabs ${res.status}: ${res.text}`);
  }
  if (provider === 'google') {
    const res = await get(`https://texttospeech.googleapis.com/v1/voices?key=${encodeURIComponent(key)}`, {});
    return result(res.ok, kind, provider, res.status, res.ok ? 'Google Cloud TTS 키가 유효합니다.' : `Google TTS ${res.status}: ${res.text}`);
  }
  const res = await get('https://api.openai.com/v1/models', { Authorization: `Bearer ${key}` });
  return result(res.ok, kind, provider, res.status, res.ok ? 'OpenAI 키가 유효합니다. (TTS 사용 가능)' : `OpenAI ${res.status}: ${res.text}`);
}
