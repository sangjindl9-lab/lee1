// 서비스별 입력 양식 명세(브라우저에서도 쓰므로 엔진·노드 의존성을 가져오지 않는다).
export const SERVICE_CODES = ['kname', 'ksaju', 'kface', 'kpalm', 'klove', 'kdream', 'kbeauty', 'kphoto', 'khistory', 'ktravel'] as const;
export type ServiceCode = (typeof SERVICE_CODES)[number];

export type Field = {
  name: string;
  type: 'text' | 'textarea' | 'date' | 'time' | 'number' | 'select' | 'radio' | 'chips' | 'toggle' | 'tz' | 'photo' | 'lines';
  required?: boolean;
  options?: readonly string[];
  max?: number; // chips 최대 선택 수, text 최대 길이, number 최댓값
  min?: number;
  showIf?: { field: string; equals: string | boolean };
  hint?: boolean; // 도움말 문구(svc.<code>.h.<name>)가 있는가
};
export type ServiceSpec = { code: ServiceCode; products: readonly string[]; fields: readonly Field[]; freePreview: boolean; partner?: boolean; photos?: number };

const SAJU_FIELDS: Field[] = [
  { name: 'name', type: 'text', max: 60 },
  { name: 'calendar', type: 'radio', options: ['solar', 'lunar'], required: true },
  { name: 'leapMonth', type: 'toggle', showIf: { field: 'calendar', equals: 'lunar' } },
  { name: 'date', type: 'date', required: true, hint: true },
  { name: 'time', type: 'time', hint: true },
  { name: 'timeZone', type: 'tz', required: true, hint: true },
  { name: 'place', type: 'text', max: 80 },
  { name: 'sex', type: 'radio', options: ['none', 'female', 'male'], hint: true },
];

