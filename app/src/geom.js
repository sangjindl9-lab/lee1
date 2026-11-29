// ===== 기하 엔진: 엔티티 모델, 스냅, 변형, 치수 =====
export const CTX = { blocks: {}, dim: { dec: 2, arr: 1, ext: 0.6, gap: 0.4, unit: '' } };
export const uid = () => 'e' + Math.random().toString(36).slice(2, 9);
export const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
export const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
export const ang = (a, b) => Math.atan2(b.y - a.y, b.x - a.x);
export const polar = (p, d, t) => ({ x: p.x + d * Math.cos(t), y: p.y + d * Math.sin(t) });
export const norm = (t) => { t %= Math.PI * 2; return t < 0 ? t + Math.PI * 2 : t; };
export const fmt = (v, dec = 2) => { const k = 10 ** dec; return (Math.round(v * k) / k).toString(); };
export const fmtD = (v) => fmt(v, CTX.dim.dec);
const TAU = Math.PI * 2;

export function closestOnSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy;
  let t = L ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / L : 0;
  t = Math.max(0, Math.min(1, t));
  return { x: a.x + t * dx, y: a.y + t * dy };
}
export function angleInArc(t, a1, a2) {
  t = norm(t); a1 = norm(a1); a2 = norm(a2);
  return a1 <= a2 ? t >= a1 - 1e-9 && t <= a2 + 1e-9 : t >= a1 - 1e-9 || t <= a2 + 1e-9;
}
export const arcSpan = (a1, a2) => { const s = norm(a2 - a1); return s < 1e-12 ? TAU : s; };
export function sampleArc(c, r, a1, a2, n) {
  const sp = arcSpan(a1, a2), N = n || Math.max(8, Math.ceil(sp / 0.12)), out = [];
  for (let i = 0; i <= N; i++) out.push(polar(c, r, a1 + (sp * i) / N));
  return out;
}
export function sampleEllipse(e, N = 72) {
  const a1 = e.a1 ?? 0, a2 = e.a2 ?? TAU; let sp = a2 - a1; if (sp <= 0) sp += TAU;
  const co = Math.cos(e.rot || 0), si = Math.sin(e.rot || 0), out = [];
  for (let i = 0; i <= N; i++) { const t = a1 + (sp * i) / N, x = e.rx * Math.cos(t), y = e.ry * Math.sin(t); out.push({ x: e.c.x + x * co - y * si, y: e.c.y + x * si + y * co }); }
  return out;
}
// Catmull-Rom 스플라인(맞춤점 통과)
export function sampleSpline(pts, closed, seg = 12) {
  const n = pts.length; if (n < 3) return pts.slice();
  const P = (i) => (closed ? pts[(i + n) % n] : pts[Math.max(0, Math.min(n - 1, i))]);
  const out = []; const last = closed ? n : n - 1;
  for (let i = 0; i < last; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    for (let k = 0; k < seg; k++) {
      const t = k / seg, t2 = t * t, t3 = t2 * t;
      const f = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0.x, p1.x, p2.x, p3.x), y: f(p0.y, p1.y, p2.y, p3.y) });
    }
  }
  out.push(closed ? pts[0] : pts[n - 1]);
  return out;
}
export function arcFrom3(p1, p2, p3) {
  const ax = p1.x, ay = p1.y, bx = p2.x, by = p2.y, cx = p3.x, cy = p3.y;
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-9) return null;
  const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
  const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
  const c = { x: ux, y: uy }, r = dist(c, p1);
  let a1 = ang(c, p1), a3 = ang(c, p3);
  const ccw = ((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) > 0;
  if (!ccw) [a1, a3] = [a3, a1];
  return { c, r, a1: norm(a1), a2: norm(a3) };
}
export function polyArea(pts) { let A = 0; for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; A += p.x * q.y - q.x * p.y; } return A / 2; }
export function polyLen(pts, closed) { let L = 0; for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1], pts[i]); if (closed && pts.length > 2) L += dist(pts[pts.length - 1], pts[0]); return L; }

// ----- 길이 / 면적 -----
export function entLength(e) {
  if (e.type === 'line') return dist(e.p1, e.p2);
  if (e.type === 'poly') return polyLen(e.pts, e.closed);
  if (e.type === 'circle') return TAU * e.r;
  if (e.type === 'arc') return arcSpan(e.a1, e.a2) * e.r;
  if (e.type === 'ellipse') return polyLen(sampleEllipse(e, 180), false);
  if (e.type === 'spline') return polyLen(sampleSpline(e.pts, e.closed), false);
  return 0;
}
export function entArea(e) {
  if (e.type === 'poly' && e.closed) return Math.abs(polyArea(e.pts));
  if (e.type === 'circle') return Math.PI * e.r * e.r;
  if (e.type === 'ellipse' && (e.a1 ?? 0) === 0 && (e.a2 ?? TAU) >= TAU - 1e-9) return Math.PI * e.rx * e.ry;
  if (e.type === 'spline' && e.closed) return Math.abs(polyArea(sampleSpline(e.pts, true)));
  if (e.type === 'hatch') return e.loops.reduce((s, l, i) => s + (i ? -1 : 1) * Math.abs(polyArea(l)), 0);
  return 0;
}

