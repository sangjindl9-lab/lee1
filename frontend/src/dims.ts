import type { Device, Floor, Model, P2 } from './types'
import type { DimLine } from './three/Viewer'

export type Unit = 'mm' | 'cm' | 'm'
export type VRef = 'floor' | 'slab' | 'ceil'
export type HRef = 'face' | 'center' | 'column' | 'axis'
export interface DimSet { unit: Unit; v: VRef; h: HRef; at: 'center' | 'top' | 'bottom'; door: boolean; fin: number | null }
export const DIM0: DimSet = { unit: 'mm', v: 'floor', h: 'face', at: 'center', door: true, fin: null }
export const fmt = (mm: number, u: Unit) => (u === 'mm' ? Math.round(mm).toLocaleString() + 'mm' : u === 'cm' ? (Math.round(mm) / 10).toLocaleString(undefined, { maximumFractionDigits: 1 }) + 'cm' : (mm / 1000).toFixed(3).replace(/0{1,2}$/, '') + 'm')
/** 기구 겉 높이(mm): 상단·하단 기준 환산용 */
const HGT: Record<string, number> = { switch: 120, outlet: 120, data_outlet: 120, tel_outlet: 120, tv_outlet: 120, volume: 120, exit_button: 120, em_bell: 130, card_reader: 122, intercom: 150, panel: 800, breaker: 360, meter: 360, terminal: 600, idf: 600, bc_terminal: 600, tv_box: 600, fdf: 600, mdf: 900, access_ctrl: 400, exit_sign: 180, emergency_light: 130, speaker_wall: 270, speaker_column: 520, wall_light: 208, fire_bell: 420, fire_panel: 600, siren: 110, cctv_bullet: 90, aircon: 300, monitor: 705 }
export function heightOf(d: Device) { const s = d.p?.size; return s && HGT[d.type] >= 300 ? s[1] : HGT[d.type] || 0 }
export function zOf(d: Device, at: 'center' | 'top' | 'bottom') { const h = heightOf(d), c = /상단/.test(d.zref) ? d.z - h / 2 : /하단/.test(d.zref) ? d.z + h / 2 : d.z; return at === 'center' || !h ? c : at === 'top' ? c + h / 2 : c - h / 2 }
export interface Row { k: string; label: string; mm: number | null; sure: boolean; note: string; kind: 'v' | 'h' | 'door' | 'axis' | 'col' }
const KO: Record<string, string> = { left: '왼쪽', right: '오른쪽', up: '도면 위쪽', down: '도면 아래쪽' }

