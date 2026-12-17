// 프로젝트 저장(IndexedDB)과 편집 상태
import { get, set, del } from 'idb-keyval'
import { useSyncExternalStore } from 'react'

export const uid = () => Math.random().toString(36).slice(2, 10)
export const clone = (v) => JSON.parse(JSON.stringify(v))

function createStore(init) {
  let s = init
  const ls = new Set()
  return {
    get: () => s,
    set: (p) => { s = { ...s, ...(typeof p === 'function' ? p(s) : p) }; ls.forEach((l) => l()) },
    sub: (l) => { ls.add(l); return () => ls.delete(l) },
  }
}

export const app = createStore({
  route: { page: 'home' }, // home | plan | generating | editor | thumbPlan | shortsPlan | shorts | guide
  index: [],               // 프로젝트 목록(메타)
  project: null,
  sel: null,               // { sec, node }
  editing: null,           // 글자 편집 중인 노드 id
  cropping: null,          // 사진 위치 조절 중인 노드 id
  mode: 'basic',           // basic | free
  zoom: 0.6,
  panel: 'sections',
  view: 'page',            // page | studio
  history: [], future: [],
  saved: 'idle',           // idle | saving | saved
  playKey: {},             // 섹션별 애니메이션 다시 재생 키
  attach: [],              // 채팅 첨부 { type:'section'|'node'|'image', id, label, src? }
  chatBusy: false,
  snap: true,
  toast: null,
  mobilePane: null,        // 좁은 화면에서 열린 서랍: panel | chat
  hover: null,
  dialog: null,            // 열려 있는 창 이름
  aiSeed: null,            // AI 생성 패널에 미리 채울 값
  cfg: { server: { gemini: false, openai: false }, models: {} },
  keys: JSON.parse(localStorage.getItem('eds.keys') || '{}'),
})
export const useApp = (sel) => useSyncExternalStore(app.sub, () => sel(app.get()))
export const go = (page, extra = {}) => app.set({ route: { page, ...extra } })
export const toast = (msg) => { app.set({ toast: msg }); clearTimeout(toast.t); toast.t = setTimeout(() => app.set({ toast: null }), 2600) }
export const hasAI = () => { const s = app.get(); return !!(s.cfg.server.gemini || s.cfg.server.openai || s.keys.gemini || s.keys.openai) }
export const saveKeys = (keys) => { localStorage.setItem('eds.keys', JSON.stringify(keys)); app.set({ keys }) }

// ── 목록
export async function loadIndex() { app.set({ index: (await get('index')) || [] }) }
async function writeIndex(index) { await set('index', index); app.set({ index }) }
const metaOf = (p) => ({ id: p.id, name: p.name, kind: p.kind, fav: !!p.fav, updatedAt: p.updatedAt, cover: coverOf(p) })
function coverOf(p) {
  const m = p.media?.find((x) => x.kind !== 'video' && x.purpose !== 'ref' && x.purpose !== 'info') || p.media?.find((x) => x.kind !== 'video')
  return m?.thumb || ''
}
export async function saveProject(p) {
  p.updatedAt = Date.now()
  await set('p:' + p.id, p)
  const idx = app.get().index.filter((x) => x.id !== p.id)
  await writeIndex([metaOf(p), ...idx])
}
export const loadProject = (id) => get('p:' + id)
export async function removeProject(id) { await del('p:' + id); await writeIndex(app.get().index.filter((x) => x.id !== id)) }
export async function patchMeta(id, patch) {
  const p = await loadProject(id); if (!p) return
  Object.assign(p, patch); await set('p:' + id, p)
  await writeIndex(app.get().index.map((x) => (x.id === id ? { ...x, ...patch } : x)))
}
export async function duplicateProject(id) {
  const p = await loadProject(id); if (!p) return
  const c = clone(p); c.id = uid(); c.name = p.name + ' 복사본'; c.published = null; c.hosted = null
  await saveProject(c); return c
}

export function newProject(kind, patch = {}) {
  return {
    id: uid(), kind, name: '새 프로젝트', fav: false, createdAt: Date.now(), updatedAt: Date.now(),
    product: { oneLine: '', name: '', category: '', features: [], target: '', mood: '', price: '' },
    theme: null, sections: [], media: [], model: null, chat: [],
    approve: { image: false, video: false, del: false, imageModel: 'default' },
    ...patch,
  }
}

// ── 편집기 열기/저장
let saveTimer
export function openProject(p, page) {
  app.set({ project: p, sel: null, editing: null, cropping: null, history: [], future: [], attach: [], view: 'page', mode: 'basic', panel: 'sections', saved: 'idle', route: { page: page || (p.kind === 'shorts' ? 'shorts' : 'editor') } })
}
function scheduleSave() {
  app.set({ saved: 'saving' })
  clearTimeout(saveTimer)
  saveTimer = setTimeout(async () => { const p = app.get().project; if (p) { await saveProject(p); app.set({ saved: 'saved' }) } }, 700)
}
export async function flushSave() { clearTimeout(saveTimer); const p = app.get().project; if (p) { await saveProject(p); app.set({ saved: 'saved' }) } }

