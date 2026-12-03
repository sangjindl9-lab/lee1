// 주변 사람 시드 — 지역마다 30~60명의 가상 회원을 자연스럽게 채운다.
// 실제 회원이 가입하면 그만큼 가상 회원 수를 줄여, 한 지역의 인원이 목표치(30~60)를 넘지 않게 한다.
export const REGION_MIN = 30;
export const REGION_MAX = 60;

const AGES = ['20대', '30대', '40대', '50대 이상'];
const AGE_W = [[0, 34], [1, 34], [2, 21], [3, 11]];

// 닉네임 앞부분 — 꾸미는 말(형용사형)
const MOD = [
  '조용한', '느긋한', '소소한', '따뜻한', '맑은', '푸른', '작은', '예쁜', '귀여운', '재밌는',
  '심심한', '신나는', '설레는', '그리운', '반가운', '달콤한', '고소한', '가벼운', '느린', '즐거운',
  '엉뚱한', '다정한', '수줍은', '씩씩한', '포근한', '고요한', '산뜻한', '나른한', '명랑한', '차분한',
  '유쾌한', '상냥한', '따사로운', '깔끔한',
];
// 꾸미는 말 + 시간/장소 + 취미로 자연스러운 닉네임을 만든다.
const TIME = ['새벽', '주말', '퇴근', '출근', '동네', '골목', '햇살', '노을', '달빛', '별빛', '구름', '바람', '봄날', '여름밤', '가을비', '겨울', '아침', '저녁', '밤', '오후'];
const HOBBY = ['커피', '책', '영화', '음악', '여행', '요리', '운동', '고양이', '강아지', '자전거', '등산', '낚시', '캠핑', '러닝', '수영', '게임', '사진', '기타', '산책', '빵', '독서', '요가', '필라테스', '테니스', '배드민턴', '볼링', '당구', '드라마', '웹툰', '서핑'];
const B_MOD = ['하루', '일기', '산책러', '고양이', '강아지', '집사', '책벌레', '여행자', '요리사', '러너', '사진가', '커피', '밤', '아침', '오후', '친구'];
const B_TIME = ['산책러', '커피', '한잔', '고양이', '강아지', '집사', '책벌레', '러너', '사진가', '하루', '일기', '친구', '길', '밤', '아침', '오후'];
const B_HOBBY = ['러', '쟁이', '초보', '고수', '러버', '친구', '모임'];

const INTRO_A = ['퇴근 후엔', '주말엔', '요즘은', '아침엔', '밤에는', '쉬는 날엔', '날씨 좋은 날엔', '혼자 있을 때는', '시간 날 때는', '동네에선'];
const INTRO_B = [
  '산책하는 걸 좋아해요', '커피 한잔 하러 다녀요', '집에서 영화 봐요', '빵 만드는 게 취미예요', '맛집 찾아다녀요',
  '운동하고 있어요', '책 읽으며 쉬어요', '사진 찍으러 다녀요', '고양이랑 놀아요', '강아지 산책해요',
  '음악 들으며 걸어요', '동네 친구 만들고 싶어요', '조용히 지내는 편이에요', '맛있는 거 나눠 먹어요', '자전거 타고 다녀요',
  '요리해서 먹는 걸 좋아해요',
];
const INTRO_SOLO = [
  '말수는 적지만 친절해요', '편하게 말 걸어 주세요', '동네 사람들과 수다 떨고 싶어요', '이사 온 지 얼마 안 됐어요',
  '취미가 비슷한 분을 찾아요', '같이 밥 먹을 사람 찾아요', '친절하게 대해 드릴게요', '잘 부탁드립니다',
  '동네 소식 잘 알아요', '같이 운동하실 분 있나요', '맛집 정보 공유해요', '조용한 카페 좋아합니다',
];

const rnd = (n) => Math.floor(Math.random() * n);
const pick = (a) => a[rnd(a.length)];

export function randomTarget() {
  return REGION_MIN + rnd(REGION_MAX - REGION_MIN + 1);
}

// 30~60 사이에서 지역마다 목표 인원을 정한다(한 번 정하면 db 에 남겨 유지).
export function pickAge() {
  const r = rnd(100);
  let acc = 0;
  for (const [i, w] of AGE_W) { acc += w; if (r < acc) return AGES[i]; }
  return AGES[0];
}

// 닉네임 후보를 섞어서 돌려준다. taken 에 있는 닉네임은 건너뛴다.
export function makeNickPool(taken) {
  const seen = new Set();
  const tier = (pairs) => {
    const out = [];
    for (const [a, b] of pairs) {
      if (a === b) continue;
      if (b.startsWith(a) || a.endsWith(b)) continue;
      const nick = a + b;
      if (nick.length < 2 || nick.length > 10) continue;
      if (taken.has(nick) || seen.has(nick)) continue;
      seen.add(nick); out.push(nick);
    }
    for (let i = out.length - 1; i > 0; i--) { const j = rnd(i + 1); [out[i], out[j]] = [out[j], out[i]]; }
    return out;
  };
  const cross = (x, y) => x.flatMap((a) => y.map((b) => [a, b]));
  // 뒤에서부터 꺼내 쓰므로 가장 자연스러운 조합을 맨 뒤에 둔다.
  return [
    ...tier(cross(MOD, HOBBY)),
    ...tier(cross(HOBBY, B_HOBBY)),
    ...tier(cross(TIME, B_TIME)),
    ...tier(cross(MOD, B_MOD)),
  ];
}

export function makePerson(region, nick, now = Date.now()) {
  const gender = Math.random() < 0.5 ? 'F' : 'M';
  const age = pickAge();
  const online = Math.random() < 0.3;
  const r = Math.random();
  const seenAgo = online ? rnd(30) * 1000
    : r < 0.5 ? rnd(3 * 3600e3)
      : r < 0.78 ? rnd(24 * 3600e3)
        : r < 0.93 ? rnd(7 * 86400e3)
          : rnd(30 * 86400e3);
  // 거리: 대부분 3km 안쪽, 나머지는 10km 까지
  const dist = Math.random() < 0.6 ? 150 + rnd(2850) : 3000 + rnd(7000);
  return {
    nick, gender, age, region,
    intro: Math.random() < 0.65 ? pick(INTRO_A) + ' ' + pick(INTRO_B) : pick(INTRO_SOLO),
    dist,
    lastSeen: now - seenAgo,
    onlineUntil: online ? now + (5 + rnd(40)) * 60e3 : 0,
    at: now - (20 + rnd(880)) * 86400e3,
  };
}

// 지역별 토크 한 줄 (가상 회원이 남긴 것처럼)
export const TALK_LINES = [
  '오늘 날씨 좋네요. 다들 산책 가셨나요?',
  '이 근처 조용한 카페 아시는 분',
  '퇴근하고 뭐 드셨어요?',
  '주말에 같이 등산하실 분 계신가요',
  '동네에 새로 생긴 빵집 가 보신 분',
  '요즘 볼만한 영화 추천해 주세요',
  '밤 산책하기 좋은 코스 있을까요',
  '같이 배드민턴 치실 분',
  '맛집 정보 공유해요',
  '이번 주말 날씨 좋다던데',
  '아침에 러닝하시는 분 있나요',
  '동네 사람들과 얘기 나누고 싶어요',
  '커피 한잔 하실 분?',
  '오늘 하루 다들 어떠셨어요',
  '요즘 읽는 책 있으면 알려주세요',
];
export const pickTalk = () => pick(TALK_LINES);
