import React, { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { app, useApp, go, mutate, undo, redo, find, toast, flushSave, patchProject, duplicateProject, openProject, selected, loadProject, reId, hasAI, mediaSrc } from './store.js'
import { Page, Ic, PAGE_CSS } from './render.jsx'
import { Modal, Seg, Menu, openDialog, closeDialog, Field } from './ui.jsx'
import { W, BLANKS } from './builders.js'
import * as A from './actions.js'
import { Rail, Panel } from './Panels.jsx'
import { Chat } from './Chat.jsx'
import { Studio } from './Studio.jsx'
import { ExportModal } from './Export.jsx'
import { Settings } from './Home.jsx'

const NAME = { text: '글자', img: '사진', video: '영상', icon: '아이콘', box: '묶음', shape: '도형', gfx: '그래픽' }

function Stage() {
  const p = useApp((s) => s.project); const sel = useApp((s) => s.sel); const zoom = useApp((s) => s.zoom); const mode = useApp((s) => s.mode)
  const editing = useApp((s) => s.editing); const cropping = useApp((s) => s.cropping); const playKey = useApp((s) => s.playKey); const hover = useApp((s) => s.hover)
  const inRef = useRef(null); const canvasRef = useRef(null); const drag = useRef(null)
  const [geo, setGeo] = useState({ secs: [], sel: null, hov: null })
  const [guides, setGuides] = useState([]); const [tick, setTick] = useState(0)
  const thumb = p.kind === 'thumb'

  const rectOf = (el) => { const b = inRef.current.getBoundingClientRect(); const r = el.getBoundingClientRect(); return { x: r.left - b.left, y: r.top - b.top, w: r.width, h: r.height } }
  useLayoutEffect(() => {
    const c = canvasRef.current; if (!c) return
    const secs = [...c.querySelectorAll('[data-sec]')].map((el) => ({ id: el.dataset.sec, ...rectOf(el) }))
    const q = (id) => { const el = id && c.querySelector(`[data-id="${id}"]`); return el ? rectOf(el) : null }
    setGeo({ secs, sel: q(sel?.node), hov: hover && hover !== sel?.node ? q(hover) : null, cv: rectOf(c) })
  }, [p.sections, p.theme, sel, zoom, mode, hover, tick, editing])
  useEffect(() => { const ro = new ResizeObserver(() => setTick((t) => t + 1)); ro.observe(canvasRef.current); const r = () => setTick((t) => t + 1); window.addEventListener('resize', r); return () => { ro.disconnect(); window.removeEventListener('resize', r) } }, [])

  const hit = (e) => { const n = e.target.closest?.('[data-id]'); const s = e.target.closest?.('[data-sec]'); return { id: n?.dataset.id, sec: s?.dataset.sec } }
  const down = (e) => {
    if (e.button === 2) return
    const { id, sec } = hit(e)
    if (app.get().editing) { if (id === app.get().editing) return; document.activeElement?.blur() }
    if (cropping) { if (id === cropping) { const f = find(p.sections, id); const c0 = f.node.crop || { x: 50, y: 50, z: 1 }; drag.current = { type: 'crop', id, sx: e.clientX, sy: e.clientY, c0 }; e.currentTarget.setPointerCapture(e.pointerId) } else endCrop(true); return }
    if (!sec) return app.set({ sel: null })
    const node = id && id !== sec ? id : null
    app.set({ sel: { sec, node } })
    if (!node) return
    const f = find(p.sections, node)
    if (mode === 'free' || f.node.free) { drag.current = { type: 'move', id: node, sec, sx: e.clientX, sy: e.clientY, started: false }; e.currentTarget.setPointerCapture(e.pointerId) }
  }
  const startFree = (d) => {
    const c = canvasRef.current; const el = c.querySelector(`[data-id="${d.id}"]`); const se = c.querySelector(`[data-sec="${d.sec}"]`)
    const r = el.getBoundingClientRect(), sr = se.getBoundingClientRect(); const z = app.get().zoom
    const f = find(app.get().project.sections, d.id)
    d.f0 = f.node.free ? { ...f.node.free } : { x: (r.left - sr.left) / z, y: (r.top - sr.top) / z, w: r.width / z, h: r.height / z, r: 0 }
    const xs = [0, W / 2, W], ys = [0, sr.height / z / 2, sr.height / z]
    se.querySelectorAll('[data-id]').forEach((o) => { if (o === el || o === se || el.contains(o) || o.contains(el)) return; const q = o.getBoundingClientRect(); const x = (q.left - sr.left) / z, y = (q.top - sr.top) / z, w = q.width / z, h = q.height / z; xs.push(x, x + w / 2, x + w); ys.push(y, y + h / 2, y + h) })
    d.xs = xs; d.ys = ys; d.secH = sr.height / z; d.started = true
    mutate((q) => { const g = find(q.sections, d.id); g.node.free = { ...d.f0 }; if (g.node.z == null) g.node.z = 10; if (g.parent !== g.sec) { g.list.splice(g.index, 1); g.sec.kids.push(g.node) } }) // 자유 배치는 섹션 기준 좌표라 섹션 바로 아래로 옮긴다
  }
  const snapTo = (v, size, cands) => { let best = null; for (const c of cands) for (const off of [0, size / 2, size]) { const dd = c - (v + off); if (Math.abs(dd) < 6 && (!best || Math.abs(dd) < Math.abs(best.d))) best = { d: dd, at: c } } return best }
  const move = (e) => {
    const d = drag.current
    if (!d) { const { id, sec } = hit(e); const h = id && id !== sec ? id : null; if (h !== app.get().hover) app.set({ hover: h }); return }
    const z = app.get().zoom; const dx = (e.clientX - d.sx) / z, dy = (e.clientY - d.sy) / z
    if (d.type === 'crop') { const el = canvasRef.current.querySelector(`[data-id="${d.id}"]`).getBoundingClientRect(); const k = 100 / (d.c0.z || 1); A.setNode(d.id, { crop: { ...d.c0, x: Math.max(0, Math.min(100, d.c0.x - (dx * z / el.width) * k)), y: Math.max(0, Math.min(100, d.c0.y - (dy * z / el.height) * k)) } }, false); return }
    if (d.type === 'move') {
      if (!d.started) { if (Math.hypot(dx, dy) < 4) return; startFree(d) }
      let x = d.f0.x + dx, y = d.f0.y + dy; const g = []
      if (app.get().snap) { const sx = snapTo(x, d.f0.w, d.xs), sy = snapTo(y, d.f0.h, d.ys); if (sx) { x += sx.d; g.push({ v: true, at: sx.at }) } if (sy) { y += sy.d; g.push({ v: false, at: sy.at }) } }
      setGuides(g.map((q) => ({ ...q, sec: d.sec })))
      mutate((q) => { const f = find(q.sections, d.id); f.node.free = { ...f.node.free, x: Math.round(x), y: Math.round(y) } }, { history: false })
    }
    if (d.type === 'resize') {
      const f0 = d.f0; let { x, y, w, h } = f0
      if (d.h.includes('e')) w = Math.max(16, f0.w + dx); if (d.h.includes('s')) h = Math.max(16, f0.h + dy)
      if (d.h.includes('w')) { w = Math.max(16, f0.w - dx); x = f0.x + f0.w - w } if (d.h.includes('n')) { h = Math.max(16, f0.h - dy); y = f0.y + f0.h - h }
      if (d.keep && d.h.length === 2) { const k = Math.max(w / f0.w, h / f0.h); w = f0.w * k; h = f0.h * k; if (d.h.includes('w')) x = f0.x + f0.w - w; if (d.h.includes('n')) y = f0.y + f0.h - h }
      mutate((q) => { const f = find(q.sections, d.id); f.node.free = { ...f.node.free, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) }; if (f.node.t === 'text') f.node.s = { ...f.node.s, height: undefined } }, { history: false })
    }
    if (d.type === 'rotate') { let a = (Math.atan2(e.clientY - d.cy, e.clientX - d.cx) * 180) / Math.PI - 90; if (e.shiftKey || Math.abs(a % 45) < 3) a = Math.round(a / 45) * 45; mutate((q) => { const f = find(q.sections, d.id); f.node.free = { ...f.node.free, r: Math.round(a) } }, { history: false }) }
  }
  const up = () => { drag.current = null; setGuides([]) }
  const handleDown = (e, h) => { e.stopPropagation(); const f = selected(); if (!f?.node.free) return; mutate(() => {}); if (h === 'rot') { const el = canvasRef.current.querySelector(`[data-id="${f.node.id}"]`).getBoundingClientRect(); drag.current = { type: 'rotate', id: f.node.id, cx: el.left + el.width / 2, cy: el.top + el.height / 2 } } else drag.current = { type: 'resize', id: f.node.id, h, sx: e.clientX, sy: e.clientY, f0: { ...f.node.free }, keep: f.node.t !== 'text' && f.node.t !== 'box' && f.node.t !== 'shape' }; inRef.current.setPointerCapture(e.pointerId) }
  const dbl = (e) => { const { id, sec } = hit(e); if (!id || id === sec) return; const f = find(p.sections, id); if (f.node.t === 'text') { mutate(() => {}); app.set({ editing: id }) } else if (f.node.t === 'img' && f.node.src && !f.node.free?.r) startCrop(id) }
  const wheel = (e) => { if (!cropping) return; const { id } = hit(e); if (id !== cropping) return; e.preventDefault(); const f = find(app.get().project.sections, id); const c = f.node.crop || { x: 50, y: 50, z: 1 }; A.setNode(id, { crop: { ...c, z: Math.max(1, Math.min(5, (c.z || 1) * (e.deltaY < 0 ? 1.08 : 0.93))) } }, false) }
  useEffect(() => { const el = inRef.current; el.addEventListener('wheel', wheel, { passive: false }); return () => el.removeEventListener('wheel', wheel) })
  const drop = (e) => {
    const raw = e.dataTransfer.getData('application/x-eds'); if (!raw) return; e.preventDefault()
    const { id, sec } = hit(e); if (!sec) return
    const sr = canvasRef.current.querySelector(`[data-sec="${sec}"]`).getBoundingClientRect(); const z = app.get().zoom
    app.set({ sel: { sec, node: null } })
    A.placeItem(JSON.parse(raw), { sec, targetId: id, x: (e.clientX - sr.left) / z, y: (e.clientY - sr.top) / z })
  }
  const onText = (id, text) => { A.setNode(id, { text }, false); app.set({ editing: null }) }
  const sf = sel?.node ? find(p.sections, sel.node) : null
  const sr = geo.sel; const secR = geo.secs.find((s) => s.id === sel?.sec)
  const cv = geo.cv || { x: 0, y: 0, w: 0 }
  return <div className="stage" onPointerDown={(e) => { if (e.target === e.currentTarget || e.target === inRef.current) app.set({ sel: null }) }}>
    <div className="stage-in" ref={inRef} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => !drag.current && app.set({ hover: null })}>
      <style>{PAGE_CSS}</style>
      <div className="canvas" ref={canvasRef} style={{ zoom, touchAction: mode === 'free' && sel?.node ? 'none' : 'auto' }} onPointerDown={down} onDoubleClick={dbl} onDragOver={(e) => e.preventDefault()} onDrop={drop}>
        <Page project={p} ctx={{ editing, onText, playKeys: playKey }} style={thumb ? { background: 'transparent', display: 'flex', flexDirection: 'column', gap: '48px' } : null} />
      </div>
      <div className="ov" style={{ width: '100%', height: '100%' }}>
        {geo.secs.map((s, i) => <div key={'a' + s.id} className="addsec" style={{ top: s.y + s.h + (thumb ? 24 * zoom : 0) }}><button onClick={() => openDialog('addSection', { after: s.id })}><Ic n="Plus" size={12} />{thumb ? '썸네일 추가' : '섹션 추가'}</button></div>)}
        {secR && <div className="box secbox" style={{ left: secR.x, top: secR.y, width: secR.w, height: secR.h }} />}
        {secR && !cropping && <div className="tbar" style={{ left: Math.max(4, secR.x + secR.w - (window.innerWidth < 900 ? 240 : 318)), top: Math.max(4, secR.y - 38) }}>
          <button onClick={() => A.attachToChat({ type: 'section', id: secR.id, label: A.secLabel(p, secR.id) })}><Ic n="MessageSquare" size={14} /><span className="hide-m">채팅에서 수정하기</span></button><i />
          <button title="위로" onClick={() => A.moveSection(secR.id, -1)}><Ic n="ArrowUp" size={14} /></button>
          <button title="아래로" onClick={() => A.moveSection(secR.id, 1)}><Ic n="ArrowDown" size={14} /></button>
          <button title="애니메이션 재생" onClick={() => A.replay(secR.id)}><Ic n="Play" size={14} /></button>
          <button title="애니메이션 끄기" className={p.sections.find((x) => x.id === secR.id)?.animOff ? 'on' : ''} onClick={() => mutate((q) => { const s = q.sections.find((x) => x.id === secR.id); s.animOff = !s.animOff })}><Ic n="ZapOff" size={14} /></button>
          <button title="복제" onClick={() => A.dupSection(secR.id)}><Ic n="Copy" size={14} /></button>
          <button title="삭제" onClick={() => A.delSection(secR.id)}><Ic n="Trash" size={14} /></button>
        </div>}
        {geo.hov && !drag.current && <div className="box hover" style={{ left: geo.hov.x, top: geo.hov.y, width: geo.hov.w, height: geo.hov.h }} />}
        {sf && sr && !editing && (() => { const fr = sf.node.free; const z = zoom; const b = fr && secR ? { x: secR.x + fr.x * z, y: secR.y + fr.y * z, w: fr.w * z, h: sf.node.t === 'text' ? sr.h : fr.h * z } : sr
          return <>
            <div className="box" style={{ left: b.x, top: b.y, width: b.w, height: b.h, transform: fr?.r ? `rotate(${fr.r}deg)` : undefined, pointerEvents: 'none' }}>
              <span className="tag">{fr ? 'Free' : sf.node.name || NAME[sf.node.t]}</span>
              {fr && !cropping && <>{['nw', 'ne', 'sw', 'se'].map((h) => <span key={h} className="h" style={{ [h[0] === 'n' ? 'top' : 'bottom']: -6, [h[1] === 'w' ? 'left' : 'right']: -6, cursor: h === 'nw' || h === 'se' ? 'nwse-resize' : 'nesw-resize' }} onPointerDown={(e) => handleDown(e, h)} />)}<span className="rot" onPointerDown={(e) => handleDown(e, 'rot')} /></>}
            </div>
            <div className="tbar" style={{ left: Math.max(4, sr.x), top: sr.y + sr.h + (fr ? 36 : 8) }}>
              {cropping ? <><button onClick={() => endCrop(true)}><Ic n="Check" size={14} />적용</button><button onClick={() => endCrop(false)}><Ic n="X" size={14} />취소</button></> : <>
                {sf.node.t === 'text' && <button title="글자 고치기" onClick={() => { mutate(() => {}); app.set({ editing: sf.node.id }) }}><Ic n="Pencil" size={14} /></button>}
                {sf.node.t === 'img' && sf.node.src && <button title="보이는 위치·확대 조절" onClick={() => startCrop(sf.node.id)}><Ic n="Crop" size={14} /></button>}
                {sf.parent && !sf.parent.type && sf.parent.id !== sf.sec.id && <button title="상위 묶음 선택" onClick={() => app.set({ sel: { sec: sf.sec.id, node: sf.parent.id } })}><Ic n="CornerLeftUp" size={14} /></button>}
                <button title="앞 순서로" onClick={() => A.shiftNode(sf.node.id, -1)}><Ic n="ChevronUp" size={14} /></button>
                <button title="뒤 순서로" onClick={() => A.shiftNode(sf.node.id, 1)}><Ic n="ChevronDown" size={14} /></button>
                <button title="복제" onClick={() => A.duplicateNode(sf.node.id)}><Ic n="Copy" size={14} /></button>
                <button title="채팅에서 수정하기" onClick={A.attachSelection}><Ic n="MessageSquare" size={14} /></button>
                {fr && <button title="기본 배치로 되돌리기" onClick={() => A.setNode(sf.node.id, { free: undefined, z: undefined })}><Ic n="Undo2" size={14} /></button>}
                <button title="삭제" onClick={() => A.removeNode(sf.node.id)}><Ic n="Trash" size={14} /></button></>}
            </div></> })()}
        {guides.map((g, i) => { const s = geo.secs.find((x) => x.id === g.sec); if (!s) return null; return g.v ? <div key={i} className="guide-l" style={{ left: s.x + g.at * zoom, top: s.y, width: 1, height: s.h }} /> : <div key={i} className="guide-l" style={{ left: s.x, top: s.y + g.at * zoom, width: s.w, height: 1 }} /> })}
      </div>
    </div>
  </div>
}
let cropOrig = null
function startCrop(id) { const f = find(app.get().project.sections, id); cropOrig = f.node.crop; mutate(() => {}); app.set({ cropping: id, sel: { sec: f.sec.id, node: id } }) }
function endCrop(ok) { const id = app.get().cropping; if (!id) return; if (!ok) A.setNode(id, { crop: cropOrig }, false); app.set({ cropping: null }) }

