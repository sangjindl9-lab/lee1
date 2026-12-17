// K-TRAVEL: 지역·기간·취향으로 하루 단위 일정을 만든다.
// 이동 시간은 직선거리에서 어림한 추정치이고(표시에 "추정"을 붙인다), 영업시간·가격·예약 여부는 확인된 자료가 없어 싣지 않는다.
// 좌표는 대략값이며 장소 자료는 검수 전이다.
import { z } from 'zod';

export const TRAVEL_ENGINE_VERSION = 'ktravel-1.0.0';
export const TAGS = ['history', 'nature', 'food', 'view', 'art', 'market', 'beach', 'walk'] as const;
export type Place = { id: string; city: string; en: string; ko: string; lat: number; lng: number; tags: string[]; minutes: number };

const P = (city: string, rows: string): Place[] => rows.trim().split('\n').map((r) => {
  const [id, en, ko, lat, lng, tags, minutes] = r.split('|').map((x) => x.trim());
  return { id: `${city}.${id}`, city, en: en!, ko: ko!, lat: Number(lat), lng: Number(lng), tags: tags!.split(','), minutes: Number(minutes) };
});

export const CITIES: { id: string; en: string; ko: string; lat: number; lng: number; island?: boolean }[] = [
  { id: 'seoul', en: 'Seoul', ko: '서울', lat: 37.5665, lng: 126.978 }, { id: 'busan', en: 'Busan', ko: '부산', lat: 35.1796, lng: 129.0756 },
  { id: 'jeju', en: 'Jeju', ko: '제주', lat: 33.4996, lng: 126.5312, island: true }, { id: 'gangneung', en: 'Gangneung', ko: '강릉', lat: 37.7519, lng: 128.8761 },
  { id: 'sokcho', en: 'Sokcho', ko: '속초', lat: 38.207, lng: 128.5918 }, { id: 'chuncheon', en: 'Chuncheon', ko: '춘천', lat: 37.8813, lng: 127.7298 },
  { id: 'wonju', en: 'Wonju', ko: '원주', lat: 37.3422, lng: 127.9202 }, { id: 'gyeongju', en: 'Gyeongju', ko: '경주', lat: 35.8562, lng: 129.2247 },
  { id: 'jeonju', en: 'Jeonju', ko: '전주', lat: 35.8242, lng: 127.148 }, { id: 'incheon', en: 'Incheon', ko: '인천', lat: 37.4563, lng: 126.7052 },
  { id: 'daegu', en: 'Daegu', ko: '대구', lat: 35.8714, lng: 128.6014 }, { id: 'yeosu', en: 'Yeosu', ko: '여수', lat: 34.7604, lng: 127.6622 },
];

