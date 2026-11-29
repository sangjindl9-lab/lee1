// ===== 수정 명령 엔진 =====
import { uid, dist, ang, polar, norm, arcSpan, closestOnSeg, closestOnLine, intersections, segs, hitDist, pointInPoly, polyArea, lineLine, rayCircle, explode, sampleEllipse, sampleSpline, transformEnt, fRot, fMove } from './geom.js';

const clone = (o) => JSON.parse(JSON.stringify(o));
const bounds = (ents, id) => ents.filter((o) => o.id !== id && !['dim', 'text', 'hatch', 'tol', 'datum', 'point'].includes(o.type));

// 간격띄우기
export function offsetEnt(e, d, side) {
  if (e.type === 'circle' || e.type === 'arc') {
    const out = dist(e.c, side) > e.r; const r = e.r + (out ? d : -d);
    if (r <= 0) return null; return { ...clone(e), id: uid(), r };
  }
  if (e.type === 'ellipse') { const out = !pointInPoly(side, sampleEllipse(e)); const k = out ? d : -d; if (e.rx + k <= 0 || e.ry + k <= 0) return null; return { ...clone(e), id: uid(), type: 'poly', closed: true, pts: offsetPts(sampleEllipse(e).slice(0, -1), true, d, side) }; }
  if (e.type === 'line') {
    const t = ang(e.p1, e.p2), cr = (e.p2.x - e.p1.x) * (side.y - e.p1.y) - (e.p2.y - e.p1.y) * (side.x - e.p1.x);
    const n = t + (cr > 0 ? Math.PI / 2 : -Math.PI / 2);
    return { ...clone(e), id: uid(), p1: polar(e.p1, d, n), p2: polar(e.p2, d, n) };
  }
  if (e.type === 'poly' || e.type === 'spline') {
    const pts = e.type === 'spline' ? sampleSpline(e.pts, e.closed) : e.pts;
    const np = offsetPts(pts, e.closed && e.type === 'poly', d, side);
    return np ? { ...clone(e), type: 'poly', id: uid(), pts: np, closed: e.closed } : null;
  }
  return null;
}
export function offsetPts(pts, closed, d, side) {
  const N = pts.length; if (N < 2) return null;
  let sgn;
  if (closed) { const A = polyArea(pts); const inside = pointInPoly(side, pts); sgn = (A > 0) === inside ? 1 : -1; }
  else { let bi = 0, bd = Infinity; for (let i = 0; i < N - 1; i++) { const q = closestOnSeg(side, pts[i], pts[i + 1]), dd = dist(q, side); if (dd < bd) { bd = dd; bi = i; } } const a = pts[bi], b = pts[bi + 1]; sgn = ((b.x - a.x) * (side.y - a.y) - (b.y - a.y) * (side.x - a.x)) > 0 ? 1 : -1; }
  const S = []; for (let i = 0; i < N - 1; i++) S.push([pts[i], pts[i + 1]]); if (closed) S.push([pts[N - 1], pts[0]]);
  const lines = S.filter(([a, b]) => dist(a, b) > 1e-9).map(([a, b]) => { const n = ang(a, b) + sgn * Math.PI / 2; return [polar(a, d, n), polar(b, d, n)]; });
  const li = (L1, L2) => { const q = lineLine(L1[0], L1[1], L2[0], L2[1]); return q ? { x: q.x, y: q.y } : L1[1]; };
  const np = [];
  if (closed) for (let i = 0; i < lines.length; i++) np.push(li(lines[(i - 1 + lines.length) % lines.length], lines[i]));
  else { np.push(lines[0][0]); for (let i = 1; i < lines.length; i++) np.push(li(lines[i - 1], lines[i])); np.push(lines[lines.length - 1][1]); }
  return np;
}

