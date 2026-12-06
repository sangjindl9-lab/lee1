// 3D 모델 파일 보기: OBJ·STL·PLY·GLTF/GLB·FBX·3DS·DAE·WRL·OFF·3MF·STEP·IGES.
// three.js 로 GPU 에 그린다. 한 손가락 회전, 두 손가락 확대·이동, 맞춤·와이어프레임·배경.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { STLLoader } from 'three/examples/jsm/loaders/STLLoader.js';
import { PLYLoader } from 'three/examples/jsm/loaders/PLYLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { TDSLoader } from 'three/examples/jsm/loaders/TDSLoader.js';
import { ColladaLoader } from 'three/examples/jsm/loaders/ColladaLoader.js';
import { VRMLLoader } from 'three/examples/jsm/loaders/VRMLLoader.js';
import { ThreeMFLoader } from 'three/examples/jsm/loaders/3MFLoader.js';
import { t } from './i18n.js';
import { el, toast, ask } from './ui.js';
import { ico } from './icons.js';

const extOf = (n) => (String(n || '').match(/\.([a-z0-9]+)$/i) || [, ''])[1].toLowerCase();

/** OFF(GeomView) 글자를 three 의 BufferGeometry 로. */
function parseOff(text) {
  const lines = text.split(/\r?\n/).map((s) => s.trim()).filter((s) => s && !s.startsWith('#'));
  let i = 0;
  if (/^(COFF|OFF|NOFF|CNOFF)$/i.test(lines[0] || '')) i = 1;
  const head = (lines[i++] || '').split(/\s+/).map(Number);
  const nv = head[0] | 0, nf = head[1] | 0;
  const pos = new Float32Array(nv * 3);
  for (let v = 0; v < nv; v++) {
    const p = (lines[i++] || '').split(/\s+/).map(Number);
    pos[v * 3] = p[0] || 0; pos[v * 3 + 1] = p[1] || 0; pos[v * 3 + 2] = p[2] || 0;
  }
  const idx = [];
  for (let f = 0; f < nf; f++) {
    const p = (lines[i++] || '').split(/\s+/).map(Number);
    const n = p[0] | 0;
    for (let k = 2; k < n; k++) idx.push(p[1], p[k], p[k + 1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  if (idx.length) g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** STEP·IGES 는 OpenCascade(WASM)로 삼각형을 뽑는다. 필요할 때만 내려받는다. */
let occtPromise = null;
function loadOcct() {
  if (!occtPromise) {
    occtPromise = import('occt-import-js').then((m) => (m.default || m)({ locateFile: (f) => './' + f }));
  }
  return occtPromise;
}

async function parseFile(bytes, name) {
  const ext = extOf(name);
  const buf = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const text = () => new TextDecoder('utf-8').decode(bytes);
  const obj3d = (g) => { const s = new THREE.Scene(); if (g) s.add(g); return s; };

  switch (ext) {
    case 'obj': return obj3d(new OBJLoader().parse(text()));
    case 'stl': return obj3d(new THREE.Mesh(new STLLoader().parse(buf)));
    case 'ply': return obj3d(new THREE.Mesh(new PLYLoader().parse(buf)));
    case 'gltf': case 'glb':
      return await new Promise((res, rej) => new GLTFLoader().parse(buf, './', (g) => res(g.scene || obj3d(g.scene)), rej));
    case 'fbx': return obj3d(new FBXLoader().parse(buf, './'));
    case '3ds': return obj3d(new TDSLoader().parse(buf, './'));
    case 'dae': return (new ColladaLoader().parse(text(), './') || {}).scene || obj3d(null);
    case 'wrl': case 'vrml': return obj3d(new VRMLLoader().parse(text(), './'));
    case '3mf': return obj3d(new ThreeMFLoader().parse(buf));
    case 'off': return obj3d(new THREE.Mesh(parseOff(text())));
    case 'step': case 'stp': case 'iges': case 'igs': case 'brep': {
      const occt = await loadOcct();
      const r = ext === 'brep' ? occt.ReadBrepFile(new Uint8Array(buf), null)
        : (ext === 'step' || ext === 'stp') ? occt.ReadStepFile(new Uint8Array(buf), null)
        : occt.ReadIgesFile(new Uint8Array(buf), null);
      if (!r || !r.success || !r.meshes || !r.meshes.length) throw new Error(t('모델을 읽지 못했습니다.'));
      const group = new THREE.Group();
      for (const m of r.meshes) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(m.attributes.position.array), 3));
        if (m.attributes.normal) g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(m.attributes.normal.array), 3));
        if (m.index) g.setIndex(new THREE.BufferAttribute(new Uint32Array(m.index.array), 1));
        let c = m.color ? new THREE.Color(m.color[0], m.color[1], m.color[2]) : null;
        // STEP/IGES 는 색이 없거나 검게 오는 경우가 많아, 너무 어두우면 기본 밝은 회색으로 보여 준다.
        if (c && (c.r + c.g + c.b) < 0.08) c = null;
        group.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: c || 0xcfd8e3, metalness: 0.1, roughness: 0.75, side: THREE.DoubleSide })));
      }
      return obj3d(group);
    }
    default:
      throw new Error(t('지원하지 않는 3D 파일 형식입니다: ') + (ext || '?'));
  }
}

