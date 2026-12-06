// 도면을 WebGL(GPU)로 그린다. 수만 개 선·호·글자를 한 번에 올려 두고, 이동·확대는 카메라만 움직인다.
// 측정·글자찾기·비교·영역선택 표시는 위에 겹친 SVG(overlay)에 도면 좌표로 그린다(카메라가 바뀌면 viewBox 만 갱신).
import * as THREE from 'three';

const DPR_MAX = 1.75;
// AutoCAD 색인(ACI) 앞부분 → 화면 색. 어두운 바탕에서 검정(7)은 밝게 보여 준다.
const ACI = {
  1: '#ff5c5c', 2: '#ffe066', 3: '#5fdc8a', 4: '#5fd8e6', 5: '#6aa8ff', 6: '#d57bff', 7: '#e6e6e6',
  8: '#9aa4ad', 9: '#c8d0d8',
};
function aciColor(i) {
  if (!i || i === 7) return '#e6e6e6';
  if (ACI[i]) return ACI[i];
  if (i >= 250) return '#9aa4ad';
  // 나머지는 색상환으로 대략 맞춘다(빨강 → 보라).
  const h = ((i - 10) % 240) / 240;
  const c = new THREE.Color().setHSL(h, 0.62, 0.66);
  return '#' + c.getHexString();
}

