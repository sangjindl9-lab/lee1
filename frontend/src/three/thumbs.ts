import * as T from 'three'
import { build, deviceMaterial } from './devices'
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js'

/** 목록·선택창에 쓰는 기구 사진: 실제 3D 모델을 작은 화면에 찍어 둔다 */
let r: T.WebGLRenderer | null = null, env: T.Texture | null = null, wait: Promise<void> | null = null
const cache = new Map<string, string>(), queue: { k: string; type: string; p: any; mount: string; cb: (u: string) => void }[] = []; let busy = false
function init() { return (wait ||= (async () => { const c = document.createElement('canvas'); r = new T.WebGLRenderer({ canvas: c, antialias: true, alpha: true, preserveDrawingBuffer: true }); r.setSize(168, 168, false); r.toneMapping = T.NeutralToneMapping; r.shadowMap.enabled = true; try { const t = await new EXRLoader().loadAsync((await import('@pmndrs/assets/hdri/apartment.exr.js')).default); t.mapping = T.EquirectangularReflectionMapping; env = new T.PMREMGenerator(r).fromEquirectangular(t).texture } catch { env = null } })()) }
const mats = new Map<string, T.Material>()
function shoot(type: string, p: any, mount: string) {
  const d: any = { type, p: p || {}, mount, name: '', tag: /panel|switchboard|mcc/.test(type) ? 'LP-1' : /rack/.test(type) ? 'RACK' : /terminal|df$/.test(type) ? 'TB-1' : '', no: '', spec: '36U', z: /pole|flood/.test(type) ? 3000 : 300, n: [0, 1] }, m = build(d), s = new T.Scene(), g = new T.Group()
  for (const [k, geo] of m.parts) { let M = mats.get(k); if (!M) { M = deviceMaterial(k); M.side = T.DoubleSide; mats.set(k, M) } const q = new T.Mesh(geo, M); q.castShadow = k !== 'T:shade'; q.receiveShadow = true; g.add(q) }
  for (const R of m.rockers || []) { const q = new T.Mesh(new T.BoxGeometry(R.w, R.h, 0.006), mats.get('W') || new T.MeshStandardMaterial({ color: 0xf3f2ee, roughness: 0.38 })); q.position.set(R.x, R.y, R.z); q.rotation.x = 0.07; q.castShadow = true; g.add(q) }
  s.add(g); s.environment = env; s.environmentIntensity = 0.6; if (!env) s.add(new T.HemisphereLight(0xffffff, 0x888888, 2)); const C = m.box.getCenter(new T.Vector3()), S = m.box.getSize(new T.Vector3()).length(), ce = mount === 'ceiling', L = new T.DirectionalLight(0xffffff, 2); L.castShadow = true; L.shadow.mapSize.setScalar(512); L.shadow.bias = -0.001; L.position.copy(C).add(new T.Vector3(-1, ce ? -1.1 : 1.5, 1.6).multiplyScalar(S * 2)); L.target.position.copy(C); Object.assign(L.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 0.001, far: S * 6 }); s.add(L, L.target)
  const cam = new T.PerspectiveCamera(26, 1, S * 0.02, S * 30); cam.position.copy(C).add(new T.Vector3(0.7, ce ? -0.85 : 0.5, 1.6).normalize().multiplyScalar(S * 2.28)); cam.lookAt(C); r!.render(s, cam); return r!.domElement.toDataURL('image/png')
}
export function thumb(type: string, p: any, mount: string, cb: (u: string) => void): string | null {
  const k = type + JSON.stringify(p || {}) + mount, h = cache.get(k); if (h) return h; queue.push({ k, type, p, mount, cb }); run(); return null
}
async function run() { if (busy) return; busy = true; await init(); while (queue.length) { const t0 = performance.now(); while (queue.length && performance.now() - t0 < 14) { const q = queue.shift()!; let u = cache.get(q.k); if (!u) { try { u = shoot(q.type, q.p, q.mount) } catch { u = '' } cache.set(q.k, u) } q.cb(u) } await new Promise((f) => setTimeout(f, 8)) } busy = false }
