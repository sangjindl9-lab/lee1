/** 대본 생성 — 앱 홍보 대본(내장) + 자유 주제 대본(내장 폴백) + AI 응답 정규화 */
import type { AppRow, AppSnapshotRow } from '../db.ts';
import { seededPick } from '../util.ts';
import type { MediaQuery, Mood, Scene, SceneRole, SceneStat, ShortScript } from './types.ts';

interface AppProfile {
  name: string;
  category: string;
  hook: string[];
  problem: string[];
  solution: string;
  features: string[];
  stats: SceneStat[];
  cta: string;
  thumb: string;
  hashtag: string;
  media: MediaQuery[];
}

/** 이음소프트웨어 앱은 실측 정보를 그대로 쓰고, 그 밖의 앱은 키워드로 일반 대본을 만든다. */
const CURATED: Record<string, AppProfile> = {
  'kr.eumsoft.viewer': {
    name: '이음뷰어',
    category: 'PDF·캐드 뷰어',
    hook: ['도면 열려고\nPC 켰던 적 있나요?', '현장에서 받은 DWG,\n폰에서 안 열리죠?'],
    problem: ['카톡으로 받은 도면을\n보려고 노트북을\n또 꺼냈습니다', 'PDF·DWG·DXF\n포맷마다 앱을\n따로 깔았죠'],
    solution: '이음뷰어 하나면\n바로 열립니다',
    features: ['PDF·DWG·DXF 한 번에', '확대해도 선명한 도면', 'PC 없이 현장에서 확인'],
    stats: [
      { value: '0.5초', label: '파일 열기' },
      { value: '3종', label: '도면 포맷' },
      { value: '무료', label: '설치 비용' },
    ],
    cta: '지금 무료로\n설치하세요',
    thumb: '도면, 폰에서 바로',
    hashtag: 'DWG뷰어',
    media: [
      { en: 'architect blueprint drawing desk', ko: '도면 설계 책상' },
      { en: 'office worker laptop frustrated', ko: '노트북 업무' },
      { en: 'smartphone document viewing hand', ko: '스마트폰 문서' },
      { en: 'engineering plans close up', ko: '설계 도면' },
      { en: 'construction site tablet worker', ko: '현장 작업자' },
      { en: 'hand holding phone blueprint', ko: '폰으로 도면' },
    ],
  },
  'kr.eumsoft.zip': {
    name: '이음ZIP',
    category: '압축 파일 관리',
    hook: ['받은 압축 파일,\n열지 못해 막힌 적?', 'ZIP 하나 때문에\n앱을 또 깔았죠?'],
    problem: ['ZIP·RAR·7Z\n포맷마다 열리는\n앱이 다릅니다', '비밀번호 걸린 압축,\n폰에서는\n열리지도 않죠'],
    solution: '이음ZIP 하나로\n전부 풀립니다',
    features: ['ZIP·RAR·7Z 모두 지원', '비밀번호 압축도 해제', '대용량 파일도 빠르게'],
    stats: [
      { value: '1개', label: '앱으로 정리' },
      { value: '7Z', label: '최신 포맷' },
      { value: '무료', label: '기본 기능' },
    ],
    cta: '지금 무료로\n설치하세요',
    thumb: '압축, 한 번에 풀기',
    hashtag: '압축풀기',
    media: [
      { en: 'files folder computer screen', ko: '파일 폴더' },
      { en: 'person confused laptop screen', ko: '노트북 화면' },
      { en: 'smartphone file management', ko: '스마트폰 파일' },
      { en: 'digital documents archive', ko: '문서 보관' },
      { en: 'hard drive data transfer', ko: '데이터 전송' },
      { en: 'hand tapping phone screen', ko: '폰 화면 터치' },
    ],
  },
  'kr.eumsoft.docs': {
    name: '이음과 문서',
    category: '문서 작성·관리',
    hook: ['회사 양식 문서,\n폰에서 못 고쳤죠?', '한글 문서 수정하려고\n노트북 또 열었나요?'],
    problem: ['문서 하나 고치려고\nPC방을 찾거나\n출근하길 기다렸죠', '보낸 문서가 깨져서\n다시 쓰는 일,\n익숙하시죠'],
    solution: '이음과 문서로\n폰에서 바로',
    features: ['한글 문서 작성·편집', 'PDF로 바로 저장', '양식 서식 그대로 유지'],
    stats: [
      { value: '모바일', label: '문서 편집' },
      { value: 'PDF', label: '즉시 변환' },
      { value: '무료', label: '시작 비용' },
    ],
    cta: '지금 무료로\n설치하세요',
    thumb: '문서, 폰에서 끝내기',
    hashtag: '문서편집',
    media: [
      { en: 'business document signing desk', ko: '문서 작성' },
      { en: 'person working late laptop', ko: '야근 업무' },
      { en: 'mobile office paperwork', ko: '모바일 업무' },
      { en: 'paper documents organized', ko: '종이 문서' },
      { en: 'typing phone document', ko: '폰으로 작성' },
      { en: 'professional finishing work', ko: '업무 마무리' },
    ],
  },
};