// 자르기
export function trimEnt(e, pick, ents) {
  const others = bounds(ents, e.id);
  if (e.type === 'line') {
    const L = dist(e.p1, e.p2) || 1, ts = [0, 1];
    for (const o of others) for (const q of intersections(e, o)) ts.push(dist(e.p1, q) / L);
    ts.sort((a, b) => a - b);
    const tp = dist(e.p1, closestOnSeg(pick, e.p1, e.p2)) / L;
    let lo = 0, hi = 1;
    for (const t of ts) { if (t <= tp && t > lo + 1e-9) lo = t; if (t >= tp && t < hi - 1e-9) hi = t; }
    if (lo <= 1e-9 && hi >= 1 - 1e-9) return null;
    const P = (t) => ({ x: e.p1.x + (e.p2.x - e.p1.x) * t, y: e.p1.y + (e.p2.y - e.p1.y) * t });
    const out = [];
    if (lo > 1e-9) out.push({ ...e, p1: e.p1, p2: P(lo) });
    if (hi < 1 - 1e-9) out.push({ ...e, id: out.length ? uid() : e.id, p1: P(hi), p2: e.p2 });
    return out;
  }
  if (e.type === 'circle') {
    const qs = []; for (const o of others) qs.push(...intersections(e, o));
    if (qs.length < 2) return null;
    const as = qs.map((q) => norm(ang(e.c, q))).sort((a, b) => a - b);
    const tp = norm(ang(e.c, pick));
    let i = as.findIndex((a) => a > tp); if (i < 0) i = 0;
    return [{ ...e, type: 'arc', a1: as[i], a2: as[(i - 1 + as.length) % as.length] }];
  }
  if (e.type === 'arc') {
    const qs = []; for (const o of others) qs.push(...intersections(e, o));
    const rel = (t) => norm(t - e.a1), span = arcSpan(e.a1, e.a2);
    const ts = [0, span, ...qs.map((q) => rel(ang(e.c, q)))].sort((a, b) => a - b);
    const tp = rel(ang(e.c, pick));
    let lo = 0, hi = span;
    for (const t of ts) { if (t <= tp && t > lo + 1e-9) lo = t; if (t >= tp && t < hi - 1e-9) hi = t; }
    if (lo <= 1e-9 && hi >= span - 1e-9) return null;
    const out = [];
    if (lo > 1e-9) out.push({ ...e, a2: norm(e.a1 + lo) });
    if (hi < span - 1e-9) out.push({ ...e, id: out.length ? uid() : e.id, a1: norm(e.a1 + hi) });
    return out;
  }
  if (e.type === 'poly') {
    const ex = explode(e); let bi = 0, bd = Infinity;
    ex.forEach((l, i) => { const d = hitDist(l, pick); if (d < bd) { bd = d; bi = i; } });
    const res = trimEnt(ex[bi], pick, [...ents.filter((o) => o.id !== e.id), ...ex]);
    if (!res) return null;
    const rest = [...ex.filter((_, i) => i !== bi), ...res.map((r) => ({ ...r, id: uid() }))];
    return joinEnts(rest).map((x, i) => (i === 0 ? { ...x, id: e.id } : x));
  }
  return null;
}

// 연장: 선택한 끝을 가장 가까운 경계까지
export function extendEnt(e, pick, ents) {
  const others = bounds(ents, e.id);
  if (e.type === 'line' || (e.type === 'poly' && !e.closed)) {
    const isLine = e.type === 'line';
    const pts = isLine ? [e.p1, e.p2] : e.pts;
    const atStart = dist(pick, pts[0]) < dist(pick, pts[pts.length - 1]);
    const A = atStart ? pts[1] : pts[pts.length - 2], B = atStart ? pts[0] : pts[pts.length - 1];
    const L0 = dist(A, B); let best = null, bt = Infinity;
    for (const o of others) {
      const cands = [];
      if (o.type === 'circle' || o.type === 'arc') cands.push(...rayCircle(A, B, o).map((q) => ({ x: q.x, y: q.y, t: q.t })));
      else for (const [c, d] of segs(o)) { const q = lineLine(A, B, c, d); if (q && q.u >= -1e-9 && q.u <= 1 + 1e-9) cands.push(q); }
      for (const q of cands) if (q.t > 1 + 1e-7 && q.t < bt) { bt = q.t; best = { x: q.x, y: q.y }; }
    }
    if (!best || L0 === 0) return null;
    const n = clone(e);
    if (isLine) { if (atStart) n.p1 = best; else n.p2 = best; }
    else { if (atStart) n.pts[0] = best; else n.pts[n.pts.length - 1] = best; }
    return n;
  }
  if (e.type === 'arc') {
    const atStart = dist(pick, polar(e.c, e.r, e.a1)) < dist(pick, polar(e.c, e.r, e.a2));
    const full = { ...e, type: 'circle' }; let best = null, bd = Infinity;
    for (const o of others) for (const q of intersections(full, o)) {
      const t = norm(ang(e.c, q)); const d = atStart ? norm(e.a1 - t) : norm(t - e.a2);
      if (d > 1e-7 && d < bd && !(t > 0 && false)) { bd = d; best = t; }
    }
    if (best == null) return null;
    return atStart ? { ...e, a1: best } : { ...e, a2: best };
  }
  return null;
}

