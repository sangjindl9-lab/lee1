// 사주 엔진 시험(T07). 엔진 자신의 출력을 정답으로 쓰지 않고 독립 기준과 대조한다:
//  - 절기 시각: 공표된 2023~2025년 값(UTC, 분 단위). 허용 오차 20분.
//  - 일진: 독립 구현인 korean-lunar-calendar 의 간지와 무작위 300일 대조.
//  - 음력 변환: 널리 알려진 날짜(2024 설날, 2023 윤2월 1일).
import KoreanLunarCalendar from 'korean-lunar-calendar';
import { describe, expect, it } from 'vitest';
import { solarTermUtc, wallTimeToUtc } from './astro';
import { BRANCHES_KO, STEMS_KO, SajuInputError, checkSajuInput, computeSaju, harmony, pillarText, tenGod } from './index';

const min = (a: number, iso: string) => Math.abs(a - Date.parse(iso)) / 60000;
const AS_OF = '2026-12-17';
const code = (fn: () => unknown) => { try { fn(); return 'no error'; } catch (e) { return e instanceof SajuInputError ? e.code : String(e); } };

describe('절기 시각 — 공표값과 대조', () => {
  it.each([
    [2024, 0, '2024-03-20T03:06Z'], [2024, 90, '2024-06-20T20:51Z'], [2024, 180, '2024-09-22T12:44Z'], [2024, 270, '2024-12-21T09:21Z'],
    [2023, 315, '2023-02-04T02:43Z'], [2024, 315, '2024-02-04T08:27Z'], [2025, 315, '2025-02-03T14:10Z'],
  ])('%i년 황경 %i° ≈ %s', (y, deg, iso) => { expect(min(solarTermUtc(y, deg), iso)).toBeLessThan(20); });
});

describe('일진 — 독립 구현과 대조', () => {
  it('기준일: 2000-01-01 戊午, 2024-02-10 甲辰', () => {
    expect(pillarText(computeSaju({ date: '2000-01-01', time: '12:00', timeZone: 'Asia/Seoul' }, AS_OF).pillars.day)).toBe('戊午');
    expect(pillarText(computeSaju({ date: '2024-02-10', time: '12:00', timeZone: 'Asia/Seoul' }, AS_OF).pillars.day)).toBe('甲辰');
  });
  it('1900~2049년 무작위 300일의 일주가 korean-lunar-calendar 와 같다', () => {
    let seed = 20261217;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const cal = new KoreanLunarCalendar();
    let checked = 0;
    while (checked < 300) {
      const y = 1900 + Math.floor(rnd() * 150); const m = 1 + Math.floor(rnd() * 12); const d = 1 + Math.floor(rnd() * 28);
      const date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      let chart;
      try { chart = computeSaju({ date, time: '12:00', timeZone: 'Asia/Seoul' }, AS_OF); } catch { continue; } // 절입 경계일은 건너뛴다
      cal.setSolarDate(y, m, d);
      expect(`${STEMS_KO[chart.pillars.day.stem]}${BRANCHES_KO[chart.pillars.day.branch]}일`, date).toBe(cal.getKoreanGapja().day);
      checked++;
    }
  });
});