/**
 * ctx: { stageEl, content, labelLayer, tools, setHint, name }
 */
export async function openModel3d(bytes, ctx) {
  const { stageEl, content, labelLayer, tools, setHint, name } = ctx;
  content.innerHTML = '';
  setHint(t('3D 모델을 읽는 중…'));
  const root = await parseFile(bytes, name);

  // ── 그릴 것 다듬기 ────────────────────────────────────────────────
  const meshes = [];
  root.traverse((o) => {
    if (!o.isMesh) return;
    if (o.geometry && !o.geometry.attributes.normal) o.geometry.computeVertexNormals();
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (!mats[0] || mats[0].type === 'MeshBasicMaterial') {
      o.material = new THREE.MeshStandardMaterial({ color: 0xcfd8e3, metalness: 0.12, roughness: 0.7, side: THREE.DoubleSide });
    }
    for (const m of (Array.isArray(o.material) ? o.material : [o.material])) { m.side = THREE.DoubleSide; m.userData.origColor = m.color ? m.color.clone() : null; }
    meshes.push(o);
  });
  const box = new THREE.Box3().setFromObject(root);
  const sizeV = box.getSize(new THREE.Vector3());
  const size = Math.max(sizeV.x, sizeV.y, sizeV.z) || 1;
  if (!isFinite(size) || size <= 0) throw new Error(t('모델에 그릴 내용이 없습니다.'));
  const center = box.getCenter(new THREE.Vector3());
  let tris = 0;
  for (const m of meshes) {
    const g = m.geometry;
    tris += g.index ? g.index.count / 3 : (g.attributes.position ? g.attributes.position.count / 3 : 0);
  }

  // ── 화면 ─────────────────────────────────────────────────────────
  const canvas = document.createElement('canvas');
  canvas.className = 'model3d-canvas';
  stageEl.classList.add('model3d-stage');
  stageEl.appendChild(canvas);
  content.innerHTML = '';
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const scene = new THREE.Scene();
  scene.add(root);
  const lightBg = new THREE.Color(0xeef2f6), darkBg = new THREE.Color(0x1c2229);
  scene.background = darkBg;
  const camera = new THREE.PerspectiveCamera(48, 1, size / 2000, size * 40);
  // 화면 비율(세로가 긴 휴대폰)까지 넣어 모델이 화면에 꽉 차게 거리를 잡는다.
  const radius = box.getBoundingSphere(new THREE.Sphere()).radius || size / 2;
  const camDist = () => {
    const v = camera.fov * Math.PI / 180;
    const h = 2 * Math.atan(Math.tan(v / 2) * Math.max(0.2, camera.aspect));
    return radius / Math.sin(Math.min(v, h) / 2) * 1.25;
  };
  function placeCamera() {
    const d = camDist();
    const dir = new THREE.Vector3(0.62, 0.85, 1).normalize();
    camera.position.copy(center).addScaledVector(dir, d);
    camera.lookAt(center);
    camera.updateProjectionMatrix();
  }
  camera.position.set(center.x + size * 0.9, center.y + size * 1.1, center.z + size * 1.3);
  camera.lookAt(center);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(center);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.minDistance = size * 0.02;
  controls.maxDistance = size * 12;
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };
  controls.update();

  scene.add(new THREE.HemisphereLight(0xffffff, 0x33404d, 1.1));
  const key = new THREE.DirectionalLight(0xffffff, 1.6);
  key.position.set(center.x + size, center.y + size * 1.5, center.z + size);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xbcd4e6, 0.7);
  fill.position.set(center.x - size, center.y + size * 0.5, center.z - size);
  scene.add(fill);
  const grid = new THREE.GridHelper(size * 3, 24, 0x516273, 0x36414c);
  grid.position.set(center.x, box.min.y, center.z);
  scene.add(grid);

  function resize() {
    const r = stageEl.getBoundingClientRect();
    const w = Math.max(1, r.width), h = Math.max(1, r.height);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(stageEl);
  resize();
  placeCamera();

  let alive = true;
  function loop() {
    if (!alive) return;
    controls.update();
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  }
  loop();

  function fit() {
    controls.target.copy(center);
    placeCamera();
    controls.update();
  }
  let wire = false;
  function setWire(on) {
    wire = on;
    for (const m of meshes) for (const mat of (Array.isArray(m.material) ? m.material : [m.material])) mat.wireframe = on;
    updateTools();
  }
  let light = false;
  function setBg(on) {
    light = on;
    scene.background = on ? lightBg : darkBg;
    grid.material.opacity = on ? 0.5 : 1;
    grid.material.transparent = true;
    stageEl.classList.toggle('light3d', on);
    updateTools();
  }

  const btn = (label, icon, on, cls) => { const b = el('button', 'tool' + (cls ? ' ' + cls : '')); b.innerHTML = `<span class="ic">${ico(icon)}</span>${label}`; b.onclick = on; return b; };
  function updateTools() {
    tools.innerHTML = '';
    tools.appendChild(btn(t('회전'), '✋', () => { controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN }; updateTools(); }, 'on'));
    tools.appendChild(btn(t('맞춤'), '⤢', fit));
    tools.appendChild(btn(t('와이어'), '▦', () => setWire(!wire), wire ? 'on' : ''));
    tools.appendChild(btn(t('배경'), '◐', () => setBg(!light), light ? 'on' : ''));
    tools.appendChild(btn(t('정보'), 'ℹ', showInfo));
  }
  async function showInfo() {
    await ask(name, [
      { name: 'a', label: t('형식'), value: extOf(name).toUpperCase() },
      { name: 'b', label: t('크기'), value: `${sizeV.x.toFixed(1)} × ${sizeV.y.toFixed(1)} × ${sizeV.z.toFixed(1)}` },
      { name: 'c', label: t('삼각형'), value: Math.round(tris).toLocaleString() },
      { name: 'd', label: t('부품(메시)'), value: String(meshes.length) },
    ], t('닫기'));
  }
  updateTools();
  setHint(t('한 손가락으로 돌리고, 두 손가락으로 확대·이동합니다'));
  toast(t('3D 모델 · 삼각형 {n}개', { n: Math.round(tris).toLocaleString() }));

  return {
    type: 'model',
    dirty: () => false,
    async more() {
      const pick = await (await import('./ui.js')).menu([
        { label: t('모델 맞춤'), icon: '⤢', id: 'fit' },
        { label: t('와이어프레임 보기'), icon: '▦', id: 'wire' },
        { label: t('배경 밝게/어둡게'), icon: '◐', id: 'bg' },
        { label: t('모델 정보'), icon: 'ℹ', id: 'info' },
      ], t('더보기'));
      if (!pick) return;
      if (pick.id === 'fit') fit();
      if (pick.id === 'wire') setWire(!wire);
      if (pick.id === 'bg') setBg(!light);
      if (pick.id === 'info') showInfo();
    },
    destroy() {
      alive = false;
      ro.disconnect();
      controls.dispose();
      root.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) for (const m of (Array.isArray(o.material) ? o.material : [o.material])) { if (m.map) m.map.dispose(); m.dispose(); } });
      grid.geometry.dispose(); grid.material.dispose();
      renderer.dispose();
      canvas.remove();
      stageEl.classList.remove('model3d-stage', 'light3d');
      labelLayer.innerHTML = '';
    },
  };
}
