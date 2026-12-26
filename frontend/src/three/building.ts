import * as T from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Floor, P2 } from '../types'
import { floorUniforms, lit, riseDepth, type FloorU } from './lit'
import { floorKind, surface } from './textures'

export const SLAB = 0.15
export const DOOR_H = 2.1

/** 면을 하나씩 쌓아 재질별로 합친 지오메트리 */
class Soup {
  p: number[] = []; n: number[] = []; uv: number[] = []; d: number[] = []
  quad(a: number[], b: number[], c: number[], e: number[], nn: number[], uvs: number[], dl = 0) {
    const cx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]), cy = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]), cz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    const flip = cx * nn[0] + cy * nn[1] + cz * nn[2] < 0
    const V = flip ? [a, c, b, a, e, c] : [a, b, c, a, c, e], U = flip ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3]
    for (let i = 0; i < 6; i++) { this.p.push(...V[i]); this.n.push(...nn); this.uv.push(uvs[U[i] * 2], uvs[U[i] * 2 + 1]); this.d.push(dl) }
  }
  tri(a: number[], b: number[], c: number[], nn: number[], ua: number[], dl = 0) { for (const v of [a, b, c]) this.p.push(...v); for (let i = 0; i < 3; i++) { this.n.push(...nn); this.d.push(dl) } this.uv.push(...ua) }
  geo() { const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(this.n, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(this.uv, 2)); g.setAttribute('aDelay', new T.Float32BufferAttribute(this.d, 1)); return g }
}
const area2 = (r: P2[]) => { let a = 0; for (let i = 0; i + 1 < r.length; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return a }
export function inPoly(x: number, y: number, r: P2[]) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c } return c }

export interface FloorView {
  floor: Floor; group: T.Group; u: FloorU
  walls: T.Group; openings: T.Group; columns: T.Group; slab: T.Group; ceiling: T.Group; stairs: T.Group; sheet: T.Group; devices: T.Group; conduits: T.Group; wires: T.Group; labels: T.Group; cover: T.Group
  mats: Record<string, T.MeshStandardMaterial>; H: number; edges: [number, number, number, number][]
  w: (x: number, y: number) => [number, number]
}

