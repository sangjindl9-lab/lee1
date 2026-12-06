// 도면(DWG·DXF) 엔티티를 화면·계산에 쓰는 기하(선·원·호·글자)로 바꾼다.
// SVG 그리기(cadview)와 별개로, 글자 찾기·측정 스냅·수량 산출·도면 비교·3D 보기가 같은 기하를 함께 쓴다.
import { interpolatePolyline } from '../node_modules/@mlightcad/libredwg-web/lib/svg/polyline.js';

const PI2 = Math.PI * 2;

/** MTEXT 서식 코드를 걷어내 사람이 읽는 글자만 남긴다. */
export function plainMText(s) {
  return String(s == null ? '' : s)
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\P/gi, '\n')
    .replace(/\\[LOlo]/g, '')
    .replace(/\\[Ff][^;\\]*?(?:\|[^;\\]*)*;/g, '')
    .replace(/\\[KkCcHhWwTtAa][^;\\]*;?/g, '')
    .replace(/\\[a-zA-Z]+;?/g, '')
    .replace(/%%(d|p|c|%)/gi, '')
    .replace(/\\\\/g, '\\')
    .replace(/\\~/g, ' ')
    .replace(/[{}]/g, '')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export function blockMap(db) {
  const map = new Map();
  for (const b of (db && db.tables && db.tables.BLOCK_RECORD && db.tables.BLOCK_RECORD.entries) || []) {
    if (b && b.name) map.set(b.name, b);
  }
  return map;
}

const IDENT = { x: 1, y: 1, rot: 0, tx: 0, ty: 0 };

/** INSERT 변환(이동·회전·배율)을 점 하나에 적용한다. */
function xf(t, p) {
  if (!p) return null;
  const s = t || IDENT;
  let x = p.x * s.x, y = p.y * s.y;
  if (s.rot) {
    const c = Math.cos(s.rot), sn = Math.sin(s.rot);
    const nx = x * c - y * sn, ny = x * sn + y * c;
    x = nx; y = ny;
  }
  return { x: x + s.tx, y: y + s.ty };
}

/** 안쪽 변환 t 위에 INSERT e 의 변환을 겹친다. */
function compose(t, e) {
  const base = t || IDENT;
  const a = e.insertionPoint || { x: 0, y: 0 };
  const at = xf(base, a);
  return {
    x: base.x * (e.xScale == null ? 1 : e.xScale),
    y: base.y * (e.yScale == null ? 1 : e.yScale),
    rot: base.rot + (e.rotation || 0),
    tx: at.x,
    ty: at.y,
  };
}

/** 빈 기하 그릇 */
function emptyGeo() {
  return { segs: [], circles: [], arcs: [], texts: [], pts: [], closed: [], inserts: [], bbox: null };
}
function grow(bbox, x, y) {
  if (!bbox) return { x0: x, y0: y, x1: x, y1: y };
  if (x < bbox.x0) bbox.x0 = x; if (y < bbox.y0) bbox.y0 = y;
  if (x > bbox.x1) bbox.x1 = x; if (y > bbox.y1) bbox.y1 = y;
  return bbox;
}
function pushAll(dst, src) {
  // 한 요소가 만든 선이 수만 개일 수 있어 push(...배열) 대신 하나씩 넣는다(스택 넘침 방지).
  for (let i = 0; i < src.length; i++) dst.push(src[i]);
}
function merge(dst, src) {
  if (!src) return dst;
  pushAll(dst.segs, src.segs);
  pushAll(dst.circles, src.circles);
  pushAll(dst.arcs, src.arcs);
  pushAll(dst.texts, src.texts);
  pushAll(dst.pts, src.pts);
  pushAll(dst.closed, src.closed);
  pushAll(dst.inserts, src.inserts);
  if (src.bbox) { dst.bbox = grow(dst.bbox, src.bbox.x0, src.bbox.y0); dst.bbox = grow(dst.bbox, src.bbox.x1, src.bbox.y1); }
  return dst;
}

const ARC_STEPS = 48;

/**
 * 엔티티 하나 → 기하. tf 는 블록 안에 들어 있을 때 적용되는 변환.
 * 좌표는 모두 도면 좌표(x 오른쪽, y 위).
 */