// ----- 참조점 (연관 치수용) -----
export function refPoint(ents, ref) {
  const e = ents.find((x) => x.id === ref.id);
  if (!e) return null;
  const k = ref.key;
  if (e.type === 'line') { if (k === 'p1') return e.p1; if (k === 'p2') return e.p2; if (k === 'mid') return mid(e.p1, e.p2); }
  if (e.type === 'circle' || e.type === 'arc') {
    if (k === 'c') return e.c;
    if (k.startsWith('q')) return polar(e.c, e.r, (+k.slice(1)) * Math.PI / 2);
    if (e.type === 'arc' && k === 's') return polar(e.c, e.r, e.a1);
    if (e.type === 'arc' && k === 'e') return polar(e.c, e.r, e.a2);
  }
  if (e.type === 'poly' || e.type === 'spline' || e.type === 'leader') {
    if (k.startsWith('v')) return e.pts[+k.slice(1)] || null;
    if (k.startsWith('m') && e.type === 'poly') { const s = segs(e)[+k.slice(1)]; return s ? mid(s[0], s[1]) : null; }
  }
  if (e.type === 'ellipse') { if (k === 'c') return e.c; if (k.startsWith('q')) return ellQuad(e, +k.slice(1)); }
  if ((e.type === 'text' || e.type === 'point' || e.type === 'insert' || e.type === 'tol' || e.type === 'datum') && k === 'p') return e.p;
  return null;
}
const ellQuad = (e, q) => { const t = (q * Math.PI) / 2, x = e.rx * Math.cos(t), y = e.ry * Math.sin(t), co = Math.cos(e.rot || 0), si = Math.sin(e.rot || 0); return { x: e.c.x + x * co - y * si, y: e.c.y + x * si + y * co }; };
export const resolvePt = (ents, pt) => (pt && pt.ref ? refPoint(ents, pt.ref) || pt : pt);

// ----- 세그먼트 근사 (교차·히트·바운딩용) -----
export function segs(e) {
  const chain = (pts, closed) => { const s = []; for (let i = 0; i < pts.length - 1; i++) s.push([pts[i], pts[i + 1]]); if (closed && pts.length > 2) s.push([pts[pts.length - 1], pts[0]]); return s; };
  if (e.type === 'line') return [[e.p1, e.p2]];
  if (e.type === 'poly') return chain(e.pts, e.closed);
  if (e.type === 'ellipse') return chain(sampleEllipse(e), false);
  if (e.type === 'spline') return chain(sampleSpline(e.pts, e.closed), false);
  if (e.type === 'leader') return chain(e.pts, false);
  if (e.type === 'insert') { const out = []; for (const p of prims(e, [])) { if (p.k === 'line') out.push([p.a, p.b]); else if (p.k === 'poly') out.push(...chain(p.pts, p.closed)); } return out; }
  return [];
}

