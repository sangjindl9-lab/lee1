// 절기(태양 황경)와 시간대 계산. 외부 서비스 없이 결정론적으로 계산한다.
// 태양 황경: Meeus "Astronomical Algorithms" 25장 저정밀식(겉보기 황경, 오차 약 0.01° ≒ 시간으로 최대 약 15분).
//   → 절입 시각 ±30분 안의 출생은 "경계 불확실"로 표시하고 결제 전에 차단한다(엔진이 스스로 정답이라 주장하지 않는다).
// ΔT: Espenak·Meeus 다항식(1900~2150).
const RAD = Math.PI / 180;
const norm360 = (x: number) => ((x % 360) + 360) % 360;

export function deltaTSeconds(year: number): number {
  const y = year;
  if (y < 1920) { const t = y - 1900; return -2.79 + 1.494119 * t - 0.0598939 * t ** 2 + 0.0061966 * t ** 3 - 0.000197 * t ** 4; }
  if (y < 1941) { const t = y - 1920; return 21.2 + 0.84493 * t - 0.0761 * t ** 2 + 0.0020936 * t ** 3; }
  if (y < 1961) { const t = y - 1950; return 29.07 + 0.407 * t - t ** 2 / 233 + t ** 3 / 2547; }
  if (y < 1986) { const t = y - 1975; return 45.45 + 1.067 * t - t ** 2 / 260 - t ** 3 / 718; }
  if (y < 2005) { const t = y - 2000; return 63.86 + 0.3345 * t - 0.060374 * t ** 2 + 0.0017275 * t ** 3 + 0.000651814 * t ** 4 + 0.00002373599 * t ** 5; }
  if (y < 2050) { const t = y - 2000; return 62.92 + 0.32217 * t + 0.005589 * t ** 2; }
  return -20 + 32 * ((y - 1820) / 100) ** 2 - 0.5628 * (2150 - y);
}

const jdOfUtcMs = (ms: number) => ms / 86400000 + 2440587.5;
const utcMsOfJd = (jd: number) => (jd - 2440587.5) * 86400000;

/** UTC 시각의 태양 겉보기 황경(도) */
export function sunLongitude(utcMs: number): number {
  const year = new Date(utcMs).getUTCFullYear();
  const T = (jdOfUtcMs(utcMs) + deltaTSeconds(year) / 86400 - 2451545) / 36525;
  const L0 = 280.46646 + 36000.76983 * T + 0.0003032 * T * T;
  const M = (357.52911 + 35999.05029 * T - 0.0001537 * T * T) * RAD;
  const C = (1.914602 - 0.004817 * T - 0.000014 * T * T) * Math.sin(M) + (0.019993 - 0.000101 * T) * Math.sin(2 * M) + 0.000289 * Math.sin(3 * M);
  const omega = (125.04 - 1934.136 * T) * RAD;
  return norm360(L0 + C - 0.00569 - 0.00478 * Math.sin(omega));
}

/** 그 해에 태양 황경이 target 도가 되는 UTC 시각(ms). */
export function solarTermUtc(year: number, targetDeg: number): number {
  // 춘분(0°)을 3월 20일쯤으로 놓고 하루 약 0.9856° 로 어림한 뒤 뉴턴법으로 좁힌다.
  const daysFromEquinox = norm360(targetDeg) / 0.98564736;
  let t = Date.UTC(year, 2, 20, 12) + daysFromEquinox * 86400000;
  if (targetDeg >= 280) t -= 365.2422 * 86400000; // 소한(285°)·입춘(315°)·경칩(345°)은 그 해 1~3월
  for (let i = 0; i < 8; i++) {
    let diff = targetDeg - sunLongitude(t);
    diff = ((diff + 540) % 360) - 180;
    t += (diff / 0.98564736) * 86400000;
    if (Math.abs(diff) < 1e-7) break;
  }
  return Math.round(t);
}

// 월을 가르는 12절(節): 월지 寅(1월)부터. [이름, 황경]
export const JIE: readonly (readonly [string, number])[] = [
  ['입춘', 315], ['경칩', 345], ['청명', 15], ['입하', 45], ['망종', 75], ['소서', 105],
  ['입추', 135], ['백로', 165], ['한로', 195], ['입동', 225], ['대설', 255], ['소한', 285],
];

/** 사주년(입춘~다음 입춘)의 12절 시각. index 0 = 입춘 … 11 = 다음 해 1월의 소한 */
export function jieOfSajuYear(sajuYear: number): number[] {
  return JIE.map(([, deg], i) => solarTermUtc(i === 11 ? sajuYear + 1 : sajuYear, deg));
}

// ── 시간대 ──
const fmtCache = new Map<string, Intl.DateTimeFormat>();
/** 그 UTC 시각에 해당 시간대의 UTC 오프셋(분). 역사적 시간대·서머타임은 런타임의 IANA 자료를 따른다. */
export function tzOffsetMinutes(utcMs: number, timeZone: string): number {
  let f = fmtCache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' });
    fmtCache.set(timeZone, f);
  }
  const p = Object.fromEntries(f.formatToParts(new Date(utcMs)).map((x) => [x.type, Number(x.value)]));
  const asUtc = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
  return Math.round((asUtc - Math.floor(utcMs / 1000) * 1000) / 60000);
}

export type WallResolution =
  | { kind: 'ok'; utcMs: number; offsetMinutes: number }
  | { kind: 'ambiguous'; options: { utcMs: number; offsetMinutes: number }[] } // 서머타임 종료로 같은 시각이 두 번
  | { kind: 'nonexistent' }; // 서머타임 시작으로 건너뛴 시각

/** 현지 벽시계 시각 → UTC. 중복·존재하지 않는 시각을 구분해서 돌려준다. */
export function wallTimeToUtc(y: number, mo: number, d: number, h: number, mi: number, timeZone: string): WallResolution {
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const offsets = new Set([-1, 0, 1].map((k) => tzOffsetMinutes(wall + k * 86400000, timeZone)));
  const hits: { utcMs: number; offsetMinutes: number }[] = [];
  for (const off of offsets) {
    const utc = wall - off * 60000;
    if (tzOffsetMinutes(utc, timeZone) === off) hits.push({ utcMs: utc, offsetMinutes: off });
  }
  hits.sort((a, b) => a.utcMs - b.utcMs);
  if (hits.length === 0) return { kind: 'nonexistent' };
  if (hits.length === 1) return { kind: 'ok', ...hits[0]! };
  return { kind: 'ambiguous', options: hits };
}

/** 그레고리력 날짜의 율리우스 적일(JDN) */
export function jdn(y: number, m: number, d: number): number {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045;
}
export { utcMsOfJd };
