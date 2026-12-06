// 도면을 3D 로 본다. 평면 선은 바닥에, 닫힌 영역(방·기구)은 벽처럼 높이를 주어 세운다.
// Three.js 한 개만 더 쓰고, 도면 데이터는 cadgeo 가 만든 기하를 그대로 쓴다.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { t } from './i18n.js';
import { el, toast } from './ui.js';
import { aggregateGeo } from './cadgeo.js';

const HEIGHTS = [
  { label: '2.4 m', mm: 2400 },
  { label: '3.0 m', mm: 3000 },
  { label: '벽 없이', mm: 0 },
];

/**
 * @param {object} o
 *  model   — buildModel() 결과
 *  unitMm  — 도면 1단위 = 몇 mm
 *  name    — 도면 이름
 */
export function showCad3d({ model, unitMm, name }) {
  const geo = aggregateGeo(model);
  const b = geo.bbox;
  if (!b) { toast(t('3D 로 볼 내용이 없습니다')); return null; }
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  const size = Math.max(b.x1 - b.x0, b.y1 - b.y0) || 1000;

  const back = el('div', 'cad3d');
  const bar = el('div', 'cad3d-bar');
  bar.appendChild(el('span', 'cad3d-title', t('3D 보기') + (name ? ' · ' + name : '')));
  const close = el('button', 'btn', t('닫기'));
  bar.appendChild(close);
  back.appendChild(bar);
  const cv = document.createElement('canvas');
  cv.className = 'cad3d-canvas';
  back.appendChild(cv);
  const tools = el('div', 'cad3d-tools');
  const hint = el('div', 'cad3d-hint', t('한 손가락으로 돌리고, 두 손가락으로 확대·이동합니다'));
  back.appendChild(hint);
  back.appendChild(tools);
  document.body.appendChild(back);

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true });
  } catch (e) {
    back.remove();
    toast(t('이 기기에서는 3D 보기를 쓸 수 없습니다(WebGL 없음)'));
    return null;
  }
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x10161c);
  const camera = new THREE.PerspectiveCamera(50, 1, size / 5000, size * 60);
  camera.position.set(cx + size * 0.55, size * 1.35, cy + size * 1.15);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.set(cx, size * 0.02, cy);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI / 2 - 0.04;
  controls.minDistance = size * 0.04;
  controls.maxDistance = size * 8;
  controls.update();

  scene.add(new THREE.HemisphereLight(0xffffff, 0x2a3540, 0.85));
  const sun = new THREE.DirectionalLight(0xffffff, 1.25);
  sun.position.set(cx + size, size * 2, cy + size);
  scene.add(sun);
  const fill = new THREE.DirectionalLight(0xbcd4e6, 0.6);
  fill.position.set(cx - size, size * 0.7, cy - size);
  scene.add(fill);

  const group = new THREE.Group();
  scene.add(group);

  // ── 바닥 선(도면 선) ─────────────────────────────────────────────
  const segs = geo.segs;
  const step = Math.max(1, Math.ceil(segs.length / 120000));
  const positions = new Float32Array(Math.ceil(segs.length / step) * 6);
  let p = 0;
  for (let i = 0; i < segs.length; i += step) {
    const s = segs[i];
    positions[p++] = s[0]; positions[p++] = 0; positions[p++] = s[1];
    positions[p++] = s[2]; positions[p++] = 0; positions[p++] = s[3];
  }
  const lg = new THREE.BufferGeometry();
  lg.setAttribute('position', new THREE.BufferAttribute(positions.subarray(0, p), 3));
  group.add(new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0xd6e4f0, transparent: true, opacity: 0.95 })));

  // ── 벽체: 닫힌 영역(방·외곽)의 변과 WALL 레이어 선을 두께 있는 벽으로 세운다 ──
  const wallMat = new THREE.MeshStandardMaterial({ color: 0xe3ebf2, roughness: 0.9, metalness: 0.03, side: THREE.DoubleSide });
  const floorMat = new THREE.MeshStandardMaterial({ color: 0x2b3a46, roughness: 1, metalness: 0, side: THREE.DoubleSide });
  let wallGroup = null;
  const isWallLayer = (name) => /wall|벽|a-wall/i.test(String(name || ''));
  function wallSegments() {
    const out = [];
    const polys = geo.closed
      .map((pts) => {
        let a = 0;
        for (let i = 0; i < pts.length; i++) { const q = pts[i], r = pts[(i + 1) % pts.length]; a += q.x * r.y - r.x * q.y; }
        return { pts, area: Math.abs(a) / 2 };
      })
      .filter((x) => x.area > size * size * 1e-7)
      .sort((x, y) => y.area - x.area)
      .slice(0, 300);
    for (const poly of polys) {
      for (let i = 0; i < poly.pts.length; i++) {
        const a = poly.pts[i], b = poly.pts[(i + 1) % poly.pts.length];
        if (Math.hypot(b.x - a.x, b.y - a.y) > size * 1e-4) out.push([a.x, a.y, b.x, b.y]);
      }
    }
    for (const it of model.items) {
      if (!isWallLayer(it.layer)) continue;
      for (const s of it.geo.segs) out.push(s);
    }
    return out;
  }
  function buildWalls(heightMm) {
    if (wallGroup) { group.remove(wallGroup); wallGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); wallGroup = null; }
    wallGroup = new THREE.Group();
    const hUnits = (heightMm || 0) / (unitMm || 1);
    // 바닥: 가장 큰 닫힌 영역을 평평한 판으로 깔아 준다.
    const big = geo.closed
      .map((pts) => { let a = 0; for (let i = 0; i < pts.length; i++) { const q = pts[i], r = pts[(i + 1) % pts.length]; a += q.x * r.y - r.x * q.y; } return { pts, area: Math.abs(a) / 2 }; })
      .sort((x, y) => y.area - x.area)[0];
    if (big) {
      const shape = new THREE.Shape();
      big.pts.forEach((q, i) => { const x = q.x, y = -q.y; if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y); });
      shape.closePath();
      const floor = new THREE.Mesh(new THREE.ShapeGeometry(shape), floorMat);
      floor.rotation.x = -Math.PI / 2;
      floor.position.y = -hUnits * 0.002;
      wallGroup.add(floor);
    }
    if (!(hUnits > 0)) { group.add(wallGroup); return; }
    const segs2 = wallSegments();
    if (segs2.length > 2600) { group.add(wallGroup); return; } // 너무 많으면 선만 보여 준다
    const t = Math.max(size * 0.006, 1);
    if (0) console.log('[3d] segs', segs2.length, 'size', size, 't', t, 'h', hUnits, 'closed', geo.closed.length);
    for (const [x1, y1, x2, y2] of segs2) {
      const dx = x2 - x1, dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (!len) continue;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(len + t * 0.6, hUnits, t), wallMat);
      mesh.position.set((x1 + x2) / 2, hUnits / 2, (y1 + y2) / 2);
      mesh.rotation.y = -Math.atan2(dy, dx);
      wallGroup.add(mesh);
    }
    group.add(wallGroup);
  }

  let heightIdx = 0;
  let alive = true;
  function buildTools() {
    tools.innerHTML = '';
    for (const [i, h] of HEIGHTS.entries()) {
      const b2 = el('button', 'btn' + (i === heightIdx ? ' primary' : ''), t(h.label));
      b2.onclick = () => { heightIdx = i; buildWalls(h.mm); buildTools(); };
      tools.appendChild(b2);
    }
  }
  buildWalls(HEIGHTS[heightIdx].mm);
  buildTools();

  function resize() {
    const w = back.clientWidth || window.innerWidth;
    const h = back.clientHeight || window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(back);
  resize();

  function loop() {
    if (!alive) return;
    controls.update();
    renderer.render(scene, camera);
    requestAnimationFrame(loop);
  }
  loop();

  function cleanup() {
    alive = false;
    ro.disconnect();
    controls.dispose();
    group.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    renderer.dispose();
  }
  close.onclick = () => { cleanup(); back.remove(); };
  return { close: () => { cleanup(); back.remove(); } };
}