// ----- 객체 스냅 후보 -----
export function snapPoints(e) {
  const o = [];
  if (e.type === 'line') o.push({ p: e.p1, kind: 'end', ref: { id: e.id, key: 'p1' } }, { p: e.p2, kind: 'end', ref: { id: e.id, key: 'p2' } }, { p: mid(e.p1, e.p2), kind: 'mid', ref: { id: e.id, key: 'mid' } });
  else if (e.type === 'poly') {
    e.pts.forEach((p, i) => o.push({ p, kind: 'end', ref: { id: e.id, key: 'v' + i } }));
    segs(e).forEach((s, i) => o.push({ p: mid(s[0], s[1]), kind: 'mid', ref: { id: e.id, key: 'm' + i } }));
  } else if (e.type === 'circle' || e.type === 'arc') {
    o.push({ p: e.c, kind: 'cen', ref: { id: e.id, key: 'c' } });
    for (let q = 0; q < 4; q++) { const t = q * Math.PI / 2; if (e.type === 'circle' || angleInArc(t, e.a1, e.a2)) o.push({ p: polar(e.c, e.r, t), kind: 'qua', ref: { id: e.id, key: 'q' + q } }); }
    if (e.type === 'arc') o.push({ p: polar(e.c, e.r, e.a1), kind: 'end', ref: { id: e.id, key: 's' } }, { p: polar(e.c, e.r, e.a2), kind: 'end', ref: { id: e.id, key: 'e' } }, { p: polar(e.c, e.r, e.a1 + arcSpan(e.a1, e.a2) / 2), kind: 'mid' });
  } else if (e.type === 'ellipse') { o.push({ p: e.c, kind: 'cen', ref: { id: e.id, key: 'c' } }); for (let q = 0; q < 4; q++) o.push({ p: ellQuad(e, q), kind: 'qua', ref: { id: e.id, key: 'q' + q } }); }
  else if (e.type === 'spline' || e.type === 'leader') e.pts.forEach((p, i) => o.push({ p, kind: 'end', ref: { id: e.id, key: 'v' + i } }));
  else if (e.type === 'point') o.push({ p: e.p, kind: 'nod', ref: { id: e.id, key: 'p' } });
  else if (e.type === 'text' || e.type === 'tol' || e.type === 'datum') o.push({ p: e.p, kind: 'ins', ref: { id: e.id, key: 'p' } });
  else if (e.type === 'insert') { o.push({ p: e.p, kind: 'ins', ref: { id: e.id, key: 'p' } }); for (const [a, b] of segs(e)) o.push({ p: a, kind: 'end' }, { p: b, kind: 'end' }); }
  else if (e.type === 'hatch') for (const l of e.loops) for (const p of l) o.push({ p, kind: 'end' });
  return o;
}
function segInter(a, b, c, d, inf) {
  const r = { x: b.x - a.x, y: b.y - a.y }, s = { x: d.x - c.x, y: d.y - c.y };
  const den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-12) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den, u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  if (inf) return { x: a.x + t * r.x, y: a.y + t * r.y, t, u };
  return t >= -1e-9 && t <= 1 + 1e-9 && u >= -1e-9 && u <= 1 + 1e-9 ? { x: a.x + t * r.x, y: a.y + t * r.y } : null;
}
export const lineLine = (a, b, c, d) => segInter(a, b, c, d, true);
function segCircle(a, b, e, inf) {
  const dx = b.x - a.x, dy = b.y - a.y, fx = a.x - e.c.x, fy = a.y - e.c.y;
  const A = dx * dx + dy * dy, B = 2 * (fx * dx + fy * dy), C = fx * fx + fy * fy - e.r * e.r;
  const D = B * B - 4 * A * C; const out = [];
  if (D < 0 || !A) return out;
  for (const t of [(-B - Math.sqrt(D)) / (2 * A), (-B + Math.sqrt(D)) / (2 * A)]) {
    if (!inf && (t < -1e-9 || t > 1 + 1e-9)) continue;
    const p = { x: a.x + t * dx, y: a.y + t * dy, t };
    if (e.type === 'circle' || angleInArc(ang(e.c, p), e.a1, e.a2)) out.push(p);
  }
  return out;
}
export const rayCircle = (a, b, e) => segCircle(a, b, e, true);
export function intersections(e1, e2) {
  const out = [];
  const isC = (e) => e.type === 'circle' || e.type === 'arc';
  const S1 = isC(e1) ? [] : segs(e1), S2 = isC(e2) ? [] : segs(e2);
  for (const [a, b] of S1) for (const [c, d] of S2) { const p = segInter(a, b, c, d); if (p) out.push(p); }
  if (isC(e2)) for (const [a, b] of S1) out.push(...segCircle(a, b, e2));
  if (isC(e1)) for (const [a, b] of S2) out.push(...segCircle(a, b, e1));
  if (isC(e1) && isC(e2)) {
    const d = dist(e1.c, e2.c);
    if (d > 1e-12 && d <= e1.r + e2.r && d >= Math.abs(e1.r - e2.r)) {
      const a = (e1.r * e1.r - e2.r * e2.r + d * d) / (2 * d), h = Math.sqrt(Math.max(0, e1.r * e1.r - a * a));
      const m = polar(e1.c, a, ang(e1.c, e2.c));
      for (const s of [1, -1]) { const p = polar(m, h * s, ang(e1.c, e2.c) + Math.PI / 2); if ((e1.type === 'circle' || angleInArc(ang(e1.c, p), e1.a1, e1.a2)) && (e2.type === 'circle' || angleInArc(ang(e2.c, p), e2.a1, e2.a2))) out.push(p); }
    }
  }
  return out;
}
const SNAPPABLE = (e) => e.type !== 'dim' && e.type !== 'hatch';
export function findSnap(ents, p, tol, modes, from) {
  let best = null, bd = tol;
  const near = ents.filter((e) => SNAPPABLE(e) && bboxDist(e, p) < tol * 2);
  for (const e of near) for (const s of snapPoints(e)) {
    if (!modes[s.kind]) continue;
    const d = dist(s.p, p);
    if (d < bd) { bd = d; best = s; }
  }
  if (modes.int) for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
    for (const q of intersections(near[i], near[j])) { const d = dist(q, p); if (d < bd * 0.9) { bd = d; best = { p: q, kind: 'int' }; } }
  }
  if (!best && modes.per && from) {
    for (const e of near) { const q = perpFoot(e, from); if (q) { const d = dist(q, p); if (d < bd) { bd = d; best = { p: q, kind: 'per' }; } } }
  }
  if (!best && modes.tan && from) {
    for (const e of near) if (e.type === 'circle' || e.type === 'arc') { const d0 = dist(from, e.c); if (d0 > e.r) { const a = Math.acos(e.r / d0), b = ang(e.c, from); for (const s of [1, -1]) { const q = polar(e.c, e.r, b + s * a); const d = dist(q, p); if (d < bd) { bd = d; best = { p: q, kind: 'tan' }; } } } }
  }
  if (!best && modes.nea) {
    for (const e of near) { const q = nearestOn(e, p); if (q) { const d = dist(q, p); if (d < bd) { bd = d; best = { p: q, kind: 'nea' }; } } }
  }
  return best;
}
function perpFoot(e, from) {
  if (e.type === 'circle' || e.type === 'arc') return polar(e.c, e.r, ang(e.c, from));
  let best = null, bd = Infinity;
  for (const [a, b] of segs(e)) { const q = closestOnSeg(from, a, b), d = dist(q, from); if (d < bd) { bd = d; best = q; } }
  return best;
}
export function nearestOn(e, p) {
  if (e.type === 'circle' || e.type === 'arc') {
    const t = ang(e.c, p);
    if (e.type === 'arc' && !angleInArc(t, e.a1, e.a2)) return null;
    return polar(e.c, e.r, t);
  }
  let best = null, bd = Infinity;
  for (const [a, b] of segs(e)) { const q = closestOnSeg(p, a, b), d = dist(q, p); if (d < bd) { bd = d; best = q; } }
  return best;
}

