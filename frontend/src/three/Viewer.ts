import * as T from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { SMAAPass } from 'three/examples/jsm/postprocessing/SMAAPass.js'
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js'
import { LineSegments2 } from 'three/examples/jsm/lines/LineSegments2.js'
import { LineSegmentsGeometry } from 'three/examples/jsm/lines/LineSegmentsGeometry.js'
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js'
import { N8AOPass } from 'n8ao'
import type { Circuit, Device, Model, P2, Route, SheetGeo } from '../types'
import { buildFloor, inPoly, SLAB, type FloorView } from './building'
import { G, lit } from './lit'
import { LightMap, visibility, type Lamp } from './light'
import { deviceMaterial, isClear, isGlow, modelKey, modelOf, rockerGeo, type Model as DevModel } from './devices'
import { buildSheet, type SheetMesh } from './sheet'

export interface ViewOpts { floor: number | 0; explode: number; wall: number; walls: boolean; openings: boolean; ceiling: boolean; show: 'all' | 'arch' | 'elec' | 'comm'; only: '' | 'device' | 'conduit' | 'wire'; conduit: boolean; sheet: boolean; sheetOp: number; paper: 'dark' | 'white'; night: boolean; emergency: boolean; big: boolean; cut: number; cutX: number; cutZ: number; names: boolean }
export const DEF: ViewOpts = { floor: 0, explode: 0.55, wall: 1, walls: true, openings: true, ceiling: true, show: 'all', only: '', conduit: false, sheet: true, sheetOp: 0.85, paper: 'dark', night: false, emergency: false, big: true, cut: 0, cutX: 0, cutZ: 0, names: true }
export interface DimLine { a: [number, number, number]; b: [number, number, number]; text: string; weak?: boolean }
export interface Cam { id: string; h: number; v: number; range: number; tilt: number; pan: number; z: number; assumed: boolean }
type Cat = 0 | 1 | 2
interface Inst { dev: Device; fi: number; meshes: T.InstancedMesh[]; idx: number; fx: T.InstancedBufferAttribute; pos: T.Vector3; nrm: T.Vector3; quat: T.Quaternion; model: DevModel; cat: Cat }
interface FV extends FloorView { lm: LightMap; pops: { value: number }[]; circ: Map<string, { mesh: T.Mesh; c: Circuit; wire?: T.Group; home?: T.Mesh }>; rock?: T.InstancedMesh; rockIdx: Map<string, number>; rockM: T.Matrix4[]; lamps: Lamp[]; base: number; sheets: Map<string, SheetMesh>; roomLbl: Lbl[] }
interface Lbl { el: HTMLElement; p: T.Vector3; f: number; show: boolean; kind: string }
export interface Cb { spot(floor: number, x: number, y: number): void; pick(id: string | null, ev: { x: number; y: number }): void; circuit(id: string): void; rocker(dev: string, gang: number): void; room(id: string | null): void; measure(r: Measure | null, n: number): void; time(t: number, stage: number, playing: boolean): void; walk(on: boolean): void; hover(id: string | null, x: number, y: number): void; floor(id: number): void; ready(): void; cam(id: string): void }
export interface Measure { a: T.Vector3; b: T.Vector3; d: number; h: number; v: number; snap: [string, string] }
const CAT: Record<string, Cat> = {}; for (const t of 'panel switchboard mcc breaker meter fdf mdf idf terminal bc_terminal tv_box rack access_ctrl nvr amp poe_switch net_switch media_conv fire_panel cctv_box'.split(' ')) CAT[t] = 0
for (const t of 'led_panel led_bar downlight surface_light sensor_light pendant wall_light emergency_light exit_sign floodlight pole_light cctv_dome cctv_bullet cctv_ptz cctv_pole ap speaker_ceiling speaker_wall speaker_column smoke heat siren fan'.split(' ')) CAT[t] = 2
export const PIPE: Record<string, number> = { 전등: 0xc46a22, 전열: 0x3f6d9e, 통신: 0x3f8f64, CCTV: 0x7d63ad }
export const pipeKind = (c: Circuit, sheetType = '') => (/CCTV/.test(sheetType) ? 'CCTV' : c.disc === '통신' ? '통신' : c.level === 'floor' || /전열|동력/.test(sheetType) ? '전열' : '전등')
const ease = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t)), clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)), HP = Math.PI / 2
const STAGES = ['원본 CAD 도면', '도면을 기울여 보기', '벽·기둥 세우기', '문·창 만들기', '천장·구조체', '분전반·단자함', '배관 경로', '전선 경로', '스위치·콘센트', '조명·CCTV', '다음 층 도면 이동', '다음 층 만들기', '완성']
const DUR = [1.8, 2.2, 3.2, 1.5, 1.6, 1.3, 2.2, 1.5, 1.6, 1.8]
export { STAGES }

