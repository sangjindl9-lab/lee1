// 상세페이지를 화면에 그린다. 편집기·내보내기·게시가 같은 렌더러를 쓴다.
import React, { useEffect, useRef, useState } from 'react'
import { icons } from 'lucide-react'
import { themeVars, W } from './builders.js'
import { mediaSrc } from './store.js'

export const Ic = ({ n, size = 16, sw = 1.5, style, className }) => { const C = icons[n] || icons.Square; return <C size={size} strokeWidth={sw} style={style} className={className} /> }

export const ANIMS = [
  { key: 'blink', label: '깜빡임' }, { key: 'slideIn', label: '슬라이드인', dir: true, dist: true }, { key: 'textColor', label: '글자색 변경', color: true, only: 'text' },
  { key: 'bgColor', label: '배경색 변경', color: true }, { key: 'typing', label: '타이핑', only: 'text' }, { key: 'barFill', label: '바 채우기' }, { key: 'shake', label: '흔들림' },
  { key: 'slideReveal', label: '슬라이드 리빌', dir: true }, { key: 'strike', label: '취소선', only: 'text' }, { key: 'pulse', label: '맥박' }, { key: 'zoomIn', label: '줌인' },
  { key: 'marquee', label: '흐르는 띠', only: 'text' }, { key: 'handDraw', label: '손그림 강조', color: true }, { key: 'stagger', label: '순차 페이드인', only: 'box' }, { key: 'countup', label: '숫자 카운트업', only: 'number' },
]
export const animFits = (a, node) => !a.only || (a.only === 'text' && node.t === 'text') || (a.only === 'box' && node.t === 'box' && (node.kids || []).length > 1) || (a.only === 'number' && node.t === 'text' && /\d/.test(node.text || ''))
export const animLength = (n) => (n.anim ? (n.anim.delay || 0) + (n.anim.dur || 0.8) * (['blink', 'pulse', 'shake'].includes(n.anim.type) ? 1 : 1) + (n.anim.type === 'stagger' ? (n.kids?.length || 0) * 0.18 : 0) : 0)

