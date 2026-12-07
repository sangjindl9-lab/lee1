/** 대본 AI 어댑터 — Anthropic · OpenAI · Gemini 공통 호출 + JSON 정규화 */
import type { Mood, ScriptProviderId, ShortScript } from './types.ts';

export interface ScriptGenInput {
  topic: string;
  appName: string | null;
  category: string | null;
  keywords: string[];
  mood: Mood;
  sceneCount: number;
  audience?: string | null;
}

export interface ScriptGenOutcome {
  ok: boolean;
  provider: ScriptProviderId;
  model: string;
  raw: unknown;
  error: string | null;
  elapsedMs: number;
}

function moodLabel(mood: Mood): string {
  if (mood === 'impact') return '빠르고 강한 임팩트 (짧은 문장, 강한 대비)';
  if (mood === 'focus') return '차분하고 신뢰감 있는 정보 전달';
  return '밝고 친근한 톤';
}

export function buildScriptPrompt(input: ScriptGenInput): { system: string; user: string } {
  const system = [
    '너는 한국어 유튜브 쇼츠(세로 1080x1920, 15~30초) 전문 카피라이터이자 영상 기획자다.',
    '주어진 주제로 실제로 촬영·편집 없이도 완성되는 숏폼 대본을 만든다.',
    '규칙:',
    '- 첫 씬(role=hook)은 3초 안에 시선을 붙잡는 질문이나 반전으로 시작한다. headline은 최대 2줄, 한 줄 12자 이내.',
    '- 가운데 씬은 구체적이고 바로 쓸 수 있는 내용으로 채운다. 확인되지 않은 수치·통계·과장은 쓰지 않는다.',
    '- 마지막 씬(role=cta)은 저장·팔로우·확인 같은 행동을 자연스럽게 유도한다.',
    '- narration은 실제로 읽었을 때 자연스러운 한국어 구어체. 씬당 40자 이내, 마침표로 끝낸다.',
    '- headline에 "\\n"으로 줄바꿈을 넣어 화면에서 두 줄로 보이게 한다. 조사·어미가 어색하지 않게 쓴다.',
    '- 모든 씬에 media 검색어를 넣는다: en은 실사 스톡(Pexels/Pixabay)에서 잘 검색되는 짧은 영어 명사구 2~4단어, ko는 같은 뜻의 한글 검색어.',
    '- 서로 다른 씬이 같은 media 검색어를 쓰지 않는다.',
    '- JSON 객체만 출력한다. 설명 문장, 코드블록, 주석을 붙이지 않는다.',
  ].join('\n');

  const sceneSchema = {
    role: 'hook | problem | solution | insight | proof | cta',
    kicker: '화면 상단 짧은 라벨 (한글 2~10자, 예: "여행 · 3가지")',
    headline: '화면 중앙 큰 글씨 (2줄, 줄당 12자 이내, \\n으로 줄바꿈)',
    sub: '작은 보조 문장 (25자 이내, 없으면 "")',
    bullets: ['본문 포인트 (0~3개, 각 18자 이내)'],
    stats: [{ value: '숫자/짧은 값', label: '설명 (8자 이내)' }],
    badge: '작은 배지 문구 (선택, 예: "TIP", "주의", "")',
    narration: '내레이션 (40자 이내, 자연스러운 구어체)',
    media: { en: 'stock search phrase', ko: '한글 검색어' },
  };

  const user = JSON.stringify(
    {
      주제: input.topic,
      대상: input.audience || '일반 시청자',
      앱: input.appName ?? undefined,
      분류: input.category ?? undefined,
      참고키워드: input.keywords.slice(0, 6),
      분위기: moodLabel(input.mood),
      씬수: input.sceneCount,
      씬구성: 'hook 1개로 시작 → 문제/핵심 포인트 3~4개 → proof(요약·근거) 1개 → cta 1개로 끝. 씬수에 정확히 맞춘다.',
      출력형식: {
        title: '유튜브 제목 (40자 이내, 끝에 #Shorts)',
        description: '설명 2~3줄 + 관련 해시태그',
        hashtags: ['#shorts', '#주제태그'],
        scenes: [sceneSchema],
      },
    },
    null,
    2,
  );
  return { system, user };
}

/** 응답 텍스트에서 첫 JSON 객체를 꺼냅니다 (코드블록·설명 섞임 대비) */
export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    // 계속
  }
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(trimmed);
  if (fenced && fenced[1]) {
    try {
      return JSON.parse(fenced[1].trim());
    } catch {
      // 계속
    }
  }
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      return null;
    }
  }
  return null;
}

function failure(provider: ScriptProviderId, model: string, error: string, started: number): ScriptGenOutcome {
  return { ok: false, provider, model, raw: null, error: error.slice(0, 300), elapsedMs: Date.now() - started };
}