/** 선택한 기준에 맞춰 치수 표와 3D 치수선을 만든다. 계산 근거가 없는 값은 만들지 않는다 */
export function dimsOf(d: Device, f: Floor, s: DimSet): { rows: Row[]; lines: DimLine[] } {
  const rows: Row[] = [], lines: DimLine[] = [], ceil = d.mount === 'ceiling', at = ceil ? 'center' : s.at, z = ceil ? d.z : zOf(d, at), atK = ceil ? '' : { center: '중심', top: '상단', bottom: '하단' }[at], F = (v: number) => fmt(v, s.unit)
  if (/wall|ceiling|door|pole|rack/.test(d.mount)) {
    if (s.v === 'floor') { rows.push({ k: 'z', label: ceil ? '마감 바닥에서 천장 부착면까지' : `마감 바닥에서 ${atK}까지`, mm: z, sure: d.zSure, note: d.zBasis, kind: 'v' }); lines.push({ a: [d.x, d.y, 0], b: [d.x, d.y, z], text: `바닥 ${F(z)}` }) }
    if (s.v === 'slab') { const ok = s.fin !== null; rows.push({ k: 'z', label: `콘크리트 바닥에서 ${atK || '부착면'}까지`, mm: ok ? z + s.fin! : null, sure: false, note: ok ? `마감 두께 ${s.fin}mm 입력값을 더함` : '바닥 마감 두께를 입력하면 계산합니다', kind: 'v' }); if (ok) lines.push({ a: [d.x, d.y, -s.fin!], b: [d.x, d.y, z], text: `슬래브 ${F(z + s.fin!)}` }) }
    if (s.v === 'ceil') { const rm = f.rooms.find((r) => r.id === d.room && r.ceil), ch = rm?.ceil || f.ceil, g = ch - z; rows.push({ k: 'c', label: ceil ? '천장면에서' : `천장에서 ${atK}까지`, mm: ceil ? 0 : g, sure: d.zSure && (f.ceilSure || !!rm), note: `천장고 ${F(ch)}, ${rm?.ceilBasis || f.ceilBasis}`, kind: 'v' }); if (!ceil && g > 1) lines.push({ a: [d.x, d.y, ch], b: [d.x, d.y, z], text: `천장 ${F(g)}` }) }
  }
  const zz = ceil ? d.z - 20 : z, D = d.dims || {}
  const walls = ['left', 'right', 'up', 'down'].filter((k) => D[k])
  if (s.h === 'face' || s.h === 'center') for (const k of walls) {
    const q = D[k]; let mm = q.mm, to: P2 = q.to, note = '도면 벽선에서 계산', ok = true
    if (s.h === 'center') { const t = thickAt(f, d, q.to); if (t) { mm += t / 2; const l = Math.hypot(q.to[0] - d.x, q.to[1] - d.y) || 1; to = [q.to[0] + ((q.to[0] - d.x) / l) * (t / 2), q.to[1] + ((q.to[1] - d.y) / l) * (t / 2)]; note = `벽 두께 ${Math.round(t)}mm의 절반을 더함` } else { ok = false; note = '이 벽의 두께를 찾지 못함' } }
    rows.push({ k, label: `${KO[k]} 벽 ${s.h === 'center' ? '중심선' : '마감면'}까지`, mm: ok ? mm : null, sure: d.posSure, note, kind: 'h' }); if (ok) lines.push({ a: [d.x, d.y, zz], b: [to[0], to[1], zz], text: `${KO[k].replace('도면 ', '')} ${F(mm)}`, weak: mm > 6000 })
  }
  if (s.h === 'column') { const c = nearCol(d, f); if (c) { rows.push({ k: 'col', label: '가장 가까운 기둥면까지', mm: c.mm, sure: d.posSure, note: '도면 기둥선에서 계산', kind: 'col' }); lines.push({ a: [d.x, d.y, zz], b: [c.p[0], c.p[1], zz], text: `기둥 ${F(c.mm)}` }) } else rows.push({ k: 'col', label: '가까운 기둥', mm: null, sure: false, note: '같은 층에 기둥이 없거나 벽에 가려 잴 수 없습니다', kind: 'col' }) }
  if (s.h === 'axis') { for (const [a, q] of Object.entries(d.axis || {})) { const g = a === 'x' ? f.grid.x[q.n] : f.grid.y[q.n]; rows.push({ k: 'ax' + a, label: `기준축 ${q.n}에서`, mm: Math.abs(q.mm), sure: d.posSure, note: '도면 축선 번호와 위치에서 계산', kind: 'axis' }); if (g !== undefined) lines.push({ a: [d.x, d.y, zz], b: a === 'x' ? [g, d.y, zz] : [d.x, g, zz], text: `${q.n}축 ${F(Math.abs(q.mm))}` }) } if (!Object.keys(d.axis || {}).length) rows.push({ k: 'ax', label: '기준축', mm: null, sure: false, note: '이 층 도면에서 축선 번호를 찾지 못했습니다', kind: 'axis' }) }
  if (D.door && s.door) { rows.push({ k: 'door', label: '가장 가까운 문틀까지', mm: D.door.mm, sure: d.posSure, note: `문 위치 근거: ${D.door.src || '벽 열린 구간'}`, kind: 'door' }); lines.push({ a: [d.x, d.y, zz - 110], b: [D.door.to[0], D.door.to[1], zz - 110], text: `문틀 ${F(D.door.mm)}` }) }
  return { rows, lines }
}
function thickAt(f: Floor, d: Device, to: P2) { const dx = to[0] - d.x, dy = to[1] - d.y, l = Math.hypot(dx, dy) || 1, ux = dx / l, uy = dy / l; let best = 0, bd = 1e9; for (const s of f.strips) { const sx = s.b[0] - s.a[0], sy = s.b[1] - s.a[1], L = Math.hypot(sx, sy) || 1, par = Math.abs((sx * ux + sy * uy) / L); if (par > 0.25) continue; const t = ((to[0] - s.a[0]) * sx + (to[1] - s.a[1]) * sy) / (L * L); if (t < -0.05 || t > 1.05) continue; const g = Math.abs(((to[0] - s.a[0]) * sy - (to[1] - s.a[1]) * sx) / L), e = Math.abs(g - s.t / 2); if (e < 40 && e < bd) { bd = e; best = s.t } } return best }
function nearCol(d: Device, f: Floor) { let b: { mm: number; p: P2 } | null = null; for (const c of f.columns) for (let i = 0; i + 1 < c.length; i++) { const [x1, y1] = c[i], [x2, y2] = c[i + 1], dx = x2 - x1, dy = y2 - y1, t = Math.max(0, Math.min(1, ((d.x - x1) * dx + (d.y - y1) * dy) / (dx * dx + dy * dy || 1))), p: P2 = [x1 + dx * t, y1 + dy * t], mm = Math.hypot(p[0] - d.x, p[1] - d.y); if (!b || mm < b.mm) b = { mm, p } } return b && b.mm < 15000 ? b : null }
export const floorOf = (M: Model, id: number) => M.floors.find((f) => f.id === id)!