// 모깎기 (두 선)
export function filletLines(e1, p1, e2, p2, r) {
  if (e1.type !== 'line' || e2.type !== 'line') return null;
  const X = lineLine(e1.p1, e1.p2, e2.p1, e2.p2); if (!X) return null;
  const far = (e, p) => { const keep = closestOnLine(p, e.p1, e.p2); return dist(e.p1, X) > 1e-9 && ((e.p1.x - X.x) * (keep.x - X.x) + (e.p1.y - X.y) * (keep.y - X.y)) > 0 ? e.p1 : e.p2; };
  const F1 = far(e1, p1), F2 = far(e2, p2);
  const X0 = { x: X.x, y: X.y };
  if (!r) return { lines: [{ ...e1, p1: F1, p2: X0 }, { ...e2, p1: X0, p2: F2 }], arc: null };
  const u1 = ang(X0, F1), u2 = ang(X0, F2);
  let th = norm(u2 - u1); if (th > Math.PI) th = Math.PI * 2 - th;
  if (th < 1e-6 || Math.abs(th - Math.PI) < 1e-6) return null;
  const t = r / Math.tan(th / 2);
  if (t > dist(X0, F1) + 1e-9 || t > dist(X0, F2) + 1e-9) return { err: '반지름이 너무 큽니다.' };
  const T1 = polar(X0, t, u1), T2 = polar(X0, t, u2);
  const bis = u1 + (norm(u2 - u1) > Math.PI ? -(Math.PI * 2 - norm(u2 - u1)) / 2 : norm(u2 - u1) / 2);
  const C = polar(X0, r / Math.sin(th / 2), bis);
  let a1 = ang(C, T1), a2 = ang(C, T2);
  if (norm(a2 - a1) > Math.PI) [a1, a2] = [a2, a1];
  return { lines: [{ ...e1, p1: F1, p2: T1 }, { ...e2, p1: T2, p2: F2 }], arc: { id: uid(), type: 'arc', layer: e1.layer, c: C, r, a1: norm(a1), a2: norm(a2) } };
}
// 모따기
export function chamferLines(e1, p1, e2, p2, d1, d2) {
  const f = filletLines(e1, p1, e2, p2, 0); if (!f || !f.lines) return null;
  const X = f.lines[0].p2, F1 = f.lines[0].p1, F2 = f.lines[1].p2;
  if (d1 > dist(X, F1) || d2 > dist(X, F2)) return { err: '모따기 거리가 너무 큽니다.' };
  const T1 = polar(X, d1, ang(X, F1)), T2 = polar(X, d2, ang(X, F2));
  return { lines: [{ ...e1, p1: F1, p2: T1 }, { ...e2, p1: T2, p2: F2 }], extra: { id: uid(), type: 'line', layer: e1.layer, p1: T1, p2: T2 } };
}
// 폴리선 모든 꼭짓점 모깎기/모따기
export function polyCorners(e, r, chamfer) {
  if (e.type !== 'poly') return null;
  const pts = e.pts, N = pts.length, out = [];
  for (let i = 0; i < N; i++) {
    const isEnd = !e.closed && (i === 0 || i === N - 1);
    if (isEnd) { out.push(pts[i]); continue; }
    const P = pts[(i - 1 + N) % N], C = pts[i], Q = pts[(i + 1) % N];
    const u1 = ang(C, P), u2 = ang(C, Q); let th = norm(u2 - u1); if (th > Math.PI) th = Math.PI * 2 - th;
    if (th < 1e-6 || Math.abs(th - Math.PI) < 1e-6) { out.push(C); continue; }
    const t = chamfer ? r : r / Math.tan(th / 2);
    if (t > dist(C, P) / 2 + 1e-9 || t > dist(C, Q) / 2 + 1e-9) { out.push(C); continue; }
    const T1 = polar(C, t, u1), T2 = polar(C, t, u2);
    if (chamfer) { out.push(T1, T2); continue; }
    const bis = ang(C, { x: (T1.x + T2.x) / 2, y: (T1.y + T2.y) / 2 }); const O = polar(C, r / Math.sin(th / 2), bis);
    let a1 = ang(O, T1), a2 = ang(O, T2); const ccw = norm(a2 - a1) <= Math.PI; const span = ccw ? norm(a2 - a1) : -norm(a1 - a2);
    const n = Math.max(4, Math.ceil(Math.abs(span) / 0.15));
    for (let k = 0; k <= n; k++) out.push(polar(O, r, a1 + (span * k) / n));
  }
  return { ...e, pts: out };
}