function AddSection() {
  const data = useApp((s) => s.dialogData) || {}; const p = useApp((s) => s.project); const index = useApp((s) => s.index)
  const [tab, setTab] = useState('blank'); const [other, setOther] = useState(null)
  const favs = JSON.parse(localStorage.getItem('eds.favsec') || '[]')
  const [, force] = useState(0)
  const add = (sec) => { A.addSection(reId(sec), data.after); closeDialog() }
  const star = (sec) => { const cur = JSON.parse(localStorage.getItem('eds.favsec') || '[]'); const has = cur.some((x) => x.id === sec.id); const flat = JSON.parse(JSON.stringify(sec)); const strip = (n) => { if (n.src?.startsWith('m:')) n.src = ''; (n.kids || []).forEach(strip) }; strip(flat); try { localStorage.setItem('eds.favsec', JSON.stringify(has ? cur.filter((x) => x.id !== sec.id) : [...cur, flat].slice(-30))) } catch { toast('저장 공간이 부족합니다') } force((x) => x + 1) }
  const importFrom = async (sec) => { // 다른 프로젝트의 사진도 함께 가져온다
    const ids = new Set(); const f = (n) => { if (n.src?.startsWith('m:')) ids.add(n.src.slice(2)); (n.kids || []).forEach(f) }; f(sec)
    const have = new Set(p.media.map((m) => m.id)); const bring = other.media.filter((m) => ids.has(m.id) && !have.has(m.id))
    if (bring.length) patchProject((q) => ({ media: [...bring, ...q.media] })); add(sec)
  }
  const Mini = ({ sec, onPick }) => <div className="tile" style={{ alignItems: 'stretch', cursor: 'pointer', padding: 8 }}><button onClick={onPick} style={{ textAlign: 'left' }}><div style={{ fontWeight: 500, color: 'var(--ink)' }}>{sec.name}</div><div className="muted" style={{ fontSize: 12, height: 32, overflow: 'hidden' }}>{(sec.kids || []).map(function t(n) { return n.t === 'text' ? n.text : (n.kids || []).map(t).join(' ') }).join(' ').slice(0, 44)}</div></button><button className="ibtn" style={{ position: 'absolute', right: 2, top: 2, color: favs.some((x) => x.id === sec.id) ? 'var(--accent)' : undefined }} title="자주 쓰는 섹션" onClick={() => star(sec)}><Ic n="Star" size={14} style={favs.some((x) => x.id === sec.id) ? { fill: 'currentColor' } : null} /></button></div>
  return <Modal title={p.kind === 'thumb' ? '썸네일 추가' : '섹션 추가'} onClose={closeDialog} wide><div className="modal-b">
    <Seg value={tab} onChange={setTab} options={[['other', '기존 디자인에서 불러오기'], ['fav', '자주 쓰는 섹션'], ['blank', '기본 섹션']]} />
    {tab === 'blank' && <div className="three">{BLANKS.map((b) => <button key={b.key} className="tile" style={{ minHeight: 88, cursor: 'pointer' }} onClick={() => { const s = b.make(); if (p.kind === 'thumb') s.s = { ...s.s, width: W + 'px', height: W + 'px', minHeight: W + 'px', justifyContent: 'center' }; add(s) }}><Ic n={b.key === 'text' ? 'Type' : b.key === 'empty' ? 'Square' : b.key === 'two-col' ? 'Columns2' : 'Image'} size={18} />{b.label}</button>)}</div>}
    {tab === 'fav' && (!favs.length ? <div className="empty">별표한 섹션이 없습니다. 기존 디자인에서 별표를 눌러 모아 두세요</div> : <div className="three">{favs.map((s) => <Mini key={s.id} sec={s} onPick={() => add(s)} />)}</div>)}
    {tab === 'other' && (!other ? <div className="col">{index.filter((m) => m.kind === p.kind).map((m) => <button key={m.id} className="nav" onClick={async () => setOther(m.id === p.id ? p : await loadProject(m.id))}><Ic n="FolderOpen" />{m.name}{m.id === p.id && <span className="cnt">지금 프로젝트</span>}</button>)}</div> : <><button className="btn sm ghost" style={{ alignSelf: 'flex-start' }} onClick={() => setOther(null)}><Ic n="ArrowLeft" />{other.name}</button><div className="three">{other.sections.map((s) => <Mini key={s.id} sec={s} onPick={() => importFrom(s)} />)}</div></>)}
  </div></Modal>
}
function ApproveSettings() {
  const p = useApp((s) => s.project); const a = p.approve
  const set = (patch) => patchProject({ approve: { ...a, ...patch } })
  return <Modal title="도구 승인 설정" onClose={closeDialog} footer={<button className="btn primary" onClick={closeDialog}>확인</button>}><div className="modal-b">
    <Field label="이미지 생성 AI 모델"><Seg value={a.imageModel} onChange={(v) => set({ imageModel: v })} options={[['default', '기본값'], ['fast', 'Fast'], ['openai', 'OpenAI'], ['google', 'Google']]} /></Field>
    {[['image', '이미지 생성 자동 승인'], ['video', 'GIF·영상 생성 자동 승인'], ['del', '섹션 삭제 자동 승인']].map(([k, l]) => <label key={k} className="row between" style={{ height: 36 }}><span>{l}</span><input type="checkbox" checked={!!a[k]} onChange={(e) => set({ [k]: e.target.checked })} /></label>)}
    <p className="muted" style={{ fontSize: 13 }}>자동 승인을 켜도 사진 생성에는 AI API 비용이 듭니다</p>
  </div></Modal>
}
function Info() {
  const p = useApp((s) => s.project); const v = p.product
  const set = (patch) => patchProject({ product: { ...v, ...patch } })
  return <Modal title="프로젝트 정보" onClose={closeDialog} footer={<button className="btn primary" onClick={closeDialog}>확인</button>}><div className="modal-b">
    <Field label="상품명"><input className="input" value={v.name} onChange={(e) => set({ name: e.target.value })} /></Field>
    <Field label="한 줄 설명"><input className="input" value={v.oneLine} onChange={(e) => set({ oneLine: e.target.value })} /></Field>
    <Field label="특징(줄마다 하나)"><textarea className="textarea" rows={5} value={v.features.join('\n')} onChange={(e) => set({ features: e.target.value.split('\n') })} /></Field>
    <Field label="가격·구성·인증 등 사실"><textarea className="textarea" rows={2} value={v.price || ''} onChange={(e) => set({ price: e.target.value })} /></Field>
    <div className="muted mono" style={{ fontSize: 12 }}>섹션 {p.sections.length}개 · 사진 {p.media.length}개 · 만든 날 {new Date(p.createdAt).toLocaleDateString('ko-KR')}</div>
  </div></Modal>
}