export function entityGeo(e, blocks, tf, depth = 0, geo) {
  const g = geo || emptyGeo();
  if (!e || depth > 4) return g;
  const P = (p) => (tf ? xf(tf, p) : p);
  const seg = (a, b) => {
    if (!a || !b) return;
    g.segs.push([a.x, a.y, b.x, b.y]);
    g.bbox = grow(g.bbox, a.x, a.y); g.bbox = grow(g.bbox, b.x, b.y);
  };
  const poly = (pts, closed) => {
    if (!pts || !pts.length) return;
    const q = pts.map(P);
    for (let i = 1; i < q.length; i++) seg(q[i - 1], q[i]);
    if (closed && q.length > 2) seg(q[q.length - 1], q[0]);
    for (const p of q) g.bbox = grow(g.bbox, p.x, p.y);
    if (closed && q.length > 2) g.closed.push(q);
  };
  const arcPts = (cx, cy, r, a0, a1, steps) => {
    let sweep = a1 - a0;
    while (sweep <= 0) sweep += PI2;
    const n = steps || ARC_STEPS;
    const out = [];
    for (let i = 0; i <= n; i++) {
      const a = a0 + sweep * i / n;
      out.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
    }
    return out;
  };

  switch (e.type) {
    case 'LINE':
    case 'RAY':
    case 'XLINE':
      if (e.type === 'LINE') seg(P(e.startPoint), P(e.endPoint));
      else if (e.firstPoint && e.unitDirection) {
        const k = 10000;
        seg(P({ x: e.firstPoint.x - e.unitDirection.x * k, y: e.firstPoint.y - e.unitDirection.y * k }),
          P({ x: e.firstPoint.x + e.unitDirection.x * k, y: e.firstPoint.y + e.unitDirection.y * k }));
      }
      break;
    case 'LWPOLYLINE': {
      const closed = !!(e.flag & 0x200);
      let vs;
      try { vs = interpolatePolyline(e, closed); } catch { vs = (e.vertices || []).map((v) => ({ x: v.x, y: v.y })); }
      if (!vs.length && e.vertices) vs = e.vertices.map((v) => ({ x: v.x, y: v.y }));
      poly(vs, closed);
      break;
    }
    case 'POLYLINE': {
      const vs = (e.vertices || []).map((v) => ({ x: v.x, y: v.y }));
      poly(vs, !!(e.flag & 1));
      break;
    }
    case 'CIRCLE': {
      if (e.center && e.radius) {
        const c = P(e.center), r = Math.abs(e.radius) * Math.abs((tf && tf.x) || 1);
        g.circles.push({ cx: c.x, cy: c.y, r });
        g.bbox = grow(g.bbox, c.x - r, c.y - r); g.bbox = grow(g.bbox, c.x + r, c.y + r);
        // 면적은 원의 넓이(πr²)로 바로 계산한다 — 닫힌 다각형을 따로 들고 다니지 않는다.
      }
      break;
    }
    case 'ARC': {
      if (e.center && e.radius != null) {
        const c = P(e.center), r = Math.abs(e.radius) * Math.abs((tf && tf.x) || 1);
        const a0 = e.startAngle || 0, a1 = e.endAngle || 0;
        g.arcs.push({ cx: c.x, cy: c.y, r, a0, a1 });
        poly(arcPts(c.x, c.y, r, a0, a1), false);
      }
      break;
    }
    case 'ELLIPSE': {
      if (e.center && e.majorAxisEndPoint) {
        const c = P(e.center);
        const rx = Math.hypot(e.majorAxisEndPoint.x, e.majorAxisEndPoint.y) * Math.abs((tf && tf.x) || 1);
        const ry = rx * (e.axisRatio == null ? 1 : e.axisRatio);
        const rot = Math.atan2(e.majorAxisEndPoint.y, e.majorAxisEndPoint.x);
        const a0 = e.startAngle || 0, a1 = e.endAngle || PI2;
        const pts = [];
        let sweep = a1 - a0; while (sweep <= 0) sweep += PI2;
        for (let i = 0; i <= ARC_STEPS; i++) {
          const a = a0 + sweep * i / ARC_STEPS;
          const lx = Math.cos(a) * rx, ly = Math.sin(a) * ry;
          pts.push({ x: c.x + lx * Math.cos(rot) - ly * Math.sin(rot), y: c.y + lx * Math.sin(rot) + ly * Math.cos(rot) });
        }
        poly(pts, Math.abs(sweep - PI2) < 1e-6);
      }
      break;
    }
    case 'SPLINE': {
      const cps = (e.controlPoints || []).map((p) => ({ x: p.x, y: p.y }));
      if (cps.length > 1) poly(cps, false);
      break;
    }
    case 'TEXT':
    case 'ATTRIB': {
      const p = P(e.startPoint || e.insertionPoint);
      if (p) {
        const h = Math.abs((e.textHeight || e.height || 2.5)) * Math.abs((tf && tf.y) || 1);
        const text = String(e.text == null ? '' : e.text).trim();
        g.texts.push({ x: p.x, y: p.y, h: h || 2.5, text });
        g.bbox = grow(g.bbox, p.x, p.y);
        if (text) g.bbox = grow(g.bbox, p.x + h * 0.6 * text.length, p.y + h);
      }
      break;
    }
    case 'MTEXT': {
      const p = P(e.insertionPoint || e.startPoint);
      if (p) {
        const h = Math.abs(e.textHeight || e.height || 2.5) * Math.abs((tf && tf.y) || 1);
        const text = plainMText(e.text);
        g.texts.push({ x: p.x, y: p.y, h: h || 2.5, text });
        g.bbox = grow(g.bbox, p.x, p.y);
        const longest = Math.max(...text.split('\n').map((s) => s.length), 1);
        g.bbox = grow(g.bbox, p.x + h * 0.6 * longest, p.y + h);
      }
      break;
    }
    case 'POINT':
      if (e.point || e.position) {
        const p = P(e.point || e.position);
        g.pts.push(p); g.bbox = grow(g.bbox, p.x, p.y);
      }
      break;
    case 'SOLID':
    case 'TRACE': {
      const corners = [e.corner1, e.corner2, e.corner3, e.corner4].filter(Boolean);
      if (corners.length >= 3) poly(corners, true);
      break;
    }
    case 'HATCH': {
      for (const path of e.paths || []) {
        const pts = (path.vertices || path.points || []).map((p) => ({ x: p.x, y: p.y }));
        if (pts.length > 2) poly(pts, true);
      }
      break;
    }
    case 'INSERT':
    case 'DIMENSION': {
      const name = e.name || e.blockName;
      const block = blocks && blocks.get(name);
      if (block) {
        g.inserts.push({ name, x: 0, y: 0 });
        const t2 = compose(tf, e);
        const at = xf(tf || IDENT, e.insertionPoint || { x: 0, y: 0 });
        const rec = g.inserts[g.inserts.length - 1];
        rec.x = at.x; rec.y = at.y;
        for (const child of block.entities || []) entityGeo(child, blocks, t2, depth + 1, g);
      }
      break;
    }
    default:
      break;
  }
  return g;
}