// 끊기: 두 점 사이 삭제 (점 하나면 그 자리에서 분할)
export function breakEnt(e, a, b) {
  if (e.type === 'line') {
    const L = dist(e.p1, e.p2); const ta = dist(e.p1, closestOnSeg(a, e.p1, e.p2)) / L, tb = dist(e.p1, closestOnSeg(b, e.p1, e.p2)) / L;
    const [lo, hi] = [Math.min(ta, tb), Math.max(ta, tb)];
    const P = (t) => ({ x: e.p1.x + (e.p2.x - e.p1.x) * t, y: e.p1.y + (e.p2.y - e.p1.y) * t });
    const out = [];
    if (lo > 1e-9) out.push({ ...e, p2: P(lo) });
    if (hi < 1 - 1e-9) out.push({ ...e, id: out.length ? uid() : e.id, p1: P(hi) });
    return out;
  }
  if (e.type === 'circle') { const t1 = norm(ang(e.c, a)), t2 = norm(ang(e.c, b)); if (Math.abs(t1 - t2) < 1e-9) return null; return [{ ...e, type: 'arc', a1: t2, a2: t1 }]; }
  if (e.type === 'arc') {
    const rel = (p) => norm(ang(e.c, p) - e.a1), span = arcSpan(e.a1, e.a2);
    const [lo, hi] = [Math.min(rel(a), rel(b)), Math.max(rel(a), rel(b))].map((x) => Math.min(x, span));
    const out = [];
    if (lo > 1e-9) out.push({ ...e, a2: norm(e.a1 + lo) });
    if (hi < span - 1e-9) out.push({ ...e, id: out.length ? uid() : e.id, a1: norm(e.a1 + hi) });
    return out;
  }
  if (e.type === 'poly') {
    const pts = e.closed ? [...e.pts, e.pts[0]] : e.pts;
    const locate = (p) => { let bi = 0, bd = Infinity, bq = null; for (let i = 0; i < pts.length - 1; i++) { const q = closestOnSeg(p, pts[i], pts[i + 1]), d = dist(q, p); if (d < bd) { bd = d; bi = i; bq = q; } } return { i: bi, q: bq, s: bi + dist(pts[bi], bq) / (dist(pts[bi], pts[bi + 1]) || 1) }; };
    let A = locate(a), B = locate(b); if (A.s > B.s) [A, B] = [B, A];
    const first = [...pts.slice(0, A.i + 1), A.q], second = [B.q, ...pts.slice(B.i + 1)];
    if (e.closed) { const merged = [...second, ...first.slice(1)]; return [{ ...e, closed: false, pts: merged }]; }
    const out = [];
    if (first.length >= 2 && dist(first[0], A.q) > 1e-9) out.push({ ...e, pts: first });
    if (second.length >= 2 && dist(B.q, pts[pts.length - 1]) > 1e-9) out.push({ ...e, id: out.length ? uid() : e.id, pts: second });
    return out;
  }
  return null;
}

