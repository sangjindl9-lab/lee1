/** 쇼츠 스튜디오 공용 타입 */

export type Mood = 'bright' | 'focus' | 'impact';

/** 대본을 쓰는 AI. template = 키 없이 도는 내장 대본 엔진 */
export type ScriptProviderId = 'template' | 'anthropic' | 'openai' | 'gemini';

/**
 * 영상/이미지 소스.
 * stock 계열(auto·pexels·pixabay)은 무료 실사 세로 영상·사진을 씬마다 받아 씁니다.
 * generative 계열은 AI 영상 생성 API이고, builtin 은 키 없이 도는 타이포그래피 모션입니다.
 */
export type VideoProviderId =
  | 'builtin'
  | 'auto'
  | 'pexels'
  | 'pixabay'
  | 'higgsfield'
  | 'runway'
  | 'kling'
  | 'fal'
  | 'replicate'
  | 'luma'
  | 'veo'
  | 'openai'
  | 'custom';

export type TtsProviderId = 'builtin' | 'openai' | 'elevenlabs' | 'google';

export type SceneRole = 'hook' | 'problem' | 'solution' | 'insight' | 'proof' | 'cta';

export interface SceneStat {
  value: string;
  label: string;
}

/** 씬마다 스톡 영상/사진을 찾을 때 쓰는 검색어 (영문·한글) */
export interface MediaQuery {
  en: string;
  ko: string;
}

export interface Scene {
  /** 1부터 시작하는 씬 번호 */
  index: number;
  role: SceneRole;
  kicker: string;
  headline: string;
  sub: string;
  bullets: string[];
  stats: SceneStat[];
  badge: string;
  narration: string;
  media: MediaQuery;
  duration: number;
}

export interface ShortScript {
  packageId: string;
  appName: string;
  /** 자유 주제 모드에서 입력한 주제 */
  topic?: string;
  /** 상단 브랜드/채널 표기 (없으면 표시하지 않음) */
  brand?: string;
  footer?: string;
  mood: Mood;
  scenes: Scene[];
  title: string;
  description: string;
  hashtags: string[];
  keywords: string[];
  generator: 'template' | 'anthropic' | 'openai' | 'gemini';
  warnings: string[];
}

export interface ProviderSettings {
  videoProvider: VideoProviderId;
  videoApiKey: string;
  videoEndpoint: string;
  videoModel: string;
  ttsProvider: TtsProviderId;
  ttsApiKey: string;
  ttsVoice: string;
}

export const MOODS: { id: Mood; label: string; hint: string }[] = [
  { id: 'bright', label: '밝고 경쾌한 테크', hint: '시원한 블루·시안, 통통 튀는 비트' },
  { id: 'focus', label: '집중 업무용', hint: '차분한 네이비·틸, 낮은 텐션' },
  { id: 'impact', label: '임팩트 숏폼', hint: '강한 대비의 오렌지·핑크, 빠른 비트' },
];

export interface ProviderMeta {
  id: string;
  label: string;
  needsKey: boolean;
  hint: string;
}

export const SCRIPT_PROVIDERS: (ProviderMeta & { id: ScriptProviderId; defaultModel: string; docs: string })[] = [
  {
    id: 'template',
    label: '내장 대본 엔진 (키 불필요)',
    needsKey: false,
    hint: '주제만 넣으면 6씬 한국어 대본·자막·검색어를 자동으로 만듭니다',
    defaultModel: '',
    docs: '',
  },
  {
    id: 'anthropic',
    label: 'Anthropic Claude',
    needsKey: true,
    hint: '가장 자연스러운 한국어 카피. claude-sonnet/haiku 계열',
    defaultModel: 'claude-sonnet-4-5',
    docs: 'console.anthropic.com',
  },
  {
    id: 'openai',
    label: 'OpenAI GPT',
    needsKey: true,
    hint: 'GPT-4o mini 등 저렴한 모델로 대본 생성',
    defaultModel: 'gpt-4o-mini',
    docs: 'platform.openai.com',
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    needsKey: true,
    hint: 'Gemini 2.x Flash — 무료 한도가 넉넉합니다',
    defaultModel: 'gemini-2.0-flash',
    docs: 'aistudio.google.com',
  },
];

