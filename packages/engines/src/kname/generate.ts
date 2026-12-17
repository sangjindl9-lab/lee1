// K-NAME 결정론적 이름 생성기. 같은 입력은 항상 같은 결과를 낸다(언어 모델은 이 값을 바꾸지 못한다).
import { z } from 'zod';
import { DICTIONARY_VERSION, HANJA_BY_READING, THEMES, type HanjaEntry, type Theme } from './data/hanja';
import { BLOCKED_SUBSTRINGS, GIVEN_NAMES, SURNAMES, type GivenName, type Surname } from './data/names';
import unihan from './data/unihan-definitions.json' with { type: 'json' };
import { romanizeGiven, romanizeGivenHyphenated, soundKeyOfSyllable, soundKeysOfLatin, type SoundKey } from './hangul';

export const ENGINE_VERSION = `kname-1.0.0+dict.${DICTIONARY_VERSION}`;
export const VIBES = ['soft', 'strong', 'bright', 'calm'] as const;
export type Vibe = (typeof VIBES)[number];

export const KNameInput = z.object({
  /** 원래 이름(이름 먼저, 성이 있으면 뒤에). 어떤 문자든 된다. */
  originalName: z.string().trim().min(1).max(60),
  /** 로마자로 적은 발음. 원래 이름이 로마자가 아닐 때 소리 닮음 판정에 쓴다. */
  pronunciation: z.string().trim().max(60).optional().default(''),
  themes: z.array(z.enum(THEMES)).max(3).optional().default([]),
  vibe: z.enum(VIBES).nullable().optional().default(null),
  /** 성별 표현(선택): f 여성적 · m 남성적 · n 가리지 않음 */
  style: z.enum(['f', 'm', 'n']).optional().default('n'),
  /** 'auto' 또는 성씨 한글(목록에 있는 것) */
  surname: z.union([z.literal('auto'), z.string().trim().min(1).max(2)]).optional().default('auto'),
  /** 전체 이름 길이: 3 = 성 1자 + 이름 2자(가장 흔함), 2 = 성 1자 + 이름 1자 */
  length: z.union([z.literal(2), z.literal(3)]).optional().default(3),
  /** 선택. 인증서에만 표시하며 이름 결과를 바꾸지 않는다. */
  birthDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().default(null),
});
export type KNameInput = z.infer<typeof KNameInput>;
export type KNameInputRaw = z.input<typeof KNameInput>;

export type NameSyllable = { hangul: string; hanja: string; themes: Theme[]; definition: string };
export type NameCandidate = {
  rank: number;
  surname: Surname & { definition: string | null };
  given: { hangul: string; rr: string; rrHyphenated: string; syllables: NameSyllable[] };
  fullHangul: string;
  fullHanja: string;
  /** 관용 성 표기 + 이름 로마자. 예: Lee Seoyeon */
  romanized: string;
  /** 요청한 주제 가운데 이 이름의 한자가 담은 것 */
  matchedThemes: Theme[];
  /** 원래 이름과 첫소리가 닮았는지: strong = 첫소리와 모음 모두, light = 첫소리만 */
  soundEcho: 'strong' | 'light' | null;
  lean: 'f' | 'm' | 'n';
};
export type KNameResult = {
  engineVersion: string;
  input: KNameInput;
  candidates: NameCandidate[];
};

const SINGLE_GIVEN = ['준', '현', '훈', '건', '율', '진', '민', '윤', '은', '설', '단', '겸', '찬', '담', '혁', '석', '호', '연', '선', '영', '수', '정', '원', '빈', '해', '온'];
const SINGLE_LEAN: Record<string, 'f' | 'm' | 'n'> = { 준: 'm', 훈: 'm', 건: 'm', 혁: 'm', 석: 'm', 호: 'm', 찬: 'm', 겸: 'm', 설: 'f', 연: 'f', 은: 'f', 영: 'f' };

const VIBE_THEMES: Record<Vibe, Theme[]> = {
  soft: ['kindness', 'beauty', 'peace'],
  strong: ['strength', 'nobility', 'truth'],
  bright: ['light', 'joy', 'sky'],
  calm: ['peace', 'water', 'wisdom'],
};
const defs = (unihan as { definitions: Record<string, string> }).definitions;