// ----- 바운딩 박스 / 히트 테스트 -----
function primPts(pr) {
  if (pr.k === 'line') return [pr.a, pr.b];
  if (pr.k === 'poly' || pr.k === 'fill') return pr.pts;
  if (pr.k === 'circle') return [{ x: pr.c.x - pr.r, y: pr.c.y - pr.r }, { x: pr.c.x + pr.r, y: pr.c.y + pr.r }];
  if (pr.k === 'arc') return sampleArc(pr.c, pr.r, pr.a1, pr.a2, 16);
  if (pr.k === 'text') { const w = textW(pr.text, pr.h), r = pr.rot || 0, o = pr.align === 'center' ? polar(pr.p, -w / 2, r) : pr.p; return [o, polar(o, w, r), polar(polar(o, w, r), pr.h, r + Math.PI / 2), polar(o, pr.h, r + Math.PI / 2)]; }
  return [];
}
let bcache = new WeakMap(), pcache = new WeakMap();
export function cprims(e, ents) { if (e.type === 'dim') return prims(e, ents); let v = pcache.get(e); if (!v) { v = prims(e, ents); pcache.set(e, v); } return v; }
export function clearCaches() { bcache = new WeakMap(); pcache = new WeakMap(); }
export function bbox(e, ents) {
  if (e.type !== 'dim' && bcache.has(e)) return bcache.get(e);
  const pts = [];
  for (const pr of cprims(e, ents || [])) pts.push(...primPts(pr));
  if (!pts.length) return null;
  let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
  for (const p of pts) { if (p.x < x1) x1 = p.x; if (p.y < y1) y1 = p.y; if (p.x > x2) x2 = p.x; if (p.y > y2) y2 = p.y; }
  const b = { x1, y1, x2, y2 };
  if (e.type !== 'dim') bcache.set(e, b);
  return b;
}
function bboxDist(e, p) {
  const b = bbox(e); if (!b) return Infinity;
  const dx = Math.max(b.x1 - p.x, 0, p.x - b.x2), dy = Math.max(b.y1 - p.y, 0, p.y - b.y2);
  return Math.hypot(dx, dy);
}
export const textW = (text, h) => h * 0.8 * [...(text || '')].reduce((s, ch) => s + (ch.charCodeAt(0) > 255 ? 1.15 : 0.62), 0);
export const textWidth = (e) => textW(e.text, e.h);
function primDist(pr, p) {
  if (pr.k === 'line') return dist(p, closestOnSeg(p, pr.a, pr.b));
  if (pr.k === 'circle') return Math.abs(dist(pr.c, p) - pr.r);
  if (pr.k === 'arc') { const t = ang(pr.c, p); return angleInArc(t, pr.a1, pr.a2) ? Math.abs(dist(pr.c, p) - pr.r) : Math.min(dist(p, polar(pr.c, pr.r, pr.a1)), dist(p, polar(pr.c, pr.r, pr.a2))); }
  if (pr.k === 'poly' || pr.k === 'fill') {
    let d = Infinity; const n = pr.pts.length;
    for (let i = 0; i < n - 1; i++) d = Math.min(d, dist(p, closestOnSeg(p, pr.pts[i], pr.pts[i + 1])));
    if ((pr.closed || pr.k === 'fill') && n > 2) { d = Math.min(d, dist(p, closestOnSeg(p, pr.pts[n - 1], pr.pts[0]))); if (pr.k === 'fill' && pointInPoly(p, pr.pts)) d = 0; }
    return d;
  }
  if (pr.k === 'text') return pointInPoly(p, primPts(pr)) ? 0 : Infinity;
  return Infinity;
}
export function hitDist(e, p, ents) {
  if (e.type === 'hatch') { for (const l of e.loops) for (let i = 0; i < l.length; i++) { const d = dist(p, closestOnSeg(p, l[i], l[(i + 1) % l.length])); if (d < 1e-9) return 0; } const inside = e.loops.reduce((s, l) => s ^ pointInPoly(p, l), false); return inside ? 0.0001 : Math.min(...e.loops.flatMap((l) => l.map((q, i) => dist(p, closestOnSeg(p, q, l[(i + 1) % l.length]))))); }
  let d = Infinity;
  for (const pr of cprims(e, ents || [])) d = Math.min(d, primDist(pr, p));
  return d;
}
export function inWindow(e, ents, r, crossing) {
  const b = bbox(e, ents); if (!b) return false;
  const inside = b.x1 >= r.x1 && b.x2 <= r.x2 && b.y1 >= r.y1 && b.y2 <= r.y2;
  if (inside || !crossing) return inside;
  const overlap = !(b.x2 < r.x1 || b.x1 > r.x2 || b.y2 < r.y1 || b.y1 > r.y2);
  if (!overlap) return false;
  if (!['line', 'poly', 'circle', 'arc', 'ellipse', 'spline'].includes(e.type)) return true;
  const box = { id: '_', type: 'poly', closed: true, pts: [{ x: r.x1, y: r.y1 }, { x: r.x2, y: r.y1 }, { x: r.x2, y: r.y2 }, { x: r.x1, y: r.y2 }] };
  if (intersections(e, box).length) return true;
  const pts = e.type === 'line' ? [e.p1] : e.pts || [];
  return pts.some((p) => p.x >= r.x1 && p.x <= r.x2 && p.y >= r.y1 && p.y <= r.y2);
}