export const VIDEO_PROVIDERS: (ProviderMeta & {
  id: VideoProviderId;
  kind: 'builtin' | 'stock' | 'generative';
  defaultModel: string;
  defaultEndpoint: string;
  keyHint: string;
  docs: string;
})[] = [
  {
    id: 'auto',
    label: '무료 실사 스톡 자동 (Pexels → Pixabay) — 추천',
    needsKey: false,
    hint: 'Pexels·Pixabay 키 중 있는 것을 씁니다. 둘 다 없으면 세련된 타이포 모션으로 만듭니다',
    kind: 'stock',
    defaultModel: '',
    defaultEndpoint: '',
    keyHint: 'Pexels 또는 Pixabay API 키',
    docs: 'pexels.com/api · pixabay.com/api/docs',
  },
  {
    id: 'pexels',
    label: 'Pexels (무료 실사 스톡)',
    needsKey: true,
    hint: '세로 영상·사진을 씬마다 검색해 배경으로 씁니다. 무료, 출처 표기 불필요',
    kind: 'stock',
    defaultModel: '',
    defaultEndpoint: 'https://api.pexels.com',
    keyHint: 'Pexels API 키',
    docs: 'pexels.com/api',
  },
  {
    id: 'pixabay',
    label: 'Pixabay (무료 실사 스톡)',
    needsKey: true,
    hint: '무료 스톡 영상·사진. 키 하나로 영상·사진 모두 검색',
    kind: 'stock',
    defaultModel: '',
    defaultEndpoint: 'https://pixabay.com/api',
    keyHint: 'Pixabay API 키',
    docs: 'pixabay.com/api/docs',
  },
  {
    id: 'builtin',
    label: '내장 타이포 모션 (키 불필요)',
    needsKey: false,
    hint: '다크 그라데이션 카드 + 자막 모션. 실사 영상 없이도 깔끔합니다',
    kind: 'builtin',
    defaultModel: '',
    defaultEndpoint: '',
    keyHint: '',
    docs: '',
  },
  {
    id: 'fal',
    label: 'Fal.ai (Flux·Kling·Wan)',
    needsKey: true,
    hint: 'Flux 이미지·Kling/Wan 영상을 한 키로. 훅 장면 영상 생성',
    kind: 'generative',
    defaultModel: 'fal-ai/kling-video/v2/master/text-to-video',
    defaultEndpoint: 'https://fal.run',
    keyHint: 'Fal key (id:secret)',
    docs: 'fal.ai/dashboard/keys',
  },
  {
    id: 'replicate',
    label: 'Replicate',
    needsKey: true,
    hint: '다양한 오픈 모델(Wan·Hunyuan 등)을 한 API로',
    kind: 'generative',
    defaultModel: 'minimax/video-01',
    defaultEndpoint: 'https://api.replicate.com/v1/predictions',
    keyHint: 'Replicate 토큰 (r8_...)',
    docs: 'replicate.com/account/api-tokens',
  },
  {
    id: 'luma',
    label: 'Luma Dream Machine',
    needsKey: true,
    hint: 'Ray 계열 text-to-video',
    kind: 'generative',
    defaultModel: 'ray-2',
    defaultEndpoint: 'https://api.lumalabs.ai/dream-machine/v1/generations',
    keyHint: 'Luma API 키',
    docs: 'lumalabs.ai/dream-machine/api',
  },
  {
    id: 'veo',
    label: 'Google Veo / Imagen (Gemini API)',
    needsKey: true,
    hint: 'Gemini API 키로 Veo 영상·Imagen 이미지',
    kind: 'generative',
    defaultModel: 'veo-3.0-fast-generate-preview',
    defaultEndpoint: 'https://generativelanguage.googleapis.com/v1beta',
    keyHint: 'Google AI Studio API 키',
    docs: 'aistudio.google.com/apikey',
  },
  {
    id: 'runway',
    label: 'Runway',
    needsKey: true,
    hint: 'Gen-4 Turbo 계열 이미지→영상 API',
    kind: 'generative',
    defaultModel: 'gen4_turbo',
    defaultEndpoint: 'https://api.dev.runwayml.com/v1/text_to_video',
    keyHint: 'Runway API 키',
    docs: 'dev.runwayml.com',
  },
  {
    id: 'kling',
    label: 'Kling (커스텀)',
    needsKey: true,
    hint: 'Kling 호환 엔드포인트',
    kind: 'generative',
    defaultModel: '',
    defaultEndpoint: '',
    keyHint: 'Kling API 키',
    docs: 'klingai.com',
  },
  {
    id: 'higgsfield',
    label: 'Higgsfield AI (힉스필드)',
    needsKey: true,
    hint: 'text-to-video로 훅 장면을 영상으로 생성 (Key ID:Secret)',
    kind: 'generative',
    defaultModel: 'seedance-2.0',
    defaultEndpoint: 'https://api.higgsfield.ai/bytedance/seedance-2.0/text-to-video',
    keyHint: 'Key ID:Secret',
    docs: 'higgsfield.ai',
  },
  {
    id: 'openai',
    label: 'OpenAI Sora',
    needsKey: true,
    hint: 'Sora 계열 영상 생성 (계정 권한 필요)',
    kind: 'generative',
    defaultModel: 'sora-2',
    defaultEndpoint: 'https://api.openai.com/v1/videos',
    keyHint: 'OpenAI API 키',
    docs: 'platform.openai.com',
  },
  {
    id: 'custom',
    label: '커스텀 영상 API',
    needsKey: true,
    hint: '직접 운영하는 생성 API (JSON 응답에 video URL)',
    kind: 'generative',
    defaultModel: '',
    defaultEndpoint: '',
    keyHint: 'API 키',
    docs: '',
  },
];

