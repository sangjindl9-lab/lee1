import React, { useEffect, useRef, useState } from 'react'
import { app, useApp, go, toast, hasAI, newProject, saveProject, openProject, uid, dataToMedia, patchProject, mediaSrc, loadImg, flushSave, addMedia, fileToMedia, download, blobURL, safeName } from './store.js'
import { Ic } from './render.jsx'
import { Field, Seg, Slider, Spinner, Modal, pickFiles, openDialog, closeDialog } from './ui.jsx'
import { PlanHeader, ProductFields, usePlan, Settings } from './Home.jsx'
import { shortsAngles, shortsScript, aiImage, imagePrompt, tts, aiJSON } from './ai.js'
import { drawCover, MOTIONS, recMime } from './motion.js'

const VW = 720, VH = 1280
const TEMPLATES = ['이슈 헤드라인', '문제 해결형', '비교형', '언박싱']
const VOICES = ['여성1', '여성2', '남성1', '남성2']
const BGMS = ['없음', '잔잔한', '경쾌한', '세련된']
const TRANS = [['cut', '컷', 0], ['dissolve', '디졸브', 0.3], ['slide', '슬라이드', 0.5]]
const SUB0 = { color: '#ffffff', bg: '#000000', bgOn: true, size: 54, weight: 700, outline: 0, outlineColor: '#000000', pos: 'bottom', karaoke: true, hi: '#ffd43b' }
const mkCut = (c) => ({ id: uid(), kind: 'image', sub: '', scene: '', sfx: '', dur: 3.5, motion: 'in', trans: 'cut', audio: null, ...c })

// ── 화면 그리기
export function layout(cuts) { let t = 0; const starts = cuts.map((c) => { const s = t; t += c.dur; return s }); return { starts, total: t } }
function wrap(g, text, max) { const out = []; for (const para of String(text).split('\n')) { let line = ''; for (const w of para.split(' ')) { const tryL = line ? line + ' ' + w : w; if (g.measureText(tryL).width <= max) line = tryL; else { if (line) out.push(line); if (g.measureText(w).width > max) { let cur = ''; for (const ch of w) { if (g.measureText(cur + ch).width > max) { out.push(cur); cur = ch } else cur += ch } line = cur } else line = w } } if (line) out.push(line) } return out }
function rr(g, x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); g.closePath() }
function drawCut(g, cut, el, k, tl, playing) {
  if (!el) { g.fillStyle = '#222'; g.fillRect(0, 0, VW, VH); return }
  if (cut.kind === 'video') { const d = el.duration || 1; const want = tl % d; if (Math.abs(el.currentTime - want) > 0.3) { try { el.currentTime = want } catch {} } if (playing && el.paused) el.play().catch(() => {}); if (!playing && !el.paused) el.pause(); drawCover(g, el, VW, VH, 0, 'none') } else drawCover(g, el, VW, VH, k, cut.motion)
}
function drawSub(g, sh, cut, k) {
  const s = { ...SUB0, ...sh.sub, ...(cut.subStyle || {}) }; if (!cut.sub) return
  g.font = `${s.weight} ${s.size}px 'Pretendard Variable', Pretendard, sans-serif`; g.textBaseline = 'middle'; g.textAlign = 'left'
  const lines = wrap(g, cut.sub, VW - 120); const lh = s.size * 1.38; const H = lines.length * lh
  const y0 = s.pos === 'top' ? 170 : s.pos === 'middle' ? (VH - H) / 2 : VH - 250 - H
  const words = cut.sub.split(/\s+/).length; let seen = 0; const lit = s.karaoke ? Math.ceil(words * Math.min(1, k * 1.15)) : words
  lines.forEach((ln, i) => {
    const w = g.measureText(ln).width; const x = (VW - w) / 2; const y = y0 + i * lh + lh / 2
    if (s.bgOn) { g.fillStyle = s.bg; g.globalAlpha = 0.6; rr(g, x - 22, y - lh / 2 + 4, w + 44, lh - 6, 14); g.fill(); g.globalAlpha = 1 }
    let cx = x
    for (const word of ln.split(' ')) { const ww = g.measureText(word).width; if (s.outline > 0) { g.lineWidth = s.outline * 2; g.strokeStyle = s.outlineColor; g.lineJoin = 'round'; g.strokeText(word, cx, y) } g.fillStyle = s.karaoke && seen < lit ? s.hi : s.color; if (!s.karaoke) g.fillStyle = s.color; g.fillText(word, cx, y); seen++; cx += ww + g.measureText(' ').width }
  })
}
export function drawFrame(g, sh, els, t, { subs = true, playing = false } = {}) {
  const { starts, total } = layout(sh.cuts); if (!sh.cuts.length) { g.fillStyle = '#111'; g.fillRect(0, 0, VW, VH); return }
  const tt = Math.max(0, Math.min(total - 0.001, t)); let i = starts.findIndex((s, j) => tt >= s && tt < s + sh.cuts[j].dur); if (i < 0) i = sh.cuts.length - 1
  const cut = sh.cuts[i]; const tl = tt - starts[i]; const k = tl / cut.dur
  const fr = sh.frame || {}; const pad = fr.pad || 0
  g.save(); g.fillStyle = fr.bg || '#000'; g.fillRect(0, 0, VW, VH)
  if (pad || fr.radius) { rr(g, pad, pad * 1.6, VW - pad * 2, VH - pad * 3.2, fr.radius || 0); g.clip() }
  const td = TRANS.find((x) => x[0] === cut.trans)?.[2] || 0
  if (i > 0 && td && tl < td) { const p = tl / td; const prev = sh.cuts[i - 1]
    if (cut.trans === 'dissolve') { drawCut(g, prev, els.get(prev.id), 1, prev.dur, false); g.globalAlpha = p; drawCut(g, cut, els.get(cut.id), k, tl, playing); g.globalAlpha = 1 }
    else { const e = 1 - Math.pow(1 - p, 3); g.save(); g.translate(-VW * e, 0); drawCut(g, prev, els.get(prev.id), 1, prev.dur, false); g.restore(); g.save(); g.translate(VW * (1 - e), 0); drawCut(g, cut, els.get(cut.id), k, tl, playing); g.restore() }
  } else drawCut(g, cut, els.get(cut.id), k, tl, playing)
  g.restore()
  if (fr.border) { g.lineWidth = fr.border; g.strokeStyle = fr.borderColor || '#fff'; rr(g, pad + fr.border / 2, pad * 1.6 + fr.border / 2, VW - pad * 2 - fr.border, VH - pad * 3.2 - fr.border, fr.radius || 0); g.stroke() }
  if (subs) drawSub(g, sh, cut, cut.audioDur ? Math.min(1, tl / cut.audioDur) : k)
}
async function loadEls(p, cuts, cache) {
  for (const c of cuts) { const src = mediaSrc(p, c.src); const key = c.id + '|' + c.src; if (cache.get(c.id)?._key === key) continue
    try { let el; if (c.kind === 'video') { el = document.createElement('video'); el.muted = true; el.loop = true; el.playsInline = true; el.src = src; await new Promise((r) => { el.onloadeddata = r; el.onerror = r }) } else el = await loadImg(src); el._key = key; cache.set(c.id, el) } catch {} }
}

