import * as T from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import type { Device } from '../types'
import { label } from './textures'

/**
 * 기구 3D 모델 자료실. 단위 m, 실제 제품 치수를 기준으로 만든 자체 제작 모델(외부 모델 파일 없음).
 * 벽부: 원점 = 벽 마감면의 기구 중심, +z = 방 안쪽 / 천장: 원점 = 천장면, -y = 아래 / 바닥: 원점 = 바닥
 */
export type MatKey = string
export interface Model { parts: Map<MatKey, T.BufferGeometry>; box: T.Box3; rockers?: { x: number; y: number; z: number; w: number; h: number }[]; lamp?: { y: number; r: number; k: number; dir?: 'down' | 'wall' }; lens?: T.Vector3; size: T.Vector3 }

const M4 = new T.Matrix4(), E = new T.Euler(), Q = new T.Quaternion(), V = new T.Vector3(), S = new T.Vector3(1, 1, 1)
class B {
  g = new Map<MatKey, T.BufferGeometry[]>()
  add(m: MatKey, geo: T.BufferGeometry, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    let k = geo.index ? geo.toNonIndexed() : geo
    for (const a of Object.keys(k.attributes)) if (!['position', 'normal', 'uv'].includes(a)) k.deleteAttribute(a)
    k = k.applyMatrix4(M4.compose(V.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S)); k.clearGroups()
    ;(this.g.get(m) || this.g.set(m, []).get(m)!).push(k); return this
  }
  /** 모서리를 굴린 상자 */
  rb(m: MatKey, w: number, h: number, d: number, x = 0, y = 0, z = 0, r = 0.003, rx = 0, ry = 0, rz = 0) { return this.add(m, new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2.01, h / 2.01, d / 2.01)), x, y, z, rx, ry, rz) }
  bx(m: MatKey, w: number, h: number, d: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) { return this.add(m, new T.BoxGeometry(w, h, d), x, y, z, rx, ry, rz) }
  cy(m: MatKey, r0: number, r1: number, h: number, x = 0, y = 0, z = 0, rx = 0, rz = 0, n = 32) { return this.add(m, new T.CylinderGeometry(r0, r1, h, n), x, y, z, rx, 0, rz) }
  /** 회전체: [반지름, 높이] 목록 */
  la(m: MatKey, p: [number, number][], x = 0, y = 0, z = 0, rx = 0, n = 40, rz = 0) { return this.add(m, new T.LatheGeometry(p.map((q) => new T.Vector2(q[0], q[1])), n), x, y, z, rx, 0, rz) }
  /** 앞을 보는 판(글자·표시) */
  pl(m: MatKey, w: number, h: number, x: number, y: number, z: number, ry = 0, rx = 0) { return this.add(m, new T.PlaneGeometry(w, h), x, y, z, rx, ry, 0) }
  sc(m: MatKey, x: number, y: number, z: number, r = 0.0032) { this.cy(m, r, r, 0.0014, x, y, z, Math.PI / 2, 0, 14); return this.bx('D', r * 1.5, 0.0007, 0.0002, x, y, z + 0.0008) }
  done(ex: Partial<Model> = {}): Model {
    const parts = new Map<MatKey, T.BufferGeometry>(), box = new T.Box3()
    for (const [k, l] of this.g) { const m = mergeGeometries(l)!; m.computeBoundingBox(); box.union(m.boundingBox!); parts.set(k, m) }
    return { parts, box, size: box.getSize(new T.Vector3()), ...ex }
  }
}
const HP = Math.PI / 2

// ---- 재질 표
export function deviceMaterial(k: MatKey): T.MeshStandardMaterial {
  const s = (c: number, r: number, m = 0, o: any = {}) => new T.MeshStandardMaterial({ color: c, roughness: r, metalness: m, ...o })
  switch (k) {
    case 'W': return s(0xf3f2ee, 0.38); case 'W2': return s(0xe4e3dd, 0.46); case 'I': return s(0xd9d8d0, 0.42, 0.08); case 'G': return s(0x9ea3a6, 0.5)
    case 'D': return s(0x34373a, 0.5); case 'B': return s(0x0d0e10, 0.16, 0.1); case 'K': return s(0x17181a, 0.62); case 'M': return s(0xc3c7ca, 0.27, 0.92); case 'A': return s(0x9da3a7, 0.42, 0.75); case 'BR': return s(0xb8894a, 0.3, 0.9)
    case 'R': return s(0xb3261e, 0.35); case 'GR': return s(0x1c7a4a, 0.45); case 'Y': return s(0xd9921e, 0.4); case 'BL': return s(0x2a5a86, 0.42); case 'GN': return s(0x4f6d5b, 0.5)
    case 'RF': return s(0xf1f1ee, 0.22, 0.55)
    case 'L': return s(0xf7f6f1, 0.4, 0, { emissive: 0xfffaf1, emissiveIntensity: 1.9 })
    case 'LE': return s(0xf5f5f0, 0.4, 0, { emissive: 0xf3fbff, emissiveIntensity: 2.0 })
    case 'led': return s(0x0c3d22, 0.4, 0, { emissive: 0x26e07c, emissiveIntensity: 1.6 }); case 'ledr': return s(0x4a0d0a, 0.35, 0, { emissive: 0xff3b2a, emissiveIntensity: 1.1 }); case 'ledb': return s(0x0b2338, 0.35, 0, { emissive: 0x3aa6ff, emissiveIntensity: 1.2 })
    case 'GL': return new T.MeshPhysicalMaterial({ color: 0x2b2e31, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.48, envMapIntensity: 1.8, depthWrite: false })
    case 'GC': return new T.MeshPhysicalMaterial({ color: 0xdfe9ea, roughness: 0.03, transparent: true, opacity: 0.22, envMapIntensity: 1.8, depthWrite: false })
    case 'LN': return new T.MeshPhysicalMaterial({ color: 0x07080c, roughness: 0.02, metalness: 0.2, clearcoat: 1, iridescence: 0.6, iridescenceIOR: 1.7, envMapIntensity: 2.2 })
  }
  if (k === 'T:shade') return s(0x000000, 1, 0, { map: plate('shade', ''), transparent: true, opacity: 0.5, depthWrite: false, envMapIntensity: 0, polygonOffset: true, polygonOffsetFactor: -2 })
  if (k.startsWith('T:')) { const [, kind, txt] = k.split(':'); return s(0xffffff, 0.45, 0, { map: plate(kind, txt || ''), ...(kind === 'exit' || kind === 'scr' ? { emissive: 0xffffff, emissiveMap: plate(kind, txt || ''), emissiveIntensity: kind === 'exit' ? 1.15 : 0.75, color: 0x333333 } : {}) }) }
  return s(0x888888, 0.6)
}
export const isGlow = (k: MatKey) => k === 'L' || k === 'LE' || k.startsWith('T:exit') || k.startsWith('T:scr')
export const isClear = (k: MatKey) => k === 'GL' || k === 'GC' || k === 'T:shade'

