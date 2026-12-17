// K-SAJU 결정론적 엔진: 연월일시주, 음양오행, 십성, 지장간, 대운·세운·월운·일진.
// 기준(결과에 함께 저장한다): 연주는 입춘, 월주는 12절 절입 시각, 자시는 23:00 부터 다음 날 일주(야자시 구분 없음),
// 표준시 벽시계 기준(진태양시 보정 없음), 지장간은 국내 통용표. 유파가 다른 부분은 policy 로 드러낸다.
import KoreanLunarCalendar from 'korean-lunar-calendar';
import { z } from 'zod';
import { JIE, jdn, jieOfSajuYear, wallTimeToUtc } from './astro';

export const SAJU_ENGINE_VERSION = 'ksaju-1.0.0';
export const STEMS = ['甲', '乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'] as const;
export const STEMS_KO = ['갑', '을', '병', '정', '무', '기', '경', '신', '임', '계'] as const;
export const BRANCHES = ['子', '丑', '寅', '卯', '辰', '巳', '午', '未', '申', '酉', '戌', '亥'] as const;
export const BRANCHES_KO = ['자', '축', '인', '묘', '진', '사', '오', '미', '신', '유', '술', '해'] as const;
export const ELEMENTS = ['wood', 'fire', 'earth', 'metal', 'water'] as const;
export const TEN_GODS = ['bigyeon', 'geopjae', 'siksin', 'sanggwan', 'pyeonjae', 'jeongjae', 'pyeongwan', 'jeonggwan', 'pyeonin', 'jeongin'] as const;
export type Element = (typeof ELEMENTS)[number];
export type TenGod = (typeof TEN_GODS)[number];

// 지지의 정기(본기) 천간과 지장간(여기·중기·정기)
const BRANCH_MAIN = [9, 5, 0, 1, 4, 2, 3, 5, 6, 7, 4, 8];
const HIDDEN: number[][] = [[8, 9], [9, 7, 5], [4, 2, 0], [0, 1], [1, 9, 4], [4, 6, 2], [2, 5, 3], [3, 1, 5], [4, 8, 6], [6, 7], [7, 3, 4], [4, 0, 8]];

export const stemElement = (s: number): Element => ELEMENTS[Math.floor(s / 2)]!;
export const branchElement = (b: number): Element => stemElement(BRANCH_MAIN[b]!);

/** 일간 기준 십성 */
export function tenGod(dayStem: number, otherStem: number): TenGod {
  const rel = (Math.floor(otherStem / 2) - Math.floor(dayStem / 2) + 5) % 5;
  const same = dayStem % 2 === otherStem % 2;
  return TEN_GODS[rel * 2 + (same ? 0 : 1)]!;
}

export const SajuInput = z.object({
  calendar: z.enum(['solar', 'lunar']).default('solar'),
  leapMonth: z.boolean().optional().default(false),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** HH:MM 또는 null(시간 모름 → 시주와 그에 딸린 항목은 미확정) */
  time: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional().default(null),
  timeZone: z.string().min(1).max(64),
  place: z.string().trim().max(80).optional().default(''),
  /** 서머타임 종료로 같은 시각이 두 번일 때: 0 = 앞, 1 = 뒤 */
  fold: z.union([z.literal(0), z.literal(1)]).optional().default(0),
  /** 대운 방향 계산에만 쓰는 전통 구분(선택). 없으면 대운은 미확정 */
  sex: z.enum(['male', 'female']).nullable().optional().default(null),
  name: z.string().trim().max(60).optional().default(''),
});
export type SajuInput = z.infer<typeof SajuInput>;
export type SajuInputRaw = z.input<typeof SajuInput>;

