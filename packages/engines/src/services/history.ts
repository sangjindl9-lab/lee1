// K-HISTORY: 질문형 체험으로 조선시대의 "나"를 그린다. 역사적 사실(출처 표기)과 가상 이야기를 분리한다.
import { z } from 'zod';

export const HISTORY_ENGINE_VERSION = 'khistory-1.0.0';
type L = { en: string; ko: string };
export type JoseonJob = { id: string; name: L; office: L; fact: L; source: string; review: 'unreviewed'; animal: string; food: string; colors: string[]; penNames: string[] };

const SRC = '경국대전 이전(吏典)·예전(禮典)의 관서 규정과 조선왕조실록 기사. 조문별 원문 대조 전';
const J = (id: string, en: string, ko: string, oEn: string, oKo: string, fEn: string, fKo: string, animal: string, food: string, colors: string, pens: string): JoseonJob =>
  ({ id, name: { en, ko }, office: { en: oEn, ko: oKo }, fact: { en: fEn, ko: fKo }, source: SRC, review: 'unreviewed', animal, food, colors: colors.split(','), penNames: pens.split(',') });

export const JOBS: JoseonJob[] = [
  J('scholar', 'Scholar-official', '선비·문관', 'Hongmungwan (Office of Special Advisers)', '홍문관',
    'Scholar-officials passed the civil service examination and advised the king on texts and policy.', '문관은 과거의 문과에 급제해 경전과 정책에 대해 임금에게 조언했습니다.', 'crane', 'tea', '#F7F3EA,#101827,#39766A', '청운,서암,학산'),
  J('officer', 'Military officer', '무관', 'Byeongjo (Ministry of Military Affairs)', '병조',
    'Military officers were selected through the military examination, which tested archery, horsemanship and tactics.', '무관은 활쏘기·말타기·병법을 시험하는 무과로 선발했습니다.', 'tiger', 'grilled_beef', '#101827,#B33A32,#B79A62', '호암,철산,무경'),
  J('physician', 'Court physician', '의원', 'Naeuiwon (Royal Infirmary)', '내의원',
    'The Royal Infirmary prepared medicine for the royal family; physicians qualified through the technical examination.', '내의원은 왕실의 약을 지었고, 의원은 잡과의 의과로 선발했습니다.', 'deer', 'porridge', '#39766A,#F7F3EA,#B79A62', '인재,송헌,약산'),
  J('painter', 'Court painter', '화원', 'Dohwaseo (Royal Bureau of Painting)', '도화서',
    'Painters of the Royal Bureau of Painting produced royal portraits and records of state ceremonies.', '도화서 화원은 어진과 국가 의례의 기록화를 그렸습니다.', 'magpie', 'rice_cake', '#B33A32,#39766A,#F7F3EA', '송원,묵재,채운'),
  J('interpreter', 'Interpreter', '역관', 'Sayeogwon (Office of Interpreters)', '사역원',
    'The Office of Interpreters trained officials in Chinese, Mongolian, Japanese and Jurchen for diplomacy.', '사역원은 외교를 위해 한어·몽어·왜어·여진어 역관을 길렀습니다.', 'carp', 'noodles', '#39766A,#101827,#B79A62', '해운,역재,통암'),
  J('merchant', 'Merchant', '상인', 'Sijeon (licensed market shops of Hanyang)', '시전',
    'Licensed shops on Jongno supplied the capital, and travelling pedlars linked the markets of the provinces.', '종로의 시전은 도성에 물자를 댔고, 보부상은 지방 장시를 이었습니다.', 'turtle', 'gukbap', '#B79A62,#101827,#F7F3EA', '만석,덕보,유천'),
  J('musician', 'Court musician', '악공', "Jangagwon (Royal Music Institute)", '장악원',
    'The Royal Music Institute performed music and dance for state rites and banquets.', '장악원은 국가 제례와 연향의 음악과 춤을 맡았습니다.', 'phoenix', 'sweets', '#B33A32,#B79A62,#F7F3EA', '금헌,율재,가산'),
  J('cook', 'Royal cook', '숙수', "Saongwon (Office of the Royal Kitchen)", '사옹원',
    'The Office of the Royal Kitchen oversaw the royal table; professional cooks called suksu prepared banquet food.', '사옹원은 임금의 수라를 관장했고, 숙수라 불린 전문 조리사가 잔치 음식을 만들었습니다.', 'carp', 'sinseollo', '#B79A62,#B33A32,#F7F3EA', '미산,정헌,온재'),
  J('astronomer', 'Astronomer', '천문관', 'Gwansanggam (Bureau of Astronomy)', '관상감',
    'The Bureau of Astronomy observed the sky, kept time and compiled the calendar.', '관상감은 하늘을 관측하고 시간을 재고 역서를 만들었습니다.', 'turtle', 'tea', '#101827,#B79A62,#39766A', '성재,관암,월헌'),
  J('historian', 'Court historian', '사관', 'Chunchugwan (Office of State Records)', '춘추관',
    'Court historians recorded daily affairs of state; their drafts became the basis of the Annals of the Joseon Dynasty.', '사관은 나랏일을 날마다 기록했고, 그 사초가 조선왕조실록의 바탕이 되었습니다.', 'crane', 'rice_cake', '#101827,#F7F3EA,#B33A32', '직필,사암,춘헌'),
];