function fnv1a(s: string): number {
  let h = 0x811c9dc5;
  for (const ch of s) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 결과가 입력에만 의존하도록 정규화한 입력 문자열(해시·시드용). */
export function canonicalInput(input: KNameInput): string {
  return JSON.stringify({
    n: input.originalName.normalize('NFKC').toLowerCase().replace(/\s+/g, ' '),
    p: input.pronunciation.normalize('NFKC').toLowerCase(),
    t: input.themes, v: input.vibe, s: input.style, f: input.surname, l: input.length,
  });
}

function latinTokens(input: KNameInput): { given: SoundKey[]; family: SoundKey[] } {
  const isLatin = (s: string) => /[a-z]/i.test(s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''));
  const src = isLatin(input.originalName) ? input.originalName : input.pronunciation;
  const tokens = src.split(/[\s,]+/).filter((x) => isLatin(x));
  if (tokens.length === 0) return { given: [], family: [] };
  return {
    given: soundKeysOfLatin(tokens[0]!),
    family: tokens.length > 1 ? soundKeysOfLatin(tokens[tokens.length - 1]!) : [],
  };
}

function pickSurname(input: KNameInput, family: SoundKey[], rand: () => number): Surname {
  if (input.surname !== 'auto') {
    const s = SURNAMES.find((x) => x.hangul === input.surname);
    if (!s) throw new Error(`지원하지 않는 성씨입니다: ${input.surname}`);
    return s;
  }
  let best: Surname = SURNAMES[0]!;
  let bestScore = -Infinity;
  SURNAMES.forEach((s, i) => {
    const key = soundKeyOfSyllable(s.hangul);
    let score = 2.5 * (1 - i / SURNAMES.length) + rand() * 1.2;
    if (family[0]) {
      if (family[0].onset === key.onset) score += 3;
      if (family[0].onset === key.onset && family[0].vowel === key.vowel) score += 2;
    }
    if (score > bestScore) { bestScore = score; best = s; }
  });
  return best;
}

type Assigned = { entries: HanjaEntry[]; themeScore: number; matched: Theme[] };

function assignHanja(given: string, wanted: Theme[], vibeThemes: Theme[], style: 'f' | 'm' | 'n', rand: () => number): Assigned | null {
  const syllables = [...given];
  const options = syllables.map((syl, idx) =>
    (HANJA_BY_READING.get(syl) ?? []).filter((e) =>
      (e.pos === undefined || e.pos === idx + 1 || syllables.length === 1)
      && !(style === 'f' && e.lean === 'm') && !(style === 'm' && e.lean === 'f')));
  if (options.some((o) => o.length === 0)) return null;

  let best: Assigned | null = null;
  const walk = (i: number, picked: HanjaEntry[]) => {
    if (i === options.length) {
      if (new Set(picked.map((p) => p.hanja)).size !== picked.length) return;
      const all = new Set(picked.flatMap((p) => p.themes));
      const matched = wanted.filter((t) => all.has(t));
      let s = 0;
      wanted.forEach((t, k) => { if (all.has(t)) s += 3 - k * 0.5; });
      for (const t of vibeThemes) if (all.has(t)) s += 1;
      // 글자마다 주제 하나씩 나눠 담으면 조금 더 좋다.
      if (matched.length >= 2 && picked.every((p) => p.themes.some((t) => wanted.includes(t)))) s += 0.8;
      s += rand() * 0.3;
      if (!best || s > best.themeScore) best = { entries: [...picked], themeScore: s, matched };
      return;
    }
    for (const e of options[i]!) walk(i + 1, [...picked, e]);
  };
  walk(0, []);
  return best;
}

