// 홈의 '생성 예시'. 가상의 상품으로 미리 짜 둔 상세페이지이며, 사진 자리는 직접 그린 그림(SVG)이다.
import { uid, thumbOf } from './store.js'
import { buildPage, makeTheme } from './builders.js'

const svg = (body, w = 900, h = 1100) => 'data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${body}</svg>`)
const floor = (a, b, y = 760) => `<defs><linearGradient id="bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="900" height="1100" fill="url(#bg)"/><rect y="${y}" width="900" height="${1100 - y}" fill="#000" opacity=".06"/>`
const shadow = (cx, cy, rx) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${rx * 0.14}" fill="#000" opacity=".16"/>`
const jar = (x, y, s, body, cap, label) => `<g transform="translate(${x} ${y}) scale(${s})">${shadow(0, 322, 150)}<rect x="-120" y="-40" width="240" height="360" rx="34" fill="${body}"/><rect x="-120" y="-40" width="70" height="360" rx="34" fill="#fff" opacity=".14"/><rect x="-96" y="-110" width="192" height="84" rx="14" fill="${cap}"/><rect x="-96" y="-110" width="192" height="18" rx="9" fill="#fff" opacity=".18"/><rect x="-84" y="70" width="168" height="150" rx="10" fill="${label}"/><rect x="-60" y="100" width="120" height="12" rx="6" fill="${body}" opacity=".8"/><rect x="-60" y="126" width="84" height="8" rx="4" fill="${body}" opacity=".45"/><rect x="-60" y="146" width="100" height="8" rx="4" fill="${body}" opacity=".45"/></g>`
const cup = (x, y, s, c, tea) => `<g transform="translate(${x} ${y}) scale(${s})">${shadow(0, 96, 150)}<path d="M-110 -60h220l-22 150a16 16 0 0 1-16 14h-144a16 16 0 0 1-16-14z" fill="${c}"/><ellipse cx="0" cy="-60" rx="110" ry="22" fill="${tea}"/><ellipse cx="0" cy="-60" rx="110" ry="22" fill="none" stroke="${c}" stroke-width="10"/><path d="M110 -30c60 0 60 80 8 84" fill="none" stroke="${c}" stroke-width="18" stroke-linecap="round"/><path d="M-30 -130c-20-30 20-40 0-72M20 -128c-20-30 20-40 0-72" fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" opacity=".7"/></g>`
const tumbler = (x, y, s, body, lid) => `<g transform="translate(${x} ${y}) scale(${s})">${shadow(0, 382, 130)}<path d="M-100 -200h200l-22 560a22 22 0 0 1-22 20h-112a22 22 0 0 1-22-20z" fill="${body}"/><path d="M-100 -200h56l-14 580h-20a22 22 0 0 1-22-20z" fill="#fff" opacity=".16"/><rect x="-112" y="-250" width="224" height="62" rx="16" fill="${lid}"/><rect x="-40" y="-276" width="80" height="34" rx="10" fill="${lid}"/><rect x="-50" y="40" width="100" height="10" rx="5" fill="#fff" opacity=".5"/></g>`
const cream = (x, y, s, body, cap) => `<g transform="translate(${x} ${y}) scale(${s})">${shadow(0, 150, 190)}<rect x="-170" y="-40" width="340" height="190" rx="30" fill="${body}"/><rect x="-170" y="-40" width="90" height="190" rx="30" fill="#fff" opacity=".35"/><rect x="-180" y="-120" width="360" height="96" rx="22" fill="${cap}"/><rect x="-180" y="-120" width="360" height="20" rx="10" fill="#fff" opacity=".25"/><rect x="-70" y="30" width="140" height="10" rx="5" fill="${cap}" opacity=".7"/><rect x="-44" y="54" width="88" height="7" rx="3.5" fill="${cap}" opacity=".4"/></g>`
const leaf = (x, y, r, c, rot = 0) => `<path transform="translate(${x} ${y}) rotate(${rot})" d="M0 0c${r * 0.9} ${-r * 0.5} ${r * 1.5} ${-r * 0.1} ${r * 2} ${r * 0.2}c${-r * 0.5} ${r * 0.6} ${-r * 1.3} ${r * 0.6} ${-r * 2} ${-r * 0.2}z" fill="${c}"/>`
const blob = (x, y, r, c, o = 1) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}" opacity="${o}"/>`

