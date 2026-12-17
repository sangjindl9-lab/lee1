// AI 호출과 프롬프트. 키가 없으면 규칙 기반으로 초안을 만든다(외부 비용 0원).
import { app, hasAI, mediaSrc, shrink } from './store.js'
import { SECTION_TYPES, THUMB_TYPES } from './builders.js'

async function api(path, body) {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, keys: app.get().keys }) })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new Error(j.error || '요청에 실패했습니다')
  return j
}
export async function loadConfig() { try { app.set({ cfg: await (await fetch('/api/config')).json() }) } catch {} }

const small = async (src) => (await shrink(src, 1024, 'image/jpeg', 0.82)).src
export async function aiText({ system, text, images = [], maxTokens = 8000, json = true }) {
  const imgs = await Promise.all(images.slice(0, 6).map(small))
  const j = await api('/api/ai/text', { system, text, images: imgs, maxTokens, json })
  return j.text
}
export function parseJSON(s) {
  const t = String(s).replace(/^```(?:json)?/m, '').replace(/```\s*$/m, '')
  const a = t.indexOf('{'), b = t.lastIndexOf('}')
  if (a < 0 || b < 0) throw new Error('AI 응답을 읽지 못했습니다')
  return JSON.parse(t.slice(a, b + 1))
}
export async function aiJSON(opt) {
  try { return parseJSON(await aiText(opt)) } catch (e) { if (/키|한도|많습니다|거부/.test(e.message)) throw e; return parseJSON(await aiText(opt)) }
}
export async function aiImage({ prompt, refs = [], ratio = '1:1', pref }) {
  const r = await Promise.all(refs.slice(0, 4).map((s) => shrink(s, 1280, 'image/jpeg', 0.88).then((x) => x.src)))
  const p = app.get().project
  const j = await api('/api/ai/image', { prompt, refs: r, ratio, pref: pref || p?.approve?.imageModel || 'default' })
  return j.image
}
export async function tts(text, voice) { return (await api('/api/tts', { text, voice })).audio }
export async function fetchImage(url) { return (await api('/api/fetch-image', { url })).image }

const RULES = `규칙:
- 한국어로 쓴다. 판매자가 바로 쓸 수 있는 구체적인 문구를 쓴다.
- 사진과 입력 정보에서 확인되는 사실만 쓴다. 수치·인증·수상·후기·효능은 지어내지 않는다. 확인되지 않은 수치가 필요하면 그 섹션을 빼거나 판매자가 채울 수 있게 "○○"로 둔다.
- 포장·뚜껑·로고 같은 겉모습 묘사가 아니라, 구매자가 얻는 이점과 쓰는 장면을 말한다.
- 느낌표와 과장 표현(최고, 혁신, 완벽)은 쓰지 않는다.
- JSON만 출력한다.`

// ── 1) 사진 분석 → 기획서
export async function analyze(photos, oneLine) {
  if (!hasAI()) return localPlan(oneLine)
  const j = await aiJSON({
    system: `당신은 한국 온라인 쇼핑몰 상세페이지 기획자다. 상품 사진과 한 줄 설명을 보고 기획서를 채운다.\n${RULES}`,
    text: `한 줄 설명: ${oneLine || '(없음)'}\n사진 ${photos.length}장이 첨부되어 있다(순서대로 0번부터).\n\n출력 형식:\n{"name":"상품명","category":"카테고리(예: 식품 > 음료)","features":["구매자 이점 중심의 특징 4~6개"],"target":"주 구매층 한 문장","mood":"어울리는 디자인 분위기 한 문장","purposes":["각 사진의 용도: product(상품 사진) | info(상세정보가 적힌 사진) | ref(참고 디자인 캡처)"]}`,
    images: photos, maxTokens: 2000,
  })
  return { name: String(j.name || ''), category: String(j.category || ''), features: (j.features || []).map(String).slice(0, 8), target: String(j.target || ''), mood: String(j.mood || ''), purposes: j.purposes || [] }
}
function localPlan(oneLine) {
  const name = (oneLine || '').split(/[,.·\n]/)[0].trim().slice(0, 30)
  return { name, category: '', features: [], target: '', mood: '깔끔하고 신뢰감 있는 분위기', purposes: [] }
}

