import * as T from 'three'
import type { FloorView } from './building'
import { inPoly } from './building'

type Seg = [number, number, number, number]
/** 한 점에서 벽에 가려지지 않고 보이는 영역(가시 다각형) — 조명 퍼짐과 CCTV 사각지대 계산에 같이 쓴다 */
export function visibility(px: number, py: number, R: number, segs: Seg[], a0 = -Math.PI, a1 = Math.PI): [number, number][] {
  const near: Seg[] = [], ang: number[] = [], full = a1 - a0 > 6.28
  for (const s of segs) {
    const dx = s[2] - s[0], dy = s[3] - s[1], l2 = dx * dx + dy * dy, t = l2 ? Math.max(0, Math.min(1, ((px - s[0]) * dx + (py - s[1]) * dy) / l2)) : 0
    if (Math.hypot(s[0] + dx * t - px, s[1] + dy * t - py) > R) continue
    near.push(s)
    for (const [x, y] of [[s[0], s[1]], [s[2], s[3]]]) { const a = Math.atan2(y - py, x - px); ang.push(a - 1e-4, a, a + 1e-4) }
  }
  const n = Math.max(24, Math.ceil((a1 - a0) / 0.07)); for (let i = 0; i <= n; i++) ang.push(a0 + ((a1 - a0) * i) / n)
  const mid = (a0 + a1) / 2, A = ang.map((a) => { let b = a; while (b < mid - Math.PI) b += Math.PI * 2; while (b > mid + Math.PI) b -= Math.PI * 2; return b }).filter((a) => a >= a0 - 1e-6 && a <= a1 + 1e-6).sort((a, b) => a - b), out: [number, number][] = []
  for (const a of A) {
    const c = Math.cos(a), s = Math.sin(a); let d = R
    for (const g of near) { const ex = g[2] - g[0], ey = g[3] - g[1], det = c * ey - s * ex; if (Math.abs(det) < 1e-9) continue; const wx = g[0] - px, wy = g[1] - py, t = (wx * ey - wy * ex) / det, u = (wx * s - wy * c) / det; if (t > 1e-4 && t < d && u >= -1e-6 && u <= 1 + 1e-6) d = t }
    out.push([px + c * d, py + s * d])
  }
  if (!full) out.push([px, py])
  return out
}
const path = (p: [number, number][], f: (x: number, y: number) => [number, number]) => { const q = new Path2D(); p.forEach((v, i) => { const [x, y] = f(v[0], v[1]); i ? q.lineTo(x, y) : q.moveTo(x, y) }); q.closePath(); return q }