/** 도면 전체 → { items, blocks, bbox } (items 는 모델 공간 엔티티별 기하) */
export function buildModel(db) {
  const blocks = blockMap(db);
  const items = [];
  const g = emptyGeo();
  for (const e of (db.entities || [])) {
    const geo = entityGeo(e, blocks, null);
    items.push({ e, type: e.type, layer: e.layer || '0', handle: e.handle, geo });
    merge(g, geo);
  }
  return { blocks, items, geo: g, bbox: g.bbox, entities: db.entities || [] };
}

// ── 스냅 ─────────────────────────────────────────────────────────────
const KIND_CODE = { end: 0, cen: 1, mid: 2, int: 3, edge: 4 };
const KIND_NAME = ['end', 'cen', 'mid', 'int', 'edge'];

/**
 * 스냅 점·교차점 색인을 Worker 로 보낼 수 있는 숫자 배열로 뽑는다.
 * pt 는 화면 겹침 좌표(도면 x, -도면 y).
 */
export function buildSnapData(model, opts) {
  const cell = Math.max(1, (opts && opts.cell) || 100);
  const px = [], py = [], pk = [];
  const MAXP = 200000;
  let n = 0;
  const circles = [];
  const segs = [];
  const add = (x, y, kind) => { px.push(x); py.push(y); pk.push(KIND_CODE[kind]); };
  for (const it of model.items) {
    for (const s of it.geo.segs) {
      if (n++ > MAXP) break;
      const [x1, y1, x2, y2] = s;
      add(x1, -y1, 'end'); add(x2, -y2, 'end');
      add((x1 + x2) / 2, -(y1 + y2) / 2, 'mid');
      segs.push(x1, -y1, x2, -y2);
    }
    for (const c of it.geo.circles) {
      add(c.cx, -c.cy, 'cen');
      circles.push(c.cx, -c.cy, c.r);
    }
    for (const a of it.geo.arcs) add(a.cx, -a.cy, 'cen');
  }
  return {
    cell,
    pts: new Float32Array(px), ptKinds: new Uint8Array(pk),
    segs: new Float32Array(segs), circles: new Float32Array(circles),
  };
}