export const PAGE_CSS = `
.pg{position:relative;box-sizing:border-box;font-family:var(--bf);color:var(--ink);background:var(--bg);-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
.pg *{box-sizing:border-box}
.pg p,.pg h1,.pg h2,.pg h3,.pg small{margin:0;display:block;min-width:0}
.pg .nd-img{overflow:hidden;line-height:0}
.pg .nd-img>img,.pg .nd-img>video{display:block;width:100%;height:100%}
.pg .ph{display:flex;align-items:center;justify-content:center;width:100%;height:100%;min-height:160px;background:repeating-linear-gradient(135deg,rgba(128,128,128,.12) 0 14px,rgba(128,128,128,.05) 14px 28px);color:rgba(128,128,128,.9);font:500 22px/1.4 var(--bf)}
.pg [class*="a-"]{animation-duration:var(--dur,.8s);animation-delay:calc(var(--d,0s) - var(--t,0s));animation-play-state:var(--ap,running);animation-fill-mode:both;animation-timing-function:cubic-bezier(.2,.7,.2,1)}
.pg.noanim [class*="a-"],.pg .noanim [class*="a-"],.pg .noanim [class*="a-"]::after{animation:none!important}
.pg .a-blink{animation-name:a-blink;animation-iteration-count:3}
.pg .a-slideIn{animation-name:a-slideIn}
.pg .a-textColor{animation-name:a-textColor}
.pg .a-bgColor{animation-name:a-bgColor}
.pg .a-barFill{animation-name:a-barFill;transform-origin:left center}
.pg .a-shake{animation-name:a-shake}
.pg .a-slideReveal{animation-name:a-slideReveal}
.pg .a-strike{animation-name:a-strike;background-image:linear-gradient(currentColor,currentColor);background-repeat:no-repeat;background-position:0 55%;background-size:100% .08em}
.pg .a-pulse{animation-name:a-pulse;animation-iteration-count:3}
.pg .a-zoomIn{animation-name:a-zoomIn}
.pg .a-marquee{animation-name:a-marquee;animation-timing-function:linear;animation-iteration-count:infinite;will-change:transform}
.pg .a-handDraw:not(.free){position:relative}
.pg .a-handDraw{animation-name:a-none}
.pg .a-handDraw::after{content:"";position:absolute;inset:-10px -18px;border:.08em solid var(--ac,var(--c1));border-radius:52% 46% 56% 44%/58% 48% 52% 46%;transform:rotate(-2deg);pointer-events:none;animation:a-draw var(--dur,.8s) cubic-bezier(.2,.7,.2,1) calc(var(--d,0s) - var(--t,0s)) both;animation-play-state:var(--ap,running)}
.pg .a-stagger{animation-name:a-none}
.pg .a-stagger>*{animation:a-fadeUp var(--dur,.8s) cubic-bezier(.2,.7,.2,1) both;animation-delay:calc(var(--d,0s) - var(--t,0s) + var(--i,0) * .18s);animation-play-state:var(--ap,running)}
.pg .a-stagger>:nth-child(2){--i:1}.pg .a-stagger>:nth-child(3){--i:2}.pg .a-stagger>:nth-child(4){--i:3}.pg .a-stagger>:nth-child(5){--i:4}.pg .a-stagger>:nth-child(6){--i:5}.pg .a-stagger>:nth-child(7){--i:6}.pg .a-stagger>:nth-child(8){--i:7}
@keyframes a-none{from{opacity:1}to{opacity:1}}
@keyframes a-blink{0%,100%{opacity:1}50%{opacity:.15}}
@keyframes a-slideIn{from{opacity:0;transform:translate(var(--dx,0),var(--dy,40px))}}
@keyframes a-textColor{to{color:var(--ac,var(--c1))}}
@keyframes a-bgColor{to{background-color:var(--ac,var(--c1))}}
@keyframes a-barFill{from{transform:scaleX(0)}}
@keyframes a-shake{0%,100%{transform:translateX(0)}15%{transform:translateX(-10px) rotate(-1.5deg)}30%{transform:translateX(9px) rotate(1.5deg)}45%{transform:translateX(-7px)}60%{transform:translateX(5px)}80%{transform:translateX(-2px)}}
@keyframes a-slideReveal{from{clip-path:var(--clip,inset(0 100% 0 0))}to{clip-path:inset(0 0 0 0)}}
@keyframes a-strike{from{background-size:0% .08em}}
@keyframes a-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}
@keyframes a-zoomIn{from{opacity:0;transform:scale(.6)}}
@keyframes a-marquee{from{transform:translateX(0)}to{transform:translateX(-50%)}}
@keyframes a-draw{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(-20px -20px -20px -20px)}}
@keyframes a-fadeUp{from{opacity:0;transform:translateY(28px)}}
.pg .gfx{display:flex;align-items:center;justify-content:center;width:100%;height:100%;font-family:var(--hf);font-weight:700;line-height:1.1;text-align:center;white-space:nowrap;container-type:size}
.pg .gfx [class^="g-"],.pg .gfx svg *{animation-delay:calc(0s - var(--t,0s));animation-play-state:var(--ap,running)}
.pg .gfx .g-btn{display:flex;align-items:center;justify-content:center;gap:.4em;width:100%;height:100%;border-radius:999px;background:var(--gc,var(--c1));color:var(--gt,var(--on1));font-size:38cqh;animation:g-pulse 1.4s ease-in-out infinite}
.pg .gfx .g-badge{display:flex;align-items:center;justify-content:center;width:100%;height:100%;border-radius:14cqh;background:var(--gc,var(--c1));color:var(--gt,var(--on1));font-size:44cqh}
.pg .gfx .g-burst{display:flex;align-items:center;justify-content:center;width:100%;height:100%;background:var(--gc,var(--c3));color:var(--gt,#fff);font-size:26cqh;clip-path:polygon(50% 0,61% 12%,76% 6%,80% 21%,95% 24%,90% 39%,100% 50%,90% 61%,95% 76%,80% 79%,76% 94%,61% 88%,50% 100%,39% 88%,24% 94%,20% 79%,5% 76%,10% 61%,0 50%,10% 39%,5% 24%,20% 21%,24% 6%,39% 12%);animation:g-wobble 2.4s ease-in-out infinite}
.pg .gfx .g-ticket{display:flex;align-items:center;justify-content:center;width:100%;height:100%;background:radial-gradient(circle at 0 50%,transparent 12cqh,var(--gc,var(--c1)) 12.5cqh) left/51% 100% no-repeat,radial-gradient(circle at 100% 50%,transparent 12cqh,var(--gc,var(--c1)) 12.5cqh) right/51% 100% no-repeat;color:var(--gt,var(--on1));font-size:40cqh;animation:g-pulse 1.8s ease-in-out infinite}
.pg .gfx .g-bounce{display:flex;align-items:center;gap:.3em;color:var(--gc,var(--c1));font-size:50cqh;animation:g-bounce 1s ease-in-out infinite}
.pg .gfx .g-price{display:flex;align-items:baseline;gap:.35em;color:var(--gc,var(--c1));font-size:60cqh;font-variant-numeric:tabular-nums}
.pg .gfx .g-price s{font-size:.5em;font-weight:500;color:var(--sub)}
.pg .gfx svg .g-path{stroke-dasharray:400;stroke-dashoffset:400;animation:g-dash 1.8s ease-out infinite}
@keyframes g-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.05)}}
@keyframes g-wobble{0%,100%{transform:rotate(-6deg)}50%{transform:rotate(6deg)}}
@keyframes g-bounce{0%,100%{transform:translateY(0)}50%{transform:translateY(-12%)}}
@keyframes g-dash{0%{stroke-dashoffset:400}60%,100%{stroke-dashoffset:0}}
`