// ----- 변형 -----
export function transformEnt(e, f, opts = {}) {
  const n = JSON.parse(JSON.stringify(e));
  const T = (p) => (p ? f(p) : p);
  const rotOf = (p, r) => { const a = T(p), b = T(polar(p, 1, r)); return ang(a, b); };
  const scl = (p) => dist(T(p), T(polar(p, 1, 0)));
  if (n.type === 'line') { n.p1 = T(n.p1); n.p2 = T(n.p2); }
  else if (n.type === 'poly' || n.type === 'spline' || n.type === 'leader') { n.pts = n.pts.map(T); if (n.type === 'leader') n.h *= opts.scale || 1; }
  else if (n.type === 'hatch') n.loops = n.loops.map((l) => l.map(T));
  else if (n.type === 'circle' || n.type === 'arc') {
    const c2 = T(n.c), q = T(polar(n.c, n.r, 0));
    if (n.type === 'arc') {
      const s = T(polar(n.c, n.r, n.a1)), en = T(polar(n.c, n.r, n.a2));
      n.a1 = norm(ang(c2, s)); n.a2 = norm(ang(c2, en));
      if (opts.mirror) [n.a1, n.a2] = [n.a2, n.a1];
    }
    n.r = dist(c2, q); n.c = c2;
  } else if (n.type === 'ellipse') {
    const k = scl(n.c); n.rot = rotOf(n.c, n.rot || 0); n.c = T(n.c); n.rx *= k; n.ry *= k;
    if (opts.mirror && n.a1 != null) { const a = -n.a2, b = -n.a1; n.a1 = norm(a); n.a2 = norm(b); }
  } else if (['text', 'point', 'insert', 'tol', 'datum'].includes(n.type)) {
    const k = scl(n.p);
    if (!opts.mirror || n.type === 'insert') n.rot = rotOf(n.p, n.rot || 0);
    if (n.h) n.h *= k;
    if (n.type === 'insert') { n.sx = (n.sx || 1) * k; n.sy = (n.sy || 1) * k * (opts.mirror ? -1 : 1); }
    n.p = T(n.p);
  } else if (n.type === 'dim') {
    for (const k of ['a', 'b', 'c', 'p1', 'p2']) if (n[k] && !n[k].ref && n[k].x != null) { const q = T(n[k]); n[k] = { ...n[k], x: q.x, y: q.y }; }
    if (n.loc) n.loc = T(n.loc);
    if (n.th && opts.scale) n.th *= opts.scale;
    if (opts.scale && n.off != null && !(n.a && n.a.ref)) n.off *= opts.scale;
  }
  return n;
}
export const fMove = (dx, dy) => (p) => ({ x: p.x + dx, y: p.y + dy });
export const fRot = (c, t) => (p) => { const s = Math.sin(t), co = Math.cos(t), x = p.x - c.x, y = p.y - c.y; return { x: c.x + x * co - y * s, y: c.y + x * s + y * co }; };
export const fScale = (c, k) => (p) => ({ x: c.x + (p.x - c.x) * k, y: c.y + (p.y - c.y) * k });
export function fMirror(a, b) { return (p) => { const q = closestOnLine(p, a, b); return { x: 2 * q.x - p.x, y: 2 * q.y - p.y }; }; }
export function closestOnLine(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, L = dx * dx + dy * dy || 1;
  const t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L;
  return { x: a.x + t * dx, y: a.y + t * dy, t };
}
export function pointInPoly(p, pts) {
  let ins = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) ins = !ins;
  }
  return ins;
}
export function explode(e, ents) {
  const base = { layer: e.layer, color: e.color, lt: e.lt, lw: e.lw };
  const clean = (o) => { for (const k of Object.keys(o)) if (o[k] === undefined) delete o[k]; return o; };
  if (e.type === 'poly') return segs(e).map(([a, b]) => clean({ id: uid(), type: 'line', ...base, p1: { ...a }, p2: { ...b } }));
  if (e.type === 'insert') {
    const b = CTX.blocks[e.name]; if (!b) return [];
    const f = insertXf(e);
    return b.ents.map((s) => { const n = transformEnt(s, f, { scale: Math.abs(e.sx || 1), mirror: (e.sx || 1) * (e.sy || 1) < 0 }); n.id = uid(); if (!n.layer || n.layer === '0') n.layer = e.layer; return n; });
  }
  if (e.type === 'dim' || e.type === 'leader' || e.type === 'tol' || e.type === 'datum' || e.type === 'spline' || e.type === 'ellipse') {
    return prims(e, ents || []).flatMap((p) => {
      if (p.k === 'line') return [clean({ id: uid(), type: 'line', ...base, p1: p.a, p2: p.b })];
      if (p.k === 'poly') return [clean({ id: uid(), type: 'poly', ...base, pts: p.pts, closed: !!p.closed })];
      if (p.k === 'fill') return [clean({ id: uid(), type: 'hatch', ...base, pat: 'SOLID', loops: [p.pts] })];
      if (p.k === 'arc') return [clean({ id: uid(), type: 'arc', ...base, c: p.c, r: p.r, a1: p.a1, a2: p.a2 })];
      if (p.k === 'circle') return [clean({ id: uid(), type: 'circle', ...base, c: p.c, r: p.r })];
      if (p.k === 'text') return [clean({ id: uid(), type: 'text', ...base, p: p.align === 'center' ? polar(p.p, -textW(p.text, p.h) / 2, p.rot || 0) : p.p, h: p.h, text: p.text, rot: p.rot || 0 })];
      return [];
    });
  }
  return [e];
}
export const insertXf = (e) => { const b = CTX.blocks[e.name] || { base: { x: 0, y: 0 } }; const sx = e.sx || 1, sy = e.sy || 1, r = e.rot || 0, c = Math.cos(r), s = Math.sin(r); return (p) => { const x = (p.x - b.base.x) * sx, y = (p.y - b.base.y) * sy; return { x: e.p.x + x * c - y * s, y: e.p.y + x * s + y * c }; }; };

// ----- 해치 패턴 -----
const PATS = { ANSI31: [[45, 0]], ANSI37: [[45, 0], [135, 0]], NET: [[0, 0], [90, 0]], LINE: [[0, 0]], BRICK: [[0, 0]], EARTH: [[45, 0], [135, 0]] };
export const HATCHES = ['SOLID', 'ANSI31', 'ANSI37', 'NET', 'LINE', 'DOTS'];
function hatchLines(loops, pat, sc, ang0) {
  const out = [];
  const all = loops.flat(); if (!all.length) return out;
  const sp = 3 * (sc || 1);
  const famlies = pat === 'DOTS' ? [[0, 0]] : PATS[pat] || PATS.ANSI31;
  for (const [deg] of famlies) {
    const t = ((deg + (ang0 || 0)) * Math.PI) / 180, d = { x: Math.cos(t), y: Math.sin(t) }, n = { x: -d.y, y: d.x };
    const proj = all.map((p) => p.x * n.x + p.y * n.y); const lo = Math.min(...proj), hi = Math.max(...proj);
    const along = all.map((p) => p.x * d.x + p.y * d.y); const a0 = Math.min(...along) - 1, a1 = Math.max(...along) + 1;
    let count = 0;
    for (let s = Math.ceil(lo / sp) * sp; s <= hi && count < 4000; s += sp, count++) {
      const A = { x: n.x * s + d.x * a0, y: n.y * s + d.y * a0 }, B = { x: n.x * s + d.x * a1, y: n.y * s + d.y * a1 };
      const ts = [];
      for (const l of loops) for (let i = 0; i < l.length; i++) { const q = segInter(A, B, l[i], l[(i + 1) % l.length]); if (q) ts.push(dist(A, q)); }
      ts.sort((x, y) => x - y);
      for (let i = 0; i + 1 < ts.length; i += 2) {
        const P = polar(A, ts[i], t), Q = polar(A, ts[i + 1], t);
        if (pat === 'DOTS') { const L = ts[i + 1] - ts[i]; for (let k = sp / 2; k < L; k += sp) { const c = polar(P, k, t); out.push({ k: 'line', a: c, b: polar(c, sp * 0.05, t) }); } }
        else out.push({ k: 'line', a: P, b: Q });
      }
    }
  }
  return out;
}