// ── 소리: 나레이션 + 합성한 배경음악·효과음
function tone(ctx, out, t, f, d, type, vol) { if (t < ctx.currentTime - 0.05) return; const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.value = f; g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(out); o.start(t); o.stop(t + d + 0.05) }
const CH = [[261.6, 329.6, 392], [220, 261.6, 329.6], [174.6, 220, 261.6], [196, 246.9, 293.7]]
function bgm(ctx, out, kind, t0, from, total) {
  if (kind === '없음') return
  for (let bar = Math.floor(from / 2); bar * 2 < total; bar++) { const c = CH[bar % 4]; const bt = t0 + bar * 2 - from
    if (kind === '잔잔한') c.forEach((f, i) => tone(ctx, out, bt + i * 0.05, f, 2.3, 'sine', 0.16))
    else if (kind === '경쾌한') for (let s = 0; s < 8; s++) tone(ctx, out, bt + s * 0.25, c[s % 3] * (s % 4 === 3 ? 2 : 1), 0.24, 'triangle', 0.14)
    else { for (let s = 0; s < 4; s++) tone(ctx, out, bt + s * 0.5, c[0] / 2, 0.42, 'triangle', 0.22); [0.25, 1.25].forEach((o) => c.forEach((f) => tone(ctx, out, bt + o, f, 0.3, 'sine', 0.09))) }
  }
}
function sfx(ctx, out, kind, t) {
  if (t < ctx.currentTime - 0.05) return
  if (kind === '팝') { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(680, t); o.frequency.exponentialRampToValueAtTime(180, t + 0.12); g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16); o.connect(g).connect(out); o.start(t); o.stop(t + 0.2) }
  else if (kind === '딩') { tone(ctx, out, t, 1318.5, 0.9, 'sine', 0.3); tone(ctx, out, t, 1975.5, 0.6, 'sine', 0.12) }
  else if (kind === '휙') { const n = ctx.createBuffer(1, ctx.sampleRate * 0.4, ctx.sampleRate); const d = n.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; const s = ctx.createBufferSource(); s.buffer = n; const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.Q.value = 1.2; f.frequency.setValueAtTime(400, t); f.frequency.exponentialRampToValueAtTime(4200, t + 0.3); const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.4, t + 0.12); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.36); s.connect(f).connect(g).connect(out); s.start(t); s.stop(t + 0.4) }
}
const bufCache = new Map()
async function schedule(ctx, out, sh, from, on) {
  const { starts, total } = layout(sh.cuts); const vol = { voice: 1, bgm: 0.3, sfx: 0.6, ...(sh.vol || {}) }
  const mk = (v) => { const g = ctx.createGain(); g.gain.value = v; g.connect(out); return g }
  const gv = mk(vol.voice), gb = mk(vol.bgm), gs = mk(vol.sfx)
  const bufs = await Promise.all(sh.cuts.map(async (c) => { if (!c.audio || !on.voice) return null; if (!bufCache.has(c.audio)) bufCache.set(c.audio, fetch(c.audio).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b)).catch(() => null)); return bufCache.get(c.audio) }))
  const t0 = ctx.currentTime + 0.08
  sh.cuts.forEach((c, i) => { const at = starts[i] - from
    if (bufs[i] && at + bufs[i].duration > 0) { const s = ctx.createBufferSource(); s.buffer = bufs[i]; s.connect(gv); s.start(t0 + Math.max(0, at), Math.max(0, -at)) }
    if (on.sfx && c.sfx && at >= 0) sfx(ctx, gs, c.sfx, t0 + at) })
  if (on.bgm) bgm(ctx, gb, sh.bgm || '없음', t0, from, total)
  return t0
}
const audioDur = async (data) => { try { const c = new (window.AudioContext || window.webkitAudioContext)(); const b = await c.decodeAudioData(await (await fetch(data)).arrayBuffer()); c.close(); return b.duration } catch { return 0 } }
async function narrate(cuts, voice, onStep) {
  const out = []
  for (let i = 0; i < cuts.length; i++) { const c = cuts[i]; onStep?.(i); if (!c.sub.trim()) { out.push({ ...c, audio: null, audioDur: 0 }); continue }
    try { const audio = await tts(c.sub, voice); const d = await audioDur(audio); out.push({ ...c, audio, audioDur: d, dur: Math.max(2, +(d + 0.45).toFixed(2)) }) } catch (e) { if (i === 0) toast('나레이션을 만들지 못했습니다 — ' + e.message); out.push({ ...c, audio: null, audioDur: 0 }) } }
  return out
}