// ── 2) 기획서 → 페이지 명세
const SPEC_DOC = `섹션 종류와 content 형식:
- hero {eyebrow,title,sub,badges:[최대 3],imagePrompt}
- hook {title,sub,items:[구매자가 겪는 고민 3~4개]}
- points {eyebrow,title,items:[{title,body,icon}]} 3~4개. icon은 Sparkles,ShieldCheck,Leaf,Droplets,Feather,Zap,Heart,Clock,ThumbsUp,Award,Sun,Wind,Package,Recycle,Gem,Ruler,Flame,Snowflake,Battery,Lock,Truck,Star,Target,Layers,Gauge 중에서
- feature {title,body,bullets:[0~3],imagePrompt} 특징 하나를 깊게. 3~5개 만든다
- stats {title,items:[{value:숫자,unit,label}],note} 입력 정보에 실제 수치가 있을 때만
- compare {title,ours,theirs,rows:[{label,ours,theirs}]} 일반 제품과 비교(특정 브랜드 이름 금지)
- steps {title,items:[{title,body}]} 사용·섭취·관리 방법
- recommend {eyebrow,title,items:[이런 분께 맞는다 3~5개]}
- gallery {title,sub}
- story {title,body,sign}
- spec {title,rows:[{k,v}],note} 확인된 정보만. 모르는 값은 "○○"
- faq {title,items:[{q,a}]} 3~4개
- banner {text} 짧은 한 줄
- cta {title,sub,button}
- notice {title,items:[배송·교환·주의 안내]}`

export async function planPage(product, photos, refs = []) {
  if (!hasAI()) return localPage(product)
  const j = await aiJSON({
    system: `당신은 한국 온라인 쇼핑몰 상세페이지 카피라이터이자 디자이너다. 구매로 이어지는 상세페이지의 구성과 문구를 만든다.\n${RULES}\n- 섹션은 12개 이상 16개 이하. hero로 시작하고 cta와 notice로 끝낸다. 같은 종류가 연달아 나오지 않게 섞는다.\n- title은 2줄 이내(줄바꿈은 \\n), 한 줄 12자 안팎. body는 2~3문장.\n- imagePrompt는 그 자리에 어울리는 연출 사진을 한국어 한 문장으로 적는다(사람이 쓰는 장면, 놓인 공간, 빛). 글자는 넣지 않는다.\n- theme은 상품과 분위기에 맞게 정한다. 매번 다른 조합을 고른다.`,
    text: `상품명: ${product.name}\n카테고리: ${product.category}\n한 줄 설명: ${product.oneLine}\n특징: ${product.features.join(' / ')}\n구매층: ${product.target}\n가격·기타: ${product.price || '(없음)'}\n원하는 분위기: ${product.mood}\n${refs.length ? `첨부 사진 중 뒤의 ${refs.length}장은 참고 디자인이다. 그 구성 순서와 분위기를 따른다.\n` : ''}\n${SPEC_DOC}\n\n출력 형식:\n{"theme":{"c1":"#주색","c2":"#연한 배경색","c3":"#강조색","bg":"#바탕색","ink":"#글자색","sub":"#보조 글자색","font":"gothic|serif|batang|impact|round|myeongjo","r":0~40},"sections":[{"type":"hero","variant":0~3,"content":{...}}]}`,
    images: [...photos.slice(0, 4), ...refs.slice(0, 2)], maxTokens: 14000,
  })
  const sections = (j.sections || []).filter((s) => SECTION_TYPES.includes(s.type))
  if (sections.length < 4) throw new Error('AI가 구성을 만들지 못했습니다. 다시 시도해 주세요')
  return { theme: j.theme || {}, sections }
}
function localPage(p) {
  const f = p.features.length ? p.features : ['특징을 입력해 주세요', '특징을 입력해 주세요', '특징을 입력해 주세요']
  const n = p.name || '상품명'
  const feat = (t) => ({ type: 'feature', content: { title: t, body: '이 특징이 구매자에게 주는 이점을 두세 문장으로 적어 주세요', bullets: [] } })
  return { theme: {}, sections: [
    { type: 'hero', content: { eyebrow: p.category, title: n, sub: p.oneLine, badges: f.slice(0, 3).map((x) => x.slice(0, 10)) } },
    { type: 'hook', content: { title: '이런 고민\n있으셨나요', items: ['구매자가 겪는 고민을 적어 주세요', '구매자가 겪는 고민을 적어 주세요', '구매자가 겪는 고민을 적어 주세요'] } },
    { type: 'points', content: { eyebrow: 'POINT', title: `${n}\n이래서 다릅니다`, items: f.slice(0, 4).map((x) => ({ title: x.slice(0, 14), body: x })) } },
    ...f.slice(0, 4).map(feat),
    { type: 'banner', content: { text: n } },
    { type: 'steps', content: { title: '이렇게 사용하세요', items: [{ title: '첫 번째 단계', body: '' }, { title: '두 번째 단계', body: '' }, { title: '세 번째 단계', body: '' }] } },
    { type: 'recommend', content: { title: '이런 분께\n권합니다', items: [p.target || '추천 대상을 적어 주세요', '추천 대상을 적어 주세요', '추천 대상을 적어 주세요'] } },
    { type: 'gallery', content: { title: '자세히 보기' } },
    { type: 'spec', content: { title: '상품 정보', rows: [{ k: '상품명', v: n }, { k: '구성', v: '○○' }, { k: '제조국', v: '○○' }, { k: '제조사', v: '○○' }] } },
    { type: 'faq', content: { items: [{ q: '배송은 얼마나 걸리나요', a: '○○' }, { q: '교환·반품이 되나요', a: '○○' }] } },
    { type: 'cta', content: { title: `${n}\n지금 만나 보세요`, sub: p.oneLine, button: '지금 구매하기' } },
    { type: 'notice', content: { items: ['배송 안내를 적어 주세요', '교환·반품 안내를 적어 주세요'] } },
  ] }
}