export type Pillar = { stem: number; branch: number };
export const pillarOf = (index60: number): Pillar => ({ stem: ((index60 % 10) + 10) % 10, branch: ((index60 % 12) + 12) % 12 });
export const pillarText = (p: Pillar) => `${STEMS[p.stem]}${BRANCHES[p.branch]}`;
export const pillarKo = (p: Pillar) => `${STEMS_KO[p.stem]}${BRANCHES_KO[p.branch]}`;
const index60 = (p: Pillar) => { for (let i = 0; i < 60; i++) if (i % 10 === p.stem && i % 12 === p.branch) return i; return 0; };

export class SajuInputError extends Error {
  override name = 'SajuInputError';
  constructor(public code: 'out_of_range' | 'invalid_lunar_date' | 'nonexistent_time' | 'ambiguous_time' | 'term_boundary' | 'invalid_timezone' | 'invalid_date') { super(code); }
}

export const SUPPORTED = { minYear: 1900, maxYear: 2100, lunarMaxYear: 2050 };
/** 절입 시각과 이 간격(분) 안이면 연·월주가 뒤바뀔 수 있어 판매하지 않는다. */
export const TERM_GUARD_MINUTES = 30;

export type SajuChart = {
  engineVersion: string;
  policy: Record<string, string>;
  solarDate: string; // 양력 출생일(현지)
  utc: string | null; // 시간 모름이면 null
  offsetMinutes: number | null;
  timeKnown: boolean;
  pillars: { year: Pillar; month: Pillar; day: Pillar; hour: Pillar | null };
  /** 월주를 정한 절기와 그 시각 */
  monthTerm: { name: string; utc: string };
  elements: Record<Element, number>;
  yinYang: { yang: number; yin: number };
  tenGods: { yearStem: TenGod; monthStem: TenGod; hourStem: TenGod | null; yearBranch: TenGod; monthBranch: TenGod; dayBranch: TenGod; hourBranch: TenGod | null };
  hiddenStems: { year: number[]; month: number[]; day: number[]; hour: number[] | null };
  daeun: null | { forward: boolean; startAge: number; pillars: { age: number; pillar: Pillar; tenGod: TenGod }[] };
  seun: { year: number; pillar: Pillar; tenGod: TenGod }[]; // 올해·내년
  wolun: { month: number; termName: string; pillar: Pillar; tenGod: TenGod }[]; // 올해의 열두 달
  iljin: { date: string; pillar: Pillar; tenGod: TenGod };
};

function toSolar(input: SajuInput): { y: number; m: number; d: number } {
  const [y, m, d] = input.date.split('-').map(Number) as [number, number, number];
  if (input.calendar === 'solar') {
    const t = new Date(Date.UTC(y, m - 1, d));
    if (t.getUTCFullYear() !== y || t.getUTCMonth() !== m - 1 || t.getUTCDate() !== d) throw new SajuInputError('invalid_date');
    return { y, m, d };
  }
  if (y < SUPPORTED.minYear || y > SUPPORTED.lunarMaxYear) throw new SajuInputError('out_of_range');
  const cal = new KoreanLunarCalendar();
  if (!cal.setLunarDate(y, m, d, input.leapMonth)) throw new SajuInputError('invalid_lunar_date');
  const s = cal.getSolarCalendar();
  return { y: s.year, m: s.month, d: s.day };
}

/** 주어진 UTC 시각의 연주·월주(절기 기준) */
function yearMonthPillars(utcMs: number): { year: Pillar; month: Pillar; sajuYear: number; termIndex: number; termUtc: number; nearestGapMin: number; jie: number[] } {
  const civil = new Date(utcMs).getUTCFullYear();
  let sajuYear = civil;
  let jie = jieOfSajuYear(sajuYear);
  if (utcMs < jie[0]!) { sajuYear -= 1; jie = jieOfSajuYear(sajuYear); }
  let termIndex = 0;
  for (let i = 0; i < 12; i++) if (utcMs >= jie[i]!) termIndex = i;
  const year = pillarOf(sajuYear - 4);
  const monthStem = ((year.stem % 5) * 2 + 2 + termIndex) % 10;
  const month = { stem: monthStem, branch: (2 + termIndex) % 12 };
  const next = termIndex === 11 ? jieOfSajuYear(sajuYear + 1)[0]! : jie[termIndex + 1]!;
  const nearestGapMin = Math.min(Math.abs(utcMs - jie[termIndex]!), Math.abs(next - utcMs)) / 60000;
  return { year, month, sajuYear, termIndex, termUtc: jie[termIndex]!, nearestGapMin, jie };
}