async function callAnthropic(
  input: ScriptGenInput,
  apiKey: string,
  model: string,
  timeoutMs: number,
  baseUrl = 'https://api.anthropic.com',
): Promise<ScriptGenOutcome> {
  const started = Date.now();
  const { system, user } = buildScriptPrompt(input);
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/v1/messages`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model,
      max_tokens: 2400,
      temperature: 0.7,
      system,
      messages: [{ role: 'user', content: user }],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) return failure('anthropic', model, `Anthropic ${res.status}: ${text.slice(0, 220)}`, started);
  const data = JSON.parse(text) as { content?: { type?: string; text?: string }[] };
  const raw = (data.content ?? [])
    .filter((part) => part.type === 'text' || typeof part.text === 'string')
    .map((part) => part.text ?? '')
    .join('\n');
  const parsed = extractJson(raw);
  if (!parsed) return failure('anthropic', model, 'Anthropic 응답에서 JSON을 찾지 못했습니다.', started);
  return { ok: true, provider: 'anthropic', model, raw: parsed, error: null, elapsedMs: Date.now() - started };
}

async function callOpenAi(
  input: ScriptGenInput,
  apiKey: string,
  model: string,
  timeoutMs: number,
  baseUrl = 'https://api.openai.com',
): Promise<ScriptGenOutcome> {
  const started = Date.now();
  const { system, user } = buildScriptPrompt(input);
  const res = await fetch(`${baseUrl.replace(/\/$/, '')}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model,
      temperature: 0.7,
      response_format: { type: 'json_object' },
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user },
      ],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  if (!res.ok) return failure('openai', model, `OpenAI ${res.status}: ${text.slice(0, 220)}`, started);
  const data = JSON.parse(text) as { choices?: { message?: { content?: string } }[] };
  const raw = data.choices?.[0]?.message?.content ?? '';
  const parsed = extractJson(raw);
  if (!parsed) return failure('openai', model, 'OpenAI 응답에서 JSON을 찾지 못했습니다.', started);
  return { ok: true, provider: 'openai', model, raw: parsed, error: null, elapsedMs: Date.now() - started };
}

async function callGemini(
  input: ScriptGenInput,
  apiKey: string,
  model: string,
  timeoutMs: number,
  baseUrl = 'https://generativelanguage.googleapis.com',
): Promise<ScriptGenOutcome> {
  const started = Date.now();
  const { system, user } = buildScriptPrompt(input);
  const name = model.replace(/^models\//, '');
  const res = await fetch(
    `${baseUrl.replace(/\/$/, '')}/v1beta/models/${encodeURIComponent(name)}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature: 0.7, responseMimeType: 'application/json', maxOutputTokens: 2400 },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    },
  );
  const text = await res.text();
  if (!res.ok) return failure('gemini', model, `Gemini ${res.status}: ${text.slice(0, 220)}`, started);
  const data = JSON.parse(text) as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const raw = (data.candidates?.[0]?.content?.parts ?? []).map((part) => part.text ?? '').join('\n');
  const parsed = extractJson(raw);
  if (!parsed) return failure('gemini', model, 'Gemini 응답에서 JSON을 찾지 못했습니다.', started);
  return { ok: true, provider: 'gemini', model, raw: parsed, error: null, elapsedMs: Date.now() - started };
}

/** 대본 AI 호출. 실패해도 예외를 던지지 않고 ok=false 로 돌려줍니다. */
export async function generateScriptWithAi(
  input: ScriptGenInput,
  options: {
    provider: ScriptProviderId;
    apiKey: string;
    model: string;
    timeoutMs?: number;
    baseUrls?: { anthropic?: string; openai?: string; gemini?: string };
  },
): Promise<ScriptGenOutcome> {
  const started = Date.now();
  const { provider, apiKey, model } = options;
  const timeoutMs = options.timeoutMs ?? 45_000;
  if (provider === 'template') return failure('template', '', '내장 대본 엔진을 사용합니다.', started);
  if (!apiKey) return failure(provider, model, `${provider} API 키가 설정되어 있지 않습니다.`, started);
  if (!model) return failure(provider, model, `${provider} 모델 이름이 비어 있습니다.`, started);
  try {
    if (provider === 'anthropic') return await callAnthropic(input, apiKey, model, timeoutMs, options.baseUrls?.anthropic);
    if (provider === 'openai') return await callOpenAi(input, apiKey, model, timeoutMs, options.baseUrls?.openai);
    return await callGemini(input, apiKey, model, timeoutMs, options.baseUrls?.gemini);
  } catch (err) {
    return failure(provider, model, err instanceof Error ? err.message : String(err), started);
  }
}

export type { ShortScript };