function plate(kind: string, txt: string) {
  const F = (n: number, w = 600) => `${w} ${n}px "Pretendard Variable", Pretendard, sans-serif`
  if (kind === 'exit') return label('exit' + txt, 512, 256, (x, w, h) => {
    x.fillStyle = '#0a8a4c'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'
    // 사람이 문으로 나가는 그림(직접 그린 도형)
    x.fillRect(150, 34, 96, 188); x.fillStyle = '#0a8a4c'; x.fillRect(162, 46, 72, 176)
    x.strokeStyle = '#fff'; x.lineCap = 'round'; x.lineJoin = 'round'; x.lineWidth = 19; x.fillStyle = '#fff'
    x.beginPath(); x.arc(231, 66, 16, 0, 7); x.fill()
    x.beginPath(); x.moveTo(222, 98); x.lineTo(202, 146); x.lineTo(232, 176); x.lineTo(222, 214); x.moveTo(202, 146); x.lineTo(180, 184); x.lineTo(146, 190); x.stroke()
    x.lineWidth = 13; x.beginPath(); x.moveTo(220, 100); x.lineTo(248, 126); x.lineTo(272, 118); x.moveTo(216, 100); x.lineTo(186, 108); x.lineTo(172, 134); x.stroke()
    x.lineWidth = 20; x.beginPath(); x.moveTo(318, 128); x.lineTo(446, 128); x.moveTo(404, 84); x.lineTo(450, 128); x.lineTo(404, 172); x.stroke()
  })
  if (kind === 'scr') return label('scr' + txt, 512, 288, (x, w, h) => { x.fillStyle = '#0b0f13'; x.fillRect(0, 0, w, h); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const g = x.createLinearGradient(0, j * 72, 0, j * 72 + 72), t = 40 + ((i * 7 + j * 5) % 6) * 9; g.addColorStop(0, `rgb(${t + 28},${t + 34},${t + 38})`); g.addColorStop(1, `rgb(${t},${t + 3},${t + 6})`); x.fillStyle = g; x.fillRect(i * 128 + 2, j * 72 + 2, 124, 68); x.fillStyle = `rgba(210,220,225,.16)`; x.beginPath(); x.moveTo(i * 128 + 10, j * 72 + 68); x.lineTo(i * 128 + 50, j * 72 + 26); x.lineTo(i * 128 + 84, j * 72 + 26); x.lineTo(i * 128 + 118, j * 72 + 68); x.fill(); x.fillStyle = '#d6dde0'; x.font = F(9); x.fillText('CAM ' + String(j * 4 + i + 1).padStart(2, '0'), i * 128 + 8, j * 72 + 15) } })
  if (kind === 'name') return label('name' + txt, 512, 128, (x, w, h) => { x.fillStyle = '#f7f7f4'; x.fillRect(0, 0, w, h); x.strokeStyle = '#202224'; x.lineWidth = 6; x.strokeRect(6, 6, w - 12, h - 12); x.fillStyle = '#17191a'; x.textAlign = 'center'; x.textBaseline = 'middle'; let n = 74; x.font = F(n, 650); while (x.measureText(txt).width > w - 50 && n > 24) { n -= 4; x.font = F(n, 650) } x.fillText(txt, w / 2, h / 2 + 4) })
  if (kind === 'shade') return label('shade', 128, 128, (x, w) => { const im = x.createImageData(w, w); for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) { const a = Math.min(i, w - 1 - i) / 26, b = Math.min(j, w - 1 - j) / 26, f = (t: number) => { const u = Math.min(1, t); return u * u * (3 - 2 * u) }; im.data[(j * w + i) * 4 + 3] = 255 * f(a) * f(b) } x.putImageData(im, 0, 0) })
  if (kind === 'sock') return label('sock' + txt, 256, 256, (x, w) => {   // 깊이 18mm 오목한 원통을 음영으로 표현
    const g = x.createRadialGradient(w / 2, w / 2 + 16, w * 0.24, w / 2, w / 2, w / 2); g.addColorStop(0, '#dcdad3'); g.addColorStop(0.62, '#d2d0c8'); g.addColorStop(0.86, '#aaa8a1'); g.addColorStop(1, '#7b7a75'); x.fillStyle = g; x.fillRect(0, 0, w, w)
    for (const s of [-1, 1]) { const a = w / 2 + s * 61, q = x.createRadialGradient(a, w / 2, 9, a, w / 2, 19); q.addColorStop(0, '#0c0d0e'); q.addColorStop(0.55, '#17181a'); q.addColorStop(1, 'rgba(120,118,112,0)'); x.fillStyle = q; x.beginPath(); x.arc(a, w / 2, 19, 0, 7); x.fill(); if (txt) { x.fillStyle = '#9da2a6'; x.fillRect(w / 2 - 12, w / 2 + s * 112 - 13, 24, 26); x.fillStyle = '#e3e6e8'; x.fillRect(w / 2 - 12, w / 2 + s * 112 - 13, 6, 26) } }
  })
  if (kind === 'warn') return label('warn', 256, 224, (x, w, h) => { x.clearRect(0, 0, w, h); x.fillStyle = '#f7f7f4'; x.fillRect(0, 0, w, h); x.fillStyle = '#e8b21a'; x.strokeStyle = '#151515'; x.lineWidth = 12; x.lineJoin = 'round'; x.beginPath(); x.moveTo(w / 2, 20); x.lineTo(w - 24, h - 24); x.lineTo(24, h - 24); x.closePath(); x.fill(); x.stroke(); x.fillStyle = '#151515'; x.beginPath(); x.moveTo(140, 66); x.lineTo(104, 136); x.lineTo(128, 136); x.lineTo(114, 184); x.lineTo(156, 116); x.lineTo(130, 116); x.closePath(); x.fill() })
  if (kind === 'grille') return label('grille' + txt, 512, 512, (x, w, h) => { const round = txt === 'r'; x.fillStyle = '#f0efeb'; x.fillRect(0, 0, w, h); x.fillStyle = '#2a2c2e'; const st = 13; for (let j = 0; j * st < h; j++) for (let i = 0; i * st < w; i++) { const a = i * st + (j % 2 ? st / 2 : 0) + 6, b = j * st + 6; if (round && Math.hypot(a - w / 2, b - h / 2) > w / 2 - 16) continue; x.beginPath(); x.arc(a, b, 3.5, 0, 7); x.fill() } })
  if (kind === 'slot') return label('slot', 256, 256, (x, w, h) => { x.fillStyle = '#e4e3dd'; x.fillRect(0, 0, w, h); x.fillStyle = '#33363a'; for (let i = 0; i < 12; i++) x.fillRect(14, 12 + i * 20, w - 28, 8) })
  if (kind === 'btn') return label('btn' + txt, 256, 256, (x, w, h) => { x.fillStyle = '#e9e8e3'; x.fillRect(0, 0, w, h); x.fillStyle = '#17191a'; x.font = F(60, 650); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, w / 2, h / 2) })
  if (kind === 'fire') return label('fire' + txt, 256, 90, (x, w, h) => { x.fillStyle = '#b3261e'; x.fillRect(0, 0, w, h); x.fillStyle = '#fff'; x.font = F(50, 650); x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(txt, w / 2, h / 2 + 3) })
  if (kind === 'ports') return label('ports', 1024, 100, (x, w, h) => { x.fillStyle = '#1b1d20'; x.fillRect(0, 0, w, h); for (let j = 0; j < 2; j++) for (let i = 0; i < 24; i++) { const a = 30 + i * 36 + ((i / 6) | 0) * 12, b = 10 + j * 42; x.fillStyle = '#8f969b'; x.fillRect(a, b, 30, 34); x.fillStyle = '#07080a'; x.fillRect(a + 4, b + 4, 22, 25); x.fillStyle = (i * 5 + j * 3) % 7 < 4 ? '#35d07f' : '#3a3e42'; x.fillRect(a + 2, b + (j ? 30 : 1), 6, 3) } })
  return label('blank', 8, 8, (x) => { x.fillStyle = '#ddd'; x.fillRect(0, 0, 8, 8) })
}

