// 실제로 쓰이는 한국 이름(한글)과 성씨. 조합을 임의로 만들지 않고 이 목록 안에서만 고른다(부자연스러운 조합 방지).
// 성별 경향: f | m | n(중립)

const F = `서연 서윤 서현 민서 하은 하윤 윤서 지유 채원 수아 지아 지윤 은서 다은 예은 소율 예린 소윤 시은 채은 윤아 유나 가은 서영
민지 예진 수연 예나 주아 시연 다인 하린 아린 서아 나은 서은 유주 예서 다연 채윤 연서 시아 아윤 나연 혜원 은채 민주 지현 소연
혜인 보은 다현 세아 예지 가윤 하연 은지 세은 주은 나윤 예원 소은 채아 민아 가현 지은 소민 혜진 예주 연주 다윤 서하 하영 채린
서희 태희 수정 은영 지영 미영 은주 현주 혜수 수진 유리 미나 세연 승아 은아 윤지 수지 민영 은정 혜린 예림 유림 화영 선영 가영
주희 진아 선아 연아 수희 소희 은희 정아 지혜 은혜 다혜 예담 이서 단아 초아 초은 해인 효주 효은 효린 시온 하음`;

const M = `민준 서준 도윤 예준 시우 주원 하준 지호 지후 준서 준우 현우 도현 지훈 건우 우진 선우 민재 현준 유준 정우 승우 승현 시윤
준혁 은우 지환 승민 유찬 윤우 민성 준영 시후 진우 재윤 시현 동현 수호 태윤 민규 재원 민우 재민 은찬 윤호 시원 이준 민찬
성민 준호 승준 성현 이안 재현 하율 지한 우빈 태민 지성 예성 민호 태현 지율 민혁 성준 은호 규민 정민 준수 지완 윤재 하진
승원 도훈 재훈 성훈 동훈 상훈 영훈 태훈 경민 동욱 재욱 성욱 현욱 진혁 동혁 상혁 재혁 준기 민기 동건 재석 민석 준석 현석
지석 성호 재호 영호 태호 진호 정호 동호 경호 상우 태우 영재 현수 민수 성수 영수 진수 지용 재용 태용 준용 승훈 영민 태경
도경 은성 범준 석진 남준 태형 호석 찬우 찬영 유겸 하겸 단우`;

const N = `지우 지민 수빈 지원 유진 수민 연우 서우 지안 서진 수현 현서 정원 지수 유빈 은유 하람`;

export type GivenName = { hangul: string; lean: 'f' | 'm' | 'n'; rank: number };

function parse(raw: string, lean: GivenName['lean']): GivenName[] {
  return raw.split(/\s+/).filter(Boolean).map((hangul, i) => ({ hangul, lean, rank: i }));
}
const seen = new Set<string>();
export const GIVEN_NAMES: GivenName[] = [...parse(N, 'n'), ...parse(F, 'f'), ...parse(M, 'm')].filter((n) => {
  if (seen.has(n.hangul)) return false;
  seen.add(n.hangul);
  return true;
});

export type Surname = { hangul: string; hanja: string; rr: string; common: string };

// 성씨: 한글 · 대표 한자 · 로마자(국어의 로마자 표기법) · 관용 표기
const S = `김 金 Gim Kim|이 李 I Lee|박 朴 Bak Park|최 崔 Choe Choi|정 鄭 Jeong Jung|강 姜 Gang Kang|조 趙 Jo Cho|윤 尹 Yun Yoon
장 張 Jang Jang|임 林 Im Lim|한 韓 Han Han|오 吳 O Oh|서 徐 Seo Seo|신 申 Sin Shin|권 權 Gwon Kwon|황 黃 Hwang Hwang
안 安 An Ahn|송 宋 Song Song|류 柳 Ryu Ryu|홍 洪 Hong Hong|전 全 Jeon Jeon|고 高 Go Ko|문 文 Mun Moon|손 孫 Son Son
양 梁 Yang Yang|배 裵 Bae Bae|백 白 Baek Baek|허 許 Heo Heo|남 南 Nam Nam|심 沈 Sim Shim|노 盧 No Roh|하 河 Ha Ha
유 劉 Yu Yoo|구 具 Gu Koo|성 成 Seong Sung|차 車 Cha Cha|주 朱 Ju Joo|우 禹 U Woo|민 閔 Min Min|진 陳 Jin Jin
나 羅 Na Na|지 池 Ji Ji|엄 嚴 Eom Um|채 蔡 Chae Chae|원 元 Won Won|천 千 Cheon Chun|방 方 Bang Bang|공 孔 Gong Kong
현 玄 Hyeon Hyun|함 咸 Ham Ham|변 卞 Byeon Byun|여 呂 Yeo Yeo|추 秋 Chu Choo|도 都 Do Do|소 蘇 So So|석 石 Seok Seok
선 宣 Seon Sun|설 薛 Seol Seol|마 馬 Ma Ma|길 吉 Gil Gil|연 延 Yeon Yeon|표 表 Pyo Pyo|명 明 Myeong Myung|기 奇 Gi Ki
반 潘 Ban Ban|왕 王 Wang Wang|옥 玉 Ok Ok|육 陸 Yuk Yook|맹 孟 Maeng Maeng|모 牟 Mo Mo|탁 卓 Tak Tak|은 殷 Eun Eun`;

export const SURNAMES: Surname[] = S.split(/[|\n]/).map((row) => {
  const [hangul, hanja, rr, common] = row.trim().split(' ');
  return { hangul: hangul!, hanja: hanja!, rr: rr!, common: common! };
});

// 이름 자체 또는 성+이름 안에 아래 낱말이 들어가면 제외한다(비속어·부정적인 뜻의 낱말).
// 예: 변+태현 → "변태", 노+예진 → "노예", 원+수아 → "원수", 강+도윤 → "강도".
export const BLOCKED_SUBSTRINGS = [
  '시발', '씨발', '병신', '지랄', '창녀', '변태', '사기', '자살', '시체', '고자', '방구', '성교', '간음', '강간', '바보', '사망', '음란',
  '추녀', '치매', '변기', '미라', '미숙', '임신', '노예', '마약', '사형', '고문', '전쟁', '망신', '원수', '도난', '도주', '수치', '지옥',
  '성병', '설사', '기아', '유산', '유해', '방화', '신음', '오물', '오수', '구토', '손해', '배신', '백수', '소주', '안주', '고아', '강도',
  '나태', '추하', '허세', '권태', '전범',
];
