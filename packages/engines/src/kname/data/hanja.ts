// 이름에 쓰는 한자 사전(큐레이션).
// 각 행: 한자 · 이름에서의 음 · 주제(쉼표) · [성별 경향 f|m] · [선호 위치 1|2]
// 모든 행은 verify-dictionary.ts 가 두 개의 독립 자료와 대조한다:
//   1) 음: npm `hanja`(MIT)의 한자→한글 표. 두음법칙에 따른 이름 표기(률→율, 련→연 등)는 규칙으로 허용.
//   2) 뜻: Unicode Unihan kDefinition(Unicode License V3). 정의가 없는 글자는 사전에서 제외.
// 대조를 통과하지 못한 행이 하나라도 있으면 빌드·테스트가 실패한다. 한자를 꾸며내지 않기 위한 장치다.

export const THEMES = [
  'wisdom', 'kindness', 'beauty', 'light', 'nature', 'water', 'sky',
  'strength', 'joy', 'truth', 'prosperity', 'peace', 'art', 'nobility',
] as const;
export type Theme = (typeof THEMES)[number];

export type HanjaEntry = {
  hanja: string;
  reading: string;
  themes: Theme[];
  lean?: 'f' | 'm';
  pos?: 1 | 2;
};

const RAW = `
瑞 서 prosperity,joy
書 서 wisdom,art
舒 서 peace
抒 서 art
徐 서 peace
姸 연 beauty f
然 연 nature,truth
蓮 연 nature,truth f
延 연 prosperity
娟 연 beauty f
緣 연 peace,kindness
淵 연 water,wisdom
智 지 wisdom
志 지 strength,truth
知 지 wisdom
芝 지 nature
祉 지 joy,prosperity
宇 우 sky
佑 우 kindness
祐 우 prosperity,kindness
雨 우 water,nature
友 우 kindness,peace
優 우 nobility,beauty
敏 민 wisdom
旻 민 sky
珉 민 beauty
玟 민 beauty
民 민 kindness
俊 준 nobility,wisdom m
峻 준 strength m
準 준 truth m
浚 준 water m
駿 준 strength m
夏 하 nature,light
河 하 water
荷 하 nature
霞 하 sky,beauty
潤 윤 prosperity,water
允 윤 truth
玧 윤 beauty
胤 윤 nobility
道 도 truth,wisdom
導 도 strength,wisdom
桃 도 nature
賢 현 wisdom,kindness
炫 현 light
顯 현 light,nobility
鉉 현 strength m
弦 현 art
玄 현 wisdom,sky
秀 수 nobility,beauty
洙 수 water
壽 수 prosperity
守 수 strength,kindness
修 수 wisdom,truth
樹 수 nature,strength
琇 수 beauty
雅 아 beauty,nobility f
娥 아 beauty f
芽 아 nature
恩 은 kindness
銀 은 beauty,light
殷 은 prosperity
誾 은 peace,kindness
英 영 nobility,beauty
永 영 peace,prosperity
榮 영 prosperity,nobility
映 영 light
瑛 영 beauty,light
盈 영 prosperity
泳 영 water
眞 진 truth
珍 진 beauty,nobility
進 진 strength
鎭 진 peace,strength
振 진 strength
津 진 water
裕 유 prosperity
柔 유 kindness,peace
瑜 유 beauty
悠 유 peace
有 유 prosperity
維 유 truth,peace
娜 나 beauty f
藝 예 art
睿 예 wisdom
叡 예 wisdom
譽 예 nobility
禮 예 kindness,truth
潾 린 water 2
麟 린 nobility 2
璘 린 beauty,light 2
元 원 nobility
媛 원 beauty f
源 원 water
園 원 nature
圓 원 peace
苑 원 nature
瑗 원 beauty
珠 주 beauty
柱 주 strength
宙 주 sky
奏 주 art
周 주 peace
喜 희 joy
熙 희 light,joy
姬 희 nobility,beauty f
希 희 joy
禧 희 joy,prosperity
曦 희 light
浩 호 water,strength
昊 호 sky
鎬 호 light m
虎 호 strength m
豪 호 strength,nobility m
皓 호 light,truth
湖 호 water
成 성 strength,prosperity
聖 성 nobility,wisdom
星 성 sky,light
誠 성 truth
盛 성 prosperity
晟 성 light
承 승 kindness,truth
勝 승 strength
昇 승 sky,strength
泰 태 peace,strength
太 태 strength
才 재 wisdom
宰 재 nobility
載 재 strength
栽 재 nature
在 재 truth
景 경 nature,light
敬 경 kindness,truth
慶 경 joy
璟 경 beauty,light
京 경 nobility
耕 경 nature
彩 채 art,beauty
采 채 beauty,art
素 소 truth,beauty
昭 소 light
笑 소 joy
韶 소 art,beauty
律 율 art,truth
雪 설 nature,truth
美 미 beauty
渼 미 water,beauty
善 선 kindness,truth
仙 선 nature,nobility
鮮 선 truth,beauty
璿 선 beauty
宣 선 truth
正 정 truth
貞 정 truth,kindness
靜 정 peace
晶 정 light,truth
淨 정 truth
禎 정 prosperity
情 정 kindness
庭 정 nature
汀 정 water
惠 혜 kindness
慧 혜 wisdom
蕙 혜 nature f
仁 인 kindness
寅 인 strength
忍 인 strength,peace
亨 형 prosperity
炯 형 light
衡 형 truth,peace
馨 형 nature,beauty
建 건 strength m
健 건 strength m
乾 건 sky m
赫 혁 light m
革 혁 strength m
勳 훈 nobility m
薰 훈 nature,beauty
訓 훈 wisdom m
煥 환 light
桓 환 strength m
歡 환 joy
基 기 strength
琦 기 beauty
起 기 strength
琪 기 beauty
祺 기 prosperity
彬 빈 beauty,nobility
斌 빈 beauty,nobility
濱 빈 water
世 세 peace
佳 가 beauty
嘉 가 joy,nobility
歌 가 art
多 다 prosperity
茶 다 nature
寶 보 prosperity,beauty
保 보 kindness
輔 보 kindness
東 동 light,nature
桐 동 nature
棟 동 strength
翰 한 wisdom,art
瀚 한 water
溫 온 kindness
安 안 peace
詩 시 art
始 시 strength,nature
施 시 kindness
是 시 truth
時 시 nature
怡 이 joy,peace
伊 이 kindness
理 이 truth,wisdom
利 이 prosperity
謙 겸 kindness,truth
燦 찬 light
璨 찬 light,beauty
讚 찬 joy
贊 찬 kindness
潭 담 water,wisdom
圭 규 nobility
奎 규 sky
珪 규 nobility,beauty
範 범 truth m
碩 석 nobility,strength m
錫 석 prosperity m
奭 석 nobility m
哲 철 wisdom m
喆 철 wisdom m
勇 용 strength m
龍 용 strength,nobility m
容 용 kindness
明 명 light,wisdom
光 광 light
德 덕 kindness,truth
吉 길 prosperity,joy
純 순 truth
淳 순 truth,kindness
玉 옥 beauty
蘭 란 nature,beauty f 2
淑 숙 kindness,truth f 2
花 화 nature,beauty f
和 화 peace
華 화 beauty,prosperity
香 향 nature,beauty f
丹 단 beauty,truth
旦 단 light
端 단 truth
海 해 water
孝 효 kindness
曉 효 light
音 음 art 2
初 초 nature,truth
草 초 nature
玲 영 beauty,art f
琳 림 beauty 2
林 림 nature 2
厚 후 kindness,prosperity
祥 상 prosperity,joy
尙 상 nobility
相 상 kindness
旭 욱 light m
煜 욱 light m
南 남 light,nature
楠 남 nature,strength
完 완 truth
婉 완 beauty,kindness f
`;

export const HANJA: HanjaEntry[] = RAW.trim().split('\n').map((line) => {
  const [hanja, reading, themes, ...rest] = line.trim().split(/\s+/);
  const e: HanjaEntry = { hanja: hanja!, reading: reading!, themes: themes!.split(',') as Theme[] };
  for (const r of rest) {
    if (r === 'f' || r === 'm') e.lean = r;
    if (r === '1' || r === '2') e.pos = Number(r) as 1 | 2;
  }
  return e;
});

export const HANJA_BY_READING: Map<string, HanjaEntry[]> = HANJA.reduce((m, e) => {
  (m.get(e.reading) ?? m.set(e.reading, []).get(e.reading)!).push(e);
  return m;
}, new Map<string, HanjaEntry[]>());

/** 사전 내용이 바뀌면 올린다. 결과에 엔진 버전으로 저장된다. */
export const DICTIONARY_VERSION = '2026.12.1';