export interface Lamp { id: string; x: number; z: number; r: number; k: number; h: number }
/** 층별 빛 지도: 켜진 조명마다 가시 영역 안에 퍼지는 빛 + 창으로 들어오는 낮빛 + 방 전체 반사광 */
export class LightMap {
  c = document.createElement('canvas'); tex: T.CanvasTexture; ppm: number; x0: number; z0: number; W: number; Hh: number
  lampPath = new Map<string, Path2D>(); win: { x: number; z: number; q: Path2D; r: number }[] | null = null; rooms: { q: Path2D; area: number; poly: any; id: string }[]; roomOf = new Map<string, number>()
  constructor(public v: FloorView & { lamps?: unknown[] }) {
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const e of v.edges) { a = Math.min(a, e[0], e[2]); c = Math.max(c, e[0], e[2]); b = Math.min(b, e[1], e[3]); d = Math.max(d, e[1], e[3]) }
    if (a > c) { a = b = 0; c = d = 1 }
    this.x0 = a - 2; this.z0 = b - 2; this.W = c - a + 4; this.Hh = d - b + 4; this.ppm = Math.min(26, 1500 / Math.max(this.W, this.Hh))
    this.c.width = Math.ceil(this.W * this.ppm); this.c.height = Math.ceil(this.Hh * this.ppm)
    this.tex = new T.CanvasTexture(this.c); this.tex.colorSpace = T.SRGBColorSpace; this.tex.generateMipmaps = false; this.tex.minFilter = T.LinearFilter
    v.u.uLM.value = this.tex; v.u.uLMin.value.set(this.x0, this.z0); v.u.uLSize.value.set(this.c.width / this.ppm, this.c.height / this.ppm)
    this.rooms = v.floor.rooms.map((r) => ({ id: r.id, area: Math.max(1, r.area), poly: r.poly, q: path(r.poly.map((p) => v.w(p[0], p[1])) as any, this.f) }))
  }
  f = (x: number, z: number): [number, number] => [(x - this.x0) * this.ppm, (z - this.z0) * this.ppm]
  draw(lamps: Lamp[], day: number, room: (l: Lamp) => string | null) {
    const x = this.c.getContext('2d')!, C = this.v.u.uCeil.value
    x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'source-over'; x.fillStyle = '#000'; x.fillRect(0, 0, this.c.width, this.c.height); x.globalCompositeOperation = 'lighter'
    const bounce = new Map<string, number>()
    for (const l of lamps) {
      let q = this.lampPath.get(l.id); const R = l.r * 1.9
      if (!q) this.lampPath.set(l.id, (q = path(visibility(l.x, l.z, R, this.v.edges as Seg[]), this.f)))
      const [cx, cy] = this.f(l.x, l.z), g = x.createRadialGradient(cx, cy, 0, cx, cy, R * this.ppm), h = Math.max(1.6, l.h) * (l.r / 4) ** 0.5
      for (let i = 0; i <= 10; i++) { const d = (i / 10) * R, e = Math.pow((h * h) / (h * h + d * d), 1.45) * (1 - (i / 10) ** 3), v = Math.round(255 * Math.min(1, 0.4 * l.k * e)); g.addColorStop(i / 10, `rgb(${v},${Math.round(v * 0.978)},${Math.round(v * 0.94)})`) }
      x.fillStyle = g; x.fill(q)
      const rm = room(l); if (rm) bounce.set(rm, (bounce.get(rm) || 0) + l.k)
    }
    if (day > 0) {
      if (!this.win) this.win = this.v.floor.openings.filter((o) => o.ext && o.kind !== 'opening').flatMap((o) => { const n = Math.max(1, Math.round(o.w / 1200)), L = Math.hypot(o.p2[0] - o.p1[0], o.p2[1] - o.p1[1]), nx = -(o.p2[1] - o.p1[1]) / L, ny = (o.p2[0] - o.p1[0]) / L, r: any[] = []; for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, a = o.p1[0] + (o.p2[0] - o.p1[0]) * t, b = o.p1[1] + (o.p2[1] - o.p1[1]) * t, s = [1, -1].find((s) => this.v.floor.outline.some((g) => inPoly(a + nx * s * 400, b + ny * s * 400, g))) || 0; if (!s) continue; const [px, pz] = this.v.w(a + nx * s * (o.t / 2 + 40), b + ny * s * (o.t / 2 + 40)); r.push({ x: px, z: pz, r: 6.5, q: path(visibility(px, pz, 6.5, this.v.edges as Seg[]), this.f) }) } return r })
      for (const w of this.win) { const [cx, cy] = this.f(w.x, w.z), g = x.createRadialGradient(cx, cy, 0, cx, cy, w.r * this.ppm); for (let i = 0; i <= 8; i++) { const d = (i / 8) * w.r, v = Math.round(74 * day * Math.pow(1 / (1 + d * d * 0.22), 0.9) * (1 - (i / 8) ** 2)); g.addColorStop(i / 8, `rgb(${Math.round(v * 0.93)},${Math.round(v * 0.98)},${v})`) } x.fillStyle = g; x.fill(w.q) }
    }
    for (const r of this.rooms) { const k = Math.min(0.2, ((bounce.get(r.id) || 0) / r.area) * 0.85) * (C / 2.7), v = Math.round(255 * k), dd = Math.round((this.v.lamps?.length ? 20 : 74) * day); if (v + dd > 0) { x.fillStyle = `rgb(${v + dd},${Math.round(v * 0.975) + dd},${Math.round(v * 0.935) + dd})`; x.fill(r.q) } }
    this.tex.needsUpdate = true
  }
  dispose() { this.tex.dispose() }
}