export const GFX = [
  { key: 'buy', cat: 'cta', label: '구매하기 버튼', text: '지금 구매하기', w: 420, h: 104, dur: 1.4, kind: 'btn', icon: 'ShoppingBag' },
  { key: 'cart', cat: 'cta', label: '장바구니 버튼', text: '장바구니 담기', w: 420, h: 104, dur: 1.4, kind: 'btn', icon: 'ShoppingCart' },
  { key: 'click', cat: 'cta', label: '클릭 유도', text: '여기를 눌러보세요', w: 420, h: 72, dur: 1, kind: 'bounce', icon: 'MousePointerClick' },
  { key: 'arrow', cat: 'cta', label: '손그림 화살표', text: '', w: 220, h: 160, dur: 1.8, kind: 'arrow' },
  { key: 'circle', cat: 'cta', label: '손그림 동그라미', text: '', w: 320, h: 160, dur: 1.8, kind: 'ring' },
  { key: 'sale', cat: 'sale', label: '세일 스티커', text: 'SALE', w: 200, h: 200, dur: 2.4, kind: 'burst' },
  { key: 'coupon', cat: 'sale', label: '쿠폰', text: '10% 쿠폰', w: 340, h: 120, dur: 1.8, kind: 'ticket' },
  { key: 'oneplus', cat: 'sale', label: '1+1', text: '1+1', w: 180, h: 180, dur: 2.4, kind: 'burst' },
  { key: 'free', cat: 'sale', label: '무료배송', text: '무료배송', w: 240, h: 84, dur: 0, kind: 'badge' },
  { key: 'best', cat: 'sale', label: '베스트', text: 'BEST', w: 180, h: 84, dur: 0, kind: 'badge' },
  { key: 'today', cat: 'pay', label: '오늘출발', text: '오늘출발', w: 240, h: 84, dur: 0, kind: 'badge' },
  { key: 'price', cat: 'pay', label: '가격 표시', text: '39,000원|29,900원', w: 460, h: 96, dur: 0, kind: 'price' },
  { key: 'pay', cat: 'pay', label: '결제하기 버튼', text: '바로 결제', w: 360, h: 104, dur: 1.4, kind: 'btn', icon: 'CreditCard' },
]
export const GFX_CATS = [['cta', '구매 CTA·클릭 유도'], ['sale', '할인·쿠폰·혜택'], ['pay', '결제·가격·주문']]
export const SHAPES = [['circle', '원'], ['rect', '사각형'], ['rectLine', '테두리 사각형'], ['circleLine', '테두리 원'], ['line', '선'], ['arrow', '화살표'], ['arrow2', '양방향 화살표'], ['callout', '지시선']]

