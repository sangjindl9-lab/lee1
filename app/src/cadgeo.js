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
function merge(dst, src) {
  if (!src) return dst;
  dst.segs.push(...src.segs);
  dst.circles.push(...src.circles);
  dst.arcs.push(...src.arcs);
  dst.texts.push(...src.texts);
  dst.pts.push(...src.pts);
  dst.closed.push(...src.closed);
  dst.inserts.push(...src.inserts);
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
        // 닫힌 영역(면적)으로도 센다.
        g.closed.push(arcPts(c.x, c.y, r, 0, PI2, 36));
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
/** 끝점·중점·원중심·원 위의 점·교차점을 찾아 주는 격자 색인. pt 는 화면 겹침 좌표(도면 x, -도면 y). */
export function makeSnap(model, opts) {
  const cell = Math.max(1, (opts && opts.cell) || 100);
  const grid = new Map(); // "ix,iy" → [{x,y,kind}]
  const add = (x, y, kind, pri) => {
    const ix = Math.floor(x / cell), iy = Math.floor(y / cell);
    const k = ix + ',' + iy;
    let a = grid.get(k);
    if (!a) { a = []; grid.set(k, a); }
    a.push({ x, y, kind, pri });
  };
  const MAXP = 120000;
  let n = 0;
  const circles = [];
  const segs = [];
  for (const it of model.items) {
    for (const s of it.geo.segs) {
      if (n++ > MAXP) break;
      const [x1, y1, x2, y2] = s;
      add(x1, -y1, 'end', 0); add(x2, -y2, 'end', 0);
      add((x1 + x2) / 2, -(y1 + y2) / 2, 'mid', 2);
      segs.push([x1, -y1, x2, -y2]);
    }
    for (const c of it.geo.circles) {
      add(c.cx, -c.cy, 'cen', 1);
      circles.push([c.cx, -c.cy, c.r]);
    }
    for (const a of it.geo.arcs) add(a.cx, -a.cy, 'cen', 1);
  }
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
    count: n,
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

// ── 도면 비교용 지문 ──────────────────────────────────────────────────
const q = (v, step) => Math.round(v / step) * step;
function keyOf(it, step) {
  const g = it.geo;
  const parts = [];
  for (const s of g.segs) parts.push('L' + [s[0], s[1], s[2], s[3]].map((v) => q(v, step)).join(','));
  for (const c of g.circles) parts.push('C' + [c.cx, c.cy, c.r].map((v) => q(v, step)).join(','));
  for (const t of g.texts) parts.push('T' + q(t.x, step) + ',' + q(t.y, step) + '|' + t.text);
  for (const p of g.pts) parts.push('P' + q(p.x, step) + ',' + q(p.y, step));
  return it.type + ':' + (it.type === 'INSERT' || it.type === 'DIMENSION' ? (it.e.name || '') + '|' : '') + parts.join(';');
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
 * 길이·면적은 도면 단위 그대로(단위는 부르는 쪽에서 mm 로 환산).
 */
export function quantities(model) {
  const blocks = new Map(); // 이름 → { count, layers:Set }
  const layers = new Map(); // 레이어 → { len, area }
  const layerOf = (name) => {
    let l = layers.get(name);
    if (!l) { l = { len: 0, area: 0, lines: 0, areas: 0 }; layers.set(name, l); }
    return l;
  };
  for (const it of model.items) {
    const g = it.geo;
    const layer = it.layer || '0';
    const l = layerOf(layer);
    const t = it.type;
    if (t === 'LINE' || t === 'LWPOLYLINE' || t === 'POLYLINE') {
      for (const s of g.segs) l.len += Math.hypot(s[2] - s[0], s[3] - s[1]);
      if (g.segs.length) l.lines++;
    }
    if (t === 'ARC') {
      for (const a of g.arcs) l.len += arcLen(a);
      if (g.arcs.length) l.lines++;
    }
    if (t === 'CIRCLE') {
      for (const c of g.circles) l.len += PI2 * c.r;
      for (const poly of g.closed) l.area += polyAreaMM(poly);
      l.areas++;
    }
    if ((t === 'LWPOLYLINE' || t === 'POLYLINE') && g.closed.length) {
      for (const poly of g.closed) l.area += polyAreaMM(poly);
      l.areas++;
    }
    if (t === 'INSERT' || t === 'DIMENSION') {
      const name = it.e.name || it.e.blockName || '(이름 없음)';
      const b = blocks.get(name) || { name, count: 0, layers: new Set() };
      b.count++;
      b.layers.add(layer);
      blocks.set(name, b);
    }
  }
  const blockRows = [...blocks.values()].sort((x, y) => y.count - x.count);
  const layerRows = [...layers.entries()]
    .map(([name, v]) => ({ name, len: v.len, area: v.area, lines: v.lines, areas: v.areas }))
    .filter((r) => r.len > 0 || r.area > 0)
    .sort((x, y) => (y.len + y.area) - (x.len + x.area));
  return { blocks: blockRows, layers: layerRows };
}
