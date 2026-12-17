// 서비스 엔진 등록부: 입력 검증과 결정론적 계산을 서비스 코드로 찾는다.
import { z } from 'zod';
import { KNameInput } from '../kname/index';
import { SajuInput, checkSajuInput, computeSaju, harmony, type Harmony, type SajuChart } from '../saju/index';
import { DreamInput, computeDream, type DreamFacts } from './dream';
import { HistoryInput, QUESTIONS, computeHistory, type HistoryFacts } from './history';
import { TravelInput, computeTravel, type TravelFacts } from './travel';
import type { ServiceCode } from './specs';

export * from './specs';
export * from './dream';
export * from './history';
export * from './travel';

export class ServiceInputError extends Error {
  override name = 'ServiceInputError';
  constructor(public code: string) { super(code); }
}

const none = (v: unknown) => (v === '' || v === 'none' || v === undefined ? null : v);
/** 화면 양식의 값 → 사주 입력 */
function sajuFromForm(f: Record<string, unknown>) {
  return SajuInput.parse({
    calendar: f.calendar ?? 'solar', leapMonth: f.leapMonth === true, date: f.date, time: none(f.time), timeZone: f.timeZone,
    place: f.place ?? '', sex: none(f.sex), name: f.name ?? '', ...(f.fold === 0 || f.fold === 1 ? { fold: f.fold } : {}),
  });
}
function assertSaju(input: z.infer<typeof SajuInput>, rawFold: unknown) {
  const r = checkSajuInput(rawFold === 0 || rawFold === 1 ? input : { ...input, fold: undefined });
  if (!r.ok) throw new ServiceInputError(r.code);
}
const PhotoRef = z.object({ uploadId: z.string().uuid() });
const Point = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]);

/** 서비스 입력을 검증해 저장할 모양으로 만든다. 지원하지 않는 입력은 결제 전에 여기서 막힌다. */
export function parseServiceInput(code: ServiceCode, raw: unknown): Record<string, unknown> {
  const f = (raw ?? {}) as Record<string, unknown>;
  switch (code) {
    case 'kname': return KNameInput.parse(raw);
    case 'ksaju': { const i = sajuFromForm(f); assertSaju(i, f.fold); return i; }
    case 'klove': {
      const me = sajuFromForm(f); assertSaju(me, f.fold);
      const relation = z.enum(['couple', 'spouse', 'friend', 'family', 'coworker']).parse(f.relation);
      const partner = f.partner ? sajuFromForm(f.partner as Record<string, unknown>) : null;
      if (partner) assertSaju(partner, (f.partner as Record<string, unknown>).fold);
      return { relation, me, partner };
    }
    case 'kdream': return DreamInput.parse({ text: f.text, symbols: f.symbols ?? [], mood: none(f.mood), dreamDate: none(f.dreamDate) });
    case 'khistory': {
      const answers = f.answers ?? Object.fromEntries(QUESTIONS.map((q) => [q.id, f[`q_${q.id}`]]));
      const i = HistoryInput.parse({ name: f.name, answers });
      computeHistory(i);
      return i;
    }
    case 'ktravel': { const i = TravelInput.parse({ ...f, startDate: none(f.startDate), party: f.party || 1 }); computeTravel(i); return i; }
    case 'kface': return z.object({ photo: PhotoRef }).parse(f);
    case 'kpalm': return z.object({ hand: z.enum(['left', 'right']), photo: PhotoRef, lines: z.object({ heart: z.array(Point).min(2).max(40), head: z.array(Point).min(2).max(40), life: z.array(Point).min(2).max(40), fate: z.array(Point).max(40).optional().default([]) }) }).parse(f);
    case 'kbeauty': return z.object({ photo: PhotoRef, lines: z.object({ skin: z.array(Point).min(1).max(5), hair: z.array(Point).max(3).optional().default([]), eye: z.array(Point).max(3).optional().default([]) }) }).parse(f);
    case 'kphoto': return z.object({ style: z.enum(['fourcut_hanji', 'fourcut_ink', 'frame_seal']), caption: z.string().trim().max(24).optional().default(''), photos: z.array(PhotoRef).min(1).max(4) }).parse({ ...f, photos: f.photos ?? (f.photo ? [f.photo] : []) });
  }
}

/** 입력이 다 갖춰졌는가(궁합은 상대가 동의하고 입력해야 한다). */
export function inputComplete(code: ServiceCode, input: Record<string, unknown> | null): boolean {
  if (!input) return false;
  if (code === 'klove') return !!input.partner;
  return true;
}

export type ServiceFacts =
  | { code: 'ksaju'; chart: SajuChart }
  | { code: 'klove'; relation: string; harmony: Harmony }
  | { code: 'kdream'; dream: DreamFacts }
  | { code: 'khistory'; history: HistoryFacts }
  | { code: 'ktravel'; travel: TravelFacts };

/** 텍스트 기반 서비스의 결정론적 계산. asOf 는 "오늘"을 주문 시점으로 고정한다. */
export function computeService(code: ServiceCode, input: Record<string, unknown>, asOf: string): ServiceFacts {
  switch (code) {
    case 'ksaju': return { code, chart: computeSaju(input as never, asOf) };
    case 'klove': {
      const i = input as { relation: string; me: never; partner: never };
      return { code, relation: i.relation, harmony: harmony(computeSaju(i.me, asOf), computeSaju(i.partner, asOf)) };
    }
    case 'kdream': return { code, dream: computeDream(input as never) };
    case 'khistory': return { code, history: computeHistory(input as never) };
    case 'ktravel': return { code, travel: computeTravel(input as never) };
    default: throw new ServiceInputError(`unsupported:${code}`);
  }
}