/** buildSnapData 결과(또는 Worker 가 보낸 같은 모양)로 스냅 찾기를 만든다. */
export function makeSnapFromData(data) {
  const cell = Math.max(1, data.cell || 100);
  const grid = new Map(); // "ix,iy" → [{x,y,kind}]
  const P = data.pts, K = data.ptKinds;
  for (let i = 0; i < P.length; i += 2) {
    const x = P[i], y = P[i + 1], kind = KIND_NAME[K[i >> 1]] || 'end';
    const k = Math.floor(x / cell) + ',' + Math.floor(y / cell);
    let a = grid.get(k);
    if (!a) { a = []; grid.set(k, a); }
    a.push({ x, y, kind });
  }
  const S = data.segs;
  const segs = [];
  for (let i = 0; i < S.length; i += 4) segs.push([S[i], S[i + 1], S[i + 2], S[i + 3]]);
  const C = data.circles;
  const circles = [];
  for (let i = 0; i < C.length; i += 3) circles.push([C[i], C[i + 1], C[i + 2]]);
  const segGrid = new Map();
  const scell = cell * 2;
  segs.forEach((s, i) => {
    const ix0 = Math.floor(Math.min(s[0], s[2]) / scell), ix1 = Math.floor(Math.max(s[0], s[2]) / scell);
    const iy0 = Math.floor(Math.min(s[1], s[3]) / scell), iy1 = Math.floor(Math.max(s[1], s[3]) / scell);
    // 아주 긴 선이 격자를 수천 칸 채우지 않게 막는다.
    if ((ix1 - ix0 + 1) * (iy1 - iy0 + 1) > 400) return;
    for (let ix = ix0; ix <= ix1; ix++) {
      for (let iy = iy0; iy <= iy1; iy++) {
        const k = ix + ',' + iy;
        let a = segGrid.get(k); if (!a) { a = []; segGrid.set(k, a); }
        if (a.length < 60) a.push(i);
      }
    }
  });

  function near(list, x, y, tol) {
    let best = null, bd = tol * tol;
    for (const p of list) {
      const dx = p.x - x, dy = p.y - y, d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }
  function inter(x, y, tol) {
    const ix = Math.floor(x / scell), iy = Math.floor(y / scell);
    const ids = new Set();
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const a = segGrid.get((ix + dx) + ',' + (iy + dy));
      if (a) for (const i of a) ids.add(i);
    }
    if (ids.size < 2 || ids.size > 48) return null;
    const arr = [...ids].map((i) => segs[i]).filter(Boolean);
    let best = null, bd = tol * tol;
    for (let i = 0; i < arr.length; i++) for (let j = i + 1; j < arr.length; j++) {
      const p = segX(arr[i], arr[j]);
      if (!p) continue;
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bd) { bd = d; best = { x: p.x, y: p.y, kind: 'int', pri: 1 }; }
    }
    return best;
  }
  function segX(a, b) {
    const [x1, y1, x2, y2] = a, [x3, y3, x4, y4] = b;
    const d = (x2 - x1) * (y4 - y3) - (y2 - y1) * (x4 - x3);
    if (Math.abs(d) < 1e-9) return null;
    const t = ((x3 - x1) * (y4 - y3) - (y3 - y1) * (x4 - x3)) / d;
    const u = ((x3 - x1) * (y2 - y1) - (y3 - y1) * (x2 - x1)) / d;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return { x: x1 + t * (x2 - x1), y: y1 + t * (y2 - y1) };
  }
  return {
    count: P.length / 2,
    /** pt(화면 겹침 좌표) 근처의 스냅 점. 없으면 null */
    find(x, y, tol) {
      const ix = Math.floor(x / cell), iy = Math.floor(y / cell);
      const cands = [];
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
        const a = grid.get((ix + dx) + ',' + (iy + dy));
        if (a) cands.push(...a);
      }
      const ends = cands.filter((p) => p.kind === 'end');
      const e = near(ends, x, y, tol);
      if (e) return e;
      const i = inter(x, y, tol);
      if (i) return i;
      const mids = cands.filter((p) => p.kind === 'mid');
      const m = near(mids, x, y, tol);
      if (m) return m;
      const cens = cands.filter((p) => p.kind === 'cen');
      const c = near(cens, x, y, tol);
      if (c) return c;
      // 원 위의 가장 가까운 점(반지름 측정에 편함)
      let best = null, bd = tol * tol;
      for (const [cx, cy, r] of circles) {
        const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
        if (d < 1e-6) continue;
        const px = cx + dx / d * r, py = cy + dy / d * r;
        const dd = (px - x) ** 2 + (py - y) ** 2;
        if (dd < bd) { bd = dd; best = { x: px, y: py, kind: 'edge', pri: 3 }; }
      }
      return best;
    },
  };
}

