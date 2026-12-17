import React, { useEffect, useMemo, useState } from 'react'
import { icons } from 'lucide-react'
import { get, set } from 'idb-keyval'
import { app, useApp, mutate, patchProject, find, toast, addMedia, fileToMedia, dataToMedia, mediaSrc, loadProject, hasAI, uid, selected, walk, textOf } from './store.js'
import { Ic, ANIMS, animFits, GFX, GFX_CATS, SHAPES, Shape } from './render.jsx'
import { Seg, Slider, Num, Color, Paint, Field, Spinner, pickFiles, openDialog } from './ui.jsx'
import { TEXT_CARDS, FONT_LIST, makeTheme, W } from './builders.js'
import * as A from './actions.js'
import { aiImage } from './ai.js'
import { motionVideo, MOTIONS } from './motion.js'

const RAIL = [['sections', '섹션', 'LayoutList'], ['text', '텍스트', 'Type'], ['media', '미디어', 'Image'], ['ai', 'AI 생성', 'Wand'], ['model', '모델', 'UserRound'], ['icon', '아이콘', 'FaceSlightlySmiling'], ['gfx', '그래픽', 'MousePointerClick'], ['shape', '도형', 'Shapes'], ['drive', '내 드라이브', 'HardDrive'], ['anim', '애니메이션', 'Zap'], ['layout', '레이아웃', 'LayoutTemplate']]
export function Rail() {
  const panel = useApp((s) => s.panel); const pane = useApp((s) => s.mobilePane); const kind = useApp((s) => s.project.kind); const view = useApp((s) => s.view)
  const pick = (k) => { const s = app.get(); app.set({ view: 'page', panel: k, mobilePane: s.mobilePane === 'panel' && s.panel === k ? null : 'panel' }) }
  return <nav className="rail" aria-label="편집 메뉴">
    {RAIL.map(([k, l, ic]) => <button key={k} className={view === 'page' && panel === k ? 'on' : ''} onClick={() => pick(k)}><Ic n={ic} size={18} />{k === 'sections' && kind === 'thumb' ? '썸네일' : k === 'gfx' && kind === 'thumb' ? '에셋' : l}</button>)}
    {window.innerWidth < 900 && <button className={pane === 'chat' ? 'on' : ''} onClick={() => app.set({ view: 'page', mobilePane: pane === 'chat' ? null : 'chat' })}><Ic n="MessageSquare" size={18} />AI 채팅</button>}
  </nav>
}
const px = (v) => (v == null || v === '' ? undefined : parseFloat(v))
const useSel = () => { const p = useApp((s) => s.project); const sel = useApp((s) => s.sel); return sel?.node ? find(p.sections, sel.node) : sel?.sec ? find(p.sections, sel.sec) : null }
const Need = ({ what = '요소' }) => <div className="empty" style={{ padding: 24 }}>{what}를 먼저 선택해 주세요</div>

