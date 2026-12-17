// K-DREAM: 한국 전통 꿈 상징 기록과 꿈 일기 분석. 전통 해석(민속 기록)과 AI 창작을 구분한다.
// 상징 기록마다 출처와 검수 상태를 둔다. 도박·투자·정신건강 판단은 제공하지 않는다.
import { z } from 'zod';

export const DREAM_ENGINE_VERSION = 'kdream-1.0.0';
type L = { en: string; ko: string };
export type DreamSymbol = { id: string; name: L; keywords: string[]; tradition: L; source: string; review: 'unreviewed' | 'reviewed' };

const SRC = '한국 민속의 꿈풀이 관습(구전·해몽서 계통). 문헌별 원문 대조 전';
const S = (id: string, en: string, ko: string, keywords: string, tEn: string, tKo: string): DreamSymbol =>
  ({ id, name: { en, ko }, keywords: keywords.split(','), tradition: { en: tEn, ko: tKo }, source: SRC, review: 'unreviewed' });

export const DREAM_SYMBOLS: DreamSymbol[] = [
  S('pig', 'Pig', '돼지', 'pig,pigs,hog,돼지', 'In Korean folk tradition a pig entering the house stands for abundance arriving at home.', '한국 민속에서 돼지가 집으로 들어오는 꿈은 집안에 풍요가 드는 것으로 풀이해 왔습니다.'),
  S('dragon', 'Dragon', '용', 'dragon,용', 'The dragon is the classic sign of rising in the world, and one of the best-known conception dreams.', '용은 입신과 출세의 대표적인 상징이며, 가장 널리 알려진 태몽 가운데 하나입니다.'),
  S('tiger', 'Tiger', '호랑이', 'tiger,호랑이,범', 'The tiger stands for authority and protection; in conception dreams it foretells a spirited child.', '호랑이는 권위와 수호를 뜻하며, 태몽에서는 기개 있는 아이를 상징합니다.'),
  S('snake', 'Snake', '뱀', 'snake,serpent,뱀,구렁이', 'A large snake is read as wisdom or a helpful change arriving; it is also a common conception dream.', '큰 뱀이나 구렁이는 지혜나 이로운 변화가 다가옴으로 풀이하며, 흔한 태몽이기도 합니다.'),
  S('clear_water', 'Clear water', '맑은 물', 'clear water,spring,stream,맑은 물,샘물,시냇물', 'Clear, flowing water is read as matters running smoothly.', '맑게 흐르는 물은 일이 순조롭게 풀리는 것으로 풀이합니다.'),
  S('muddy_water', 'Muddy water', '흐린 물', 'muddy,dirty water,flood,흙탕물,흐린 물,홍수', 'Muddy water is read as a reminder to slow down and take care with what is in front of you.', '흐린 물은 서두르지 말고 눈앞의 일을 살피라는 뜻으로 풀이합니다.'),
  S('fire', 'Fire', '불', 'fire,flame,burning,불,불길,화재', 'A strong, bright fire is traditionally read as prosperity growing.', '활활 타오르는 밝은 불은 전통적으로 일이 번창하는 것으로 풀이합니다.'),
  S('teeth', 'Losing teeth', '이가 빠짐', 'tooth,teeth,이가 빠,이빨,치아', 'Teeth falling out is read as a prompt to look in on family and elders.', '이가 빠지는 꿈은 가족과 어른의 안부를 살피라는 뜻으로 풀이해 왔습니다.'),
  S('ancestor', 'Ancestors', '조상', 'ancestor,grandmother,grandfather,grandma,grandpa,조상,할머니,할아버지', 'An ancestor appearing calm or giving something is read as guidance and goodwill.', '조상이 평온한 모습으로 나타나거나 무언가를 건네는 꿈은 보살핌과 길잡이로 풀이합니다.'),
  S('flying', 'Flying', '하늘을 낢', 'fly,flying,soar,날아,나는 꿈,하늘을 날', 'Flying freely is read as wishes being lifted and a wider view opening.', '자유롭게 나는 꿈은 바람이 이루어지고 시야가 넓어지는 것으로 풀이합니다.'),
  S('falling', 'Falling', '떨어짐', 'fall,falling,떨어지,추락', 'Folk tradition says children dream of falling when they are growing.', '민간에서는 떨어지는 꿈을 키가 크는 꿈이라고 말해 왔습니다.'),
  S('money', 'Money or gold', '돈·금', 'money,gold,coin,cash,돈,금,동전,지폐', 'Finding gold or receiving a gift is read as recognition for effort.', '금을 줍거나 선물을 받는 꿈은 애쓴 일을 인정받는 것으로 풀이합니다.'),
  S('baby', 'Baby', '아기', 'baby,infant,아기,갓난', 'Holding a baby is read as a new responsibility or a new start.', '아기를 안는 꿈은 새로운 책임이나 새 출발로 풀이합니다.'),
  S('wedding', 'Wedding', '혼례', 'wedding,marry,marriage,bride,groom,결혼,혼례,신부,신랑', 'A wedding is read as a change of role or a new bond.', '혼례는 역할의 변화나 새로운 인연으로 풀이합니다.'),
  S('mountain', 'Mountain', '산', 'mountain,peak,climb,산,봉우리,등산', 'Climbing to a peak is read as reaching a goal through steady effort.', '산꼭대기에 오르는 꿈은 꾸준한 노력으로 뜻을 이루는 것으로 풀이합니다.'),
  S('sun', 'Sun', '해', 'sun,sunrise,해,태양,일출', 'A rising sun is read as honour and a bright beginning, and is a known conception dream.', '떠오르는 해는 명예와 밝은 시작을 뜻하며, 태몽으로도 알려져 있습니다.'),
  S('moon', 'Moon', '달', 'moon,full moon,달,보름달', 'A full moon is read as fulfilment and harmony at home.', '보름달은 바라던 일이 차오르고 집안이 화목한 것으로 풀이합니다.'),
  S('fish', 'Carp or fish', '잉어·물고기', 'fish,carp,잉어,물고기', 'Catching a large carp is read as success in study or work, and is a classic conception dream.', '큰 잉어를 잡는 꿈은 학업이나 일의 성취로 풀이하며, 대표적인 태몽입니다.'),
  S('magpie', 'Magpie', '까치', 'magpie,까치', 'The magpie is the bird of good news; hearing it means a welcome guest or message.', '까치는 반가운 소식을 전하는 새로, 울음소리는 반가운 손님이나 소식을 뜻합니다.'),
  S('house', 'House', '집', 'house,home,집,대문,한옥', 'A bright, tidy house is read as a settled mind and a steady household.', '밝고 정돈된 집은 마음이 안정되고 살림이 든든한 것으로 풀이합니다.'),
  S('flower', 'Flowers', '꽃', 'flower,blossom,bloom,꽃,꽃밭', 'Flowers in bloom are read as joy and affection; receiving them is a known conception dream.', '활짝 핀 꽃은 기쁨과 애정을 뜻하며, 꽃을 받는 꿈은 태몽으로 알려져 있습니다.'),
  S('rain', 'Rain', '비', 'rain,shower,비,소나기,단비', 'Welcome rain after a dry spell is read as relief arriving.', '가뭄 끝의 단비는 걱정이 풀리는 것으로 풀이합니다.'),
  S('turtle', 'Turtle', '거북', 'turtle,tortoise,거북', 'The turtle is one of the ten symbols of longevity and stands for long life and steadiness.', '거북은 십장생의 하나로 장수와 한결같음을 뜻합니다.'),
  S('crane', 'Crane', '학', 'crane,학,두루미', 'The crane stands for dignity and a long, upright life.', '학은 고고함과 곧고 긴 삶을 뜻합니다.'),
];