// ----- 치수 → 기본 도형 -----
export function dimPrims(e, ents) {
  const st = CTX.dim, h = e.th || 2.5, ext = h * st.ext, arr = h * st.arr;
  const out = [];
  const arrow = (tip, dir) => { const a1 = polar(tip, arr, dir + 0.3), a2 = polar(tip, arr, dir - 0.3); out.push({ k: 'fill', pts: [tip, a1, a2] }); };
  const txt = (v) => e.text ? e.text.replace('<>', fmtD(v)) : fmtD(v) + st.unit;
  if (e.kind === 'radius' || e.kind === 'diameter') {
    const c = e.ref ? ents.find((x) => x.id === e.ref) : null;
    const C = c ? c.c : e.c, R = c ? c.r : e.r;
    if (!C) return out;
    const t = e.angle ?? Math.PI / 4;
    const p = polar(C, R, t);
    const start = e.kind === 'diameter' ? polar(C, R, t + Math.PI) : C;
    out.push({ k: 'line', a: start, b: p });
    arrow(p, t + Math.PI);
    if (e.kind === 'diameter') arrow(start, t);
    const val = e.kind === 'diameter' ? R * 2 : R;
    const s = e.text ? e.text.replace('<>', fmtD(val)) : (e.kind === 'diameter' ? 'Ø' : 'R') + fmtD(val);
    const tp = polar(mid(start, p), h * st.gap, t + Math.PI / 2);
    let rot = t; if (norm(rot) > Math.PI / 2 && norm(rot) < Math.PI * 1.5) rot += Math.PI;
    out.push({ k: 'text', p: tp, h, text: s, rot, align: 'center' });
    out.value = val;
    return out;
  }
  if (e.kind === 'angular') {
    const C = resolvePt(ents, e.c), P1 = resolvePt(ents, e.p1), P2 = resolvePt(ents, e.p2);
    if (!C || !P1 || !P2) return out;
    let a1 = ang(C, P1), a2 = ang(C, P2); const R = e.r || dist(C, P1);
    if (norm(a2 - a1) > Math.PI) [a1, a2] = [a2, a1];
    const span = norm(a2 - a1);
    out.push({ k: 'arc', c: C, r: R, a1: norm(a1), a2: norm(a2) });
    for (const [a, P] of [[a1, P1], [a2, P2]]) { const d = dist(C, P); if (R > d) out.push({ k: 'line', a: polar(C, d + h * 0.4, a), b: polar(C, R + ext, a) }); }
    const tip1 = polar(C, R, a1), tip2 = polar(C, R, a2);
    arrow(tip1, a1 + Math.PI / 2); arrow(tip2, a2 - Math.PI / 2);
    const am = a1 + span / 2; let rot = am - Math.PI / 2; if (norm(rot) > Math.PI / 2 && norm(rot) < Math.PI * 1.5) rot += Math.PI;
    const deg = (span * 180) / Math.PI;
    out.push({ k: 'text', p: polar(C, R + h * 0.5, am), h, text: e.text ? e.text.replace('<>', fmtD(deg)) : fmtD(deg) + '°', rot, align: 'center' });
    out.value = deg;
    return out;
  }
  const A = resolvePt(ents, e.a), B = resolvePt(ents, e.b);
  if (!A || !B) return out;
  let t;
  if (e.kind === 'horizontal') t = 0;
  else if (e.kind === 'vertical') t = Math.PI / 2;
  else t = ang(A, B);
  const n = t + Math.PI / 2;
  const off = e.off ?? 10;
  const base = A;
  const proj = (p) => { const dx = p.x - base.x, dy = p.y - base.y; return dx * Math.cos(t) + dy * Math.sin(t); };
  const perp = (p) => { const dx = p.x - base.x, dy = p.y - base.y; return dx * Math.cos(n) + dy * Math.sin(n); };
  const L1 = polar(polar(base, proj(A), t), off, n), L2 = polar(polar(base, proj(B), t), off, n);
  const sg = Math.sign(off - perp(A)) || 1, sgB = Math.sign(off - perp(B)) || 1;
  out.push({ k: 'line', a: polar(A, h * 0.4 * sg, n), b: polar(L1, ext * sg, n) });
  out.push({ k: 'line', a: polar(B, h * 0.4 * sgB, n), b: polar(L2, ext * sgB, n) });
  out.push({ k: 'line', a: L1, b: L2 });
  const dd = ang(L1, L2), val = dist(L1, L2);
  const tight = val < arr * 2.6;
  if (tight) { arrow(L1, dd + Math.PI); arrow(L2, dd); out.push({ k: 'line', a: polar(L1, -arr * 2, dd), b: L1 }, { k: 'line', a: L2, b: polar(L2, arr * 2, dd) }); }
  else { arrow(L1, dd); arrow(L2, dd + Math.PI); }
  let rot = t; if (norm(rot) > Math.PI / 2 + 1e-6 && norm(rot) < Math.PI * 1.5 - 1e-6) rot += Math.PI;
  const s = txt(val), tw = textW(s, h);
  const tp = tight && tw > val ? polar(polar(L2, arr * 2 + tw / 2 + h * 0.3, dd), h * st.gap, n) : polar(mid(L1, L2), h * st.gap, n);
  out.push({ k: 'text', p: tp, h, text: s, rot, align: 'center' });
  out.value = val;
  return out;
}