// 여섯 질문, 선택지마다 직업에 점수를 준다.
export const QUESTIONS: { id: string; options: { id: string; jobs: string[] }[] }[] = [
  { id: 'morning', options: [{ id: 'read', jobs: ['scholar', 'historian'] }, { id: 'train', jobs: ['officer'] }, { id: 'market', jobs: ['merchant', 'cook'] }, { id: 'sky', jobs: ['astronomer', 'painter'] }] },
  { id: 'gift', options: [{ id: 'words', jobs: ['interpreter', 'scholar'] }, { id: 'hands', jobs: ['painter', 'cook'] }, { id: 'ears', jobs: ['musician'] }, { id: 'care', jobs: ['physician'] }] },
  { id: 'trouble', options: [{ id: 'plan', jobs: ['officer', 'astronomer'] }, { id: 'talk', jobs: ['interpreter', 'merchant'] }, { id: 'record', jobs: ['historian'] }, { id: 'heal', jobs: ['physician', 'cook'] }] },
  { id: 'place', options: [{ id: 'library', jobs: ['scholar', 'historian'] }, { id: 'port', jobs: ['interpreter', 'merchant'] }, { id: 'studio', jobs: ['painter', 'musician'] }, { id: 'tower', jobs: ['astronomer', 'officer'] }] },
  { id: 'praise', options: [{ id: 'fair', jobs: ['historian', 'scholar'] }, { id: 'brave', jobs: ['officer'] }, { id: 'warm', jobs: ['physician', 'cook'] }, { id: 'deft', jobs: ['painter', 'musician', 'merchant'] }] },
  { id: 'night', options: [{ id: 'stars', jobs: ['astronomer'] }, { id: 'song', jobs: ['musician'] }, { id: 'letters', jobs: ['interpreter', 'scholar'] }, { id: 'ledger', jobs: ['merchant', 'historian'] }] },
];

export const HistoryInput = z.object({
  name: z.string().trim().min(1).max(60),
  answers: z.record(z.string(), z.string()),
});
export type HistoryFacts = { engineVersion: string; name: string; job: string; scores: Record<string, number>; penName: string; animal: string; food: string; colors: string[]; runnerUp: string };

function hash(s: string): number { let h = 2166136261; for (const c of s) { h ^= c.codePointAt(0)!; h = Math.imul(h, 16777619) >>> 0; } return h; }

export function computeHistory(raw: z.input<typeof HistoryInput>): HistoryFacts {
  const input = HistoryInput.parse(raw);
  const scores: Record<string, number> = Object.fromEntries(JOBS.map((j) => [j.id, 0]));
  for (const q of QUESTIONS) {
    const opt = q.options.find((o) => o.id === input.answers[q.id]);
    if (!opt) throw new z.ZodError([{ code: 'custom', path: ['answers', q.id], message: 'required', input: undefined }]);
    for (const j of opt.jobs) scores[j]! += opt.jobs.length === 1 ? 3 : 2;
  }
  const h = hash(input.name.normalize('NFKC').toLowerCase());
  // 동점은 이름에서 얻은 순서로 가른다(같은 입력은 항상 같은 결과).
  const ranked = JOBS.map((j, i) => ({ j, tie: (h >>> (i % 16)) % 97 })).sort((a, b) => scores[b.j.id]! - scores[a.j.id]! || a.tie - b.tie);
  const job = ranked[0]!.j;
  return {
    engineVersion: HISTORY_ENGINE_VERSION, name: input.name, job: job.id, scores, penName: job.penNames[h % job.penNames.length]!,
    animal: job.animal, food: job.food, colors: job.colors, runnerUp: ranked[1]!.j.id,
  };
}
