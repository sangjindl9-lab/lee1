import { create } from 'zustand'
import { api, ls, type Info, type Opt, type Said } from './api'
import { DEF, type Viewer, type ViewOpts } from './three/Viewer'
import { DIM0, dimsOf, floorOf, type DimSet } from './dims'
import type { Circuit, Device, Model, Project, SheetGeo } from './types'

export type Panel = '' | 'device' | 'qty' | 'check' | 'circuit' | 'cctv' | 'light' | 'ask' | 'diff' | 'view' | 'measure' | 'export' | 'share' | 'history' | 'models' | 'floors' | 'render' | 'ai'
export type Mode = '3d' | '2d' | 'split'
interface S {
  route: string; info: Info | null; toast: { t: string; bad?: boolean; n: number } | null
  pid: string | null; P: Project | null; M: Model | null; stage: 'load' | 'files' | 'run' | 'work' | 'fail'; upl: number | null; quest: boolean | 'more'
  sel: string | null; mode: Mode; panel: Panel; left: boolean; walk: boolean; sheet: string | null; view: ViewOpts; dim: DimSet; hiD: string[]; hiC: string[]; hiName: string; focus2: { sheet: string; x: number; y: number; n: number } | null
  gOn: Record<string, boolean>; rock: Record<string, boolean>; brk: Record<string, boolean>; tl: { t: number; total: number; stage: number; play: boolean } | null; meas: any; opt: Opt; saved: number; thumb: number
  tap: Tap | null; chat: { q: string; a: Said | null }[]; busy: boolean; pop: boolean; last: string[]
}
/** 기구가 없는 자리를 눌렀을 때 그 자리 */
export interface Tap { floor: number | null; x: number; y: number; sheet: string | null }
export const useS = create<S>(() => ({
  route: location.hash, info: null, toast: null, pid: null, P: null, M: null, stage: 'load', upl: null, quest: false, sel: null, mode: '3d', panel: '', left: true, walk: false, sheet: null, view: { ...DEF }, dim: { ...DIM0, ...JSON.parse(ls.get('e3d-dim') || '{}') }, hiD: [], hiC: [], hiName: '', focus2: null, gOn: {}, rock: {}, brk: {}, tl: null, meas: null,
  opt: { scConduit: 10, scWire: 10, scCable: 5, scComm: 5, slackDevice: 0, slackPanel: 0, ...JSON.parse(ls.get('e3d-opt') || '{}') }, saved: 0, thumb: 0, tap: null, chat: [], busy: false, pop: false, last: [],
}))
export const set = useS.setState, get = useS.getState
let tn = 0
export const toast = (t: string, bad = false) => { const n = ++tn; set({ toast: { t, bad, n } }); setTimeout(() => { if (get().toast?.n === n) set({ toast: null }) }, bad ? 5200 : 2600) }
export const guard = async <T,>(p: Promise<T>): Promise<T | null> => { try { return await p } catch (e: any) { toast(e.message || '오류가 났습니다', true); return null } }
export const go = (h: string) => { location.hash = h }
export const R: { v: Viewer | null; geo: Map<string, SheetGeo>; img: Map<string, HTMLImageElement>; plan: { focus(x: number, y: number, r?: number): void } | null } = { v: null, geo: new Map(), img: new Map(), plan: null }
export const mobile = () => innerWidth < 820

export async function geoOf(id: string): Promise<SheetGeo> { const k = get().pid + id, g = R.geo.get(k); if (g) return g; const q = await api.sheet(get().pid!, id); R.geo.set(k, q); if (q.image) try { R.img.set(k, await api.image(get().pid!, id)) } catch { /* 스캔 그림이 없으면 선만 */ } return q }
export const imgOf = (id: string) => R.img.get(get().pid + id) || null
export const dev = (id: string | null) => (id ? get().M?.devices.find((d) => d.id === id) || null : null)
export const sheetsOf = (fid: number) => { const M = get().M!, f = floorOf(M, fid); return f ? f.sheets.map((s) => M.sheets.find((q) => q.id === s.id)!).filter(Boolean) : [] }