// ----- 엔티티 → 그리기 기본 도형 -----
export function prims(e, ents) {
  switch (e.type) {
    case 'line': return [{ k: 'line', a: e.p1, b: e.p2 }];
    case 'poly': return [{ k: 'poly', pts: e.pts, closed: e.closed }];
    case 'circle': return [{ k: 'circle', c: e.c, r: e.r }];
    case 'arc': return [{ k: 'arc', c: e.c, r: e.r, a1: e.a1, a2: e.a2 }];
    case 'ellipse': return [{ k: 'poly', pts: sampleEllipse(e), closed: false }];
    case 'spline': return [{ k: 'poly', pts: sampleSpline(e.pts, e.closed), closed: false }];
    case 'text': return [{ k: 'text', p: e.p, h: e.h, text: e.text, rot: e.rot || 0, align: e.align || 'left' }];
    case 'point': { const s = e.size || 1; return [{ k: 'circle', c: e.p, r: s * 0.15 }, { k: 'line', a: { x: e.p.x - s / 2, y: e.p.y }, b: { x: e.p.x + s / 2, y: e.p.y } }, { k: 'line', a: { x: e.p.x, y: e.p.y - s / 2 }, b: { x: e.p.x, y: e.p.y + s / 2 } }]; }
    case 'hatch': return e.pat === 'SOLID' ? e.loops.map((l) => ({ k: 'fill', pts: l, hole: false })) : hatchLines(e.loops, e.pat, e.sc, e.ang);
    case 'dim': return dimPrims(e, ents);
    case 'leader': {
      const out = [], h = e.h || 2.5, pts = e.pts; if (pts.length < 2) return out;
      out.push({ k: 'poly', pts, closed: false });
      const t = ang(pts[1], pts[0]); out.push({ k: 'fill', pts: [pts[0], polar(pts[0], h, t + Math.PI + 0.3), polar(pts[0], h, t + Math.PI - 0.3)] });
      const last = pts[pts.length - 1], prev = pts[pts.length - 2], right = last.x >= prev.x;
      const lines = String(e.text || '').split('\n');
      lines.forEach((ln, i) => { const w = textW(ln, h); out.push({ k: 'text', p: { x: right ? last.x + h * 0.4 : last.x - h * 0.4 - w, y: last.y - h * 0.5 - i * h * 1.5 + (lines.length - 1) * h * 0.75 }, h, text: ln, rot: 0 }); });
      return out;
    }
    case 'tol': {
      const out = [], h = e.h || 2.5, cells = (e.cells || []).filter((c) => c !== ''), H = h * 2; let x = e.p.x;
      for (const c of cells) { const w = Math.max(H, textW(c, h) + h); out.push({ k: 'poly', closed: true, pts: [{ x, y: e.p.y }, { x: x + w, y: e.p.y }, { x: x + w, y: e.p.y + H }, { x, y: e.p.y + H }] }, { k: 'text', p: { x: x + w / 2, y: e.p.y + h * 0.5 }, h, text: c, rot: 0, align: 'center' }); x += w; }
      return out;
    }
    case 'datum': {
      const h = e.h || 2.5, s = h * 2, p = e.p, bx = { x: p.x - s / 2, y: p.y + h * 2 };
      return [
        { k: 'fill', pts: [p, { x: p.x - h * 0.7, y: p.y + h }, { x: p.x + h * 0.7, y: p.y + h }] },
        { k: 'line', a: { x: p.x, y: p.y + h }, b: { x: p.x, y: bx.y } },
        { k: 'poly', closed: true, pts: [bx, { x: bx.x + s, y: bx.y }, { x: bx.x + s, y: bx.y + s }, { x: bx.x, y: bx.y + s }] },
        { k: 'text', p: { x: p.x, y: bx.y + s / 2 - h / 2 }, h, text: e.letter || 'A', rot: 0, align: 'center' },
      ];
    }
    case 'insert': {
      const b = CTX.blocks[e.name]; if (!b) return [];
      const f = insertXf(e), k = Math.abs(e.sx || 1), mir = (e.sx || 1) * (e.sy || 1) < 0;
      const out = [];
      for (const s of b.ents) for (const p of prims(s, b.ents)) {
        if (p.k === 'line') out.push({ k: 'line', a: f(p.a), b: f(p.b) });
        else if (p.k === 'poly' || p.k === 'fill') out.push({ ...p, pts: p.pts.map(f) });
        else if (p.k === 'circle') out.push({ k: 'circle', c: f(p.c), r: p.r * k });
        else if (p.k === 'arc') { const c = f(p.c), s1 = f(polar(p.c, p.r, p.a1)), s2 = f(polar(p.c, p.r, p.a2)); let a1 = ang(c, s1), a2 = ang(c, s2); if (mir) [a1, a2] = [a2, a1]; out.push({ k: 'arc', c, r: p.r * k, a1: norm(a1), a2: norm(a2) }); }
        else if (p.k === 'text') { const q = f(p.p), q2 = f(polar(p.p, 1, p.rot || 0)); out.push({ ...p, p: q, h: p.h * Math.abs(e.sy || 1), rot: ang(q, q2) }); }
      }
      return out;
    }
    default: return [];
  }
}
export function extents(ents) {
  let b = null;
  for (const e of ents) {
    const q = bbox(e, ents); if (!q) continue;
    b = b ? { x1: Math.min(b.x1, q.x1), y1: Math.min(b.y1, q.y1), x2: Math.max(b.x2, q.x2), y2: Math.max(b.y2, q.y2) } : q;
  }
  return b;
}