function TopBar() {
  const p = useApp((s) => s.project); const hist = useApp((s) => s.history.length); const fut = useApp((s) => s.future.length); const saved = useApp((s) => s.saved); const view = useApp((s) => s.view); const snap = useApp((s) => s.snap)
  const [menu, setMenu] = useState(false)
  return <div className="topbar">
    <button className="ibtn" title="홈으로" onClick={async () => { await flushSave(); go('home') }}><Ic n="ArrowLeft" size={18} /></button>
    <button className="ibtn" title="되돌리기 (Ctrl+Z)" disabled={!hist} onClick={undo}><Ic n="Undo2" size={18} /></button>
    <button className="ibtn" title="다시 하기 (Ctrl+Shift+Z)" disabled={!fut} onClick={redo}><Ic n="Redo2" size={18} /></button>
    <input className="name hide-m" value={p.name} onChange={(e) => patchProject({ name: e.target.value })} aria-label="프로젝트 이름" />
    <span className="muted hide-m" style={{ fontSize: 12 }}>{saved === 'saving' ? '저장 중' : saved === 'saved' ? '방금 저장됨' : ''}</span>
    <div className="grow" />
    <Seg value={view} onChange={(v) => app.set({ view: v, sel: null })} options={[['page', p.kind === 'thumb' ? '썸네일' : '페이지'], ['studio', '이미지']]} />
    <div className="grow" />
    <button className="ibtn hide-m" title="사용법 가이드" onClick={() => window.open('/?guide=1', '_blank', 'noopener')}><Ic n="CircleQuestionMark" size={18} /></button>
    <div style={{ position: 'relative' }}><button className="ibtn" onClick={() => setMenu(!menu)} aria-label="더보기"><Ic n="EllipsisVertical" size={18} /></button>
      {menu && <Menu onClose={() => setMenu(false)} style={{ right: 0, top: 36 }} items={[
        { icon: 'Magnet', label: 'Snap(정렬 맞춤)', right: <span className="muted" style={{ fontSize: 12 }}>{snap ? '켜짐' : '꺼짐'}</span>, on: () => app.set({ snap: !snap }) },
        { icon: 'Share2', label: '공유', on: () => openDialog('export', { tab: 'web' }) },
        { icon: 'Copy', label: '복제하기', on: async () => { await flushSave(); const c = await duplicateProject(p.id); openProject(c); toast('복제한 프로젝트를 열었습니다') } },
        { icon: 'ShieldCheck', label: '도구 승인 설정', on: () => openDialog('approve') },
        { icon: 'Info', label: '프로젝트 정보', on: () => openDialog('info') }, '-',
        { icon: 'KeyRound', label: 'AI 설정', on: () => openDialog('settings') },
      ]} />}
    </div>
    <button className="btn primary sm" onClick={() => openDialog('export')}><Ic n="Download" />내보내기</button>
  </div>
}

