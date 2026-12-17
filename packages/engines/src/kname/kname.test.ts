import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { HANJA } from './data/hanja';
import { BLOCKED_SUBSTRINGS, GIVEN_NAMES, SURNAMES } from './data/names';
import unihan from './data/unihan-definitions.json' with { type: 'json' };
import { KNameInput, generateFreeName, generateNames, type KNameInputRaw } from './generate';
import { initialSoundLaw, readingMatches, romanizeGiven, soundKeysOfLatin } from './hangul';
import { sealLayout } from './seal';

const require = createRequire(import.meta.url);
const eum: Record<string, string> = require('hanja/lib/data/hanjaeum.json');
const defs = (unihan as { definitions: Record<string, string> }).definitions;

describe('이름 한자 사전', () => {
  it('모든 한자의 음이 독립 자료(npm hanja)와 일치한다', () => {
    const bad = HANJA.filter((e) => !eum[e.hanja] || !readingMatches(eum[e.hanja]!, e.reading));
    expect(bad.map((e) => `${e.hanja}/${e.reading}`)).toEqual([]);
  });
  it('모든 한자에 Unihan 뜻풀이가 있다', () => {
    expect(HANJA.filter((e) => !defs[e.hanja]).map((e) => e.hanja)).toEqual([]);
  });
  it('두음법칙', () => {
    expect(initialSoundLaw('련')).toBe('연');
    expect(initialSoundLaw('률')).toBe('율');
    expect(initialSoundLaw('란')).toBe('난');
    expect(initialSoundLaw('녀')).toBe('여');
    expect(initialSoundLaw('서')).toBe('서');
  });
});

describe('로마자 표기', () => {
  it('국어의 로마자 표기법 예시', () => {
    expect(romanizeGiven('서연')).toBe('Seoyeon');
    expect(romanizeGiven('민준')).toBe('Minjun');
    expect(romanizeGiven('지우')).toBe('Jiu');
    expect(romanizeGiven('하윤')).toBe('Hayun');
    expect(romanizeGiven('은채')).toBe('Eunchae');
    expect(romanizeGiven('혁')).toBe('Hyeok');
  });
  it('로마자 이름의 첫소리 열쇠', () => {
    expect(soundKeysOfLatin('Emma')[0]).toEqual({ onset: 'O', vowel: 'E' });
    expect(soundKeysOfLatin('Daniel')[0]).toEqual({ onset: 'D', vowel: 'A' });
    expect(soundKeysOfLatin('Sophia')[0]).toEqual({ onset: 'S', vowel: 'O' });
    expect(soundKeysOfLatin('José')[0]).toEqual({ onset: 'J', vowel: 'O' });
  });
});

const INPUTS: KNameInputRaw[] = [
  { originalName: 'Emma Wilson', themes: ['wisdom', 'light'] },
  { originalName: 'Daniel', themes: ['strength'], style: 'm' },
  { originalName: 'Sophia Martinez', themes: ['beauty', 'kindness', 'nature'], style: 'f', vibe: 'soft' },
  { originalName: '田中 花子', pronunciation: 'Hanako Tanaka', themes: ['nature'] },
  { originalName: 'محمد', pronunciation: '', themes: [] },
  { originalName: 'Liam', length: 2 },
  { originalName: 'Olivia', surname: '변', style: 'm' },
  { originalName: 'Noah', surname: '노', style: 'f', themes: ['art'] },
  { originalName: 'X Æ', themes: ['sky', 'water', 'joy'], vibe: 'bright' },
];