export const PLACES: Place[] = [
  ...P('seoul', `gyeongbokgung|Gyeongbokgung Palace|경복궁|37.5796|126.977|history,walk|120
bukchon|Bukchon Hanok Village|북촌 한옥마을|37.5826|126.9831|history,walk,view|90
namsan|N Seoul Tower on Namsan|남산서울타워|37.5512|126.9882|view,walk|90
gwangjang|Gwangjang Market|광장시장|37.5701|126.9996|food,market|75
insadong|Insadong|인사동|37.574|126.985|art,walk,market|75
hangang|Yeouido Hangang Park|여의도 한강공원|37.5284|126.9326|nature,walk,view|90`),
  ...P('busan', `haeundae|Haeundae Beach|해운대 해수욕장|35.1587|129.1604|beach,walk|90
gamcheon|Gamcheon Culture Village|감천문화마을|35.0975|129.0106|art,view,walk|100
jagalchi|Jagalchi Fish Market|자갈치시장|35.0967|129.0306|food,market|75
yonggungsa|Haedong Yonggungsa Temple|해동용궁사|35.1883|129.2233|history,view|80
gwangalli|Gwangalli Beach|광안리 해수욕장|35.1532|129.1187|beach,view,food|80`),
  ...P('jeju', `seongsan|Seongsan Ilchulbong|성산일출봉|33.4581|126.9426|nature,view,walk|120
eorimok|Hallasan Eorimok Trail|한라산 어리목 탐방로|33.393|126.495|nature,walk|240
dongmun|Dongmun Market|동문시장|33.5119|126.526|food,market|75
hyeopjae|Hyeopjae Beach|협재 해수욕장|33.394|126.2396|beach,view|90
cheonjiyeon|Cheonjiyeon Falls|천지연폭포|33.2469|126.5544|nature,walk|60`),
  ...P('gangneung', `gyeongpo|Gyeongpo Beach|경포 해변|37.8055|128.908|beach,walk|90
ojukheon|Ojukheon House|오죽헌|37.779|128.878|history,walk|75
anmok|Anmok Coffee Street|안목 커피거리|37.7717|128.9477|food,view,beach|75
jumunjin|Jumunjin Port|주문진항|37.893|128.83|food,market,view|80
jeongdongjin|Jeongdongjin|정동진|37.69|129.034|view,beach,walk|90`),
  ...P('sokcho', `seorak|Seoraksan National Park|설악산 국립공원|38.17|128.488|nature,walk,view|240
jungang|Sokcho Tourist & Fishery Market|속초관광수산시장|38.204|128.59|food,market|75
abai|Abai Village|아바이마을|38.201|128.595|history,food,walk|70
yeonggeumjeong|Yeonggeumjeong Pavilion|영금정|38.212|128.602|view,walk|45
beach|Sokcho Beach|속초 해수욕장|38.19|128.603|beach,walk|75`),
  ...P('chuncheon', `nami|Nami Island|남이섬|37.791|127.5255|nature,walk|180
skywalk|Soyanggang Skywalk|소양강 스카이워크|37.893|127.723|view,walk|45
dakgalbi|Myeongdong Dakgalbi Street|명동 닭갈비 골목|37.88|127.728|food|75
railpark|Gangchon Rail Park|강촌레일파크|37.805|127.634|nature,view|120
soyangdam|Soyang Dam|소양강댐|37.945|127.814|nature,view|80`),
  ...P('wonju', `museumsan|Museum SAN|뮤지엄 산|37.415|127.823|art,nature,walk|150
sogeumsan|Sogeumsan Suspension Bridge|소금산 출렁다리|37.365|127.833|nature,view,walk|150
gamyeong|Gangwon Gamyeong|강원감영|37.348|127.95|history,walk|50
guryongsa|Chiaksan Guryongsa Temple|치악산 구룡사|37.4|128.05|history,nature,walk|120
market|Wonju Jungang Market|원주 중앙시장|37.35|127.951|food,market|70`),
  ...P('gyeongju', `bulguksa|Bulguksa Temple|불국사|35.79|129.332|history,walk|110
seokguram|Seokguram Grotto|석굴암|35.795|129.349|history,view|70
cheomseongdae|Cheomseongdae Observatory|첨성대|35.8347|129.219|history,walk|45
wolji|Donggung Palace and Wolji Pond|동궁과 월지|35.8347|129.2266|history,view,walk|70
daereungwon|Daereungwon Tomb Complex|대릉원|35.838|129.212|history,walk|70
hwangnidan|Hwangnidan-gil|황리단길|35.838|129.21|food,walk,market|80`),
  ...P('jeonju', `hanok|Jeonju Hanok Village|전주 한옥마을|35.815|127.153|history,walk,food|120
gyeonggijeon|Gyeonggijeon Shrine|경기전|35.8153|127.15|history,walk|60
jeondong|Jeondong Cathedral|전동성당|35.8133|127.149|history,art|40
nambu|Nambu Market|남부시장|35.811|127.147|food,market|75
omokdae|Omokdae Pavilion|오목대|35.814|127.156|view,walk,history|45`),
  ...P('incheon', `chinatown|Incheon Chinatown|인천 차이나타운|37.475|126.618|food,history,walk|90
songdo|Songdo Central Park|송도 센트럴파크|37.392|126.639|nature,walk,view|90
wolmido|Wolmido Island|월미도|37.475|126.598|view,walk,food|80
openport|Open Port Area|개항장 거리|37.473|126.622|history,art,walk|80
sinpo|Sinpo International Market|신포국제시장|37.472|126.626|food,market|70`),
  ...P('daegu', `seomun|Seomun Market|서문시장|35.869|128.58|food,market|80
kimgwangseok|Kim Gwang-seok Street|김광석 다시그리기 길|35.86|128.607|art,walk|60
donghwasa|Donghwasa Temple on Palgongsan|팔공산 동화사|35.993|128.704|history,nature,walk|120
apsan|Apsan Observatory|앞산 전망대|35.828|128.58|view,nature,walk|100
dongseongno|Dongseongno|동성로|35.869|128.595|food,walk,market|80`),
  ...P('yeosu', `odongdo|Odongdo Island|오동도|34.744|127.766|nature,walk,view|100
cablecar|Yeosu Maritime Cable Car|여수 해상케이블카|34.738|127.75|view|60
hyangiram|Hyangiram Hermitage|향일암|34.59|127.803|history,view,walk|110
square|Yi Sun-sin Square|이순신광장|34.738|127.736|history,walk,food|60
pocha|Nangman Pocha Street|낭만포차거리|34.739|127.74|food,view|80`),
];