// ── 3) 채팅으로 고치기
export function outline(sections, only) {
  const short = (s) => { const o = {}; for (const k of ['fontSize', 'fontWeight', 'color', 'background', 'textAlign', 'padding', 'gap', 'height', 'borderRadius', 'fontFamily']) if (s?.[k] != null) o[k] = s[k]; return o }
  const node = (n) => ({ id: n.id, t: n.t, ...(n.name ? { name: n.name } : {}), ...(n.t === 'text' ? { text: n.text } : {}), ...(n.t === 'icon' ? { icon: n.icon } : {}), ...(n.t === 'img' ? { hasPhoto: !!n.src } : {}), ...(n.anim ? { anim: n.anim.type } : {}), ...(n.free ? { free: n.free } : {}), s: short(n.s), ...(n.kids ? { kids: n.kids.map(node) } : {}) })
  return sections.map((s, i) => (only && !only.includes(s.id) ? { no: i + 1, id: s.id, name: s.name } : { no: i + 1, id: s.id, name: s.name, s: short(s.s), kids: s.kids.map(node) }))
}
const CHAT_SYS = `당신은 상세페이지 편집 도우미다. 사용자의 요청을 편집 명령(ops)으로 바꾼다.
페이지 폭은 860px. 색은 var(--c1) 주색, var(--c2) 연한 배경, var(--c3) 강조, var(--bg) 바탕, var(--ink) 글자, var(--sub) 보조 글자, var(--on1) 주색 위 글자를 쓸 수 있다.
쓸 수 있는 op:
- {"op":"set","id":"노드나 섹션 id","s":{CSS 속성(camelCase)},"text":"새 문구","icon":"lucide 아이콘 이름","name":"이름"} 필요한 것만
- {"op":"del","id":"노드 id"}
- {"op":"delSection","id":"섹션 id"}
- {"op":"moveSection","id":"섹션 id","to":1부터 시작하는 새 위치}
- {"op":"dupSection","id":"섹션 id"}
- {"op":"addSection","after":"섹션 id 또는 null(맨 위)","type":"섹션 종류","variant":숫자,"content":{...}}
- {"op":"insert","parent":"상자나 섹션 id","index":위치,"node":{"t":"text","tag":"p|h2|h3","text":"...","s":{...}} 또는 {"t":"icon","icon":"Check","s":{...}} 또는 {"t":"box","s":{...},"kids":[...]}}
- {"op":"move","id":"노드 id","parent":"새 부모 id","index":위치}
- {"op":"anim","id":"노드 id","anim":{"type":"blink|slideIn|textColor|bgColor|typing|barFill|shake|slideReveal|strike|pulse|zoomIn|marquee|handDraw|stagger|countup","dir":"up|down|left|right","dist":40,"dur":0.8,"delay":0,"color":"#색"}} anim을 null로 주면 제거
- {"op":"free","id":"노드 id","x":0,"y":0,"w":300,"h":200,"r":0} 섹션 안에서 자유 배치(겹치기·비스듬히 놓기)
- {"op":"theme","theme":{"c1":"#..","c2":"#..","c3":"#..","bg":"#..","ink":"#..","sub":"#..","r":숫자}} 전체 색·모서리
- {"op":"genImage","id":"사진 노드 id","prompt":"만들 사진 설명","ratio":"1:1|4:3|3:4|16:9|9:16"} 사진을 새로 만들어 그 자리에 넣는다
- {"op":"bgImage","id":"섹션 id","prompt":"배경 사진 설명"} 섹션 배경에 사진을 깐다
${SPEC_DOC}
규칙: 첨부된 대상이 있으면 그 대상만 고친다. 문구는 한국어, 사실을 지어내지 않는다. 요청과 무관한 곳은 건드리지 않는다. 할 수 없는 일은 ops를 비우고 reply에 이유를 적는다.
출력(JSON만): {"reply":"무엇을 바꿨는지 한두 문장","ops":[...],"suggestions":["이어서 요청할 만한 문장 3개"]}`