describe('연주·월주·시주 경계', () => {
  it('입춘 직전/직후(2024-02-04 17:27 KST): 직전은 癸卯년 乙丑월, 직후는 甲辰년 丙寅월', () => {
    const before = computeSaju({ date: '2024-02-04', time: '12:00', timeZone: 'Asia/Seoul' }, AS_OF);
    const after = computeSaju({ date: '2024-02-04', time: '19:00', timeZone: 'Asia/Seoul' }, AS_OF);
    expect([pillarText(before.pillars.year), pillarText(before.pillars.month)]).toEqual(['癸卯', '乙丑']);
    expect([pillarText(after.pillars.year), pillarText(after.pillars.month)]).toEqual(['甲辰', '丙寅']);
    expect(after.monthTerm.name).toBe('입춘');
  });
  it('절입 30분 안쪽은 판매하지 않는다(경계 불확실)', () => {
    expect(code(() => computeSaju({ date: '2024-02-04', time: '17:20', timeZone: 'Asia/Seoul' }, AS_OF))).toBe('term_boundary');
    expect(checkSajuInput({ date: '2024-02-04', time: '17:40', timeZone: 'Asia/Seoul' })).toEqual({ ok: false, code: 'term_boundary' });
  });
  it('시간 모름: 시주·대운 미확정, 절입일이면 연·월주도 확정 불가라 거부', () => {
    const c = computeSaju({ date: '1990-05-15', timeZone: 'Asia/Seoul', sex: 'female' }, AS_OF);
    expect(c.pillars.hour).toBeNull(); expect(c.tenGods.hourStem).toBeNull(); expect(c.daeun).toBeNull(); expect(c.utc).toBeNull();
    expect(code(() => computeSaju({ date: '2024-02-04', timeZone: 'Asia/Seoul' }, AS_OF))).toBe('term_boundary');
  });
  it('자시(23시)는 다음 날 일주, 시지는 子', () => {
    const d1 = computeSaju({ date: '2000-01-01', time: '22:59', timeZone: 'Asia/Seoul' }, AS_OF);
    const d2 = computeSaju({ date: '2000-01-01', time: '23:00', timeZone: 'Asia/Seoul' }, AS_OF);
    expect(pillarText(d1.pillars.day)).toBe('戊午'); expect(pillarText(d2.pillars.day)).toBe('己未');
    expect(pillarText(d2.pillars.hour!)).toBe('甲子'); // 甲己일 甲子시
    expect(pillarText(d1.pillars.hour!)).toBe('癸亥');
  });
  it('해외 출생: 같은 벽시계 시각이라도 시간대에 따라 입춘 전후가 갈린다', () => {
    const seoul = computeSaju({ date: '2024-02-04', time: '05:00', timeZone: 'Asia/Seoul' }, AS_OF);
    const la = computeSaju({ date: '2024-02-04', time: '05:00', timeZone: 'America/Los_Angeles' }, AS_OF);
    expect(pillarText(seoul.pillars.year)).toBe('癸卯'); expect(pillarText(la.pillars.year)).toBe('甲辰');
    expect(la.offsetMinutes).toBe(-480);
  });
});

describe('서머타임·역사적 시간대', () => {
  it('미국 2021: 건너뛴 시각은 거부, 겹친 시각은 선택을 요구', () => {
    expect(wallTimeToUtc(2021, 3, 14, 2, 30, 'America/New_York').kind).toBe('nonexistent');
    expect(code(() => computeSaju({ date: '2021-03-14', time: '02:30', timeZone: 'America/New_York' }, AS_OF))).toBe('nonexistent_time');
    const amb = wallTimeToUtc(2021, 11, 7, 1, 30, 'America/New_York');
    expect(amb.kind).toBe('ambiguous');
    expect(checkSajuInput({ date: '2021-11-07', time: '01:30', timeZone: 'America/New_York' })).toEqual({ ok: false, code: 'ambiguous_time' });
    const a = computeSaju({ date: '2021-11-07', time: '01:30', timeZone: 'America/New_York', fold: 0 }, AS_OF);
    const b = computeSaju({ date: '2021-11-07', time: '01:30', timeZone: 'America/New_York', fold: 1 }, AS_OF);
    expect([a.offsetMinutes, b.offsetMinutes]).toEqual([-240, -300]);
  });
  it('한국 1987~88 서머타임, 1954~61 표준시(UTC+8:30)와 그 시기의 여름 서머타임(+9:30)', () => {
    expect(wallTimeToUtc(1987, 5, 10, 2, 30, 'Asia/Seoul').kind).toBe('nonexistent');
    expect(wallTimeToUtc(1988, 10, 9, 2, 30, 'Asia/Seoul').kind).toBe('ambiguous');
    expect(computeSaju({ date: '1988-07-01', time: '12:00', timeZone: 'Asia/Seoul' }, AS_OF).offsetMinutes).toBe(600);
    expect(computeSaju({ date: '1958-01-15', time: '12:00', timeZone: 'Asia/Seoul' }, AS_OF).offsetMinutes).toBe(510);
    expect(computeSaju({ date: '1958-07-01', time: '12:00', timeZone: 'Asia/Seoul' }, AS_OF).offsetMinutes).toBe(570);
  });
});