export class Viewer {
  r: T.WebGLRenderer; scene = new T.Scene(); cam: T.PerspectiveCamera; ctl: OrbitControls; fl: FV[] = []; M!: Model; opt: ViewOpts = { ...DEF }; insts = new Map<string, Inst>()
  root = new T.Group(); sun = new T.DirectionalLight(0xfff3e2, 2.6); hemi = new T.HemisphereLight(0xe8eef2, 0x4a4640, 0.35); ground: T.Mesh; env: Record<string, T.Texture> = {}
  comp?: EffectComposer; ao?: any; bloom?: UnrealBloomPass; tier: number; frames = 2; raf = 0; dead = false; ro: ResizeObserver; clock = { t: 0, getDelta() { const n = performance.now(), d = (n - this.t) / 1000; this.t = n; return d } }
  over = new T.Group(); dimLines?: LineSegments2; selBox?: LineSegments2; dimLbl: Lbl[] = []; lbls: Lbl[] = []; sel: string | null = null; hi = new Set<string>(); hiC = new Set<string>(); on = new Set<string>(); rock = new Map<string, boolean>()
  walk = false; yaw = 0; pitch = 0; keys = new Set<string>(); joy = { x: 0, y: 0 }; wf = 0
  fly: null | { p0: T.Vector3; p1: T.Vector3; t0: T.Vector3; t1: T.Vector3; t: number; d: number; y0?: number; y1?: number } = null
  play = false; time = -1; total = 0; camUser = false; seg: { t0: number; d: number; stage: number; f: number }[] = []
  tool: '' | 'measure' = ''; mpts: { p: T.Vector3; s: string }[] = []; mGrp = new T.Group(); mLbl: Lbl[] = []; fovG = new T.Group(); ctr = new T.Vector3(); inside = 0; clips: T.Plane[] = []; geo = new Map<string, SheetGeo>(); curSheet = new Map<number, string>(); mobile: boolean; pt: any = null; slow = 0
  constructor(public canvas: HTMLCanvasElement, public ovl: HTMLElement, public cb: Cb) {
    this.mobile = matchMedia('(pointer:coarse)').matches || Math.min(innerWidth, innerHeight) < 560
    const q = new URLSearchParams(location.search).get('q'); this.tier = q ? +q : this.mobile ? 1 : 2
    this.r = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); this.r.shadowMap.enabled = true; this.r.shadowMap.type = T.PCFShadowMap; this.r.shadowMap.autoUpdate = false; this.r.toneMapping = T.NeutralToneMapping; this.r.localClippingEnabled = true
    this.cam = new T.PerspectiveCamera(42, 1, 0.05, 900); this.cam.position.set(20, 30, 30)
    this.ctl = new OrbitControls(this.cam, canvas); Object.assign(this.ctl, { enableDamping: true, dampingFactor: 0.09, rotateSpeed: 0.62, zoomToCursor: true, minDistance: 0.25, maxDistance: 400, screenSpacePanning: false, panSpeed: 0.9 }); this.ctl.touches = { ONE: T.TOUCH.ROTATE, TWO: T.TOUCH.DOLLY_PAN }
    this.ctl.addEventListener('change', () => this.inv(2)); this.ctl.addEventListener('start', () => { this.fly = null; if (this.time >= 0) this.camUser = true })
    this.ground = new T.Mesh(new T.CircleGeometry(600, 64).rotateX(-HP), new T.MeshStandardMaterial({ color: 0x2a2e31, roughness: 1, envMapIntensity: 0 })); this.ground.receiveShadow = true
    this.sun.castShadow = true; this.sun.shadow.mapSize.setScalar(this.tier > 1 ? 4096 : 2048); this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.03; this.sun.shadow.radius = 3.5
    this.scene.add(this.root, this.sun, this.sun.target, this.hemi, this.ground, this.over, this.fovG); this.over.add(this.mGrp); this.scene.background = new T.Color(0x24282b); this.scene.fog = new T.Fog(0x24282b, 90, 420)
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas.parentElement!); this.bind(); this.post(); this.resize(); this.loadEnv()
  }
  // ---------------------------------------------------------------- 환경
  async loadEnv() {
    const pm = new T.PMREMGenerator(this.r), get = async (k: string, m: Promise<any>) => { const t = await new EXRLoader().loadAsync((await m).default); t.mapping = T.EquirectangularReflectionMapping; if (this.dead) return; this.env[k] = pm.fromEquirectangular(t).texture; this.env[k + 'bg'] = t }
    await get('day', import('@pmndrs/assets/hdri/apartment.exr.js')); this.scene.environment = this.env.day; this.light(); this.inv(4)
    await get('out', import('@pmndrs/assets/hdri/park.exr.js')); await get('night', import('@pmndrs/assets/hdri/night.exr.js')); this.light(); this.inv(4)
  }
  post() {
    this.comp?.dispose(); this.comp = undefined; this.ao = undefined; this.bloom = undefined
    if (this.tier < 2) { this.r.toneMapping = T.NeutralToneMapping; return }
    const c = new EffectComposer(this.r, new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 0 }))
    this.ao = new N8AOPass(this.scene, this.cam, 4, 4); Object.assign(this.ao.configuration, { aoRadius: 1.1, distanceFalloff: 0.6, intensity: 2.6, aoSamples: 16, denoiseSamples: 8, denoiseRadius: 8, halfRes: false, gammaCorrection: false, color: new T.Color(0x0a0c10) }); c.addPass(this.ao)
    this.bloom = new UnrealBloomPass(new T.Vector2(4, 4), 0.13, 0.4, 1.5); this.bloom.enabled = false; c.addPass(this.bloom); c.addPass(new OutputPass()); c.addPass(new SMAAPass()); this.comp = c; void RenderPass
  }
  setTier(t: number) { if (t === this.tier) return; this.tier = t; this.post(); this.resize(); this.inv(4) }
  inset = 0
  /** 아래쪽 정보창에 가리는 만큼 화면 중심을 위로 올린다 */
  setInset(n: number) { if (Math.abs(n - this.inset) > 2) { this.inset = n; this.resize() } }
  resize() {
    const p = this.canvas.parentElement!, w = Math.max(2, p.clientWidth), h = Math.max(2, p.clientHeight), dpr = Math.min(devicePixelRatio || 1, this.tier > 2 ? 2 : this.tier > 1 ? 1.75 : 1.6)
    this.r.setPixelRatio(dpr); this.r.setSize(w, h, false); this.comp?.setPixelRatio(dpr); this.comp?.setSize(w, h); this.cam.aspect = w / h; this.cam.aspect = w / h; if (this.inset > 0) this.cam.setViewOffset(w, h, 0, this.inset / 2, w, h); else this.cam.clearViewOffset(); this.cam.fov = this.walk ? (w < h ? 74 : 62) : w < h ? 52 : 40; this.cam.updateProjectionMatrix(); G.uPix.value = (2 * Math.tan((this.cam.fov * Math.PI) / 360)) / h; this.inv(3)
  }
  inv(n = 1) { this.frames = Math.max(this.frames, n); if (!this.raf && !this.dead) this.raf = requestAnimationFrame(this.tick) }
  tick = () => {
    this.raf = 0; if (this.dead) return
    const dt = Math.min(0.05, this.clock.getDelta()); let live = false
    if (this.play) { this.seek(this.time + dt); live = true; if (this.time >= this.total) { this.play = false; this.cb.time(this.total, 12, false) } }
    if (this.fly) { const f = this.fly; f.t += dt / f.d; const k = ease(f.t); this.cam.position.lerpVectors(f.p0, f.p1, k); if (this.walk) { if (f.y1 !== undefined) this.yaw = f.y0! + (f.y1 - f.y0!) * k } else this.ctl.target.lerpVectors(f.t0, f.t1, k); if (f.t >= 1) this.fly = null; live = true }
    if (this.walk) live = this.step(dt) || live; else { const near = this.cam.position.distanceTo(this.ctl.target) < 7; this.ctl.maxPolarAngle = near ? 2.95 : 1.53; this.ctl.update() }
    if (live) this.frames = Math.max(this.frames, 2)
    if (this.frames > 0) { this.frames--; const t = performance.now(); this.draw(); this.perf(performance.now() - t, dt) }
    if (this.frames > 0 || live) this.raf = requestAnimationFrame(this.tick)
  }
  perfN = 0
  perf(_cpu: number, dt: number) { if (document.hidden) return; this.slow += dt > 0.045 ? 1 : -1.5; if (this.slow < 0) this.slow = 0; if (this.slow > 40 && this.tier > 0 && !new URLSearchParams(location.search).get('q')) { this.slow = 0; this.setTier(this.tier - 1) } }
  draw() { this.insideCheck(); if (this.comp) this.comp.render(); else this.r.render(this.scene, this.cam); this.place() }
  /** 카메라가 방 안(천장 아래)에 있으면 실내 조명으로 바꾼다 */
  insideCheck() {
    const p = this.cam.position; let k = 0
    for (const f of this.fl) if (f.group.visible) { const y = p.y - f.group.position.y; if (y > -0.05 && y < f.floor.ceil / 1000 && f.floor.outline.some((o) => inPoly(p.x * 1000 + this.c0[0], -p.z * 1000 + this.c0[1], o))) k = 1 }
    if (k !== this.inside) { this.inside = k; this.light() }
  }
  c0: P2 = [0, 0]
  light() {
    const n = this.opt.night, ins = this.inside, s = this.scene, bg = (c: number) => { s.background = new T.Color(c); s.fog = new T.Fog(c, Math.max(90, this.rad * 4), Math.max(420, this.rad * 12)) }
    s.environment = n && this.env.night ? this.env.night : this.env.day || null; s.environmentIntensity = n ? (ins ? 0.05 : 0.2) : ins ? 0.4 : 0.62
    this.sun.intensity = n ? 0.22 : ins ? 2.6 : 1.9; this.sun.color.set(n ? 0x9db8e0 : 0xfff6ea); this.hemi.intensity = n ? (ins ? 0.05 : 0.3) : ins ? 0.1 : 0.34; this.hemi.color.set(n ? 0x8fa6c8 : 0xe8eef2); this.hemi.groundColor.set(n ? 0x20242c : 0x4a4a48)
    ;(this.ground.material as T.MeshStandardMaterial).color.set(ins && !n ? 0x59635a : n ? 0x2a3038 : 0x30363c)
    if (ins && !n && this.env.outbg) { s.background = this.env.outbg; s.backgroundBlurriness = 0.12; s.backgroundIntensity = 1.15; s.fog = null } else bg(n ? 0x12161b : 0x272b2f)
    for (const f of this.fl) { f.u.uLI.value = n ? 2.1 : ins ? 1.4 : 0.45; f.ceiling.traverse((o: any) => { if (o.isMesh) o.castShadow = !!ins }) }
    if (this.bloom) this.bloom.enabled = n || !!ins; if (this.ao) this.ao.configuration.intensity = ins ? 2.1 : 2.6
    this.r.shadowMap.needsUpdate = true
  }
  // ---------------------------------------------------------------- 모델 올리기
  load(M: Model) {
    this.clear(); this.M = M
    let a = 1e12, b = 1e12, c = -1e12, d = -1e12; for (const f of M.floors) if (!f.out || M.floors.length === 1) for (const o of f.outline.length ? f.outline : f.walls.map((w) => w[0])) for (const p of o) { a = Math.min(a, p[0]); b = Math.min(b, p[1]); c = Math.max(c, p[0]); d = Math.max(d, p[1]) }
    if (a > c) { a = b = 0; c = d = 10000 } this.c0 = [(a + c) / 2, (b + d) / 2]; this.radB = Math.hypot(c - a, d - b) / 2000; this.spotM = null
    M.floors.forEach((f, i) => {
      const v = buildFloor(f, this.c0) as FV; v.pops = [{ value: 1 }, { value: 1 }, { value: 1 }]; v.circ = new Map(); v.rockIdx = new Map(); v.rockM = []; v.sheets = new Map(); v.lm = new LightMap(v); v.lamps = []; v.base = f.z / 1000; v.roomLbl = []
      for (const m of Object.values(v.mats)) m.envMapIntensity = 1
      this.fl.push(v); this.root.add(v.group); this.devices(v, i); this.pipes(v, i)
      for (const r of f.rooms) if (r.name) { const q = this.centroid(r.poly), w = v.w(q[0], q[1]); v.roomLbl.push(this.lbl('room', r.name, new T.Vector3(w[0], 0.02, w[1]), i)) }
      for (const x of v.devices.userData.tags || []) v.roomLbl.push(x)
    })
    const S = Math.max(8, this.rad * 1.25); Object.assign(this.sun.shadow.camera, { left: -S, right: S, top: S, bottom: -S, near: 1, far: 160 + S * 4 }); this.sun.shadow.camera.updateProjectionMatrix(); this.sun.position.set(-S * 0.75, S * 1.5 + 14, S * 0.62)
    this.ground.position.y = (this.fl[0]?.base || 0) - SLAB - 0.012
    this.timeline(); this.apply(this.opt); this.home(false); this.r.compile(this.scene, this.cam); this.inv(6)
  }
  centroid(p: P2[]): P2 { let A = 0, x = 0, y = 0; for (let i = 0; i + 1 < p.length; i++) { const k = p[i][0] * p[i + 1][1] - p[i + 1][0] * p[i][1]; A += k; x += (p[i][0] + p[i + 1][0]) * k; y += (p[i][1] + p[i + 1][1]) * k } const q: P2 = [x / (3 * A), y / (3 * A)]; return inPoly(q[0], q[1], p) ? q : [(p[0][0] + p[2][0]) / 2, (p[0][1] + p[2][1]) / 2] }
  devices(v: FV, fi: number) {
    v.devices.clear(); v.devices.userData.tags = []; const by = new Map<string, Device[]>(), H = (this.M.floors[fi].h / 1000)
    for (const d of this.M.devices) if (d.floor === v.floor.id && !d.deleted) { const k = modelKey(d); (by.get(k) || by.set(k, []).get(k)!).push(d) }
    const mats = new Map<string, T.Material>(), rocks: { m: T.Matrix4; key: string; pv: T.Vector3; sz: number; fx: number; sc: T.Vector3 }[] = []; v.lamps = []
    const mat = (k: string, c: Cat) => { const q = c + k; let m = mats.get(q); if (!m) { const b = deviceMaterial(k); b.side = T.DoubleSide; mats.set(q, (m = lit(b, { ...v.u, uPop: v.pops[c] }, { dev: true, glow: isGlow(k) }))) } return m }
    let ex = this.lbls.filter((l) => l.kind === 'tag' && l.f === fi); ex.forEach((l) => l.el.remove()); this.lbls = this.lbls.filter((l) => !ex.includes(l))
    for (const L of by.values()) {
      const mo = modelOf(L[0]), cat = (CAT[L[0].type] ?? 1) as Cat, n = L.length, sz = Math.max(mo.size.x, mo.size.y * (L[0].mount === 'ceiling' ? 0.3 : 1), mo.size.z), fx = new T.InstancedBufferAttribute(new Float32Array(n * 4), 4), pv = new T.InstancedBufferAttribute(new Float32Array(n * 4), 4), ms: T.InstancedMesh[] = []
      for (const [k, g] of mo.parts) { const q = new T.BufferGeometry(); q.setAttribute('position', g.attributes.position); q.setAttribute('normal', g.attributes.normal); q.setAttribute('uv', g.attributes.uv); q.setAttribute('aFx', fx); q.setAttribute('aPv', pv); const im = new T.InstancedMesh(q, mat(k, cat), n); im.frustumCulled = false; im.castShadow = !isClear(k) && (cat === 0 || sz > 0.5) && L[0].mount !== 'ceiling'; im.receiveShadow = true; im.renderOrder = isClear(k) ? 2 : 0; im.userData.mat = k; ms.push(im); v.devices.add(im) }
      L.forEach((d, i) => {
        const w = v.w(d.x, d.y), p = new T.Vector3(w[0], 0, w[1]); let ry = d.rot || 0, y = 0; const nx = d.n ? d.n[0] : 0, nz = d.n ? -d.n[1] : 0
        if (d.n) ry = Math.atan2(nx, nz)
        const z = d.z / 1000, hh = mo.size.y / 2
        if (d.mount === 'wall') y = /상단/.test(d.zref) ? z - hh : /하단/.test(d.zref) ? z + hh : z; else if (d.mount === 'ceiling') y = z; else if (d.mount === 'door') y = z > 1.6 ? z : 2.07; else y = 0
        if (d.mount === 'ceiling' && y > H - SLAB) y = H - SLAB - 0.02
        p.y = Math.max(0, y); if (!d.n && /floorstand|rack/.test(d.mount)) p.add(new T.Vector3(0, 0, -mo.size.z / 2).applyAxisAngle(new T.Vector3(0, 1, 0), ry))
        const Q = new T.Quaternion().setFromEuler(new T.Euler(0, ry, 0)), m = new T.Matrix4().compose(p, Q, new T.Vector3(1, 1, 1)), dl = ((w[0] * 7.3 + w[1] * 3.1) % 1 + 1) % 1; ms.forEach((q) => q.setMatrixAt(i, m)); fx.setXYZW(i, this.on.has(d.id) ? 1 : 0.04, 0, 0, dl); pv.setXYZW(i, 0, 0, 0, sz)
        const I: Inst = { dev: d, fi, meshes: ms, idx: i, fx, pos: p.clone(), nrm: d.n ? new T.Vector3(nx, 0, nz) : new T.Vector3(0, d.mount === 'ceiling' ? -1 : 1, 0), quat: Q, model: mo, cat }; this.insts.set(d.id, I)
        if (mo.lamp && d.status !== '철거') v.lamps.push({ id: d.id, x: p.x + nx * 0.35, z: p.z + nz * 0.35, r: mo.lamp.r, k: mo.lamp.k * clamp((d.p?.watt || 0) > 0 ? Math.sqrt(d.p.watt / ({ led_panel: 40, led_bar: 40, downlight: 15, sensor_light: 15, surface_light: 25, pendant: 25 } as any)[d.type] || 1) : 1, 0.7, 1.35), h: Math.max(1.5, p.y + mo.lamp.y) })
        mo.rockers?.forEach((r, g) => { const L2 = new T.Matrix4().makeTranslation(r.x, r.y, r.z), W = m.clone().multiply(L2); rocks.push({ m: W, key: d.id + ':' + (g + 1), pv: new T.Vector3(-r.x, -r.y, -r.z), sz, fx: dl, sc: new T.Vector3(r.w, r.h, 1) }) })
        if (cat === 0 && (d.tag || /panel|rack|terminal/.test(d.type))) v.devices.userData.tags.push(this.lbl('tag', d.tag || d.no, p.clone().add(new T.Vector3(nx * 0.1, hh + (d.mount === 'wall' ? 0.16 : hh + 0.2), nz * 0.1)), fi))
      })
    }
    if (rocks.length) {
      const g = rockerGeo().clone(), n = rocks.length, fx = new T.InstancedBufferAttribute(new Float32Array(n * 4), 4), pv = new T.InstancedBufferAttribute(new Float32Array(n * 4), 4); g.setAttribute('aFx', fx); g.setAttribute('aPv', pv); const im = new T.InstancedMesh(g, mat('W', 1), n); im.frustumCulled = false; v.rock = im; v.rockIdx.clear(); v.rockM = []
      rocks.forEach((r, i) => { v.rockIdx.set(r.key, i); v.rockM.push(r.m.clone()); im.userData.sc = im.userData.sc || []; im.userData.sc.push(r.sc); fx.setXYZW(i, 1, 0, 0, r.fx); pv.setXYZW(i, r.pv.x / r.sc.x, r.pv.y / r.sc.y, r.pv.z, r.sz); this.rocker(v, i, this.rock.get(r.key) || false) }); v.devices.add(im)
    } else v.rock = undefined
    this.fx()
  }
  rocker(v: FV, i: number, on: boolean) { const m = v.rockM[i].clone().multiply(new T.Matrix4().makeRotationX(on ? 0.075 : -0.075)).scale(v.rock!.userData.sc[i]); v.rock!.setMatrixAt(i, m); v.rock!.instanceMatrix.needsUpdate = true }
  /** 배관: 도면 연결선을 따라 관 모양으로. 벽부 기구로는 수직으로 내려간다 */
  path3(v: FV, r: Route): T.Vector3[] {
    const z = r.z / 1000, pts = r.pts.map((p) => { const w = v.w(p[0], p[1]); return new T.Vector3(w[0], z, w[1]) }), end = (id: string | null, at: T.Vector3) => { const d = id && this.insts.get(id); if (!d) return null; const y = d.dev.mount === 'ceiling' ? d.pos.y : d.pos.y; if (Math.abs(y - z) < 0.06) return null; const o = d.dev.mount === 'wall' ? -0.035 : 0; const q = new T.Vector3(d.pos.x + d.nrm.x * o, y, d.pos.z + (d.dev.mount === 'wall' ? d.nrm.z * o : 0)); return Math.hypot(q.x - at.x, q.z - at.z) < 0.9 ? [new T.Vector3(q.x, z, q.z), q] : null }
    const A = end(r.from, pts[0]), Bq = end(r.to, pts[pts.length - 1]); if (A) pts.unshift(A[1], A[0]); if (Bq) pts.push(Bq[0], Bq[1])
    return pts.filter((p, i) => !i || p.distanceTo(pts[i - 1]) > 0.004)
  }
  tube(list: T.Vector3[][], R: number, off: [number, number] = [0, 0], N = 8) {
    const P: number[] = [], Nn: number[] = [], U: number[] = []
    for (const pts of list) {
      if (pts.length < 2) continue
      // 모서리를 둥글게(곡률반경 확보)
      const q: T.Vector3[] = [pts[0]]; for (let i = 1; i + 1 < pts.length; i++) { const a = pts[i - 1], b = pts[i], c = pts[i + 1], u = b.clone().sub(a), w = c.clone().sub(b), lu = u.length(), lw = w.length(); if (u.angleTo(w) > 0.5) { const k = Math.min(0.14, lu * 0.45, lw * 0.45), s = b.clone().addScaledVector(u, -k / lu), e = b.clone().addScaledVector(w, k / lw); for (let j = 0; j <= 4; j++) { const t = j / 4; q.push(s.clone().multiplyScalar((1 - t) ** 2).addScaledVector(b, 2 * t * (1 - t)).addScaledVector(e, t * t)) } } else q.push(b) } q.push(pts[pts.length - 1])
      let nrm = new T.Vector3(), prev: T.Vector3[] | null = null, pn: T.Vector3[] = []
      for (let i = 0; i < q.length; i++) {
        const t = (i + 1 < q.length ? q[i + 1] : q[i]).clone().sub(i ? q[i - 1] : q[i]).normalize(); if (!i) { nrm.set(Math.abs(t.y) > 0.9 ? 1 : 0, Math.abs(t.y) > 0.9 ? 0 : 1, 0) } nrm.addScaledVector(t, -nrm.dot(t)); if (nrm.lengthSq() < 1e-6) nrm.set(t.z, t.x, t.y).addScaledVector(t, -(t.z * t.x + t.x * t.y + t.y * t.z)); nrm.normalize(); const bi = t.clone().cross(nrm), c = q[i].clone().addScaledVector(nrm, off[0]).addScaledVector(bi, off[1]), ring: T.Vector3[] = [], rn: T.Vector3[] = []
        for (let k = 0; k <= N; k++) { const a = (k / N) * Math.PI * 2, n = nrm.clone().multiplyScalar(Math.cos(a)).addScaledVector(bi, Math.sin(a)); rn.push(n); ring.push(c.clone().addScaledVector(n, R)) }
        if (prev) for (let k = 0; k < N; k++) { const f = (a: T.Vector3, b: T.Vector3) => { P.push(a.x, a.y, a.z); Nn.push(b.x, b.y, b.z); U.push(0, 0) }; f(prev[k], pn[k]); f(ring[k], rn[k]); f(prev[k + 1], pn[k + 1]); f(ring[k], rn[k]); f(ring[k + 1], rn[k + 1]); f(prev[k + 1], pn[k + 1]) }
        prev = ring; pn = rn
      }
    }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(Nn, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(U, 2)); return g
  }
  pipes(v: FV, fi: number) {
    v.conduits.clear(); v.wires.clear(); v.circ.clear(); const ty = new Map(this.M.sheets.map((s) => [s.id, s.type])), by = new Map<string, Route[]>()
    for (const r of this.M.routes) if (r.floor === v.floor.id) (by.get(r.circ) || by.set(r.circ, []).get(r.circ)!).push(r)
    for (const c of this.M.circuits) {
      if (c.floor !== v.floor.id) continue; const R = by.get(c.id) || []; if (!R.length && !c.home) continue
      const d = c.spec?.conduit?.d || (c.disc === '통신' ? 16 : 16), od = (d + 6) / 2000, kind = pipeKind(c, ty.get(c.sheet)), paths = R.map((r) => this.path3(v, r))
      if (c.home) paths.push(this.path3(v, { pts: c.home.pts, z: c.home.z, from: null, to: c.home.panel } as any))
      const mat = lit(new T.MeshStandardMaterial({ color: PIPE[kind], roughness: 0.5 }), v.u, { pipe: od }), mesh = new T.Mesh(this.tube(paths, od), mat); mesh.castShadow = true; mesh.frustumCulled = false; mesh.userData = { circ: c.id, kind, disc: c.disc, od, paths }; v.conduits.add(mesh); v.circ.set(c.id, { mesh, c })
    }
    void fi
  }
  /** 전선: 규격에 적힌 가닥 수만큼 관 안에 배치 */
  wiresOf(v: FV, id: string) {
    const q = v.circ.get(id); if (!q) return null; if (q.wire) return q.wire
    const g = new T.Group(), { paths, od } = q.mesh.userData, list: { r: number; c: number }[] = [], cols = [0x7a4a22, 0x15181a, 0x84898d, 0x1f4f9c, 0x2f8a3a], W = q.c.spec?.wires || []
    for (const w of W) { const cable = w.cores || /UTP|STP|CV|CVV|동축|HFBT|MCSC|광/i.test(w.kind), n = Math.min(12, w.n || 1), r = cable ? (/UTP|STP/i.test(w.kind) ? 0.003 : 0.0052) : Math.sqrt((w.size || 2.5) / Math.PI) / 1000 + 0.0008; for (let i = 0; i < n; i++) list.push({ r, c: cable ? (/UTP|STP/i.test(w.kind) ? 0x3f6fae : 0x17191b) : w.earth || (n >= 3 && i === n - 1) ? 0x2f8a3a : n === 2 ? [0x7a4a22, 0x1f4f9c][i] : i === n - 2 ? 0x1f4f9c : cols[i % 3] }) }
    if (!list.length) list.push({ r: 0.0028, c: 0x84898d })
    const m = Math.max(...list.map((l) => l.r)), RR = list.length === 1 ? 0 : Math.max(m * 1.05 / Math.sin(Math.PI / Math.max(2, list.length)), 0.004); void od
    list.forEach((l, i) => { const a = (i / list.length) * Math.PI * 2, k = 1.7; const M: any = lit(new T.MeshStandardMaterial({ color: l.c, roughness: 0.42 }), v.u, { pipe: l.r * k }), t = new T.Mesh(this.tube(paths, l.r * k, [Math.cos(a) * RR * k, Math.sin(a) * RR * k], 6), M); t.frustumCulled = false; t.userData.circ = id; g.add(t) })
    q.wire = g; v.wires.add(g); return g
  }
  // ---------------------------------------------------------------- 도면 깔기
  setSheet(fid: number, id: string, g: SheetGeo, img: HTMLImageElement | null) {
    const v = this.fl.find((f) => f.floor.id === fid); if (!v) return; this.curSheet.set(fid, id)
    if (!v.sheets.has(id)) { const s = v.floor.sheets.find((q) => q.id === id); const m = buildSheet(id, g, v, { dx: s?.dx || 0, dy: s?.dy || 0 }, this.opt.paper === 'white', img, this.mobile); v.sheets.set(id, m); v.sheet.add(m.group) }
    this.vis(); this.inv(4)
  }
  // ---------------------------------------------------------------- 보기 설정
  apply(o: Partial<ViewOpts>) {
    const prev = this.opt; this.opt = { ...prev, ...o }; if (prev.paper !== this.opt.paper) for (const f of this.fl) for (const s of f.sheets.values()) s.setPaper(this.opt.paper === 'white')
    if (this.time < 0 || this.time >= this.total) this.vis(); this.lights(); this.light(); this.inv(4)
  }
  radB = 10
  /** 보는 대상의 크기. 옥외 도면을 따로 볼 때는 대지 크기 */
  get rad() { const f = this.opt.floor ? this.fl.find((v) => v.floor.id === this.opt.floor && v.floor.out) : null, o = f?.floor.outline[0]; return o ? Math.max(this.radB, Math.hypot(o[2][0] - o[0][0], o[2][1] - o[0][1]) / 2000) : this.radB }
  /** 옥외는 층과 겹쳐 쌓지 않고 '옥외'를 골랐을 때만 보인다 */
  shown(v: FV) { return this.opt.floor ? this.opt.floor === v.floor.id : !v.floor.out || this.fl.length === 1 }
  floorY(i: number, ex = this.opt.explode) { return this.fl[i].base + (this.opt.floor ? 0 : i * ex * 7) }
  vis() {
    const o = this.opt, trace = this.hiC.size > 0; G.uBig.value = o.big ? (this.mobile ? 15 : 13) : 0
    const out = this.fl.some((v) => v.floor.out && this.shown(v)), near = out && !this.walk ? 1 : 0.05; this.sun.castShadow = !out; this.ground.position.y = (this.fl[0]?.base || 0) - SLAB - (out ? 0.7 : 0.012); if (this.cam.near !== near) { this.cam.near = near; this.cam.updateProjectionMatrix() }
    this.fl.forEach((v, i) => {
      v.group.visible = this.shown(v); v.group.position.set(0, this.floorY(i), 0); v.u.uFY.value = v.group.position.y; v.u.uRise.value = 1; v.pops.forEach((p) => (p.value = 1))
      const devOnly = o.only !== '', wa = Math.min(o.wall, trace ? 0.16 : 1, o.only === 'conduit' || o.only === 'wire' ? 0.1 : 1)
      this.wallAlpha(v, wa); v.walls.visible = v.columns.visible = o.walls && wa > 0.02 && o.only !== 'device'; v.openings.visible = o.openings && o.walls && wa > 0.3 && o.only !== 'device'; v.stairs.visible = !devOnly; v.ceiling.visible = o.ceiling && !devOnly && !trace; v.slab.visible = true
      v.openings.scale.y = 1; v.slab.position.y = 0
      v.conduits.visible = (o.conduit || trace || o.only === 'conduit' || o.only === 'wire') && o.show !== 'arch' && o.only !== 'device'
      const wire = o.only === 'wire'; for (const [id, q] of v.circ) {
        const h = this.hiC.has(id), m = q.mesh.material as T.MeshStandardMaterial, dis = o.show === 'all' || (o.show === 'elec' ? q.c.disc !== '통신' : q.c.disc === '통신'), show = dis && (trace ? h || o.conduit : true)
        q.mesh.visible = show && !wire; (m.userData.uK ||= { value: 0.1 }).value = h ? 0.27 : 0.1; q.mesh.geometry.setDrawRange(0, Infinity); m.transparent = trace && !h; m.opacity = trace && !h ? 0.13 : 1; m.color.set(h ? 0x1fb870 : PIPE[q.mesh.userData.kind]); m.emissive.set(h ? 0x0a6a38 : 0); m.depthWrite = !(trace && !h); m.needsUpdate = true
        if (wire && dis && (!trace || h)) this.wiresOf(v, id); if (q.wire) q.wire.visible = wire && dis && (!trace || h)
      }
      v.wires.visible = v.conduits.visible
      v.devices.visible = o.only !== 'conduit' && o.only !== 'wire' ? o.show !== 'arch' : true
      const cs = this.curSheet.get(v.floor.id); for (const [id, s] of v.sheets) { s.group.visible = o.sheet && id === cs; s.group.position.set(0, 0, 0); s.setOpacity(o.sheetOp); s.showPaper(!!o.floor || i === 0) }
    })
    this.fxVis(); this.section(); this.labelsVis(); this.r.shadowMap.needsUpdate = true
  }
  wallAlpha(v: FV, a: number) { for (const k of ['paint', 'ext', 'cap', 'conc', 'skirt']) { const m = v.mats[k], t = a < 0.995; if (m.transparent !== t) { m.transparent = t; m.needsUpdate = true } m.opacity = a; m.depthWrite = !t } v.walls.traverse((q: any) => { if (q.isMesh) { q.castShadow = a > 0.5; q.renderOrder = a < 0.995 ? 5 : 0 } }) }
  /** 공종·상태에 따라 기구 보이기 */
  fxVis() {
    const o = this.opt, tr = this.hiC.size > 0 || this.hi.size > 0
    for (const I of this.insts.values()) { const d = I.dev, show = (o.show === 'all' || (o.show === 'elec' ? d.disc !== '통신' : o.show === 'comm' ? d.disc === '통신' : false)); const h = this.hi.has(d.id), s = this.sel === d.id; I.fx.setY(I.idx, s ? 0.42 : h ? 0.3 : 0); I.fx.setZ(I.idx, tr && !h && !s ? 1 : 0); if (!show) I.fx.setW(I.idx, 9); else if (I.fx.getW(I.idx) > 1) I.fx.setW(I.idx, 0.5); I.fx.needsUpdate = true }
    for (const v of this.fl) if (v.rock) { const fx = v.rock.geometry.attributes.aFx as T.InstancedBufferAttribute; for (const [k, i] of v.rockIdx) { const I = this.insts.get(k.slice(0, k.lastIndexOf(':'))); if (I) { fx.setY(i, I.fx.getY(I.idx) * 0.6); fx.setZ(i, I.fx.getZ(I.idx)); fx.setW(i, I.fx.getW(I.idx)) } } fx.needsUpdate = true }
  }
  fx() { this.fxVis() }
  section() {
    const o = this.opt, P: T.Plane[] = [], one = o.floor ? this.fl.find((v) => v.floor.id === o.floor) : null
    for (const v of this.fl) v.u.uCut.value = o.cut ? o.cut : one ? v.floor.ceil / 1000 + 0.03 : 99
    if (o.cut && one && o.cut < one.floor.ceil / 1000) P.push(new T.Plane(new T.Vector3(0, -1, 0), one.group.position.y + o.cut + 0.012))
    const R = this.rad * 1.02; if (o.cutX) P.push(o.cutX > 0 ? new T.Plane(new T.Vector3(1, 0, 0), R - 2 * R * o.cutX) : new T.Plane(new T.Vector3(-1, 0, 0), R + 2 * R * o.cutX)); if (o.cutZ) P.push(new T.Plane(new T.Vector3(0, 0, -1), R - 2 * R * o.cutZ))
    this.clips = P; const set = P.length ? P : null; for (const v of this.fl) for (const g of [v.walls, v.columns, v.openings, v.slab, v.stairs, v.ceiling, v.conduits, v.wires, v.devices]) g.traverse((q: any) => { if (q.material) q.material.clippingPlanes = set }); const face = !!(o.cutX || o.cutZ)
    for (const v of this.fl) for (const k of ['paint', 'ext', 'cap', 'conc', 'concS', 'sill', 'wood']) { const m = v.mats[k]; if (!!m.defines?.CUTFACE !== face) { m.defines = { ...m.defines }; if (face) m.defines.CUTFACE = 1; else delete m.defines.CUTFACE; m.side = face ? T.DoubleSide : T.FrontSide; m.needsUpdate = true } }
  }
  // ---------------------------------------------------------------- 조명 상태
  setLights(on: Set<string>, rock: Map<string, boolean>) { this.on = on; this.rock = rock; this.lights(); for (const v of this.fl) if (v.rock) for (const [k, i] of v.rockIdx) this.rocker(v, i, rock.get(k) || false); this.inv(3) }
  lights() {
    for (const I of this.insts.values()) if (I.model.lamp || /exit_sign/.test(I.dev.type)) I.fx.setX(I.idx, this.on.has(I.dev.id) ? 1 : I.dev.type === 'exit_sign' ? 1 : 0.03), (I.fx.needsUpdate = true); else I.fx.setX(I.idx, 1)
    for (const v of this.fl) { if (!v.group.visible) continue; const rm = new Map<string, string | null>(); v.lm.draw(v.lamps.filter((l) => this.on.has(l.id)), this.opt.night ? 0 : 1, (l) => { if (!rm.has(l.id)) rm.set(l.id, this.insts.get(l.id)?.dev.room || null); return rm.get(l.id)! }) }
  }
  // ---------------------------------------------------------------- 라벨
  lbl(kind: string, text: string, p: T.Vector3, f: number): Lbl { const el = document.createElement('div'); el.className = 'lb lb-' + kind; el.textContent = text; this.ovl.appendChild(el); const l = { el, p, f, show: true, kind }; this.lbls.push(l); return l }
  drop(L: Lbl[]) { for (const l of L) l.el.remove(); this.lbls = this.lbls.filter((x) => !L.includes(x)); L.length = 0 }
  labelsVis() { const o = this.opt; for (const l of this.lbls) if (l.kind === 'room') l.show = o.names; else if (l.kind === 'tag') l.show = o.names && o.show !== 'arch' }
  v3 = new T.Vector3()
  place() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, ani = this.time >= 0 && this.time < this.total
    const used: number[][] = []
    for (const l of [...this.lbls].sort((a, b) => (a.kind === 'dim' ? 0 : 1) - (b.kind === 'dim' ? 0 : 1))) {
      const f = this.fl[l.f], v = this.v3.copy(l.p); if (f) v.add(f.group.position); const vis = !(this.clips.length && this.clips.some((p) => p.distanceToPoint(v) < 0)) && l.show && (!f || f.group.visible) && !(ani && l.kind !== 'dim'); let ok = vis
      if (ok) { const D = v.distanceTo(this.cam.position); v.project(this.cam); ok = v.z < 1 && Math.abs(v.x) < (l.kind === 'dim' ? 1.3 : 1.05) && Math.abs(v.y) < 1.05; if (l.kind === 'room' && (!this.opt.floor || D > this.rad * 4.4 || this.walk || this.inside)) ok = false; if (l.kind === 'tag' && (D > this.rad * 3.2)) ok = false; if (ok && l.kind === 'tag' && f && (this.walk || this.inside)) { const e = this.cam.position.clone().sub(f.group.position), g = l.p.clone().sub(e); g.y = 0; const L = g.length(); if (L > 0.3 && this.free(f, e, g.normalize(), L) < L - 0.45) ok = false } }
      if (ok) { let x = (v.x * 0.5 + 0.5) * w; const y = (-v.y * 0.5 + 0.5) * h, W = l.el.textContent!.length * (l.kind === 'dim' ? 9 : 7.4) + 10, H = l.kind === 'dim' ? 22 : 15; let yy = y; if (l.kind === 'dim') x = clamp(x, W / 2 + 4, w - W / 2 - 4); if (l.kind === 'dim') { for (let k = 0; k < 5; k++) { const c = used.find((u) => Math.abs(u[0] - x) < (u[2] + W) / 2 && Math.abs(u[1] - yy) < (u[3] + H) / 2); if (!c) break; yy = c[1] + (c[3] + H) / 2 + 2 } } else if (used.some((u) => Math.abs(u[0] - x) < (u[2] + W) / 2 && Math.abs(u[1] - y) < (u[3] + H) / 2)) ok = false; if (ok) { used.push([x, yy, W, H]); l.el.style.transform = `translate(${x.toFixed(1)}px,${yy.toFixed(1)}px) translate(-50%,-50%)` } }
      l.el.style.visibility = ok ? 'visible' : 'hidden'
    }
  }
  // ---------------------------------------------------------------- 선택·치수
  fat(P: number[], color: number, w = 2.4, op = 1, depth = false, dashed = false) { const g = new LineSegmentsGeometry(); g.setPositions(P); const m = new LineMaterial({ color, linewidth: w * (this.mobile ? 1 : 1), depthTest: depth, transparent: true, opacity: op, dashed, dashSize: 0.08, gapSize: 0.06 }); m.toneMapped = false; const l = new LineSegments2(g, m); if (dashed) l.computeLineDistances(); l.renderOrder = 20; l.frustumCulled = false; return l }
  select(id: string | null, dims: DimLine[] = []) {
    this.sel = id; for (const k of ['dimLines', 'selBox'] as const) { const q = this[k]; if (q) { q.removeFromParent(); q.geometry.dispose(); (q.material as T.Material).dispose(); this[k] = undefined } } this.drop(this.dimLbl)
    const I = id ? this.insts.get(id) : null
    if (I) {
      const v = this.fl[I.fi], b = I.model.box.clone().expandByScalar(0.012), c = (x: number, y: number, z: number) => new T.Vector3(x, y, z).applyQuaternion(I.quat).add(I.pos), P: number[] = []
      for (const [a, d] of [[0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) for (const k of [a, d]) { const q = c(k & 1 ? b.max.x : b.min.x, k & 2 ? b.max.y : b.min.y, k & 4 ? b.max.z : b.min.z); P.push(q.x, q.y, q.z) }
      this.selBox = this.fat(P, 0x2be08c, 1.8, 0.9); v.labels.add(this.selBox)
      if (dims.length) {
        const L: number[] = [], tk = 0.05
        for (const d of dims) { const p = v.w(d.a[0], d.a[1]), q = v.w(d.b[0], d.b[1]), A = new T.Vector3(p[0], d.a[2] / 1000, p[1]), B = new T.Vector3(q[0], d.b[2] / 1000, q[1]), n = I.nrm.y ? new T.Vector3(0, 0, 0) : I.nrm.clone().multiplyScalar(0.03); A.add(n); B.add(n); const u = B.clone().sub(A).normalize(), s = Math.abs(u.y) > 0.8 ? (I.nrm.y ? new T.Vector3(1, 0, 0) : new T.Vector3(0, 1, 0).cross(I.nrm)) : I.nrm.y ? new T.Vector3(0, 1, 0).cross(u) : new T.Vector3(0, 1, 0); s.normalize().multiplyScalar(tk); L.push(A.x, A.y, A.z, B.x, B.y, B.z); for (const e of [A, B]) L.push(e.x - s.x, e.y - s.y, e.z - s.z, e.x + s.x, e.y + s.y, e.z + s.z); this.dimLbl.push(this.lbl('dim', d.text, A.clone().lerp(B, 0.5), I.fi)); if (d.weak) this.dimLbl[this.dimLbl.length - 1].el.classList.add('weak') }
        this.dimLines = this.fat(L, 0x2be08c, 2.4); v.labels.add(this.dimLines)
      }
    }
    this.fxVis(); this.inv(3)
  }
  rings: T.Points[] = []; ringTex?: T.CanvasTexture
  /** 찾은 기구가 멀리서도 보이도록 실제 모델 위에 고리 표시를 겹친다 */
  ring() {
    for (const p of this.rings) { p.removeFromParent(); p.geometry.dispose(); (p.material as T.Material).dispose() } this.rings = []; if (!this.hi.size) return
    if (!this.ringTex) { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d')!; x.strokeStyle = 'rgba(8,40,24,.75)'; x.lineWidth = 11; x.beginPath(); x.arc(32, 32, 24, 0, 7); x.stroke(); x.strokeStyle = '#34f09a'; x.lineWidth = 6; x.stroke(); this.ringTex = new T.CanvasTexture(c); this.ringTex.colorSpace = T.SRGBColorSpace }
    this.fl.forEach((v, i) => { const P: number[] = []; for (const id of this.hi) { const I = this.insts.get(id); if (I && I.fi === i) { const c = I.model.box.getCenter(new T.Vector3()).applyQuaternion(I.quat).add(I.pos); P.push(c.x, c.y, c.z) } } if (!P.length) return; const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(P, 3)); const p = new T.Points(g, new T.PointsMaterial({ map: this.ringTex, size: (this.hi.size > 40 ? 17 : 24) * this.r.getPixelRatio(), sizeAttenuation: false, transparent: true, depthTest: false, depthWrite: false, toneMapped: false })); p.renderOrder = 19; p.frustumCulled = false; v.labels.add(p); this.rings.push(p) })
  }
  highlight(dev: Set<string>, circ: Set<string>) { this.hi = dev; this.hiC = circ; this.ring(); if (this.time < 0 || this.time >= this.total) this.vis(); this.inv(4) }
  // ---------------------------------------------------------------- 설계변경 표시
  gl: Lbl[] = []; gg = new T.Group()
  /** 추가된 기구는 실제 모델로, 삭제·이동은 글자표와 선으로 */
  setGhost(ch: any[]) {
    this.drop(this.gl); for (const v of this.fl) { const q = v.labels.children.filter((c) => c.userData.ghost); q.forEach((c) => c.removeFromParent()) } 
    for (const c of ch) { const i = this.fl.findIndex((f) => f.floor.id === c.floor); if (i < 0 || c.x === undefined) continue; const v = this.fl[i], d: Device | undefined = c.dev, w = v.w(c.x, c.y), I = c.a ? this.insts.get(c.a) : null, z = d ? d.z / 1000 : I ? I.pos.y : c.z ? c.z / 1000 : 1
      if (d) { const m = modelOf(d), g = new T.Group(); g.userData.ghost = 1; for (const [k, q] of m.parts) { const M = deviceMaterial(k); M.side = T.DoubleSide; if (M.emissive) { M.emissive.set(0x1f5fa8); M.emissiveMap = null; M.emissiveIntensity = 0.7 } g.add(new T.Mesh(q, M)) } g.position.set(v.w(d.x, d.y)[0], z, v.w(d.x, d.y)[1]); g.rotation.y = d.n ? Math.atan2(d.n[0], -d.n[1]) : d.rot || 0; v.labels.add(g) }
      if (c.kind === '이동' && I) { const l = this.fat([I.pos.x, z, I.pos.z, w[0], z, w[1]], 0xf2b84b, 3); l.userData.ghost = 1; v.labels.add(l) }
      this.gl.push(this.lbl(c.kind === '추가' ? 'add' : c.kind === '삭제' ? 'del' : 'chg', `${c.kind} ${c.no}`, new T.Vector3(w[0], z + 0.3, w[1]), i)) }
    this.inv(3)
  }
  lookAt(f: number, x: number, y: number, dist = 8) { const i = this.fl.findIndex((q) => q.floor.id === f); if (i < 0) return; const w = this.fl[i].w(x, y); this.view(new T.Vector3(w[0], this.floorY(i) + 1, w[1]), 0.45, 0.62, dist, 1) }
  // ---------------------------------------------------------------- 카메라
  view(target: T.Vector3, az: number, pol: number, dist: number, d = 0.9) { const p = new T.Vector3().setFromSphericalCoords(dist, pol, az).add(target); if (d <= 0) { this.fly = null; this.cam.position.copy(p); this.ctl.target.copy(target); this.ctl.update(); this.inv(3); return } this.fly = { p0: this.cam.position.clone(), p1: p, t0: this.ctl.target.clone(), t1: target, t: 0, d }; this.inv() }
  fit(k = 1) { const a = this.cam.aspect, f = (this.cam.fov * Math.PI) / 360, r = this.rad * 1.02; return (Math.max((r * 0.8) / Math.tan(f), (r * 1.06) / (Math.tan(f) * a)) + 2) * k }
  mid() { const V = this.fl.filter((f) => f.group.visible); if (!V.length) return new T.Vector3(); return new T.Vector3(0, (V[0].group.position.y + V[V.length - 1].group.position.y) / 2 + (V.length > 1 ? 1 : 0.6), 0) }
  home(anim = true) { if (this.walk) this.setWalk(false); const n = this.fl.filter((f) => f.group.visible).length; this.view(this.mid(), 0.5, 0.86, this.fit(1 + (n - 1) * 0.16), anim ? 0.9 : 0) }
  top() { if (this.walk) this.setWalk(false); this.view(this.mid(), 0, 0.001, this.fit(1.12)) }
  zoom(k: number) { if (this.walk) return; const d = this.cam.position.clone().sub(this.ctl.target).multiplyScalar(k); this.fly = { p0: this.cam.position.clone(), p1: this.ctl.target.clone().add(d), t0: this.ctl.target.clone(), t1: this.ctl.target.clone(), t: 0, d: 0.25 }; this.inv() }
  free(v: FV, p: T.Vector3, dir: T.Vector3, max: number) { let t = max; for (const e of v.edges) { const ex = e[2] - e[0], ez = e[3] - e[1], det = dir.x * ez - dir.z * ex; if (Math.abs(det) < 1e-9) continue; const wx = e[0] - p.x, wz = e[1] - p.z, a = (wx * ez - wz * ex) / det, u = (wx * dir.z - wz * dir.x) / det; if (a > 0.02 && a < t && u >= 0 && u <= 1) t = a } return t }
  focus(id: string, near = true) {
    const I = this.insts.get(id); if (!I) return; if (this.walk) this.setWalk(false); const v = this.fl[I.fi], base = v.group.position.clone(); base.y = this.floorY(I.fi); const c = I.pos.clone().add(new T.Vector3(0, I.dev.mount === 'floorstand' ? I.model.size.y * 0.55 : 0, 0))
    let e: T.Vector3
    if (I.nrm.y) { let best = -1, bd = new T.Vector3(1, 0, 0); for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2, d = new T.Vector3(Math.cos(a), 0, Math.sin(a)), f = this.free(v, c, d, 3); if (f > best + 0.05) { best = f; bd = d } } const D = Math.min(2.4, best - 0.25); e = c.clone().addScaledVector(bd, Math.max(0.4, D)); e.y = I.nrm.y < 0 ? Math.max(0.5, c.y - 1.45) : 1.5 }
    else { const o = c.clone().addScaledVector(I.nrm, 0.08), side = new T.Vector3(I.nrm.z, 0, -I.nrm.x); let best = 0, bd = I.nrm.clone(); for (const a of [0, 0.42, -0.42, 0.75, -0.75]) { const d = I.nrm.clone().multiplyScalar(Math.cos(a)).addScaledVector(side, Math.sin(a)), f = Math.min(this.cam.aspect < 0.9 ? 3.6 : 2.6, this.free(v, o, d, 4)) - Math.abs(a) * 0.5; if (f > best + 0.02) { best = f; bd = d } } const far = (near ? 2.1 : 2.6) * clamp(1.15 / this.cam.aspect, 1, 1.75), D = Math.max(0.5, Math.min(far, this.free(v, o, bd, 5) - 0.3)); e = o.clone().addScaledVector(bd, D); e.y = clamp(c.y + 0.35, 0.75, 2.2) }
    this.fly = { p0: this.cam.position.clone(), p1: e.add(base), t0: this.ctl.target.clone(), t1: c.clone().add(base).add(new T.Vector3(0, I.nrm.y ? 0 : clamp((0.9 - c.y) * 0.35, -0.3, 0.3), 0)), t: 0, d: 1.1 }; this.inv()
  }
  focusBox(ids: string[], circs: string[] = []) {
    const b = new T.Box3(); for (const id of ids) { const I = this.insts.get(id); if (I) b.expandByPoint(I.pos.clone().add(new T.Vector3(0, this.floorY(I.fi), 0))) } for (const c of circs) this.fl.forEach((v, i) => { const q = v.circ.get(c); if (q) for (const p of q.mesh.userData.paths) for (const x of p) b.expandByPoint(x.clone().add(new T.Vector3(0, this.floorY(i), 0))) })
    if (b.isEmpty()) return; if (this.walk) this.setWalk(false); const s = b.getSize(new T.Vector3()), r = Math.max(2.2, Math.hypot(s.x, s.z) / 2), f = (this.cam.fov * Math.PI) / 360; this.view(b.getCenter(new T.Vector3()), 0.45, 0.72, Math.max(r * 0.8 / Math.tan(f), r / (Math.tan(f) * this.cam.aspect)) + 2.5, 1.0)
  }
  // ---------------------------------------------------------------- 실내 이동
  setWalk(on: boolean, at?: T.Vector3) {
    if (on === this.walk && !at) return; this.walk = on; this.ctl.enabled = !on; this.fly = null
    if (on) {
      let i = this.opt.floor ? this.fl.findIndex((f) => f.floor.id === this.opt.floor) : 0; if (i < 0) i = 0; this.wf = i; if (this.opt.floor !== this.fl[i].floor.id) { this.cb.floor(this.fl[i].floor.id); this.apply({ floor: this.fl[i].floor.id }) } const v = this.fl[i]
      let p = at?.clone(); if (!p) { const I = this.sel ? this.insts.get(this.sel) : null; if (I && I.fi === i) p = I.pos.clone().add(new T.Vector3(I.nrm.x, 0, I.nrm.z).multiplyScalar(I.nrm.y ? 0 : Math.max(0.5, Math.min(2, this.free(v, I.pos.clone().addScaledVector(I.nrm, 0.05), I.nrm, 4) - 0.4)))); else { const R = v.floor.rooms.filter((r) => /로비|홀|복도|사무|거실|LOBBY|HALL|LIVING/i.test(r.name || '')).sort((a, b) => b.area - a.area)[0] || [...v.floor.rooms].sort((a, b) => b.area - a.area)[0]; if (R) { const q = this.centroid(R.poly), w = v.w(q[0], q[1]); p = new T.Vector3(w[0], 0, w[1]) } else p = new T.Vector3() } }
      let best = -1, by = 0; const I = this.sel ? this.insts.get(this.sel) : null; for (let a = 0; a < 24; a++) { const y = (a / 24) * Math.PI * 2, d = new T.Vector3(-Math.sin(y), 0, -Math.cos(y)), f = this.free(v, p, d, 14); if (f > best) { best = f; by = y } } if (I && I.fi === i && !I.nrm.y) by = Math.atan2(I.nrm.x, I.nrm.z)
      this.yaw = by; this.pitch = -0.05; this.cam.position.set(p.x, v.group.position.y + 1.62, p.z)
    } else { const d = new T.Vector3(0, 0, -1).applyQuaternion(this.cam.quaternion), t = this.cam.position.clone().addScaledVector(d, 2); t.y = this.fl[this.wf].group.position.y + 0.8; this.ctl.target.copy(t) }
    this.resize(); this.cb.walk(on); this.inv(4); if (!on) this.home()
  }
  walkFloor(id: number) { const i = this.fl.findIndex((f) => f.floor.id === id); if (i >= 0 && this.walk) { this.wf = i; this.apply({ floor: id }); this.cam.position.y = this.fl[i].group.position.y + 1.62 } }
  step(dt: number) {
    const v = this.fl[this.wf], k = this.keys, f = (k.has('w') || k.has('arrowup') ? 1 : 0) - (k.has('s') || k.has('arrowdown') ? 1 : 0) - this.joy.y, s = (k.has('d') ? 1 : 0) - (k.has('a') ? 1 : 0) + this.joy.x, t = (k.has('arrowleft') ? 1 : 0) - (k.has('arrowright') ? 1 : 0)
    this.yaw += t * dt * 1.7; const sp = (k.has('shift') ? 4.4 : 2.4) * dt, dx = (-Math.sin(this.yaw) * f + Math.cos(this.yaw) * s) * sp, dz = (-Math.cos(this.yaw) * f - Math.sin(this.yaw) * s) * sp, p = this.cam.position
    if (f || s) { p.x += dx; p.z += dz; for (let it = 0; it < 3; it++) for (const e of this.solid(v)) { const ex = e[2] - e[0], ez = e[3] - e[1], l = ex * ex + ez * ez, u = l ? clamp(((p.x - e[0]) * ex + (p.z - e[1]) * ez) / l, 0, 1) : 0, qx = p.x - e[0] - ex * u, qz = p.z - e[1] - ez * u, d = Math.hypot(qx, qz); if (d < 0.24 && d > 1e-6) { p.x += (qx / d) * (0.24 - d); p.z += (qz / d) * (0.24 - d) } } }
    this.cam.rotation.set(this.pitch, this.yaw, 0, 'YXZ'); return !!(f || s || t)
  }
  solid(v: FV): number[][] { return (v as any)._s || ((v as any)._s = [...v.edges, ...v.floor.openings.filter((o) => o.kind === 'window').map((o) => [...v.w(...o.p1), ...v.w(...o.p2)])]) }
  // ---------------------------------------------------------------- 입력
  bind() {
    const c = this.canvas; let d: { x: number; y: number; t: number; id: number; m: boolean } | null = null, last = [0, 0], n = 0
    c.addEventListener('pointerdown', (e) => { n++; if (n > 1) { if (d) d.m = true; return } d = { x: e.clientX, y: e.clientY, t: performance.now(), id: e.pointerId, m: false }; last = [e.clientX, e.clientY]; if (this.walk) c.setPointerCapture(e.pointerId); c.focus() })
    c.addEventListener('pointermove', (e) => { if (d && e.pointerId === d.id) { if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 7) d.m = true; if (this.walk) { this.yaw += (e.clientX - last[0]) * 0.0042; this.pitch = clamp(this.pitch + (e.clientY - last[1]) * 0.0036, -1.4, 1.4); last = [e.clientX, e.clientY]; this.inv(2) } } else if (!d && e.pointerType === 'mouse') this.hov(e.clientX, e.clientY) })
    const up = (e: PointerEvent) => { n = Math.max(0, n - 1); if (!d || e.pointerId !== d.id) return; const q = d; d = null; if (!q.m && performance.now() - q.t < 600 && e.type === 'pointerup') this.tap(e.clientX, e.clientY, e.pointerType !== 'mouse') }
    c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up); c.addEventListener('pointerleave', () => this.cb.hover(null, 0, 0)); c.tabIndex = 0
    const key = (dn: boolean) => (e: KeyboardEvent) => { if (/INPUT|TEXTAREA|SELECT/.test((e.target as any)?.tagName)) return; const k = e.key.toLowerCase(); if (!this.walk) return; if (/^(w|a|s|d|shift|arrow.*)$/.test(k)) { if (dn) this.keys.add(k); else this.keys.delete(k); this.inv(2); if (k.startsWith('arrow')) e.preventDefault() } }
    this.kd = key(true); this.ku = key(false); addEventListener('keydown', this.kd); addEventListener('keyup', this.ku)
  }
  kd: any; ku: any; ray = new T.Raycaster(); hovT = 0
  ndc(x: number, y: number) { const r = this.canvas.getBoundingClientRect(); return new T.Vector2(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1) }
  solids(all = false) { const L: T.Object3D[] = []; for (const v of this.fl) if (v.group.visible) { if (v.walls.visible && this.opt.wall > 0.5 && !this.hiC.size) L.push(v.walls, v.columns); if (all) L.push(v.slab, v.openings, v.stairs); if (all && v.ceiling.visible) L.push(v.ceiling) } return L }
  cut(h: T.Intersection[]) { return h.find((q) => (!this.clips.length || this.clips.every((p) => p.distanceToPoint(q.point) > -0.01)) && !(q.object.userData.wall && q.point.y - q.object.parent!.parent!.position.y > this.fl[0].u.uCut.value)) }
  pickDev(x: number, y: number, touch: boolean): Inst | null {
    const r = this.canvas.getBoundingClientRect(), H = r.height, cand: { I: Inst; s: number; w: T.Vector3 }[] = [], v = new T.Vector3(); if (this.opt.show === 'arch') return null
    for (const I of this.insts.values()) {
      const f = this.fl[I.fi]; if (!f.group.visible || !f.devices.visible || I.fx.getW(I.idx) > 1) continue
      const w = I.pos.clone().add(f.group.position), c = I.model.box.getCenter(new T.Vector3()).applyQuaternion(I.quat); w.add(c); v.copy(w).project(this.cam); if (v.z > 1) continue
      const px = Math.hypot(((v.x + 1) / 2) * r.width + r.left - x, ((1 - v.y) / 2) * r.height + r.top - y), D = w.distanceTo(this.cam.position), sz = Math.max(I.model.size.x, I.model.size.y, I.model.size.z) / (G.uPix.value * D), R = Math.max(touch ? 26 : 13, Math.min(H, sz * 0.5)); void H
      if (px < R) cand.push({ I, s: px / R + D * 0.004, w })
    }
    cand.sort((a, b) => a.s - b.s); const S = this.solids(); for (const c of cand.slice(0, 6)) { const o = this.cam.position, t = c.w.clone().add(c.I.nrm.clone().multiplyScalar(0.05)), dir = t.clone().sub(o), L = dir.length(); this.ray.set(o, dir.normalize()); this.ray.far = L - 0.12; const h = this.cut(this.ray.intersectObjects(S, true)); this.ray.far = Infinity; if (!h) return c.I } return null
  }
  hov(x: number, y: number) { const t = performance.now(); if (t - this.hovT < 60 || (this.time >= 0 && this.time < this.total)) return; this.hovT = t; const I = this.tool ? null : this.pickDev(x, y, false); this.canvas.style.cursor = this.tool ? 'crosshair' : I ? 'pointer' : ''; this.cb.hover(I ? I.dev.id : null, x, y) }
  tap(x: number, y: number, touch: boolean) {
    if (this.time >= 0 && this.time < this.total) return
    const n = this.ndc(x, y)
    if (this.tool === 'measure') { const p = this.mpoint(x, y, touch); if (p) this.addM(p); return }
    // 가까이에서 스위치 버튼을 직접 누르면 켜고 끈다
    this.ray.setFromCamera(n, this.cam); for (const v of this.fl) if (v.group.visible && v.rock && v.devices.visible) { let b: [number, number] | null = null; v.rockM.forEach((m, i) => { const c = new T.Vector3().setFromMatrixPosition(m).add(v.group.position), d = c.distanceTo(this.cam.position); if (d > 4.5) return; const q = c.project(this.cam), r = this.canvas.getBoundingClientRect(), px = Math.hypot(((q.x - n.x) / 2) * r.width, ((q.y - n.y) / 2) * r.height), s = v.rock!.userData.sc[i], R = (Math.max(s.x, s.y) / (G.uPix.value * d)) * 0.62; if (q.z < 1 && px < Math.max(R, touch ? 13 : 7) && (!b || px < b[1])) b = [i, px] }); if (b) { const k = [...v.rockIdx].find((q) => q[1] === b![0])![0], j = k.lastIndexOf(':'); if (this.sel === k.slice(0, j) || this.walk) { this.cb.rocker(k.slice(0, j), +k.slice(j + 1)); return } } }
    const I = this.pickDev(x, y, touch); if (I) { this.cb.pick(I.dev.id, { x, y }); return }
    const con = this.fl.filter((v) => v.group.visible && v.conduits.visible).flatMap((v) => [...v.conduits.children, ...v.wires.children].filter((q) => q.visible)); if (con.length) { this.ray.setFromCamera(n, this.cam); let best: T.Intersection | null = null; for (const [a, b] of touch ? [[0, 0], [8, 0], [-8, 0], [0, 8], [0, -8]] : [[0, 0], [4, 0], [-4, 0], [0, 4], [0, -4]]) { this.ray.setFromCamera(this.ndc(x + a, y + b), this.cam); const h = this.ray.intersectObjects(con, true)[0]; if (h && (!best || h.distance < best.distance)) best = h } if (best) { this.cb.circuit(best.object.userData.circ); return } }
    this.cb.pick(null, { x, y }); this.ray.setFromCamera(n, this.cam); const h = this.cut(this.ray.intersectObjects(this.solids(true).filter((o) => o.visible), true)); if (h) { let f: FV | null = null; for (const v of this.fl) if (v.group.visible && h.point.y > v.group.position.y - 0.3 && (!f || v.group.position.y > f.group.position.y)) f = v; if (f) this.cb.spot(f.floor.id, h.point.x * 1000 + this.c0[0], -h.point.z * 1000 + this.c0[1]) }
  }
  /** 누른 자리 표시 */
  spotM: T.Mesh | null = null
  setSpot(floor: number | null, x: number, y: number) {
    if (this.spotM) { this.spotM.removeFromParent(); this.spotM.geometry.dispose(); (this.spotM.material as T.Material).dispose(); this.spotM = null } const v = floor === null ? null : this.fl.find((f) => f.floor.id === floor)
    if (v) { const w = v.w(x, y), D = this.cam.position.distanceTo(new T.Vector3(w[0], v.group.position.y, w[1])), r = clamp(D * 0.016, 0.07, 3), g = new T.RingGeometry(r * 0.62, r, 40).rotateX(-HP), m = new T.Mesh(g, new T.MeshBasicMaterial({ color: 0x12a566, transparent: true, opacity: 0.95, depthTest: false, side: T.DoubleSide })); m.position.set(w[0], 0.03, w[1]); m.renderOrder = 20; v.group.add(m); this.spotM = m } this.inv(3)
  }
  // ---------------------------------------------------------------- 거리 측정
  mpoint(x: number, y: number, touch: boolean): { p: T.Vector3; s: string } | null {
    const I = this.pickDev(x, y, touch); if (I) return { p: I.pos.clone().add(this.fl[I.fi].group.position), s: I.dev.no + ' ' + (I.dev.mount === 'wall' ? '중심' : '기준점') }
    this.ray.setFromCamera(this.ndc(x, y), this.cam); const h = this.cut(this.ray.intersectObjects(this.solids(true).filter((o) => o.visible), true)); if (!h) return null
    const v = this.fl.find((f) => { let o: T.Object3D | null = h.object; while (o) { if (o === f.group) return true; o = o.parent } return false }); if (!v) return { p: h.point, s: '표면' }
    const r = this.canvas.getBoundingClientRect(), g = v.group.position, near = (q: T.Vector3) => { const s = q.clone().project(this.cam); return Math.hypot(((s.x + 1) / 2) * r.width + r.left - x, ((1 - s.y) / 2) * r.height + r.top - y) }; let best: { p: T.Vector3; s: string; d: number } | null = null; const lim = touch ? 24 : 13
    for (const e of v.edges) for (const [a, b] of [[e[0], e[1]], [e[2], e[3]]]) { if (Math.hypot(a - h.point.x, b - h.point.z) > 1.2) continue; for (const yy of [0, h.point.y - g.y, v.H]) { const q = new T.Vector3(a, yy + g.y, b), d = near(q); if (d < lim && (!best || d < best.d)) best = { p: q, s: yy === 0 ? '벽 모서리(바닥)' : yy === v.H ? '벽 상단' : '벽 모서리', d } } }
    if (best) return best
    const n = h.face?.normal; return { p: h.point, s: n && Math.abs(n.y) > 0.7 ? '바닥면' : '벽면' }
  }
  addM(p: { p: T.Vector3; s: string }) { if (this.mpts.length === 2) this.clearM(); this.mpts.push(p); this.drawM() }
  drawM() {
    this.mGrp.clear(); this.drop(this.mLbl); const P: number[] = [], x = (p: T.Vector3, s = 0.06) => P.push(p.x - s, p.y, p.z, p.x + s, p.y, p.z, p.x, p.y - s, p.z, p.x, p.y + s, p.z, p.x, p.y, p.z - s, p.x, p.y, p.z + s); for (const q of this.mpts) x(q.p)
    if (this.mpts.length === 2) { const [a, b] = this.mpts.map((q) => q.p), c = new T.Vector3(b.x, a.y, b.z), d = a.distanceTo(b), h = Math.hypot(a.x - b.x, a.z - b.z), v = Math.abs(a.y - b.y); P.push(a.x, a.y, a.z, b.x, b.y, b.z); if (v > 0.02 && h > 0.02) { this.mGrp.add(this.fat([a.x, a.y, a.z, c.x, c.y, c.z, c.x, c.y, c.z, b.x, b.y, b.z], 0xf2b84b, 1.6, 0.85, false, true)) } this.mLbl.push(this.lbl('dim', `${Math.round(d * 1000).toLocaleString()}mm`, a.clone().lerp(b, 0.5), -1)); this.cb.measure({ a, b, d, h, v, snap: [this.mpts[0].s, this.mpts[1].s] }, 2) } else this.cb.measure(null, this.mpts.length)
    if (P.length) this.mGrp.add(this.fat(P, 0xffc14d, 2.6)); this.inv(3)
  }
  clearM() { this.mpts = []; this.mGrp.clear(); this.drop(this.mLbl); this.cb.measure(null, 0); this.inv(3) }
  setTool(t: '' | 'measure') { this.tool = t; if (!t) this.clearM(); this.canvas.style.cursor = t ? 'crosshair' : '' }
  // ---------------------------------------------------------------- CCTV
  camPose(c: Cam) { const I = this.insts.get(c.id)!, v = this.fl[I.fi], L = I.model.lens ? I.model.lens.clone().applyQuaternion(I.quat) : new T.Vector3(), p = I.pos.clone().add(L).add(new T.Vector3(0, c.z / 1000 - I.dev.z / 1000, 0)); return { p, v, I } }
  covers(c: Cam) {
    const { p, v } = this.camPose(c), a = Math.atan2(-Math.cos(c.pan) * 0 + Math.sin(-c.pan), Math.cos(c.pan)), hf = Math.min(c.h, 6.27) / 2, vis = visibility(p.x, p.z, c.range, v.edges as any, a - hf, a + hf), lo = c.tilt + c.v / 2, near = lo >= HP - 0.02 ? 0 : p.y / Math.tan(Math.max(0.02, lo)), up = c.tilt - c.v / 2, far = up <= 0.01 ? c.range : Math.min(c.range, p.y / Math.tan(up))
    return { p, v, vis, near: Math.min(near, c.range), far, a, hf }
  }
  covTex = new Map<number, T.CanvasTexture>()
  /** 감시 범위를 바닥에 칠하고, 방 안에서 안 보이는 곳(사각지대)을 빗금으로 표시한다 */
  setFov(cams: Cam[], blind: boolean): { cover: number; total: number }[] {
    this.fovG.traverse((o: any) => { o.geometry?.dispose(); o.material?.map?.dispose(); o.material?.dispose?.() }); this.fovG.clear(); const res: any[] = []
    for (const v of this.fl) {
      if (!v.group.visible) continue; const C = cams.filter((c) => this.insts.get(c.id)?.fi === this.fl.indexOf(v)); if (!C.length) continue
      const m = v.lm, k = Math.min(28, 1600 / Math.max(m.W, m.Hh)), cv = document.createElement('canvas'); cv.width = Math.ceil(m.W * k); cv.height = Math.ceil(m.Hh * k); const x = cv.getContext('2d', { willReadFrequently: true })!, f = (a: number, b: number): [number, number] => [(a - m.x0) * k, (b - m.z0) * k], poly = (p: [number, number][]) => { x.beginPath(); p.forEach((q, i) => { const [a, b] = f(q[0], q[1]); i ? x.lineTo(a, b) : x.moveTo(a, b) }); x.closePath() }
      const E: number[] = []
      for (const c of C) { const q = this.covers(c), [cx, cy] = f(q.p.x, q.p.z); x.save(); x.beginPath(); x.arc(cx, cy, q.far * k, 0, 7); if (q.near > 0.05) x.arc(cx, cy, q.near * k, 0, 7, true); x.clip('evenodd'); poly(q.vis); const g = x.createRadialGradient(cx, cy, 0, cx, cy, q.far * k); g.addColorStop(0, 'rgba(60,190,255,.62)'); g.addColorStop(1, 'rgba(60,190,255,.3)'); x.fillStyle = g; x.fill(); x.restore()
        for (const s of [-1, 0, 1]) { const an = q.a + s * q.hf, r = Math.min(q.far, this.free(v, q.p, new T.Vector3(Math.cos(an), 0, Math.sin(an)), q.far)); E.push(q.p.x, q.p.y + v.group.position.y, q.p.z, q.p.x + Math.cos(an) * r, v.group.position.y + (q.far >= c.range ? Math.max(0.03, q.p.y - Math.tan(Math.max(0, c.tilt - c.v / 2)) * r) : 0.03), q.p.z + Math.sin(an) * r) } }
      const im = x.getImageData(0, 0, cv.width, cv.height), rm = document.createElement('canvas'); rm.width = cv.width; rm.height = cv.height; const y = rm.getContext('2d', { willReadFrequently: true })!; const has = new Set(C.map((c) => this.insts.get(c.id)!.dev.room)); for (const r of v.floor.rooms) { if (!has.has(r.id)) { const q = this.centroid(r.poly), w = v.w(q[0], q[1]), [a, b] = f(w[0], w[1]), X = [[a, b], ...r.poly.slice(0, -1).map((p) => { const z = v.w(p[0], p[1]), e = f(z[0], z[1]); return [e[0] * 0.5 + a * 0.5, e[1] * 0.5 + b * 0.5] })]; if (X.filter(([i, j]) => im.data[((j | 0) * cv.width + (i | 0)) * 4 + 3] > 20).length < X.length * 0.5) continue } y.beginPath(); r.poly.forEach((p, i) => { const w = v.w(p[0], p[1]), [a, b] = f(w[0], w[1]); i ? y.lineTo(a, b) : y.moveTo(a, b) }); y.fill() }
      const R = y.getImageData(0, 0, cv.width, cv.height).data, dummy = 0; void dummy; let tot = 0, cov = 0; for (let i = 0; i < R.length; i += 4) if (R[i + 3] > 128) { tot++; if (im.data[i + 3] > 20) cov++; else if (blind) { const px = (i / 4) % cv.width, py = (i / 4 / cv.width) | 0; const h = (px + py) % 12 < 4; im.data[i] = 226; im.data[i + 1] = 92; im.data[i + 2] = 70; im.data[i + 3] = h ? 120 : 26 } }
      x.putImageData(im, 0, 0); const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; const pl = new T.Mesh(new T.PlaneGeometry(cv.width / k, cv.height / k).rotateX(-HP), new T.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false })); pl.position.set(m.x0 + cv.width / k / 2, v.group.position.y + 0.03, m.z0 + cv.height / k / 2); pl.renderOrder = 6; this.fovG.add(pl); this.fovG.add(this.fat(E, 0x57c4ff, 1.4, 0.75, true)); res.push({ floor: v.floor.id, cover: cov / k / k, total: tot / k / k })
    }
    this.inv(3); return res
  }
  /** 카메라에 비칠 화면을 실제 3D에서 그려 온다 */
  camShot(c: Cam, w = 480, h = 270): HTMLCanvasElement | null {
    const I = this.insts.get(c.id); if (!I) return null; const { p, v } = this.camPose(c), dir = new T.Vector3(Math.cos(c.pan) * Math.cos(c.tilt), -Math.sin(c.tilt), -Math.sin(c.pan) * Math.cos(c.tilt)), cam = new T.PerspectiveCamera(clamp((c.v * 180) / Math.PI, 8, 120), w / h, 0.02, 200); cam.position.copy(p).add(v.group.position).addScaledVector(dir, 0.05); cam.lookAt(cam.position.clone().add(dir))
    const vis = this.fl.map((f) => f.group.visible), o = [this.over.visible, this.fovG.visible, v.labels.visible, v.ceiling.visible, v.walls.visible, v.sheet.visible, v.conduits.visible, v.wires.visible], I0 = this.inside, big = G.uBig.value, clip = this.clips, cut = v.u.uCut.value, al = v.mats.paint.opacity; this.fl.forEach((f) => (f.group.visible = f === v)); this.over.visible = this.fovG.visible = v.labels.visible = v.sheet.visible = v.conduits.visible = v.wires.visible = false; v.ceiling.visible = v.walls.visible = true; const op = v.openings.visible; v.openings.visible = true; this.wallAlpha(v, 1); G.uBig.value = 0; v.u.uCut.value = 99; const cp = this.clips; this.clips = []; this.fl.forEach((f) => f.group.traverse((q: any) => { if (q.material) q.material.clippingPlanes = null })); this.inside = 1; this.light(); I.meshes.forEach((m) => (m.visible = false))
    const rt = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, samples: 4 }); this.r.setRenderTarget(rt); this.r.clear(); this.r.render(this.scene, cam); const buf = new Uint16Array(w * h * 4); this.r.readRenderTargetPixels(rt, 0, 0, w, h, buf); this.r.setRenderTarget(null); rt.dispose()
    I.meshes.forEach((m) => (m.visible = true)); this.fl.forEach((f, i) => (f.group.visible = vis[i])); [this.over.visible, this.fovG.visible, v.labels.visible, v.ceiling.visible, v.walls.visible, v.sheet.visible, v.conduits.visible, v.wires.visible] = o; v.openings.visible = op; this.wallAlpha(v, al); G.uBig.value = big; v.u.uCut.value = cut; this.clips = clip; void cp; this.section(); this.inside = I0; this.light(); this.inv(3)
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const x = cv.getContext('2d')!, im = x.createImageData(w, h), H = T.DataUtils.fromHalfFloat; for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) { const s = ((h - 1 - y) * w + i) * 4, d = (y * w + i) * 4; for (let k = 0; k < 3; k++) { let q = H(buf[s + k]) * 1.05; q = q < 0.7 ? q : 0.7 + (1 - Math.exp(-(q - 0.7) / 0.3)) * 0.3; im.data[d + k] = 255 * (q <= 0.0031308 ? q * 12.92 : 1.055 * Math.pow(q, 1 / 2.4) - 0.055) } im.data[d + 3] = 255 } x.putImageData(im, 0, 0); return cv
  }
  // ---------------------------------------------------------------- 생성 애니메이션
  nb() { return Math.max(1, this.fl.filter((v) => !v.floor.out).length) }
  timeline() {
    this.seg = []; let t = 0; const add = (stage: number, f: number, d: number) => { this.seg.push({ t0: t, d, stage, f }); t += d }
    DUR.forEach((d, i) => add(i, 0, d)); const n = this.nb(), k = n > 1 ? Math.min(1, 14 / ((n - 1) * 6)) : 1; for (let i = 1; i < n; i++) { add(10, i, 2 * k); add(11, i, 4.4 * k) } add(12, n - 1, 2.4); this.total = t
  }
  start() { this.camUser = false; this.sel = null; this.select(null); this.hi.clear(); this.hiC.clear(); this.time = 0; this.play = true; this.clock.getDelta(); this.seek(0); this.inv() }
  setPlay(p: boolean) { if (p && (this.time < 0 || this.time >= this.total)) return this.start(); this.play = p; this.clock.getDelta(); this.cb.time(this.time, this.stageAt(this.time), p); this.inv() }
  stop() { this.play = false; this.time = -1; this.vis(); this.cb.time(-1, 12, false); this.home() }
  stageAt(t: number) { let s = 0; for (const q of this.seg) if (t >= q.t0 - 1e-6) s = q.stage; return s }
  jump(dir: number) { const i = this.seg.findIndex((q) => this.time < q.t0 + q.d - 1e-3), k = clamp((i < 0 ? this.seg.length - 1 : i) + dir, 0, this.seg.length - 1); this.play = false; this.seek(dir < 0 && this.time - this.seg[Math.max(0, i)].t0 > 0.4 ? this.seg[Math.max(0, i)].t0 : this.seg[k].t0); this.cb.time(this.time, this.stageAt(this.time), false) }
  /** t초 시점의 장면을 항상 똑같이 만든다(앞뒤로 자유롭게 이동 가능) */
  seek(t: number) {
    t = clamp(t, 0, this.total); this.time = t; const P = (stage: number, f: number) => { const q = this.seg.find((s) => s.stage === stage && s.f === f); return q ? clamp((t - q.t0) / q.d, 0, 1) : 0 }, o = this.opt; G.uBig.value = 13
    if (t >= this.total) { this.vis(); this.cb.time(t, 12, this.play); this.inv(3); return }
    const fin = ease(P(12, this.nb() - 1))
    this.fl.forEach((v, i) => {
      let w, op, ce, pa, co, wi, sw, la; if (!i) { w = P(2, 0); op = P(3, 0); ce = P(4, 0); pa = P(5, 0); co = P(6, 0); wi = P(7, 0); sw = P(8, 0); la = P(9, 0) } else { const g = P(11, i), s = (a: number, b: number) => clamp((g - a) / (b - a), 0, 1); w = s(0, 0.45); op = s(0.35, 0.55); ce = s(0.5, 0.65); pa = s(0.55, 0.7); co = s(0.6, 0.82); wi = 0; sw = s(0.7, 0.9); la = s(0.8, 1) }
      const mv = i ? ease(P(10, i)) : 1, y = this.floorY(i, o.explode); v.group.visible = (i === 0 || mv > 0) && (!v.floor.out || !i); v.group.position.set((1 - mv) * this.rad * 1.7, i ? (this.fl[0].base + 0.02) * (1 - mv) + y * mv + Math.sin(mv * Math.PI) * 2.5 : y, 0); v.u.uFY.value = v.group.position.y
      v.u.uRise.value = w; v.u.uCut.value = 99; this.wallAlpha(v, 1); v.walls.visible = v.columns.visible = w > 0; v.slab.visible = w > 0; v.openings.visible = op > 0; v.openings.scale.y = Math.max(0.001, ease(op)); v.stairs.visible = w > 0.6
      const cv = ce > 0 && ce < 1 ? Math.sin(ce * Math.PI) : 0; v.ceiling.visible = true; v.cover.visible = cv > 0.02; this.coverMesh(v, cv)
      v.pops[0].value = pa; v.pops[1].value = sw; v.pops[2].value = la; v.devices.visible = pa > 0
      v.conduits.visible = co > 0; let k = 0; const n = v.circ.size; for (const q of v.circ.values()) { const c = q.mesh.geometry.attributes.position.count, a = clamp(co * 1.6 - (k++ / Math.max(1, n)) * 0.6, 0, 1); q.mesh.geometry.setDrawRange(0, Math.floor((c * a) / 48) * 48); const m = q.mesh.material as T.MeshStandardMaterial; m.transparent = wi > 0 || fin > 0 || co < 1; m.opacity = (1 - 0.6 * ease(wi)) * (1 - fin * (o.conduit ? 0 : 1)); m.emissive.set(wi > 0 && wi < 1 ? 0x0a4a2a : 0); q.mesh.visible = q.mesh.geometry.drawRange.count > 0 && m.opacity > 0.02; if (q.wire) q.wire.visible = wi > 0 && fin < 0.5 }
      if (wi > 0 && !i) for (const id of v.circ.keys()) { const g = this.wiresOf(v, id)!; g.visible = fin < 0.5; for (const c of g.children as T.Mesh[]) { const N = c.geometry.attributes.position.count; c.geometry.setDrawRange(0, Math.floor((N * wi) / 36) * 36) } }
      v.wires.visible = wi > 0
      const cs = this.curSheet.get(v.floor.id); for (const [id, s] of v.sheets) { s.group.visible = id === cs; s.setOpacity(i || w > 0 ? Math.max(o.sheetOp, 1 - w) : 1); s.showPaper(i === 0 || P(11, i) < 0.12) }
    })
    if (!this.camUser) {
      const tilt = ease(P(1, 0)), sp = t / this.total, i = this.fl.findIndex((_, j) => j > 0 && P(11, j) < 1 && P(10, j) > 0), up = this.fl.length > 1 ? (i > 0 ? this.floorY(i) : t > (this.seg.find((s) => s.stage === 10)?.t0 ?? 1e9) ? this.floorY(this.fl.length - 1) : 0) : 0, tg = new T.Vector3(0, up * 0.45 + 0.4 * tilt, 0); this.ty += (tg.y - this.ty) * (this.play ? 0.04 : 1)
      const pol = 0.001 + tilt * (0.98 - 0.1 * Math.sin(sp * 4)), az = tilt * (-0.35 + sp * 1.15), dist = this.fit(1.16 - 0.14 * tilt + (this.fl.length > 1 ? 0.25 * ease((t - (this.seg.find((s) => s.stage === 10)?.t0 ?? 1e9)) / 2) : 0) + 0.02 * this.fl.length * fin)
      tg.y = this.ty; this.cam.position.setFromSphericalCoords(dist, pol, az).add(tg); this.ctl.target.copy(tg); this.cam.lookAt(tg)
    }
    this.r.shadowMap.needsUpdate = true; this.cb.time(t, this.stageAt(t), this.play); this.inv(1)
  }
  ty = 0
  coverMesh(v: FV, a: number) { if (!v.cover.children.length) { for (const o of v.floor.outline) { const g = new T.ShapeGeometry(new T.Shape(o.slice(0, -1).map((p) => { const q = v.w(p[0], p[1]); return new T.Vector2(q[0], -q[1]) }))); g.rotateX(-HP); const m = new T.Mesh(g, new T.MeshStandardMaterial({ color: 0xe6e5df, roughness: 0.9, transparent: true, side: T.DoubleSide, depthWrite: false })); m.position.y = v.floor.ceil / 1000; m.renderOrder = 7; v.cover.add(m) } } for (const m of v.cover.children as T.Mesh[]) (m.material as T.MeshStandardMaterial).opacity = a * 0.82; v.cover.position.y = (1 - Math.min(1, a * 1.4)) * 1.2 }
  // ---------------------------------------------------------------- 그림 저장·실사
  shot(w = 1600, h = 1000, type = 'image/jpeg') { this.cam.clearViewOffset(); const dpr = this.r.getPixelRatio(), s = this.r.getSize(new T.Vector2()), a = this.cam.aspect; this.r.setPixelRatio(1); this.r.setSize(w, h, false); this.comp?.setPixelRatio(1); this.comp?.setSize(w, h); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); this.r.shadowMap.needsUpdate = true; this.draw(); this.draw(); const u = this.canvas.toDataURL(type, 0.9); this.r.setPixelRatio(dpr); this.r.setSize(s.x, s.y, false); this.comp?.setPixelRatio(dpr); this.comp?.setSize(s.x, s.y); this.cam.aspect = a; this.resize(); this.inv(4); return u }
  /** 출력용 정해진 화면들(전체 + 층별) */
  shots() { const o = { ...this.opt }, cp = this.cam.position.clone(), ct = this.ctl.target.clone(), w = this.walk, out: { title: string; url: string }[] = []; if (w) this.setWalk(false); const T0 = this.time; this.time = -1; const go = (t: string, q: Partial<ViewOpts>) => { this.apply({ ...o, only: '', cut: 0, cutX: 0, cutZ: 0, wall: 1, walls: true, night: false, ...q }); this.home(false); this.draw(); out.push({ title: t, url: this.shot(1500, 940) }) }; go('전체', { floor: 0, explode: 0.8 }); for (const f of this.M.floors.slice(0, 6)) go(f.name, { floor: f.id }); this.apply(o); this.time = T0; this.fly = null; this.cam.position.copy(cp); this.ctl.target.copy(ct); this.ctl.update(); return out }
  clear() { this.stopPT(); for (const v of this.fl) { for (const s of v.sheets.values()) s.dispose(); v.lm.dispose(); v.group.traverse((o: any) => { if (o.geometry) o.geometry.dispose() }); v.group.removeFromParent() } this.fl = []; this.insts.clear(); this.drop([...this.lbls]); this.dimLbl = []; this.mLbl = []; this.dimLines = this.selBox = undefined; this.fovG.clear(); this.curSheet.clear(); this.rings = [] }
  stopPT() { this.pt?.stop(); this.pt = null }
  dispose() { this.dead = true; this.clear(); cancelAnimationFrame(this.raf); this.ro.disconnect(); this.ctl.dispose(); removeEventListener('keydown', this.kd); removeEventListener('keyup', this.ku); this.comp?.dispose(); this.r.dispose() }
}