export function generateNames(raw: KNameInputRaw, count = 10): KNameResult {
  const input = KNameInput.parse(raw);
  const rand = mulberry32(fnv1a(canonicalInput(input)));
  const { given: givenKeys, family } = latinTokens(input);
  const surname = pickSurname(input, family, rand);
  const vibeThemes = input.vibe ? VIBE_THEMES[input.vibe] : [];

  const pool: GivenName[] = input.length === 2
    ? SINGLE_GIVEN.map((hangul, rank) => ({ hangul, lean: SINGLE_LEAN[hangul] ?? 'n', rank }))
    : GIVEN_NAMES;

  type Scored = { name: GivenName; assigned: Assigned; echo: NameCandidate['soundEcho']; score: number };
  const scored: Scored[] = [];
  for (const name of pool) {
    if (input.style === 'f' && name.lean === 'm') continue;
    if (input.style === 'm' && name.lean === 'f') continue;
    const full = surname.hangul + name.hangul;
    if (BLOCKED_SUBSTRINGS.some((w) => full.includes(w))) continue;
    if (name.hangul.startsWith(surname.hangul)) continue; // 이+이서, 서+서연 같은 겹침
    const assigned = assignHanja(name.hangul, input.themes, vibeThemes, input.style, rand);
    if (!assigned) continue;
    if (assigned.entries.some((e) => e.hanja === surname.hanja)) continue;

    const first = soundKeyOfSyllable(name.hangul[0]!);
    let echo: NameCandidate['soundEcho'] = null;
    let echoScore = 0;
    if (givenKeys[0]) {
      if (givenKeys[0].onset === first.onset) { echo = 'light'; echoScore += 3; }
      if (echo && givenKeys[0].vowel === first.vowel) { echo = 'strong'; echoScore += 1.5; }
      const second = name.hangul[1] ? soundKeyOfSyllable(name.hangul[1]) : null;
      if (second && givenKeys[1] && givenKeys[1].onset === second.onset) echoScore += 1;
    }
    const leanScore = input.style === 'n' ? (name.lean === 'n' ? 0.8 : 0) : name.lean === input.style ? 1.2 : 0.4;
    const popularity = 1.5 * (1 - name.rank / Math.max(pool.length, 1));
    scored.push({ name, assigned, echo, score: assigned.themeScore + echoScore + leanScore + popularity + rand() * 0.8 });
  }
  scored.sort((a, b) => b.score - a.score || a.name.hangul.localeCompare(b.name.hangul, 'ko'));

  // 다양성: 같은 첫 글자는 2개까지, 같은 끝 글자는 3개까지.
  const picked: Scored[] = [];
  const firstCount = new Map<string, number>();
  const lastCount = new Map<string, number>();
  for (const s of scored) {
    const f = s.name.hangul[0]!;
    const l = s.name.hangul[s.name.hangul.length - 1]!;
    if (input.length === 3 && ((firstCount.get(f) ?? 0) >= 2 || (lastCount.get(l) ?? 0) >= 3)) continue;
    picked.push(s);
    firstCount.set(f, (firstCount.get(f) ?? 0) + 1);
    lastCount.set(l, (lastCount.get(l) ?? 0) + 1);
    if (picked.length === count) break;
  }
  if (picked.length < count) {
    for (const s of scored) {
      if (picked.length === count) break;
      if (!picked.includes(s)) picked.push(s);
    }
  }

  const candidates: NameCandidate[] = picked.map((s, i) => {
    const syllables: NameSyllable[] = s.assigned.entries.map((e) => ({
      hangul: e.reading, hanja: e.hanja, themes: e.themes, definition: defs[e.hanja]!,
    }));
    const rr = romanizeGiven(s.name.hangul);
    return {
      rank: i + 1,
      surname: { ...surname, definition: defs[surname.hanja] ?? null },
      given: { hangul: s.name.hangul, rr, rrHyphenated: romanizeGivenHyphenated(s.name.hangul), syllables },
      fullHangul: surname.hangul + s.name.hangul,
      fullHanja: surname.hanja + syllables.map((x) => x.hanja).join(''),
      romanized: `${surname.common} ${rr}`,
      matchedThemes: s.assigned.matched,
      soundEcho: s.echo,
      lean: s.name.lean,
    };
  });
  return { engineVersion: ENGINE_VERSION, input, candidates };
}

/** 무료 체험: 후보 1개만. 유료 결과의 1번과 같은 이름이다. */
export function generateFreeName(raw: KNameInputRaw): { engineVersion: string; input: KNameInput; candidate: NameCandidate } {
  const r = generateNames(raw, 1);
  return { engineVersion: r.engineVersion, input: r.input, candidate: r.candidates[0]! };
}
