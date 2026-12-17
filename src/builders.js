// 섹션 틀. AI(또는 키 없는 모드의 규칙)가 정한 내용 명세를 편집 가능한 노드 트리로 바꾼다.
import { uid } from './store.js'

export const W = 860
const T = (text, s = {}, tag = 'p') => ({ id: uid(), t: 'text', tag, text: String(text ?? ''), s })
const B = (s, kids, name) => ({ id: uid(), t: 'box', s, kids: kids.filter(Boolean), ...(name ? { name } : {}) })
const IC = (icon, s = {}) => ({ id: uid(), t: 'icon', icon, s: { width: '44px', height: '44px', color: 'var(--c1)', ...s } })
const hf = { fontFamily: 'var(--hf)', color: 'var(--ink)', wordBreak: 'keep-all', whiteSpace: 'pre-wrap', margin: 0 }
const bf = { fontFamily: 'var(--bf)', color: 'var(--sub)', wordBreak: 'keep-all', whiteSpace: 'pre-wrap', margin: 0 }
const H1 = (t, s = {}) => T(t, { ...hf, fontSize: '68px', lineHeight: 1.22, fontWeight: 700, letterSpacing: '-0.02em', ...s }, 'h1')
const H2 = (t, s = {}) => T(t, { ...hf, fontSize: '54px', lineHeight: 1.28, fontWeight: 700, letterSpacing: '-0.02em', ...s }, 'h2')
const H3 = (t, s = {}) => T(t, { ...hf, fontSize: '36px', lineHeight: 1.35, fontWeight: 700, ...s }, 'h3')
const P = (t, s = {}) => T(t, { ...bf, fontSize: '29px', lineHeight: 1.68, fontWeight: 400, ...s })
const EYE = (t, s = {}) => T(t, { ...bf, color: 'var(--c1)', fontSize: '26px', lineHeight: 1.4, fontWeight: 600, letterSpacing: '0.02em', ...s })
const CAP = (t, s = {}) => T(t, { ...bf, fontSize: '23px', lineHeight: 1.5, ...s }, 'small')
const col = (gap, s = {}) => ({ display: 'flex', flexDirection: 'column', gap: gap + 'px', ...s })
const row = (gap, s = {}) => ({ display: 'flex', flexDirection: 'row', gap: gap + 'px', ...s })
const SEC = (name, type, s, kids) => ({ id: uid(), name, type, s: { ...col(40), padding: '104px 56px', background: 'var(--bg)', position: 'relative', overflow: 'hidden', ...s }, kids: kids.filter(Boolean) })
const head = (c, align = 'left') => B(col(16, { alignItems: align === 'center' ? 'center' : 'flex-start', textAlign: align }), [c.eyebrow && EYE(c.eyebrow), c.title && H2(c.title), c.sub && P(c.sub)], '제목 묶음')
const list = (v) => (Array.isArray(v) ? v.filter(Boolean) : [])

export function makeCtx(mediaIds) {
  let i = 0
  return {
    img(h, opt = {}) {
      const ref = mediaIds.length ? 'm:' + mediaIds[i++ % mediaIds.length] : ''
      return { id: uid(), t: 'img', src: opt.empty ? '' : ref, fit: 'cover', ...(opt.prompt ? { prompt: opt.prompt } : {}), s: { width: '100%', height: h + 'px', borderRadius: 'var(--r)', flexShrink: 0, ...(opt.s || {}) } }
    },
  }
}

const ICONS = ['Sparkles', 'ShieldCheck', 'Leaf', 'Droplets', 'Feather', 'Zap', 'Heart', 'Clock', 'ThumbsUp', 'Award', 'Sun', 'Wind', 'Package', 'Recycle', 'Gem', 'FaceSlightlySmiling', 'Ruler', 'Flame', 'Snowflake', 'Battery', 'Wifi', 'Lock', 'Truck', 'Star', 'Check', 'Target', 'Layers', 'Gauge']
const icon = (name, n = 0) => (ICONS.includes(name) ? name : ICONS[(n * 5 + 3) % ICONS.length])