export const TTS_PROVIDERS: (ProviderMeta & {
  id: TtsProviderId;
  defaultVoice: string;
  keyHint: string;
  docs: string;
})[] = [
  {
    id: 'builtin',
    label: '무료 내장 TTS (Edge/구글 번역) + BGM',
    needsKey: false,
    hint: '키 없이 한국어 음성을 시도하고, 막히면 자막+BGM으로 안전하게 폴백합니다',
    defaultVoice: '',
    keyHint: '',
    docs: '',
  },
  {
    id: 'elevenlabs',
    label: 'ElevenLabs (한국어 품질 최고)',
    needsKey: true,
    hint: 'eleven_multilingual_v2 — 자연스러운 한국어 내레이션',
    defaultVoice: '21m00Tcm4TlvDq8ikWAM',
    keyHint: 'xi-api-key',
    docs: 'elevenlabs.io',
  },
  {
    id: 'openai',
    label: 'OpenAI TTS',
    needsKey: true,
    hint: 'gpt-4o-mini-tts / tts-1 음성',
    defaultVoice: 'alloy',
    keyHint: 'OpenAI API 키',
    docs: 'platform.openai.com',
  },
  {
    id: 'google',
    label: 'Google Cloud TTS',
    needsKey: true,
    hint: 'ko-KR Neural2 음성 (Cloud Text-to-Speech API 키)',
    defaultVoice: 'ko-KR-Neural2-A',
    keyHint: 'Google Cloud API 키',
    docs: 'console.cloud.google.com',
  },
];

export const SCENE_ROLES: SceneRole[] = ['hook', 'problem', 'solution', 'insight', 'proof', 'cta'];

/** 영상 소스가 스톡(Pexels/Pixabay) 계열인지 */
export function isStockProvider(id: VideoProviderId): boolean {
  return id === 'auto' || id === 'pexels' || id === 'pixabay';
}

export function isGenerativeProvider(id: VideoProviderId): boolean {
  const meta = VIDEO_PROVIDERS.find((p) => p.id === id);
  return meta?.kind === 'generative';
}
