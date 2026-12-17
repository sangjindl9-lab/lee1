// 한글 음절 분해, 국어의 로마자 표기법(2000) 음절 단위 전사, 두음법칙.
const L = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'] as const;
const V = ['ㅏ', 'ㅐ', 'ㅑ', 'ㅒ', 'ㅓ', 'ㅔ', 'ㅕ', 'ㅖ', 'ㅗ', 'ㅘ', 'ㅙ', 'ㅚ', 'ㅛ', 'ㅜ', 'ㅝ', 'ㅞ', 'ㅟ', 'ㅠ', 'ㅡ', 'ㅢ', 'ㅣ'] as const;
const T = ['', 'ㄱ', 'ㄲ', 'ㄳ', 'ㄴ', 'ㄵ', 'ㄶ', 'ㄷ', 'ㄹ', 'ㄺ', 'ㄻ', 'ㄼ', 'ㄽ', 'ㄾ', 'ㄿ', 'ㅀ', 'ㅁ', 'ㅂ', 'ㅄ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'] as const;

const RR_L: Record<string, string> = { ㄱ: 'g', ㄲ: 'kk', ㄴ: 'n', ㄷ: 'd', ㄸ: 'tt', ㄹ: 'r', ㅁ: 'm', ㅂ: 'b', ㅃ: 'pp', ㅅ: 's', ㅆ: 'ss', ㅇ: '', ㅈ: 'j', ㅉ: 'jj', ㅊ: 'ch', ㅋ: 'k', ㅌ: 't', ㅍ: 'p', ㅎ: 'h' };
const RR_V: Record<string, string> = { ㅏ: 'a', ㅐ: 'ae', ㅑ: 'ya', ㅒ: 'yae', ㅓ: 'eo', ㅔ: 'e', ㅕ: 'yeo', ㅖ: 'ye', ㅗ: 'o', ㅘ: 'wa', ㅙ: 'wae', ㅚ: 'oe', ㅛ: 'yo', ㅜ: 'u', ㅝ: 'wo', ㅞ: 'we', ㅟ: 'wi', ㅠ: 'yu', ㅡ: 'eu', ㅢ: 'ui', ㅣ: 'i' };
// 받침은 대표음으로 적는다.
const RR_T: Record<string, string> = { '': '', ㄱ: 'k', ㄲ: 'k', ㄳ: 'k', ㄴ: 'n', ㄵ: 'n', ㄶ: 'n', ㄷ: 't', ㄹ: 'l', ㄺ: 'k', ㄻ: 'm', ㄼ: 'l', ㄽ: 'l', ㄾ: 'l', ㄿ: 'p', ㅀ: 'l', ㅁ: 'm', ㅂ: 'p', ㅄ: 'p', ㅅ: 't', ㅆ: 't', ㅇ: 'ng', ㅈ: 't', ㅊ: 't', ㅋ: 'k', ㅌ: 't', ㅍ: 'p', ㅎ: 't' };

export type Jamo = { l: string; v: string; t: string };

export function isHangulSyllable(ch: string): boolean {
  const c = ch.codePointAt(0) ?? 0;
  return c >= 0xac00 && c <= 0xd7a3;
}

export function decompose(ch: string): Jamo {
  const c = (ch.codePointAt(0) ?? 0) - 0xac00;
  if (c < 0 || c > 11171) throw new Error(`한글 음절이 아닙니다: ${ch}`);
  return { l: L[Math.floor(c / 588)]!, v: V[Math.floor((c % 588) / 28)]!, t: T[c % 28]! };
}

export function compose(j: Jamo): string {
  const l = L.indexOf(j.l as (typeof L)[number]);
  const v = V.indexOf(j.v as (typeof V)[number]);
  const t = T.indexOf(j.t as (typeof T)[number]);
  return String.fromCodePoint(0xac00 + l * 588 + v * 28 + t);
}

/** 음절 하나를 로마자로. 이름은 음절 사이의 음운 변화를 표기에 반영하지 않는다(표기법 제3장 제4항). */
export function romanizeSyllable(ch: string): string {
  const j = decompose(ch);
  return RR_L[j.l]! + RR_V[j.v]! + RR_T[j.t]!;
}