// 디자인(섹션·테마)을 바꾸는 편집. 되돌리기에 쌓인다.
export function mutate(fn, { history = true } = {}) {
  const s = app.get(); const p = s.project; if (!p) return
  const next = { ...p, sections: clone(p.sections), theme: { ...p.theme } }
  fn(next)
  app.set({ project: next, ...(history ? { history: [...s.history.slice(-60), { sections: p.sections, theme: p.theme }], future: [] } : {}) })
  scheduleSave()
}
// 디자인 밖의 값(미디어, 채팅, 설정 등)
export function patchProject(patch) {
  const p = app.get().project; if (!p) return
  app.set({ project: { ...p, ...(typeof patch === 'function' ? patch(p) : patch) } })
  scheduleSave()
}
export function undo() {
  const s = app.get(); if (!s.history.length) return
  const h = s.history[s.history.length - 1]
  app.set({ project: { ...s.project, ...h }, history: s.history.slice(0, -1), future: [{ sections: s.project.sections, theme: s.project.theme }, ...s.future], sel: null, editing: null })
  scheduleSave()
}
export function redo() {
  const s = app.get(); if (!s.future.length) return
  const f = s.future[0]
  app.set({ project: { ...s.project, ...f }, future: s.future.slice(1), history: [...s.history, { sections: s.project.sections, theme: s.project.theme }], sel: null, editing: null })
  scheduleSave()
}

// ── 트리 도우미
export function walk(nodes, fn, parent = null, sec = null) {
  for (let i = 0; i < (nodes || []).length; i++) {
    const n = nodes[i]
    if (fn(n, parent, i, sec) === false) return false
    if (n.kids && walk(n.kids, fn, n, sec) === false) return false
  }
}
export function find(sections, id) {
  let out = null
  for (const sec of sections) {
    if (sec.id === id) return { node: sec, list: sections, index: sections.indexOf(sec), sec, parent: null, isSection: true }
    walk(sec.kids, (n, parent, i) => { if (n.id === id) { out = { node: n, list: parent ? parent.kids : sec.kids, index: i, sec, parent: parent || sec }; return false } })
    if (out) return out
  }
  return null
}
export const reId = (n) => { const c = clone(n); const f = (x) => { x.id = uid(); (x.kids || []).forEach(f) }; f(c); return c }
export const selected = () => { const s = app.get(); return s.sel?.node && s.project ? find(s.project.sections, s.sel.node) : null }
export const textOf = (n) => (n.t === 'text' ? n.text : (n.kids || []).map(textOf).filter(Boolean).join(' / '))

// ── 미디어
export const mediaSrc = (p, ref) => { if (!ref) return ''; if (!ref.startsWith('m:')) return ref; return p?.media.find((m) => m.id === ref.slice(2))?.src || '' }
export function addMedia(item) {
  const m = { kind: 'upload', purpose: 'product', at: Date.now(), ...item, id: uid() }
  patchProject((p) => ({ media: [m, ...p.media] }))
  return m
}

// ── 사진 도우미
export const loadImg = (src) => new Promise((res, rej) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => res(i); i.onerror = () => rej(new Error('사진을 열 수 없습니다')); i.src = src })
export const fileToDataURL = (f) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(f) })
export async function shrink(src, max = 1800, type = 'image/jpeg', q = 0.9) {
  const img = await loadImg(src)
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight))
  const png = /^data:image\/png/.test(src)
  if (k === 1 && src.length < 2_600_000) return { src, w: img.naturalWidth, h: img.naturalHeight }
  const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k)
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height)
  return { src: c.toDataURL(png && k === 1 ? 'image/png' : png ? 'image/png' : type, q), w: c.width, h: c.height }
}
export async function thumbOf(src, size = 240) {
  const img = await loadImg(src)
  const k = Math.min(1, size / Math.max(img.naturalWidth, img.naturalHeight))
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k))
  const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height)
  return c.toDataURL('image/jpeg', 0.72)
}
export async function fileToMedia(file, purpose = 'product') {
  if (file.type.startsWith('video/')) {
    if (file.size > 50 * 1024 * 1024) throw new Error('영상은 50MB 이하만 올릴 수 있습니다')
    const src = await fileToDataURL(file)
    return { src, kind: 'video', purpose, name: file.name, thumb: await videoThumb(src).catch(() => '') }
  }
  const raw = await fileToDataURL(file)
  const s = await shrink(raw)
  return { src: s.src, w: s.w, h: s.h, kind: 'upload', purpose, name: file.name, thumb: await thumbOf(s.src) }
}
export async function dataToMedia(src, extra = {}) {
  const s = await shrink(src)
  return { src: s.src, w: s.w, h: s.h, thumb: await thumbOf(s.src), ...extra }
}
export const videoThumb = (src) => new Promise((res, rej) => {
  const v = document.createElement('video'); v.muted = true; v.src = src; v.currentTime = 0.1
  v.onloadeddata = () => { const c = document.createElement('canvas'); const k = 240 / Math.max(v.videoWidth, v.videoHeight); c.width = v.videoWidth * k; c.height = v.videoHeight * k; c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); res(c.toDataURL('image/jpeg', 0.7)) }
  v.onerror = rej
})
export function download(href, name) { const a = document.createElement('a'); a.href = href; a.download = name; document.body.appendChild(a); a.click(); a.remove() }
export const blobURL = (blob) => URL.createObjectURL(blob)
export const safeName = (s) => (s || '프로젝트').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 40) || '프로젝트'