const DEFAULT_MEDIA: MediaQuery[] = [
  { en: 'cinematic b-roll city lights', ko: '도시 배경' },
  { en: 'person thinking window light', ko: '생각하는 사람' },
  { en: 'hands writing notebook desk', ko: '노트 정리' },
  { en: 'close up detail texture', ko: '디테일 클로즈업' },
  { en: 'checklist planner flat lay', ko: '체크리스트' },
  { en: 'smiling person walking street', ko: '걷는 사람' },
];

function genericProfile(app: AppRow, keywords: string[], snapshot: AppSnapshotRow | null): AppProfile {
  const name = app.label || snapshot?.title || app.package_id.split('.').pop() || '이음 앱';
  const note = app.notes ?? snapshot?.summary ?? '';
  const category = note.split('—')[0]?.trim() || snapshot?.genre || '모바일 앱';
  const mainKeyword = keywords[0] ?? category;
  const features =
    keywords.length > 0
      ? [
          `${keywords[0]} 바로 실행`,
          keywords[1] ? `${keywords[1]} 지원` : '필요할 때 즉시 실행',
          keywords[2] ? `${keywords[2]}까지 한 번에` : '가볍고 빠른 동작',
        ]
      : [`${category} 한 번에`, '설치 후 바로 사용', '가볍고 빠른 실행'];
  return {
    name,
    category,
    hook: [`${mainKeyword} 때문에\n매번 막혔죠?`, `${mainKeyword},\n아직도 이렇게 하세요?`],
    problem: [`${mainKeyword} 하려고\n앱을 찾아 헤매고\n결국 포기했습니다`, `번거로운 절차 때문에\n할 일이 밀렸죠`],
    solution: `${name} 하나면\n한 번에 끝납니다`,
    features,
    stats: [
      { value: '1분', label: '설치 시간' },
      { value: '무료', label: '이용 요금' },
      { value: '즉시', label: '시작 가능' },
    ],
    cta: '지금 무료로\n설치하세요',
    thumb: `${mainKeyword}, 지금 시작`,
    hashtag: mainKeyword.replace(/\s+/g, ''),
    media: [
      { en: 'smartphone app in hand', ko: `${mainKeyword} 스마트폰` },
      { en: 'person using mobile phone', ko: '휴대폰 사용' },
      { en: 'app interface close up', ko: '앱 화면' },
      { en: 'mobile productivity desk', ko: '모바일 작업' },
      { en: 'convenient daily routine', ko: '일상 편의' },
      { en: 'happy phone user', ko: '앱 사용자' },
    ],
  };
}

export function profileFor(app: AppRow, keywords: string[], snapshot: AppSnapshotRow | null): AppProfile {
  return CURATED[app.package_id] ?? genericProfile(app, keywords, snapshot);
}

/** 말줄임표 없이 단어 경계에서 자르는 짧은 라벨 */
export function shortLabel(text: string, max = 14): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if ([...clean].length <= max) return clean;
  let out = '';
  for (const word of clean.split(' ')) {
    const candidate = out ? `${out} ${word}` : word;
    if ([...candidate].length > max) break;
    out = candidate;
  }
  return out || [...clean].slice(0, max).join('');
}

