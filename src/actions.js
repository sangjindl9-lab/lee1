// 편집 동작 모음: 요소·섹션 조작, AI 수정 적용, 승인 카드
import { app, mutate, patchProject, find, uid, reId, toast, addMedia, dataToMedia, mediaSrc, hasAI, walk, selected } from './store.js'
import { buildSection, makeCtx, makeTheme, newImage, W } from './builders.js'
import { chatEdit, aiImage, imagePrompt, productRefs, modelRef } from './ai.js'

const pending = new Map()
export const say = (msg) => patchProject((p) => ({ chat: [...p.chat, { id: uid(), at: Date.now(), ...msg }] }))
const patchMsg = (id, patch) => patchProject((p) => ({ chat: p.chat.map((m) => (m.id === id ? { ...m, ...patch } : m)) }))

// 크레딧이 들거나 되돌리기 어려운 작업은 승인 카드를 거친다.
export function approve({ kind, title, detail, thumbs = [], run }) {
  const p = app.get().project
  if (p.approve?.[kind]) return run()
  const id = uid(); pending.set(id, run)
  say({ id, role: 'approval', kind, title, detail, thumbs, state: 'wait' })
  if (window.innerWidth < 900) app.set({ mobilePane: 'chat' })
}
export async function resolveApproval(id, ok, always) {
  const run = pending.get(id); pending.delete(id)
  const m = app.get().project.chat.find((x) => x.id === id)
  if (always && m) patchProject((p) => ({ approve: { ...p.approve, [m.kind]: true } }))
  patchMsg(id, { state: ok && run ? 'run' : 'no' })
  if (!ok || !run) return
  try { await run(); patchMsg(id, { state: 'done' }) } catch (e) { patchMsg(id, { state: 'fail', error: e.message }) }
}

// ── 요소
export const sectionOf = (id) => find(app.get().project.sections, id)?.sec
export function currentSection() {
  const s = app.get(); const p = s.project
  return (s.sel?.sec && p.sections.find((x) => x.id === s.sel.sec)) || p.sections[0]
}
export function insertNode(node, at) {
  // at: { sec, parentId, index } 없으면 선택한 요소 다음, 그것도 없으면 현재 섹션 끝
  const s = app.get()
  mutate((p) => {
    if (at?.parentId) { const f = find(p.sections, at.parentId); if (f) { const list = f.node.kids || (f.node.kids = []); list.splice(at.index ?? list.length, 0, node); return } }
    const selF = s.sel?.node && !node.free ? find(p.sections, s.sel.node) : null
    if (selF && !selF.isSection) { selF.list.splice(selF.index + 1, 0, node); return }
    const sec = p.sections.find((x) => x.id === (at?.sec || s.sel?.sec)) || p.sections[0]
    if (sec) sec.kids.push(node)
  })
  const sec = sectionOf(node.id)
  app.set({ sel: { sec: sec?.id, node: node.id } })
}
export const setStyle = (id, patch, history = true) => mutate((p) => { const f = find(p.sections, id); if (!f) return; f.node.s = { ...f.node.s, ...patch }; for (const k of Object.keys(patch)) if (patch[k] === undefined || patch[k] === '') delete f.node.s[k] }, { history })
export const setNode = (id, patch, history = true) => mutate((p) => { const f = find(p.sections, id); if (f) Object.assign(f.node, typeof patch === 'function' ? patch(f.node) : patch) }, { history })
export function removeNode(id) { mutate((p) => { const f = find(p.sections, id); if (f && !f.isSection) f.list.splice(f.index, 1) }); app.set({ sel: null }) }
export function duplicateNode(id) {
  let nid
  mutate((p) => { const f = find(p.sections, id); if (!f || f.isSection) return; const c = reId(f.node); if (c.free) { c.free.x += 24; c.free.y += 24 } nid = c.id; f.list.splice(f.index + 1, 0, c) })
  if (nid) app.set({ sel: { sec: sectionOf(nid)?.id, node: nid } })
}
export function shiftNode(id, d) { mutate((p) => { const f = find(p.sections, id); if (!f || f.isSection) return; const to = f.index + d; if (to < 0 || to >= f.list.length) return; f.list.splice(f.index, 1); f.list.splice(to, 0, f.node) }) }
export function zOrder(id, how) {
  mutate((p) => { const f = find(p.sections, id); if (!f || f.isSection) return
    if (f.node.free) { const zs = []; walk(f.sec.kids, (n) => { if (n.free) zs.push(n.z ?? 5) }); f.node.z = how === 'front' ? Math.max(...zs) + 1 : how === 'back' ? Math.max(1, Math.min(...zs) - 1) : Math.max(1, (f.node.z ?? 5) + (how === 'up' ? 1 : -1)); return }
    const to = how === 'front' ? f.list.length - 1 : how === 'back' ? 0 : f.index + (how === 'up' ? 1 : -1)
    if (to < 0 || to >= f.list.length) return; f.list.splice(f.index, 1); f.list.splice(to, 0, f.node) })
}