export const SPECS: Record<ServiceCode, ServiceSpec> = {
  kname: { code: 'kname', products: ['kname'], fields: [], freePreview: true },
  ksaju: { code: 'ksaju', products: ['ksaju_basic', 'ksaju_premium'], fields: SAJU_FIELDS, freePreview: true },
  klove: {
    code: 'klove', products: ['klove'], freePreview: false, partner: true,
    fields: [{ name: 'relation', type: 'radio', options: ['couple', 'spouse', 'friend', 'family', 'coworker'], required: true }, ...SAJU_FIELDS.filter((f) => f.name !== 'sex')],
  },
  kdream: {
    code: 'kdream', products: ['kdream'], freePreview: true,
    fields: [
      { name: 'text', type: 'textarea', required: true, max: 4000, hint: true },
      { name: 'symbols', type: 'chips', max: 8, hint: true, options: ['pig', 'dragon', 'tiger', 'snake', 'clear_water', 'muddy_water', 'fire', 'teeth', 'ancestor', 'flying', 'falling', 'money', 'baby', 'wedding', 'mountain', 'sun', 'moon', 'fish', 'magpie', 'house', 'flower', 'rain', 'turtle', 'crane'] },
      { name: 'mood', type: 'radio', options: ['calm', 'joyful', 'anxious', 'strange'] },
      { name: 'dreamDate', type: 'date' },
    ],
  },
  khistory: {
    code: 'khistory', products: ['khistory'], freePreview: true,
    fields: [
      { name: 'name', type: 'text', required: true, max: 60 },
      { name: 'q_morning', type: 'radio', required: true, options: ['read', 'train', 'market', 'sky'] },
      { name: 'q_gift', type: 'radio', required: true, options: ['words', 'hands', 'ears', 'care'] },
      { name: 'q_trouble', type: 'radio', required: true, options: ['plan', 'talk', 'record', 'heal'] },
      { name: 'q_place', type: 'radio', required: true, options: ['library', 'port', 'studio', 'tower'] },
      { name: 'q_praise', type: 'radio', required: true, options: ['fair', 'brave', 'warm', 'deft'] },
      { name: 'q_night', type: 'radio', required: true, options: ['stars', 'song', 'letters', 'ledger'] },
    ],
  },
  ktravel: {
    code: 'ktravel', products: ['ktravel'], freePreview: false,
    fields: [
      { name: 'days', type: 'number', required: true, min: 1, max: 7 },
      { name: 'cities', type: 'chips', required: true, max: 3, hint: true, options: ['seoul', 'busan', 'jeju', 'gangneung', 'sokcho', 'chuncheon', 'wonju', 'gyeongju', 'jeonju', 'incheon', 'daegu', 'yeosu'] },
      { name: 'pace', type: 'radio', options: ['relaxed', 'standard', 'packed'] },
      { name: 'interests', type: 'chips', max: 4, options: ['history', 'nature', 'food', 'view', 'art', 'market', 'beach', 'walk'] },
      { name: 'transport', type: 'radio', options: ['public', 'car'] },
      { name: 'party', type: 'number', min: 1, max: 12 },
      { name: 'budget', type: 'radio', options: ['saver', 'mid', 'comfort'] },
      { name: 'diets', type: 'chips', max: 8, options: ['vegetarian', 'vegan', 'halal', 'no_pork', 'no_seafood', 'peanut', 'shellfish', 'gluten'] },
      { name: 'from', type: 'text', max: 60 },
      { name: 'startDate', type: 'date' },
    ],
  },
  kface: { code: 'kface', products: ['kface'], freePreview: false, photos: 1, fields: [{ name: 'photo', type: 'photo', required: true, hint: true }] },
  kpalm: {
    code: 'kpalm', products: ['kpalm'], freePreview: false, photos: 1,
    fields: [{ name: 'hand', type: 'radio', options: ['left', 'right'], required: true }, { name: 'photo', type: 'photo', required: true, hint: true }, { name: 'lines', type: 'lines', required: true, hint: true }],
  },
  kbeauty: { code: 'kbeauty', products: ['kbeauty'], freePreview: false, photos: 1, fields: [{ name: 'photo', type: 'photo', required: true, hint: true }, { name: 'lines', type: 'lines', required: true, hint: true }] },
  kphoto: {
    code: 'kphoto', products: ['kphoto_5'], freePreview: false, photos: 4,
    fields: [{ name: 'style', type: 'radio', options: ['fourcut_hanji', 'fourcut_ink', 'frame_seal'], required: true }, { name: 'caption', type: 'text', max: 24 }, { name: 'photo', type: 'photo', required: true, hint: true }],
  },
};

export const TIME_ZONES = [
  'Asia/Seoul', 'Asia/Tokyo', 'Asia/Shanghai', 'Asia/Taipei', 'Asia/Hong_Kong', 'Asia/Singapore', 'Asia/Bangkok', 'Asia/Ho_Chi_Minh', 'Asia/Jakarta', 'Asia/Manila',
  'Asia/Kolkata', 'Asia/Dubai', 'Asia/Riyadh', 'Asia/Tehran', 'Asia/Karachi', 'Asia/Dhaka', 'Asia/Almaty', 'Asia/Vladivostok',
  'Europe/London', 'Europe/Paris', 'Europe/Berlin', 'Europe/Madrid', 'Europe/Rome', 'Europe/Amsterdam', 'Europe/Stockholm', 'Europe/Warsaw', 'Europe/Istanbul', 'Europe/Moscow',
  'Africa/Cairo', 'Africa/Lagos', 'Africa/Johannesburg', 'Africa/Nairobi',
  'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'America/Anchorage', 'Pacific/Honolulu', 'America/Toronto', 'America/Vancouver',
  'America/Mexico_City', 'America/Bogota', 'America/Lima', 'America/Sao_Paulo', 'America/Argentina/Buenos_Aires', 'America/Santiago',
  'Australia/Sydney', 'Australia/Perth', 'Pacific/Auckland',
] as const;
