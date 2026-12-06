// 거리·면적·각도·반지름·호 길이 측정. 점을 찍어 가며 선을 그리고, 값은 화면 크기 고정 라벨로 보여 준다.
import { t } from './i18n.js';
import { el, fmtLen, fmtArea } from './ui.js';

export function polyLength(pts) {
  let d = 0;
  for (let i = 1; i < pts.length; i++) d += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return d;
}
export function polyArea(pts) {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[(i + 1) % pts.length];
    a += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a) / 2;
}
/** 세 점이 이루는 각(가운데 점이 꼭짓점) — 도(degree) */
export function angleDeg([a, b, c]) {
  if (!a || !b || !c) return 0;
  const u = { x: a.x - b.x, y: a.y - b.y };
  const v = { x: c.x - b.x, y: c.y - b.y };
  const cos = (u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y) || 1);
  return Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
}
/** 세 점을 지나는 원: { cx, cy, r } (일직선이면 null) */
export function circle3([p1, p2, p3]) {
  if (!p1 || !p2 || !p3) return null;
  const ax = p1.x, ay = p1.y, bx = p2.x, by = p2.y, cx = p3.x, cy = p3.y;
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-9) return null;
  const ux = ((ax * ax + ay * ay) * (by - cy) + (bx * bx + by * by) * (cy - ay) + (cx * cx + cy * cy) * (ay - by)) / d;
  const uy = ((ax * ax + ay * ay) * (cx - bx) + (bx * bx + by * by) * (ax - cx) + (cx * cx + cy * cy) * (bx - ax)) / d;
  return { cx: ux, cy: uy, r: Math.hypot(ax - ux, ay - uy) };
}
/** 세 점을 지나는 호의 길이(가운데 점을 지나는 쪽) */
export function arcLength3(pts) {
  const c = circle3(pts);
  if (!c) return polyLength(pts);
  const ang = (p) => Math.atan2(p.y - c.cy, p.x - c.cx);
  const norm = (a) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const a0 = ang(pts[0]), a2 = ang(pts[2]), a1 = ang(pts[1]);
  const sweepCCW = norm(a2 - a0);
  const midCCW = norm(a1 - a0);
  const sweep = midCCW <= sweepCCW ? sweepCCW : Math.PI * 2 - sweepCCW;
  return c.r * sweep;
}
export function arcSamples(pts, n = 40) {
  const c = circle3(pts);
  if (!c) return pts;
  const ang = (p) => Math.atan2(p.y - c.cy, p.x - c.cx);
  const norm = (a) => ((a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
  const a0 = ang(pts[0]), a2 = ang(pts[2]), a1 = ang(pts[1]);
  const sweepCCW = norm(a2 - a0);
  const midCCW = norm(a1 - a0);
  const ccw = midCCW <= sweepCCW;
  const total = ccw ? sweepCCW : Math.PI * 2 - sweepCCW;
  const out = [];
  for (let i = 0; i <= n; i++) {
    const a = ccw ? a0 + total * i / n : a0 - total * i / n;
    out.push({ x: c.cx + Math.cos(a) * c.r, y: c.cy + Math.sin(a) * c.r });
  }
  return out;
}
const NS = 'http://www.w3.org/2000/svg';
export function svgEl(tag, attrs) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}

export const KIND_NAME = {
  distance: '거리', area: '면적', angle: '각도', radius: '반지름', arclen: '호 길이',
};
export function kindName(kind) { return t(KIND_NAME[kind] || kind); }
/** 측정 종류별로 필요한 점 개수 */
export const MIN_PTS = { distance: 2, area: 3, angle: 3, radius: 2, arclen: 3 };

/**
 * opts:
 *  stage        — createStage() 결과
 *  labelLayer   — 라벨을 넣을 div(무대 위, 변환 없음)
 *  locate(pt)   — 내용 좌표 → { key, x, y, origin:{x,y}, g, toContent? } (해당 쪽의 SVG 그룹과 쪽 안 좌표;
 *                 toContent(p) 가 있으면 쪽 좌표→내용 좌표 변환에 그것을 쓴다). 없으면 null
 *  mmPerUnit(key) — 쪽 좌표 1 단위가 몇 mm 인지. 모르면 null
 *  askScale(key, p1, p2) — 축척을 모를 때 물어보는 함수(Promise<boolean>)
 *  onChange()   — 측정 목록이 바뀌었을 때
 */
export function createMeasure(opts) {
  const items = []; // { key, kind, pts:[{x,y}], el, label }
  let mode = null;
  let cur = null;
  let awaitingScale = null;

  function rawValue(item) {
    if (item.kind === 'angle') return angleDeg(item.pts);
    if (item.kind === 'radius') return polyLength(item.pts.slice(0, 2));
    if (item.kind === 'arclen') return arcLength3(item.pts);
    if (item.kind === 'area') return polyArea(item.pts);
    return polyLength(item.pts);
  }
  function labelFor(item) {
    const mm = opts.mmPerUnit(item.key);
    if (item.kind === 'angle') return rawValue(item).toFixed(1) + '°';
    if (item.kind === 'radius') {
      const d = rawValue(item);
      return 'R ' + (mm ? fmtLen(d * mm) : d.toFixed(1) + t(' 단위'));
    }
    if (item.kind === 'arclen') {
      const d = rawValue(item);
      return '⌒ ' + (mm ? fmtLen(d * mm) : d.toFixed(1) + t(' 단위'));
    }
    if (item.kind === 'area') {
      const a = polyArea(item.pts);
      return mm ? fmtArea(a * mm * mm) : a.toFixed(1) + t(' 단위²');
    }
    const d = polyLength(item.pts);
    return mm ? fmtLen(d * mm) : d.toFixed(1) + t(' 단위');
  }
  /** 목록에 보여 줄 값(단위 포함) */
  function valueOf(item) { return labelFor(item); }
  function anchor(item) {
    if (item.kind === 'area') {
      const c = item.pts.reduce((s, p) => ({ x: s.x + p.x, y: s.y + p.y }), { x: 0, y: 0 });
      return { x: c.x / item.pts.length, y: c.y / item.pts.length };
    }
    if (item.kind === 'angle' || item.kind === 'arclen') return item.pts[Math.min(1, item.pts.length - 1)];
    if (item.kind === 'radius') {
      const [a, b] = item.pts;
      return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a;
    }
    const p = item.pts[item.pts.length - 1], q = item.pts[item.pts.length - 2] || p;
    return { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  }
  function pathPoints(item) {
    if (item.kind === 'arclen' && item.pts.length >= 3) return arcSamples(item.pts, 28);
    return item.pts;
  }
  function draw(item) {
    if (item.el) item.el.remove();
    const g = svgEl('g', { class: 'measure' });
    const pts = pathPoints(item);
    const str = pts.map((p) => `${p.x},${p.y}`).join(' ');
    const closed = item.kind === 'area' && item.done;
    g.appendChild(svgEl(closed ? 'polygon' : 'polyline', { points: str }));
    const r = item.markerR ? item.markerR() : 3;
    for (const p of item.pts) g.appendChild(svgEl('circle', { cx: p.x, cy: p.y, r }));
    if (item.kind === 'radius' && item.pts.length >= 2) {
      g.appendChild(svgEl('circle', { class: 'rad', cx: item.pts[0].x, cy: item.pts[0].y, r: Math.max(1, polyLength(item.pts.slice(0, 2))) }));
    }
    if (item.kind === 'angle' && item.pts.length >= 3) {
      const b = item.pts[1];
      const rr = Math.min(polyLength([b, item.pts[0]]), polyLength([b, item.pts[2]])) * 0.35;
      if (rr > 0) {
        const a0 = Math.atan2(item.pts[0].y - b.y, item.pts[0].x - b.x);
        const a1 = Math.atan2(item.pts[2].y - b.y, item.pts[2].x - b.x);
        let sweep = a1 - a0;
        while (sweep <= -Math.PI) sweep += Math.PI * 2;
        while (sweep > Math.PI) sweep -= Math.PI * 2;
        const steps = 24, ap = [];
        for (let i = 0; i <= steps; i++) {
          const ang = a0 + sweep * i / steps;
          ap.push(`${b.x + Math.cos(ang) * rr},${b.y + Math.sin(ang) * rr}`);
        }
        g.appendChild(svgEl('polyline', { points: ap.join(' '), class: 'arc' }));
      }
    }
    item.el = g;
    item.g.appendChild(g);
    if (!item.label) { item.label = el('div', 'mlabel'); opts.labelLayer.appendChild(item.label); }
    item.label.textContent = labelFor(item);
    place(item);
  }
  function place(item) {
    const tr = opts.stage.transform;
    const a = anchor(item);
    const c = item.toContent ? item.toContent(a) : { x: item.origin.x + a.x, y: item.origin.y + a.y };
    item.label.style.left = c.x * tr.s + tr.tx + 'px';
    item.label.style.top = c.y * tr.s + tr.ty + 'px';
  }
  function refresh() { for (const it of items) if (it.label) place(it); }
  opts.stage.onChange(refresh);

  async function addPoint(pt) {
    if (!mode) return;
    const loc = opts.locate(pt);
    if (!loc) return;
    if (awaitingScale) {
      awaitingScale.pts.push({ x: loc.x, y: loc.y });
      awaitingScale.g = loc.g; awaitingScale.origin = loc.origin; awaitingScale.key = loc.key; awaitingScale.toContent = loc.toContent; awaitingScale.markerR = loc.markerR;
      draw(awaitingScale);
      if (awaitingScale.pts.length === 2) {
        const [p1, p2] = awaitingScale.pts;
        const ok = await opts.askScale(loc.key, p1, p2);
        awaitingScale.el.remove(); awaitingScale.label.remove();
        awaitingScale = null;
        if (ok) opts.onChange();
      }
      return;
    }
    if (opts.mmPerUnit(loc.key) == null && opts.askScale) {
      awaitingScale = { key: loc.key, kind: 'distance', pts: [{ x: loc.x, y: loc.y }], g: loc.g, origin: loc.origin, toContent: loc.toContent, markerR: loc.markerR };
      draw(awaitingScale);
      awaitingScale.label.textContent = t('기준 길이의 두 번째 점을 누르세요');
      return;
    }
    if (!cur || cur.key !== loc.key) {
      finish();
      cur = { key: loc.key, kind: mode, pts: [], g: loc.g, origin: loc.origin, toContent: loc.toContent, markerR: loc.markerR, done: false };
      items.push(cur);
    }
    cur.pts.push({ x: loc.x, y: loc.y });
    // 필요한 점을 다 찍으면 저절로 마무리한다.
    if (cur.pts.length >= MIN_PTS[cur.kind]) { finish(); return; }
    draw(cur);
  }
  function finish() {
    if (!cur) return;
    const min = MIN_PTS[cur.kind] || 2;
    if (cur.pts.length < min) remove(cur);
    else { cur.done = true; draw(cur); }
    cur = null;
    opts.onChange();
  }
  function remove(item) {
    if (item.el) item.el.remove();
    if (item.label) item.label.remove();
    const i = items.indexOf(item);
    if (i >= 0) items.splice(i, 1);
  }

  return {
    items,
    get mode() { return mode; },
    setMode(m) { finish(); mode = m; if (awaitingScale) { awaitingScale.el.remove(); awaitingScale.label.remove(); awaitingScale = null; } },
    addPoint,
    finish,
    /** 마지막 점(또는 마지막 측정)을 지운다. */
    undo() {
      if (cur && cur.pts.length) { cur.pts.pop(); if (cur.pts.length) draw(cur); else { remove(cur); cur = null; } return true; }
      if (items.length) { remove(items[items.length - 1]); opts.onChange(); return true; }
      return false;
    },
    clear() { for (const it of [...items]) remove(it); cur = null; opts.onChange(); },
    /** 축척이 바뀌었을 때 라벨 다시 계산 */
    relabel() { for (const it of items) { if (it.label) it.label.textContent = labelFor(it); } },
    /** 쪽 그룹이 다시 만들어졌을 때(회전 등) 다시 그린다. */
    redraw(keyToGroup) {
      for (const it of items) {
        const loc = keyToGroup(it.key);
        if (!loc) { remove(it); continue; }
        it.g = loc.g; it.origin = loc.origin;
        if (loc.map) it.pts = it.pts.map(loc.map);
        draw(it);
      }
    },
    labelFor,
    valueOf,
    anchor,
    removeAt(i) { const it = items[i]; if (it) { remove(it); opts.onChange(); } },
    /** 목록에 쓸 행: [{ kind, value, item }] */
    list() { return items.map((it) => ({ kind: it.kind, value: labelFor(it), item: it })); },
    /** 그 측정으로 화면을 옮긴다. */
    focus(i) {
      const it = items[i];
      if (!it) return null;
      const a = anchor(it);
      const c = it.toContent ? it.toContent(a) : { x: it.origin.x + a.x, y: it.origin.y + a.y };
      return c;
    },
  };
}