/** 이름(성 제외)을 로마자로: 첫 글자만 대문자, 음절은 붙여 쓴다. 예: 서연 → Seoyeon */
export function romanizeGiven(hangul: string): string {
  const s = [...hangul].map(romanizeSyllable).join('');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** 음절 사이에 붙임표를 넣은 표기(허용 표기). 예: 서연 → Seo-yeon */
export function romanizeGivenHyphenated(hangul: string): string {
  const parts = [...hangul].map(romanizeSyllable);
  const s = parts.join('-');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

const Y_VOWELS = new Set(['ㅣ', 'ㅑ', 'ㅕ', 'ㅛ', 'ㅠ', 'ㅖ', 'ㅒ']);

/** 두음법칙을 적용한 음(낱말 첫머리 표기). 률→율, 련→연, 례→예, 림→임, 란→난, 녀→여 */
export function initialSoundLaw(syllable: string): string {
  const j = decompose(syllable);
  if (j.l === 'ㄹ') return compose({ ...j, l: Y_VOWELS.has(j.v) ? 'ㅇ' : 'ㄴ' });
  if (j.l === 'ㄴ' && Y_VOWELS.has(j.v)) return compose({ ...j, l: 'ㅇ' });
  return syllable;
}

/** 사전의 음(dictReading)이 이름에서의 음(nameReading)으로 쓰일 수 있는지. */
export function readingMatches(dictReading: string, nameReading: string): boolean {
  if (dictReading === nameReading) return true;
  if (initialSoundLaw(dictReading) === nameReading) return true;
  // 모음·ㄴ 받침 뒤의 렬/률 → 열/율 (한글 맞춤법 제11항 붙임 1)
  if ((dictReading === '률' && nameReading === '율') || (dictReading === '렬' && nameReading === '열')) return true;
  return false;
}

// ── 소리 닮음: 원래 이름과 한국 이름 첫 음절의 초성·모음 계열 비교 ──
const L_CLASS: Record<string, string> = { ㄱ: 'G', ㄲ: 'G', ㅋ: 'G', ㄴ: 'N', ㄷ: 'D', ㄸ: 'D', ㅌ: 'D', ㄹ: 'R', ㅁ: 'M', ㅂ: 'B', ㅃ: 'B', ㅍ: 'B', ㅅ: 'S', ㅆ: 'S', ㅇ: 'O', ㅈ: 'J', ㅉ: 'J', ㅊ: 'J', ㅎ: 'H' };
const V_CLASS: Record<string, string> = { ㅏ: 'A', ㅑ: 'A', ㅘ: 'A', ㅓ: 'EO', ㅕ: 'EO', ㅝ: 'EO', ㅗ: 'O', ㅛ: 'O', ㅜ: 'U', ㅠ: 'U', ㅡ: 'EU', ㅣ: 'I', ㅟ: 'I', ㅢ: 'I', ㅐ: 'E', ㅔ: 'E', ㅖ: 'E', ㅒ: 'E', ㅙ: 'E', ㅚ: 'E', ㅞ: 'E' };

export type SoundKey = { onset: string; vowel: string };

export function soundKeyOfSyllable(ch: string): SoundKey {
  const j = decompose(ch);
  return { onset: L_CLASS[j.l]!, vowel: V_CLASS[j.v]! };
}

/** 로마자 이름을 대략의 음절 열쇠로 바꾼다. 발음 사전이 아니라 "첫소리가 닮았는가" 판정용 근사다. */
export function soundKeysOfLatin(input: string): SoundKey[] {
  const s = input.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z]/g, '');
  const keys: SoundKey[] = [];
  let i = 0;
  const vowels = 'aeiouy';
  while (i < s.length && keys.length < 6) {
    let onset = 'O';
    if (!vowels.includes(s[i]!) || (s[i] === 'y' && vowels.includes(s[i + 1] ?? ''))) {
      const two = s.slice(i, i + 2);
      const c = s[i]!;
      const next = s[i + 1] ?? '';
      if (two === 'ch' || two === 'sh' || two === 'th' || two === 'ph' || two === 'kh') {
        onset = two === 'ch' ? 'J' : two === 'sh' || two === 'th' ? 'S' : two === 'ph' ? 'B' : 'G';
        i += 2;
      } else {
        onset = c === 'y' ? 'O'
          : 'bpfv'.includes(c) ? 'B' : c === 'm' ? 'M' : c === 'n' ? 'N' : 'dt'.includes(c) ? 'D' : 'lr'.includes(c) ? 'R'
          : 'szx'.includes(c) ? 'S' : c === 'j' ? 'J' : c === 'h' ? 'H' : c === 'w' ? 'O'
          : c === 'c' ? ('ei'.includes(next) ? 'S' : 'G') : c === 'g' ? ('ei'.includes(next) ? 'J' : 'G') : 'G';
        i += 1;
      }
      // 자음이 이어지면 다음 자음은 새 음절의 첫소리로 넘긴다.
      if (i < s.length && !vowels.includes(s[i]!)) { keys.push({ onset, vowel: 'EU' }); continue; }
    }
    let vowel = 'EU';
    if (i < s.length && vowels.includes(s[i]!)) {
      const v = s[i]!;
      const v2 = s.slice(i, i + 2);
      vowel = v2 === 'ee' || v2 === 'ea' || v2 === 'ie' ? 'I' : v2 === 'oo' || v2 === 'ou' ? 'U' : v2 === 'ai' || v2 === 'ay' || v2 === 'ei' ? 'E'
        : v === 'a' ? 'A' : v === 'e' ? 'E' : v === 'i' || v === 'y' ? 'I' : v === 'o' ? 'O' : 'U';
      while (i < s.length && vowels.includes(s[i]!)) i++;
    }
    keys.push({ onset, vowel });
    // 음절 끝 자음 하나는 받침으로 보고 건너뛴다(다음이 모음이 아니면).
    if (i < s.length && !vowels.includes(s[i]!) && (i + 1 >= s.length || !vowels.includes(s[i + 1]!))) i++;
  }
  return keys;
}