// ----- 엔티티 정규화 (AI·파일 입력 검증) -----
export function sanitize(e, layers) {
  if (!e || typeof e !== 'object') return null;
  const P = (p) => (p && isFinite(+p.x) && isFinite(+p.y) ? { x: +p.x, y: +p.y } : null);
  const n = { id: typeof e.id === 'string' && e.id ? e.id.slice(0, 40) : uid(), type: e.type, layer: layers && layers.some((l) => l.name === e.layer) ? e.layer : (layers ? (layers.find((l) => l.name === '0') || layers[0]).name : '0') };
  if (typeof e.color === 'string' && /^#[0-9a-f]{6}$/i.test(e.color)) n.color = e.color;
  if (['solid', 'dash', 'center', 'phantom', 'dot'].includes(e.lt)) n.lt = e.lt;
  if (+e.lw > 0) n.lw = Math.min(2, +e.lw);
  if (typeof e.gid === 'string') n.gid = e.gid;
  const deg = (v, isDeg) => (isDeg || Math.abs(+v) > 7 ? (+v * Math.PI) / 180 : +v);
  switch (e.type) {
    case 'line': n.p1 = P(e.p1); n.p2 = P(e.p2); if (!n.p1 || !n.p2) return null; break;
    case 'rect': { const a = P(e.p1), b = P(e.p2); if (!a || !b) return null; return { ...n, type: 'poly', closed: true, pts: [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }] }; }
    case 'poly': case 'spline': n.pts = (e.pts || []).map(P).filter(Boolean); n.closed = !!e.closed; if (n.pts.length < 2) return null; break;
    case 'leader': n.pts = (e.pts || []).map(P).filter(Boolean); n.text = String(e.text ?? '').slice(0, 300); n.h = +e.h > 0 ? +e.h : 2.5; if (n.pts.length < 2) return null; break;
    case 'circle': n.c = P(e.c); n.r = +e.r; if (!n.c || !(n.r > 0)) return null; break;
    case 'arc': n.c = P(e.c); n.r = +e.r; if (!n.c || !(n.r > 0)) return null; n.a1 = norm(deg(e.a1, e.deg)); n.a2 = norm(deg(e.a2, e.deg)); break;
    case 'ellipse': n.c = P(e.c); n.rx = +e.rx; n.ry = +e.ry; n.rot = deg(e.rot || 0, e.deg); if (!n.c || !(n.rx > 0) || !(n.ry > 0)) return null; if (e.a1 != null) { n.a1 = deg(e.a1, e.deg); n.a2 = deg(e.a2, e.deg); } break;
    case 'text': n.p = P(e.p); n.h = +e.h > 0 ? +e.h : 5; n.text = String(e.text ?? '').slice(0, 500); n.rot = deg(e.rot || 0, e.deg); if (e.align === 'center') n.align = 'center'; if (!n.p) return null; break;
    case 'point': n.p = P(e.p); n.size = +e.size > 0 ? +e.size : 1; if (!n.p) return null; break;
    case 'hatch': n.loops = (e.loops || []).map((l) => (l || []).map(P).filter(Boolean)).filter((l) => l.length > 2); n.pat = HATCHES.includes(e.pat) ? e.pat : 'ANSI31'; n.sc = +e.sc > 0 ? +e.sc : 1; n.ang = +e.ang || 0; if (!n.loops.length) return null; break;
    case 'insert': n.name = String(e.name || ''); n.p = P(e.p); n.sx = +e.sx || 1; n.sy = +e.sy || 1; n.rot = deg(e.rot || 0, e.deg); if (!n.p || !CTX.blocks[n.name]) return null; break;
    case 'tol': n.p = P(e.p); n.h = +e.h > 0 ? +e.h : 2.5; n.cells = (e.cells || []).map((c) => String(c).slice(0, 20)).slice(0, 6); if (!n.p) return null; break;
    case 'datum': n.p = P(e.p); n.h = +e.h > 0 ? +e.h : 2.5; n.letter = String(e.letter || 'A').slice(0, 3); if (!n.p) return null; break;
    case 'dim': {
      n.kind = ['aligned', 'horizontal', 'vertical', 'radius', 'diameter', 'angular'].includes(e.kind) ? e.kind : 'aligned';
      n.th = +e.th > 0 ? +e.th : 2.5;
      if (e.text) n.text = String(e.text).slice(0, 60);
      const DP = (q) => { if (!q) return null; const o = P(q) || { x: 0, y: 0 }; if (q.ref && typeof q.ref.id === 'string') o.ref = { id: q.ref.id, key: String(q.ref.key) }; return P(q) || o.ref ? o : null; };
      if (n.kind === 'radius' || n.kind === 'diameter') { n.ref = typeof e.ref === 'string' ? e.ref : undefined; n.c = P(e.c); n.r = +e.r || 0; n.angle = isFinite(+e.angle) ? +e.angle : Math.PI / 4; if (!n.ref && !n.c) return null; }
      else if (n.kind === 'angular') { n.c = DP(e.c); n.p1 = DP(e.p1); n.p2 = DP(e.p2); n.r = +e.r || 0; if (!n.c || !n.p1 || !n.p2) return null; }
      else { n.a = DP(e.a); n.b = DP(e.b); n.off = isFinite(+e.off) ? +e.off : 10; if (!n.a || !n.b) return null; }
      break;
    }
    default: return null;
  }
  return n;
}
