/** 쇼츠 프로바이더 설정 해석 (DB settings → 실제 사용 값) */
import type { AppConfig } from '../config.ts';
import type { Store } from '../db.ts';
import {
  SCRIPT_PROVIDERS,
  TTS_PROVIDERS,
  VIDEO_PROVIDERS,
  type ScriptProviderId,
  type TtsProviderId,
  type VideoProviderId,
} from './types.ts';

export type ProviderKind = 'script' | 'video' | 'tts';

export interface ScriptProviderConfig {
  id: ScriptProviderId;
  label: string;
  apiKey: string;
  model: string;
  ready: boolean;
  modelReady: boolean;
  detail: string;
}

export interface VideoProviderConfig {
  id: VideoProviderId;
  label: string;
  kind: 'builtin' | 'stock' | 'generative';
  stock: boolean;
  apiKey: string;
  endpoint: string;
  model: string;
  ready: boolean;
  detail: string;
}

export interface TtsProviderConfig {
  id: TtsProviderId;
  label: string;
  apiKey: string;
  voice: string;
  ready: boolean;
  detail: string;
}

export interface ProviderConfig {
  script: ScriptProviderConfig;
  video: VideoProviderConfig;
  tts: TtsProviderConfig;
}

const VIDEO_ENV: Record<string, string[]> = {
  pexels: ['PEXELS_API_KEY'],
  pixabay: ['PIXABAY_API_KEY'],
  higgsfield: ['HIGGSFIELD_API_KEY'],
  runway: ['RUNWAY_API_KEY'],
  kling: ['KLING_API_KEY'],
  fal: ['FAL_API_KEY', 'FAL_KEY'],
  replicate: ['REPLICATE_API_TOKEN'],
  luma: ['LUMA_API_KEY'],
  veo: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
  openai: ['OPENAI_API_KEY'],
  custom: ['CUSTOM_VIDEO_API_KEY'],
};

const TTS_ENV: Record<string, string[]> = {
  openai: ['OPENAI_API_KEY'],
  elevenlabs: ['ELEVENLABS_API_KEY'],
  google: ['GOOGLE_TTS_API_KEY', 'GOOGLE_API_KEY'],
};

const SCRIPT_ENV: Record<string, string[]> = {
  anthropic: ['ANTHROPIC_API_KEY'],
  openai: ['OPENAI_API_KEY'],
  gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'],
};

function envKey(names: string[]): string {
  for (const name of names) {
    const value = (process.env[name] ?? '').trim();
    if (value) return value;
  }
  return '';
}

function metaKey(kind: ProviderKind, id: string): string {
  return `${kind}:${id}`;
}

function readJsonSetting(store: Store, key: string): Record<string, unknown> {
  const raw = store.getSetting(key);
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** 종류:프로바이더 별로 저장한 API 키 맵 */
export function readKeyMap(store: Store): Record<string, string> {
  const raw = readJsonSetting(store, 'shorts_api_keys');
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string' && v.trim()) out[k] = v.trim();
  }
  return out;
}

/** 종류:프로바이더 별 모델·엔드포인트·음성 맵 */
export function readMetaMap(store: Store): Record<string, { model?: string; endpoint?: string; voice?: string }> {
  const raw = readJsonSetting(store, 'shorts_provider_meta');
  const out: Record<string, { model?: string; endpoint?: string; voice?: string }> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (!v || typeof v !== 'object') continue;
    const obj = v as Record<string, unknown>;
    out[k] = {
      model: typeof obj.model === 'string' ? obj.model : undefined,
      endpoint: typeof obj.endpoint === 'string' ? obj.endpoint : undefined,
      voice: typeof obj.voice === 'string' ? obj.voice : undefined,
    };
  }
  return out;
}

export function writeProviderKey(store: Store, kind: ProviderKind, provider: string, key: string): void {
  const map = readKeyMap(store);
  const id = metaKey(kind, provider);
  if (key.trim()) map[id] = key.trim();
  else delete map[id];
  store.setSetting('shorts_api_keys', JSON.stringify(map));
}

export function writeProviderMeta(
  store: Store,
  kind: ProviderKind,
  provider: string,
  patch: { model?: string; endpoint?: string; voice?: string },
): void {
  const map = readMetaMap(store);
  const id = metaKey(kind, provider);
  const current = map[id] ?? {};
  for (const field of ['model', 'endpoint', 'voice'] as const) {
    if (patch[field] === undefined) continue;
    if (patch[field]) current[field] = patch[field];
    else delete current[field];
  }
  if (Object.keys(current).length > 0) map[id] = current;
  else delete map[id];
  store.setSetting('shorts_provider_meta', JSON.stringify(map));
}

function legacyVideoKey(store: Store, provider: string): string {
  if (!['higgsfield', 'runway', 'kling', 'custom'].includes(provider)) return '';
  return (store.getSetting('shorts_video_api_key') ?? '').trim();
}

function legacyTtsKey(store: Store, provider: string): string {
  if (!['openai', 'elevenlabs'].includes(provider)) return '';
  return (store.getSetting('shorts_tts_api_key') ?? '').trim();
}