const SAMPLES_RAW = [
  { key: 'ginger', tag: '식품', name: '달이지 않은 햇생강청', product: { name: '햇생강청 500g', oneLine: '국산 햇생강으로 만든 무가당 생강청', category: '식품 > 차·음료', features: ['무가당', '국산 햇생강', '저온 숙성'], target: '단맛을 줄이고 싶은 분', mood: '따뜻한 부엌', price: '' },
    theme: { c1: '#1f5f4a', c2: '#e9f1ec', c3: '#e0a53a', bg: '#ffffff', ink: '#16201c', sub: '#55625c', font: 'serif', r: 20 },
    art: [
      floor('#f3ecdf', '#e6d9c3') + leaf(120, 300, 70, '#b7c9a8', -20) + leaf(700, 220, 60, '#c9d6bb', 30) + jar(450, 520, 1.35, '#c17a1f', '#2f3a33', '#fbf6ea'),
      floor('#efe6d6', '#dfcfb4', 700) + jar(300, 470, 0.95, '#c17a1f', '#2f3a33', '#fbf6ea') + cup(620, 700, 1.05, '#fbf6ea', '#c98a2c'),
      floor('#e9f1ec', '#d3e2d8', 720) + cup(450, 640, 1.6, '#ffffff', '#d39a3a') + leaf(140, 900, 60, '#1f5f4a', 10),
      floor('#f6efe2', '#ead9bd', 780) + blob(250, 760, 90, '#d6a758') + blob(390, 800, 70, '#c9954a') + blob(560, 770, 100, '#dcb06a') + jar(660, 420, 0.8, '#c17a1f', '#2f3a33', '#fbf6ea'),
    ],
    specs: [
      { type: 'hero', variant: 1, content: { eyebrow: '국산 햇생강 100%', title: '달이지 않고\n그대로 담은 생강청', sub: '설탕 없이, 햇생강의 알싸함만 남겼습니다', badges: ['무가당', '국산 햇생강', '500g'] } },
      { type: 'hook', variant: 1, content: { title: '이런 고민\n있으셨나요', items: ['시판 생강청은 너무 달아서 손이 안 가요', '생강을 직접 손질하기는 번거로워요', '아침마다 따뜻한 차 한 잔이 필요해요'] } },
      { type: 'points', variant: 0, content: { eyebrow: 'POINT', title: '세 가지가\n다릅니다', items: [{ title: '무가당', body: '설탕과 감미료를 넣지 않았습니다', icon: 'Leaf' }, { title: '국산 햇생강', body: '그해 수확한 생강만 씁니다', icon: 'Sun' }, { title: '저온 숙성', body: '끓이지 않고 천천히 숙성합니다', icon: 'Clock' }, { title: '한 스푼이면 끝', body: '물만 부으면 생강차가 됩니다', icon: 'Droplets' }] } },
      { type: 'feature', variant: 0, content: { title: '따뜻한 물에\n한 스푼이면 충분합니다', body: '끓이거나 우릴 필요가 없습니다. 컵에 한 스푼 넣고 따뜻한 물을 부으면 진한 생강 향이 올라옵니다', bullets: ['물 200ml에 한 스푼', '우유에 타면 생강라테'] } },
      { type: 'stats', variant: 0, content: { title: '숫자로 보는 햇생강청', items: [{ value: 500, unit: 'g', label: '넉넉한 용량' }, { value: 0, unit: 'g', label: '첨가 설탕' }, { value: 100, unit: '%', label: '국산 생강' }] } },
      { type: 'feature', variant: 1, content: { title: '요리에도\n잘 어울립니다', body: '고기 양념, 샐러드 드레싱, 생선 조림에 한 스푼. 생강을 다질 필요가 없습니다' } },
      { type: 'compare', content: { title: '일반 생강청과 비교', ours: '햇생강청', theirs: '일반 생강청', rows: [{ label: '당류', ours: '넣지 않음', theirs: '설탕 절임' }, { label: '원료', ours: '국산 햇생강', theirs: '수입 혼합' }, { label: '제조', ours: '저온 숙성', theirs: '가열 농축' }] } },
      { type: 'banner', content: { text: '달이지 않은 햇생강청' } },
      { type: 'steps', variant: 0, content: { title: '이렇게 드세요', items: [{ title: '한 스푼 뜨기', body: '물기 없는 스푼으로 떠 주세요' }, { title: '따뜻한 물 붓기', body: '200ml 정도가 알맞습니다' }, { title: '저어서 마시기', body: '기호에 따라 꿀을 더해도 좋습니다' }] } },
      { type: 'recommend', variant: 0, content: { title: '이런 분께\n권합니다', items: ['단맛을 줄이고 싶은 분', '아침 차를 즐기는 분', '부모님 선물을 찾는 분'] } },
      { type: 'faq', content: { items: [{ q: '보관은 어떻게 하나요', a: '개봉 전에는 서늘한 곳에, 개봉 후에는 냉장 보관해 주세요' }, { q: '아이가 먹어도 되나요', a: '매운맛이 있어 물을 넉넉히 타서 드시기를 권합니다' }] } },
      { type: 'cta', variant: 0, content: { title: '오늘 아침부터\n따뜻하게', sub: '햇생강청 500g', button: '지금 구매하기' } },
    ] },
  { key: 'tumbler', tag: '생활용품', name: '하루 종일 차가운 텀블러', product: { name: '올데이 텀블러 600ml', oneLine: '이중 진공 스테인리스 텀블러', category: '생활 > 텀블러', features: ['이중 진공', '새지 않는 뚜껑', '차량 컵홀더 규격'], target: '출퇴근길에 커피를 들고 다니는 분', mood: '단정하고 또렷한', price: '' },
    theme: { c1: '#1d4ed8', c2: '#eef3fb', c3: '#f59e0b', bg: '#ffffff', ink: '#0f172a', sub: '#4b5565', font: 'gothic', r: 16 },
    art: [
      floor('#e8eef8', '#cfdcf0') + tumbler(450, 520, 1.25, '#1e3a8a', '#0f172a'),
      floor('#f1f5f9', '#dbe4ee', 720) + tumbler(300, 500, 0.9, '#1e3a8a', '#0f172a') + tumbler(520, 520, 0.9, '#e2e8f0', '#475569') + tumbler(720, 540, 0.9, '#b45309', '#1c1917'),
      floor('#0f172a', '#1e293b', 800) + tumbler(450, 520, 1.2, '#e2e8f0', '#94a3b8') + blob(720, 250, 26, '#93c5fd', 0.6) + blob(180, 380, 18, '#93c5fd', 0.5) + blob(660, 640, 14, '#93c5fd', 0.5),
      floor('#eef3fb', '#d6e2f3', 740) + cup(620, 760, 0.9, '#ffffff', '#6b4423') + tumbler(320, 480, 1, '#1e3a8a', '#0f172a'),
    ],
    specs: [
      { type: 'hero', variant: 2, content: { eyebrow: '이중 진공 스테인리스', title: '아침에 담은 얼음이\n퇴근길까지', sub: '600ml, 한 손에 잡히는 올데이 텀블러', badges: ['보냉·보온', '새지 않는 뚜껑'] } },
      { type: 'points', variant: 2, content: { title: '매일 들고 다니기\n좋은 이유', items: [{ title: '이중 진공 구조', body: '겉에 물방울이 맺히지 않습니다', icon: 'Snowflake' }, { title: '잠금 뚜껑', body: '가방에 넣어도 새지 않습니다', icon: 'Lock' }, { title: '컵홀더 규격', body: '차량 컵홀더에 그대로 들어갑니다', icon: 'Ruler' }] } },
      { type: 'feature', variant: 2, content: { title: '얼음이 오래\n남아 있습니다', body: '벽이 두 겹이라 바깥 온도가 안으로 잘 전해지지 않습니다. 책상 위에 두어도 물 자국이 생기지 않습니다', bullets: ['차가운 음료·뜨거운 음료 모두', '겉면 결로 없음'] } },
      { type: 'feature', variant: 3, content: { title: '세 가지 색\n하나의 모양', body: '네이비, 실버, 코퍼. 무광 마감이라 지문이 잘 남지 않습니다' } },
      { type: 'stats', variant: 1, content: { title: '크기와 용량', items: [{ value: 600, unit: 'ml', label: '용량' }, { value: 7, unit: 'cm', label: '바닥 지름' }, { value: 3, unit: '색', label: '색상' }] } },
      { type: 'steps', variant: 1, content: { title: '세척 방법', items: [{ title: '뚜껑 분리', body: '패킹까지 빼서 씻어 주세요' }, { title: '부드러운 솔로 세척', body: '철 수세미는 쓰지 말아 주세요' }, { title: '완전히 말리기', body: '뚜껑을 연 채로 말립니다' }] } },
      { type: 'gallery', variant: 1, content: { title: '자세히 보기' } },
      { type: 'spec', content: { rows: [{ k: '용량', v: '600ml' }, { k: '소재', v: '스테인리스, 실리콘 패킹' }, { k: '색상', v: '네이비 / 실버 / 코퍼' }, { k: '주의', v: '전자레인지 사용 불가' }] } },
      { type: 'cta', variant: 1, content: { title: '내일 출근길부터', sub: '올데이 텀블러 600ml', button: '색상 고르기' } },
      { type: 'notice', content: { items: ['탄산음료를 넣고 흔들면 내용물이 넘칠 수 있습니다', '사용 흔적이 있으면 교환·반품이 어렵습니다'] } },
    ] },
  { key: 'cream', tag: '뷰티', name: '바르고 자는 수분크림', product: { name: '밤결 수분크림 80ml', oneLine: '저녁에 바르는 무향 수분크림', category: '뷰티 > 스킨케어', features: ['무향', '끈적임 없는 마무리', '80ml 대용량'], target: '세안 뒤 당김이 신경 쓰이는 분', mood: '부드럽고 차분한', price: '' },
    theme: { c1: '#b4235a', c2: '#fbeef3', c3: '#2a1a20', bg: '#fffafb', ink: '#2a1a20', sub: '#6a5560', font: 'batang', r: 32 },
    art: [
      floor('#fbeef3', '#f3d3df') + blob(170, 240, 120, '#fff', 0.5) + blob(760, 880, 160, '#fff', 0.4) + cream(450, 560, 1.4, '#ffffff', '#b4235a'),
      floor('#fff7f9', '#f6dde6', 760) + cream(380, 640, 1, '#ffffff', '#b4235a') + blob(700, 760, 70, '#fff', 0.9) + blob(740, 740, 40, '#fbeef3', 0.9),
      floor('#2a1a20', '#4a2a38', 800) + cream(450, 560, 1.2, '#fbeef3', '#b4235a') + blob(200, 220, 6, '#fff', 0.8) + blob(690, 300, 4, '#fff', 0.8) + blob(600, 160, 5, '#fff', 0.7) + blob(320, 130, 3, '#fff', 0.7),
      floor('#fbeef3', '#efc9d7', 700) + blob(450, 560, 230, '#fff', 0.85) + blob(520, 520, 120, '#fbeef3', 0.9) + cream(450, 820, 0.7, '#ffffff', '#b4235a'),
    ],
    specs: [
      { type: 'hero', variant: 1, content: { eyebrow: '저녁 한 번, 무향', title: '바르고 자면\n아침이 편안한', sub: '끈적이지 않게 스며드는 밤결 수분크림', badges: ['무향', '80ml'] } },
      { type: 'hook', variant: 0, content: { title: '저녁마다\n이런 생각', items: ['세안하고 나면 금방 당겨요', '크림을 바르면 베개에 묻어나요', '향이 강한 제품은 부담스러워요'], sub: '그래서 향을 빼고, 마무리를 가볍게 했습니다' } },
      { type: 'feature', variant: 0, content: { title: '가볍게 펴 발리고\n남지 않습니다', body: '손끝으로 펴 바르면 겉돌지 않고 스며듭니다. 바른 뒤 바로 누워도 베개에 묻어나는 느낌이 덜합니다' } },
      { type: 'points', variant: 1, content: { title: '덜어 낸 것들', items: [{ title: '향료', body: '인공 향을 넣지 않았습니다' }, { title: '색소', body: '크림 본래의 흰색입니다' }, { title: '무거운 마무리', body: '겉에 막이 남는 느낌을 줄였습니다' }] } },
      { type: 'feature', variant: 2, content: { title: '80ml\n넉넉하게', body: '얼굴과 목까지 아끼지 않고 바를 수 있는 용량입니다. 넓은 입구라 마지막까지 덜어 쓰기 쉽습니다' } },
      { type: 'steps', variant: 0, content: { title: '바르는 순서', items: [{ title: '세안 후 물기 닦기', body: '' }, { title: '토너로 결 정리', body: '' }, { title: '크림을 콩알만큼', body: '얼굴 안쪽에서 바깥쪽으로 펴 바릅니다' }] } },
      { type: 'recommend', variant: 1, content: { eyebrow: 'FOR YOU', title: '이런 분께\n권합니다', items: ['세안 뒤 당김이 신경 쓰이는 분', '향이 없는 제품을 찾는 분', '가벼운 마무리를 좋아하는 분'] } },
      { type: 'story', content: { title: '하루의 끝에\n가장 단순한 한 가지', body: '여러 단계를 줄이고 싶은 저녁을 위해 만들었습니다', sign: '밤결' } },
      { type: 'faq', content: { items: [{ q: '아침에도 써도 되나요', a: '네, 메이크업 전에 얇게 바르셔도 됩니다' }, { q: '사용 기한은 얼마나 되나요', a: '개봉 후 12개월 안에 쓰시기를 권합니다' }] } },
      { type: 'cta', variant: 0, content: { title: '오늘 밤부터', sub: '밤결 수분크림 80ml', button: '지금 구매하기' } },
      { type: 'notice', content: { title: '사용할 때 주의', items: ['상처가 있는 부위에는 사용을 피해 주세요', '이상이 있으면 사용을 멈추고 전문의와 상담해 주세요'] } },
    ] },
]