/** 주제를 줄바꿈으로 나눕니다 (단어 경계, 최대 줄 수 제한) */
export function wrapTopic(text: string, perLine = 12, maxLines = 2): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  const out: string[] = [];
  let line = '';
  for (const word of clean.split(' ')) {
    const candidate = line ? `${line} ${word}` : word;
    if ([...candidate].length > perLine && line) {
      out.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) out.push(line);
  if (out.length <= maxLines) return out.join('\n');
  const head = out.slice(0, maxLines - 1);
  return [...head, out.slice(maxLines - 1).join(' ')].join('\n');
}

export function clipText(text: string, max: number): string {
  return [...text].length <= max ? text : [...text].slice(0, max - 1).join('') + '…';
}

export interface ScriptInput {
  app: AppRow;
  snapshot: AppSnapshotRow | null;
  keywords: string[];
  mood: Mood;
  seed?: string;
}

function mediaAt(list: MediaQuery[], i: number): MediaQuery {
  return list[i % list.length] ?? DEFAULT_MEDIA[0];
}

export function buildShortScript(input: ScriptInput): ShortScript {
  const { app, snapshot, keywords, mood } = input;
  const seed = input.seed ?? `${app.package_id}-${Date.now()}`;
  const profile = profileFor(app, keywords, snapshot);
  const name = profile.name;
  const kw = keywords.filter(Boolean);
  const primary = kw[0] ?? profile.category;
  const warnings: string[] = [];
  if (!snapshot?.icon) warnings.push('스토어 아이콘 정보를 DB에서 찾지 못했습니다. 필요 시 Play에서 직접 내려받습니다.');

  const hookPick = seededPick(profile.hook, `${seed}-hook`);
  const problemPick = seededPick(profile.problem, `${seed}-problem`);
  const [f1, f2, f3] = profile.features;
  const [s1, s2, s3] = profile.stats;

  const scenes: Scene[] = [
    {
      index: 1,
      role: 'hook',
      kicker: `EUM · ${clipText(profile.category, 18)}`,
      headline: hookPick,
      sub: `${name} · 15초 요약`,
      bullets: [],
      stats: [],
      badge: '',
      narration: `${primary}, 아직도 막히시나요?`,
      media: mediaAt(profile.media, 0),
      duration: 0,
    },
    {
      index: 2,
      role: 'problem',
      kicker: 'PROBLEM',
      headline: problemPick,
      sub: '매번 반복되는 이 과정',
      bullets: [],
      stats: [],
      badge: 'BEFORE',
      narration: '파일은 안 열리고, 앱은 따로따로.',
      media: mediaAt(profile.media, 1),
      duration: 0,
    },
    {
      index: 3,
      role: 'solution',
      kicker: 'SOLUTION',
      headline: profile.solution,
      sub: `${name} 하나로 정리 끝`,
      bullets: [f1, f2, f3].filter(Boolean),
      stats: [],
      badge: 'AFTER',
      narration: `${name} 하나면 끝납니다.`,
      media: mediaAt(profile.media, 2),
      duration: 0,
    },
    {
      index: 4,
      role: 'proof',
      kicker: 'WHY EUM',
      headline: '숫자로 보는 이유',
      sub: '',
      bullets: [],
      stats: [s1, s2, s3].filter(Boolean),
      badge: '',
      narration: '설치는 1분, 비용은 무료입니다.',
      media: mediaAt(profile.media, 4),
      duration: 0,
    },
    {
      index: 5,
      role: 'cta',
      kicker: 'DOWNLOAD',
      headline: profile.cta,
      sub: kw.slice(0, 3).join(' · ') || primary,
      bullets: [],
      stats: [],
      badge: 'PLAY STORE',
      narration: '지금 Play 스토어에서 받으세요.',
      media: mediaAt(profile.media, 5),
      duration: 0,
    },
  ];

  const titleCore = seededPick(
    [`${profile.thumb} | ${name}`, `${primary} 이걸로 끝 | ${name}`, `${name} 하나면 충분합니다 | ${primary}`],
    `${seed}-title`,
  );
  const title = clipText(`${titleCore} #Shorts`, 100);

  const tagSet = new Set<string>(['Shorts', '이음소프트웨어', '앱추천', profile.hashtag]);
  for (const term of kw.slice(0, 3)) tagSet.add(term.replace(/\s+/g, ''));
  const hashtags = [...tagSet].filter(Boolean).map((tag) => `#${tag}`);

  const description = [
    `${profile.thumb} — ${name}`,
    '',
    `${name}은(는) ${profile.category} 앱입니다.`,
    `${f1}, ${f2}까지 한 번에 해결하세요.`,
    '',
    `▶ Play 스토어에서 무료로 설치하기`,
    app.store_url,
    '',
    hashtags.join(' '),
  ].join('\n');

  return {
    packageId: app.package_id,
    appName: name,
    brand: name,
    mood,
    scenes,
    title,
    description,
    hashtags,
    keywords: kw.slice(0, 4),
    generator: 'template',
    warnings,
  };
}