/** 예전 이름: 모델에서 바로 스냅을 만든다(Worker 없이 쓰는 길). */
export function makeSnap(model, opts) {
  return makeSnapFromData(buildSnapData(model, opts));
}

/**
 * 항목들의 기하를 하나로 합친다(3D 보기가 도면 전체 선·닫힌 영역을 쓴다).
 * 모델을 만들 때 미리 합치지 않고 필요할 때만 만든다.
 */
export function aggregateGeo(model) {
  const g = emptyGeo();
  for (const it of model.items) merge(g, it.geo);
  return g;
}

/** 글자 항목의 대략 상자(도면 좌표). 글자 찾기 형광 표시에 쓴다. */
export function textBox(t) {
  const h = Math.abs(t.h || 2.5) || 2.5;
  const lines = String(t.text || '').split('\n');
  const longest = Math.max(1, ...lines.map((s) => s.length));
  const w = h * 0.6 * longest;
  const hh = h * (1 + (lines.length - 1) * 1.2);
  return { x0: t.x, y0: t.y - h * 0.2, x1: t.x + w, y1: t.y + hh };
}

// ── 도면 비교용 지문 ──────────────────────────────────────────────────
const q = (v, step) => Math.round(v / step) * step;
function keyOf(it, step) {
  const g = it.geo;
  const parts = [];
  for (const s of g.segs) parts.push('L' + [s[0], s[1], s[2], s[3]].map((v) => q(v, step)).join(','));
  for (const c of g.circles) parts.push('C' + [c.cx, c.cy, c.r].map((v) => q(v, step)).join(','));
  for (const t of g.texts) parts.push('T' + q(t.x, step) + ',' + q(t.y, step) + '|' + t.text);
  for (const p of g.pts) parts.push('P' + q(p.x, step) + ',' + q(p.y, step));
  return it.type + ':' + (it.type === 'INSERT' || it.type === 'DIMENSION' ? (it.name || (it.e && (it.e.name || it.e.blockName)) || '') + '|' : '') + parts.join(';');
}

/**
 * 구 도면(old)과 신 도면(next)을 견준다.
 * 같은 도면에 있으면 유지, 신 도면에만 있으면 추가, 구 도면에만 있으면 삭제.
 */
export function diffModels(oldModel, newModel) {
  const size = (m) => (m.bbox ? Math.max(m.bbox.x1 - m.bbox.x0, m.bbox.y1 - m.bbox.y0) : 1000);
  const step = Math.max(size(oldModel), size(newModel)) / 4000;
  const index = (model) => {
    const map = new Map();
    for (const it of model.items) {
      if (!it.geo.segs.length && !it.geo.texts.length && !it.geo.circles.length && !it.geo.pts.length) continue;
      const k = keyOf(it, step);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(it);
    }
    return map;
  };
  const a = index(oldModel), b = index(newModel);
  const removed = [], added = [];
  for (const [k, list] of a) {
    const n = (b.get(k) || []).length;
    for (let i = n; i < list.length; i++) removed.push(list[i]);
  }
  for (const [k, list] of b) {
    const n = (a.get(k) || []).length;
    for (let i = n; i < list.length; i++) added.push(list[i]);
  }
  const same = newModel.items.length - added.length;
  return { added, removed, same: Math.max(0, same), step, oldCount: oldModel.items.length, newCount: newModel.items.length };
}