const cache = new Map()
export function sampleProject(key) {
  if (cache.has(key)) return cache.get(key)
  const s = SAMPLES_RAW.find((x) => x.key === key); if (!s) return null
  const media = s.art.map((a, i) => ({ id: `${key}${i}`, src: svg(a), thumb: svg(a), kind: 'upload', purpose: 'product', w: 900, h: 1100, name: `예시 그림 ${i + 1}`, at: 0 }))
  const p = { id: 'sample-' + key, kind: 'detail', name: s.name, sample: true, product: s.product, theme: makeTheme(s.theme), media, sections: buildPage(JSON.parse(JSON.stringify(s.specs)), media.map((m) => m.id)), chat: [], model: null, approve: { image: false, video: false, del: false, imageModel: 'default' } }
  cache.set(key, p); return p
}
export const SAMPLES = SAMPLES_RAW.map((s) => ({ key: s.key, tag: s.tag, name: s.name, count: s.specs.length }))
// 예시를 내 프로젝트로 복사한다.
export async function copySample(key) {
  const p = JSON.parse(JSON.stringify(sampleProject(key)))
  p.id = uid(); p.sample = false; p.name = p.name + ' (예시)'; p.createdAt = p.updatedAt = Date.now(); p.fav = false
  for (const m of p.media) { m.at = Date.now(); try { m.thumb = await thumbOf(m.src) } catch {} }
  p.chat = [{ id: uid(), role: 'ai', at: Date.now(), text: '예시 페이지를 내 프로젝트로 가져왔습니다. 그림 자리를 눌러 내 상품 사진으로 바꾸고, 글자를 눌러 문구를 고쳐 보세요', suggestions: ['전체 색을 파란 계열로 바꿔 줘', '히어로 제목을 더 짧게 줄여 줘', 'FAQ 섹션을 하나 더 추가해 줘'] }]
  return p
}