/** 키 우선순위: 프로바이더별 저장 → 예전 단일 키 → 환경변수 */
export function providerKey(store: Store, config: AppConfig, kind: ProviderKind, provider: string): string {
  const map = readKeyMap(store);
  const direct = map[metaKey(kind, provider)];
  if (direct) return direct;
  if (kind === 'video') {
    const legacy = legacyVideoKey(store, provider);
    if (legacy) return legacy;
    return envKey(VIDEO_ENV[provider] ?? []);
  }
  if (kind === 'tts') {
    const legacy = legacyTtsKey(store, provider);
    if (legacy) return legacy;
    if (provider === 'openai') return config.openaiApiKey || envKey(TTS_ENV.openai);
    return envKey(TTS_ENV[provider] ?? []);
  }
  if (provider === 'openai') {
    const settingKey = (store.getSetting('openai_api_key') ?? '').trim();
    return settingKey || config.openaiApiKey || envKey(SCRIPT_ENV.openai);
  }
  return envKey(SCRIPT_ENV[provider] ?? []);
}

export function resolveProviders(store: Store, config: AppConfig): ProviderConfig {
  const scriptId = (store.getSetting('shorts_script_provider') || 'template') as ScriptProviderId;
  const videoId = (store.getSetting('shorts_video_provider') || 'auto') as VideoProviderId;
  const ttsId = (store.getSetting('shorts_tts_provider') || 'builtin') as TtsProviderId;

  const scriptMeta = SCRIPT_PROVIDERS.find((p) => p.id === scriptId) ?? SCRIPT_PROVIDERS[0];
  const videoMeta = VIDEO_PROVIDERS.find((p) => p.id === videoId) ?? VIDEO_PROVIDERS[0];
  const ttsMeta = TTS_PROVIDERS.find((p) => p.id === ttsId) ?? TTS_PROVIDERS[0];

  const scriptKey = providerKey(store, config, 'script', scriptId);
  // 대본은 모델 이름이 있어야 실제로 호출합니다. 모델이 비면 내장 대본 엔진으로 폴백.
  const scriptModel =
    (readMetaMap(store)[metaKey('script', scriptId)]?.model ?? '').trim() ||
    (store.getSetting('shorts_script_model') ?? '').trim() ||
    scriptMeta?.defaultModel ||
    '';
  const scriptReady = scriptId === 'template' ? true : Boolean(scriptKey);

  const videoKey = providerKey(store, config, 'video', videoId);
  const videoMetaMap = readMetaMap(store)[metaKey('video', videoId)] ?? {};
  const noEndpoint = videoMeta?.kind === 'stock' || videoMeta?.kind === 'builtin';
  const videoEndpoint = noEndpoint
    ? ''
    : (videoMetaMap.endpoint ?? '').trim() ||
      (store.getSetting('shorts_video_endpoint') ?? '').trim() ||
      videoMeta?.defaultEndpoint ||
      '';
  const videoModel = noEndpoint
    ? ''
    : (videoMetaMap.model ?? '').trim() || (store.getSetting('shorts_video_model') ?? '').trim() || videoMeta?.defaultModel || '';

  const ttsKey = providerKey(store, config, 'tts', ttsId);
  const ttsVoice =
    (readMetaMap(store)[metaKey('tts', ttsId)]?.voice ?? '').trim() ||
    (store.getSetting('shorts_tts_voice') ?? '').trim() ||
    ttsMeta?.defaultVoice ||
    '';

  const stockAvailable = Boolean(providerKey(store, config, 'video', 'pexels') || providerKey(store, config, 'video', 'pixabay'));
  const videoReady = videoMeta?.needsKey ? Boolean(videoKey) : true;

  return {
    script: {
      id: scriptId,
      label: scriptMeta?.label ?? scriptId,
      apiKey: scriptKey,
      model: scriptModel,
      ready: scriptReady,
      modelReady: scriptId === 'template' || Boolean(scriptModel),
      detail:
        scriptId === 'template'
          ? '키 없이 주제만으로 한국어 6씬 대본을 만듭니다.'
          : scriptReady
            ? `${scriptMeta?.label ?? scriptId}(${scriptModel})로 대본을 씁니다. 실패하면 내장 엔진으로 대체합니다.`
            : `${scriptMeta?.label ?? scriptId} 키가 없어 내장 대본 엔진으로 동작합니다.`,
    },
    video: {
      id: videoId,
      label: videoMeta?.label ?? videoId,
      kind: videoMeta?.kind ?? 'builtin',
      stock: videoMeta?.kind === 'stock',
      apiKey: videoKey,
      endpoint: videoEndpoint,
      model: videoModel,
      ready: videoReady,
      detail:
        videoMeta?.kind === 'builtin'
          ? '키 없이 다크 타이포그래피 모션으로 깔끔하게 렌더링합니다.'
          : videoMeta?.kind === 'stock'
            ? videoId === 'auto'
              ? stockAvailable
                ? '설정된 무료 스톡 키(Pexels/Pixabay)로 씬마다 실사 세로 영상을 찾습니다.'
                : 'Pexels·Pixabay 키가 아직 없습니다. 키를 넣으면 실사 영상, 없으면 타이포 모션으로 만듭니다.'
              : videoReady
                ? `${videoMeta?.label ?? videoId}에서 씬마다 실사 세로 영상·사진을 찾습니다.`
                : `${videoMeta?.label ?? videoId} 키가 없어 타이포 모션으로 대체합니다.`
            : videoReady
              ? `${videoMeta?.label ?? videoId}로 훅 장면 영상을 생성합니다.`
              : `${videoMeta?.label ?? videoId} 키가 없어 타이포 모션으로 대체합니다.`,
    },
    tts: {
      id: ttsId,
      label: ttsMeta?.label ?? ttsId,
      apiKey: ttsKey,
      voice: ttsVoice,
      ready: ttsMeta?.needsKey ? Boolean(ttsKey) : true,
      detail:
        ttsId === 'builtin'
          ? '무료 음성을 시도하고, 막히면 자막+BGM으로 안전하게 폴백합니다.'
          : ttsKey
            ? `${ttsMeta?.label ?? ttsId} 음성(${ttsVoice})으로 내레이션을 만듭니다.`
            : `${ttsMeta?.label ?? ttsId} 키가 없어 자막+BGM으로 폴백합니다.`,
    },
  };
}

