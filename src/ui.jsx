import React, { useEffect, useRef, useState } from 'react'
import { Ic } from './render.jsx'
import { app, useApp } from './store.js'

export const Logo = ({ small }) => <div className="logo" style={small ? { padding: 0 } : null}>
  <svg width="24" height="24" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#171717" /><path d="M9 6v6M6 9h6M23 26v-6M26 23h-6" stroke="#fafafa" strokeWidth="1.6" strokeLinecap="round" /><rect x="11" y="11" width="10" height="10" rx="1.5" fill="#e8590c" /></svg>
  <span>이음 상세스튜디오</span>
</div>

export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => { const k = (e) => e.key === 'Escape' && onClose?.(); window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k) }, [])
  return <div className="modal-bg" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
    <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-label={title}>
      <div className="modal-h"><span>{title}</span><button className="ibtn" onClick={onClose} aria-label="닫기"><Ic n="X" /></button></div>
      {children}
      {footer && <div className="modal-f">{footer}</div>}
    </div>
  </div>
}
export const Field = ({ label, children, hint }) => <label className="field"><span className="label">{label}</span>{children}{hint && <span className="muted" style={{ fontSize: 12, marginTop: 4 }}>{hint}</span>}</label>
export const Seg = ({ value, onChange, options }) => <div className="seg">{options.map(([v, l]) => <button key={String(v)} type="button" className={value === v ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>)}</div>
export function Num({ label, value, onChange, min = 0, max = 999, step = 1, unit = '' }) {
  return <label className="field"><span className="label">{label}</span><div className="row"><input className="input mono" type="number" min={min} max={max} step={step} value={value ?? ''} onChange={(e) => onChange(e.target.value === '' ? undefined : Number(e.target.value))} />{unit && <span className="muted">{unit}</span>}</div></label>
}
export function Slider({ label, value, onChange, min = 0, max = 100, step = 1, unit = '' }) {
  return <label className="field"><span className="label row between"><span>{label}</span><span className="mono">{value}{unit}</span></span><input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} /></label>
}
const toHex = (v) => (/^#[0-9a-f]{6}$/i.test(v || '') ? v : '#000000')
export function Color({ label, value, onChange, vars = true }) {
  const t = useApp((s) => s.project?.theme)
  const sw = vars && t ? [['var(--c1)', t.c1], ['var(--c2)', t.c2], ['var(--c3)', t.c3], ['var(--ink)', t.ink], ['var(--bg)', t.bg], ['#ffffff', '#ffffff'], ['#111111', '#111111']] : []
  const shown = sw.find((x) => x[0] === value)?.[1] || value
  return <div className="field"><span className="label">{label}</span>
    <div className="row wrap" style={{ gap: 4 }}>
      <input type="color" value={toHex(shown)} onChange={(e) => onChange(e.target.value)} aria-label={label} />
      {sw.map(([v, c]) => <button key={v} type="button" title={v.startsWith('var') ? '프로젝트 색상' : v} onClick={() => onChange(v)} style={{ width: 20, height: 20, borderRadius: 6, background: c, boxShadow: value === v ? '0 0 0 2px var(--ink)' : 'inset 0 0 0 1px var(--line2)' }} />)}
      {value && <button type="button" className="ibtn" style={{ width: 24, height: 24 }} title="색 지우기" onClick={() => onChange(undefined)}><Ic n="Ban" size={14} /></button>}
    </div></div>
}
// 단색 또는 그라데이션
export function Paint({ label, value, onChange }) {
  const m = /linear-gradient\((\d+)deg,\s*(#[0-9a-f]{6})[^,]*,\s*(#[0-9a-f]{6})/i.exec(value || '')
  const [mode, setMode] = useState(m ? 'grad' : 'solid')
  const a = m?.[2] || '#c2410c', b = m?.[3] || '#f59e0b', deg = Number(m?.[1] || 135)
  return <div className="grp">
    <div className="row between"><span className="grp-t">{label}</span><Seg value={mode} onChange={(v) => { setMode(v); onChange(v === 'grad' ? `linear-gradient(${deg}deg, ${a} 0%, ${b} 100%)` : undefined) }} options={[['solid', '단색'], ['grad', '그라데이션']]} /></div>
    {mode === 'solid' ? <Color label="" value={m ? undefined : value} onChange={onChange} /> : <div className="row"><input type="color" value={a} onChange={(e) => onChange(`linear-gradient(${deg}deg, ${e.target.value} 0%, ${b} 100%)`)} /><input type="color" value={b} onChange={(e) => onChange(`linear-gradient(${deg}deg, ${a} 0%, ${e.target.value} 100%)`)} /><input type="range" min="0" max="360" value={deg} onChange={(e) => onChange(`linear-gradient(${e.target.value}deg, ${a} 0%, ${b} 100%)`)} /></div>}
  </div>
}
export function Menu({ items, onClose, style }) {
  const ref = useRef(null)
  useEffect(() => { const h = (e) => { if (!ref.current?.contains(e.target)) onClose() }; setTimeout(() => window.addEventListener('pointerdown', h), 0); return () => window.removeEventListener('pointerdown', h) }, [])
  return <div className="menu" ref={ref} style={style}>{items.map((it, i) => it === '-' ? <hr key={i} /> : <button key={i} className={it.danger ? 'danger' : ''} style={it.danger ? { color: 'var(--bad)' } : null} onClick={() => { onClose(); it.on() }}>{it.icon && <Ic n={it.icon} />}<span className="grow">{it.label}</span>{it.right}</button>)}</div>
}
export const Toast = () => { const t = useApp((s) => s.toast); return t ? <div className="toast" role="status">{t}</div> : null }
export const Spinner = ({ size = 16 }) => <Ic n="LoaderCircle" size={size} className="spin" />
export function pickFiles(accept = 'image/*', multiple = true) {
  return new Promise((res) => { const i = document.createElement('input'); i.type = 'file'; i.accept = accept; i.multiple = multiple; i.onchange = () => res([...i.files]); i.click() })
}
export const openDialog = (name, data) => app.set({ dialog: name, dialogData: data })
export const closeDialog = () => app.set({ dialog: null, dialogData: null })