const dayPillar = (y: number, m: number, d: number): Pillar => pillarOf((jdn(y, m, d) + 49) % 60);

/**
 * 사주 원국과 운의 흐름. asOf(기준일, YYYY-MM-DD)는 세운·월운·일진의 "올해·오늘"을 정한다(주문 시점으로 고정해 재현 가능하게).
 * 지원 범위 밖, 존재하지 않는 시각, 선택되지 않은 중복 시각, 절입 경계는 예외로 알린다(결제 전에 차단).
 */
export function computeSaju(raw: SajuInputRaw, asOf: string): SajuChart {
  const input = SajuInput.parse(raw);
  try { new Intl.DateTimeFormat('en-US', { timeZone: input.timeZone }); } catch { throw new SajuInputError('invalid_timezone'); }
  const s = toSolar(input);
  if (s.y < SUPPORTED.minYear || s.y > SUPPORTED.maxYear) throw new SajuInputError('out_of_range');

  const timeKnown = input.time !== null;
  const [hh, mi] = timeKnown ? (input.time!.split(':').map(Number) as [number, number]) : [12, 0];
  if (hh > 23 || mi > 59) throw new SajuInputError('invalid_date');
  const res = wallTimeToUtc(s.y, s.m, s.d, hh, mi, input.timeZone);
  if (res.kind === 'nonexistent') {
    if (timeKnown) throw new SajuInputError('nonexistent_time');
  }
  const picked = res.kind === 'ok' ? res : res.kind === 'ambiguous' ? res.options[input.fold]! : wallTimeToUtc(s.y, s.m, s.d, 13, 0, input.timeZone) as { utcMs: number; offsetMinutes: number };
  const utcMs = picked.utcMs;
  const ym = yearMonthPillars(utcMs);
  // 시간을 모르면 그날 하루(현지 0시~24시) 안에 절입이 있는지 본다. 있으면 연·월주를 확정할 수 없다.
  const guardMin = timeKnown ? TERM_GUARD_MINUTES : 12 * 60 + TERM_GUARD_MINUTES;
  if (ym.nearestGapMin < guardMin) throw new SajuInputError('term_boundary');

  // 일주: 현지 날짜 기준. 23:00 이후(자시)는 다음 날 일주.
  const late = timeKnown && hh === 23;
  const dd = new Date(Date.UTC(s.y, s.m - 1, s.d + (late ? 1 : 0)));
  const day = dayPillar(dd.getUTCFullYear(), dd.getUTCMonth() + 1, dd.getUTCDate());
  let hour: Pillar | null = null;
  if (timeKnown) {
    const hb = Math.floor(((hh + 1) % 24) / 2);
    hour = { stem: ((day.stem % 5) * 2 + hb) % 10, branch: hb };
  }

  const stems = [ym.year.stem, ym.month.stem, day.stem, ...(hour ? [hour.stem] : [])];
  const branches = [ym.year.branch, ym.month.branch, day.branch, ...(hour ? [hour.branch] : [])];
  const elements: Record<Element, number> = { wood: 0, fire: 0, earth: 0, metal: 0, water: 0 };
  for (const st of stems) elements[stemElement(st)]++;
  for (const b of branches) elements[branchElement(b)]++;
  const yang = stems.filter((x) => x % 2 === 0).length + branches.filter((b) => BRANCH_MAIN[b]! % 2 === 0).length;

  const tg = (st: number) => tenGod(day.stem, st);
  const tgb = (b: number) => tenGod(day.stem, BRANCH_MAIN[b]!);

  // 대운: 양년생 남·음년생 여는 순행, 그 반대는 역행. 시작 나이 = 다음(이전) 절까지의 날수 ÷ 3.
  let daeun: SajuChart['daeun'] = null;
  if (input.sex && timeKnown) {
    const forward = (ym.year.stem % 2 === 0) === (input.sex === 'male');
    const nextTerm = ym.termIndex === 11 ? jieOfSajuYear(ym.sajuYear + 1)[0]! : ym.jie[ym.termIndex + 1]!;
    const days = (forward ? nextTerm - utcMs : utcMs - ym.termUtc) / 86400000;
    const startAge = Math.round((days / 3) * 10) / 10;
    const base = index60(ym.month);
    daeun = {
      forward, startAge,
      pillars: Array.from({ length: 8 }, (_, i) => {
        const p = pillarOf(base + (forward ? 1 : -1) * (i + 1) + 600);
        return { age: Math.round((startAge + i * 10) * 10) / 10, pillar: p, tenGod: tg(p.stem) };
      }),
    };
  }

  const [ay, am, ad] = asOf.split('-').map(Number) as [number, number, number];
  const nowYm = yearMonthPillars(Date.UTC(ay, am - 1, ad, 3)); // 한국 정오 무렵
  const seun = [0, 1].map((k) => { const p = pillarOf(nowYm.sajuYear + k - 4); return { year: nowYm.sajuYear + k, pillar: p, tenGod: tg(p.stem) }; });
  const yStem = pillarOf(nowYm.sajuYear - 4).stem;
  const wolun = JIE.map(([termName], i) => {
    const p = { stem: ((yStem % 5) * 2 + 2 + i) % 10, branch: (2 + i) % 12 };
    return { month: i + 1, termName, pillar: p, tenGod: tg(p.stem) };
  });
  const today = dayPillar(ay, am, ad);

  return {
    engineVersion: SAJU_ENGINE_VERSION,
    policy: {
      yearBoundary: 'ipchun', monthBoundary: 'jeolgi-instant', dayBoundary: 'jasi-23:00-next-day', trueSolarTime: 'not-applied',
      hiddenStems: 'kr-standard', solarLongitude: 'meeus-low-accuracy(±0.01deg)', deltaT: 'espenak-meeus', termGuardMinutes: String(TERM_GUARD_MINUTES),
      timeZoneData: `IANA via runtime (${process.versions.icu ?? 'icu'})`, lunarConversion: 'korean-lunar-calendar@0.4.0',
    },
    solarDate: `${s.y}-${String(s.m).padStart(2, '0')}-${String(s.d).padStart(2, '0')}`,
    utc: timeKnown ? new Date(utcMs).toISOString() : null,
    offsetMinutes: timeKnown ? picked.offsetMinutes : null,
    timeKnown,
    pillars: { year: ym.year, month: ym.month, day, hour },
    monthTerm: { name: JIE[ym.termIndex]![0], utc: new Date(ym.termUtc).toISOString() },
    elements, yinYang: { yang, yin: stems.length + branches.length - yang },
    tenGods: {
      yearStem: tg(ym.year.stem), monthStem: tg(ym.month.stem), hourStem: hour ? tg(hour.stem) : null,
      yearBranch: tgb(ym.year.branch), monthBranch: tgb(ym.month.branch), dayBranch: tgb(day.branch), hourBranch: hour ? tgb(hour.branch) : null,
    },
    hiddenStems: { year: HIDDEN[ym.year.branch]!, month: HIDDEN[ym.month.branch]!, day: HIDDEN[day.branch]!, hour: hour ? HIDDEN[hour.branch]! : null },
    daeun, seun, wolun,
    iljin: { date: asOf, pillar: today, tenGod: tg(today.stem) },
  };
}