export function Shape({ shape, color = 'currentColor', sw = 4 }) {
  const p = { fill: 'none', stroke: color, strokeWidth: sw, vectorEffect: 'non-scaling-stroke', strokeLinecap: 'round', strokeLinejoin: 'round' }
  const body = {
    circle: <ellipse cx="50" cy="50" rx="50" ry="50" fill={color} />,
    rect: <rect width="100" height="100" fill={color} />,
    rectLine: <rect x="1" y="1" width="98" height="98" {...p} />,
    circleLine: <ellipse cx="50" cy="50" rx="48" ry="48" {...p} />,
    line: <path d="M0 50H100" {...p} />,
    arrow: <path d="M0 50H98M80 20L98 50L80 80" {...p} />,
    arrow2: <path d="M2 50H98M80 20L98 50L80 80M20 20L2 50L20 80" {...p} />,
    callout: <><path d="M6 92L60 30H100" {...p} /><circle cx="6" cy="92" r="5" fill={color} /></>,
  }[shape]
  return <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ display: 'block', width: '100%', height: '100%', overflow: 'visible' }}>{body}</svg>
}

function Gfx({ node }) {
  const g = GFX.find((x) => x.key === node.gfx) || GFX[0]
  const text = node.text ?? g.text
  const vars = { ...(node.s?.color ? { '--gc': node.s.color } : {}) }
  let body
  if (g.kind === 'btn') body = <div className="g-btn">{g.icon && <Ic n={g.icon} size="1em" sw={2} />}<span>{text}</span></div>
  else if (g.kind === 'badge') body = <div className="g-badge">{text}</div>
  else if (g.kind === 'burst') body = <div className="g-burst">{text}</div>
  else if (g.kind === 'ticket') body = <div className="g-ticket">{text}</div>
  else if (g.kind === 'bounce') body = <div className="g-bounce"><Ic n={g.icon} size="1em" sw={2} /><span>{text}</span></div>
  else if (g.kind === 'price') { const [a, b] = String(text).split('|'); body = <div className="g-price">{b ? <s>{a}</s> : null}<span>{b || a}</span></div> }
  else if (g.kind === 'arrow') body = <svg viewBox="0 0 110 80" style={{ width: '100%', height: '100%', overflow: 'visible' }}><path className="g-path" d="M6 10C30 60 60 66 96 52M80 38L98 52L78 66" fill="none" stroke={node.s?.color || 'var(--c1)'} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /></svg>
  else body = <svg viewBox="0 0 160 80" preserveAspectRatio="none" style={{ width: '100%', height: '100%', overflow: 'visible' }}><path className="g-path" d="M80 6C30 4 6 22 8 42C10 64 50 76 86 74C126 72 154 58 152 36C150 16 112 4 70 8" fill="none" stroke={node.s?.color || 'var(--c1)'} strokeWidth="4" strokeLinecap="round" vectorEffect="non-scaling-stroke" /></svg>
  return <div className="gfx" style={vars}>{body}</div>
}