export function buildFloor(f: Floor, c: P2): FloorView {
  const u = floorUniforms(), H = f.h / 1000 - SLAB, ceil = f.ceil / 1000
  u.uFY.value = f.z / 1000; u.uCeil.value = ceil; u.uCut.value = 99
  const w = (x: number, y: number): [number, number] => [(x - c[0]) / 1000, -(y - c[1]) / 1000]
  const G = () => new T.Group()
  const v: FloorView = { floor: f, group: G(), u, walls: G(), openings: G(), columns: G(), slab: G(), ceiling: G(), stairs: G(), sheet: G(), devices: G(), conduits: G(), wires: G(), labels: G(), cover: G(), mats: {}, H, edges: [], w }
  const std = (kind: string, o: any = {}, rise = false) => {
    const s = surface(kind); for (const t of [s.map, s.normalMap]) t?.repeat.set(1 / s.size, 1 / s.size)
    const m = new T.MeshStandardMaterial({ color: s.color, map: s.map || null, normalMap: s.normalMap || null, roughness: s.rough, metalness: 0, ...o })
    if (s.ns) m.normalScale.set(s.ns, s.ns)
    return lit(m, u, { rise })
  }
  const M = (v.mats = {
    paint: std('paint', {}, true), ext: std('panel', {}, true), cap: lit(new T.MeshStandardMaterial({ color: 0x53575b, roughness: 0.95 }), u, { rise: true }), conc: std('concrete', {}, true), concS: std('concrete'),
    skirt: lit(new T.MeshStandardMaterial({ color: 0x5c5a57, roughness: 0.6 }), u, { rise: true }),
    alu: lit(new T.MeshStandardMaterial({ color: 0x3d4146, roughness: 0.38, metalness: 0.65 }), u), aluL: lit(new T.MeshStandardMaterial({ color: 0xb9bdc1, roughness: 0.32, metalness: 0.75 }), u),
    glass: new T.MeshPhysicalMaterial({ color: 0xbfd6da, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.2, envMapIntensity: 1.6, side: T.DoubleSide, depthWrite: false }),
    wood: std('wood'), steelDoor: lit(new T.MeshStandardMaterial({ color: 0x9aa3a5, roughness: 0.5, metalness: 0.12 }), u), sill: lit(new T.MeshStandardMaterial({ color: 0xe9e7e1, roughness: 0.4 }), u), ceil: std('ceil', { side: T.FrontSide }),
  })
  let x0 = 1e9, x1 = -1e9
  for (const g of f.walls) for (const p of g[0]) { const q = w(p[0], p[1])[0]; x0 = Math.min(x0, q); x1 = Math.max(x1, q) }
  const delay = (x: number, z: number) => Math.min(1, Math.max(0, ((x - x0) / Math.max(1, x1 - x0)) * 0.8 + (Math.abs(Math.sin(x * 12.9898 + z * 78.233) * 43758.5453) % 1) * 0.2))
  const isExt = (x: number, y: number) => f.outline.length > 0 && !f.outline.some((o) => inPoly(x, y, o))

  // ---- 벽
  const sIn = new Soup(), sEx = new Soup(), sCap = new Soup(), sSk = new Soup()
  const side = (p: P2, q: P2, nx: number, ny: number, ya: number, yb: number, dl: number, skirt: boolean) => {
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 1) return
    const ext = isExt((p[0] + q[0]) / 2 + nx * 160, (p[1] + q[1]) / 2 + ny * 160)
    const A = w(p[0], p[1]), B = w(q[0], q[1]), n = [nx, 0, -ny], horiz = Math.abs(q[0] - p[0]) > Math.abs(q[1] - p[1]), ua = horiz ? A[0] : A[1], ub = horiz ? B[0] : B[1]
    ;(ext ? sEx : sIn).quad([A[0], ya, A[1]], [B[0], ya, B[1]], [B[0], yb, B[1]], [A[0], yb, A[1]], n, [ua, ya, ub, ya, ub, yb, ua, yb], dl)
    if (!ext && skirt && L > 60) { const o = 0.007, ax = A[0] + nx * o, az = A[1] - ny * o, bx = B[0] + nx * o, bz = B[1] - ny * o; sSk.quad([ax, 0, az], [bx, 0, bz], [bx, 0.08, bz], [ax, 0.08, az], n, [0, 0, 1, 0, 1, 1, 0, 1], dl); sSk.quad([ax, 0.08, az], [bx, 0.08, bz], [B[0], 0.08, B[1]], [A[0], 0.08, A[1]], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], dl) }
  }
  for (const g of f.walls) {
    g.forEach((r, ri) => {
      const s = (area2(r) > 0 ? 1 : -1) * (ri ? -1 : 1)
      for (let i = 0; i + 1 < r.length; i++) {
        const p = r[i], q = r[i + 1], L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L < 1) continue
        const nx = ((q[1] - p[1]) / L) * s, ny = (-(q[0] - p[0]) / L) * s, n = Math.max(1, Math.ceil(L / 3000)), A = w(p[0], p[1]), B = w(q[0], q[1])
        v.edges.push([A[0], A[1], B[0], B[1]])
        for (let k = 0; k < n; k++) { const a: P2 = [p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n], b: P2 = [p[0] + ((q[0] - p[0]) * (k + 1)) / n, p[1] + ((q[1] - p[1]) * (k + 1)) / n], m = w((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); side(a, b, nx, ny, 0, H, delay(m[0], m[1]), true) }
      }
    })
    const rings = g.map((r) => r.slice(0, -1).map((p) => { const q = w(p[0], p[1]); return new T.Vector2(q[0], q[1]) }))
    if (T.ShapeUtils.isClockWise(rings[0])) rings[0].reverse(); for (let i = 1; i < rings.length; i++) if (!T.ShapeUtils.isClockWise(rings[i])) rings[i].reverse()
    const all = rings.flat()
    for (const t of T.ShapeUtils.triangulateShape(rings[0], rings.slice(1))) { const P = t.map((i) => [all[i].x, H, all[i].y]); sCap.tri(P[0], P[2], P[1], [0, 1, 0], [0, 0, 0, 0, 0, 0], delay((P[0][0] + P[1][0] + P[2][0]) / 3, P[0][2])) }
  }
  /** 문·창 위아래 벽 */
  const block = (p: P2, q: P2, t: number, ya: number, yb: number) => {
    if (yb - ya < 0.02) return
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]), dx = (q[0] - p[0]) / L, dy = (q[1] - p[1]) / L, nx = -dy, ny = dx, h = t / 2, m = w((p[0] + q[0]) / 2, (p[1] + q[1]) / 2), dl = delay(m[0], m[1])
    for (const s of [1, -1]) side([p[0] + nx * h * s, p[1] + ny * h * s], [q[0] + nx * h * s, q[1] + ny * h * s], nx * s, ny * s, ya, yb, dl, ya === 0)
    const C = [[p, 1], [q, 1], [q, -1], [p, -1]].map(([e, s]: any) => w(e[0] + nx * h * s, e[1] + ny * h * s))
    if (yb >= H - 0.01) sCap.quad([C[0][0], H, C[0][1]], [C[1][0], H, C[1][1]], [C[2][0], H, C[2][1]], [C[3][0], H, C[3][1]], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], dl)
    else sIn.quad([C[0][0], yb, C[0][1]], [C[1][0], yb, C[1][1]], [C[2][0], yb, C[2][1]], [C[3][0], yb, C[3][1]], [0, 1, 0], [0, 0, 1, 0, 1, 1, 0, 1], dl)
    if (ya > 0) sIn.quad([C[0][0], ya, C[0][1]], [C[1][0], ya, C[1][1]], [C[2][0], ya, C[2][1]], [C[3][0], ya, C[3][1]], [0, -1, 0], [0, 0, 1, 0, 1, 1, 0, 1], dl)
  }
  const add = (g: T.Group, geo: T.BufferGeometry, m: T.Material, cast = true) => { const k = new T.Mesh(geo, m); k.castShadow = cast; k.receiveShadow = true; g.add(k); return k }
  const box = (g: T.Object3D, m: T.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number, cast = true) => { const k = new T.Mesh(new T.BoxGeometry(sx, sy, sz), m); k.position.set(x, y, z); k.castShadow = cast; k.receiveShadow = true; g.add(k); return k }

  // ---- 문·창
  for (const o of f.openings) {
    const L = o.w / 1000, t = o.t / 1000, A = w(...o.p1), B = w(...o.p2), g = new T.Group(), ang = Math.atan2(-(B[1] - A[1]), B[0] - A[0])
    g.position.set((A[0] + B[0]) / 2, 0, (A[1] + B[1]) / 2); g.rotation.y = ang; g.userData = { opening: o.id }
    if (o.kind === 'door') {
      const big = L > 2.6, hd = Math.min(big ? 2.4 : DOOR_H, H - 0.1), fr = 0.045, fd = t + 0.024
      block(o.p1, o.p2, o.t, hd, H)
      const near = f.rooms.filter((r) => { const m = [(o.p1[0] + o.p2[0]) / 2, (o.p1[1] + o.p2[1]) / 2]; return r.name && [1, -1].some((s) => inPoly(m[0] + Math.sin(ang) * s * 500, m[1] + Math.cos(ang) * s * 500, r.poly) || inPoly(m[0] - Math.sin(ang) * s * 500, m[1] + Math.cos(ang) * s * 500, r.poly)) }).map((r) => r.name).join(' ')
      const steel = /전기|통신|계단|기계|창고|EPS|TPS|MDF|문서|방재|STAIR|GARAGE/i.test(near), glassD = o.ext && (o.double || L > 1.5), fm = glassD ? M.alu : steel ? M.steelDoor : M.sill
      for (const s of [-1, 1]) box(g, fm, fr, hd, fd, s * (L / 2 - fr / 2), hd / 2, 0)
      box(g, fm, L, fr, fd, 0, hd - fr / 2, 0)
      if (o.hinge && !big) o.hinge.forEach((h, i) => {
        const hw = w(...h), loc = new T.Vector3(hw[0], 0, hw[1]).sub(g.position).applyAxisAngle(new T.Vector3(0, 1, 0), -ang), s = loc.x < 0 ? -1 : 1, lw = (o.double ? L / 2 : L) - fr - 0.006, op = w(...o.open![i]), dir = new T.Vector3(op[0], 0, op[1]).sub(g.position).applyAxisAngle(new T.Vector3(0, 1, 0), -ang), zs = dir.z >= 0 ? 1 : -1
        const pv = new T.Group(); pv.position.set(s * (L / 2 - fr), 0.008, zs * (t / 2 - 0.02)); g.add(pv); pv.rotation.y = s * zs * T.MathUtils.degToRad(o.double ? 34 : 58)
        leaf(pv, -s, lw, hd - fr - 0.012, glassD ? 'glass' : steel ? 'steel' : 'wood')
      })
    } else if (o.kind === 'window') {
      const small = L < 1.05, y0 = Math.min(small ? 1.5 : 0.9, H - 0.9), y1 = Math.min(2.1, H - 0.12), h = y1 - y0, n = Math.max(1, Math.round(L / 1.1)), b = 0.05
      block(o.p1, o.p2, o.t, 0, y0); block(o.p1, o.p2, o.t, y1, H)
      for (const s of [-1, 1]) { box(g, M.alu, b, h, 0.09, s * (L / 2 - b / 2), y0 + h / 2, 0); box(g, M.alu, L, b, 0.09, 0, s < 0 ? y0 + b / 2 : y1 - b / 2, 0) }
      for (let i = 1; i < n; i++) box(g, M.alu, 0.055, h, 0.07, -L / 2 + (L * i) / n, y0 + h / 2, 0)
      box(g, M.glass, L - b * 2, h - b * 2, 0.008, 0, y0 + h / 2, 0, false)
      box(g, M.sill, L + 0.06, 0.025, t + 0.07, 0, y0 + 0.004, 0)
    } else if (o.w <= 2600) block(o.p1, o.p2, o.t, Math.min(2.4, ceil), H)
    v.openings.add(g)
  }
  function leaf(pv: T.Group, s: number, W: number, h: number, kind: string) {
    const c = (s * W) / 2
    if (kind === 'glass') { box(pv, M.glass, W, h, 0.012, c, h / 2, 0, false); for (const y of [0.05, h - 0.05]) box(pv, M.aluL, W, 0.1, 0.03, c, y, 0); for (const z of [-0.045, 0.045]) { const k = new T.Mesh(new T.CylinderGeometry(0.013, 0.013, 0.9, 14), M.aluL); k.position.set(s * (W - 0.09), 1.05, z); k.castShadow = true; pv.add(k) } return }
    box(pv, kind === 'steel' ? M.steelDoor : M.wood, W, h, 0.04, c, h / 2, 0)
    if (kind === 'wood') box(pv, M.alu, 0.012, h * 0.62, 0.043, s * (W - 0.2), h * 0.56, 0, false)
    for (const z of [-1, 1]) { const r = new T.Mesh(new T.CylinderGeometry(0.026, 0.026, 0.012, 20), M.aluL); r.rotation.x = Math.PI / 2; r.position.set(s * (W - 0.065), 1.0, z * 0.026); pv.add(r); box(pv, M.aluL, 0.12, 0.017, 0.017, s * (W - 0.12), 1.0, z * 0.052) }
  }
  // 문·창 조각을 재질별로 합쳐 그리는 횟수를 줄인다
  v.openings.updateMatrixWorld(true); const by = new Map<string, { m: T.Material; g: T.BufferGeometry[]; c: boolean }>()
  v.openings.traverse((o: any) => { if (!o.isMesh) return; const k = o.material.uuid + o.castShadow, q = by.get(k) || by.set(k, { m: o.material, g: [], c: o.castShadow }).get(k)!; q.g.push((o.geometry.index ? o.geometry.toNonIndexed() : o.geometry).applyMatrix4(o.matrixWorld)) }); v.openings.clear()
  for (const q of by.values()) { const k = new T.Mesh(mergeGeometries(q.g)!, q.m); k.castShadow = q.c; k.receiveShadow = true; v.openings.add(k) }
  // ---- 벽 메시
  const dm = riseDepth(u)
  for (const [s, m] of [[sIn, M.paint], [sEx, M.ext], [sCap, M.cap], [sSk, M.skirt]] as [Soup, T.Material][]) if (s.p.length) { const k = add(v.walls, s.geo(), m); k.customDepthMaterial = dm; k.frustumCulled = false; k.userData.wall = true }
  // ---- 기둥
  const sc = new Soup()
  for (const c0 of f.columns) {
    // 벽과 같은 면에 있을 때 겹쳐 깜빡이지 않도록 마감 두께 4mm만큼 키운다
    const cx = c0.slice(0, -1).reduce((a, p) => a + p[0], 0) / (c0.length - 1), cy = c0.slice(0, -1).reduce((a, p) => a + p[1], 0) / (c0.length - 1), cpoly = c0.map((p) => { const l = Math.hypot(p[0] - cx, p[1] - cy) || 1; return [p[0] + ((p[0] - cx) / l) * 6, p[1] + ((p[1] - cy) / l) * 6] as P2 })
    const s = area2(cpoly) > 0 ? 1 : -1, R = cpoly.slice(0, -1).map((p) => new T.Vector2(...w(p[0], p[1]))), m = R[0], dl = delay(m.x, m.y)
    for (let i = 0; i + 1 < cpoly.length; i++) { const p = cpoly[i], q = cpoly[i + 1], l = Math.hypot(q[0] - p[0], q[1] - p[1]); if (l < 1) continue; const nx = ((q[1] - p[1]) / l) * s, ny = (-(q[0] - p[0]) / l) * s, A = w(p[0], p[1]), B = w(q[0], q[1]); v.edges.push([A[0], A[1], B[0], B[1]]); sc.quad([A[0], 0, A[1]], [B[0], 0, B[1]], [B[0], H + 0.004, B[1]], [A[0], H + 0.004, A[1]], [nx, 0, -ny], [0, 0, l / 1000, 0, l / 1000, H, 0, H], dl) }
    for (const t of T.ShapeUtils.triangulateShape(R, [])) { const P = t.map((i) => [R[i].x, H + 0.004, R[i].y]); const cr = (P[1][0] - P[0][0]) * (P[2][2] - P[0][2]) - (P[1][2] - P[0][2]) * (P[2][0] - P[0][0]); const [a, b, c2] = cr > 0 ? [P[0], P[2], P[1]] : P; sc.tri(a, b, c2, [0, 1, 0], [a[0], a[2], b[0], b[2], c2[0], c2[2]], dl) }
  }
  if (sc.p.length) { const k = add(v.columns, sc.geo(), M.conc); k.customDepthMaterial = dm; k.frustumCulled = false }
  // ---- 바닥
  const shapeOf = (r: P2[], holes: P2[][] = []) => { const s = new T.Shape(r.slice(0, -1).map((p) => { const q = w(p[0], p[1]); return new T.Vector2(q[0], -q[1]) })); for (const h of holes) s.holes.push(new T.Path(h.slice(0, -1).map((p) => { const q = w(p[0], p[1]); return new T.Vector2(q[0], -q[1]) }))); return s }
  for (const o of f.outline) { const g = new T.ExtrudeGeometry(shapeOf(o), { depth: SLAB - 0.004, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, -SLAB, 0); add(v.slab, g, M.concS) }
  for (const r of f.rooms) {
    const k = floorKind(r.name), key = 'f_' + k; if (!M[key]) M[key] = std(k)
    const g = new T.ShapeGeometry(shapeOf(r.poly, r.holes)); g.rotateX(-Math.PI / 2); const pos = g.attributes.position, uv = g.attributes.uv as T.BufferAttribute; for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i), -pos.getZ(i))
    const m = add(v.slab, g, M[key], false); m.position.y = 0.001; m.userData.room = r.id
    const c2 = new T.ShapeGeometry(shapeOf(r.poly, r.holes)); c2.rotateX(Math.PI / 2); const p2 = c2.attributes.position, u2 = c2.attributes.uv as T.BufferAttribute; for (let i = 0; i < p2.count; i++) { p2.setZ(i, -p2.getZ(i)); u2.setXY(i, p2.getX(i), p2.getZ(i)) } p2.needsUpdate = true
    const ix = c2.index!; for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a) } c2.computeVertexNormals(); if ((c2.attributes.normal as T.BufferAttribute).getY(0) > 0) { for (let i = 0; i < ix.count; i += 3) { const a = ix.getX(i); ix.setX(i, ix.getX(i + 1)); ix.setX(i + 1, a) } c2.computeVertexNormals() }
    if (!/계단|STAIR|EPS|TPS|전기실|기계실|옥상/i.test(r.name || '')) { const cm = add(v.ceiling, c2, M.ceil, false); cm.position.y = (r.ceil || f.ceil) / 1000 }
  }
  // ---- 계단
  for (const s of f.stairs) {
    const P = s.poly.map((p) => w(p[0], p[1])), n = s.n - 1, rise = Math.min(0.18, f.h / 1000 / 2 / Math.max(1, n)), a = new T.Vector2(P[3][0] - P[0][0], P[3][1] - P[0][1]), b = new T.Vector2(P[1][0] - P[0][0], P[1][1] - P[0][1]), an = Math.atan2(-b.y, b.x)
    for (let i = 0; i < n; i++) { const q = (i + 0.5) / n, h = rise * (i + 1); const k = box(v.stairs, M.concS, b.length(), h, a.length() / n, P[0][0] + b.x / 2 + a.x * q, h / 2, P[0][1] + b.y / 2 + a.y * q); k.rotation.y = an }
  }
  for (const k of ['slab', 'walls', 'columns', 'openings', 'stairs', 'ceiling', 'sheet', 'conduits', 'wires', 'devices', 'labels', 'cover'] as const) v.group.add(v[k])
  v.group.position.y = f.z / 1000
  return v
}