function Sections() {
  const p = useApp((s) => s.project); const sel = useApp((s) => s.sel); const [dragI, setDragI] = useState(null)
  const word = p.kind === 'thumb' ? '썸네일' : '섹션'
  return <><div className="panel-h">{word} <span className="muted mono" style={{ fontSize: 12, fontWeight: 400 }}>{p.sections.length}</span></div><div className="panel-b">
    <div className="slist">{p.sections.map((s, i) => <div key={s.id} className={'sitem' + (sel?.sec === s.id ? ' on' : '')} draggable onDragStart={() => setDragI(i)} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (dragI != null && dragI !== i) A.moveSectionTo(p.sections[dragI].id, i); setDragI(null) }}>
      <span className="grab"><Ic n="GripVertical" size={14} /></span><span className="no">{i + 1}</span>
      <button className="grow" style={{ textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} onClick={() => { app.set({ sel: { sec: s.id, node: null } }); document.querySelector(`[data-sec="${s.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }) }}>{s.name}</button>
      <button className="ibtn del" style={{ width: 24, height: 24 }} title="위로" onClick={() => A.moveSection(s.id, -1)}><Ic n="ChevronUp" size={14} /></button>
      <button className="ibtn del" style={{ width: 24, height: 24 }} title="아래로" onClick={() => A.moveSection(s.id, 1)}><Ic n="ChevronDown" size={14} /></button>
      <button className="ibtn del" style={{ width: 24, height: 24 }} title="삭제" onClick={() => A.delSection(s.id)}><Ic n="Trash" size={14} /></button>
    </div>)}</div>
    <button className="btn" onClick={() => openDialog('addSection', { after: p.sections[p.sections.length - 1]?.id })}><Ic n="Plus" />기본 {word} 추가</button>
  </div></>
}

function TextPanel() {
  const f = useSel()
  if (!f || f.node.t !== 'text') return <><div className="panel-h">텍스트 추가</div><div className="panel-b">
    <p className="muted" style={{ fontSize: 13 }}>카드를 누르거나 페이지로 끌어다 놓으세요. 페이지의 글자를 누르면 스타일을 바꿀 수 있습니다</p>
    <div className="col">{TEXT_CARDS.map((c) => <div key={c.key} className="tile" style={{ alignItems: 'flex-start', padding: '12px 16px' }} {...A.dragData({ type: 'text', key: c.key })}><span style={{ fontSize: c.key === 'h' ? 22 : c.key === 'sh' ? 17 : c.key === 'p' ? 14 : 12, fontWeight: c.key === 'h' || c.key === 'sh' ? 600 : 400, color: 'var(--ink)' }}>{c.label}</span></div>)}</div>
  </div></>
  const n = f.node, s = n.s || {}; const st = (patch) => A.setStyle(n.id, patch)
  const grad = /gradient/.test(s.backgroundImage || '') && s.WebkitBackgroundClip === 'text'
  const deco = String(s.textDecoration || '')
  const stroke = /^([\d.]+)px\s+(.+)$/.exec(s.WebkitTextStroke || '')
  return <><div className="panel-h">텍스트 스타일</div><div className="panel-b">
    <Field label="내용"><textarea className="textarea" rows={3} value={n.text} onChange={(e) => A.setNode(n.id, { text: e.target.value })} /></Field>
    <Field label="폰트"><select className="select" value={s.fontFamily || ''} onChange={(e) => st({ fontFamily: e.target.value })}><option value="var(--hf)">제목 폰트(프로젝트)</option><option value="var(--bf)">본문 폰트(프로젝트)</option>{FONT_LIST.map(([l, v]) => <option key={l} value={v}>{l}</option>)}</select></Field>
    <div className="two"><Field label="폰트 굵기"><select className="select" value={s.fontWeight || 400} onChange={(e) => st({ fontWeight: Number(e.target.value) })}>{[300, 400, 500, 600, 700, 800, 900].map((w) => <option key={w}>{w}</option>)}</select></Field><Num label="폰트 크기" value={px(s.fontSize) ?? 28} min={8} max={300} onChange={(v) => st({ fontSize: (v || 28) + 'px' })} unit="px" /></div>
    <div className="grp"><span className="grp-t">글자 스타일</span><div className="row">
      <button className={'ibtn' + (s.fontStyle === 'italic' ? ' on' : '')} title="기울임" onClick={() => st({ fontStyle: s.fontStyle === 'italic' ? undefined : 'italic' })}><Ic n="Italic" /></button>
      <button className={'ibtn' + (deco.includes('underline') ? ' on' : '')} title="밑줄" onClick={() => st({ textDecoration: deco.includes('underline') ? undefined : 'underline' })}><Ic n="Underline" /></button>
      <button className={'ibtn' + (deco.includes('line-through') ? ' on' : '')} title="취소선" onClick={() => st({ textDecoration: deco.includes('line-through') ? undefined : 'line-through' })}><Ic n="Strikethrough" /></button>
      <span style={{ width: 8 }} />
      {[['left', 'TextAlignStart'], ['center', 'TextAlignCenter'], ['right', 'TextAlignEnd']].map(([a, ic]) => <button key={a} className={'ibtn' + ((s.textAlign || 'left') === a ? ' on' : '')} title="정렬" onClick={() => st({ textAlign: a })}><Ic n={ic} /></button>)}
    </div></div>
    <Paint label="글자 색상" value={grad ? s.backgroundImage : s.color} onChange={(v) => (/gradient/.test(v || '') ? st({ backgroundImage: v, WebkitBackgroundClip: 'text', backgroundClip: 'text', color: 'transparent' }) : st({ color: v, ...(grad ? { backgroundImage: undefined, WebkitBackgroundClip: undefined, backgroundClip: undefined } : {}) }))} />
    <div className="grp"><span className="grp-t">외곽선</span><div className="row"><input className="input mono" style={{ width: 72 }} type="number" min="0" max="20" step="0.5" value={stroke ? stroke[1] : 0} onChange={(e) => st({ WebkitTextStroke: Number(e.target.value) > 0 ? `${e.target.value}px ${stroke?.[2] || '#111111'}` : undefined })} /><input type="color" value={/^#/.test(stroke?.[2] || '') ? stroke[2] : '#111111'} onChange={(e) => st({ WebkitTextStroke: `${stroke?.[1] || 1}px ${e.target.value}` })} /></div></div>
    <Slider label="줄간격" value={Number(s.lineHeight) || 1.5} min={0.9} max={2.4} step={0.05} onChange={(v) => st({ lineHeight: v })} />
    <Slider label="자간" value={parseFloat(s.letterSpacing) || 0} min={-0.08} max={0.4} step={0.01} unit="em" onChange={(v) => st({ letterSpacing: v ? v + 'em' : undefined })} />
    <Color label="글자 배경색" value={grad ? undefined : s.backgroundColor || (/^#|^var/.test(s.background || '') ? s.background : undefined)} onChange={(v) => st({ backgroundColor: v, background: undefined, ...(v && !s.padding ? { padding: '4px 12px' } : {}) })} />
  </div></>
}

function MediaTile({ m, replaceId, used }) {
  return <div className="tile mtile" {...A.dragData({ type: 'media', id: m.id })} title={m.name}>
    <img src={m.thumb || m.src} alt="" draggable={false} />
    {m.kind === 'video' && <span className="badge">영상</span>}{m.kind === 'ai' && <span className="badge">AI</span>}{used && <span className="badge" style={{ left: 'auto', right: 4, background: 'var(--accent)' }}>사용중</span>}
    {replaceId && <div className="over"><button onClick={(e) => { e.stopPropagation(); A.placeItem({ type: 'media', id: m.id, replace: replaceId }) }}>교체</button></div>}
  </div>
}
const upload = async (accept = 'image/*,video/mp4,video/quicktime') => { const out = []; for (const f of await pickFiles(accept)) { try { out.push(addMedia(await fileToMedia(f))) } catch (e) { toast(e.message) } } return out }

function MediaPanel() {
  const p = useApp((s) => s.project); const f = useSel()
  const lib = p.media.filter((m) => m.purpose !== 'ref' && m.purpose !== 'info' && m.purpose !== 'model')
  const isM = f && (f.node.t === 'img' || f.node.t === 'video')
  const n = f?.node
  const Lib = <div className="grp"><span className="grp-t">내 미디어 <span className="mono">{lib.length}</span></span>{!lib.length ? <div className="muted" style={{ fontSize: 13 }}>올린 사진이 없습니다</div> : <div className="three">{lib.map((m) => <MediaTile key={m.id} m={m} replaceId={isM ? n.id : null} used={isM && n.src === 'm:' + m.id} />)}</div>}</div>
  if (!isM) return <><div className="panel-h">미디어</div><div className="panel-b">
    <button className="btn" onClick={() => upload()}><Ic n="Upload" />빠른 이미지 업로드</button>
    <div className="two"><button className="btn" onClick={() => app.set({ panel: 'ai' })}><Ic n="Wand" />AI 생성</button><button className="btn" onClick={() => app.set({ view: 'studio' })}>이미지 스튜디오<Ic n="ChevronRight" /></button></div>
    {Lib}
  </div></>
  const fl = n.filter || {}; const setF = (patch) => A.setNode(n.id, { filter: { ...fl, ...patch } })
  const src = mediaSrc(p, n.src)
  return <><div className="panel-h">{n.t === 'video' ? '영상 편집' : '사진 편집'}</div><div className="panel-b">
    {n.t === 'video' && <div className="grp"><span className="grp-t">구간 자르기·배속</span><div className="two"><Num label="시작(초)" value={n.trim?.[0] || 0} step={0.1} onChange={(v) => A.setNode(n.id, { trim: [v || 0, n.trim?.[1] || 0] })} /><Num label="끝(초, 0은 끝까지)" value={n.trim?.[1] || 0} step={0.1} onChange={(v) => A.setNode(n.id, { trim: [n.trim?.[0] || 0, v || 0] })} /></div><Slider label="재생 속도" value={n.speed || 1} min={0.5} max={2} step={0.1} unit="배" onChange={(v) => A.setNode(n.id, { speed: v })} /></div>}
    <div className="grp"><span className="grp-t">표시 방식</span><Seg value={n.fit || 'cover'} onChange={(v) => A.setNode(n.id, { fit: v })} options={[['none', '원본'], ['contain', '맞춤'], ['cover', '채우기']]} /></div>
    <div className="row"><button className={'btn sm' + (n.flipX ? ' primary' : '')} onClick={() => A.setNode(n.id, { flipX: !n.flipX })}><Ic n="MirrorRectangular" />좌우 반전</button><button className={'btn sm' + (n.flipY ? ' primary' : '')} onClick={() => A.setNode(n.id, { flipY: !n.flipY })}><Ic n="MirrorRound" />상하 반전</button></div>
    <Num label="높이" value={px(n.s?.height)} min={40} max={3000} unit="px" onChange={(v) => A.setStyle(n.id, { height: v ? v + 'px' : undefined })} />
    <Slider label="투명도" value={Math.round((n.s?.opacity ?? 1) * 100)} unit="%" onChange={(v) => A.setStyle(n.id, { opacity: v / 100 })} />
    <div className="grp"><span className="grp-t">필터 효과</span><Slider label="밝기" value={fl.brightness ?? 100} min={40} max={160} onChange={(v) => setF({ brightness: v })} /><Slider label="대비" value={fl.contrast ?? 100} min={40} max={160} onChange={(v) => setF({ contrast: v })} /><Slider label="채도" value={fl.saturate ?? 100} min={0} max={200} onChange={(v) => setF({ saturate: v })} /><Slider label="흑백" value={fl.gray ?? 0} onChange={(v) => setF({ gray: v })} /><Slider label="흐림" value={fl.blur ?? 0} max={20} onChange={(v) => setF({ blur: v })} /></div>
    {n.t === 'img' && <div className="grp"><span className="grp-t">AI 생성</span><div className="two"><button className="btn sm" onClick={() => app.set({ panel: 'ai', aiSeed: { tab: 'image', target: n.id, refs: src ? [src] : [], prompt: n.prompt || '' } })}>이미지 생성</button><button className="btn sm" disabled={!src} onClick={() => app.set({ panel: 'ai', aiSeed: { tab: 'video', target: n.id, refs: [src] } })}>비디오 생성</button></div></div>}
    <div className="grp"><span className="grp-t">이미지 교체</span><button className="btn sm" onClick={async () => { const [m] = await upload(); if (m) A.placeItem({ type: 'media', id: m.id, replace: n.id }) }}><Ic n="Upload" />파일 올려서 교체</button></div>
    {Lib}
  </div></>
}

function RefPicker({ refs, setRefs }) {
  const p = useApp((s) => s.project); const [open, setOpen] = useState(false)
  const lib = p.media.filter((m) => m.kind !== 'video' && m.purpose !== 'model')
  return <div className="grp"><span className="grp-t">참고할 사진 <span className="mono">{refs.length}</span></span>
    <div className="row wrap">{refs.map((r, i) => <div className="pthumb" key={i} style={{ width: 56, height: 56 }}><img src={r} alt="" /><button className="x" onClick={() => setRefs(refs.filter((_, j) => j !== i))} aria-label="빼기"><Ic n="X" size={12} /></button></div>)}</div>
    <div className="row"><button className="btn sm" onClick={async () => { const ms = await upload('image/*'); setRefs([...refs, ...ms.map((m) => m.src)].slice(0, 4)) }}><Ic n="Upload" />파일 올리기</button><button className="btn sm" onClick={() => setOpen(!open)}><Ic n="Images" />내 사진에서</button></div>
    {open && <div className="four">{lib.map((m) => <button key={m.id} className={'tile mtile' + (refs.includes(m.src) ? ' on' : '')} onClick={() => setRefs(refs.includes(m.src) ? refs.filter((x) => x !== m.src) : [...refs, m.src].slice(0, 4))}><img src={m.thumb || m.src} alt="" /></button>)}</div>}
  </div>
}
function AIPanel() {
  const p = useApp((s) => s.project); const seed = useApp((s) => s.aiSeed)
  const [tab, setTab] = useState('image'); const [refs, setRefs] = useState([]); const [prompt, setPrompt] = useState(''); const [ratio, setRatio] = useState('4:3'); const [keep, setKeep] = useState(true); const [target, setTarget] = useState(null)
  const [sec, setSec] = useState(4); const [vr, setVr] = useState('auto'); const [first, setFirst] = useState(true); const [motion, setMotion] = useState('in'); const [busy, setBusy] = useState(0)
  const [inpaint, setInpaint] = useState('')
  useEffect(() => { if (!seed) return; setTab(seed.tab || 'image'); setRefs(seed.refs || []); setPrompt(seed.prompt || ''); setTarget(seed.target || null); if (seed.keep != null) setKeep(seed.keep); app.set({ aiSeed: null }) }, [seed])
  const model = p.model ? mediaSrc(p, p.model) : null
  const genImage = () => {
    if (!prompt.trim()) return toast('만들 사진을 설명해 주세요')
    const full = inpaint.trim() ? `첨부한 첫 번째 사진에서 "${inpaint.trim()}" 부분만 다음처럼 바꾸고 나머지는 그대로 둔다: ${prompt}` : prompt
    A.askGenerateImage({ nodeId: target, prompt: full, ratio, refs, useModel: keep, raw: !!inpaint.trim() })
  }
  const genVideo = () => {
    if (!refs[0]) return toast('사진을 먼저 골라 주세요')
    A.approve({ kind: 'video', title: `${sec}초 영상 만들기`, detail: first ? '고른 사진을 첫 장면으로, 카메라가 움직이는 영상을 만듭니다' : '고른 사진을 참고해 새 첫 장면을 만든 뒤 영상으로 만듭니다', thumbs: [refs[0]], run: async () => {
      let src = refs[0]
      if (!first && hasAI()) src = await aiImage({ prompt: `${prompt || '상품이 돋보이는 새로운 장면'}. 첨부한 사진의 상품을 그대로 유지한다. 글자는 넣지 않는다.`, refs: [refs[0]], ratio: vr === 'auto' ? '9:16' : vr })
      setBusy(0.01); const v = await motionVideo(src, sec, vr, motion, setBusy); setBusy(0)
      const m = addMedia({ ...v, kind: 'video', name: `모션 영상 ${sec}초` })
      if (target) A.placeItem({ type: 'media', id: m.id, replace: target }); toast('영상을 만들었습니다')
    } })
  }
  return <><div className="panel-h">AI 생성</div><div className="panel-b">
    <Seg value={tab} onChange={setTab} options={[['image', '이미지 생성'], ['video', '비디오 생성']]} />
    {target && <div className="chip" style={{ alignSelf: 'flex-start' }}>선택한 사진 자리에 넣습니다<button onClick={() => setTarget(null)} aria-label="해제"><Ic n="X" size={12} /></button></div>}
    {tab === 'image' ? <>
      {model && <label className="row between"><span className="row"><img src={model} alt="" style={{ width: 28, height: 28, borderRadius: 6, objectFit: 'cover' }} />대표 모델 유지</span><input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} /></label>}
      <RefPicker refs={refs} setRefs={setRefs} />
      <Field label="명령어"><textarea className="textarea" rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="예: 햇살 좋은 주방 식탁 위에 놓인 모습" /></Field>
      <Field label="특정 부분만 바꾸기(선택)" hint="바꿀 부분을 적으면 첫 번째 참고 사진에서 그 부분만 고칩니다"><input className="input" value={inpaint} onChange={(e) => setInpaint(e.target.value)} placeholder="예: 배경, 컵 안의 음료" /></Field>
      <div className="grp"><span className="grp-t">비율</span><Seg value={ratio} onChange={setRatio} options={[['1:1', '1:1'], ['4:3', '4:3'], ['3:4', '3:4'], ['16:9', '16:9'], ['9:16', '9:16']]} /></div>
      <button className="btn primary" onClick={genImage}>이미지 생성하기</button>
      {!hasAI() && <p className="muted" style={{ fontSize: 13 }}>AI 키가 있어야 만들 수 있습니다</p>}
    </> : <>
      <RefPicker refs={refs} setRefs={(r) => setRefs(r.slice(-1))} />
      <Field label="설명(선택)"><textarea className="textarea" rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)} /></Field>
      <div className="grp"><span className="grp-t">길이</span><Seg value={sec} onChange={setSec} options={[[4, '4초'], [6, '6초'], [8, '8초']]} /></div>
      <div className="grp"><span className="grp-t">화면 비율</span><Seg value={vr} onChange={setVr} options={[['auto', '자동'], ['16:9', '16:9'], ['9:16', '9:16']]} /></div>
      <div className="grp"><span className="grp-t">카메라 움직임</span><select className="select" value={motion} onChange={(e) => setMotion(e.target.value)}>{MOTIONS.filter((m) => m[0] !== 'none').map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></div>
      <label className="row"><input type="checkbox" checked={first} onChange={(e) => setFirst(e.target.checked)} />이 사진을 동영상 첫 장면으로 사용하기</label>
      <button className="btn primary" disabled={busy > 0} onClick={genVideo}>{busy > 0 ? <><Spinner />녹화 중 {Math.round(busy * 100)}%</> : '만들기'}</button>
      <p className="muted" style={{ fontSize: 13 }}>사진에 카메라 움직임을 넣어 영상으로 만듭니다. 길이만큼 시간이 걸리고, 그동안 이 탭을 열어 두어야 합니다</p>
    </>}
  </div></>
}

const MODELS = [
  ['f20', 'full', '20대 여성'], ['f30', 'full', '30대 여성'], ['f40', 'full', '40대 여성'], ['f50', 'full', '50대 여성'], ['m20', 'full', '20대 남성'], ['m30', 'full', '30대 남성'], ['m40', 'full', '40대 남성'], ['m50', 'full', '50대 남성'],
  ['ff', 'face', '여성 얼굴 클로즈업'], ['mf', 'face', '남성 얼굴 클로즈업'], ['fh', 'face', '여성 손'], ['mh', 'face', '남성 손'],
]
function ModelPanel() {
  const p = useApp((s) => s.project); const [tab, setTab] = useState('full'); const [made, setMade] = useState({}); const [busy, setBusy] = useState(null)
  useEffect(() => { get('models').then((m) => setMade(m || {})) }, [])
  const cur = p.model ? mediaSrc(p, p.model) : null
  const use = (src, name) => { const m = addMedia({ src, thumb: src, kind: 'ai', purpose: 'model', name }); patchProject({ model: 'm:' + m.id }); toast('대표 모델로 정했습니다') }
  const make = (key, label, kind) => {
    if (!hasAI()) { toast('AI 키가 있어야 모델 사진을 만들 수 있습니다'); return openDialog('settings') }
    A.approve({ kind: 'image', title: `가상 모델 만들기 — ${label}`, detail: '실존 인물이 아닌 가상 인물 사진을 만듭니다', run: async () => {
      setBusy(key)
      try { const img = await aiImage({ prompt: `실존하지 않는 가상의 한국인 ${label} 모델 사진. ${kind === 'full' ? '머리부터 발끝까지 전신, 무지 티셔츠와 바지, 자연스럽게 선 자세' : label.includes('손') ? '손만 가까이, 손등과 손바닥이 자연스럽게 보이게' : '어깨 위 얼굴 정면, 자연스러운 표정'}. 밝은 회색 무지 배경의 스튜디오, 실제 사진처럼. 글자·로고 없음.`, refs: [], ratio: kind === 'full' ? '3:4' : '1:1' }); const d = await dataToMedia(img); const next = { ...(await get('models')), [key]: d.src }; await set('models', next); setMade(next) } finally { setBusy(null) }
    } })
  }
  return <><div className="panel-h">모델</div><div className="panel-b">
    {cur ? <div className="card" style={{ padding: 12 }}><div className="grp-t">현재 모델</div><div className="row" style={{ marginTop: 8 }}><img src={cur} alt="현재 모델" style={{ width: 72, height: 96, objectFit: 'cover', borderRadius: 8 }} /><div className="col grow"><button className="btn sm primary" onClick={() => app.set({ panel: 'ai', aiSeed: { tab: 'image', keep: true } })}>이 모델로 이미지 만들기</button><button className="btn sm" onClick={() => patchProject({ model: null })}>해제</button></div></div></div> : <p className="muted" style={{ fontSize: 13 }}>대표 모델을 정해 두면 사람이 나오는 사진마다 같은 인물이 나옵니다</p>}
    <Seg value={tab} onChange={setTab} options={[['full', '전신'], ['face', '얼굴·손']]} />
    <div className="two">{MODELS.filter((m) => m[1] === tab).map(([key, kind, label]) => <div key={key} className="tile" style={{ padding: 0, cursor: 'default', minHeight: 150 }}>
      {made[key] ? <button style={{ width: '100%' }} onClick={() => use(made[key], label)}><img src={made[key]} alt={label} style={{ width: '100%', aspectRatio: kind === 'full' ? '3/4' : '1', objectFit: 'cover', display: 'block' }} /></button> : <button className="col" style={{ alignItems: 'center', padding: 16, width: '100%', flex: 1, justifyContent: 'center' }} onClick={() => make(key, label, kind)} disabled={busy === key}>{busy === key ? <Spinner /> : <Ic n="UserRoundPlus" size={20} />}<span style={{ fontSize: 12 }}>사진 만들기</span></button>}
      <div style={{ padding: '6px 8px', fontSize: 12, width: '100%', textAlign: 'left' }}>{label}{made[key] && <span className="muted"> · {cur === made[key] ? '사용중' : '눌러서 선택'}</span>}</div>
    </div>)}</div>
    <button className="btn sm" onClick={async () => { const [f] = await pickFiles('image/*', false); if (f) { const m = await fileToMedia(f); use(m.src, '내 모델 사진') } }}><Ic n="Upload" />모델 사진 직접 올리기</button>
    <p className="muted" style={{ fontSize: 12 }}>기본 모델은 AI가 만든 가상 인물입니다. 상세페이지에 쓸 때 '가상 인물' 표시가 필요할 수 있습니다. 직접 올리는 사진은 본인 동의를 받은 인물만 써 주세요</p>
  </div></>
}

const COMMON_ICONS = ['Check', 'CircleCheck', 'Star', 'Heart', 'ThumbsUp', 'Award', 'ShieldCheck', 'Leaf', 'Droplets', 'Sun', 'Moon', 'Flame', 'Snowflake', 'Wind', 'Zap', 'Clock', 'Timer', 'Truck', 'Package', 'Gift', 'ShoppingBag', 'ShoppingCart', 'CreditCard', 'Tag', 'Percent', 'BadgeCheck', 'Recycle', 'Sprout', 'Feather', 'Gem', 'FaceSlightlySmiling', 'Baby', 'Dog', 'Cat', 'Coffee', 'Utensils', 'Apple', 'Wheat', 'Milk', 'Shirt', 'Scissors', 'Ruler', 'Ear', 'Eye', 'Hand', 'House', 'Bed', 'Bath', 'Car', 'Plane', 'Phone', 'Wifi', 'Battery', 'Plug', 'Lock', 'Wrench', 'Hammer', 'Lightbulb', 'Camera', 'ArrowRight', 'ArrowDown', 'Plus', 'Minus', 'X', 'Quote', 'MapPin', 'Calendar', 'Users', 'Target', 'Layers', 'Gauge']
function IconPanel() {
  const f = useSel(); const [q, setQ] = useState('')
  const all = useMemo(() => Object.keys(icons), [])
  const list = q.trim() ? all.filter((n) => n.toLowerCase().includes(q.trim().toLowerCase())).slice(0, 120) : COMMON_ICONS.filter((n) => icons[n])
  const isIcon = f?.node.t === 'icon'
  return <><div className="panel-h">아이콘</div><div className="panel-b">
    {isIcon && <div className="card col" style={{ padding: 12 }}><Color label="아이콘 색" value={f.node.s?.color} onChange={(v) => A.setStyle(f.node.id, { color: v })} /><Slider label="크기" value={px(f.node.s?.width) || 44} min={16} max={240} unit="px" onChange={(v) => A.setStyle(f.node.id, { width: v + 'px', height: v + 'px' })} /><Slider label="선 굵기" value={f.node.sw || 1.75} min={0.75} max={3} step={0.25} onChange={(v) => A.setNode(f.node.id, { sw: v })} /><span className="muted" style={{ fontSize: 12 }}>아래에서 고르면 모양이 바뀝니다</span></div>}
    <input className="input" placeholder="영문 이름으로 찾기 (예: heart)" value={q} onChange={(e) => setQ(e.target.value)} />
    <div className="four">{list.map((n) => isIcon ? <button key={n} className="tile" title={n} style={{ cursor: 'pointer' }} onClick={() => A.setNode(f.node.id, { icon: n })}><Ic n={n} size={22} /></button> : <div key={n} className="tile" title={n} {...A.dragData({ type: 'icon', icon: n })}><Ic n={n} size={22} /></div>)}</div>
  </div></>
}
function GfxPanel() {
  const f = useSel(); const [q, setQ] = useState(''); const kind = useApp((s) => s.project.kind)
  const isG = f?.node.t === 'gfx'
  return <><div className="panel-h">{kind === 'thumb' ? '에셋' : '그래픽'}</div><div className="panel-b">
    {isG && <div className="card col" style={{ padding: 12 }}><Field label="문구"><input className="input" value={f.node.text ?? ''} onChange={(e) => A.setNode(f.node.id, { text: e.target.value })} /></Field><Color label="색" value={f.node.s?.color} onChange={(v) => A.setStyle(f.node.id, { color: v })} /></div>}
    <input className="input" placeholder="이름으로 찾기" value={q} onChange={(e) => setQ(e.target.value)} />
    {GFX_CATS.map(([c, label]) => { const list = GFX.filter((g) => g.cat === c && (!q.trim() || g.label.includes(q.trim()))); return list.length ? <div className="grp" key={c}><span className="grp-t">{label}</span><div className="two">{list.map((g) => <div key={g.key} className="tile" style={{ minHeight: 64 }} {...A.dragData({ type: 'gfx', key: g.key })}><span style={{ fontWeight: 500, color: 'var(--ink)' }}>{g.label}</span>{g.dur > 0 && <span className="mono muted" style={{ position: 'absolute', right: 6, bottom: 4, fontSize: 10 }}>{g.dur.toFixed(1)}s</span>}</div>)}</div></div> : null })}
    <p className="muted" style={{ fontSize: 12 }}>넣으면 자유 모드가 켜지고, 원하는 자리로 끌어 옮길 수 있습니다. KC 같은 인증 표시는 실제로 인증받은 상품에만 써 주세요</p>
  </div></>
}
function ShapePanel() {
  const f = useSel(); const isS = f?.node.t === 'shape'
  return <><div className="panel-h">도형</div><div className="panel-b">
    {isS && <div className="card col" style={{ padding: 12 }}><Color label="색" value={f.node.s?.color} onChange={(v) => A.setStyle(f.node.id, { color: v })} /><Slider label="선 굵기" value={f.node.sw || 4} min={1} max={24} unit="px" onChange={(v) => A.setNode(f.node.id, { sw: v })} /></div>}
    <div className="three">{SHAPES.map(([k, l]) => <div key={k} className="tile" style={{ minHeight: 80 }} {...A.dragData({ type: 'shape', shape: k })}><div style={{ width: 36, height: 28, color: 'var(--ink)' }}><Shape shape={k} sw={2} /></div><span style={{ fontSize: 11 }}>{l}</span></div>)}</div>
  </div></>
}

function DrivePanel() {
  const p = useApp((s) => s.project); const index = useApp((s) => s.index); const f = useSel()
  const [q, setQ] = useState(''); const [flt, setFlt] = useState('all'); const [data, setData] = useState([]); const [n, setN] = useState(6); const [openAll, setOpenAll] = useState({}); const [rev, setRev] = useState(0)
  const isM = f && (f.node.t === 'img' || f.node.t === 'video')
  useEffect(() => { let off = false; (async () => { const list = [...index].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, n); const out = []; for (const m of list) { const pr = m.id === p.id ? p : await loadProject(m.id); if (pr) out.push({ id: pr.id, name: pr.name, media: pr.media.filter((x) => !['ref', 'info', 'model'].includes(x.purpose)) }) } if (!off) setData(out) })(); return () => { off = true } }, [n, rev, p.media.length])
  const pass = (m) => flt === 'all' || (flt === 'up' && m.kind === 'upload') || (flt === 'ai' && m.kind === 'ai') || (flt === 'video' && m.kind === 'video')
  const bring = (m, pid) => { // 다른 프로젝트의 사진은 먼저 이 프로젝트로 복사한다
    if (pid === p.id) return m
    const have = p.media.find((x) => x.from === m.id); if (have) return have
    const c = addMedia({ ...m, id: undefined, from: m.id }); toast('이 프로젝트로 가져왔어요'); return c
  }
  return <><div className="panel-h">내 드라이브<button className="ibtn" title="새로 고침" onClick={() => setRev(rev + 1)}><Ic n="RefreshCw" /></button></div><div className="panel-b">
    {isM && <div className="chip" style={{ alignSelf: 'flex-start', background: 'var(--accent-soft)', color: 'var(--accent)' }}>사진에 마우스를 올리고 교체를 누르세요</div>}
    <input className="input" placeholder="프로젝트 이름으로 찾기" value={q} onChange={(e) => setQ(e.target.value)} />
    <Seg value={flt} onChange={setFlt} options={[['all', '전체'], ['up', '올린 사진'], ['ai', 'AI 생성'], ['video', '영상']]} />
    {data.filter((d) => !q.trim() || d.name.includes(q.trim())).map((d) => { const list = d.media.filter(pass); if (!list.length) return null; const show = openAll[d.id] ? list : list.slice(0, 6)
      return <div className="grp" key={d.id}><span className="grp-t row between"><span>{d.name}{d.id === p.id && <span style={{ color: 'var(--accent)' }}> · 지금 프로젝트</span>}</span>{list.length > 6 && <button onClick={() => setOpenAll({ ...openAll, [d.id]: !openAll[d.id] })}>{openAll[d.id] ? '접기' : '모두 보기'}</button>}</span>
        <div className="three">{show.map((m) => <div key={m.id} className="tile mtile" title={m.name} onClick={() => { const c = bring(m, d.id); if (!isM) A.placeItem({ type: 'media', id: c.id }) }}><img src={m.thumb || m.src} alt="" />{m.kind === 'video' && <span className="badge">영상</span>}{m.kind === 'ai' && <span className="badge">AI</span>}{isM && <div className="over"><button onClick={(e) => { e.stopPropagation(); const c = bring(m, d.id); A.placeItem({ type: 'media', id: c.id, replace: f.node.id }) }}>교체</button></div>}</div>)}</div></div> })}
    {index.length > n && <button className="btn sm" onClick={() => setN(n + 6)}>프로젝트 더 불러오기</button>}
  </div></>
}

function AnimPanel() {
  const f = useSel(); const [type, setType] = useState(null); const [o, setO] = useState({ dir: 'up', dist: 40, dur: 0.8, delay: 0, color: '#c2410c' })
  const n = f && !f.isSection ? f.node : null
  useEffect(() => { setType(n?.anim?.type || null); if (n?.anim) setO((x) => ({ ...x, ...n.anim })) }, [n?.id])
  if (!n) return <><div className="panel-h">애니메이션</div><div className="panel-b"><Need /></div></>
  const def = ANIMS.find((a) => a.key === type)
  return <><div className="panel-h">애니메이션</div><div className="panel-b">
    {n.anim && <div className="card row between" style={{ padding: 12 }}><div><div className="grp-t">현재 애니메이션</div><div style={{ fontWeight: 500 }}>{ANIMS.find((a) => a.key === n.anim.type)?.label}</div></div><div className="row"><button className="ibtn" title="재생" onClick={() => A.replay(f.sec.id)}><Ic n="Play" /></button><button className="btn sm" onClick={() => { A.setNode(n.id, { anim: undefined }); setType(null) }}>제거</button></div></div>}
    <div className="two">{ANIMS.map((a) => { const ok = animFits(a, n); return <button key={a.key} className={'tile' + (type === a.key ? ' on' : '')} style={{ cursor: ok ? 'pointer' : 'default', opacity: ok ? 1 : 0.4 }} disabled={!ok} onClick={() => setType(a.key)}>{a.label}</button> })}</div>
    {def && <>
      {def.dir && <div className="grp"><span className="grp-t">방향</span><Seg value={o.dir} onChange={(v) => setO({ ...o, dir: v })} options={[['up', '위로'], ['down', '아래로'], ['left', '왼쪽'], ['right', '오른쪽']]} /></div>}
      {def.dist && <Slider label="거리" value={o.dist} min={8} max={240} unit="px" onChange={(v) => setO({ ...o, dist: v })} />}
      {def.color && <div className="field"><span className="label">색</span><input type="color" value={o.color} onChange={(e) => setO({ ...o, color: e.target.value })} /></div>}
      <Slider label="재생 시간" value={o.dur} min={0.2} max={def.key === 'marquee' ? 30 : 5} step={0.1} unit="초" onChange={(v) => setO({ ...o, dur: v })} />
      <Slider label="시작 지연" value={o.delay} min={0} max={5} step={0.1} unit="초" onChange={(v) => setO({ ...o, delay: v })} />
      <button className="btn primary" onClick={() => { A.setNode(n.id, { anim: { type, dur: o.dur, delay: o.delay, ...(def.dir ? { dir: o.dir } : {}), ...(def.dist ? { dist: o.dist } : {}), ...(def.color ? { color: o.color } : {}) } }); A.replay(f.sec.id) }}>적용</button>
    </>}
    <p className="muted" style={{ fontSize: 12 }}>애니메이션이 있는 섹션은 내보낼 때 움직이는 이미지(WebP·GIF)로 저장됩니다</p>
  </div></>
}

function Sides({ label, value, onChange }) {
  const parts = String(value || '0').split(/\s+/).map((x) => parseFloat(x) || 0)
  const v = parts.length === 1 ? [parts[0], parts[0], parts[0], parts[0]] : parts.length === 2 ? [parts[0], parts[1], parts[0], parts[1]] : parts.length === 3 ? [parts[0], parts[1], parts[2], parts[1]] : parts
  const [each, setEach] = useState(new Set(v).size > 1)
  const out = (a) => onChange(new Set(a).size === 1 ? a[0] + 'px' : a.map((x) => x + 'px').join(' '))
  return <div className="grp"><span className="grp-t row between"><span>{label}</span><button className={'ibtn' + (each ? ' on' : '')} style={{ width: 24, height: 24 }} title="위·아래·왼쪽·오른쪽 따로" onClick={() => setEach(!each)}><Ic n="Scan" size={14} /></button></span>
    {each ? <div className="four">{['위', '오른쪽', '아래', '왼쪽'].map((l, i) => <input key={l} className="input mono" style={{ padding: '0 6px' }} type="number" title={l} aria-label={label + ' ' + l} value={v[i]} onChange={(e) => out(v.map((x, j) => (j === i ? Number(e.target.value) || 0 : x)))} />)}</div> : <input className="input mono" type="number" value={v[0]} onChange={(e) => out(Array(4).fill(Number(e.target.value) || 0))} />}
  </div>
}
function LayoutPanel() {
  const p = useApp((s) => s.project); const f = useSel(); const [open, setOpen] = useState(!f)
  const t = p.theme
  const setT = (patch) => mutate((q) => { q.theme = { ...q.theme, ...patch } })
  const n = f?.node, s = n?.s || {}; const st = (patch) => A.setStyle(n.id, patch)
  const bg = s.backgroundImage && s.WebkitBackgroundClip !== 'text' ? s.backgroundImage : /gradient/.test(s.background || '') ? s.background : s.backgroundColor || s.background
  const layers = []; const rec = (list, d) => list.forEach((x) => { layers.push({ x, d }); if (x.kids) rec(x.kids, d + 1) }); if (f) rec(f.sec.kids, 0)
  const bd = /^([\d.]+)px\s+\w+\s+(.+)$/.exec(s.border || '')
  return <><div className="panel-h">레이아웃</div><div className="panel-b">
    <div className="card" style={{ padding: 12 }}><button className="row between" style={{ width: '100%' }} onClick={() => setOpen(!open)}><span style={{ fontWeight: 500 }}>프로젝트 색상</span><span className="row" style={{ gap: 4 }}>{[t.c1, t.c2, t.c3].map((c, i) => <i key={i} style={{ width: 16, height: 16, borderRadius: 4, background: c, boxShadow: 'inset 0 0 0 1px var(--line2)' }} />)}<Ic n={open ? 'ChevronUp' : 'ChevronDown'} /></span></button>
      {open && <div className="col" style={{ marginTop: 12 }}>
        <div className="three">{[['c1', '주 색상'], ['c2', '보조 색상'], ['c3', '강조 색상']].map(([k, l]) => <label key={k} className="field"><span className="label">{l}</span><input type="color" value={t[k]} onChange={(e) => setT({ [k]: e.target.value })} /></label>)}</div>
        <div className="three">{[['bg', '바탕'], ['ink', '글자'], ['sub', '보조 글자']].map(([k, l]) => <label key={k} className="field"><span className="label">{l}</span><input type="color" value={t[k]} onChange={(e) => setT({ [k]: e.target.value })} /></label>)}</div>
        <Slider label="모서리 둥글기" value={t.r} max={48} unit="px" onChange={(v) => setT({ r: v })} />
        <div className="two"><Field label="제목 폰트"><select className="select" value={t.hf} onChange={(e) => setT({ hf: e.target.value })}>{FONT_LIST.map(([l, v]) => <option key={l} value={v}>{l}</option>)}</select></Field><Field label="본문 폰트"><select className="select" value={t.bf} onChange={(e) => setT({ bf: e.target.value })}>{FONT_LIST.map(([l, v]) => <option key={l} value={v}>{l}</option>)}</select></Field></div>
        <button className="btn sm" onClick={() => mutate((q) => { const nt = makeTheme({}); q.theme = nt })}><Ic n="Shuffle" />다른 색 조합으로</button>
      </div>}
    </div>
    {!n ? <Need /> : <>
      <div className="grp-t">{f.isSection ? `섹션 — ${n.name}` : n.name || '선택한 요소'}</div>
      {!f.isSection && <Sides label="바깥 여백" value={s.margin} onChange={(v) => st({ margin: v })} />}
      <Sides label="안쪽 여백" value={s.padding} onChange={(v) => st({ padding: v })} />
      {n.kids && <Num label="안쪽 요소 간격" value={px(s.gap) || 0} max={400} unit="px" onChange={(v) => st({ gap: (v || 0) + 'px' })} />}
      <div className="two"><Field label="너비"><input className="input mono" value={n.free ? n.free.w : s.width || ''} placeholder="자동" onChange={(e) => (n.free ? A.setNode(n.id, { free: { ...n.free, w: Number(e.target.value) || 20 } }) : st({ width: e.target.value || undefined }))} /></Field><Field label="높이"><input className="input mono" value={n.free ? n.free.h : s.height || s.minHeight || ''} placeholder="자동" onChange={(e) => (n.free ? A.setNode(n.id, { free: { ...n.free, h: Number(e.target.value) || 20 } }) : st(f.isSection ? { minHeight: e.target.value || undefined } : { height: e.target.value || undefined }))} /></Field></div>
      {!f.isSection && <div className="grp"><span className="grp-t">순서</span><div className="four">{[['back', '맨 뒤로', 'ChevronsDown'], ['down', '뒤로', 'ChevronDown'], ['up', '앞으로', 'ChevronUp'], ['front', '맨 앞으로', 'ChevronsUp']].map(([k, l, ic]) => <button key={k} className="btn sm" style={{ padding: 0 }} title={l} onClick={() => A.zOrder(n.id, k)}><Ic n={ic} /></button>)}</div></div>}
      <Slider label="투명도" value={Math.round((s.opacity ?? 1) * 100)} unit="%" onChange={(v) => st({ opacity: v / 100 })} />
      <Paint label="배경" value={bg} onChange={(v) => st(/gradient/.test(v || '') ? { background: v, backgroundColor: undefined } : { background: v, backgroundColor: undefined })} />
      <Num label="모서리 둥글기" value={s.borderRadius === 'var(--r)' ? t.r : px(s.borderRadius) || 0} max={500} unit="px" onChange={(v) => st({ borderRadius: (v || 0) + 'px' })} />
      <div className="grp"><span className="grp-t">테두리</span><div className="row"><input className="input mono" style={{ width: 72 }} type="number" min="0" max="40" value={bd ? bd[1] : 0} onChange={(e) => st({ border: Number(e.target.value) > 0 ? `${e.target.value}px solid ${bd?.[2] || '#111111'}` : undefined })} /><input type="color" value={/^#/.test(bd?.[2] || '') ? bd[2] : '#111111'} onChange={(e) => st({ border: `${bd?.[1] || 2}px solid ${e.target.value}` })} /></div></div>
      <div className="grp"><span className="grp-t">레이어 순서</span><div className="slist">{layers.map(({ x, d }) => <button key={x.id} className={'sitem' + (x.id === n.id ? ' on' : '')} style={{ paddingLeft: 4 + d * 12, height: 28 }} onClick={() => app.set({ sel: { sec: f.sec.id, node: x.id } })}><Ic n={{ text: 'Type', img: 'Image', video: 'Film', icon: 'FaceSlightlySmiling', box: 'Square', shape: 'Shapes', gfx: 'MousePointerClick' }[x.t]} size={14} /><span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12 }}>{x.t === 'text' ? x.text.slice(0, 18) : x.name || { img: '사진', video: '영상', icon: '아이콘', box: '묶음', shape: '도형', gfx: '그래픽' }[x.t]}</span></button>)}</div></div>
    </>}
  </div></>
}

export function Panel() {
  const panel = useApp((s) => s.panel); const sel = useApp((s) => s.sel)
  useEffect(() => { const f = selected(); if (!f || f.isSection) return; const cur = app.get().panel; if (['anim', 'layout'].includes(cur)) return; const t = f.node.t; const want = t === 'text' ? 'text' : t === 'img' || t === 'video' ? (cur === 'drive' || cur === 'ai' ? cur : 'media') : t === 'icon' ? 'icon' : t === 'gfx' ? 'gfx' : t === 'shape' ? 'shape' : cur === 'text' || cur === 'media' ? 'layout' : cur; if (want !== cur) app.set({ panel: want }) }, [sel?.node])
  const P = { sections: Sections, text: TextPanel, media: MediaPanel, ai: AIPanel, model: ModelPanel, icon: IconPanel, gfx: GfxPanel, shape: ShapePanel, drive: DrivePanel, anim: AnimPanel, layout: LayoutPanel }[panel] || Sections
  return <aside className="panel"><P /></aside>
}