/* ------------------------------------------------------------------ */
/* 자유 주제 대본 (키 없이 도는 내장 엔진)                                  */
/* ------------------------------------------------------------------ */

interface TopicTheme {
  match: RegExp;
  media: MediaQuery[];
  tags: string[];
}

/** 주제 → 실사 스톡 검색어. 영어 검색이 훨씬 잘 되기 때문에 장면별 영어 구를 준비합니다. */
const TOPIC_THEMES: TopicTheme[] = [
  {
    match: /여행|관광|휴가|트립|여행지|숙소|호텔/,
    media: [
      { en: 'korea travel landscape sunset', ko: '여행 풍경' },
      { en: 'traveler luggage airport', ko: '여행 짐' },
      { en: 'map route planning travel', ko: '여행 지도' },
      { en: 'camera travel photos hand', ko: '여행 사진' },
      { en: 'travel checklist notebook', ko: '여행 준비물' },
      { en: 'couple walking scenic street', ko: '여행 산책' },
    ],
    tags: ['여행', '국내여행', '여행팁'],
  },
  {
    match: /카페|커피|라떼|디저트|베이킹/,
    media: [
      { en: 'coffee pouring latte art', ko: '라떼 아트' },
      { en: 'messy kitchen counter coffee', ko: '커피 준비' },
      { en: 'barista hands espresso machine', ko: '바리스타' },
      { en: 'cozy cafe interior warm light', ko: '카페 인테리어' },
      { en: 'coffee beans close up texture', ko: '원두' },
      { en: 'person enjoying coffee window', ko: '커피 한 잔' },
    ],
    tags: ['카페', '커피', '홈카페'],
  },
  {
    match: /요리|음식|레시피|맛집|식당|반찬/,
    media: [
      { en: 'korean food close up steam', ko: '한식' },
      { en: 'cutting vegetables kitchen board', ko: '재료 손질' },
      { en: 'cooking pan fire stir fry', ko: '요리 팬' },
      { en: 'plating dish restaurant chef', ko: '플레이팅' },
      { en: 'fresh ingredients market', ko: '신선 재료' },
      { en: 'family eating table happy', ko: '식사' },
    ],
    tags: ['요리', '레시피', '집밥'],
  },
  {
    match: /운동|헬스|다이어트|홈트|러닝|요가/,
    media: [
      { en: 'gym workout weights dark', ko: '헬스장' },
      { en: 'tired person sitting gym', ko: '운동 포기' },
      { en: 'home workout mat stretching', ko: '홈트' },
      { en: 'running shoes street morning', ko: '러닝' },
      { en: 'fitness tracker wrist', ko: '운동 기록' },
      { en: 'stretching outdoor sunrise', ko: '스트레칭' },
    ],
    tags: ['운동', '다이어트', '홈트'],
  },
  {
    match: /돈|재테크|투자|저축|적금|주식|부업/,
    media: [
      { en: 'money savings jar coins', ko: '저축' },
      { en: 'person checking bills worried', ko: '지출 고민' },
      { en: 'budget planner calculator desk', ko: '가계부' },
      { en: 'laptop finance chart screen', ko: '재테크' },
      { en: 'notebook plan checklist money', ko: '계획 노트' },
      { en: 'calm person planning desk', ko: '계획 세우기' },
    ],
    tags: ['재테크', '돈관리', '저축'],
  },
  {
    match: /중고차|자동차|차량|드라이브|세차/,
    media: [
      { en: 'car driving highway sunset', ko: '자동차' },
      { en: 'used car inspection mechanic', ko: '차량 점검' },
      { en: 'car interior dashboard close', ko: '차 실내' },
      { en: 'tire brake check garage', ko: '타이어 점검' },
      { en: 'car documents keys table', ko: '차량 서류' },
      { en: 'happy driver new car', ko: '차 구매' },
    ],
    tags: ['중고차', '자동차', '차량관리'],
  },
  {
    match: /공부|시험|자격증|영어|독서|책/,
    media: [
      { en: 'study desk books lamp night', ko: '공부' },
      { en: 'person stressed studying', ko: '공부 고민' },
      { en: 'notes handwriting close up', ko: '필기' },
      { en: 'library books shelves', ko: '도서관' },
      { en: 'planner schedule checklist', ko: '학습 계획' },
      { en: 'student smiling graduation', ko: '합격' },
    ],
    tags: ['공부', '시험', '자격증'],
  },
  {
    match: /인테리어|집|청소|정리|수납|살림/,
    media: [
      { en: 'cozy home interior sunlight', ko: '집 인테리어' },
      { en: 'messy room clothes pile', ko: '어수선한 방' },
      { en: 'organizing shelf storage boxes', ko: '수납 정리' },
      { en: 'cleaning spray cloth hands', ko: '청소' },
      { en: 'minimal desk organization', ko: '정리된 책상' },
      { en: 'relaxing tidy living room', ko: '정돈된 집' },
    ],
    tags: ['인테리어', '정리', '살림'],
  },
  {
    match: /앱|스마트폰|핸드폰|모바일|ai|챗gpt|프로그램/,
    media: [
      { en: 'smartphone screen app hand', ko: '스마트폰' },
      { en: 'person scrolling phone tired', ko: '폰 보는 사람' },
      { en: 'app interface typing mobile', ko: '앱 화면' },
      { en: 'tech desk laptop phone', ko: '테크 데스크' },
      { en: 'shortcut productivity phone', ko: '생산성' },
      { en: 'smiling person using phone', ko: '앱 사용' },
    ],
    tags: ['앱추천', '스마트폰', '생산성'],
  },
  {
    match: /강아지|고양이|반려|펫|동물/,
    media: [
      { en: 'dog running park happy', ko: '강아지' },
      { en: 'pet mess home cleanup', ko: '반려동물 돌봄' },
      { en: 'cat playing home cozy', ko: '고양이' },
      { en: 'pet grooming hands', ko: '펫 케어' },
      { en: 'pet supplies bowl toys', ko: '펫 용품' },
      { en: 'person hugging dog couch', ko: '반려동물' },
    ],
    tags: ['반려동물', '강아지', '고양이'],
  },
  {
    match: /건강|병원|영양제|수면|피로|스트레스/,
    media: [
      { en: 'healthy morning sunlight window', ko: '건강' },
      { en: 'tired person office stress', ko: '피로' },
      { en: 'water glass vitamins table', ko: '영양제' },
      { en: 'walking park fresh air', ko: '산책' },
      { en: 'sleep bedroom calm night', ko: '수면' },
      { en: 'stretching relaxed smile', ko: '컨디션 회복' },
    ],
    tags: ['건강', '건강관리', '생활습관'],
  },
  {
    match: /사업|창업|회사|업무|마케팅|홍보|매출/,
    media: [
      { en: 'startup team meeting office', ko: '회의' },
      { en: 'business owner thinking window', ko: '사업 고민' },
      { en: 'whiteboard strategy planning', ko: '전략 회의' },
      { en: 'laptop analytics dashboard', ko: '데이터 분석' },
      { en: 'checklist business plan desk', ko: '사업 계획' },
      { en: 'handshake partnership office', ko: '파트너십' },
    ],
    tags: ['사업', '창업', '마케팅'],
  },
  {
    match: /패션|옷|코디|스타일|쇼핑/,
    media: [
      { en: 'street fashion outfit walking', ko: '패션' },
      { en: 'closet clothes choosing', ko: '옷장' },
      { en: 'fabric detail close up', ko: '옷감' },
      { en: 'mirror outfit check', ko: '코디 확인' },
      { en: 'shopping bag street style', ko: '쇼핑' },
      { en: 'confident person portrait', ko: '스타일' },
    ],
    tags: ['패션', '코디', '스타일'],
  },
];