// ---------------------------------------------------------------- 화면 상태 → 3D
export function apply(o: Partial<ViewOpts>) { set({ view: { ...get().view, ...o } }); R.v?.apply(o) }
export async function layer(fid: number, id: string) { const v = R.v; if (!v) return; const g = await guard(geoOf(id)); if (g && R.v === v) v.setSheet(fid, id, g, imgOf(id)) }
export function setFloor(f: number) { const s = get(); if (s.walk) { if (!f) return; set({ view: { ...s.view, floor: f } }); R.v?.walkFloor(f) } else { apply({ floor: f }); R.v?.home() } const cur = s.M?.sheets.find((q) => q.id === s.sheet), L = f ? sheetsOf(f) : []; if (L.length && !L.some((q) => q.id === s.sheet)) set({ sheet: (L.find((q) => q.type === cur?.type) || L[0]).id }) }
export function pick(id: string | null, o: { fly?: boolean; panel?: boolean } = {}) {
  const s = get(), d = dev(id); if (d && s.tap) spot(null); if (!d) { set({ sel: null, ...(s.panel === 'device' ? { panel: '' as Panel } : {}) }); R.v?.select(null); return }
  if (s.view.floor && s.view.floor !== d.floor) apply({ floor: d.floor })
  const on = d.sheets.map((q) => q.id); set({ sel: id, ...(o.panel === false ? {} : { panel: 'device' as Panel }), ...(on.length && !on.includes(s.sheet || '') ? { sheet: on[0] } : {}) }); drawSel(); if (o.fly) { if (!s.view.floor) apply({ floor: d.floor }); R.v?.focus(d.id) }
}
export function drawSel() { const s = get(), d = dev(s.sel); if (!d || !s.M) { R.v?.select(null); return } R.v?.select(d.id, s.panel === 'device' ? dimsOf(d, floorOf(s.M, d.floor), s.dim).lines : []) }
export function setDim(o: Partial<DimSet>) { const dim = { ...get().dim, ...o }; set({ dim }); ls.set('e3d-dim', JSON.stringify(dim)); drawSel() }
export function hi(devs: string[], circs: string[] = [], name = '', fly = true) { set({ hiD: devs, hiC: circs, hiName: name }); const v = R.v; if (!v) return; const M = get().M!, fl = new Set([...devs.map((d) => dev(d)?.floor), ...circs.map((c) => M.circuits.find((q) => q.id === c)?.floor)].filter(Boolean)); if (fl.size === 1 && get().view.floor !== [...fl][0] && (devs.length || circs.length)) apply({ floor: [...fl][0] as number }); v.highlight(new Set(devs), new Set(circs)); if (fly && (devs.length || circs.length)) v.focusBox(devs, circs) }
export const clearHi = () => hi([], [], '', false)
export function trace(c: Circuit) { hi(c.devices, [c.id], c.name || '회로'); const on = get().M!.sheets.find((q) => q.id === c.sheet); if (on) set({ sheet: on.id }) }

