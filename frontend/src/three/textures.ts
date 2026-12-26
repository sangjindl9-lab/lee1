import * as T from 'three'

/** 재질용 무늬를 코드로 만든다(외부 이미지 없음 → 오프라인에서도 같은 화면) */
const cache = new Map<string, T.Texture>()
function rng(seed: number) { let s = seed >>> 0; return () => ((s = Math.imul(s ^ (s >>> 15), 2246822519) ^ Math.imul(s ^ (s >>> 13), 3266489917)), ((s ^= s >>> 16) >>> 0) / 4294967296) }
function mulberry(a: number) { return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
void rng

/** 이음매 없는 값 노이즈 */
function noise(n: number, cell: number, seed: number) {
  const r = mulberry(seed), g = Math.max(2, Math.round(n / cell)), v = new Float32Array(g * g).map(() => r()), out = new Float32Array(n * n)
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const fx = (x / n) * g, fy = (y / n) * g, x0 = fx | 0, y0 = fy | 0, u = fx - x0, w = fy - y0, a = u * u * (3 - 2 * u), b = w * w * (3 - 2 * w)
    const p = (i: number, j: number) => v[(j % g) * g + (i % g)]
    out[y * n + x] = (p(x0, y0) * (1 - a) + p(x0 + 1, y0) * a) * (1 - b) + (p(x0, y0 + 1) * (1 - a) + p(x0 + 1, y0 + 1) * a) * b
  }
  return out
}
function fbm(n: number, cell: number, seed: number, oct = 4) { const o = new Float32Array(n * n); let amp = 0.5, tot = 0; for (let i = 0; i < oct; i++) { const k = noise(n, Math.max(2, cell / 2 ** i), seed + i * 17); for (let j = 0; j < o.length; j++) o[j] += k[j] * amp; tot += amp; amp *= 0.5 } for (let j = 0; j < o.length; j++) o[j] /= tot; return o }

function canvas(n: number, fn: (d: Uint8ClampedArray, n: number) => void) { const c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d')!, im = x.createImageData(n, n); fn(im.data, n); x.putImageData(im, 0, 0); return c }
function tex(c: HTMLCanvasElement, srgb: boolean, rep = 1) { const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 8; if (srgb) t.colorSpace = T.SRGBColorSpace; return t }
function normal(h: Float32Array, n: number, k: number) {
  return canvas(n, (d) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const g = (i: number, j: number) => h[((j + n) % n) * n + ((i + n) % n)], dx = (g(x - 1, y) - g(x + 1, y)) * k, dy = (g(x, y - 1) - g(x, y + 1)) * k, l = 1 / Math.hypot(dx, dy, 1), i = (y * n + x) * 4; d[i] = (dx * l * 0.5 + 0.5) * 255; d[i + 1] = (-dy * l * 0.5 + 0.5) * 255; d[i + 2] = (l * 0.5 + 0.5) * 255; d[i + 3] = 255 } })
}
export interface Mat { map?: T.Texture; normalMap?: T.Texture; roughnessMap?: T.Texture; ns?: number; size: number; rough: number; color: number }
const mats = new Map<string, Mat>()