export const DIETS = ['vegetarian', 'vegan', 'halal', 'no_pork', 'no_seafood', 'peanut', 'shellfish', 'gluten'] as const;
export const DIET_KO: Record<(typeof DIETS)[number], { ko: string; roman: string }> = {
  vegetarian: { ko: '저는 채식주의자예요. 고기와 생선을 빼 주세요.', roman: 'Jeoneun chaesikjuuijayeyo. Gogiwa saengseoneul ppae juseyo.' },
  vegan: { ko: '고기, 생선, 달걀, 유제품을 먹지 않아요.', roman: 'Gogi, saengseon, dalgyal, yujepumeul meokji anayo.' },
  halal: { ko: '할랄 음식만 먹어요. 돼지고기와 술이 들어가나요?', roman: 'Hallal eumsingman meogeoyo. Dwaejigogiwa suri deureoganayo?' },
  no_pork: { ko: '돼지고기를 못 먹어요.', roman: 'Dwaejigogireul mot meogeoyo.' },
  no_seafood: { ko: '해산물을 못 먹어요.', roman: 'Haesanmureul mot meogeoyo.' },
  peanut: { ko: '땅콩 알레르기가 있어요. 땅콩이 들어가나요?', roman: 'Ttangkong allereugiga isseoyo. Ttangkongi deureoganayo?' },
  shellfish: { ko: '새우나 게 같은 갑각류 알레르기가 있어요.', roman: 'Saeuna ge gateun gapgangnyu allereugiga isseoyo.' },
  gluten: { ko: '밀가루를 못 먹어요. 밀가루가 들어가나요?', roman: 'Milgarureul mot meogeoyo. Milgaruga deureoganayo?' },
};
export const PHRASES: { key: string; ko: string; roman: string }[] = [
  { key: 'hello', ko: '안녕하세요', roman: 'Annyeonghaseyo' }, { key: 'thanks', ko: '감사합니다', roman: 'Gamsahamnida' },
  { key: 'this', ko: '이거 주세요', roman: 'Igeo juseyo' }, { key: 'howmuch', ko: '얼마예요?', roman: 'Eolmayeyo?' },
  { key: 'notspicy', ko: '안 맵게 해 주세요', roman: 'An maepge hae juseyo' }, { key: 'water', ko: '물 좀 주세요', roman: 'Mul jom juseyo' },
  { key: 'bill', ko: '계산해 주세요', roman: 'Gyesanhae juseyo' }, { key: 'where', ko: '화장실이 어디예요?', roman: 'Hwajangsiri eodiyeyo?' },
  { key: 'station', ko: '지하철역이 어디예요?', roman: 'Jihacheollyeogi eodiyeyo?' }, { key: 'help', ko: '도와주세요', roman: 'Dowajuseyo' },
];

export const TravelInput = z.object({
  days: z.coerce.number().int().min(1).max(7),
  cities: z.array(z.string()).min(1).max(3),
  pace: z.enum(['relaxed', 'standard', 'packed']).default('standard'),
  interests: z.array(z.enum(TAGS)).max(4).optional().default([]),
  party: z.coerce.number().int().min(1).max(12).optional().default(1),
  budget: z.enum(['saver', 'mid', 'comfort']).optional().default('mid'),
  transport: z.enum(['public', 'car']).optional().default('public'),
  diets: z.array(z.enum(DIETS)).optional().default([]),
  from: z.string().trim().max(60).optional().default(''),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional().default(null),
});
export type TravelInput = z.infer<typeof TravelInput>;