function topicTheme(topic: string): TopicTheme | null {
  const lower = topic.toLowerCase();
  return TOPIC_THEMES.find((theme) => theme.match.test(lower)) ?? null;
}

function englishFallback(topic: string): string {
  const ascii = topic.replace(/[^A-Za-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  return ascii.length >= 3 ? ascii.split(' ').slice(0, 3).join(' ') : 'modern daily lifestyle';
}

export interface TopicScriptInput {
  topic: string;
  mood: Mood;
  sceneCount?: number;
  keywords?: string[];
  seed?: string;
  brand?: string | null;
}

/**
 * 키 없이 도는 주제 대본. hook → 문제 → 핵심(2~3) → 정리 → CTA 구조로
 * 자연스러운 한국어 문장과 씬별 스톡 검색어를 만듭니다.
 */
export function buildTopicScript(input: TopicScriptInput): ShortScript {
  const topic = input.topic.trim();
  const mood = input.mood;
  const seed = input.seed ?? `${topic}-${Date.now()}`;
  const count = Math.min(7, Math.max(5, Math.round(input.sceneCount ?? 6)));
  const theme = topicTheme(topic);
  const mediaList = theme?.media ?? DEFAULT_MEDIA.map((m) => ({ ...m, ko: topic }));
  const english = englishFallback(topic);
  const mediaFor = (i: number): MediaQuery => {
    const base = mediaList[i % mediaList.length] ?? DEFAULT_MEDIA[0];
    if (theme) return base;
    return { en: `${english} ${base.en}`.trim(), ko: base.ko };
  };
  const shortTopic = shortLabel(topic, 12);
  const kickerLabel = shortLabel(topic, 14);
  const topicLines = wrapTopic(topic, 12, 2);

  // 주제가 짧으면 문장형 훅, 길면 주제를 그대로 두 줄로 나눠 어색한 잘림을 막습니다.
  const hookHeadline =
    [...topic].length <= 12
      ? seededPick(
          [`${topic},\n이렇게 하세요`, `${topic}\n고민 끝냅니다`, `${topic}\n핵심만 뽑았습니다`],
          `${seed}-hook`,
        )
      : topicLines;
  const hooks: Scene[] = [
    {
      index: 1,
      role: 'hook',
      kicker: kickerLabel,
      headline: hookHeadline,
      sub: '30초로 정리했습니다',
      bullets: [],
      stats: [],
      badge: '',
      narration: `${topic}. 핵심만 짧게 정리했습니다.`,
      media: mediaFor(0),
      duration: 0,
    },
    {
      index: 2,
      role: 'problem',
      kicker: '이런 적 있죠',
      headline: seededPick(['검색만 하다\n시간 다 갔죠', '정보는 많은데\n뭐가 맞는지\n모르겠죠'], `${seed}-problem`),
      sub: '맞는 정보를 고르는 게 일',
      bullets: [],
      stats: [],
      badge: 'BEFORE',
      narration: '정보는 넘치는데, 뭐가 맞는지 모르겠죠.',
      media: mediaFor(1),
      duration: 0,
    },
  ];

  const points: Scene[] = [
    {
      index: 3,
      role: 'solution',
      kicker: '첫 번째 · 기준',
      headline: '기준을 먼저\n정하세요',
      sub: '무엇이 중요한지 한 줄로',
      bullets: [`${shortTopic}에서 중요한 것`, '가격보다 조건', '내 상황에 맞는지'],
      stats: [],
      badge: 'TIP 1',
      narration: '첫째, 기준을 먼저 정하세요.',
      media: mediaFor(2),
      duration: 0,
    },
    {
      index: 4,
      role: 'insight',
      kicker: '두 번째 · 비교',
      headline: '두 개만\n놓고 보세요',
      sub: '고르는 속도가 달라집니다',
      bullets: ['장점·단점 한 줄씩', '실제 후기 세 개', '내 상황과 견주기'],
      stats: [],
      badge: 'TIP 2',
      narration: '둘째, 딱 두 개만 놓고 비교하세요.',
      media: mediaFor(3),
      duration: 0,
    },
  ];

  const summary: Scene = {
    index: 5,
    role: 'proof',
    kicker: '정리',
    headline: '핵심은\n세 가지입니다',
    sub: '',
    bullets: ['기준 세우기', '두 개 비교', '하루 안에 결정'],
    stats: [
      { value: '1', label: '기준' },
      { value: '2', label: '비교' },
      { value: '3', label: '결정' },
    ],
    badge: 'SUMMARY',
    narration: '기준, 비교, 결정. 이 세 가지면 충분합니다.',
    media: mediaFor(4),
    duration: 0,
  };

  const cta: Scene = {
    index: 6,
    role: 'cta',
    kicker: '저장해 두세요',
    headline: '저장해 두고\n바로 써먹으세요',
    sub: '팔로우하면 더 짧게 정리해 드립니다',
    bullets: [],
    stats: [],
    badge: '저장 · 팔로우',
    narration: '저장해 두고, 필요할 때 꺼내 보세요.',
    media: mediaFor(5),
    duration: 0,
  };

  let scenes = [...hooks, ...points, summary, cta];
  if (count === 5) {
    scenes = [hooks[0], hooks[1], points[0], summary, cta];
  } else if (count === 7) {
    const extra: Scene = {
      index: 5,
      role: 'insight',
      kicker: '세 번째 · 기록',
      headline: '결과를\n한 줄 적어두세요',
      sub: '다음 선택이 빨라집니다',
      bullets: ['좋았던 점 하나', '아쉬웠던 점 하나', '다음에 바꿀 점'],
      stats: [],
      badge: 'TIP 3',
      narration: '셋째, 결과를 한 줄로 적어두세요.',
      media: mediaFor(3),
      duration: 0,
    };
    scenes = [...hooks, points[0], points[1], extra, summary, cta];
  }
  scenes = scenes.map((scene, i) => ({ ...scene, index: i + 1 }));

  const tagBase = (theme?.tags ?? [shortTopic.replace(/\s+/g, '')]).concat(
    (input.keywords ?? []).map((k) => k.replace(/\s+/g, '')).filter(Boolean),
  );
  const tagSet = new Set<string>(['Shorts', '쇼츠', ...tagBase]);
  const hashtags = [...tagSet].filter(Boolean).slice(0, 8).map((tag) => `#${tag}`);

  return {
    packageId: '',
    appName: shortTopic,
    topic,
    brand: input.brand ?? undefined,
    footer: '#Shorts',
    mood,
    scenes,
    title: clipText(`${topic} | 30초 정리 #Shorts`, 100),
    description: [
      `${topic} — 30초로 정리했습니다.`,
      '',
      '기준을 세우고, 두 개만 비교하고, 하루 안에 결정하세요.',
      '',
      hashtags.join(' '),
    ].join('\n'),
    hashtags,
    keywords: [topic, ...(input.keywords ?? [])].slice(0, 6),
    generator: 'template',
    warnings: [],
  };
}

/* ------------------------------------------------------------------ */
/* AI 응답 정규화                                                        */
/* ------------------------------------------------------------------ */

const ROLE_ORDER: SceneRole[] = ['hook', 'problem', 'solution', 'insight', 'proof', 'cta'];

function str(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return clipText(value.replace(/\r/g, '').trim(), max);
}

function lines(text: string, perLine: number, maxLines: number): string {
  const parts = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const part of parts) {
    let current = '';
    for (const word of part.split(/\s+/)) {
      const candidate = current ? `${current} ${word}` : word;
      if ([...candidate].length > perLine && current) {
        out.push(current);
        current = word;
      } else {
        current = candidate;
      }
    }
    if (current) out.push(current);
    if (out.length >= maxLines) break;
  }
  return out.slice(0, maxLines).join('\n');
}

function toStats(value: unknown): SceneStat[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => {
      if (!item || typeof item !== 'object') return null;
      const obj = item as Record<string, unknown>;
      const v = str(obj.value, 10);
      const label = str(obj.label, 12);
      if (!v) return null;
      return { value: v, label };
    })
    .filter((item): item is SceneStat => Boolean(item))
    .slice(0, 3);
}

