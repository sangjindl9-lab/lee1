import * as T from 'three'
import type { P2, SheetGeo } from '../types'
import { inPoly, SLAB, type FloorView } from './building'

export async function parseSheet(b: ArrayBuffer): Promise<SheetGeo> {
  const n = new DataView(b).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n)))
  return { ...h, segs: new Float32Array(b.slice(4 + n)) }
}
export function inkColor(hex: string, white: boolean): [number, number, number] {
  const c = new T.Color(hex), l = 0.3 * c.r + 0.59 * c.g + 0.11 * c.b, hsl = { h: 0, s: 0, l: 0 }; c.getHSL(hsl)
  if (white) { if (hsl.s < 0.15) c.setHSL(0, 0, Math.min(0.32, 1 - hsl.l)); else c.setHSL(hsl.h, hsl.s * 0.85, Math.min(hsl.l, 0.34)) }
  else if (l < 0.09) { if (hsl.s < 0.2) c.set(0xd7dadb); else c.setHSL(hsl.h, hsl.s, Math.max(hsl.l, 0.62)) }
  return [c.r, c.g, c.b]
}
/** 도면 글자를 투명 그림으로 그린다 */
function textLayer(g: SheetGeo, white: boolean, max: number) {
  const s = Math.min(max / g.w, max / g.h, 0.16), c = document.createElement('canvas'); c.width = Math.max(4, Math.ceil(g.w * s)); c.height = Math.max(4, Math.ceil(g.h * s)); const x = c.getContext('2d')!
  for (const [sty, pts] of g.fills) { const q = inkColor(g.styles[sty]?.[1] || '#fff', white); x.fillStyle = `rgba(${q.map((v) => Math.round(Math.pow(v, 1 / 2.2) * 255)).join(',')},.8)`; x.beginPath(); for (let i = 0; i < pts.length; i += 2) x[i ? 'lineTo' : 'moveTo'](pts[i] * s, c.height - pts[i + 1] * s); x.fill() }
  x.textBaseline = 'alphabetic'
  for (const [t, px, py, h, a, w, sty] of g.texts) {
    const f = h * s; if (f < 2.6) continue
    const q = inkColor(g.styles[sty]?.[1] || '#fff', white); x.fillStyle = `rgb(${q.map((v) => Math.round(Math.pow(v, 1 / 2.2) * 255)).join(',')})`
    x.save(); x.translate(px * s, c.height - py * s); x.rotate(-a); x.font = `500 ${f * 1.28}px "Pretendard Variable",sans-serif`; const m = x.measureText(t).width; if (w > 0 && m > 0) x.scale(Math.max(0.55, Math.min(1.25, (w * s) / m)), 1); x.fillText(t, 0, 0); x.restore()
  }
  return c
}
export interface SheetMesh { group: T.Group; id: string; paper: T.Mesh; flying: boolean; setPaper(white: boolean): void; setOpacity(o: number): void; showPaper(on: boolean): void; dispose(): void }
export function buildSheet(id: string, g: SheetGeo, fv: FloorView, off: { dx: number; dy: number }, white0: boolean, img: HTMLImageElement | null, mobile: boolean): SheetMesh {
  const group = new T.Group(), W = (x: number, y: number) => fv.w(x + off.dx, y + off.dy), yi = 0.012, yo = -SLAB + 0.004, O = fv.floor.outline
  const n = g.segs.length / 4, inside = new Uint8Array(n)
  const bb = O.map((o) => { let a = 1e12, b = 1e12, c = -1e12, d = -1e12; for (const p of o) { a = Math.min(a, p[0]); b = Math.min(b, p[1]); c = Math.max(c, p[0]); d = Math.max(d, p[1]) } return [a, b, c, d] })
  let ni = 0
  for (let i = 0; i < n; i++) { const mx = (g.segs[i * 4] + g.segs[i * 4 + 2]) / 2 + off.dx, my = (g.segs[i * 4 + 1] + g.segs[i * 4 + 3]) / 2 + off.dy; if (O.some((o, k) => mx > bb[k][0] && mx < bb[k][2] && my > bb[k][1] && my < bb[k][3] && inPoly(mx, my, o))) { inside[i] = 1; ni++ } }
  const styOf = new Uint16Array(n); for (const [s, o, c] of g.chunks) styOf.fill(s, o, o + c)
  const mk = (which: 0 | 1, count: number) => {
    const P = new Float32Array(count * 6), C = new Float32Array(count * 6), S = new Uint16Array(count); let k = 0
    for (let i = 0; i < n; i++) if (inside[i] === which) { const a = W(g.segs[i * 4], g.segs[i * 4 + 1]), b = W(g.segs[i * 4 + 2], g.segs[i * 4 + 3]), y = which ? yi : yo; P.set([a[0], y, a[1], b[0], y, b[1]], k * 6); S[k++] = styOf[i] }
    const geo = new T.BufferGeometry(); geo.setAttribute('position', new T.BufferAttribute(P, 3)); geo.setAttribute('color', new T.BufferAttribute(C, 3))
    const l = new T.LineSegments(geo, new T.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false })); l.renderOrder = 3; group.add(l)
    return { l, S, C }
  }
  const sets = [mk(0, n - ni), mk(1, ni)]
  const A = W(0, 0), Bq = W(g.w, g.h), pw = Bq[0] - A[0], ph = A[1] - Bq[1], cx = (A[0] + Bq[0]) / 2, cz = (A[1] + Bq[1]) / 2
  const paper = new T.Mesh(new T.PlaneGeometry(pw, ph).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ color: 0x1b1f24, roughness: 1, transparent: true, envMapIntensity: 0 })); paper.position.set(cx, yo - 0.006, cz); paper.receiveShadow = true; group.add(paper)
  const tm = new T.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }), low = new T.Mesh(new T.PlaneGeometry(pw, ph).rotateX(-Math.PI / 2), tm); low.position.set(cx, yo + 0.001, cz); low.renderOrder = 4; group.add(low)
  const up: T.Mesh[] = []
  for (const o of O) { const s = new T.ShapeGeometry(new T.Shape(o.slice(0, -1).map((p) => { const q = fv.w(p[0], p[1]); return new T.Vector2(q[0], -q[1]) }))); const p = s.attributes.position, uv = s.attributes.uv as T.BufferAttribute; for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - A[0]) / pw, (p.getY(i) + A[1]) / ph); s.rotateX(-Math.PI / 2); const m = new T.Mesh(s, tm); m.position.y = yi + 0.001; m.renderOrder = 4; group.add(m); up.push(m) }
  let im: T.Texture | null = null
  if (img && g.image) { im = new T.Texture(img); im.colorSpace = T.SRGBColorSpace; im.needsUpdate = true; const q0 = W(g.image.x0, g.image.y0), q1 = W(g.image.x1, g.image.y1), m = new T.Mesh(new T.PlaneGeometry(q1[0] - q0[0], q0[1] - q1[1]).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ map: im, transparent: true, depthWrite: false, toneMapped: false, blending: T.MultiplyBlending, premultipliedAlpha: true })); m.position.set((q0[0] + q1[0]) / 2, yi, (q0[1] + q1[1]) / 2); m.renderOrder = 3; group.add(m) }
  let tex: T.CanvasTexture | null = null
  const self: SheetMesh = {
    group, id, paper, flying: false,
    setPaper(white) {
      const pal = g.styles.map((s) => inkColor(s[1], white))
      for (const s of sets) { for (let i = 0; i < s.S.length; i++) { const c = pal[s.S[i]] || [1, 1, 1]; s.C.set([c[0], c[1], c[2], c[0], c[1], c[2]], i * 6) } (s.l.geometry.attributes.color as T.BufferAttribute).needsUpdate = true }
      tex?.dispose(); tex = new T.CanvasTexture(textLayer(g, white, mobile ? 2048 : 4096)); tex.colorSpace = T.SRGBColorSpace; tex.anisotropy = 8; tm.map = tex; tm.needsUpdate = true
      ;(paper.material as T.MeshStandardMaterial).color.set(white || img ? 0xf3f3ef : 0x1b1f24)
    },
    setOpacity(o) { for (const s of sets) (s.l.material as T.LineBasicMaterial).opacity = o; tm.opacity = o },
    showPaper(on) { paper.visible = on; low.visible = on; sets[0].l.visible = on },
    dispose() { group.traverse((o: any) => { o.geometry?.dispose(); o.material?.dispose?.() }); tex?.dispose(); im?.dispose() },
  }
  self.setPaper(white0); return self
}