const km = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const R = 6371; const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

export type TravelFacts = {
  engineVersion: string; input: TravelInput;
  days: { day: number; city: string; stops: { place: string; minutes: number; legMinutes: number; legKm: number }[]; totalMinutes: number; move: null | { from: string; to: string; km: number; minutes: number; mode: 'rail_or_bus' | 'flight' | 'car' } }[];
  season: 'spring' | 'summer' | 'autumn' | 'winter' | null;
  diets: string[];
};

export function computeTravel(raw: z.input<typeof TravelInput>): TravelFacts {
  const input = TravelInput.parse(raw);
  const cities = input.cities.map((c) => CITIES.find((x) => x.id === c)).filter((c): c is (typeof CITIES)[number] => !!c);
  if (cities.length === 0 || cities.length > input.days) throw new z.ZodError([{ code: 'custom', path: ['cities'], message: 'cities must be known and no more than days', input: input.cities }]);
  const perDay = input.pace === 'relaxed' ? 3 : input.pace === 'standard' ? 4 : 5;
  const speed = input.transport === 'car' ? 30 : 20; // 시내 평균(대기 포함) km/h 어림
  // 날짜를 도시에 고르게 나눈다(앞 도시부터 하루씩 더).
  const base = Math.floor(input.days / cities.length);
  const alloc = cities.map((_, i) => base + (i < input.days % cities.length ? 1 : 0));
  const days: TravelFacts['days'] = [];
  let dayNo = 1;
  cities.forEach((city, ci) => {
    const pool = PLACES.filter((p) => p.city === city.id)
      .map((p) => ({ p, score: p.tags.filter((t) => (input.interests as string[]).includes(t)).length }))
      .sort((a, b) => b.score - a.score || a.p.id.localeCompare(b.p.id)).map((x) => x.p);
    for (let d = 0; d < alloc[ci]!; d++) {
      const chosen = pool.slice(d * perDay, d * perDay + perDay);
      const picks = chosen.length ? chosen : pool.slice(0, Math.min(perDay, pool.length)); // 장소가 모자라면 첫날 묶음을 다시 쓴다
      // 가까운 곳부터 잇는다.
      const order: Place[] = [picks[0]!];
      const rest = picks.slice(1);
      while (rest.length) {
        const last = order[order.length - 1]!;
        rest.sort((a, b) => km(last, a) - km(last, b));
        order.push(rest.shift()!);
      }
      const stops = order.map((p, i) => {
        const legKm = i === 0 ? 0 : Math.round(km(order[i - 1]!, p) * 1.3 * 10) / 10;
        return { place: p.id, minutes: p.minutes, legKm, legMinutes: i === 0 ? 0 : Math.round((legKm / speed) * 60 + 10) };
      });
      let move: TravelFacts['days'][number]['move'] = null;
      if (d === 0 && ci > 0) {
        const prev = cities[ci - 1]!;
        const dist = Math.round(km(prev, city));
        const flight = !!(prev.island || city.island);
        move = { from: prev.id, to: city.id, km: dist, mode: flight ? 'flight' : input.transport === 'car' ? 'car' : 'rail_or_bus',
          minutes: flight ? 70 + 120 : Math.round(((dist * 1.25) / (input.transport === 'car' ? 80 : 110)) * 60 + 40) };
      }
      days.push({ day: dayNo++, city: city.id, stops, totalMinutes: stops.reduce((s, x) => s + x.minutes + x.legMinutes, 0) + (move?.minutes ?? 0), move });
    }
  });
  const month = input.startDate ? Number(input.startDate.slice(5, 7)) : null;
  const season = month === null ? null : month >= 3 && month <= 5 ? 'spring' : month >= 6 && month <= 8 ? 'summer' : month >= 9 && month <= 11 ? 'autumn' : 'winter';
  return { engineVersion: TRAVEL_ENGINE_VERSION, input, days, season, diets: input.diets };
}