describe('음력·윤달·범위', () => {
  it('음력 2024-01-01 = 양력 2024-02-10, 음력 2023 윤2월 1일 = 양력 2023-03-22', () => {
    expect(computeSaju({ calendar: 'lunar', date: '2024-01-01', time: '12:00', timeZone: 'Asia/Seoul' }, AS_OF).solarDate).toBe('2024-02-10');
    expect(computeSaju({ calendar: 'lunar', leapMonth: true, date: '2023-02-01', time: '12:00', timeZone: 'Asia/Seoul' }, AS_OF).solarDate).toBe('2023-03-22');
    expect(computeSaju({ calendar: 'lunar', date: '2023-02-01', time: '12:00', timeZone: 'Asia/Seoul' }, AS_OF).solarDate).toBe('2023-02-20');
  });
  it('없는 날짜·범위 밖·잘못된 시간대는 거부', () => {
    expect(code(() => computeSaju({ date: '2023-02-30', timeZone: 'Asia/Seoul' }, AS_OF))).toBe('invalid_date');
    expect(code(() => computeSaju({ date: '1899-06-01', timeZone: 'Asia/Seoul' }, AS_OF))).toBe('out_of_range');
    expect(code(() => computeSaju({ calendar: 'lunar', date: '2060-01-01', timeZone: 'Asia/Seoul' }, AS_OF))).toBe('out_of_range');
    expect(code(() => computeSaju({ date: '2000-06-01', timeZone: 'Mars/Olympus' }, AS_OF))).toBe('invalid_timezone');
  });
});

describe('십성·오행·대운', () => {
  it('십성 규칙', () => {
    expect([tenGod(0, 0), tenGod(0, 1), tenGod(0, 2), tenGod(0, 3), tenGod(0, 4), tenGod(0, 5), tenGod(0, 6), tenGod(0, 7), tenGod(0, 8), tenGod(0, 9)])
      .toEqual(['bigyeon', 'geopjae', 'siksin', 'sanggwan', 'pyeonjae', 'jeongjae', 'pyeongwan', 'jeonggwan', 'pyeonin', 'jeongin']);
  });
  it('오행 합계는 글자 수(8 또는 6), 대운은 성별·연간으로 방향이 정해지고 10년 간격', () => {
    const c = computeSaju({ date: '1990-05-15', time: '14:30', timeZone: 'Asia/Seoul', sex: 'male' }, AS_OF);
    expect(Object.values(c.elements).reduce((a, b) => a + b, 0)).toBe(8);
    expect(pillarText(c.pillars.year)).toBe('庚午'); // 1990 = 庚午년
    expect(c.daeun!.forward).toBe(true); // 양년생 남 → 순행
    expect(c.daeun!.pillars).toHaveLength(8);
    expect(c.daeun!.pillars[1]!.age - c.daeun!.pillars[0]!.age).toBeCloseTo(10);
    expect(computeSaju({ date: '1990-05-15', time: '14:30', timeZone: 'Asia/Seoul', sex: 'female' }, AS_OF).daeun!.forward).toBe(false);
    expect(c.seun.map((s) => s.year)).toEqual([2026, 2027]);
    expect(pillarText(c.seun[0]!.pillar)).toBe('丙午'); // 2026 = 丙午년
    expect(c.wolun).toHaveLength(12);
    expect(computeSaju({ date: '1990-05-15', time: '14:30', timeZone: 'Asia/Seoul', sex: 'male' }, AS_OF)).toEqual(c); // 결정론
  });
  it('궁합 점수는 0~100, 산식 항목의 합과 같다', () => {
    const a = computeSaju({ date: '1990-05-15', time: '14:30', timeZone: 'Asia/Seoul' }, AS_OF);
    const b = computeSaju({ date: '1992-11-03', time: '08:10', timeZone: 'Europe/Paris' }, AS_OF);
    const h = harmony(a, b);
    expect(h.score).toBe(Math.max(0, Math.min(100, h.parts.reduce((s, p) => s + p.points, 0))));
    expect(harmony(b, a).score).toBe(h.score);
  });
});