function useClock(active, key) {
  const [t, setT] = useState(0)
  useEffect(() => {
    if (!active) return
    let raf; const t0 = performance.now()
    const tick = () => { const e = (performance.now() - t0) / 1000; setT(e); if (e < 12) raf = requestAnimationFrame(tick) }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [active, key])
  return t
}
const ease = (x) => 1 - Math.pow(1 - x, 3)
function JsAnimText({ node, ctx }) {
  const a = node.anim
  const live = useClock(ctx.t == null && !ctx.noAnim, ctx.playKey)
  const t = ctx.noAnim ? 1e9 : ctx.t ?? live
  const k = Math.max(0, Math.min(1, (t - (a.delay || 0)) / (a.dur || 1)))
  const text = node.text || ''
  if (a.type === 'typing') { const n = Math.round(text.length * k); return <>{text.slice(0, n)}<span style={{ opacity: 0 }}>{text.slice(n)}</span></> }
  return text.replace(/\d[\d,]*(\.\d+)?/, (m) => { const dec = (m.split('.')[1] || '').length; const v = Number(m.replace(/,/g, '')) * ease(k); return m.includes(',') ? Math.round(v).toLocaleString('ko-KR') : v.toFixed(dec) })
}

function VideoEl({ node, src, ctx, style }) {
  const ref = useRef(null)
  useEffect(() => {
    const v = ref.current; if (!v) return
    v.playbackRate = node.speed || 1
    const a = node.trim?.[0] || 0, b = node.trim?.[1] || 0
    if (ctx.t != null) { const d = (b || v.duration || 1) - a; try { v.pause(); v.currentTime = a + ((ctx.t * (node.speed || 1)) % Math.max(0.1, d)) } catch {} ; return }
    const on = () => { if (b && v.currentTime >= b) v.currentTime = a }
    v.addEventListener('timeupdate', on)
    return () => v.removeEventListener('timeupdate', on)
  })
  return <video ref={ref} src={src} muted loop playsInline autoPlay={ctx.t == null} style={style} />
}

const DIR = { up: [0, 1], down: [0, -1], left: [1, 0], right: [-1, 0] }
const CLIP = { right: 'inset(0 100% 0 0)', left: 'inset(0 0 0 100%)', down: 'inset(0 0 100% 0)', up: 'inset(100% 0 0 0)' }
function animProps(node) {
  const a = node.anim
  if (!a || a.type === 'typing' || a.type === 'countup') return { cls: '', vars: {} }
  const d = DIR[a.dir || 'up'], dist = a.dist ?? 40
  return { cls: ' a-' + a.type, vars: { '--dur': (a.dur ?? 0.8) + 's', '--d': (a.delay || 0) + 's', '--dx': d[0] * dist + 'px', '--dy': d[1] * dist + 'px', ...(a.color ? { '--ac': a.color } : {}), ...(a.type === 'slideReveal' ? { '--clip': CLIP[a.dir || 'right'] } : {}) } }
}
const filterOf = (f) => (f ? [f.brightness != null && f.brightness !== 100 && `brightness(${f.brightness}%)`, f.contrast != null && f.contrast !== 100 && `contrast(${f.contrast}%)`, f.saturate != null && f.saturate !== 100 && `saturate(${f.saturate}%)`, f.gray && `grayscale(${f.gray}%)`, f.blur && `blur(${f.blur}px)`, f.sepia && `sepia(${f.sepia}%)`].filter(Boolean).join(' ') : '')

export function NodeView({ node, ctx }) {
  const { cls, vars } = animProps(node)
  const fr = node.free
  const style = { ...node.s, ...vars, ...(fr ? { position: 'absolute', left: fr.x + 'px', top: fr.y + 'px', width: fr.w + 'px', height: fr.h + 'px', transform: `rotate(${fr.r || 0}deg)`, zIndex: node.z ?? 5, margin: 0, flexShrink: 0 } : {}) }
  const common = { 'data-id': node.id, className: 'nd nd-' + node.t + cls + (fr ? ' free' : '') }
  if (ctx.hide && (node.t === 'text' || node.t === 'img' || node.t === 'video')) style.visibility = 'hidden'
  if (node.t === 'box') return <div {...common} style={style}>{(node.kids || []).map((k) => <NodeView key={k.id} node={k} ctx={ctx} />)}</div>
  if (node.t === 'text') {
    const Tag = node.tag || 'p'
    const editing = ctx.editing === node.id
    const js = node.anim && (node.anim.type === 'typing' || node.anim.type === 'countup') && !editing
    if (fr && !node.s?.height) style.height = 'auto'
    return <Tag {...common} style={style} contentEditable={editing || undefined} suppressContentEditableWarning spellCheck={false}
      ref={editing ? (el) => { if (el && document.activeElement !== el) { el.focus(); const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r) } } : undefined}
      onBlur={editing ? (e) => ctx.onText?.(node.id, e.currentTarget.innerText.replace(/\n$/, '')) : undefined}
      onKeyDown={editing ? (e) => { if (e.key === 'Escape') e.currentTarget.blur(); e.stopPropagation() } : undefined}>
      {js ? <JsAnimText node={node} ctx={ctx} /> : node.text}
    </Tag>
  }
  if (node.t === 'img' || node.t === 'video') {
    const src = mediaSrc(ctx.project, node.src)
    const c = node.crop || { x: 50, y: 50, z: 1 }
    const orig = node.fit === 'none'
    const inner = { objectFit: orig ? 'contain' : node.fit || 'cover', objectPosition: `${c.x}% ${c.y}%`, transformOrigin: `${c.x}% ${c.y}%`, transform: `scale(${c.z || 1}) scaleX(${node.flipX ? -1 : 1}) scaleY(${node.flipY ? -1 : 1})`, filter: filterOf(node.filter) || undefined, ...(orig ? { height: 'auto' } : {}) }
    if (orig) style.height = 'auto'
    return <div {...common} style={style}>{!src ? <div className="ph">사진을 넣어 주세요</div> : node.t === 'video' ? <VideoEl node={node} src={src} ctx={ctx} style={inner} /> : <img src={src} alt="" draggable={false} style={inner} />}</div>
  }
  if (node.t === 'icon') { const C = icons[node.icon] || icons.Circle; return <div {...common} style={{ display: 'flex', flexShrink: 0, ...style }}><C strokeWidth={node.sw || 1.75} style={{ width: '100%', height: '100%' }} /></div> }
  if (node.t === 'shape') return <div {...common} style={style}><Shape shape={node.shape} color={node.s?.color || 'var(--c1)'} sw={node.sw || 4} /></div>
  if (node.t === 'gfx') return <div {...common} style={style}><Gfx node={node} /></div>
  return null
}