export async function chatEdit({ project, message, attach, images = [], history = [] }) {
  const ids = attach.filter((a) => a.type === 'section').map((a) => a.id)
  const nodeAtt = attach.filter((a) => a.type === 'node')
  const secOfNode = nodeAtt.map((a) => a.sec).filter(Boolean)
  const only = ids.length || secOfNode.length ? [...ids, ...secOfNode] : null
  const text = `상품: ${project.product.name} — ${project.product.oneLine}\n종류: ${project.kind === 'thumb' ? '썸네일(각 섹션이 860×860 한 장)' : '상세페이지'}\n현재 테마: ${JSON.stringify(project.theme)}\n\n현재 구조:\n${JSON.stringify(outline(project.sections, only))}\n\n${only ? `수정 대상: ${ids.length ? '섹션 ' + ids.join(', ') : ''} ${nodeAtt.length ? '요소 ' + nodeAtt.map((a) => a.id).join(', ') : ''}\n` : ''}${history.length ? '직전 대화:\n' + history.slice(-4).map((m) => `${m.role === 'user' ? '사용자' : '도우미'}: ${m.text}`).join('\n') + '\n\n' : ''}요청: ${message}`
  const j = await aiJSON({ system: CHAT_SYS, text, images, maxTokens: 8000 })
  return { reply: String(j.reply || '수정했습니다'), ops: Array.isArray(j.ops) ? j.ops : [], suggestions: (j.suggestions || []).map(String).slice(0, 3) }
}

// ── 4) 사진 만들기
export function imagePrompt(p, scene, { model, keepText } = {}) {
  return `온라인 쇼핑몰 상세페이지에 쓸 사진을 만든다.\n장면: ${scene}\n상품: ${p.product.name} (${p.product.oneLine})\n첨부한 상품 사진의 상품을 모양·색·라벨 그대로 정확히 유지한다.${model ? ' 마지막 첨부 사진의 인물을 얼굴과 체형 그대로 모델로 쓴다.' : ''}\n자연광의 실제 사진처럼, 과한 보정 없이. ${keepText ? '' : '사진 안에 글자·로고·워터마크를 새로 넣지 않는다.'}`
}
export function productRefs(p, max = 2) { return p.media.filter((m) => m.kind !== 'video' && m.purpose === 'product').slice(-max).map((m) => m.src) }
export function modelRef(p) { return p.model ? mediaSrc(p, p.model) || p.model : null }