// ---------------------------------------------------------------- 조명
export const EM = /emergency_light|exit_sign/
export function lampsOn(): Set<string> {
  const { M, gOn, brk, view } = get(), on = new Set<string>(); if (!M) return on
  const L = M.devices.filter((d) => d.group === '조명기구' && !d.deleted); if (view.emergency) { for (const d of L) if (EM.test(d.type) || d.p?.em) on.add(d.id); return on }
  const grp = new Set<string>(), off = new Set<string>(); for (const c of M.circuits) if (brk[c.id]) for (const d of c.devices) off.add(d)
  for (const g of M.groups) for (const l of g.lights) { grp.add(l); if (gOn[g.id] ?? true) on.add(l) }
  for (const d of L) { if (!grp.has(d.id) && !EM.test(d.type) && (gOn['x'] ?? true)) on.add(d.id); if (d.type === 'exit_sign') on.add(d.id); if (off.has(d.id)) on.delete(d.id) } return on
}
export function syncLights() { R.v?.setLights(lampsOn(), new Map(Object.entries(get().rock))) }
export function press(id: string, gang: number) {
  const { M, gOn, rock } = get(); if (!M) return; const k = id + ':' + gang, d = dev(id)!; const G = M.groups.filter((g) => g.switches.some((s) => s.id === id && (s.gang + 1 === gang || (d.p?.gang || 1) === 1))); const o = { ...gOn }, on = !rock[k]
  const all = d.p?.all && !G.length ? M.groups.filter((g) => g.floor === d.floor) : G; for (const g of all) o[g.id] = d.p?.all && !G.length ? on : !(o[g.id] ?? true); set({ gOn: o, rock: { ...rock, [k]: on } }); syncLights()
  if (!all.length) toast('이 버튼과 연결된 조명을 도면에서 찾지 못했습니다', true); else { const g = all[0], st = o[g.id]; toast(all.length > 1 ? `이 층 조명 ${st ? '켬' : '끔'}` : `조명 ${all.reduce((a, q) => a + q.lights.length, 0)}개 ${st ? '켬' : '끔'}`) }
}
export function allLights(on: boolean) { const o: Record<string, boolean> = { x: on }; for (const g of get().M?.groups || []) o[g.id] = on; set({ gOn: o }); syncLights() }