export function SectionView({ sec, ctx }) {
  const off = sec.animOff || ctx.noAnim
  return <section data-id={sec.id} data-sec={sec.id} className={'sec' + (off ? ' noanim' : '')} style={sec.s}>
    {(sec.kids || []).map((k) => <NodeView key={k.id} node={k} ctx={off ? { ...ctx, noAnim: true } : ctx} />)}
  </section>
}

// t를 주면 그 시각의 한 장면으로 멈춘다(움직이는 이미지 내보내기용).
export function Page({ project, sections, ctx = {}, t, style, pageRef }) {
  const frozen = t != null
  return <div ref={pageRef} className="pg" style={{ width: W + 'px', ...themeVars(project.theme), ...(frozen ? { '--t': t + 's', '--ap': 'paused' } : {}), ...style }}>
    {(sections || project.sections).map((s) => <SectionView key={s.id + ':' + (ctx.playKeys?.[s.id] || 0)} sec={s} ctx={{ ...ctx, project, t, playKey: ctx.playKeys?.[s.id] || 0 }} />)}
  </div>
}
export const secAnimLength = (sec) => { let m = 0; const f = (n) => { m = Math.max(m, animLength(n)); if (n.t === 'gfx') m = Math.max(m, GFX.find((g) => g.key === n.gfx)?.dur || 0); if (n.t === 'video') m = Math.max(m, 3); if (n.anim?.type === 'marquee') m = Math.max(m, Math.min(n.anim.dur || 8, 6)); (n.kids || []).forEach(f) }; (sec.kids || []).forEach(f); return sec.animOff ? 0 : m }