describe('이름 생성', () => {
  it('같은 입력은 같은 결과(결정론)', () => {
    for (const input of INPUTS) expect(generateNames(input)).toEqual(generateNames(input));
  });
  it('유료 후보는 겹치지 않는 10개, 무료는 그 1번과 같다', () => {
    for (const input of INPUTS) {
      const r = generateNames(input);
      expect(r.candidates).toHaveLength(10);
      expect(new Set(r.candidates.map((c) => c.given.hangul)).size).toBe(10);
      expect(generateFreeName(input).candidate).toEqual(r.candidates[0]);
    }
  });
  it('후보의 모든 한자는 사전에 있고 음이 이름과 맞는다', () => {
    for (const input of INPUTS) {
      for (const c of generateNames(input).candidates) {
        expect([...c.given.hangul]).toHaveLength(c.given.syllables.length);
        c.given.syllables.forEach((s, i) => {
          expect(s.hangul).toBe(c.given.hangul[i]);
          expect(readingMatches(eum[s.hanja]!, s.hangul)).toBe(true);
          expect(s.definition.length).toBeGreaterThan(0);
        });
        expect(c.fullHangul).toBe(c.surname.hangul + c.given.hangul);
      }
    }
  });
  it('금지어가 들어간 이름과 성·이름 겹침을 내지 않는다', () => {
    for (const input of INPUTS) {
      for (const c of generateNames(input).candidates) {
        expect(BLOCKED_SUBSTRINGS.some((w) => c.fullHangul.includes(w))).toBe(false);
        expect(c.given.hangul.startsWith(c.surname.hangul)).toBe(false);
      }
    }
    // 변+태현(변태), 노+예진(노예)이 걸러지는지 직접 확인
    expect(generateNames({ originalName: 'Tae', surname: '변', style: 'm' }, 200).candidates.some((c) => c.fullHangul.includes('변태'))).toBe(false);
    expect(generateNames({ originalName: 'Ye', surname: '노', style: 'f' }, 200).candidates.some((c) => c.fullHangul.includes('노예'))).toBe(false);
  });
  it('성별 표현을 지키고, 요청한 주제를 상위 후보에 반영한다', () => {
    const f = generateNames({ originalName: 'Ana', style: 'f' });
    expect(f.candidates.every((c) => c.lean !== 'm')).toBe(true);
    const m = generateNames({ originalName: 'Tom', style: 'm' });
    expect(m.candidates.every((c) => c.lean !== 'f')).toBe(true);
    const w = generateNames({ originalName: 'Emma', themes: ['wisdom'] });
    expect(w.candidates.filter((c) => c.matchedThemes.includes('wisdom')).length).toBeGreaterThanOrEqual(8);
  });
  it('원래 이름과 첫소리가 닮은 이름을 우선한다', () => {
    const r = generateNames({ originalName: 'Mina' });
    expect(r.candidates.slice(0, 5).some((c) => c.soundEcho !== null)).toBe(true);
  });
  it('길이 2는 이름 한 글자', () => {
    expect(generateNames({ originalName: 'Liam', length: 2 }).candidates.every((c) => [...c.fullHangul].length === 2)).toBe(true);
  });
  it('이미 검증된 입력을 다시 넣어도 된다(라우트 → 엔진 이중 검증)', () => {
    const parsed = KNameInput.parse({ originalName: 'Emma' });
    expect(generateNames(parsed).candidates).toHaveLength(10);
  });
  it('목록에 없는 성씨는 거부한다', () => {
    expect(() => generateNames({ originalName: 'A', surname: '갑' })).toThrow();
  });
});

describe('자료 무결성', () => {
  it('이름·성씨 목록에 중복이 없다', () => {
    expect(new Set(GIVEN_NAMES.map((n) => n.hangul)).size).toBe(GIVEN_NAMES.length);
    expect(new Set(SURNAMES.map((s) => s.hangul)).size).toBe(SURNAMES.length);
  });
  it('도장 배치: 3글자는 "인"으로 2×2 를 채운다', () => {
    const l = sealLayout('이서연');
    expect(l.cells.map((c) => c.ch).join('')).toBe('이서연인');
    expect(l.cells[0]).toMatchObject({ col: 1, row: 0 });
    expect(sealLayout('이준').cols).toBe(1);
  });
});