/** 선 하나 굵기로 그리는 레이어별 LineSegments 를 만든다. 원·호는 잘게 나눠 선으로 넣는다. */
function lineGeometry(items) {
  let segs = 0;
  for (const it of items) {
    segs += it.geo.segs.length;
    segs += it.geo.circles.length * 32;
  }
  const pos = new Float32Array(segs * 6);
  let p = 0;
  const put = (x1, y1, x2, y2) => {
    pos[p++] = x1; pos[p++] = y1; pos[p++] = 0;
    pos[p++] = x2; pos[p++] = y2; pos[p++] = 0;
  };
  for (const it of items) {
    for (const s of it.geo.segs) put(s[0], s[1], s[2], s[3]);
    for (const c of it.geo.circles) {
      const n = 32;
      let px = c.cx + c.r, py = c.cy;
      for (let i = 1; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        const nx = c.cx + Math.cos(a) * c.r, ny = c.cy + Math.sin(a) * c.r;
        put(px, py, nx, ny);
        px = nx; py = ny;
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos.subarray(0, p), 3));
  return g;
}

/** 글자를 한 장의 그림(아틀라스)에 담아 네모(사각형)로 붙인다. 글자 수가 많아도 호출은 한 번이다. */
function buildTextAtlas(items) {
  const lines = []; // {text, x, y, h, layer}
  for (const it of items) {
    for (const t of it.geo.texts) {
      if (!t.text) continue;
      for (const [i, s] of String(t.text).split('\n').entries()) {
        if (!s) continue;
        lines.push({ text: s, x: t.x, y: t.y - i * t.h * 1.2, h: t.h || 2.5, layer: it.layer });
      }
    }
  }
  if (!lines.length) return null;
  const FS = 40; // 아틀라스 안 글자 크기(px)
  const canvas = document.createElement('canvas');
  canvas.width = 2048; canvas.height = 2048;
  const ctx = canvas.getContext('2d');
  ctx.font = `600 ${FS}px 'EumFont', 'Noto Sans KR', sans-serif`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = '#e8edf3';
  let cx = 2, cy = 2, rowH = FS * 1.35;
  const placed = [];
  for (const l of lines) {
    const w = Math.ceil(ctx.measureText(l.text).width) + 4;
    if (w > canvas.width - 4) { placed.push({ ...l, rect: null }); continue; } // 너무 긴 글자는 선으로만
    if (cx + w > canvas.width) { cx = 2; cy += rowH; }
    if (cy + rowH > canvas.height) { placed.push({ ...l, rect: null }); continue; }
    ctx.fillText(l.text, cx + 2, cy + FS);
    placed.push({ ...l, rect: { u0: cx / 2048, v0: 1 - (cy + rowH) / 2048, u1: (cx + w) / 2048, v1: 1 - cy / 2048, w: w - 4 } });
    cx += w + 4;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;

  // 레이어별로 사각형 두 개(삼각형 두 개)를 모은다.
  const byLayer = new Map();
  for (const l of placed) {
    if (!l.rect) continue;
    const h = l.h || 2.5;
    const qw = h * (l.rect.w / FS);
    const x0 = l.x, y0 = l.y - h * 0.25, x1 = x0 + qw, y1 = y0 + h;
    const { u0, v0, u1, v1 } = l.rect;
    if (!byLayer.has(l.layer)) byLayer.set(l.layer, []);
    byLayer.get(l.layer).push({ x0, y0, x1, y1, u0, v0, u1, v1 });
  }
  const geos = new Map();
  for (const [layer, quads] of byLayer) {
    const pos = new Float32Array(quads.length * 18);
    const uv = new Float32Array(quads.length * 12);
    let p = 0, q = 0;
    for (const s of quads) {
      const v = [[s.x0, s.y0, s.u0, s.v0], [s.x1, s.y0, s.u1, s.v0], [s.x1, s.y1, s.u1, s.v1], [s.x0, s.y1, s.u0, s.v1]];
      for (const i of [0, 1, 2, 0, 2, 3]) {
        pos[p++] = v[i][0]; pos[p++] = v[i][1]; pos[p++] = 0;
        uv[q++] = v[i][2]; uv[q++] = v[i][3];
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geos.set(layer, g);
  }
  return { tex, geos, count: placed.length };
}

/**
 * stageEl 안에 캔버스와 겹침 SVG 를 만들고, 카메라 이동·확대·탭·드래그 선택을 맡는다.
 * model 은 parseDrawing 이 돌려준 데이터(items·bounds), layers 는 [{name,colorIndex}].
 */
export function createCadEngine(stageEl, { model, layers, background = '#1c1c1c' }) {
  const canvas = document.createElement('canvas');
  canvas.className = 'cad-canvas';
  const overlay = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  overlay.setAttribute('class', 'cad-overlay');
  const selectg = document.createElementNS(overlay.namespaceURI, 'g');
  const diffg = document.createElementNS(overlay.namespaceURI, 'g');
  const og = document.createElementNS(overlay.namespaceURI, 'g');
  const findg = document.createElementNS(overlay.namespaceURI, 'g');
  overlay.append(selectg, diffg, og, findg);
  stageEl.appendChild(canvas);
  stageEl.appendChild(overlay);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(DPR_MAX, window.devicePixelRatio || 1));
  renderer.setClearColor(0x000000, 0);
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, -1e7, 1e7);
  camera.position.set(0, 0, 1000);

  // ── 레이어별 선 ──────────────────────────────────────────────────
  const layerColor = new Map();
  for (const l of layers || []) layerColor.set(l.name, l.colorIndex);
  const byLayer = new Map();
  for (const it of model.items) {
    const name = it.layer || '0';
    if (!byLayer.has(name)) byLayer.set(name, []);
    byLayer.get(name).push(it);
  }
  const lineGroups = new Map();
  for (const [name, items] of byLayer) {
    const geo = lineGeometry(items);
    const mat = new THREE.LineBasicMaterial({ color: aciColor(layerColor.get(name) ?? items.find((i) => i.e && i.e.colorIndex)?.e.colorIndex), transparent: true, opacity: 0.95 });
    const ls = new THREE.LineSegments(geo, mat);
    ls.name = name;
    ls.frustumCulled = false;
    scene.add(ls);
    lineGroups.set(name, ls);
  }
  // ── 글자 ─────────────────────────────────────────────────────────
  const atlas = buildTextAtlas(model.items);
  if (atlas) {
    for (const [layer, geo] of atlas.geos) {
      const mat = new THREE.MeshBasicMaterial({ map: atlas.tex, transparent: true, depthTest: false, depthWrite: false, side: THREE.DoubleSide });
      const m = new THREE.Mesh(geo, mat);
      m.name = 'text:' + layer;
      m.frustumCulled = false;
      scene.add(m);
      lineGroups.set('text:' + layer, m); // 레이어 켜고 끄기에 함께 묶는다
    }
    atlas.tex.colorSpace = THREE.SRGBColorSpace;
    atlas.tex.needsUpdate = true;
  }
  // ── 점(포인트) ──────────────────────────────────────────────────
  {
    const pts = [];
    for (const it of model.items) for (const p of it.geo.pts) pts.push(p.x, p.y, 0);
    if (pts.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
      const m = new THREE.Points(g, new THREE.PointsMaterial({ color: 0xcfd8e3, size: 3, sizeAttenuation: false }));
      m.frustumCulled = false;
      scene.add(m);
    }
  }

  // ── 카메라·화면 크기 ─────────────────────────────────────────────
  let W = 1, H = 1;
  const view = { cx: 0, cy: 0, s: 1 };
  const changeHandlers = [];
  let tapHandler = null;
  let selectHandler = null;
  let selectMode = false;

  function resize() {
    const r = stageEl.getBoundingClientRect();
    W = Math.max(1, Math.round(r.width));
    H = Math.max(1, Math.round(r.height));
    renderer.setSize(W, H, false);
    applyCamera();
    render();
  }
  function applyCamera() {
    camera.left = -W / (2 * view.s);
    camera.right = W / (2 * view.s);
    camera.top = H / (2 * view.s);
    camera.bottom = -H / (2 * view.s);
    camera.position.x = view.cx;
    camera.position.y = view.cy;
    camera.updateProjectionMatrix();
    overlay.setAttribute('viewBox', `${view.cx - W / (2 * view.s)} ${-(view.cy + H / (2 * view.s))} ${W / view.s} ${H / view.s}`);
    overlay.setAttribute('width', W);
    overlay.setAttribute('height', H);
  }
  let raf = 0;
  function render() {
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; renderer.render(scene, camera); });
  }
  function notify(final) { for (const h of changeHandlers) h({ ...view, s: view.s }, final); }

  function fit(bounds, padding = 24) {
    if (!bounds) return;
    const w = Math.max(1e-6, bounds.width), h = Math.max(1e-6, bounds.height);
    view.s = Math.min((W - padding * 2) / w, (H - padding * 2) / h) || 1;
    view.cx = bounds.x + w / 2;
    view.cy = bounds.y + h / 2;
    applyCamera(); render(); notify(true);
  }
  function zoomAt(factor, px, py) {
    const ns = Math.min(1e6, Math.max(1e-9, view.s * factor));
    const k = ns / view.s;
    const wx = view.cx + (px - W / 2) / view.s;
    const wy = view.cy - (py - H / 2) / view.s;
    view.s = ns;
    view.cx = wx - (px - W / 2) / ns;
    view.cy = wy + (py - H / 2) / ns;
    applyCamera(); render();
  }

  // ── 손짓: 한 손가락 이동·두 손가락 확대/이동·탭·두 번 두드림 ─────────
  const pointers = new Map();
  let gesture = null;
  let lastTap = 0;
  let fling = 0;
  const lastMoves = [];
  let lastRect = null;

  function toContent(clientX, clientY) {
    const r = stageEl.getBoundingClientRect();
    const px = clientX - r.left, py = clientY - r.top;
    return { x: view.cx + (px - W / 2) / view.s, y: -view.cy + (py - H / 2) / view.s }; // {x, -도면y}
  }
  function drawSelectRect(a, b) {
    selectg.innerHTML = '';
    if (!a || !b) return;
    const x = Math.min(a.x, b.x), y = Math.min(a.y, b.y);
    const w = Math.abs(b.x - a.x), h = Math.abs(b.y - a.y);
    const rect = document.createElementNS(overlay.namespaceURI, 'rect');
    rect.setAttribute('x', x); rect.setAttribute('y', y);
    rect.setAttribute('width', w); rect.setAttribute('height', h);
    rect.setAttribute('class', 'cadsell');
    selectg.appendChild(rect);
    const r2 = rect.cloneNode();
    r2.setAttribute('class', 'cadsell-border');
    selectg.appendChild(r2);
  }

  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fling) { cancelAnimationFrame(fling); fling = 0; }
    lastMoves.length = 0;
    lastMoves.push({ x: e.clientX, y: e.clientY, t: performance.now() });
    if (pointers.size === 1) {
      const p = toContent(e.clientX, e.clientY);
      if (selectMode && selectHandler) {
        gesture = { kind: 'select', start: p, cur: p };
        selectHandler.start && selectHandler.start(p);
      } else {
        gesture = { kind: 'pan', sx: e.clientX, sy: e.clientY, cx: view.cx, cy: view.cy, moved: false, t: Date.now() };
      }
    } else if (pointers.size === 2) {
      if (gesture && gesture.kind === 'select') { selectg.innerHTML = ''; selectHandler && selectHandler.cancel && selectHandler.cancel(); }
      const [a, b] = [...pointers.values()];
      gesture = { kind: 'pinch', d: Math.hypot(a.x - b.x, a.y - b.y), mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, s: view.s, cx: view.cx, cy: view.cy };
      const r = stageEl.getBoundingClientRect();
      const mx = gesture.mid.x - r.left, my = gesture.mid.y - r.top;
      gesture.wx = view.cx + (mx - W / 2) / view.s;
      gesture.wy = view.cy - (my - H / 2) / view.s;
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId) || !gesture) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture.kind === 'pinch' && pointers.size >= 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const r = stageEl.getBoundingClientRect();
      const mx = gesture.mid.x - r.left, my = gesture.mid.y - r.top;
      const ns = Math.min(1e6, Math.max(1e-9, gesture.s * d / gesture.d));
      view.s = ns;
      view.cx = gesture.wx - (mx - W / 2) / ns;
      view.cy = gesture.wy + (my - H / 2) / ns;
      applyCamera(); render(); notify(false);
    } else if (gesture.kind === 'pan') {
      let dx = e.clientX - gesture.sx, dy = e.clientY - gesture.sy;
      if (!gesture.moved && Math.hypot(dx, dy) > 5) gesture.moved = true;
      if (gesture.moved) {
        view.cx = gesture.cx - dx / view.s;
        view.cy = gesture.cy + dy / view.s;
        applyCamera(); render(); notify(false);
        lastMoves.push({ x: e.clientX, y: e.clientY, t: performance.now() });
        if (lastMoves.length > 6) lastMoves.shift();
      }
    } else if (gesture.kind === 'select') {
      gesture.cur = toContent(e.clientX, e.clientY);
      lastRect = { a: gesture.start, b: gesture.cur };
      drawSelectRect(lastRect.a, lastRect.b);
      selectHandler && selectHandler.move && selectHandler.move(lastRect);
    }
  });

  function up(e) {
    if (!pointers.has(e.pointerId)) return;
    pointers.delete(e.pointerId);
    if (!gesture) return;
    if (gesture.kind === 'pan' && pointers.size === 0) {
      if (gesture.moved) {
        notify(true);
        const now = performance.now();
        const past = lastMoves.find((m) => now - m.t < 120);
        if (past && now - past.t > 0) {
          let vx = -(e.clientX - past.x) / (now - past.t), vy = (e.clientY - past.y) / (now - past.t);
          if (Math.hypot(vx, vy) > 0.05) {
            let last = now;
            const step = (t2) => {
              const dt = Math.min(50, t2 - last); last = t2;
              view.cx += vx * dt / view.s; view.cy += vy * dt / view.s;
              const k = Math.pow(0.994, dt); vx *= k; vy *= k;
              applyCamera(); render();
              if (Math.hypot(vx, vy) > 0.02) fling = requestAnimationFrame(step); else { fling = 0; notify(true); }
            };
            fling = requestAnimationFrame(step);
          }
        }
      } else if (Date.now() - gesture.t < 500 && e.type !== 'pointercancel') {
        const r = stageEl.getBoundingClientRect();
        const px = e.clientX - r.left, py = e.clientY - r.top;
        const consumed = tapHandler && tapHandler(toContent(e.clientX, e.clientY), e);
        if (consumed) lastTap = 0;
        else if (Date.now() - lastTap < 300) { zoomAt(2.2, px, py); notify(true); lastTap = 0; }
        else lastTap = Date.now();
      }
      gesture = null;
    } else if (gesture.kind === 'select') {
      if (e.type === 'pointercancel') { selectg.innerHTML = ''; selectHandler && selectHandler.cancel && selectHandler.cancel(); }
      else {
        const end = toContent(e.clientX, e.clientY);
        const a = gesture.start, b = end;
        // 겹침 좌표(y 아래) → 도면 좌표(y 위)로 돌려준다.
        const rect = { x0: Math.min(a.x, b.x), y0: Math.min(-a.y, -b.y), x1: Math.max(a.x, b.x), y1: Math.max(-a.y, -b.y) };
        selectHandler && selectHandler.end && selectHandler.end(rect);
      }
      gesture = null;
    } else if (gesture.kind === 'pinch' && pointers.size < 2) {
      notify(true);
      gesture = pointers.size === 1 ? { kind: 'pan', sx: [...pointers.values()][0].x, sy: [...pointers.values()][0].y, cx: view.cx, cy: view.cy, moved: true, t: 0 } : null;
    }
  }
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const r = stageEl.getBoundingClientRect();
    zoomAt(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top);
    notify(true);
  }, { passive: false });

  const ro = new ResizeObserver(() => resize());
  ro.observe(stageEl);
  resize();
  if (model.bounds) fit(model.bounds); else { applyCamera(); render(); }

  return {
    canvas,
    overlay,
    og,
    findg,
    diffg,
    selectg,
    /** measure.js 가 쓰는 무대 모양: 화면 = 내용좌표*scale + (tx,ty) */
    get transform() { return { s: view.s, tx: W / 2 - view.cx * view.s, ty: H / 2 + view.cy * view.s }; },
    get scale() { return view.s; },
    get width() { return W; },
    get height() { return H; },
    toContent,
    worldPerPx: () => 1 / view.s,
    /** 내용 좌표(겹침 SVG 좌표) 상자를 화면 가운데로 */
    set({ s, tx, ty }) {
      if (s) view.s = Math.max(1e-9, s);
      if (tx != null) view.cx = (W / 2 - tx) / view.s;
      if (ty != null) view.cy = -(ty - H / 2) / view.s;
      applyCamera(); render(); notify(true);
    },
    fit,
    zoomBy(f) { zoomAt(f, W / 2, H / 2); notify(true); },
    onChange(h) { changeHandlers.push(h); },
    setTapHandler(h) { tapHandler = h; },
    setSelectMode(on) { selectMode = !!on; if (!on) selectg.innerHTML = ''; },
    isSelectMode: () => selectMode,
    setSelectHandler(h) { selectHandler = h; },
    setLayerVisible(name, on) {
      const a = lineGroups.get(name), t = lineGroups.get('text:' + name);
      if (a) a.visible = !!on;
      if (t) t.visible = !!on;
      render();
    },
    render,
    destroy() {
      ro.disconnect();
      if (fling) cancelAnimationFrame(fling);
      if (raf) cancelAnimationFrame(raf);
      scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) { if (o.material.map) o.material.map.dispose(); o.material.dispose(); }
      });
      renderer.dispose();
      canvas.remove(); overlay.remove();
    },
  };
}