// ── 5) 썸네일 구성
export async function planThumbs(product, counts, extra, photos) {
  const want = Object.entries(counts).filter(([, n]) => n > 0)
  if (!hasAI()) return want.flatMap(([type, n]) => Array.from({ length: n }, () => ({ type, content: { title: product.name, badge: '', points: product.features.slice(0, 3).map((x) => x.slice(0, 12)) } })))
  const j = await aiJSON({
    system: `당신은 쇼핑몰 대표 이미지(썸네일) 기획자다.\n${RULES}\n- 썸네일 문구는 아주 짧게(제목 10자 이내). 가격·할인율·인증은 입력에 있을 때만 쓴다. 없으면 badge와 title을 비운다.`,
    text: `상품명: ${product.name}\n특징: ${product.features.join(' / ')}\n가격·기타: ${product.price || '(없음)'}\n추가 요청: ${extra || '(없음)'}\n\n만들 컷: ${want.length ? want.map(([t, n]) => `${t}(${THUMB_TYPES.find((x) => x.key === t)?.label}) ${n}장`).join(', ') : `상품에 맞는 컷을 골라 총 ${counts._auto || 4}장. type은 ${THUMB_TYPES.map((t) => t.key).join('|')}`}\n\n출력: {"thumbs":[{"type":"컷 종류 key","content":{"title":"","badge":"","points":["짧은 장점 최대 3"],"imagePrompt":"이 컷의 사진 연출을 한 문장으로"}}]}`,
    images: photos.slice(0, 3), maxTokens: 3000,
  })
  return (j.thumbs || []).filter((t) => THUMB_TYPES.some((x) => x.key === t.type))
}

// ── 6) 쇼츠 기획
export async function shortsAngles(product, photos) {
  if (!hasAI()) return { angles: [{ who: product.target || '이 상품이 필요한 분', what: product.features[0] || product.oneLine || '핵심 장점' }], hooks: [`${product.name}, 써 보셨나요`, `${product.name} 고르는 기준`] }
  const j = await aiJSON({ system: `당신은 쇼핑 쇼츠 기획자다.\n${RULES}`, text: `상품명: ${product.name}\n특징: ${product.features.join(' / ')}\n구매층: ${product.target}\n\n누구에게 무엇을 내세울지(소구점) 3개와, 영상 첫 3초에 나올 첫 문장 후보 4개를 만든다.\n출력: {"angles":[{"who":"대상","what":"내세울 점"}],"hooks":["첫 문장"]}`, images: photos.slice(0, 2), maxTokens: 1500 })
  return { angles: (j.angles || []).slice(0, 3), hooks: (j.hooks || []).map(String).slice(0, 4) }
}
export async function shortsScript(product, { angle, hook, template, seconds, style }, photos) {
  const n = Math.max(4, Math.round(seconds / 3.5))
  if (!hasAI()) {
    const f = product.features.length ? product.features : ['특징을 적어 주세요']
    return { bgm: '잔잔한', voice: '여성1', cuts: [{ sub: hook, scene: '상품 전체가 보이는 장면' }, ...f.slice(0, n - 2).map((x) => ({ sub: x.slice(0, 22), scene: x })), { sub: `${product.name}, 지금 확인해 보세요`, scene: '상품을 손에 든 장면' }].map((c) => ({ ...c, sfx: '', dur: 3.5, kind: 'image' })) }
  }
  const j = await aiJSON({ system: `당신은 쇼핑 쇼츠 대본 작가다.\n${RULES}\n- 자막(sub)은 나레이션으로 그대로 읽힌다. 한 컷에 한 문장, 22자 이내.\n- scene은 그 컷의 화면을 한 문장으로 묘사한다(상품이 실제로 어떤 물건인지 사진을 보고 정확히).`, text: `상품명: ${product.name}\n특징: ${product.features.join(' / ')}\n소구점: ${angle.who}에게 ${angle.what}\n첫 문장: ${hook}\n템플릿: ${template}\n길이: 약 ${seconds}초, 컷 ${n}개\n\n출력: {"bgm":"잔잔한|경쾌한|세련된","voice":"여성1|여성2|남성1|남성2","cuts":[{"sub":"자막","scene":"장면 설명","sfx":"없음|휙|팝|딩"}]}`, images: photos.slice(0, 2), maxTokens: 3000 })
  const cuts = (j.cuts || []).slice(0, 12).map((c, i) => ({ sub: String(c.sub || ''), scene: String(c.scene || ''), sfx: ['휙', '팝', '딩'].includes(c.sfx) ? c.sfx : '', dur: 3.5, kind: style === 'video' ? 'video' : 'image' }))
  if (cuts.length && hook) cuts[0].sub = hook
  return { bgm: ['잔잔한', '경쾌한', '세련된'].includes(j.bgm) ? j.bgm : '경쾌한', voice: j.voice || '여성1', cuts }
}