// ── 수량 산출 ─────────────────────────────────────────────────────────
function polyAreaMM(pts) {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], r = pts[(i + 1) % pts.length];
    s += p.x * r.y - r.x * p.y;
  }
  return Math.abs(s) / 2;
}
function arcLen(a) {
  let sweep = a.a1 - a.a0;
  while (sweep <= 0) sweep += PI2;
  return a.r * sweep;
}

/**
 * 블록(INSERT) 개수, 레이어별 선·호 길이, 레이어별 닫힌 영역 면적.
 * region({x0,y0,x1,y1}, 도면 좌표)을 주면 그 사각형 안쪽만 집계한다.
 *  - 선·호·폴리선: 사각형에 잘린 길이만 더한다(경계를 넘는 선은 안쪽 부분만).
 *  - 닫힌 영역(폴리선·원): 사각형과 겹치는 부분의 넓이(잘라 낸 다각형).
 *  - 블록: 삽입점이 사각형 안에 있는 것만 센다.
 * 길이·면적은 도면 단위 그대로(단위는 부르는 쪽에서 mm 로 환산).
 */
export function quantities(model, region) {
  const blocks = new Map(); // 이름 → { count, layers:Set }
  const layers = new Map(); // 레이어 → { len, area }
  const layerOf = (name) => {
    let l = layers.get(name);
    if (!l) { l = { len: 0, area: 0, lines: 0, areas: 0 }; layers.set(name, l); }
    return l;
  };
  const r = region && region.x1 > region.x0 && region.y1 > region.y0 ? region : null;
  const inRect = (x, y) => x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1;
  for (const it of model.items) {
    const g = it.geo;
    const b = g.bbox;
    if (r && b && (b.x1 < r.x0 || b.x0 > r.x1 || b.y1 < r.y0 || b.y0 > r.y1)) continue; // 상자가 안 겹침
    const layer = it.layer || '0';
    const l = layerOf(layer);
    const t = it.type;
    if (t === 'LINE' || t === 'LWPOLYLINE' || t === 'POLYLINE') {
      if (!r) {
        for (const s of g.segs) l.len += Math.hypot(s[2] - s[0], s[3] - s[1]);
        if (g.segs.length) l.lines++;
      } else {
        let got = 0;
        for (const s of g.segs) got += clipSegLen(s[0], s[1], s[2], s[3], r);
        l.len += got;
        if (got > 0) l.lines++;
      }
    }
    if (t === 'ARC') {
      if (g.arcs.length) {
        if (!r) for (const a of g.arcs) l.len += arcLen(a);
        else for (const a of g.arcs) l.len += arcLenInRect(a, r);
        const any = !r || g.arcs.some((a) => arcLenInRect(a, r) > 0);
        if (any) l.lines++;
      }
    }
    if (t === 'CIRCLE') {
      for (const c of g.circles) {
        if (!r) { l.len += PI2 * c.r; l.area += Math.PI * c.r * c.r; continue; }
        l.len += circleLenInRect(c, r);
        const clipped = clipPoly(circlePoly(c), r);
        if (clipped && clipped.length > 2) l.area += polyAreaMM(clipped);
      }
      if (g.circles.length) l.areas++;
    }
    if ((t === 'LWPOLYLINE' || t === 'POLYLINE') && g.closed.length) {
      if (!r) { for (const poly of g.closed) l.area += polyAreaMM(poly); }
      else {
        for (const poly of g.closed) { const c = clipPoly(poly, r); if (c && c.length > 2) l.area += polyAreaMM(c); }
      }
      l.areas++;
    }
    if (t === 'INSERT' || t === 'DIMENSION') {
      if (r) {
        const p = g.inserts[0];
        const x = p ? p.x : (b ? (b.x0 + b.x1) / 2 : NaN), y = p ? p.y : (b ? (b.y0 + b.y1) / 2 : NaN);
        if (!isFinite(x) || !isFinite(y) || !inRect(x, y)) continue;
      }
      const name = it.name || (it.e && (it.e.name || it.e.blockName)) || '(이름 없음)';
      const bl = blocks.get(name) || { name, count: 0, layers: new Set() };
      bl.count++;
      bl.layers.add(layer);
      blocks.set(name, bl);
    }
  }
  const blockRows = [...blocks.values()].sort((x, y) => y.count - x.count);
  const layerRows = [...layers.entries()]
    .map(([name, v]) => ({ name, len: v.len, area: v.area, lines: v.lines, areas: v.areas }))
    .filter((row) => row.len > 0 || row.area > 0)
    .sort((x, y) => (y.len + y.area) - (x.len + x.area));
  return { blocks: blockRows, layers: layerRows };
}