// 결합: 끝점이 맞닿은 선·폴리선을 하나의 폴리선으로
export function joinEnts(list, tol = 1e-6) {
  const chains = list.filter((e) => e.type === 'line' || (e.type === 'poly' && !e.closed)).map((e) => ({ src: e, pts: e.type === 'line' ? [e.p1, e.p2] : [...e.pts] }));
  const others = list.filter((e) => !(e.type === 'line' || (e.type === 'poly' && !e.closed)));
  const near = (p, q) => dist(p, q) <= tol;
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < chains.length; i++) for (let j = i + 1; j < chains.length; j++) {
      const A = chains[i].pts, B = chains[j].pts;
      let r = null;
      if (near(A[A.length - 1], B[0])) r = [...A, ...B.slice(1)];
      else if (near(A[A.length - 1], B[B.length - 1])) r = [...A, ...B.slice(0, -1).reverse()];
      else if (near(A[0], B[B.length - 1])) r = [...B, ...A.slice(1)];
      else if (near(A[0], B[0])) r = [...B.slice().reverse(), ...A.slice(1)];
      if (r) { chains[i] = { src: chains[i].src, pts: r, joined: true }; chains.splice(j, 1); merged = true; break outer; }
    }
  }
  const out = chains.map((c) => {
    if (!c.joined && c.src.type === 'line') return c.src;
    const closed = c.pts.length > 3 && near(c.pts[0], c.pts[c.pts.length - 1]);
    return { ...c.src, type: 'poly', pts: closed ? c.pts.slice(0, -1) : c.pts, closed, p1: undefined, p2: undefined };
  }).map((e) => { delete e.p1; delete e.p2; return e; });
  return [...out, ...others];
}

// 길이 조정: 증분(delta) 또는 전체(total)
export function lengthenEnt(e, pick, mode, v) {
  if (e.type === 'line') {
    const L = dist(e.p1, e.p2), nl = mode === 'total' ? v : mode === 'percent' ? (L * v) / 100 : L + v; if (nl <= 0) return null;
    const atStart = dist(pick, e.p1) < dist(pick, e.p2);
    return atStart ? { ...e, p1: polar(e.p2, nl, ang(e.p2, e.p1)) } : { ...e, p2: polar(e.p1, nl, ang(e.p1, e.p2)) };
  }
  if (e.type === 'arc') {
    const span = arcSpan(e.a1, e.a2), L = span * e.r, nl = mode === 'total' ? v : mode === 'percent' ? (L * v) / 100 : L + v; if (nl <= 0 || nl / e.r >= Math.PI * 2) return null;
    const d = nl / e.r - span, atStart = dist(pick, polar(e.c, e.r, e.a1)) < dist(pick, polar(e.c, e.r, e.a2));
    return atStart ? { ...e, a1: norm(e.a1 - d) } : { ...e, a2: norm(e.a2 + d) };
  }
  return null;
}