// ── 기획 화면
export function ShortsPlan() {
  const draft = useApp((s) => s.route.draft)
  const { v, set, loading, photos } = usePlan(draft)
  const [step, setStep] = useState(1); const [busy, setBusy] = useState(null)
  const [ang, setAng] = useState(null); const [ai, setAi] = useState(0); const [hook, setHook] = useState(''); const [tpl, setTpl] = useState(TEMPLATES[0]); const [secs, setSecs] = useState(20)
  const [script, setScript] = useState(null); const [imgs, setImgs] = useState(null)
  const product = { ...v, features: v.features.map((f) => f.trim()).filter(Boolean) }
  const stills = photos.filter((p) => p.kind !== 'video'), vids = photos.filter((p) => p.kind === 'video')
  const toPlan = async () => { if (!v.name.trim()) return toast('상품명을 적어 주세요'); setStep(2); if (ang) return; setBusy('소구점을 찾고 있습니다'); try { const r = await shortsAngles(product, stills.map((p) => p.src)); setAng(r); setHook(r.hooks[0] || '') } catch (e) { toast(e.message); setAng({ angles: [{ who: product.target || '구매자', what: product.features[0] || '' }], hooks: [] }) } setBusy(null) }
  const makeScript = async (auto) => { setBusy('기획서를 쓰고 있습니다'); try { const a = ang.angles[auto ? 0 : ai] || ang.angles[0]; const r = await shortsScript(product, { angle: a, hook: auto ? ang.hooks[0] || hook : hook, template: auto ? TEMPLATES[0] : tpl, seconds: secs }, stills.map((p) => p.src)); setScript(r); setStep(3) } catch (e) { toast(e.message) } setBusy(null) }
  const makeImages = async () => {
    setBusy('컷 이미지를 준비하고 있습니다'); const out = []
    for (let i = 0; i < script.cuts.length; i++) { const c = script.cuts[i]
      if (vids[i]) { out.push({ kind: 'video', src: vids[i].src, thumb: vids[i].thumb }); continue }
      let src = stills.length ? stills[i % stills.length].src : null
      if (hasAI() && stills.length) { setBusy(`컷 이미지 ${i + 1}/${script.cuts.length}`); try { src = await aiImage({ prompt: imagePrompt({ product }, `${c.scene}. 세로 9:16 쇼츠 화면, 위아래에 자막이 들어갈 여백`), refs: stills.slice(0, 2).map((p) => p.src), ratio: '9:16', pref: 'default' }) } catch (e) { if (i === 0) toast('사진 생성에 실패해 올린 사진을 씁니다 — ' + e.message) } }
      out.push({ kind: 'image', src }) }
    setImgs(out); setStep(4); setBusy(null)
  }
  const finish = async () => {
    setBusy('영상과 나레이션을 만들고 있습니다')
    try {
      const p = newProject('shorts', { name: (product.name || '상품') + ' 쇼츠', product })
      p.media = photos.map((m) => ({ id: uid(), at: Date.now(), kind: m.kind || 'upload', purpose: m.purpose || 'product', src: m.src, thumb: m.thumb, w: m.w, h: m.h, name: m.name }))
      let cuts = []
      for (let i = 0; i < script.cuts.length; i++) { const im = imgs[i]; if (!im?.src) continue; let m = p.media.find((x) => x.src === im.src); if (!m) { m = im.kind === 'video' ? { id: uid(), at: Date.now(), kind: 'video', purpose: 'product', src: im.src, thumb: im.thumb, name: '영상 컷' } : { id: uid(), at: Date.now(), ...(await dataToMedia(im.src)), kind: 'ai', purpose: 'product', name: 'AI 컷' }; p.media.unshift(m) } cuts.push(mkCut({ ...script.cuts[i], kind: im.kind, src: 'm:' + m.id, motion: MOTIONS[i % 4][0], trans: i === 0 ? 'cut' : i % 3 === 0 ? 'dissolve' : 'cut' })) }
      if (hasAI()) cuts = await narrate(cuts, script.voice, (i) => setBusy(`나레이션 ${i + 1}/${cuts.length}`))
      p.shorts = { cuts, bgm: script.bgm, voice: script.voice, sub: { ...SUB0 }, frame: { bg: '#000000', pad: 0, radius: 0 }, vol: { voice: 1, bgm: 0.3, sfx: 0.6 }, template: tpl }
      p.chat.push({ id: uid(), role: 'ai', at: Date.now(), text: `컷 ${cuts.length}개로 쇼츠를 만들었습니다. 타임라인에서 씬을 누르면 자막·움직임·전환을 바꿀 수 있습니다${cuts.some((c) => c.audio) ? '' : '. 나레이션 음성은 AI 키가 있을 때 만들어집니다'}` })
      await saveProject(p); openProject(p, 'shorts')
    } catch (e) { toast(e.message); setBusy(null) }
  }
  if (loading) return <div className="form"><PlanHeader title="사진을 살펴보고 있습니다" /><div className="steps-bar"><i style={{ width: '45%' }} /></div></div>
  const total = script ? script.cuts.reduce((a, c) => a + c.dur, 0) : 0
  return <div className="main" style={{ height: '100%' }}><div className="form">
    <PlanHeader title={['상품 정보', '영상 기획', '기획서', '컷 이미지'][step - 1]} sub={['상품 정보와 사진·영상을 확인해 주세요', '누구에게 무엇을 내세울지 정합니다', '컷마다 자막과 장면을 확인하고 고쳐 주세요', '이미지를 확인하고 영상을 만듭니다'][step - 1]} />
    {busy && <div className="card row" style={{ padding: 16 }}><Spinner />{busy}</div>}
    {step === 1 && <><div className="maker-photos" style={{ padding: 0 }}>{photos.map((p, i) => <div className="pthumb" key={i}><img src={p.thumb || p.src} alt="" />{p.kind === 'video' && <span className="tag">영상</span>}</div>)}</div><ProductFields v={v} set={set} /><div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn primary lg" onClick={toPlan}>다음<Ic n="ArrowRight" /></button></div></>}
    {step === 2 && ang && <>
      <div className="grp"><span className="label" style={{ margin: 0 }}>소구점</span>{ang.angles.map((a, i) => <label key={i} className="card row" style={{ padding: 12, cursor: 'pointer', boxShadow: ai === i ? 'inset 0 0 0 1.5px var(--ink)' : undefined }}><input type="radio" name="ang" checked={ai === i} onChange={() => setAi(i)} /><span><b style={{ fontWeight: 500 }}>{a.who}</b>에게 — {a.what}</span></label>)}</div>
      <div className="grp"><span className="label" style={{ margin: 0 }}>첫 문장(후킹) — 영상 시작 3초 안에 나옵니다</span>{ang.hooks.map((h, i) => <button key={i} className="card" style={{ padding: 12, textAlign: 'left', boxShadow: hook === h ? 'inset 0 0 0 1.5px var(--ink)' : undefined }} onClick={() => setHook(h)}>{h}</button>)}<input className="input" value={hook} onChange={(e) => setHook(e.target.value)} placeholder="직접 쓰기" /></div>
      <div className="grp"><span className="label" style={{ margin: 0 }}>템플릿</span><div className="row wrap"><Seg value={tpl} onChange={setTpl} options={TEMPLATES.map((t) => [t, t])} /></div></div>
      <div className="grp"><span className="label" style={{ margin: 0 }}>길이</span><Seg value={secs} onChange={setSecs} options={[[15, '15초'], [20, '20초'], [30, '30초']]} /></div>
      <div className="row between"><button className="btn" onClick={() => setStep(1)}><Ic n="ArrowLeft" />이전</button><div className="row"><button className="btn" disabled={!!busy} onClick={() => makeScript(true)}>AI에게 맡기기</button><button className="btn primary lg" disabled={!!busy || !hook.trim()} onClick={() => makeScript(false)}>기획서 만들기</button></div></div></>}
    {step === 3 && script && <>
      <div className="three"><Field label="배경음악"><select className="select" value={script.bgm} onChange={(e) => setScript({ ...script, bgm: e.target.value })}>{BGMS.map((b) => <option key={b}>{b}</option>)}</select></Field><Field label="나레이션 목소리"><select className="select" value={script.voice} onChange={(e) => setScript({ ...script, voice: e.target.value })}>{VOICES.map((b) => <option key={b}>{b}</option>)}</select></Field><Field label="총 길이"><div className="input mono" style={{ display: 'flex', alignItems: 'center' }}>{total.toFixed(1)}초 · {script.cuts.length}컷</div></Field></div>
      {script.cuts.map((c, i) => { const up = (patch) => setScript({ ...script, cuts: script.cuts.map((x, j) => (j === i ? { ...x, ...patch } : x)) }); return <div key={i} className="card col" style={{ padding: 16 }}><div className="row between"><span className="mono muted">컷 {i + 1}</span><button className="ibtn" onClick={() => setScript({ ...script, cuts: script.cuts.filter((_, j) => j !== i) })} aria-label="컷 삭제"><Ic n="Trash" /></button></div><Field label="자막 문장"><input className="input" value={c.sub} onChange={(e) => up({ sub: e.target.value })} /></Field><Field label="장면 설명" hint="실제 상품과 다르면 여기서 바로잡아 주세요"><input className="input" value={c.scene} onChange={(e) => up({ scene: e.target.value })} /></Field><div className="two"><Field label="효과음"><select className="select" value={c.sfx} onChange={(e) => up({ sfx: e.target.value })}><option value="">없음</option><option>휙</option><option>팝</option><option>딩</option></select></Field><Field label="길이(초)"><input className="input mono" type="number" step="0.5" min="1.5" max="10" value={c.dur} onChange={(e) => up({ dur: Number(e.target.value) || 3 })} /></Field></div></div> })}
      <div className="row between"><button className="btn" onClick={() => setStep(2)}><Ic n="ArrowLeft" />이전</button><button className="btn primary lg" disabled={!!busy} onClick={makeImages}>이미지 만들기</button></div></>}
    {step === 4 && imgs && <>
      <div className="four">{imgs.map((im, i) => <div key={i} className="tile mtile" style={{ aspectRatio: '9/16', cursor: 'default' }}>{im.src ? (im.kind === 'video' ? <img src={im.thumb} alt="" /> : <img src={im.src} alt="" />) : <span className="muted">사진 없음</span>}<span className="badge">{i + 1}</span></div>)}</div>
      <div className="row between"><button className="btn" onClick={() => setStep(3)}><Ic n="ArrowLeft" />기획서 고치기</button><button className="btn primary lg" disabled={!!busy} onClick={finish}>이대로 만들기</button></div></>}
  </div></div>
}

// ── 쇼츠 편집 화면
const setSh = (fn) => patchProject((p) => ({ shorts: { ...p.shorts, ...(typeof fn === 'function' ? fn(p.shorts) : fn) } }))
const setCut = (id, patch) => setSh((s) => ({ cuts: s.cuts.map((c) => (c.id === id ? { ...c, ...patch } : c)) }))
const SH_SYS = `당신은 쇼핑 쇼츠 편집 도우미다. 사용자의 요청대로 컷 목록을 고친다. 사실을 지어내지 않는다. 자막은 22자 이내 한 문장.
출력(JSON만): {"reply":"바꾼 내용 한 문장","cuts":[{"id":"기존 id(새 컷은 생략)","sub":"자막","dur":초,"motion":"in|out|panL|panR|none","trans":"cut|dissolve|slide","sfx":"|휙|팝|딩"}],"sub":{"size":숫자,"color":"#색","pos":"top|middle|bottom"} 바꿀 때만}`
export function ShortsEditor() {
  const p = useApp((s) => s.project); const dialog = useApp((s) => s.dialog); const sh = p.shorts
  const [sel, setSel] = useState(sh.cuts[0]?.id); const [tab, setTab] = useState('scene'); const [t, setT] = useState(0); const [playing, setPlaying] = useState(false); const [busy, setBusy] = useState(null)
  const [msg, setMsg] = useState(''); const [chatBusy, setChatBusy] = useState(false); const [all, setAll] = useState(true); const [exp, setExp] = useState({ subs: true, voice: true, sfx: true, bgm: true })
  const cv = useRef(null); const els = useRef(new Map()); const play = useRef(null); const shRef = useRef(sh); shRef.current = sh
  const { starts, total } = layout(sh.cuts); const cut = sh.cuts.find((c) => c.id === sel)
  const paint = (time, pl) => { const g = cv.current?.getContext('2d'); if (g) drawFrame(g, shRef.current, els.current, time, { subs: true, playing: pl }) }
  useEffect(() => { let off = false; loadEls(p, sh.cuts, els.current).then(() => !off && paint(t, false)); return () => { off = true } }, [sh, p.media.length])
  useEffect(() => { if (!playing) paint(t, false) }, [t])
  const stop = () => { const s = play.current; if (!s) return; cancelAnimationFrame(s.raf); s.ctx.close().catch(() => {}); els.current.forEach((e) => e.pause?.()); play.current = null; setPlaying(false) }
  useEffect(() => stop, [])
  const start = async (from = t >= total - 0.05 ? 0 : t) => {
    stop(); const ctx = new (window.AudioContext || window.webkitAudioContext)(); const t0 = await schedule(ctx, ctx.destination, sh, from, { voice: true, sfx: true, bgm: true })
    const s = { ctx, raf: 0 }; play.current = s; setPlaying(true)
    const loop = () => { const now = from + (ctx.currentTime - t0); if (now >= total) { setT(total); paint(total, false); stop(); return } paint(Math.max(0, now), true); setT(Math.max(0, now)); s.raf = requestAnimationFrame(loop) }
    loop()
  }
  const doExport = async () => {
    closeDialog(); stop(); const mime = recMime(); if (!mime) return toast('이 브라우저는 영상 저장을 지원하지 않습니다')
    setBusy('영상으로 저장하는 중 0%')
    try {
      const c = document.createElement('canvas'); c.width = VW; c.height = VH; const g = c.getContext('2d'); drawFrame(g, sh, els.current, 0, { subs: exp.subs })
      const ctx = new (window.AudioContext || window.webkitAudioContext)(); const dest = ctx.createMediaStreamDestination()
      const stream = new MediaStream([...c.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()])
      const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 6_000_000 }); const chunks = []; rec.ondataavailable = (e) => e.data.size && chunks.push(e.data); const done = new Promise((r) => (rec.onstop = r))
      const t0 = await schedule(ctx, dest, sh, 0, exp); rec.start()
      await new Promise((res) => { const loop = () => { const now = ctx.currentTime - t0; drawFrame(g, sh, els.current, Math.max(0, now), { subs: exp.subs, playing: true }); setBusy(`영상으로 저장하는 중 ${Math.min(100, Math.round((now / total) * 100))}%`); now >= total + 0.15 ? res() : requestAnimationFrame(loop) }; loop() })
      rec.stop(); await done; ctx.close(); els.current.forEach((e) => e.pause?.())
      download(blobURL(new Blob(chunks, { type: mime.split(';')[0] })), `${safeName(p.name)}.${mime.includes('mp4') ? 'mp4' : 'webm'}`); toast('영상을 저장했습니다')
    } catch (e) { toast('저장하지 못했습니다 — ' + e.message) }
    setBusy(null)
  }
  const seekCut = (id) => { stop(); setSel(id); const i = sh.cuts.findIndex((c) => c.id === id); setT(starts[i] + 0.01) }
  const addScene = async (replace) => { const fs = await pickFiles('image/*,video/mp4,video/quicktime', !replace); for (const f of fs) { try { const m = addMedia(await fileToMedia(f)); if (replace && cut) setCut(cut.id, { src: 'm:' + m.id, kind: m.kind === 'video' ? 'video' : 'image' }); else setSh((s) => ({ cuts: [...s.cuts, mkCut({ src: 'm:' + m.id, kind: m.kind === 'video' ? 'video' : 'image' })] })) } catch (e) { toast(e.message) } } }
  const move = (d) => setSh((s) => { const i = s.cuts.findIndex((c) => c.id === sel); const to = i + d; if (to < 0 || to >= s.cuts.length) return {}; const a = [...s.cuts]; const [x] = a.splice(i, 1); a.splice(to, 0, x); return { cuts: a } })
  const reread = async (only) => { if (!hasAI()) { toast('AI 키가 있어야 나레이션을 만들 수 있습니다'); return openDialog('settings') } setBusy('나레이션을 다시 읽는 중'); const list = only ? sh.cuts.filter((c) => c.id === only) : sh.cuts; const out = await narrate(list, sh.voice, (i) => setBusy(`나레이션 ${i + 1}/${list.length}`)); setSh((s) => ({ cuts: s.cuts.map((c) => out.find((o) => o.id === c.id) || c) })); setBusy(null) }
  const regen = async () => { if (!cut) return; if (!hasAI()) { toast('AI 키가 있어야 만들 수 있습니다'); return openDialog('settings') } setBusy('컷 이미지를 만드는 중'); try { const refs = p.media.filter((m) => m.kind !== 'video' && m.purpose === 'product' && m.kind === 'upload').slice(0, 2).map((m) => m.src); const img = await aiImage({ prompt: imagePrompt(p, `${cut.scene || cut.sub}. 세로 9:16 쇼츠 화면`), refs, ratio: '9:16' }); const m = addMedia({ ...(await dataToMedia(img)), kind: 'ai', name: 'AI 컷' }); setCut(cut.id, { src: 'm:' + m.id, kind: 'image' }) } catch (e) { toast(e.message) } setBusy(null) }
  const sendChat = async () => { if (!msg.trim() || chatBusy) return; const text = msg; setMsg(''); patchProject((q) => ({ chat: [...q.chat, { id: uid(), role: 'user', text }] })); if (!hasAI()) { patchProject((q) => ({ chat: [...q.chat, { id: uid(), role: 'ai', text: 'AI 키가 없어 채팅 수정을 쓸 수 없습니다. 설정에서 키를 넣어 주세요', action: 'settings' }] })); return }
    setChatBusy(true)
    try { const j = await aiJSON({ system: SH_SYS, text: `상품: ${p.product.name}\n현재 컷:\n${JSON.stringify(sh.cuts.map((c, i) => ({ no: i + 1, id: c.id, sub: c.sub, dur: c.dur, motion: c.motion, trans: c.trans, sfx: c.sfx })))}\n현재 자막 스타일: ${JSON.stringify(sh.sub)}\n\n요청: ${text}`, maxTokens: 3000 })
      setSh((s) => ({ cuts: Array.isArray(j.cuts) && j.cuts.length ? j.cuts.map((n) => { const old = s.cuts.find((c) => c.id === n.id); const changed = old && typeof n.sub === 'string' && n.sub !== old.sub; return old ? { ...old, sub: n.sub ?? old.sub, dur: Number(n.dur) || old.dur, motion: n.motion || old.motion, trans: n.trans || old.trans, sfx: n.sfx ?? old.sfx, ...(changed ? { audio: null, audioDur: 0 } : {}) } : null }).filter(Boolean) : s.cuts, ...(j.sub ? { sub: { ...s.sub, ...j.sub } } : {}) }))
      patchProject((q) => ({ chat: [...q.chat, { id: uid(), role: 'ai', text: String(j.reply || '수정했습니다') + ' 자막을 바꾼 컷은 오디오에서 다시 읽기를 눌러 주세요' }] }))
    } catch (e) { patchProject((q) => ({ chat: [...q.chat, { id: uid(), role: 'ai', text: '수정하지 못했습니다. ' + e.message, error: true }] })) }
    setChatBusy(false) }
  const sub = { ...SUB0, ...sh.sub, ...(all ? {} : cut?.subStyle || {}) }; const setSub = (patch) => (all || !cut ? setSh((s) => ({ sub: { ...s.sub, ...patch } })) : setCut(cut.id, { subStyle: { ...(cut.subStyle || {}), ...patch } }))
  const TABS = [['media', '미디어', 'Image'], ['subs', '자막', 'Captions'], ['audio', '오디오', 'AudioLines'], ['ai', 'AI 생성', 'Wand'], ['scene', '씬', 'Film'], ['group', '그룹', 'Frame']]
  return <div className="sh">
    <div className="topbar">
      <button className="ibtn" title="홈으로" onClick={async () => { stop(); await flushSave(); go('home') }}><Ic n="ArrowLeft" size={18} /></button>
      <input className="name" value={p.name} onChange={(e) => patchProject({ name: e.target.value })} aria-label="프로젝트 이름" />
      <div className="grow" />{busy && <span className="row muted" style={{ fontSize: 13 }}><Spinner size={14} />{busy}</span>}
      <button className="btn primary sm" disabled={!!busy || !sh.cuts.length} onClick={() => openDialog('shExport')}><Ic n="Download" />내보내기</button>
    </div>
    <div className="sh-body">
      <aside className="panel">
        <div className="panel-h" style={{ flexWrap: 'wrap', gap: 4 }}><div className="row wrap" style={{ gap: 2 }}>{TABS.map(([k, l, ic]) => <button key={k} className={'btn sm' + (tab === k ? '' : ' ghost')} style={{ padding: '0 8px' }} onClick={() => setTab(k)}><Ic n={ic} size={14} />{l}</button>)}</div></div>
        <div className="panel-b">
          {tab === 'media' && <><button className="btn" onClick={() => addScene(false)}><Ic n="Plus" />사진·영상을 씬으로 추가</button><button className="btn" disabled={!cut} onClick={() => addScene(true)}><Ic n="Replace" />선택한 씬 교체</button><div className="three">{p.media.filter((m) => m.purpose !== 'model').map((m) => <button key={m.id} className="tile mtile" title="눌러서 선택한 씬에 넣기" onClick={() => cut && setCut(cut.id, { src: 'm:' + m.id, kind: m.kind === 'video' ? 'video' : 'image' })}><img src={m.thumb || m.src} alt="" />{m.kind === 'video' && <span className="badge">영상</span>}</button>)}</div></>}
          {tab === 'subs' && <>
            {cut && <Field label={`씬 ${sh.cuts.indexOf(cut) + 1} 자막`}><textarea className="textarea" rows={2} value={cut.sub} onChange={(e) => setCut(cut.id, { sub: e.target.value })} /></Field>}
            <label className="row between"><span>자막 {sh.cuts.length}개에 모두 적용</span><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /></label>
            <div className="three"><label className="field"><span className="label">글자색</span><input type="color" value={sub.color} onChange={(e) => setSub({ color: e.target.value })} /></label><label className="field"><span className="label">배경색</span><input type="color" value={sub.bg} onChange={(e) => setSub({ bg: e.target.value, bgOn: true })} /></label><label className="field"><span className="label">강조색</span><input type="color" value={sub.hi} onChange={(e) => setSub({ hi: e.target.value })} /></label></div>
            <label className="row between"><span>배경 상자</span><input type="checkbox" checked={sub.bgOn} onChange={(e) => setSub({ bgOn: e.target.checked })} /></label>
            <Slider label="크기" value={sub.size} min={28} max={96} onChange={(v) => setSub({ size: v })} /><Slider label="굵기" value={sub.weight} min={400} max={900} step={100} onChange={(v) => setSub({ weight: v })} /><Slider label="외곽선" value={sub.outline} max={8} onChange={(v) => setSub({ outline: v })} />
            <div className="grp"><span className="grp-t">위치</span><Seg value={sub.pos} onChange={(v) => setSub({ pos: v })} options={[['top', '위'], ['middle', '가운데'], ['bottom', '아래']]} /></div>
            <label className="row between"><span>노래방 효과(읽는 단어 따라 색 바뀜)</span><input type="checkbox" checked={sub.karaoke} onChange={(e) => setSub({ karaoke: e.target.checked })} /></label></>}
          {tab === 'audio' && <>
            <Field label="목소리 고르기"><select className="select" value={sh.voice} onChange={(e) => setSh({ voice: e.target.value })}>{VOICES.map((b) => <option key={b}>{b}</option>)}</select></Field>
            <button className="btn" disabled={!!busy} onClick={() => reread()}>이 목소리로 모두 다시 읽기</button>{cut && <button className="btn sm" disabled={!!busy} onClick={() => reread(cut.id)}>선택한 씬만 다시 읽기</button>}
            <Field label="배경음악(BGM)"><select className="select" value={sh.bgm} onChange={(e) => setSh({ bgm: e.target.value })}>{BGMS.map((b) => <option key={b}>{b}</option>)}</select></Field>
            {cut && <Field label={`씬 ${sh.cuts.indexOf(cut) + 1} 효과음`}><select className="select" value={cut.sfx} onChange={(e) => setCut(cut.id, { sfx: e.target.value })}><option value="">없음</option><option>휙</option><option>팝</option><option>딩</option></select></Field>}
            {[['voice', '나레이션 음량'], ['bgm', '배경음악 음량'], ['sfx', '효과음 음량']].map(([k, l]) => <Slider key={k} label={l} value={Math.round((sh.vol?.[k] ?? 0.5) * 100)} unit="%" onChange={(v) => setSh((s) => ({ vol: { ...s.vol, [k]: v / 100 } }))} />)}
            <p className="muted" style={{ fontSize: 12 }}>배경음악과 효과음은 앱이 직접 합성한 소리라 저작권 걱정 없이 쓸 수 있습니다</p></>}
          {tab === 'ai' && (cut ? <><Field label="장면 설명"><textarea className="textarea" rows={3} value={cut.scene || ''} onChange={(e) => setCut(cut.id, { scene: e.target.value })} /></Field><button className="btn primary" disabled={!!busy} onClick={regen}>이 컷 이미지 새로 만들기</button></> : <div className="empty">씬을 먼저 골라 주세요</div>)}
          {tab === 'scene' && (cut ? <>
            <div className="row"><button className="btn sm" onClick={() => move(-1)}><Ic n="ArrowLeft" />앞으로</button><button className="btn sm" onClick={() => move(1)}>뒤로<Ic n="ArrowRight" /></button><button className="btn sm danger" onClick={() => { setSh((s) => ({ cuts: s.cuts.filter((c) => c.id !== cut.id) })); setSel(sh.cuts.find((c) => c.id !== cut.id)?.id) }}><Ic n="Trash" />삭제</button></div>
            <Slider label="길이" value={cut.dur} min={1.5} max={10} step={0.1} unit="초" onChange={(v) => setCut(cut.id, { dur: v })} />
            <div className="grp"><span className="grp-t">전환 효과</span><Seg value={cut.trans} onChange={(v) => setCut(cut.id, { trans: v })} options={TRANS.map(([k, l, d]) => [k, d ? `${l} ${d}초` : l])} /><span className="muted" style={{ fontSize: 12 }}>시작 3초 후킹 구간에는 컷을 권합니다</span></div>
            {cut.kind === 'image' && <Field label="씬 모션(카메라 움직임)"><select className="select" value={cut.motion} onChange={(e) => setCut(cut.id, { motion: e.target.value })}>{MOTIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></Field>}</> : <div className="empty">씬을 먼저 골라 주세요</div>)}
          {tab === 'group' && <><label className="field"><span className="label">배경색</span><input type="color" value={sh.frame?.bg || '#000000'} onChange={(e) => setSh((s) => ({ frame: { ...s.frame, bg: e.target.value } }))} /></label><Slider label="화면 여백" value={sh.frame?.pad || 0} max={80} onChange={(v) => setSh((s) => ({ frame: { ...s.frame, pad: v } }))} /><Slider label="모서리" value={sh.frame?.radius || 0} max={80} onChange={(v) => setSh((s) => ({ frame: { ...s.frame, radius: v } }))} /><Slider label="테두리" value={sh.frame?.border || 0} max={16} onChange={(v) => setSh((s) => ({ frame: { ...s.frame, border: v } }))} /><label className="field"><span className="label">테두리 색</span><input type="color" value={sh.frame?.borderColor || '#ffffff'} onChange={(e) => setSh((s) => ({ frame: { ...s.frame, borderColor: e.target.value } }))} /></label></>}
        </div>
      </aside>
      <div className="sh-mid">
        <div className="sh-prev"><canvas ref={cv} width={VW} height={VH} aria-label="쇼츠 미리보기" /></div>
        <div className="tl">
          <div className="row"><button className="btn sm primary" onClick={() => (playing ? stop() : start())}><Ic n={playing ? 'Pause' : 'Play'} />{playing ? '멈춤' : '재생'}</button><span className="mono" style={{ fontSize: 12 }}>{t.toFixed(1)} / {total.toFixed(1)}초</span><input type="range" min="0" max={total || 1} step="0.05" value={Math.min(t, total)} onChange={(e) => { stop(); setT(Number(e.target.value)) }} aria-label="재생 위치" /></div>
          <div className="tl-row">{sh.cuts.map((c, i) => { const m = p.media.find((x) => 'm:' + x.id === c.src); return <button key={c.id} className={'tl-cut' + (c.id === sel ? ' on' : '')} style={{ width: Math.max(44, c.dur * 22) }} onClick={() => seekCut(c.id)} title={c.sub}>{m && <img src={m.thumb || m.src} alt="" />}<span>{i + 1} · {c.dur.toFixed(1)}s</span></button> })}</div>
        </div>
      </div>
      <aside className="chat">
        <div className="chat-h">AI 채팅</div>
        <div className="chat-list">{p.chat.map((m) => <div key={m.id} className={'msg ' + m.role} style={m.error ? { color: 'var(--bad)' } : null}>{m.text}{m.action === 'settings' && <div className="sg"><button onClick={() => openDialog('settings')}>AI 설정 열기</button></div>}</div>)}{chatBusy && <div className="msg ai row muted"><Spinner size={14} />타임라인을 살펴보는 중</div>}</div>
        <div className="chat-input"><textarea rows={2} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="예: 첫 장면 자막을 더 짧게 줄여 줘" onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); sendChat() } }} aria-label="채팅 입력" /><div className="row" style={{ justifyContent: 'flex-end' }}><button className="btn sm primary" disabled={chatBusy || !msg.trim()} onClick={sendChat} aria-label="보내기"><Ic n="ArrowUp" /></button></div></div>
      </aside>
    </div>
    {dialog === 'shExport' && <Modal title="내보내기" onClose={closeDialog} footer={<><button className="btn" onClick={closeDialog}>취소</button><button className="btn primary" onClick={doExport}>내보내기</button></>}><div className="modal-b">
      <p className="sub">영상에 넣을 항목을 골라 주세요. 끈 항목은 영상에 들어가지 않습니다</p>
      {[['subs', '자막'], ['voice', '나레이션'], ['sfx', '효과음'], ['bgm', '배경음악']].map(([k, l]) => <label key={k} className="row between" style={{ height: 36 }}><span>{l}</span><input type="checkbox" checked={exp[k]} onChange={(e) => setExp({ ...exp, [k]: e.target.checked })} /></label>)}
      <p className="muted" style={{ fontSize: 13 }}>720×1280 세로 영상으로, 영상 길이({total.toFixed(0)}초)만큼 걸립니다. 저장이 끝날 때까지 이 탭을 열어 두세요</p>
    </div></Modal>}
    {dialog === 'settings' && <Settings />}
  </div>
}