/** 결제 전에 입력이 지원되는지 확인한다. 중복 시각은 선택지를 돌려준다. */
export function checkSajuInput(raw: SajuInputRaw): { ok: true } | { ok: false; code: SajuInputError['code'] } {
  try {
    const input = SajuInput.parse(raw);
    if (input.time) {
      const s = toSolar(input);
      const [hh, mi] = input.time.split(':').map(Number) as [number, number];
      const r = wallTimeToUtc(s.y, s.m, s.d, hh, mi, input.timeZone);
      if (r.kind === 'ambiguous' && (raw as { fold?: number }).fold === undefined) return { ok: false, code: 'ambiguous_time' };
    }
    computeSaju(input, '2026-01-01');
    return { ok: true };
  } catch (e) {
    if (e instanceof SajuInputError) return { ok: false, code: e.code };
    return { ok: false, code: 'invalid_date' };
  }
}

// ── 궁합(K-LOVE): 두 원국의 오행·일간·일지 관계로 만든 문화적 조화 점수. 산식은 결과에 함께 싣는다. ──
const STEM_COMBINE = [[0, 5], [1, 6], [2, 7], [3, 8], [4, 9]]; // 천간합 甲己 乙庚 丙辛 丁壬 戊癸
const BRANCH_COMBINE = [[0, 1], [2, 11], [3, 10], [4, 9], [5, 8], [6, 7]]; // 육합
const pairIn = (list: number[][], a: number, b: number) => list.some(([x, y]) => (x === a && y === b) || (x === b && y === a));

