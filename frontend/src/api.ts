import type { Check, Model, Project, Qty, SheetGeo } from './types'
import { parseSheet } from './three/sheet'

const rid = () => Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => 'abcdefghijkmnpqrstuvwxyz23456789'[b % 32]).join('')
export const ls = { get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* 저장 공간 없음 */ } }, del: (k: string) => { try { localStorage.removeItem(k) } catch { /* */ } } }
export const SPACE = (() => { let s = ls.get('e3d-space'); if (!s) ls.set('e3d-space', (s = rid())); return s })()
export class ApiErr extends Error { constructor(m: string, public code: number) { super(m) } }
async function req(u: string, o: RequestInit = {}): Promise<Response> {
  let r: Response
  try { r = await fetch('/api' + u, { ...o, headers: { 'X-Space': SPACE, ...(o.body && !(o.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}), ...(o.headers || {}) } }) } catch { throw new ApiErr('서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요', 0) }
  if (!r.ok) { let m = ''; try { const j = await r.json(); m = typeof j.detail === 'string' ? j.detail : '' } catch { /* */ } throw new ApiErr(m || `요청을 처리하지 못했습니다 (${r.status})`, r.status) }
  return r
}
const J = <T,>(u: string, o?: RequestInit) => req(u, o).then((r) => r.json() as Promise<T>), P = (b: any, method = 'POST') => ({ method, body: JSON.stringify(b) })
export interface TypeInfo { name: string; disc: string; group: string; mount: string; z: number | null }
export interface Info { dwg: boolean; ocr: boolean; desktop: boolean; maxMB: number; types: Record<string, TypeInfo> }
export interface Opt { scConduit: number; scWire: number; scCable: number; scComm: number; slackDevice: number; slackPanel: number }
const qs = (o?: Partial<Opt>) => (o ? '?' + new URLSearchParams(Object.entries(o).map(([k, v]) => [k, String(v)])).toString() : '')
export interface Said extends Ans { changed: boolean; suggest: string[]; reanalyze?: boolean; model?: Model }
export interface Ans { text: string; devices: string[]; circuits: string[]; floor: number | null; evidence: { sheet: string; label: string; x?: number; y?: number }[]; action: any }
export interface Diff { changes: any[]; quantity: { disc: string; cat: string; name: string; spec: string; unit: string; before: number; after: number; delta: number }[] }
export const api = {
  info: () => J<Info>('/info'), list: () => J<Project[]>('/projects'), create: (name: string) => J<Project>('/projects', P({ name })), example: () => J<Project>('/example', { method: 'POST' }), get: (id: string) => J<Project>('/projects/' + id),
  rename: (id: string, name: string) => J<Project>('/projects/' + id, P({ name }, 'PATCH')), remove: (id: string) => J('/projects/' + id, { method: 'DELETE' }), delFile: (id: string, f: string) => J<Project>(`/projects/${id}/files/${f}`, { method: 'DELETE' }),
  upload: (id: string, files: File[], prog: (p: number) => void, path = 'files') => new Promise<Project & { warnings: string[] }>((ok, no) => { const x = new XMLHttpRequest(), f = new FormData(); for (const a of files) f.append('files', a, a.name); x.open('POST', `/api/projects/${id}/${path}`); x.setRequestHeader('X-Space', SPACE); x.upload.onprogress = (e) => e.lengthComputable && prog(e.loaded / e.total); x.onload = () => { let j: any = {}; try { j = JSON.parse(x.responseText) } catch { /* */ } x.status < 300 ? ok(j) : no(new ApiErr(j.detail || (x.status === 413 ? '파일이 너무 큽니다' : '올리지 못했습니다'), x.status)) }; x.onerror = () => no(new ApiErr('올리는 중 연결이 끊어졌습니다. 다시 시도해 주세요', 0)); x.send(f) }),
  analyze: (id: string) => J(`/projects/${id}/analyze`, { method: 'POST' }), model: (id: string) => J<Model>(`/projects/${id}/model`),
  sheet: async (id: string, s: string): Promise<SheetGeo> => parseSheet(await (await req(`/projects/${id}/sheets/${s}.bin`)).arrayBuffer()),
  image: async (id: string, s: string) => { const b = await (await req(`/projects/${id}/sheets/${s}/image`)).blob(), i = new Image(); i.src = URL.createObjectURL(b); await i.decode(); return i },
  answers: (id: string, a: any) => J(`/projects/${id}/answers`, P(a)), edit: (id: string, e: any) => J<Model>(`/projects/${id}/edits`, P({ edit: e })), undo: (id: string) => J<Model>(`/projects/${id}/edits`, P({ undo: true })),
  qty: (id: string, o?: Partial<Opt>) => J<Qty[]>(`/projects/${id}/quantities` + qs(o)), checks: (id: string) => J<Check[]>(`/projects/${id}/checks`), command: (id: string, b: any) => J<Said>(`/projects/${id}/command`, P(b)), ask: (id: string, q: string, sel: string | null) => J<Ans>(`/projects/${id}/ask`, P({ q, sel })),
  diff: (id: string) => J<Diff>(`/projects/${id}/diff`), share: (id: string, role: string, download: boolean) => J<{ token: string }>(`/projects/${id}/share`, P({ role, download })), unshare: (id: string) => J(`/projects/${id}/share`, { method: 'DELETE' }), join: (token: string) => J<{ id: string }>('/join', P({ token })),
  history: (id: string) => J<any[]>(`/projects/${id}/history`), restore: (f: File) => { const d = new FormData(); d.append('file', f, f.name); return J<Project>('/restore', { method: 'POST', body: d }) },
  xlsx: (id: string, o?: Partial<Opt>) => down(`/projects/${id}/export.xlsx` + qs(o)), diffXlsx: (id: string) => down(`/projects/${id}/diff.xlsx`), backup: (id: string) => down(`/projects/${id}/backup`), file: (id: string, f: string) => down(`/projects/${id}/files/${f}`), pdf: (id: string, shots: string[], o?: Partial<Opt>) => down(`/projects/${id}/export.pdf` + qs(o), P({ shots })),
  adminLogin: (id: string, pw: string) => J<{ token: string }>('/admin/login', P({ id, pw })), adminList: (t: string) => J<any>('/admin/projects', { headers: { 'X-Admin': t } }), adminDel: (t: string, id: string) => J('/admin/projects/' + id, { method: 'DELETE', headers: { 'X-Admin': t } }),
}
export function saveBlob(b: Blob, name: string) { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000) }
async function down(u: string, o?: RequestInit) { const r = await req(u, o), n = /filename\*=UTF-8''([^;]+)/.exec(r.headers.get('Content-Disposition') || ''); saveBlob(await r.blob(), n ? decodeURIComponent(n[1]) : '도면도우미') }