const builders = {
  hero(c, x, v) {
    const badges = list(c.badges).slice(0, 3)
    const chips = badges.length ? B(row(12, { flexWrap: 'wrap', justifyContent: v === 2 ? 'center' : 'flex-start' }), badges.map((b) => T(b, { ...bf, fontSize: '23px', fontWeight: 600, color: v === 0 ? '#fff' : 'var(--ink)', padding: '10px 20px', borderRadius: '999px', border: v === 0 ? '1.5px solid rgba(255,255,255,.6)' : '1.5px solid var(--line)' })), '배지') : null
    if (v === 0) {
      const im = x.img(1180, { prompt: c.imagePrompt, s: { borderRadius: '0', position: 'absolute', left: '0', top: '0', height: '100%' } })
      return SEC('히어로', 'hero', { padding: '0', minHeight: '1180px', justifyContent: 'flex-end', background: '#111' }, [
        im,
        B({ position: 'absolute', left: '0', right: '0', bottom: '0', height: '70%', background: 'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,.78) 100%)' }, [], '어둡게'),
        B(col(24, { position: 'relative', padding: '72px 56px 88px' }), [c.eyebrow && EYE(c.eyebrow, { color: '#fff', opacity: 0.9 }), H1(c.title, { color: '#fff' }), c.sub && P(c.sub, { color: 'rgba(255,255,255,.86)' }), chips], '문구'),
      ])
    }
    if (v === 1) return SEC('히어로', 'hero', { background: 'var(--soft)', gap: '48px', padding: '96px 56px 0' }, [
      B(col(24), [c.eyebrow && EYE(c.eyebrow), H1(c.title), c.sub && P(c.sub), chips], '문구'),
      x.img(900, { prompt: c.imagePrompt, s: { borderRadius: 'var(--r) var(--r) 0 0' } }),
    ])
    return SEC('히어로', 'hero', { alignItems: 'center', textAlign: 'center', gap: '48px' }, [
      B(col(24, { alignItems: 'center' }), [c.eyebrow && EYE(c.eyebrow), H1(c.title, { fontSize: '72px' }), c.sub && P(c.sub), chips], '문구'),
      x.img(860, { prompt: c.imagePrompt }),
    ])
  },
  hook(c, x, v) {
    const items = list(c.items).slice(0, 4)
    if (v === 0) return SEC('공감', 'hook', { background: 'var(--ink)', alignItems: 'center', textAlign: 'center' }, [
      H2(c.title, { color: 'var(--bg)' }),
      B(col(16, { width: '100%' }), items.map((t) => T('“' + t + '”', { ...bf, fontSize: '30px', lineHeight: 1.5, color: 'var(--bg)', padding: '28px 32px', borderRadius: 'var(--r)', background: 'rgba(128,128,128,.22)' })), '고민'),
      c.sub && P(c.sub, { color: 'var(--bg)', opacity: 0.8 }),
    ])
    return SEC('공감', 'hook', { background: 'var(--soft)' }, [
      head(c),
      B(col(0), items.map((t, n) => B(row(24, { alignItems: 'flex-start', padding: '28px 0', borderTop: '1.5px solid var(--line)' }), [T(String(n + 1).padStart(2, '0'), { ...hf, fontSize: '30px', fontWeight: 700, color: 'var(--c1)', width: '56px', flexShrink: 0 }), P(t, { color: 'var(--ink)' })])), '고민'),
    ])
  },
  points(c, x, v) {
    const items = list(c.items).slice(0, 4)
    if (v === 0) return SEC('핵심 장점', 'points', {}, [
      head(c, 'center'),
      B({ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }, items.map((it, n) => B(col(16, { padding: '40px 32px', borderRadius: 'var(--r)', background: 'var(--soft)' }), [IC(icon(it.icon, n)), H3(it.title, { fontSize: '32px' }), P(it.body, { fontSize: '25px', lineHeight: 1.6 })], '장점 카드')), '카드'),
    ])
    if (v === 1) return SEC('핵심 장점', 'points', { background: 'var(--soft)' }, [
      head(c),
      B(col(20), items.map((it, n) => B(row(28, { alignItems: 'flex-start', padding: '40px 36px', borderRadius: 'var(--r)', background: 'var(--bg)' }), [T('0' + (n + 1), { ...hf, fontSize: '56px', lineHeight: 1, fontWeight: 700, color: 'var(--c1)', flexShrink: 0 }), B(col(12), [H3(it.title), P(it.body, { fontSize: '26px' })])], '장점')), '목록'),
    ])
    return SEC('핵심 장점', 'points', {}, [
      head(c),
      B(col(0), items.map((it, n) => B(row(28, { alignItems: 'center', padding: '36px 0', borderBottom: '1.5px solid var(--line)' }), [B({ width: '88px', height: '88px', borderRadius: '50%', background: 'var(--soft)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }, [IC(icon(it.icon, n), { width: '40px', height: '40px' })]), B(col(8), [H3(it.title, { fontSize: '32px' }), P(it.body, { fontSize: '25px', lineHeight: 1.55 })])], '장점')), '목록'),
    ])
  },
  feature(c, x, v) {
    const bullets = list(c.bullets).slice(0, 4)
    const bl = bullets.length ? B(col(16), bullets.map((b) => B(row(16, { alignItems: 'flex-start' }), [IC('Check', { width: '32px', height: '32px', marginTop: '6px', flexShrink: 0 }), P(b, { color: 'var(--ink)', fontSize: '27px', lineHeight: 1.5 })])), '체크 목록') : null
    const num = c.no ? T('POINT ' + String(c.no).padStart(2, '0'), { ...bf, fontFamily: "'IBM Plex Mono', monospace", fontSize: '24px', fontWeight: 500, color: 'var(--c1)', letterSpacing: '0.04em' }) : null
    const txt = B(col(20), [num, c.eyebrow && !num && EYE(c.eyebrow), H2(c.title, { fontSize: '50px' }), c.body && P(c.body), bl], '문구')
    if (v === 0) return SEC(c.title?.split('\n')[0]?.slice(0, 14) || '특징', 'feature', { gap: '48px' }, [x.img(760, { prompt: c.imagePrompt }), txt])
    if (v === 1) return SEC(c.title?.split('\n')[0]?.slice(0, 14) || '특징', 'feature', { gap: '48px', background: 'var(--soft)' }, [txt, x.img(700, { prompt: c.imagePrompt })])
    if (v === 2) return SEC(c.title?.split('\n')[0]?.slice(0, 14) || '특징', 'feature', { padding: '0', gap: '0' }, [x.img(820, { prompt: c.imagePrompt, s: { borderRadius: '0' } }), B(col(20, { padding: '72px 56px 104px' }), txt.kids, '문구')])
    return SEC(c.title?.split('\n')[0]?.slice(0, 14) || '특징', 'feature', { gap: '48px', background: 'var(--c1)' }, [
      B(col(20), [num && { ...num, s: { ...num.s, color: 'var(--on1)', opacity: 0.8 } }, H2(c.title, { fontSize: '50px', color: 'var(--on1)' }), c.body && P(c.body, { color: 'var(--on1)', opacity: 0.88 })], '문구'),
      x.img(720, { prompt: c.imagePrompt }),
      bullets.length ? B(col(12), bullets.map((b) => P('— ' + b, { color: 'var(--on1)', fontSize: '26px' })), '목록') : null,
    ])
  },
  stats(c, x, v) {
    const items = list(c.items).slice(0, 3)
    const cell = (it, dark) => B(col(8, { alignItems: 'center', textAlign: 'center', flex: '1', padding: v === 1 ? '40px 16px' : '0' , ...(v === 1 ? { background: 'var(--bg)', borderRadius: 'var(--r)' } : {}) }), [
      B(row(4, { alignItems: 'baseline', justifyContent: 'center' }), [T(String(it.value), { ...hf, fontSize: '76px', lineHeight: 1.1, fontWeight: 700, color: dark ? 'var(--on1)' : 'var(--c1)', fontVariantNumeric: 'tabular-nums' }, 'p'), it.unit && T(it.unit, { ...hf, fontSize: '32px', fontWeight: 600, color: dark ? 'var(--on1)' : 'var(--c1)' })]),
      CAP(it.label, { color: dark ? 'var(--on1)' : 'var(--sub)', fontSize: '24px' }),
    ], '수치')
    if (v === 0) return SEC('숫자로 보기', 'stats', { background: 'var(--c1)', alignItems: 'center', textAlign: 'center' }, [c.title && H2(c.title, { color: 'var(--on1)', fontSize: '46px' }), B(row(16, { width: '100%' }), items.map((it) => cell(it, true)), '수치 줄'), c.note && CAP(c.note, { color: 'var(--on1)', opacity: 0.7 })])
    return SEC('숫자로 보기', 'stats', { background: 'var(--soft)' }, [head(c, 'center'), B(row(16, { width: '100%' }), items.map((it) => cell(it, false)), '수치 줄'), c.note && CAP(c.note, { textAlign: 'center' })])
  },
  compare(c) {
    const rows = list(c.rows).slice(0, 5)
    const cellS = { flex: '1', padding: '28px 20px', textAlign: 'center', fontSize: '25px', lineHeight: 1.45 }
    return SEC('비교', 'compare', {}, [
      head(c, 'center'),
      B(col(0, { borderRadius: 'var(--r)', overflow: 'hidden', border: '1.5px solid var(--line)' }), [
        B(row(0), [T('', { ...bf, ...cellS, flex: '0.8' }), T(c.ours || '이 상품', { ...hf, ...cellS, fontWeight: 700, background: 'var(--c1)', color: 'var(--on1)' }), T(c.theirs || '일반 제품', { ...bf, ...cellS, fontWeight: 600, background: 'var(--soft)' })], '머리줄'),
        ...rows.map((r) => B(row(0, { borderTop: '1.5px solid var(--line)' }), [T(r.label, { ...bf, ...cellS, flex: '0.8', fontWeight: 600, color: 'var(--ink)' }), T(r.ours, { ...bf, ...cellS, color: 'var(--ink)', fontWeight: 600, background: 'var(--soft)' }), T(r.theirs, { ...bf, ...cellS })], '비교 줄')),
      ], '비교표'),
    ])
  },
  steps(c, x, v) {
    const items = list(c.items).slice(0, 4)
    if (v === 0) return SEC('사용 방법', 'steps', { background: 'var(--soft)' }, [
      head(c, 'center'),
      B(col(20), items.map((it, n) => B(row(28, { alignItems: 'center', padding: '36px', borderRadius: 'var(--r)', background: 'var(--bg)' }), [T(String(n + 1), { ...hf, width: '72px', height: '72px', lineHeight: '72px', textAlign: 'center', borderRadius: '50%', background: 'var(--c1)', color: 'var(--on1)', fontSize: '32px', fontWeight: 700, flexShrink: 0 }), B(col(8), [H3(it.title, { fontSize: '31px' }), it.body && P(it.body, { fontSize: '25px', lineHeight: 1.5 })])], '단계')), '단계 목록'),
    ])
    return SEC('사용 방법', 'steps', {}, [
      head(c),
      B(col(0, { borderLeft: '3px solid var(--c1)', marginLeft: '12px' }), items.map((it, n) => B(col(8, { padding: '0 0 44px 40px' }), [T('STEP ' + (n + 1), { ...bf, fontFamily: "'IBM Plex Mono', monospace", fontSize: '22px', color: 'var(--c1)', fontWeight: 500 }), H3(it.title), it.body && P(it.body, { fontSize: '26px' })], '단계')), '단계 목록'),
    ])
  },
  recommend(c, x, v) {
    const items = list(c.items).slice(0, 5)
    if (v === 0) return SEC('추천 대상', 'recommend', {}, [
      head(c, 'center'),
      B(col(16), items.map((t) => B(row(20, { alignItems: 'center', padding: '30px 32px', borderRadius: 'var(--r)', border: '1.5px solid var(--line)' }), [IC('Check', { width: '36px', height: '36px', flexShrink: 0 }), P(t, { color: 'var(--ink)', fontSize: '28px', lineHeight: 1.45 })], '추천 항목')), '목록'),
    ])
    return SEC('추천 대상', 'recommend', { background: 'var(--ink)' }, [
      B(col(16), [c.eyebrow && EYE(c.eyebrow), H2(c.title, { color: 'var(--bg)' })]),
      B(col(0), items.map((t) => P('✓  ' + t, { color: 'var(--bg)', padding: '28px 0', borderBottom: '1.5px solid rgba(128,128,128,.4)', fontSize: '28px' })), '목록'),
    ])
  },
  gallery(c, x, v) {
    if (v === 0) return SEC('갤러리', 'gallery', {}, [head(c, 'center'), B({ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }, [x.img(480), x.img(480), x.img(480), x.img(480)], '사진 묶음')])
    return SEC('갤러리', 'gallery', { background: 'var(--soft)' }, [head(c), x.img(620), B(row(16), [x.img(360), x.img(360)], '사진 줄')])
  },
  story(c, x) {
    return SEC('브랜드 이야기', 'story', { alignItems: 'center', textAlign: 'center', background: 'var(--soft)' }, [
      IC('Quote', { width: '56px', height: '56px' }),
      H2(c.title, { fontSize: '46px', lineHeight: 1.45 }),
      c.body && P(c.body),
      c.sign && CAP(c.sign, { fontSize: '24px', color: 'var(--ink)', fontWeight: 600 }),
    ])
  },
  spec(c) {
    const rows = list(c.rows).slice(0, 10)
    return SEC('상품 정보', 'spec', {}, [
      head({ title: c.title || '상품 정보' }),
      B(col(0, { borderTop: '2px solid var(--ink)' }), rows.map((r) => B(row(0, { borderBottom: '1.5px solid var(--line)' }), [T(r.k, { ...bf, width: '240px', flexShrink: 0, padding: '26px 20px', fontSize: '25px', fontWeight: 600, color: 'var(--ink)', background: 'var(--soft)' }), T(r.v, { ...bf, flex: '1', padding: '26px 24px', fontSize: '25px', lineHeight: 1.5 })], '정보 줄')), '정보표'),
      c.note && CAP(c.note),
    ])
  },
  faq(c) {
    const items = list(c.items).slice(0, 5)
    return SEC('자주 묻는 질문', 'faq', { background: 'var(--soft)' }, [
      head({ title: c.title || '자주 묻는 질문' }, 'center'),
      B(col(16), items.map((it) => B(col(16, { padding: '36px', borderRadius: 'var(--r)', background: 'var(--bg)' }), [B(row(16, { alignItems: 'flex-start' }), [T('Q', { ...hf, fontSize: '30px', fontWeight: 700, color: 'var(--c1)', flexShrink: 0 }), H3(it.q, { fontSize: '29px' })]), B(row(16, { alignItems: 'flex-start' }), [T('A', { ...hf, fontSize: '30px', fontWeight: 700, color: 'var(--sub)', flexShrink: 0 }), P(it.a, { fontSize: '26px', lineHeight: 1.6 })])], '질문')), '질문 목록'),
    ])
  },
  banner(c) {
    const t = (c.text || '').trim()
    return SEC('띠 배너', 'banner', { padding: '36px 0', background: 'var(--c1)', gap: '0' }, [
      { ...T(Array(6).fill(t).join('   ·   '), { ...hf, fontSize: '34px', fontWeight: 700, color: 'var(--on1)', whiteSpace: 'nowrap', display: 'inline-block' }), anim: { type: 'marquee', dur: 14, delay: 0 } },
    ])
  },
  cta(c, x, v) {
    const btn = T(c.button || '지금 구매하기', { ...hf, fontSize: '32px', fontWeight: 700, padding: '30px 72px', borderRadius: '999px', background: v === 0 ? 'var(--on1)' : 'var(--c1)', color: v === 0 ? 'var(--c1)' : 'var(--on1)', textAlign: 'center' })
    btn.anim = { type: 'pulse', dur: 1.4, delay: 0.3 }
    if (v === 0) return SEC('구매 유도', 'cta', { background: 'var(--c1)', alignItems: 'center', textAlign: 'center', padding: '120px 56px' }, [H2(c.title, { color: 'var(--on1)' }), c.sub && P(c.sub, { color: 'var(--on1)', opacity: 0.86 }), btn])
    return SEC('구매 유도', 'cta', { alignItems: 'center', textAlign: 'center', gap: '48px' }, [x.img(640), B(col(20, { alignItems: 'center' }), [H2(c.title), c.sub && P(c.sub)]), btn])
  },
  notice(c) {
    const items = list(c.items).slice(0, 6)
    return SEC('구매 안내', 'notice', { padding: '80px 56px', gap: '28px' }, [
      H3(c.title || '구매 전 확인해 주세요'),
      B(col(12), items.map((t) => P('· ' + t, { fontSize: '24px', lineHeight: 1.6 })), '안내 목록'),
    ])
  },
}

export const SECTION_TYPES = Object.keys(builders)
const VARIANTS = { hero: 3, hook: 2, points: 3, feature: 4, stats: 2, compare: 1, steps: 2, recommend: 2, gallery: 2, story: 1, spec: 1, faq: 1, banner: 1, cta: 2, notice: 1 }

export function buildSection(spec, ctx, seed = 0) {
  const type = builders[spec.type] ? spec.type : 'feature'
  const n = VARIANTS[type]
  const v = Number.isInteger(spec.variant) ? ((spec.variant % n) + n) % n : (seed + Math.floor(Math.random() * n)) % n
  try { return builders[type](spec.content || spec, ctx, v) } catch { return builders.notice({ title: spec.content?.title || '섹션', items: [] }) }
}
export function buildPage(specs, mediaIds) {
  const ctx = makeCtx(mediaIds)
  const seed = Math.floor(Math.random() * 12)
  let featureNo = 0
  return specs.map((s, i) => {
    if (s.type === 'feature') { s.content = { ...(s.content || {}), no: ++featureNo }; if (!Number.isInteger(s.variant)) s.variant = (seed + featureNo) % 4 }
    return buildSection(s, ctx, seed + i)
  })
}

// ── 빈 틀(섹션 추가 창의 '기본 섹션')
export const BLANKS = [
  { key: 'text', label: '텍스트', make: () => SEC('텍스트', 'blank', {}, [H2('제목을 입력하세요'), P('내용을 입력하세요')]) },
  { key: 'image', label: '이미지', make: () => SEC('이미지', 'blank', { padding: '0' }, [makeCtx([]).img(720, { s: { borderRadius: '0' } })]) },
  { key: 'title-image', label: '제목 + 이미지', make: () => SEC('제목 + 이미지', 'blank', {}, [B(col(16), [H2('제목을 입력하세요'), P('설명을 입력하세요')]), makeCtx([]).img(640)]) },
  { key: 'image-text', label: '이미지 + 설명', make: () => SEC('이미지 + 설명', 'blank', {}, [makeCtx([]).img(640), B(col(16), [H3('소제목'), P('설명을 입력하세요')])]) },
  { key: 'two-col', label: '2단 카드', make: () => SEC('2단 카드', 'blank', {}, [B({ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }, [0, 1].map(() => B(col(16, { padding: '36px 28px', borderRadius: 'var(--r)', background: 'var(--soft)' }), [H3('카드 제목', { fontSize: '30px' }), P('카드 설명', { fontSize: '25px' })])))]) },
  { key: 'empty', label: '빈 섹션', make: () => SEC('빈 섹션', 'blank', { minHeight: '480px' }, []) },
]
export const TEXT_CARDS = [
  { key: 'h', label: '제목', make: () => H2('제목') },
  { key: 'sh', label: '부제목', make: () => H3('부제목') },
  { key: 'p', label: '본문', make: () => P('본문 내용을 입력하세요') },
  { key: 'c', label: '캡션', make: () => CAP('캡션') },
]
export const newImage = (ref, h = 560) => ({ id: uid(), t: 'img', src: ref, fit: 'cover', s: { width: '100%', height: h + 'px', borderRadius: 'var(--r)', flexShrink: 0 } })
export const newVideo = (ref, h = 560) => ({ id: uid(), t: 'video', src: ref, fit: 'cover', speed: 1, s: { width: '100%', height: h + 'px', borderRadius: 'var(--r)', flexShrink: 0 } })
export const newIcon = (name) => IC(name, { width: '64px', height: '64px' })
export const newFree = (node, x, y, w, h) => ({ ...node, id: uid(), free: { x, y, w, h, r: 0 } })

// ── 테마
const FONTS = {
  gothic: ["'Pretendard Variable', Pretendard, sans-serif", "'Pretendard Variable', Pretendard, sans-serif"],
  serif: ["'Noto Serif KR', serif", "'Pretendard Variable', Pretendard, sans-serif"],
  batang: ["'Gowun Batang', serif", "'Gowun Dodum', sans-serif"],
  impact: ["'Black Han Sans', sans-serif", "'Pretendard Variable', Pretendard, sans-serif"],
  round: ["'Jua', sans-serif", "'Gowun Dodum', sans-serif"],
  myeongjo: ["'Nanum Myeongjo', serif", "'Pretendard Variable', Pretendard, sans-serif"],
}
export const FONT_LIST = [
  ['Pretendard', "'Pretendard Variable', Pretendard, sans-serif"], ['Noto Serif KR', "'Noto Serif KR', serif"], ['고운바탕', "'Gowun Batang', serif"], ['고운돋움', "'Gowun Dodum', sans-serif"],
  ['나눔명조', "'Nanum Myeongjo', serif"], ['검은고딕', "'Black Han Sans', sans-serif"], ['도현', "'Do Hyeon', sans-serif"], ['주아', "'Jua', sans-serif"], ['나눔손글씨 펜', "'Nanum Pen Script', cursive"], ['IBM Plex Mono', "'IBM Plex Mono', monospace"],
]
const PALETTES = [
  { c1: '#1f5f4a', c2: '#e9f1ec', c3: '#e0a53a', bg: '#ffffff', ink: '#16201c', sub: '#55625c', font: 'serif', r: 20 },
  { c1: '#c2410c', c2: '#fbf1e7', c3: '#1c1917', bg: '#fffdf9', ink: '#1c1917', sub: '#5f5650', font: 'gothic', r: 28 },
  { c1: '#1d4ed8', c2: '#eef3fb', c3: '#f59e0b', bg: '#ffffff', ink: '#0f172a', sub: '#4b5565', font: 'gothic', r: 16 },
  { c1: '#b4235a', c2: '#fbeef3', c3: '#2a1a20', bg: '#fffafb', ink: '#2a1a20', sub: '#6a5560', font: 'batang', r: 32 },
  { c1: '#111111', c2: '#f3f3f1', c3: '#d4a017', bg: '#ffffff', ink: '#111111', sub: '#555555', font: 'impact', r: 4 },
  { c1: '#7a5230', c2: '#f4ede3', c3: '#2f4a3a', bg: '#fbf8f3', ink: '#2a2018', sub: '#665a4c', font: 'myeongjo', r: 12 },
  { c1: '#0f766e', c2: '#e6f4f2', c3: '#f97316', bg: '#ffffff', ink: '#0f1f1e', sub: '#4d5f5d', font: 'round', r: 36 },
  { c1: '#e8c468', c2: '#1d1d21', c3: '#ffffff', bg: '#121214', ink: '#f4f1ea', sub: '#aaa69c', font: 'serif', r: 8 },
  { c1: '#5b3fd0', c2: '#f1eefb', c3: '#111827', bg: '#ffffff', ink: '#151225', sub: '#565170', font: 'gothic', r: 24 },
  { c1: '#d92d20', c2: '#fdf0ee', c3: '#101828', bg: '#ffffff', ink: '#101828', sub: '#555c68', font: 'impact', r: 10 },
]
const hex = (s) => /^#[0-9a-f]{6}$/i.test(s || '')
export function makeTheme(t = {}) {
  const base = PALETTES[Math.floor(Math.random() * PALETTES.length)]
  const p = { ...base, ...Object.fromEntries(Object.entries(t).filter(([k, v]) => (['c1', 'c2', 'c3', 'bg', 'ink', 'sub'].includes(k) ? hex(v) : v != null))) }
  const [h, b] = FONTS[p.font] || FONTS.gothic
  return { c1: p.c1, c2: p.c2, c3: p.c3, bg: p.bg, ink: p.ink, sub: p.sub, hf: h, bf: b, r: Math.max(0, Math.min(48, Number(p.r) || 0)) }
}
export const lum = (c) => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(c || ''); if (!m) return 1; const [r, g, b] = m.slice(1).map((x) => { const v = parseInt(x, 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
export function themeVars(t) {
  if (!t) return {}
  return { '--c1': t.c1, '--c2': t.c2, '--c3': t.c3, '--soft': t.c2, '--bg': t.bg, '--ink': t.ink, '--sub': t.sub, '--hf': t.hf, '--bf': t.bf, '--r': t.r + 'px', '--on1': lum(t.c1) > 0.42 ? '#141414' : '#ffffff', '--line': lum(t.bg) > 0.4 ? 'rgba(0,0,0,.12)' : 'rgba(255,255,255,.18)' }
}

// ── 썸네일(1:1) 틀
export const THUMB_TYPES = [
  { key: 'product', label: '제품 강조형', desc: '상품만 크게, 깔끔한 배경' },
  { key: 'usage', label: '인물·사용컷', desc: '사용하는 장면' },
  { key: 'benefit', label: '혜택·가격 강조', desc: '할인·혜택 문구를 크게' },
  { key: 'usp', label: 'USP 포인트', desc: '핵심 장점 3가지' },
  { key: 'modelFull', label: '모델 전신컷', desc: '모델이 착용·사용한 전신' },
  { key: 'modelPart', label: '모델 부분컷', desc: '손·얼굴 가까이' },
  { key: 'promo', label: '텍스트 강조 프로모션', desc: '큰 글자 중심' },
  { key: 'cert', label: '인증마크 강조', desc: '인증·수상 표시 자리' },
]
export function buildThumb(type, c, ref) {
  const full = { id: uid(), t: 'img', src: ref, fit: type === 'product' || type === 'usp' || type === 'cert' ? 'contain' : 'cover', ...(c.imagePrompt ? { prompt: c.imagePrompt } : {}), s: { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', borderRadius: '0' } }
  const base = { ...col(0), padding: '0', width: W + 'px', height: W + 'px', minHeight: W + 'px', background: 'var(--soft)', position: 'relative', overflow: 'hidden' }
  const label = THUMB_TYPES.find((t) => t.key === type)?.label || '썸네일'
  const sec = (kids, s = {}) => ({ id: uid(), name: label, type: 'thumb', thumbType: type, s: { ...base, ...s }, kids: kids.filter(Boolean) })
  if (type === 'benefit') return sec([full, B(col(8, { position: 'absolute', left: '40px', top: '40px', padding: '24px 32px', borderRadius: 'var(--r)', background: 'var(--c1)' }), [T(c.badge || '특가', { ...hf, fontSize: '34px', fontWeight: 700, color: 'var(--on1)' }), T(c.title || '오늘만 이 가격', { ...hf, fontSize: '58px', lineHeight: 1.15, fontWeight: 700, color: 'var(--on1)' })], '혜택')])
  if (type === 'usp') return sec([{ ...full, s: { ...full.s, left: '30%', width: '70%' } }, B(col(16, { position: 'absolute', left: '40px', top: '0', bottom: '0', justifyContent: 'center', width: '46%' }), [H2(c.title || '', { fontSize: '50px' }), ...list(c.points).slice(0, 3).map((p) => T('✓ ' + p, { ...bf, fontSize: '30px', fontWeight: 600, color: 'var(--ink)', padding: '14px 20px', borderRadius: '12px', background: 'var(--bg)' }))], '장점')], { background: 'var(--soft)' })
  if (type === 'promo') return sec([{ ...full, s: { ...full.s, opacity: 0.9 } }, B({ position: 'absolute', left: '0', right: '0', bottom: '0', height: '46%', background: 'linear-gradient(180deg, rgba(0,0,0,0), rgba(0,0,0,.8))' }, []), B(col(8, { position: 'absolute', left: '44px', right: '44px', bottom: '44px' }), [T(c.badge || '', { ...bf, fontSize: '32px', fontWeight: 600, color: '#fff' }), T(c.title || '', { ...hf, fontSize: '84px', lineHeight: 1.1, fontWeight: 700, color: '#fff' })], '문구')])
  if (type === 'cert') return sec([full, B(row(12, { position: 'absolute', left: '36px', bottom: '36px' }), list(c.points).slice(0, 2).map((p) => T(p, { ...bf, fontSize: '26px', fontWeight: 600, color: 'var(--ink)', padding: '14px 22px', borderRadius: '999px', background: 'var(--bg)', border: '2px solid var(--ink)' })), '표시')], { background: '#fff' })
  return sec([full], { background: type === 'product' ? '#fff' : 'var(--soft)' })
}