// ---------------------------------------------------------------- 불러오기·수정
let poll = 0
export async function open(id: string) {
  clearInterval(poll); set({ pid: id, P: null, M: null, stage: 'load', sel: null, panel: '', hiD: [], hiC: [], tl: null, walk: false, view: { ...DEF }, gOn: {}, rock: {}, brk: {}, quest: false, mode: '3d', sheet: null, meas: null, focus2: null, tap: null, chat: [], pop: false, busy: false, last: [] }); keep = null; R.geo.clear(); R.img.clear()
  await refresh(true)
}
export async function refresh(first = false) {
  const id = get().pid; if (!id) return; let P: Project; try { P = await api.get(id) } catch (e: any) { if (get().pid !== id) return; if (e.code === 404) { toast(e.message, true); go('#/') } else if (first) set({ stage: 'fail', P: null }); return } if (get().pid !== id) return
  set({ P }); if (P.status === 'done') { if (get().stage !== 'work') await enter(id, first && ls.get('e3d-seen-' + id) !== null) } else if (P.status === 'failed') set({ stage: 'fail' }); else if (P.status === 'queued' || P.status === 'running') { set({ stage: 'run' }); clearInterval(poll); poll = window.setInterval(async () => { if (get().pid !== id) return clearInterval(poll); try { const q = await api.get(id); if (get().pid !== id) return; set({ P: q }); if (q.status === 'done') { clearInterval(poll); await enter(id, false) } else if (q.status === 'failed') { clearInterval(poll); set({ stage: 'fail' }) } } catch { /* 잠깐 끊겨도 계속 */ } }, 700) } else set({ stage: 'files' })
}
let intro = false
export const takeIntro = () => { const i = intro; intro = false; return i }
let keep: { sheet: string | null; mode: Mode; floor: number } | null = null
async function enter(id: string, quick: boolean) { const M = await guard(api.model(id)); if (!M || get().pid !== id) { if (!M) set({ stage: 'fail' }); return } const k = keep; keep = null; intro = !quick && !k; ls.set('e3d-seen-' + id, '1'); const f = M.floors[0]; set({ M, stage: 'work', sheet: f?.base || M.sheets[0]?.id || null, panel: '', left: !mobile(), view: { ...DEF, floor: k && M.floors.some((q) => q.id === k.floor) ? k.floor : 0 }, ...(k ? { mode: k.mode, ...(M.sheets.some((q) => q.id === k.sheet) ? { sheet: k.sheet } : {}) } : {}) }) }
export async function edit(e: any, msg = '저장했습니다') { const id = get().pid!; if (get().P?.role === 'view') { toast('보기 전용으로 공유받은 현장입니다', true); return } const M = await guard(api.edit(id, e)); if (M) reload(M, msg) }
export async function undo() { const M: any = await guard(api.undo(get().pid!)); if (M?.reanalyze) again(); else if (M) reload(M, '마지막 수정을 되돌렸습니다') }
/** 도면 해석이 달라지는 수정: 다시 분석하고 보던 자리로 돌아온다 */
async function again() { const s = get(); keep = { sheet: s.sheet, mode: s.mode, floor: s.view.floor }; set({ stage: 'run', M: null, sel: null, tap: null, panel: '', hiD: [], hiC: [], hiName: '' }); R.geo.clear(); R.img.clear(); await refresh() }
/** 기구가 아닌 자리를 눌러 둔다 → '여기에 추가', '이 동그라미는 콘센트야' 의 대상 */
export function spot(t: Tap | null) { set({ tap: t }); const f = t && t.floor !== null ? t : null; R.v?.setSpot(f ? f.floor! : null, f?.x || 0, f?.y || 0) }
/** 말로 고치기 */
export async function say(q: string) {
  q = q.trim(); const s = get(); if (!q || s.busy || !s.M) return; const e = { q, a: null as Said | null }; set({ chat: [...s.chat, e], busy: true, pop: true, ...(mobile() && s.panel && s.panel !== 'ask' ? { panel: '' as Panel } : {}) })
  const fl = s.view.floor || (s.M.floors.length === 1 ? s.M.floors[0].id : s.M.floors.find((f) => f.sheets.some((x) => x.id === s.sheet))?.id || null)
  const a = await guard(api.command(s.pid!, { q, sel: s.sel, tap: s.tap ? { ...s.tap, sheet: s.tap.sheet || s.sheet } : null, floor: fl, sheet: s.sheet, last: s.last, circ: s.hiC }))
  if (get().pid !== s.pid) return; e.a = a || ({ text: '서버와 연결하지 못했습니다. 잠시 뒤 다시 보내 주세요.', devices: [], circuits: [], evidence: [], floor: null, action: null, changed: false, suggest: [] } as Said); set({ chat: [...get().chat], busy: false }); if (!a) return
  if (a.changed) set({ last: a.devices })
  if (a.reanalyze) { again(); return }
  if (a.model) { reload(a.model); if (a.changed) spot(null) }
  const x = a.action || {}; if (x.apply) { if (x.apply.floor !== undefined && Object.keys(x.apply).length === 1) setFloor(x.apply.floor); else apply(x.apply) } if (x.lights !== undefined) allLights(x.lights)
  if (x.focus) pick(x.focus, { fly: true, panel: false }); else if (a.devices.length || a.circuits.length) { if (a.floor && get().view.floor !== a.floor) apply({ floor: a.floor }); const nm = a.changed ? '방금 고친 것' : '찾은 것'; hi(a.devices.filter((d) => !dev(d)?.deleted), a.circuits, nm); if (a.changed) setTimeout(() => { if (get().hiName === nm) clearHi() }, 6000) }
}
/** 건물은 그대로 두고 기구·배관만 다시 그린다 */
export function reload(M: Model, msg = '') { set({ M, saved: Date.now() }); const v = R.v; if (v) { v.M = M; v.insts.clear(); v.fl.forEach((f, i) => { v.devices(f, i); v.pipes(f, i) }); syncLights(); v.vis(); if (dev(get().sel)?.deleted) pick(null); else drawSel(); v.inv(4) } if (msg) toast(msg) }
export async function answer(a: any) { const id = get().pid!; if (await guard(api.answers(id, a))) { set({ quest: false, stage: 'run', M: null, sel: null, panel: '' }); R.geo.clear(); R.img.clear(); await refresh() } }
export async function analyze() { const id = get().pid!; if (await guard(api.analyze(id))) { ls.del('e3d-seen-' + id); set({ stage: 'run', M: null, sel: null }); R.geo.clear(); R.img.clear(); await refresh() } }
addEventListener('hashchange', () => set({ route: location.hash }))