/** 매입 배선기구 판: 1련 70×120, 2련 116×120 */
/** 벽에 닿은 자리의 옅은 그림자 */
function contact(b: B, w: number, h: number, e = 0.016) { b.pl('T:shade', w + e * 2, h + e * 2, 0, -e * 0.3, 0.0008) }
function wallPlate(b: B, w: number, h: number, t = 0.0075) { contact(b, w, h); b.rb('W', w, h, t, 0, 0, t / 2, 0.0034); b.rb('W2', w - 0.012, h - 0.012, 0.0012, 0, 0, t + 0.0003, 0.0006) }
function kOutlet(b: B, x: number, y: number, ground = true) {   // KS C 8305 원형 매입 콘센트(지름 39mm, 접지극 측면)
  b.la('W', [[0.0222, 0.0], [0.0222, 0.0018], [0.0212, 0.0024], [0.0201, 0.0018], [0.0199, 0.0008]], x, y, 0.0085, HP, 48)
  b.add('T:sock:' + (ground ? 'e' : ''), new T.CircleGeometry(0.02, 48), x, y, 0.0093)
}
function rj(b: B, x: number, y: number, tel = false) { b.rb('W2', 0.0235, 0.0235, 0.0035, x, y, 0.0088, 0.0012); b.bx('K', tel ? 0.0098 : 0.0124, 0.0092, 0.001, x, y - 0.001, 0.0106); b.bx('K', 0.0052, 0.003, 0.001, x, y + 0.0048, 0.0106); for (let i = 0; i < (tel ? 4 : 8); i++) b.bx('BR', 0.0006, 0.0026, 0.0004, x + (i - (tel ? 1.5 : 3.5)) * 0.0012, y - 0.004, 0.0112) }
function screw4(b: B, w: number, h: number, z: number, i = 0.02, m = 'A') { for (const x of [-1, 1]) for (const y of [-1, 1]) b.sc(m, x * (w / 2 - i), y * (h / 2 - i), z, 0.004) }
/** 문 달린 함: 분전반·단자함 */
function cabinet(b: B, w: number, h: number, d: number, m: MatKey, name: string, o: { vent?: boolean; warn?: boolean; double?: boolean; lamps?: boolean } = {}) {
  b.rb(m, w, h, d, 0, 0, d / 2, 0.004); contact(b, w, h, 0.06)
  const n = o.double ? 2 : 1, dw = (w - 0.036) / n
  for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * dw; b.rb(m, dw - 0.004, h - 0.036, 0.006, x, 0, d + 0.003, 0.0025); b.bx('K', dw + 0.001, h - 0.031, 0.001, x, 0, d + 0.0004)
    const hx = x + (n === 2 && i === 0 ? -1 : 1) * (dw / 2 - 0.035) * (n === 2 && i === 1 ? -1 : 1); b.rb('M', 0.026, 0.1, 0.006, n === 2 ? (i ? 0.035 : -0.035) : hx, 0, d + 0.008, 0.004); b.rb('D', 0.013, 0.062, 0.007, n === 2 ? (i ? 0.035 : -0.035) : hx, -0.006, d + 0.011, 0.003); b.cy('M', 0.0055, 0.0055, 0.004, n === 2 ? (i ? 0.035 : -0.035) : hx, 0.036, d + 0.012, HP, 0, 18) }
  const nw = Math.min(0.2, w * 0.45); b.pl('T:name:' + (name || '분전반'), nw, nw / 4, 0, h / 2 - 0.018 - nw / 8 - 0.03, d + 0.0066)
  if (o.warn) b.pl('T:warn', 0.07, 0.061, 0, h / 2 - 0.018 - nw / 4 - 0.085, d + 0.0066)
  if (o.vent) for (const s of [-1, 1]) b.pl('T:slot', w * 0.35, 0.07, 0, s * (h / 2 - 0.09) - (s > 0 ? 0.06 : 0), d + 0.0064)
  if (o.lamps) for (const [i, k] of ['ledr', 'led', 'Y'].entries()) b.la(k, [[0, 0.007], [0.006, 0.006], [0.0085, 0.002], [0.0095, 0]], (i - 1) * 0.036, h / 2 - 0.13, d + 0.006, HP, 22)
}
function camEye(b: B, x: number, y: number, z: number, rx: number, r = 0.02) { const c = Math.cos(rx), s = Math.sin(rx); b.la('K', [[r * 1.35, -0.012], [r * 1.35, 0.004], [r * 1.05, 0.006], [r, 0.001]], x, y, z, HP + rx, 30); b.la('LN', [[0, 0.006], [r * 0.5, 0.005], [r * 0.85, 0.002], [r, 0]], x, y - s * 0 + 0, z + 0 * c, HP + rx, 30) }

const inch = (p: any, a: number, b2: number) => (p?.size ? [p.size[0] / 1000, p.size[1] / 1000] : [a, b2])