function toBullets(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => (typeof item === 'string' ? str(item, 24) : ''))
    .filter(Boolean)
    .slice(0, 3);
}

export interface NormalizeBase {
  mood: Mood;
  topic?: string | null;
  appName?: string | null;
  packageId?: string;
  brand?: string | null;
  sceneCount?: number;
  fallbackMedia?: MediaQuery[];
}

/** AI(또는 사용자가 수정한) 대본을 안전한 ShortScript 로 정규화합니다. */
export function normalizeScript(raw: unknown, base: NormalizeBase, generator: ShortScript['generator']): ShortScript | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const rawScenes = Array.isArray(obj.scenes) ? obj.scenes : null;
  if (!rawScenes || rawScenes.length < 3) return null;
  const targetCount = Math.min(7, Math.max(3, Math.round(base.sceneCount ?? rawScenes.length)));
  const picked = rawScenes.slice(0, targetCount);
  const fallbackMedia = base.fallbackMedia ?? DEFAULT_MEDIA;
  const topic = (base.topic ?? '').trim();
  const shortTopic = clipText(topic || (base.appName ?? ''), 16);

  const scenes: Scene[] = picked.map((item, i) => {
    const scene = (item ?? {}) as Record<string, unknown>;
    let role = str(scene.role, 12).toLowerCase() as SceneRole;
    const valid = ROLE_ORDER.includes(role);
    if (!valid) role = i === 0 ? 'hook' : i === picked.length - 1 ? 'cta' : 'insight';
    if (i === 0) role = 'hook';
    if (i === picked.length - 1) role = 'cta';
    const headlineRaw = str(scene.headline, 60) || `${shortTopic}\n이렇게 하세요`;
    const mediaRaw = (scene.media ?? {}) as Record<string, unknown>;
    const baseMedia = fallbackMedia[i % fallbackMedia.length] ?? DEFAULT_MEDIA[0];
    const media: MediaQuery = {
      en: str(mediaRaw.en, 80) || baseMedia.en,
      ko: str(mediaRaw.ko, 40) || baseMedia.ko,
    };
    return {
      index: i + 1,
      role,
      kicker: str(scene.kicker, 20),
      headline: lines(headlineRaw, 14, 3),
      sub: lines(str(scene.sub, 60), 22, 2),
      bullets: toBullets(scene.bullets),
      stats: toStats(scene.stats),
      badge: str(scene.badge, 14),
      narration: str(scene.narration, 80),
      media,
      duration: 0,
    };
  });
  for (const scene of scenes) {
    if (!scene.narration) scene.narration = scene.sub || clipText(scene.headline.replace(/\n/g, ' '), 40);
  }

  const hashtags = Array.isArray(obj.hashtags)
    ? obj.hashtags
        .map((tag) => (typeof tag === 'string' ? tag.trim() : ''))
        .filter((tag) => tag.length > 1)
        .map((tag) => (tag.startsWith('#') ? tag : `#${tag}`))
        .slice(0, 10)
    : [];
  if (!hashtags.includes('#Shorts')) hashtags.unshift('#Shorts');
  const topicTag = (base.topic ?? '').replace(/[^\p{L}\p{N}]+/gu, '');
  if (topicTag && !hashtags.includes(`#${topicTag}`)) hashtags.push(`#${topicTag}`);

  const fallbackTitle = topic ? `${topic} | 30초 정리 #Shorts` : `${base.appName ?? '쇼츠'} #Shorts`;
  const title = str(obj.title, 100) || fallbackTitle;

  return {
    packageId: base.packageId ?? '',
    appName: base.appName || shortTopic || '쇼츠',
    topic: base.topic ?? undefined,
    brand: base.brand ?? undefined,
    footer: base.topic ? '#Shorts' : base.brand ? `${base.brand} · SHORTS` : 'EUM SHORTS',
    mood: base.mood,
    scenes,
    title: title.includes('#Shorts') ? title : clipText(`${title} #Shorts`, 100),
    description: str(obj.description, 1200) || `${topic || base.appName || '쇼츠'}\n\n${hashtags.join(' ')}`,
    hashtags,
    keywords: Array.isArray(obj.keywords) ? obj.keywords.map((k) => String(k)).slice(0, 6) : topic ? [topic] : [],
    generator,
    warnings: [],
  };
}