/** 선분을 사각형으로 잘라 남은 길이(Liang–Barsky). */
export function clipSegLen(x1, y1, x2, y2, r) {
  let t0 = 0, t1 = 1;
  const dx = x2 - x1, dy = y2 - y1;
  const p = [-dx, dx, -dy, dy];
  const q = [x1 - r.x0, r.x1 - x1, y1 - r.y0, r.y1 - y1];
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) { if (q[i] < 0) return 0; continue; }
    const t = q[i] / p[i];
    if (p[i] < 0) { if (t > t1) return 0; if (t > t0) t0 = t; }
    else { if (t < t0) return 0; if (t < t1) t1 = t; }
  }
  return Math.hypot(dx, dy) * (t1 - t0);
}

/** 다각형을 사각형으로 잘라 낸 다각형(Sutherland–Hodgman). */
export function clipPoly(pts, r) {
  if (!pts || !pts.length) return null;
  let out = pts.map((p) => ({ x: p.x, y: p.y }));
  const edges = [
    [(p) => p.x >= r.x0, (a, b) => cutX(a, b, r.x0)],
    [(p) => p.x <= r.x1, (a, b) => cutX(a, b, r.x1)],
    [(p) => p.y >= r.y0, (a, b) => cutY(a, b, r.y0)],
    [(p) => p.y <= r.y1, (a, b) => cutY(a, b, r.y1)],
  ];
  for (const [inside, cut] of edges) {
    const next = [];
    for (let i = 0; i < out.length; i++) {
      const a = out[i], b = out[(i + 1) % out.length];
      const ia = inside(a), ib = inside(b);
      if (ia) next.push(a);
      if (ia !== ib) next.push(cut(a, b));
    }
    out = next;
    if (!out.length) return null;
  }
  return out;
}
function cutX(a, b, x) {
  const t = (x - a.x) / ((b.x - a.x) || 1e-12);
  return { x, y: a.y + (b.y - a.y) * t };
}
function cutY(a, b, y) {
  const t = (y - a.y) / ((b.y - a.y) || 1e-12);
  return { x: a.x + (b.x - a.x) * t, y };
}

/** 원을 다각형으로(면적·영역 자르기에 쓴다). */
export function circlePoly(c, n = 48) {
  const out = [];
  for (let i = 0; i < n; i++) { const a = (i / n) * PI2; out.push({ x: c.cx + Math.cos(a) * c.r, y: c.cy + Math.sin(a) * c.r }); }
  return out;
}

/** 원 둘레 중 사각형 안쪽 길이(잘게 나눠 잰다). */
function circleLenInRect(c, r) {
  const n = 96;
  let len = 0, px = c.cx + c.r, py = c.cy;
  for (let i = 1; i <= n; i++) {
    const a = (i / n) * PI2;
    const nx = c.cx + Math.cos(a) * c.r, ny = c.cy + Math.sin(a) * c.r;
    len += clipSegLen(px, py, nx, ny, r);
    px = nx; py = ny;
  }
  return len;
}

/** 호 길이 중 사각형 안쪽 길이. */
function arcLenInRect(a, r) {
  let sweep = a.a1 - a.a0;
  while (sweep <= 0) sweep += PI2;
  const n = Math.max(8, Math.ceil(48 * sweep / PI2));
  let len = 0;
  let px = a.cx + Math.cos(a.a0) * a.r, py = a.cy + Math.sin(a.a0) * a.r;
  for (let i = 1; i <= n; i++) {
    const t = a.a0 + sweep * i / n;
    const nx = a.cx + Math.cos(t) * a.r, ny = a.cy + Math.sin(t) * a.r;
    len += clipSegLen(px, py, nx, ny, r);
    px = nx; py = ny;
  }
  return len;
}