export function build(d: Device): Model {
  const b = new B(), p = d.p || {}, t = d.type, name = (d.tag || d.no || '').replace(/:/g, '')
  switch (t) {
    // ================= 배선기구
    case 'switch': {
      const g = Math.min(6, p.gang || 1), two = g > 3, w = two ? 0.116 : 0.07, h = 0.12, col = two ? 2 : 1, rows = Math.ceil(g / col), iw = (w - 0.022) / col, ih = 0.092, R: Model['rockers'] = []
      wallPlate(b, w, h); b.bx('G', w - 0.0185, ih + 0.0035, 0.0012, 0, 0, 0.0082)
      for (let i = 0; i < g; i++) { const c = i % col, r = (i / col) | 0; R.push({ x: (c - (col - 1) / 2) * iw, y: ih / 2 - (r + 0.5) * (ih / rows), z: 0.0088, w: iw - 0.0014, h: ih / rows - 0.0014 }) }
      return b.done({ rockers: R })
    }
    case 'outlet': {
      const g = Math.min(4, p.gang || 1), w = g > 2 ? 0.116 : 0.07
      wallPlate(b, w, 0.12)
      if (g === 1) kOutlet(b, 0, 0, true); else if (g === 2) for (const y of [0.0235, -0.0235]) kOutlet(b, 0, y); else for (let i = 0; i < g; i++) kOutlet(b, (i % 2 ? 1 : -1) * 0.0245, g === 3 && i === 2 ? -0.0235 : i < 2 ? 0.0235 : -0.0235)
      if (p.standby) b.cy('led', 0.0022, 0.0022, 0.001, w / 2 - 0.013, 0.047, 0.009, HP, 0, 14)
      if (p.wp) { b.rb('GC', w + 0.012, 0.13, 0.045, 0, 0, 0.026, 0.008); b.rb('G', w + 0.014, 0.012, 0.048, 0, 0.066, 0.024, 0.004) }
      if (p.dedicated) b.bx('R', 0.02, 0.0025, 0.0006, 0, -0.05, 0.0091)
      return b.done()
    }
    case 'floor_outlet': case 'system_box': {
      const s = t === 'system_box' ? 0.2 : 0.12
      b.rb('M', s, 0.006, s, 0, 0.003, 0, 0.0025); b.bx('D', s - 0.02, 0.0012, s - 0.02, 0, 0.0062, 0); b.rb('M', s - 0.026, 0.0035, s * 0.42, 0, 0.0075, -s * 0.2, 0.001); b.rb('M', s - 0.026, 0.0035, s * 0.42, 0, 0.0075, s * 0.2, 0.001); b.rb('K', 0.03, 0.002, 0.008, 0, 0.0098, 0, 0.0008)
      return b.done()
    }
    case 'data_outlet': case 'tel_outlet': case 'tv_outlet': {
      const g = Math.min(4, p.gang || 1); wallPlate(b, 0.07, 0.12)
      if (t === 'tv_outlet') { for (const x of g > 1 ? [-0.0135, 0.0135] : [0]) { b.cy('M', 0.0068, 0.0068, 0.0065, x, 0, 0.0115, HP, 0, 28); b.cy('BR', 0.0012, 0.0012, 0.007, x, 0, 0.012, HP, 0, 10); b.la('M', [[0.0052, 0], [0.0052, 0.007], [0.0044, 0.007]], x, 0, 0.0085, HP, 28) } }
      else if (g === 1) rj(b, 0, 0, t === 'tel_outlet'); else for (let i = 0; i < g; i++) rj(b, (i % 2 ? 1 : -1) * 0.0135, g > 2 ? (i < 2 ? 0.0145 : -0.0145) : 0, t === 'tel_outlet')
      b.pl(`T:btn:${t === 'tv_outlet' ? 'TV' : t === 'tel_outlet' ? 'TEL' : 'LAN'}`, 0.013, 0.013, 0, 0.044, 0.00905)
      return b.done()
    }
    case 'volume': wallPlate(b, 0.07, 0.12); b.la('D', [[0.0165, 0], [0.0165, 0.008], [0.0145, 0.012], [0.0125, 0.0125], [0, 0.0125]], 0, 0, 0.009, HP, 44); b.bx('W', 0.0016, 0.011, 0.001, 0, 0.008, 0.0218); for (let i = 0; i < 9; i++) { const a = (-225 + i * 33.7) * Math.PI / 180; b.bx('D', 0.0011, 0.0034, 0.0004, Math.cos(a) * 0.0215, -Math.sin(a) * 0.0215, 0.0092, 0, 0, -a - HP) } return b.done()
    // ================= 분전반·함체
    case 'panel': case 'breaker': case 'meter': {
      const [w, h] = inch(p, t === 'panel' ? 0.5 : 0.26, t === 'panel' ? 0.8 : 0.36), dd = (p.size?.[2] || (t === 'panel' ? 160 : 130)) / 1000
      cabinet(b, w, h, Math.min(dd, 0.3), 'I', name, { warn: t === 'panel', vent: h > 1.2 })
      if (t === 'meter') { b.pl('T:btn:0438', 0.1, 0.07, 0, 0, dd + 0.0068); b.rb('GC', 0.13, 0.11, 0.004, 0, 0, dd + 0.008, 0.002) }
      return b.done()
    }
    case 'terminal': case 'idf': case 'mdf': case 'bc_terminal': case 'tv_box': case 'fdf': case 'access_ctrl': {
      const [w, h] = inch(p, t === 'mdf' ? 0.7 : t === 'access_ctrl' ? 0.35 : 0.5, t === 'mdf' ? 0.9 : t === 'access_ctrl' ? 0.4 : 0.6), dd = (p.size?.[2] || 150) / 1000
      cabinet(b, w, h, Math.min(dd, 0.35), t === 'fdf' ? 'G' : 'I', name, { vent: t !== 'access_ctrl' && h > 0.55, double: w > 0.75 }); if (t === 'access_ctrl') b.cy('led', 0.004, 0.004, 0.003, -w / 2 + 0.05, h / 2 - 0.05, dd + 0.008, HP); return b.done()
    }
    case 'switchboard': case 'mcc': {
      const w = 0.8, h = 2.1, dd = 0.8; b.bx('K', w, 0.1, dd - 0.04, 0, 0.05, dd / 2); const q = new B(); cabinet(q, w, h - 0.1, dd, 'I', name || (t === 'mcc' ? 'MCC' : '배전반'), { warn: true, vent: true, lamps: true }); for (const [k, l] of q.g) for (const g of l) b.add(k, g, 0, (h - 0.1) / 2 + 0.1, 0)
      for (const x of [-0.13, 0, 0.13]) { b.rb('K', 0.096, 0.096, 0.02, x, 1.62, dd + 0.012, 0.004); b.pl('T:btn:A', 0.08, 0.08, x, 1.62, dd + 0.0225) } return b.done()
    }
    case 'rack': case 'amp': {
      const u = +(d.spec.match(/(\d+)\s*U/i)?.[1] || (t === 'amp' ? 24 : 36)), h = u * 0.04445 + 0.16, w = 0.6, dd = t === 'amp' ? 0.6 : 0.75
      for (const x of [-1, 1]) for (const z of [0.02, dd - 0.02]) b.rb('K', 0.04, h, 0.04, x * (w / 2 - 0.02), h / 2, z, 0.004)
      b.rb('K', w, 0.045, dd, 0, h - 0.022, dd / 2, 0.004); b.rb('K', w, 0.07, dd, 0, 0.035, dd / 2, 0.004); for (const x of [-1, 1]) b.bx('D', 0.004, h - 0.1, dd - 0.06, x * (w / 2 - 0.006), h / 2, dd / 2); b.bx('D', w - 0.06, h - 0.1, 0.004, 0, h / 2, 0.012)
      const n = Math.min(16, Math.round(u / 2.4)); for (let i = 0; i < n; i++) { const y = h - 0.1 - i * ((h - 0.24) / n), k = i % 4; b.rb(k === 3 ? 'D' : 'K', 0.482, k === 2 ? 0.085 : 0.042, dd * 0.55, 0, y - 0.02, dd * 0.62, 0.002); if (k < 2) b.pl('T:ports', 0.44, 0.038, 0, y - 0.02, dd * 0.895 + 0.0012); else for (let j = 0; j < 4; j++) b.cy(j ? 'led' : 'ledb', 0.0025, 0.0025, 0.001, -0.2 + j * 0.012, y - 0.01, dd * 0.896, HP, 0, 10) }
      b.rb('GL', w - 0.05, h - 0.14, 0.005, 0, h / 2 + 0.01, dd - 0.004, 0.002); b.rb('M', 0.02, 0.12, 0.014, w / 2 - 0.05, h * 0.52, dd + 0.004, 0.005)
      b.pl('T:name:' + (name || 'RACK'), 0.16, 0.04, 0, h - 0.022, dd + 0.0006); return b.done()
    }
    case 'nvr': case 'poe_switch': case 'net_switch': case 'media_conv': {
      const w = t === 'media_conv' ? 0.12 : 0.44, h = t === 'nvr' ? 0.088 : 0.044, dd = t === 'nvr' ? 0.4 : 0.22
      b.rb(t === 'nvr' ? 'K' : 'D', w, h, dd, 0, h / 2, dd / 2, 0.003); if (t === 'nvr') { b.rb('B', w - 0.02, h - 0.014, 0.004, 0, h / 2, dd + 0.001, 0.002); b.cy('ledb', 0.004, 0.004, 0.002, 0.18, h / 2, dd + 0.0035, HP); b.cy('led', 0.003, 0.003, 0.002, 0.165, h / 2, dd + 0.0035, HP) } else b.pl('T:ports', w - 0.02, h - 0.008, 0, h / 2, dd + 0.0006); return b.done()
    }
    case 'monitor': b.rb('K', 1.23, 0.705, 0.05, 0, 0, 0.055, 0.006); b.pl('T:scr', 1.21, 0.68, 0, 0.003, 0.0812); b.bx('D', 0.4, 0.3, 0.03, 0, 0, 0.015); return b.done()
    // ================= 조명
    case 'led_panel': { const [w, l] = inch(p, 0.6, 0.6); b.rb('W', w - 0.004, 0.011, l - 0.004, 0, -0.0035, 0, 0.002); b.bx('A', w - 0.03, 0.028, l - 0.03, 0, 0.016, 0); b.rb('W2', 0.17, 0.028, 0.045, w * 0.18, 0.044, 0, 0.003); b.bx('L', w - 0.036, 0.0016, l - 0.036, 0, -0.0098, 0); return b.done({ lamp: { y: -0.02, r: 4.6, k: 1 } }) }
    case 'led_bar': {
      const [a, c] = inch(p, 0.12, 1.2), L = Math.max(a, c), w = Math.max(0.06, Math.min(a, c)), H = w > 0.2 ? 0.075 : 0.05
      if (w > 0.2) { const sh = new T.Shape([new T.Vector2(-w / 2, 0), new T.Vector2(w / 2, 0), new T.Vector2(w / 2 - 0.012, -H), new T.Vector2(-w / 2 + 0.012, -H)]); b.add('W', new T.ExtrudeGeometry(sh, { depth: L, bevelEnabled: false }).translate(0, 0, -L / 2).rotateY(HP)); for (const z of [-0.25, 0.25]) { b.add('RF', new T.CylinderGeometry(w * 0.21, w * 0.21, L - 0.05, 24, 1, true, 0, Math.PI), 0, -H - 0.001, z * w, HP, 0, HP); b.cy('L', 0.0135, 0.0135, L - 0.07, 0, -H - 0.012, z * w, 0, HP, 20); for (const s of [-1, 1]) b.rb('W2', 0.022, 0.04, 0.034, s * (L / 2 - 0.022), -H - 0.012, z * w, 0.004) } }
      else { b.rb('W', L, 0.035, w, 0, -0.0175, 0, 0.004); b.rb('L', L - 0.02, 0.03, w * 0.8, 0, -0.045, 0, 0.013) }
      return b.done({ lamp: { y: -0.1, r: 4.8, k: 1.05 } })
    }
    case 'downlight': { const r = Math.min(0.13, (p.dia || 150) / 2000); b.la('W', [[r * 0.8, -0.001], [r * 0.83, -0.0055], [r * 0.95, -0.006], [r * 1.07, -0.003], [r * 1.08, 0]], 0, 0, 0, 0, 52); b.la('RF', [[r * 0.81, -0.004], [r * 0.7, 0.03], [r * 0.66, 0.034]], 0, 0, 0, 0, 44); b.cy('L', r * 0.78, r * 0.78, 0.002, 0, -0.0012, 0, 0, 0, 44); b.cy('A', r * 0.72, r * 0.84, 0.06, 0, 0.032, 0, 0, 0, 40); b.rb('W2', 0.1, 0.022, 0.04, r + 0.07, 0.012, 0, 0.003); return b.done({ lamp: { y: -0.02, r: 3.1, k: 0.62 } }) }
    case 'surface_light': case 'sensor_light': {
      const r = p.dia ? p.dia / 2000 : t === 'sensor_light' ? 0.13 : 0.18; b.cy('W', r, r * 1.02, 0.02, 0, -0.01, 0, 0, 0, 56); b.la('L', [[r * 0.97, 0], [r * 0.96, -0.022], [r * 0.86, -0.045], [r * 0.6, -0.058], [0, -0.062]].map((q) => q as [number, number]).reverse(), 0, -0.02, 0, 0, 56)
      if (t === 'sensor_light') { b.la('W', [[0, -0.018], [0.012, -0.015], [0.018, -0.004], [0.019, 0]], 0, -0.081, 0, 0, 26); b.cy('W2', 0.024, 0.024, 0.006, 0, -0.08, 0, 0, 0, 30) } return b.done({ lamp: { y: -0.1, r: 3.4, k: 0.72 } })
    }
    case 'pendant': b.cy('K', 0.05, 0.05, 0.028, 0, -0.014, 0, 0, 0, 36); b.cy('K', 0.0025, 0.0025, 0.62, 0, -0.33, 0, 0, 0, 8); b.la('K', [[0.022, 0.03], [0.028, 0.01], [0.06, -0.02], [0.13, -0.09], [0.185, -0.17], [0.19, -0.178]], 0, -0.66, 0, 0, 60); b.la('RF', [[0.186, -0.176], [0.128, -0.093], [0.058, -0.025], [0.02, -0.01]], 0, -0.661, 0, 0, 60); b.la('L', [[0, -0.105], [0.034, -0.095], [0.045, -0.065], [0.03, -0.03], [0.016, -0.01]], 0, -0.67, 0, 0, 32); return b.done({ lamp: { y: -0.84, r: 3.1, k: 0.7 } })
    case 'wall_light': b.rb('K', 0.1, 0.16, 0.02, 0, 0, 0.01, 0.006); b.rb('L', 0.08, 0.2, 0.07, 0, 0, 0.062, 0.02); for (const s of [-1, 1]) b.rb('K', 0.092, 0.012, 0.082, 0, s * 0.104, 0.06, 0.004); return b.done({ lamp: { y: 0, r: 2.6, k: 0.5, dir: 'wall' } })
    case 'emergency_light': {
      const wall = d.mount === 'wall'; if (wall) { b.rb('W', 0.27, 0.13, 0.06, 0, 0, 0.03, 0.008); for (const s of [-1, 1]) { b.la('W2', [[0, 0], [0.034, 0.002], [0.045, 0.03], [0.047, 0.036], [0.043, 0.036]], s * 0.075, 0.088, 0.045, HP - 0.35, 30); b.cy('LE', 0.04, 0.04, 0.004, s * 0.075, 0.088 + 0.012, 0.078, HP - 0.35, 0, 30) } b.cy('led', 0.0028, 0.0028, 0.002, 0.1, -0.04, 0.061, HP); b.cy('ledr', 0.0028, 0.0028, 0.002, 0.088, -0.04, 0.061, HP); return b.done({ lamp: { y: 0, r: 3.2, k: 0.45, dir: 'wall' } }) }
      b.cy('W', 0.06, 0.06, 0.008, 0, -0.004, 0, 0, 0, 40); b.la('LE', [[0, -0.02], [0.02, -0.016], [0.028, -0.006], [0.03, 0]], 0, -0.008, 0, 0, 30); b.cy('ledr', 0.0025, 0.0025, 0.001, 0.045, -0.0085, 0, 0, 0, 12); return b.done({ lamp: { y: -0.03, r: 3.2, k: 0.45 } })
    }
    case 'exit_sign': {
      const g = (y: number, z: number, two: boolean) => { b.rb('W', 0.35, 0.18, 0.028, 0, y, z, 0.006); b.pl('T:exit', 0.334, 0.164, 0, y, z + 0.0146); if (two) b.pl('T:exit', 0.334, 0.164, 0, y, z - 0.0146, Math.PI); b.cy('led', 0.0025, 0.0025, 0.002, 0.15, y - 0.0835, z + 0.0146, HP) }
      if (d.mount === 'ceiling') { b.cy('W', 0.032, 0.032, 0.012, 0, -0.006, 0); b.cy('M', 0.005, 0.005, 0.2, 0, -0.11, 0); g(-0.3, 0, true) } else g(0, 0.016, false); return b.done()
    }
    case 'floodlight': case 'pole_light': {
      const h = d.z > 1500 ? d.z / 1000 : t === 'pole_light' ? 5 : 4; b.la('A', [[0.055, 0], [0.075, 0.02], [0.058, 0.35], [0.035, h]], 0, 0, 0, 0, 24); b.rb('A', 0.26, 0.016, 0.26, 0, 0.008, 0, 0.004); b.cy('A', 0.024, 0.024, 0.7, 0, h, 0.33, HP); b.rb('D', 0.17, 0.06, 0.42, 0, h, 0.76, 0.02); b.bx('L', 0.13, 0.004, 0.33, 0, h - 0.031, 0.77); return b.done({ lamp: { y: h - 0.1, r: 6, k: 0.9 } })
    }
    // ================= 박스·동력
    case 'pullbox': case 'jbox': case 'outlet_box': { const [w, l] = inch(p, t === 'pullbox' ? 0.2 : 0.102, t === 'pullbox' ? 0.2 : 0.102), h = t === 'pullbox' ? (p.size?.[2] || 100) / 1000 : 0.054; b.rb('A', w, h, l, 0, -h / 2, 0, 0.003); b.rb('A', w + 0.004, 0.0025, l + 0.004, 0, -h - 0.001, 0, 0.001); for (const x of [-1, 1]) for (const z of [-1, 1]) b.cy('M', 0.004, 0.004, 0.002, x * (w / 2 - 0.013), -h - 0.0032, z * (l / 2 - 0.013), 0, 0, 12); return b.done() }
    case 'ground': b.rb('M', 0.12, 0.05, 0.008, 0, 0.25, 0.03, 0.002); for (const x of [-0.04, 0, 0.04]) b.cy('BR', 0.006, 0.006, 0.008, x, 0.25, 0.037, HP, 0, 6); b.cy('GR', 0.005, 0.005, 0.24, 0, 0.12, 0.03); return b.done()
    case 'motor': b.cy('BL', 0.11, 0.11, 0.3, 0, 0.16, 0, 0, HP, 40); for (let i = 0; i < 18; i++) { const a = (i / 18) * 6.283; b.bx('BL', 0.24, 0.02, 0.006, 0, 0.16 + Math.cos(a) * 0.117, Math.sin(a) * 0.117, a) } b.cy('D', 0.115, 0.1, 0.06, -0.18, 0.16, 0, 0, HP, 40); b.cy('M', 0.016, 0.016, 0.08, 0.19, 0.16, 0, 0, HP); b.rb('BL', 0.12, 0.06, 0.1, 0, 0.29, 0, 0.006); b.bx('BL', 0.24, 0.03, 0.26, 0, 0.015, 0); return b.done()
    case 'fan': { const w = 0.3; b.rb('W', w, 0.014, w, 0, -0.007, 0, 0.005); for (let i = 0; i < 9; i++) b.bx('K', w - 0.07, 0.0016, 0.012, 0, -0.0144, -0.104 + i * 0.026); return b.done() }
    case 'aircon': if (d.mount === 'ceiling') { b.rb('W', 0.95, 0.03, 0.95, 0, -0.015, 0, 0.012); b.pl('T:slot', 0.5, 0.5, 0, -0.0305, 0, 0, HP); for (const a of [0, 1, 2, 3]) b.rb('W2', 0.55, 0.006, 0.07, Math.sin(a * HP) * 0.36, -0.032, Math.cos(a * HP) * 0.36, 0.003, 0, a * HP) } else { b.rb('W', 0.9, 0.3, 0.2, 0, 0, 0.1, 0.035); b.bx('K', 0.78, 0.045, 0.01, 0, -0.115, 0.193, 0.5); b.rb('W2', 0.78, 0.05, 0.006, 0, -0.108, 0.204, 0.002, 0.7); b.cy('led', 0.003, 0.003, 0.002, 0.36, -0.05, 0.2005, HP) } return b.done()
    case 'manhole': b.cy('A', 0.38, 0.38, 0.03, 0, 0.005, 0, 0, 0, 56); b.la('D', [[0.38, 0.021], [0.4, 0.021], [0.44, 0.012], [0.44, 0]], 0, 0, 0, 0, 56); for (let i = -4; i <= 4; i++) for (let j = -4; j <= 4; j++) if (i * i + j * j < 18) b.bx('D', 0.045, 0.004, 0.014, i * 0.08, 0.0215, j * 0.08, 0, (i + j) % 2 ? 0.78 : -0.78); return b.done()
    // ================= CCTV·통신
    case 'cctv_dome': { const f = () => { b.la('W', [[0.061, 0], [0.061, -0.03], [0.057, -0.04], [0.045, -0.044], [0.04, -0.042]].reverse() as any, 0, 0, 0, 0, 60); b.la('GL', [[0, -0.079], [0.014, -0.077], [0.027, -0.069], [0.037, -0.055], [0.041, -0.042]], 0, 0, 0, 0, 48); b.add('K', new T.SphereGeometry(0.026, 28, 18), 0, -0.046, 0); b.la('K', [[0.0135, 0], [0.0135, 0.02], [0.011, 0.022]], 0, -0.05, 0.012, HP + 0.72, 26); b.la('LN', [[0, 0.0035], [0.0065, 0.0025], [0.011, 0]], 0, -0.0636, 0.0275, HP + 0.72, 26) }; if (d.mount === 'wall') { f(); const q = new B(); for (const [k, l] of b.g) for (const g of l) q.add(k, g, 0, -0.02, 0.16); q.rb('W', 0.11, 0.13, 0.012, 0, 0, 0.006, 0.004); q.rb('W', 0.05, 0.05, 0.12, 0, 0.0, 0.07, 0.01); q.cy('W', 0.06, 0.06, 0.03, 0, -0.005, 0.16, 0, 0, 48); return q.done({ lens: new T.Vector3(0, -0.08, 0.19) }) } f(); return b.done({ lens: new T.Vector3(0, -0.064, 0) }) }
    case 'cctv_bullet': {
      const wall = d.mount !== 'ceiling', a = 0.2, q = new B()   // 카메라 몸통: 로컬 z 앞
      q.la('W', [[0.028, -0.085], [0.034, -0.08], [0.036, 0.06], [0.036, 0.072], [0.032, 0.074], [0.031, 0.066]], 0, 0, 0, HP, 48); q.cy('B', 0.0315, 0.0315, 0.003, 0, 0, 0.066, HP, 0, 44); q.la('LN', [[0, 0.004], [0.007, 0.003], [0.0115, 0]], 0, 0, 0.0675, HP, 30); q.la('K', [[0.0118, 0], [0.0118, 0.0035], [0.0145, 0.0035], [0.0145, 0]], 0, 0, 0.0672, HP, 30)
      for (let i = 0; i < 6; i++) { const g = i * 1.047; q.cy('R', 0.0026, 0.0026, 0.0012, Math.cos(g) * 0.022, Math.sin(g) * 0.022, 0.0682, HP, 0, 12) } q.rb('W', 0.078, 0.003, 0.185, 0, 0.0385, 0.008, 0.0012); q.rb('W', 0.02, 0.012, 0.03, 0, -0.038, -0.045, 0.004)
      const oy = wall ? 0.012 : -0.085, oz = wall ? 0.15 : 0.03; for (const [k, l] of q.g) for (const g of l) b.add(k, g, 0, oy, oz, a)
      if (wall) { b.cy('W', 0.043, 0.043, 0.014, 0, -0.05, 0.007, HP, 0, 40); b.rb('W', 0.024, 0.024, 0.09, 0, -0.05, 0.055, 0.009); b.cy('W', 0.013, 0.013, 0.05, 0, -0.03, 0.1, 0.15) } else { b.cy('W', 0.043, 0.043, 0.014, 0, -0.007, 0, 0, 0, 40); b.cy('W', 0.012, 0.012, 0.05, 0, -0.035, 0) }
      return b.done({ lens: new T.Vector3(0, oy - 0.015, oz + 0.075) })
    }
    case 'cctv_ptz': { const q = new B(); q.la('W', [[0.02, 0.17], [0.05, 0.165], [0.085, 0.13], [0.092, 0.06], [0.092, 0.02], [0.088, 0.015]].reverse() as any, 0, 0, 0, 0, 56); q.la('GL', [[0, -0.075], [0.03, -0.07], [0.06, -0.047], [0.074, -0.012], [0.077, 0.015]], 0, 0, 0, 0, 48); q.add('K', new T.SphereGeometry(0.055, 32, 20), 0, 0.005, 0); q.la('LN', [[0, 0.004], [0.014, 0.002], [0.02, 0]], 0, -0.026, 0.046, HP + 0.6, 30); for (const [k, l] of q.g) for (const g of l) b.add(k, g, 0, 0, d.mount === 'ceiling' ? 0 : 0.34); if (d.mount !== 'ceiling') { b.rb('W', 0.15, 0.2, 0.02, 0, 0.17, 0.01, 0.006); b.rb('W', 0.05, 0.05, 0.3, 0, 0.19, 0.17, 0.014); b.cy('W', 0.026, 0.026, 0.04, 0, 0.175, 0.34) } return b.done({ lens: new T.Vector3(0, -0.03, d.mount === 'ceiling' ? 0.05 : 0.39) }) }
    case 'cctv_pole': b.la('A', [[0.07, 0], [0.07, 0.4], [0.05, 5]], 0, 0, 0, 0, 28); b.rb('A', 0.32, 0.02, 0.32, 0, 0.01, 0, 0.004); b.cy('A', 0.03, 0.03, 1, 0, 4.7, 0.5, HP); return b.done()
    case 'cctv_box': cabinet(b, 0.4, 0.5, 0.25, 'I', name || 'CCTV', { vent: true }); b.bx('I', 0.46, 0.012, 0.32, 0, 0.262, 0.14, 0.12); return b.done()
    case 'ap': b.rb('W', 0.22, 0.034, 0.22, 0, -0.017, 0, 0.016); b.rb('W2', 0.18, 0.003, 0.18, 0, -0.0345, 0, 0.0015); b.la('ledb', [[0.0095, 0], [0.0095, -0.0012], [0.0115, -0.0012], [0.0115, 0]], 0, -0.036, 0, 0, 30); return b.done()
    case 'speaker_ceiling': { const r = 0.1; b.la('W', [[r * 0.87, -0.003], [r * 0.9, -0.0085], [r, -0.0075], [r * 1.05, 0]], 0, 0, 0, 0, 60); b.add('T:grille:r', new T.CircleGeometry(r * 0.88, 56), 0, -0.005, 0, HP); b.pl('T:btn:SP', 0.014, 0.014, 0, -0.0056, 0, 0, HP); return b.done() }
    case 'speaker_wall': b.rb('W', 0.19, 0.27, 0.11, 0, 0, 0.055, 0.012); b.pl('T:grille', 0.165, 0.245, 0, 0, 0.1107); return b.done()
    case 'speaker_column': b.rb('W', 0.12, 0.52, 0.1, 0, 0, 0.09, 0.02); b.pl('T:grille', 0.09, 0.47, 0, 0, 0.1407); b.bx('G', 0.06, 0.16, 0.04, 0, 0, 0.02); return b.done()
    // ================= 출입통제·방범·소방
    case 'card_reader': b.rb('B', 0.078, 0.122, 0.021, 0, 0, 0.0105, 0.009); b.rb('K', 0.05, 0.003, 0.001, 0, 0.044, 0.0212, 0.0004); b.bx('ledb', 0.022, 0.0026, 0.0008, 0, 0.044, 0.0214); b.pl('T:btn:CARD', 0.02, 0.02, 0, -0.03, 0.0213); return b.done()
    case 'elock': b.rb('M', 0.25, 0.042, 0.026, 0, 0, 0.013, 0.002); b.bx('A', 0.18, 0.038, 0.012, 0, -0.001, 0.032); b.cy('led', 0.003, 0.003, 0.001, 0.1, 0.012, 0.0265, HP); return b.done()
    case 'exit_button': wallPlate(b, 0.07, 0.12); b.la('GR', [[0, 0.0065], [0.012, 0.006], [0.0155, 0.003], [0.016, 0]], 0, 0, 0.0088, HP, 40); b.la('M', [[0.0165, 0], [0.0165, 0.003], [0.02, 0.002], [0.0205, 0]], 0, 0, 0.0088, HP, 40); b.pl('T:btn:EXIT', 0.024, 0.024, 0, 0.038, 0.00905); return b.done()
    case 'em_bell': wallPlate(b, 0.09, 0.13, 0.012); b.la('M', [[0.026, 0], [0.026, 0.004], [0.031, 0.003], [0.032, 0]], 0, -0.008, 0.013, HP, 48); b.la('R', [[0, 0.013], [0.017, 0.0115], [0.0235, 0.006], [0.0245, 0]], 0, -0.008, 0.013, HP, 48); b.pl('T:fire:비상벨', 0.056, 0.02, 0, 0.044, 0.01335); return b.done()
    case 'intercom': b.rb('W', 0.21, 0.15, 0.024, 0, 0, 0.012, 0.01); b.rb('B', 0.155, 0.096, 0.002, -0.018, 0.012, 0.0246, 0.001); for (let i = 0; i < 3; i++) b.cy('W2', 0.007, 0.007, 0.002, 0.082, 0.035 - i * 0.026, 0.025, HP, 0, 24); return b.done()
    case 'smoke': b.cy('W', 0.052, 0.052, 0.012, 0, -0.006, 0, 0, 0, 48); b.la('W', [[0, -0.05], [0.022, -0.049], [0.034, -0.043], [0.036, -0.036]], 0, 0, 0, 0, 44); b.cy('K', 0.031, 0.031, 0.016, 0, -0.03, 0, 0, 0, 36); for (let i = 0; i < 12; i++) b.bx('W', 0.004, 0.018, 0.012, Math.cos(i * 0.5236) * 0.036, -0.029, Math.sin(i * 0.5236) * 0.036, 0, -i * 0.5236); b.la('W', [[0.05, -0.012], [0.047, -0.021], [0.03, -0.022]].reverse() as any, 0, 0, 0, 0, 44); b.cy('ledr', 0.002, 0.002, 0.001, 0.044, -0.0205, 0, 0, 0, 10); return b.done()
    case 'heat': b.cy('W', 0.05, 0.05, 0.014, 0, -0.007, 0, 0, 0, 48); b.la('W', [[0, -0.034], [0.012, -0.033], [0.034, -0.024], [0.048, -0.014]], 0, 0, 0, 0, 48); b.cy('M', 0.011, 0.011, 0.006, 0, -0.036, 0, 0, 0, 24); return b.done()
    case 'fire_bell': { const w = 0.16, h = 0.42; b.rb('W', w, h, 0.05, 0, 0, 0.025, 0.006); b.la('ledr', [[0, 0.03], [0.018, 0.026], [0.028, 0.012], [0.03, 0]], 0, 0.15, 0.05, HP, 40); b.la('R', [[0, 0.012], [0.028, 0.01], [0.038, 0.004], [0.04, 0]], 0, -0.12, 0.05, HP, 44); b.la('R', [[0, 0.034], [0.03, 0.03], [0.052, 0.014], [0.056, 0]], 0, 0.03, 0.05, HP, 48); b.pl('T:fire:발신기', 0.09, 0.032, 0, -0.055, 0.0505); return b.done() }
    case 'fire_panel': cabinet(b, 0.45, 0.6, 0.14, 'I', name || '수신기', { lamps: true }); b.rb('B', 0.32, 0.16, 0.003, 0, 0.02, 0.148, 0.001); return b.done()
    case 'siren': b.rb('W', 0.11, 0.11, 0.03, 0, 0, 0.015, 0.006); b.rb('GC', 0.07, 0.045, 0.02, 0, 0.01, 0.038, 0.006); b.cy('L', 0.005, 0.005, 0.045, 0, 0.01, 0.036, 0, HP, 12); b.pl('T:fire:FIRE', 0.06, 0.02, 0, -0.035, 0.0305); return b.done()
  }
  // 종류를 모르는 기호: 없는 제품을 지어내지 않고 "빈 박스"로 둔다
  if (d.mount === 'ceiling') b.rb('A', 0.1, 0.05, 0.1, 0, -0.025, 0, 0.003); else if (d.mount === 'wall' || d.mount === 'door') { b.rb('A', 0.08, 0.12, 0.012, 0, 0, 0.006, 0.003); b.pl('T:btn:?', 0.05, 0.05, 0, 0, 0.0125) } else { b.rb('A', 0.12, 0.05, 0.12, 0, 0.025, 0, 0.003) }
  return b.done()
}
const memo = new Map<string, Model>()
export function modelKey(d: Device) { const named = /panel|terminal|df$|rack|amp|breaker|meter|access|box|switchboard|mcc/.test(d.type); return [d.type, d.mount, JSON.stringify(d.p || {}), named ? d.tag || d.no : '', /rack|amp/.test(d.type) ? d.spec : '', /pole_light|floodlight/.test(d.type) ? d.z : ''].join('|') }
export function modelOf(d: Device) { const k = modelKey(d); let m = memo.get(k); if (!m) memo.set(k, (m = build(d))); return m }
export const rockerGeo = (() => { let g: T.BufferGeometry | null = null; return () => (g ||= new RoundedBoxGeometry(1, 1, 0.006, 3, 0.0018)) })()