// ── 섹션
export function addSection(sec, afterId) { mutate((p) => { const i = afterId ? p.sections.findIndex((x) => x.id === afterId) : -1; p.sections.splice(afterId === null ? 0 : i < 0 ? p.sections.length : i + 1, 0, sec) }); app.set({ sel: { sec: sec.id, node: null } }); setTimeout(() => document.querySelector(`[data-sec="${sec.id}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 60) }
export const moveSection = (id, d) => mutate((p) => { const i = p.sections.findIndex((x) => x.id === id); const to = i + d; if (i < 0 || to < 0 || to >= p.sections.length) return; const [s] = p.sections.splice(i, 1); p.sections.splice(to, 0, s) })
export const moveSectionTo = (id, to) => mutate((p) => { const i = p.sections.findIndex((x) => x.id === id); if (i < 0) return; const [s] = p.sections.splice(i, 1); p.sections.splice(Math.max(0, Math.min(p.sections.length, to)), 0, s) })
export const dupSection = (id) => mutate((p) => { const i = p.sections.findIndex((x) => x.id === id); if (i >= 0) p.sections.splice(i + 1, 0, reId(p.sections[i])) })
export function delSection(id, ask = true) {
  const sec = app.get().project.sections.find((x) => x.id === id); if (!sec) return
  const run = () => { mutate((p) => { p.sections = p.sections.filter((x) => x.id !== id) }); app.set({ sel: null }) }
  if (!ask) return run()
  approve({ kind: 'del', title: `'${sec.name}' 섹션 삭제`, detail: '삭제한 뒤에도 되돌리기(Ctrl+Z)로 되살릴 수 있습니다', run })
}
export const replay = (id) => app.set((s) => ({ playKey: { ...s.playKey, [id]: (s.playKey[id] || 0) + 1 } }))

// ── 사진 만들기
export async function generateImage({ nodeId, prompt, ratio = '1:1', refs, useModel = true, raw = false, label = 'AI 생성' }) {
  const p = app.get().project
  const model = useModel ? modelRef(p) : null
  const r = [...(refs?.length ? refs : productRefs(p)), ...(model ? [model] : [])]
  const img = await aiImage({ prompt: raw ? prompt : imagePrompt(p, prompt, { model: !!model }), refs: r, ratio })
  const m = addMedia({ ...(await dataToMedia(img)), kind: 'ai', purpose: 'product', name: label })
  if (nodeId) mutate((q) => { const f = find(q.sections, nodeId); if (f) { f.node.src = 'm:' + m.id; delete f.node.crop } })
  return m
}
export function askGenerateImage(opt) {
  if (!hasAI()) { toast('AI 키가 없습니다. 설정에서 키를 넣어 주세요'); app.set({ dialog: 'settings' }); return }
  const p = app.get().project
  const refs = opt.refs?.length ? opt.refs : productRefs(p)
  const model = opt.useModel !== false ? modelRef(p) : null
  approve({ kind: 'image', title: `이미지 ${opt.count || 1}장 만들기`, detail: opt.prompt, thumbs: [...refs, ...(model ? [model] : [])],
    run: async () => { for (let i = 0; i < (opt.count || 1); i++) await generateImage({ ...opt, nodeId: i === 0 ? opt.nodeId : null }); toast('이미지를 만들었습니다') } })
}

// ── 채팅 수정 적용
const CSS_OK = /^[a-zA-Z]+$/
function cleanStyle(s) { const o = {}; if (!s || typeof s !== 'object') return o; for (const [k, v] of Object.entries(s)) { if (!CSS_OK.test(k)) continue; if (typeof v !== 'string' && typeof v !== 'number') continue; if (/expression|javascript:|@import/i.test(String(v))) continue; if (k === 'position' && v === 'fixed') continue; o[k] = v } return o }
function cleanNode(n, depth = 0) {
  if (!n || typeof n !== 'object' || depth > 5) return null
  const t = ['text', 'icon', 'box', 'img'].includes(n.t) ? n.t : null; if (!t) return null
  const base = { fontFamily: 'var(--bf)', color: 'var(--ink)', wordBreak: 'keep-all', whiteSpace: 'pre-wrap', fontSize: '28px', lineHeight: 1.6 }
  if (t === 'text') return { id: uid(), t, tag: ['p', 'h2', 'h3', 'small'].includes(n.tag) ? n.tag : 'p', text: String(n.text || ''), s: { ...base, ...cleanStyle(n.s) } }
  if (t === 'icon') return { id: uid(), t, icon: String(n.icon || 'Check'), s: { width: '40px', height: '40px', color: 'var(--c1)', flexShrink: 0, ...cleanStyle(n.s) } }
  if (t === 'img') return { ...newImage('', 480), s: { ...newImage('', 480).s, ...cleanStyle(n.s) }, ...(n.prompt ? { prompt: String(n.prompt) } : {}) }
  return { id: uid(), t, s: cleanStyle(n.s), kids: (n.kids || []).map((k) => cleanNode(k, depth + 1)).filter(Boolean) }
}
export function applyOps(ops) {
  const later = []
  const p0 = app.get().project
  const mediaIds = p0.media.filter((m) => m.kind !== 'video' && m.purpose === 'product').map((m) => m.id)
  let count = 0
  mutate((p) => {
    for (const o of ops) {
      try {
        if (o.op === 'set') { const f = find(p.sections, o.id); if (!f) continue; if (o.s) f.node.s = { ...f.node.s, ...cleanStyle(o.s) }; if (typeof o.text === 'string' && f.node.t === 'text') f.node.text = o.text; if (o.icon && f.node.t === 'icon') f.node.icon = String(o.icon); if (o.name) f.node.name = String(o.name); count++ }
        else if (o.op === 'del') { const f = find(p.sections, o.id); if (f && !f.isSection) { f.list.splice(f.index, 1); count++ } }
        else if (o.op === 'delSection') later.push(o)
        else if (o.op === 'moveSection') { const i = p.sections.findIndex((x) => x.id === o.id); if (i < 0) continue; const [s] = p.sections.splice(i, 1); p.sections.splice(Math.max(0, Math.min(p.sections.length, (Number(o.to) || 1) - 1)), 0, s); count++ }
        else if (o.op === 'dupSection') { const i = p.sections.findIndex((x) => x.id === o.id); if (i >= 0) { p.sections.splice(i + 1, 0, reId(p.sections[i])); count++ } }
        else if (o.op === 'addSection') { const sec = buildSection({ type: o.type, variant: o.variant, content: o.content || {} }, makeCtx(mediaIds)); const i = o.after ? p.sections.findIndex((x) => x.id === o.after) : -1; p.sections.splice(o.after == null ? 0 : i < 0 ? p.sections.length : i + 1, 0, sec); count++ }
        else if (o.op === 'insert') { const f = find(p.sections, o.parent); const n = cleanNode(o.node); if (!f || !n) continue; const list = f.node.kids || (f.node.kids = []); list.splice(Math.max(0, Math.min(list.length, o.index ?? list.length)), 0, n); count++ }
        else if (o.op === 'move') { const f = find(p.sections, o.id); const t = find(p.sections, o.parent); if (!f || !t || f.isSection) continue; f.list.splice(f.index, 1); const list = t.node.kids || (t.node.kids = []); list.splice(Math.max(0, Math.min(list.length, o.index ?? list.length)), 0, f.node); count++ }
        else if (o.op === 'anim') { const f = find(p.sections, o.id); if (!f) continue; if (o.anim?.type) f.node.anim = { dur: 0.8, delay: 0, ...o.anim }; else delete f.node.anim; count++ }
        else if (o.op === 'free') { const f = find(p.sections, o.id); if (!f || f.isSection) continue; f.node.free = { x: Number(o.x) || 0, y: Number(o.y) || 0, w: Math.max(20, Number(o.w) || 200), h: Math.max(20, Number(o.h) || 120), r: Number(o.r) || 0 }; f.node.z = 10; if (f.parent !== f.sec) { f.list.splice(f.index, 1); f.sec.kids.push(f.node) } count++ }
        else if (o.op === 'theme') { const t = makeTheme({ ...p.theme, ...o.theme }); p.theme = { ...p.theme, ...Object.fromEntries(Object.entries(o.theme || {}).filter(([k]) => k in t).map(([k]) => [k, t[k]])) }; count++ }
        else if (o.op === 'genImage' || o.op === 'bgImage') later.push(o)
      } catch {}
    }
  })
  for (const o of later) {
    if (o.op === 'delSection') delSection(o.id)
    else if (o.op === 'genImage') askGenerateImage({ nodeId: o.id, prompt: String(o.prompt || ''), ratio: o.ratio || '4:3' })
    else if (o.op === 'bgImage') askBgImage(o.id, String(o.prompt || ''))
  }
  return count + later.length
}
function askBgImage(secId, prompt) {
  if (!hasAI()) return
  approve({ kind: 'image', title: '섹션 배경 사진 만들기', detail: prompt, run: async () => {
    const m = await generateImage({ prompt, ratio: '3:4', label: '섹션 배경' })
    mutate((p) => { const sec = p.sections.find((x) => x.id === secId); if (!sec) return; sec.kids.unshift({ ...newImage('m:' + m.id), name: '배경 사진', s: { position: 'absolute', left: '0', top: '0', width: '100%', height: '100%', borderRadius: '0', opacity: 0.9 }, z: 0 }); for (const k of sec.kids.slice(1)) if (!k.s?.position) k.s = { ...k.s, position: 'relative' } })
  } })
}

export async function sendChat(message, images = []) {
  const s = app.get(); const p = s.project
  if (!message.trim() || s.chatBusy) return
  const attach = s.attach
  say({ role: 'user', text: message, attach: attach.map((a) => ({ type: a.type, label: a.label })), images: images.length })
  app.set({ attach: [], chatBusy: true })
  try {
    if (!hasAI()) { say({ role: 'ai', text: 'AI 키가 없어 채팅 수정을 쓸 수 없습니다. 오른쪽 위 설정에서 Gemini 또는 OpenAI 키를 넣으면 바로 쓸 수 있습니다. 왼쪽 메뉴의 직접 편집은 키 없이도 됩니다', action: 'settings' }); return }
    const imgAtt = attach.filter((a) => a.type === 'image').map((a) => a.src)
    const history = p.chat.filter((m) => m.role === 'user' || m.role === 'ai').map((m) => ({ role: m.role, text: m.text }))
    const r = await chatEdit({ project: app.get().project, message, attach, images: [...images, ...imgAtt], history })
    const n = applyOps(r.ops)
    say({ role: 'ai', text: r.reply, suggestions: r.suggestions, changed: n })
  } catch (e) { say({ role: 'ai', text: '수정하지 못했습니다. ' + e.message, error: true }) }
  finally { app.set({ chatBusy: false }) }
}
export function attachToChat(a) { app.set((s) => ({ attach: [...s.attach.filter((x) => !(x.type === a.type && x.id === a.id)), a], mobilePane: window.innerWidth < 900 ? 'chat' : s.mobilePane })); setTimeout(() => document.querySelector('.chat-input textarea')?.focus(), 30) }
export function attachSelection() {
  const f = selected(); const s = app.get()
  if (f && !f.isSection) attachToChat({ type: 'node', id: f.node.id, sec: f.sec.id, label: f.node.t === 'text' ? '글자: ' + f.node.text.slice(0, 12) : f.node.t === 'img' ? '사진' : f.node.name || '요소', src: f.node.t === 'img' ? mediaSrc(s.project, f.node.src) : undefined })
}
export const secLabel = (p, id) => { const i = p.sections.findIndex((x) => x.id === id); return i < 0 ? '섹션' : `${i + 1}. ${p.sections[i].name}` }
export { W }

// ── 패널에서 끌어다 놓거나 눌러서 넣기
import { TEXT_CARDS, newVideo, newIcon, newFree } from './builders.js'
import { GFX } from './render.jsx'
export function placeItem(item, at = {}) {
  const s = app.get(); const p = s.project
  const sec = p.sections.find((x) => x.id === (at.sec || s.sel?.sec)) || p.sections[0]
  if (!sec) return toast('먼저 섹션을 추가해 주세요')
  const where = () => { if (!at.targetId || at.targetId === sec.id) return { sec: sec.id, parentId: sec.id }; const f = find(p.sections, at.targetId); return f && !f.isSection ? { sec: sec.id, parentId: f.parent.id, index: f.index + 1 } : { sec: sec.id, parentId: sec.id } }
  const pos = (w, h) => ({ x: Math.round(at.x != null ? at.x - w / 2 : (W - w) / 2), y: Math.round(at.y != null ? at.y - h / 2 : 48) })
  if (item.type === 'text') return insertNode(TEXT_CARDS.find((c) => c.key === item.key).make(), at.targetId ? where() : undefined)
  if (item.type === 'icon') return insertNode(newIcon(item.icon), at.targetId ? where() : undefined)
  if (item.type === 'media') {
    const m = p.media.find((x) => x.id === item.id); if (!m) return
    const tgt = at.targetId && find(p.sections, at.targetId)
    const repl = item.replace ? find(p.sections, item.replace) : tgt && (tgt.node.t === 'img' || tgt.node.t === 'video') ? tgt : null
    if (repl) { setNode(repl.node.id, (n) => ({ src: 'm:' + m.id, t: m.kind === 'video' ? 'video' : 'img', crop: undefined })); return toast('바꿨습니다') }
    return insertNode(m.kind === 'video' ? newVideo('m:' + m.id) : newImage('m:' + m.id, Math.round(Math.min(900, Math.max(320, ((W - 112) * (m.h || 3)) / (m.w || 4))))), at.targetId ? where() : undefined)
  }
  if (item.type === 'gfx') { const g = GFX.find((x) => x.key === item.key); const q = pos(g.w, g.h); app.set({ mode: 'free' }); return insertNode({ ...newFree({ t: 'gfx', gfx: g.key, text: g.text, s: {} }, q.x, q.y, g.w, g.h), z: 20 }, { sec: sec.id, parentId: sec.id }) }
  if (item.type === 'shape') { const line = ['line', 'arrow', 'arrow2'].includes(item.shape); const w = 240, h = line ? 60 : item.shape === 'callout' ? 140 : 240; const q = pos(w, h); app.set({ mode: 'free' }); return insertNode({ ...newFree({ t: 'shape', shape: item.shape, s: { color: 'var(--c1)' } }, q.x, q.y, w, h), z: 20 }, { sec: sec.id, parentId: sec.id }) }
}
export const dragData = (item) => ({ draggable: true, onDragStart: (e) => { e.dataTransfer.setData('application/x-eds', JSON.stringify(item)); e.dataTransfer.effectAllowed = 'copy' }, onClick: () => placeItem(item) })