/** size = 무늬 한 장이 덮는 실제 크기(m) */
export function surface(kind: string): Mat {
  const hit = mats.get(kind); if (hit) return hit
  let m: Mat
  const N = 512
  if (kind === 'paint') { const h = fbm(N, 10, 3, 3); m = { normalMap: tex(normal(h, N, 1.1), false), ns: 0.32, size: 0.9, rough: 0.88, color: 0xd6d3cb } }
  else if (kind === 'concrete') {
    const a = fbm(N, 170, 5, 6), b = noise(N, 3, 9), h = fbm(N, 8, 21, 2)
    m = { map: tex(canvas(N, (d) => { for (let i = 0; i < N * N; i++) { const v = 158 + (a[i] - 0.5) * 58 + (b[i] - 0.5) * 15; d[i * 4] = v; d[i * 4 + 1] = v * 0.992; d[i * 4 + 2] = v * 0.97; d[i * 4 + 3] = 255 } }), true), normalMap: tex(normal(h, N, 1.5), false), ns: 0.4, size: 2.4, rough: 0.92, color: 0xffffff }
  } else if (kind === 'panel') {   // 외벽: 화강석 뿜칠 느낌 + 가로 줄눈
    const a = noise(N, 2, 5), b = fbm(N, 90, 8, 4), H = new Float32Array(N * N)
    m = { map: tex(canvas(N, (d) => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, j = y % 256 < 4 || (x + (y >= 256 ? 256 : 0)) % 512 < 4; H[i] = j ? 0 : 1; const v = j ? 128 : 206 + (a[i] - 0.5) * 32 + (b[i] - 0.5) * 18; d[i * 4] = v; d[i * 4 + 1] = v * 0.985; d[i * 4 + 2] = v * 0.955; d[i * 4 + 3] = 255 } }), true), size: 1.8, rough: 0.88, color: 0xffffff }
    m.normalMap = tex(normal(H, N, 1.6), false); m.ns = 0.5
  } else if (kind === 'deco') {    // 데코타일(나무결)
    const M = 1024, g = noise(M, 5, 31), w = fbm(M, 260, 12, 4), r = mulberry(77), planks = 8, ph = M / planks, H = new Float32Array(M * M), off = Array.from({ length: planks }, () => (r() * M) | 0), tone = Array.from({ length: planks * 2 }, () => 0.93 + r() * 0.12)
    m = { map: tex(canvas(M, (d) => { for (let y = 0; y < M; y++) { const k = (y / ph) | 0; for (let x = 0; x < M; x++) { const i = y * M + x, xx = (x + off[k]) % M, seam = y % ph < 1.6 || xx < 1.6, gr = g[(((y * 5) | 0) % M) * M + (((xx * 0.16) | 0) % M)], big = w[(((y * 1.7) | 0) % M) * M + (((xx * 0.4 + k * 131) | 0) % M)], t = tone[k * 2 + (xx > M / 2 ? 1 : 0)] * (0.86 + gr * 0.14 + (big - 0.5) * 0.34) * (seam ? 0.62 : 1); H[i] = seam ? 0 : 0.8 + gr * 0.2; d[i * 4] = 184 * t; d[i * 4 + 1] = 154 * t; d[i * 4 + 2] = 121 * t; d[i * 4 + 3] = 255 } } }), true), size: 1.45, rough: 0.46, color: 0xffffff }
    m.normalMap = tex(normal(H, M, 0.9), false); m.ns = 0.35
  } else if (kind === 'tile' || kind === 'bath') {
    const q = kind === 'tile' ? 1 : 3, a = fbm(N, 120, 41, 5), b = noise(N, 2, 3), H = new Float32Array(N * N), ph = N / q
    m = { map: tex(canvas(N, (d) => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, j = x % ph < (kind === 'tile' ? 2.4 : 4) || y % ph < (kind === 'tile' ? 2.4 : 4); H[i] = j ? 0 : 1; const v = j ? 142 : (kind === 'tile' ? 196 + (a[i] - 0.5) * 46 + (b[i] - 0.5) * 12 : 200 + (a[i] - 0.5) * 16); d[i * 4] = v; d[i * 4 + 1] = v * (kind === 'tile' ? 0.985 : 1); d[i * 4 + 2] = v * (kind === 'tile' ? 0.955 : 0.99); d[i * 4 + 3] = 255 } }), true), size: kind === 'tile' ? 0.6 : 0.9, rough: kind === 'tile' ? 0.24 : 0.34, color: 0xffffff }
    m.normalMap = tex(normal(H, N, 1.2), false); m.ns = 0.4
  } else if (kind === 'epoxy') { const a = fbm(N, 200, 61, 4); m = { map: tex(canvas(N, (d) => { for (let i = 0; i < N * N; i++) { const v = 1 + (a[i] - 0.5) * 0.12; d[i * 4] = 134 * v; d[i * 4 + 1] = 150 * v; d[i * 4 + 2] = 142 * v; d[i * 4 + 3] = 255 } }), true), size: 3, rough: 0.3, color: 0xffffff } }
  else if (kind === 'ceil') {      // 600x600 텍스 + T-bar
    const r = mulberry(5), H = new Float32Array(N * N).fill(1), c = canvas(N, (d) => { for (let i = 0; i < N * N; i++) { const y = (i / N) | 0, x = i % N, bar = x < 10 || y < 10, edge = x < 14 || y < 14 || x > N - 4 || y > N - 4; const v = bar ? 246 : edge ? 205 : 234 + ((i * 7919) % 5); H[i] = bar ? 1 : 0.55; d[i * 4] = v; d[i * 4 + 1] = v; d[i * 4 + 2] = v - 2; d[i * 4 + 3] = 255 } })
    const x = c.getContext('2d')!; for (let i = 0; i < 1500; i++) { const a = 16 + r() * (N - 26), b = 16 + r() * (N - 26), s = 0.7 + r() * 1.7; x.fillStyle = `rgba(120,118,112,${0.25 + r() * 0.35})`; x.beginPath(); x.ellipse(a, b, s, s * (0.6 + r()), r() * 3, 0, 7); x.fill() }
    m = { map: tex(c, true), size: 0.6, rough: 0.95, color: 0xffffff }
  } else if (kind === 'wood') {
    const g = noise(N, 4, 71), w = fbm(N, 180, 13, 4)
    m = { map: tex(canvas(N, (d) => { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = y * N + x, t = 0.88 + g[((x * 4) % N) + (((y * 0.12) | 0) % N) * N] * 0.14 + (w[((x * 2) % N) + (((y * 0.3) | 0) % N) * N] - 0.5) * 0.3; d[i * 4] = 163 * t; d[i * 4 + 1] = 124 * t; d[i * 4 + 2] = 86 * t; d[i * 4 + 3] = 255 } }), true), size: 1.1, rough: 0.55, color: 0xffffff }
  } else m = { size: 1, rough: 0.8, color: 0xffffff }
  mats.set(kind, m)
  return m
}

export function floorKind(name: string | null) {
  const s = name || ''
  if (/화장실|샤워|욕실|세면|TOIL|BATH/i.test(s)) return 'bath'
  if (/전기실|기계실|통신실|MDF|EPS|TPS|창고|주차|차고|서버|발전|UPS|GARAGE|UTIL/i.test(s)) return 'epoxy'
  if (/로비|복도|홀|현관|계단|전실|식당|주방|탕비|HALL|LOBBY|ENTRY|KITCHEN/i.test(s)) return 'tile'
  return s ? 'deco' : 'tile'
}

/** 글자·그림 판(유도등, 명판 등) */
export function label(key: string, w: number, h: number, draw: (x: CanvasRenderingContext2D, w: number, h: number) => void): T.Texture {
  const k = 'L:' + key; const t0 = cache.get(k); if (t0) return t0
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')!, w, h)
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; cache.set(k, t); return t
}