// 신축: 걸침 창 안의 꼭짓점만 이동
export function stretchEnt(e, r, f) {
  const inR = (p) => p && p.x >= r.x1 && p.x <= r.x2 && p.y >= r.y1 && p.y <= r.y2;
  const n = clone(e);
  if (n.type === 'line') { const a = inR(n.p1), b = inR(n.p2); if (a && b) return transformEnt(e, f); if (a) n.p1 = f(n.p1); if (b) n.p2 = f(n.p2); return n; }
  if (n.type === 'poly' || n.type === 'spline' || n.type === 'leader') { n.pts = n.pts.map((p) => (inR(p) ? f(p) : p)); return n; }
  if (n.type === 'arc') { const s = polar(e.c, e.r, e.a1), en = polar(e.c, e.r, e.a2), m = polar(e.c, e.r, e.a1 + arcSpan(e.a1, e.a2) / 2); if (inR(e.c) || (inR(s) && inR(en))) return transformEnt(e, f); if (inR(s) || inR(en)) { const a3 = { c: null }; const S = inR(s) ? f(s) : s, E = inR(en) ? f(en) : en; void a3; const q = arc3(S, m, E); return q ? { ...n, ...q } : n; } return n; }
  if (['circle', 'ellipse', 'text', 'point', 'insert', 'tol', 'datum'].includes(n.type)) { const c = n.c || n.p; return inR(c) ? transformEnt(e, f) : n; }
  if (n.type === 'hatch') { n.loops = n.loops.map((l) => l.map((p) => (inR(p) ? f(p) : p))); return n; }
  if (n.type === 'dim') { for (const k of ['a', 'b', 'c', 'p1', 'p2']) if (n[k] && !n[k].ref && inR(n[k])) { const q = f(n[k]); n[k] = { ...n[k], x: q.x, y: q.y }; } return n; }
  return n;
}
function arc3(p1, p2, p3) {
  const ax = p1.x, ay = p1.y, bx = p2.x, by = p2.y, cx = p3.x, cy = p3.y;
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by)); if (Math.abs(d) < 1e-9) return null;
  const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
  const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
  const c = { x: ux, y: uy }; let a1 = ang(c, p1), a3 = ang(c, p3);
  if (((bx - ax) * (cy - ay) - (by - ay) * (cx - ax)) <= 0) [a1, a3] = [a3, a1];
  return { c, r: dist(c, p1), a1: norm(a1), a2: norm(a3) };
}

// 배열
export function arrayRect(sel, rows, cols, dx, dy) {
  const out = [];
  for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) { if (!i && !j) continue; for (const e of sel) { const n = transformEnt(e, fMove(j * dx, i * dy)); n.id = uid(); out.push(n); } }
  return out;
}
export function arrayPolar(sel, c, count, total, rotateItems) {
  const out = []; const full = Math.abs(total - 360) < 1e-9;
  const step = ((full ? total / count : total / Math.max(1, count - 1)) * Math.PI) / 180;
  for (let k = 1; k < count; k++) for (const e of sel) {
    let n;
    if (rotateItems) n = transformEnt(e, fRot(c, step * k));
    else { const b = e.c || e.p || e.p1 || (e.pts && e.pts[0]) || c; const q = fRot(c, step * k)(b); n = transformEnt(e, fMove(q.x - b.x, q.y - b.y)); }
    n.id = uid(); out.push(n);
  }
  return out;
}
// 등분할(n등분) / 길이분할(간격)
export function pointsAlong(e, { n, step }) {
  let pts;
  if (e.type === 'line') pts = [e.p1, e.p2];
  else if (e.type === 'poly') pts = e.closed ? [...e.pts, e.pts[0]] : e.pts;
  else if (e.type === 'circle') pts = Array.from({ length: 181 }, (_, i) => polar(e.c, e.r, (i / 180) * Math.PI * 2));
  else if (e.type === 'arc') { const sp = arcSpan(e.a1, e.a2); pts = Array.from({ length: 121 }, (_, i) => polar(e.c, e.r, e.a1 + (sp * i) / 120)); }
  else if (e.type === 'ellipse') pts = sampleEllipse(e, 240);
  else if (e.type === 'spline') pts = sampleSpline(e.pts, e.closed, 24);
  else return [];
  const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
  const L = cum[cum.length - 1]; if (!L) return [];
  const at = (s) => { let i = cum.findIndex((c) => c >= s); if (i <= 0) i = 1; const t = (s - cum[i - 1]) / (cum[i] - cum[i - 1] || 1); return { x: pts[i - 1].x + (pts[i].x - pts[i - 1].x) * t, y: pts[i - 1].y + (pts[i].y - pts[i - 1].y) * t, ang: ang(pts[i - 1], pts[i]) }; };
  const out = [];
  if (n) for (let k = 1; k < n; k++) out.push(at((L * k) / n));
  if (step) for (let s = step; s < L - 1e-9; s += step) out.push({ ...at(s), s });
  return out;
}