export type Harmony = {
  score: number;
  parts: { key: 'base' | 'dayStemCombine' | 'dayStemGenerate' | 'dayStemControl' | 'dayBranchCombine' | 'dayBranchClash' | 'elementsComplement'; points: number }[];
  combined: Record<Element, number>;
  a: { dayStem: number; elements: Record<Element, number> };
  b: { dayStem: number; elements: Record<Element, number> };
};

export function harmony(a: SajuChart, b: SajuChart): Harmony {
  const parts: Harmony['parts'] = [{ key: 'base', points: 60 }];
  const sa = a.pillars.day.stem; const sb = b.pillars.day.stem;
  const rel = (Math.floor(sb / 2) - Math.floor(sa / 2) + 5) % 5;
  if (pairIn(STEM_COMBINE, sa, sb)) parts.push({ key: 'dayStemCombine', points: 12 });
  else if (rel === 1 || rel === 4) parts.push({ key: 'dayStemGenerate', points: 8 });
  else if (rel === 2 || rel === 3) parts.push({ key: 'dayStemControl', points: -4 });
  const ba = a.pillars.day.branch; const bb = b.pillars.day.branch;
  if (pairIn(BRANCH_COMBINE, ba, bb)) parts.push({ key: 'dayBranchCombine', points: 10 });
  if ((ba + 6) % 12 === bb) parts.push({ key: 'dayBranchClash', points: -8 });
  // 한 사람에게 없는 오행을 다른 사람이 채워 주는 만큼 더한다(오행마다 4점, 최대 16점).
  let fill = 0;
  for (const e of ELEMENTS) if ((a.elements[e] === 0 && b.elements[e] > 0) || (b.elements[e] === 0 && a.elements[e] > 0)) fill += 4;
  if (fill) parts.push({ key: 'elementsComplement', points: Math.min(16, fill) });
  const combined = Object.fromEntries(ELEMENTS.map((e) => [e, a.elements[e] + b.elements[e]])) as Record<Element, number>;
  const score = Math.max(0, Math.min(100, parts.reduce((s2, p) => s2 + p.points, 0)));
  return { score, parts, combined, a: { dayStem: sa, elements: a.elements }, b: { dayStem: sb, elements: b.elements } };
}

export { JIE } from './astro';