export function maskSecret(value: string | null | undefined): string {
  if (!value) return '';
  if (value.length <= 8) return '••••';
  return `${value.slice(0, 3)}••••${value.slice(-4)}`;
}

function keyState(store: Store, config: AppConfig, kind: ProviderKind, provider: string): {
  set: boolean;
  source: 'db' | 'env' | 'none';
  masked: string;
} {
  const map = readKeyMap(store);
  const dbKey = map[metaKey(kind, provider)] || (kind === 'video' ? legacyVideoKey(store, provider) : kind === 'tts' ? legacyTtsKey(store, provider) : '');
  if (dbKey) return { set: true, source: 'db', masked: maskSecret(dbKey) };
  const resolved = providerKey(store, config, kind, provider);
  if (resolved) return { set: true, source: 'env', masked: maskSecret(resolved) };
  return { set: false, source: 'none', masked: '' };
}

function buildKeyStates(store: Store, config: AppConfig): Record<ProviderKind, Record<string, { set: boolean; source: string; masked: string }>> {
  const out = { script: {}, video: {}, tts: {} } as Record<ProviderKind, Record<string, { set: boolean; source: string; masked: string }>>;
  for (const provider of SCRIPT_PROVIDERS) out.script[provider.id] = keyState(store, config, 'script', provider.id);
  for (const provider of VIDEO_PROVIDERS) out.video[provider.id] = keyState(store, config, 'video', provider.id);
  for (const provider of TTS_PROVIDERS) out.tts[provider.id] = keyState(store, config, 'tts', provider.id);
  return out;
}

/** 설정 화면 표시용 (키는 마스킹) */
export function providerSettingsView(store: Store, config: AppConfig): Record<string, unknown> {
  const resolved = resolveProviders(store, config);
  const keyStates = buildKeyStates(store, config);
  const currentSecret = (kind: ProviderKind, provider: string): { masked: string; set: boolean; source: string } => {
    const state = keyStates[kind][provider] ?? { set: false, source: 'none', masked: '' };
    return { masked: state.masked, set: state.set, source: state.source };
  };
  const scriptKey = currentSecret('script', resolved.script.id);
  const videoKey = currentSecret('video', resolved.video.id);
  const ttsKey = currentSecret('tts', resolved.tts.id);

  return {
    shorts_script_provider: resolved.script.id,
    shorts_script_model: resolved.script.model,
    shorts_script_api_key: scriptKey.masked,
    shorts_script_key_set: scriptKey.set,
    shorts_script_key_source: scriptKey.source,
    shorts_video_provider: resolved.video.id,
    shorts_video_api_key: videoKey.masked,
    shorts_video_key_set: videoKey.set,
    shorts_video_key_source: videoKey.source,
    shorts_video_endpoint: resolved.video.endpoint,
    shorts_video_model: resolved.video.model,
    shorts_tts_provider: resolved.tts.id,
    shorts_tts_api_key: ttsKey.masked,
    shorts_tts_key_set: ttsKey.set,
    shorts_tts_key_source: ttsKey.source,
    shorts_tts_voice: resolved.tts.voice,
    shorts_mood: store.getSetting('shorts_mood') ?? 'bright',
    shorts_narration: store.getSetting('shorts_narration') ?? 'true',
    shorts_scene_count: store.getSetting('shorts_scene_count') || '6',
    keyStates,
    resolved: {
      script: {
        id: resolved.script.id,
        label: resolved.script.label,
        ready: resolved.script.ready,
        model: resolved.script.model,
        detail: resolved.script.detail,
      },
      video: {
        id: resolved.video.id,
        label: resolved.video.label,
        kind: resolved.video.kind,
        ready: resolved.video.ready,
        detail: resolved.video.detail,
      },
      tts: { id: resolved.tts.id, label: resolved.tts.label, ready: resolved.tts.ready, detail: resolved.tts.detail },
    },
  };
}