export function Editor() {
  const p = useApp((s) => s.project); const mode = useApp((s) => s.mode); const zoom = useApp((s) => s.zoom); const view = useApp((s) => s.view); const dialog = useApp((s) => s.dialog); const pane = useApp((s) => s.mobilePane)
  useEffect(() => { if (window.innerWidth < 900) app.set({ zoom: Math.max(0.3, Math.min(0.6, (window.innerWidth - 16) / W)) }) }, [])
  useEffect(() => {
    const k = (e) => {
      const s = app.get(); const tag = document.activeElement?.tagName; const typing = s.editing || /INPUT|TEXTAREA|SELECT/.test(tag) || document.activeElement?.isContentEditable
      const mod = e.ctrlKey || e.metaKey
      if (mod && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.shiftKey ? redo() : undo(); return }
      if (mod && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); redo(); return }
      if (typing || s.dialog) return
      if (s.cropping) { if (e.key === 'Enter') endCrop(true); if (e.key === 'Escape') endCrop(false); return }
      const f = selected()
      if (e.key === 'Escape') app.set({ sel: null })
      if (!f || f.isSection) return
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); A.removeNode(f.node.id) }
      if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); A.duplicateNode(f.node.id) }
      if (f.node.free && e.key.startsWith('Arrow')) { e.preventDefault(); const d = e.shiftKey ? 10 : 1; const fr = f.node.free; A.setNode(f.node.id, { free: { ...fr, x: fr.x + (e.key === 'ArrowLeft' ? -d : e.key === 'ArrowRight' ? d : 0), y: fr.y + (e.key === 'ArrowUp' ? -d : e.key === 'ArrowDown' ? d : 0) } }) }
    }
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k)
  }, [])
  if (!p) return null
  return <div className={'ed' + (mode === 'free' ? ' free' : '')} data-pane={pane || ''}>
    <TopBar />
    <div className="ed-body">
      <Rail />
      {view === 'studio' ? <Studio /> : <>
        <Panel />
        <div style={{ position: 'relative', minHeight: 0, minWidth: 0, display: 'grid' }}>
          <Stage />
          <div className="float bl"><button className="ibtn" onClick={() => app.set({ zoom: Math.max(0.2, +(zoom - 0.1).toFixed(2)) })} aria-label="축소"><Ic n="Minus" /></button><span className="mono" style={{ width: 44, textAlign: 'center', fontSize: 12 }}>{Math.round(zoom * 100)}%</span><button className="ibtn" onClick={() => app.set({ zoom: Math.min(1.5, +(zoom + 0.1).toFixed(2)) })} aria-label="확대"><Ic n="Plus" /></button></div>
          <div className="float bc"><Seg value={mode} onChange={(v) => app.set({ mode: v })} options={[['basic', '기본'], ['free', '자유']]} /></div>
        </div>
        <Chat />
      </>}
    </div>
    {dialog === 'addSection' && <AddSection />}
    {dialog === 'approve' && <ApproveSettings />}
    {dialog === 'info' && <Info />}
    {dialog === 'export' && <ExportModal />}
    {dialog === 'settings' && <Settings />}
  </div>
}