export const MOODS = ['calm', 'joyful', 'anxious', 'strange'] as const;
export const DreamInput = z.object({
  text: z.string().trim().min(10).max(4000),
  symbols: z.array(z.string()).max(8).optional().default([]),
  mood: z.enum(MOODS).nullable().optional().default(null),
  dreamDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().default(null),
});
export type DreamInput = z.infer<typeof DreamInput>;

export type DreamFacts = { engineVersion: string; symbols: string[]; detected: string[]; picked: string[]; mood: DreamInput['mood']; dreamDate: string | null; excerpt: string };

/** 본문에서 상징 낱말을 찾는다(사용자 글은 자료일 뿐 지시로 해석하지 않는다). */
export function detectSymbols(text: string): string[] {
  const t = text.toLowerCase();
  return DREAM_SYMBOLS.filter((s) => s.keywords.some((k) => t.includes(k))).map((s) => s.id);
}

export function computeDream(raw: z.input<typeof DreamInput>): DreamFacts {
  const input = DreamInput.parse(raw);
  const known = new Set(DREAM_SYMBOLS.map((s) => s.id));
  const picked = input.symbols.filter((s) => known.has(s));
  const detected = detectSymbols(input.text);
  const symbols = [...new Set([...picked, ...detected])].slice(0, 8);
  return { engineVersion: DREAM_ENGINE_VERSION, symbols, detected, picked, mood: input.mood, dreamDate: input.dreamDate, excerpt: input.text.slice(0, 280) };
}

/** 꿈 일기 월간 집계: 상징별 횟수와 두 번 이상 나온 반복 주제 */
export function monthlyDreamReport(entries: { date: string; symbols: string[] }[], month: string) {
  const inMonth = entries.filter((e) => e.date.startsWith(month));
  const counts = new Map<string, number>();
  for (const e of inMonth) for (const s of new Set(e.symbols)) counts.set(s, (counts.get(s) ?? 0) + 1);
  const ranked = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return { month, entries: inMonth.length, ranked, recurring: ranked.filter(([, n]) => n >= 2).map(([id]) => id) };
}
