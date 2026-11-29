// ===== 기호 모음 · 도면틀 · 분야 도구 =====
import { uid, dist, ang, polar, fmt, entLength, entArea, prims, extents } from './geom.js';
import { pointsAlong as _pa } from './modify.js';

const L = (x1, y1, x2, y2) => ({ type: 'line', p1: { x: x1, y: y1 }, p2: { x: x2, y: y2 } });
const C = (x, y, r) => ({ type: 'circle', c: { x, y }, r });
const A = (x, y, r, d1, d2) => ({ type: 'arc', c: { x, y }, r, a1: (d1 * Math.PI) / 180, a2: (d2 * Math.PI) / 180 });
const R = (x1, y1, x2, y2) => ({ type: 'poly', closed: true, pts: [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }] });
const P = (pts, closed) => ({ type: 'poly', closed: !!closed, pts: pts.map(([x, y]) => ({ x, y })) });
const T = (x, y, h, text, align = 'center') => ({ type: 'text', p: { x, y }, h, text, rot: 0, align });
const F = (pts) => ({ type: 'hatch', pat: 'SOLID', loops: [pts.map(([x, y]) => ({ x, y }))] });

// 기호 정의: 기준점(0,0), 대략 10 단위 크기 → 삽입 축척으로 조절
export const SYMBOLS = {
  전기: {
    '콘센트(2구)': [C(0, 0, 5), L(-5, 0, 5, 0), F([[-5, 0], [5, 0], [4.33, -2.5], [2.5, -4.33], [0, -5], [-2.5, -4.33], [-4.33, -2.5]]), L(0, 5, 0, 9)],
    '콘센트(접지)': [C(0, 0, 5), L(-5, 0, 5, 0), F([[-5, 0], [5, 0], [4.33, -2.5], [2.5, -4.33], [0, -5], [-2.5, -4.33], [-4.33, -2.5]]), T(0, 6, 3, 'E')],
    '방수 콘센트': [C(0, 0, 5), L(-5, 0, 5, 0), F([[-5, 0], [5, 0], [4.33, -2.5], [2.5, -4.33], [0, -5], [-2.5, -4.33], [-4.33, -2.5]]), T(0, 6, 3, 'WP')],
    '스위치(1구)': [C(0, 0, 2.5), F([[2.5, 0], [1.77, 1.77], [0, 2.5], [-1.77, 1.77], [-2.5, 0], [-1.77, -1.77], [0, -2.5], [1.77, -1.77]])],
    '스위치(2구)': [C(0, 0, 2.5), F([[2.5, 0], [1.77, 1.77], [0, 2.5], [-1.77, 1.77], [-2.5, 0], [-1.77, -1.77], [0, -2.5], [1.77, -1.77]]), T(4.5, -1, 3, '2', 'left')],
    '3로 스위치': [C(0, 0, 2.5), F([[2.5, 0], [1.77, 1.77], [0, 2.5], [-1.77, 1.77], [-2.5, 0], [-1.77, -1.77], [0, -2.5], [1.77, -1.77]]), T(4.5, -1, 3, '3', 'left')],
    '형광등(1등용)': [R(-15, -3, 15, 3), C(-15, 0, 1.5), C(15, 0, 1.5)],
    'LED 평판등': [R(-10, -10, 10, 10), L(-10, -10, 10, 10), L(-10, 10, 10, -10)],
    '다운라이트': [C(0, 0, 5), L(-3.5, -3.5, 3.5, 3.5), L(-3.5, 3.5, 3.5, -3.5)],
    '비상등': [C(0, 0, 5), F([[0, 5], [4.33, 2.5], [4.33, -2.5], [0, -5]]), L(-3.5, -3.5, 3.5, 3.5), L(-3.5, 3.5, 3.5, -3.5)],
    '유도등': [R(-10, -4, 10, 4), P([[-6, 0], [4, 0]]), P([[1, 2.5], [5, 0], [1, -2.5]])],
    '분전반': [R(-10, -4, 10, 4), F([[-10, -4], [10, -4], [10, 4]])],
    '배전반': [R(-12, -5, 12, 5), F([[-12, -5], [12, -5], [12, 5], [-12, 5]])],
    '제어반': [R(-10, -4, 10, 4), L(-10, 0, 10, 0), F([[-10, 0], [10, 0], [10, 4], [-10, 4]])],
    '접지': [L(0, 8, 0, 0), L(-6, 0, 6, 0), L(-4, -2, 4, -2), L(-2, -4, 2, -4)],
    '차단기(MCCB)': [L(0, -8, 0, -3), L(0, -3, 3, 4), L(0, 4, 0, 8), L(-2, -3, 2, -3), R(-4.5, -5, 4.5, 6)],
    '변압기': [C(0, 3.5, 5), C(0, -3.5, 5)],
    '전동기': [C(0, 0, 6), T(0, -2, 5, 'M')],
    '발전기': [C(0, 0, 6), T(0, -2, 5, 'G')],
    '전력량계': [R(-6, -6, 6, 6), T(0, -1.8, 4, 'Wh')],
    '풀박스': [R(-5, -5, 5, 5), L(-5, -5, 5, 5), L(-5, 5, 5, -5)],
    '케이블 상승': [C(0, 0, 3), L(0, 3, 6, 9), P([[3, 9], [6, 9], [6, 6]])],
    '케이블 하강': [C(0, 0, 3), L(0, -3, 6, -9), P([[3, -9], [6, -9], [6, -6]])],
  },
  통신: {
    '전화 단자': [P([[-5, -4], [5, -4], [0, 4]], true), F([[-5, -4], [5, -4], [0, 4]])],
    '통신(데이터) 단자': [P([[-5, -4], [5, -4], [0, 4]], true), T(0, -3, 3.5, 'D')],
    'TV 단자': [C(0, 0, 5), T(0, -1.7, 4, 'TV')],
    'CCTV 카메라': [R(-8, -3, 6, 3), P([[6, -2], [10, -4], [10, 4], [6, 2]], true), L(-2, -3, -2, -8), L(-6, -8, 2, -8)],
    '스피커': [P([[-6, -3], [-2, -3], [3, -7], [3, 7], [-2, 3], [-6, 3]], true)],
    '인터폰': [R(-5, -5, 5, 5), T(0, -2, 4, 'IP')],
    '무선 AP': [C(0, 0, 4), T(0, -1.5, 3, 'AP'), A(0, 0, 7, 30, 150), A(0, 0, 10, 45, 135)],
    '통신 랙': [R(-8, -6, 8, 6), L(-8, -2, 8, -2), L(-8, 2, 8, 2), T(0, 7, 3, 'RACK')],
  },
  소방: {
    '연기 감지기': [C(0, 0, 5), T(0, -2, 5, 'S')],
    '열 감지기': [R(-5, -5, 5, 5), T(0, -2, 5, 'H')],
    '발신기': [C(0, 0, 5), T(0, -2, 5, 'P')],
    '경종': [C(0, 0, 5), T(0, -2, 5, 'B')],
    '표시등': [C(0, 0, 5), F([[-3.5, -3.5], [3.5, -3.5], [3.5, 3.5], [-3.5, 3.5]])],
    '스프링클러 헤드': [C(0, 0, 3), L(-5, 0, 5, 0), L(0, -5, 0, 5)],
    '소화기': [P([[-4, -6], [4, -6], [0, 6]], true), T(0, -4, 3.5, '소')],
  },
  건축: {
    '여닫이문 900': [L(0, 0, 0, 900), A(0, 0, 900, 0, 90), L(0, 0, 900, 0)],
    '양여닫이문 1800': [L(0, 0, 0, 900), A(0, 0, 900, 0, 90), L(1800, 0, 1800, 900), A(1800, 0, 900, 90, 180)],
    '미닫이문 900': [R(0, -20, 900, 20), R(450, 20, 1350, 60)],
    '창문 1200': [L(0, -100, 1200, -100), L(0, 100, 1200, 100), L(0, 0, 1200, 0), L(0, -100, 0, 100), L(1200, -100, 1200, 100)],
    '방위 표시(N)': [C(0, 0, 10), F([[0, 10], [3, -6], [0, -3], [-3, -6]]), T(0, 12, 5, 'N')],
    '레벨 표시': [P([[-3, 3], [3, 3], [0, 0]], true), L(-3, 3, 12, 3), T(-3, 5, 2.5, '▽ FL+0', 'left')],
    '단면 표시': [C(0, 0, 6), L(-6, 0, 6, 0), T(0, 1.5, 3, 'A'), T(0, -4.5, 3, 'A-01'), F([[6, 0], [10, 0], [6, 4]])],
    '변기': [R(-200, 0, 200, 180), P([[-180, 0], [-190, -200], [-120, -400], [0, -450], [120, -400], [190, -200], [180, 0]], false)],
    '세면대': [R(-250, -200, 250, 200), C(0, -20, 150)],
  },
  기계: {
    '중심 표시': [L(-6, 0, -2, 0), L(-1, 0, 1, 0), L(2, 0, 6, 0), L(0, -6, 0, -2), L(0, -1, 0, 1), L(0, 2, 0, 6)],
    '표면 거칠기': [P([[-4, 4], [0, 0], [8, 8]]), L(-4, 4, 4, 4)],
    '용접 기호': [L(0, 0, 10, 10), L(10, 10, 25, 10), P([[16, 10], [18, 13], [20, 10]])],
  },
};

export function symbolBlock(cat, name) {
  const list = SYMBOLS[cat]?.[name]; if (!list) return null;
  return { base: { x: 0, y: 0 }, ents: list.map((e) => ({ ...JSON.parse(JSON.stringify(e)), id: uid(), layer: '0' })) };
}

// 도면틀 + 표제란
export const PAPERS = { A0: [1189, 841], A1: [841, 594], A2: [594, 420], A3: [420, 297], A4: [297, 210] };
export function makeFrame({ paper = 'A3', scale = 1, origin = { x: 0, y: 0 }, title = '', project = '', company = '', number = '', portrait = false, layer = '도면틀' }) {
  let [W, H] = PAPERS[paper] || PAPERS.A3; if (portrait) [W, H] = [H, W];
  const k = scale, o = origin, out = [];
  const add = (e) => out.push({ ...e, id: uid(), layer });
  const m = paper === 'A4' || paper === 'A3' ? 10 : 20, bind = 25;
  add(R(o.x, o.y, o.x + W * k, o.y + H * k));
  const fx1 = o.x + bind * k, fy1 = o.y + m * k, fx2 = o.x + (W - m) * k, fy2 = o.y + (H - m) * k;
  add({ ...R(fx1, fy1, fx2, fy2), lw: 0.7 });
  // 표제란 180 x 40
  const tw = 180 * k, th = 40 * k, tx = fx2 - tw, ty = fy1;
  add({ ...R(tx, ty, fx2, ty + th), lw: 0.5 });
  const rows = [10, 20, 30].map((v) => ty + v * k);
  for (const y of rows) add(L(tx, y, fx2, y));
  add(L(tx + 25 * k, ty, tx + 25 * k, ty + th)); add(L(tx + 110 * k, ty, tx + 110 * k, ty + 20 * k)); add(L(tx + 135 * k, ty, tx + 135 * k, ty + 20 * k));
  const h = 3 * k, hv = 3.5 * k, cell = (x, y, s, size = h, al = 'left') => add({ ...T(x, y, size, s, al) });
  cell(tx + 3 * k, ty + 33 * k, '공사명'); cell(tx + 28 * k, ty + 33 * k, project || '', hv);
  cell(tx + 3 * k, ty + 23 * k, '도면명'); cell(tx + 28 * k, ty + 23 * k, title || '', hv);
  cell(tx + 3 * k, ty + 13 * k, '도면번호'); cell(tx + 28 * k, ty + 13 * k, number || '', hv);
  cell(tx + 113 * k, ty + 13 * k, '축척'); cell(tx + 138 * k, ty + 13 * k, scale === 1 ? '1:1' : `1:${fmt(scale)}`, hv);
  cell(tx + 3 * k, ty + 3 * k, '날짜'); cell(tx + 28 * k, ty + 3 * k, new Date().toISOString().slice(0, 10), hv);
  cell(tx + 113 * k, ty + 3 * k, '작성'); cell(tx + 138 * k, ty + 3 * k, company || '', hv);
  return out;
}

// 태양광 배열
export function makeSolar({ origin, mw = 1134, mh = 2382, rows = 2, cols = 10, gx = 20, gy = 20, portrait = true, rowsPerTable = 2, aisle = 3000, watt = 600, layer = '0' }) {
  const out = [], w = portrait ? mw : mh, h = portrait ? mh : mw;
  let y = origin.y, count = 0;
  const tables = Math.ceil(rows / rowsPerTable);
  for (let t = 0; t < tables; t++) {
    const r0 = t * rowsPerTable, rn = Math.min(rowsPerTable, rows - r0);
    for (let i = 0; i < rn; i++) {
      for (let j = 0; j < cols; j++) {
        const x = origin.x + j * (w + gx), yy = y + i * (h + gy);
        out.push({ ...R(x, yy, x + w, yy + h), id: uid(), layer });
        out.push({ ...L(x, yy, x + w, yy + h), id: uid(), layer, lt: 'dash' });
        count++;
      }
    }
    y += rn * (h + gy) - gy + aisle;
  }
  const kw = (count * watt) / 1000;
  const top = y - aisle + 600;
  out.push({ ...T(origin.x, top, 400, `태양광 모듈 ${count}장 × ${watt}W = ${fmt(kw, 2)} kWp`, 'left'), id: uid(), layer });
  return { ents: out, count, kw };
}

// 측점 (선형을 따라 일정 간격)
export function makeChainage(e, step, unitDiv = 1000, h = 2.5, layer = '0', start = 0) {
  const pts = _pa(e, { step });
  const out = [];
  const first = e.type === 'line' ? e.p1 : e.pts ? e.pts[0] : null;
  const label = (s) => { const m = (start + s) / unitDiv; const km = Math.floor(m / 1000), rest = m - km * 1000; return `STA.${km}+${String(fmt(rest, 1)).padStart(3, '0')}`; };
  const all = first ? [{ x: first.x, y: first.y, ang: e.type === 'line' ? ang(e.p1, e.p2) : ang(e.pts[0], e.pts[1]), s: 0 }, ...pts] : pts;
  for (const q of all) {
    const n = q.ang + Math.PI / 2;
    out.push({ id: uid(), type: 'line', layer, p1: polar(q, h * 1.5, n), p2: polar(q, -h * 1.5, n) });
    out.push({ id: uid(), type: 'text', layer, p: polar(q, h * 2, n), h, text: label(q.s || 0), rot: q.ang + Math.PI / 2, align: 'left' });
  }
  return out;
}

// 경사 표시
export function makeSlope(a, b, mode = 'ratio', h = 2.5, layer = '0') {
  const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
  const text = mode === 'percent' ? `S=${fmt((dy / (dx || 1)) * 100, 2)}%` : dy ? `S=1:${fmt(dx / dy, 2)}` : 'S=LEVEL';
  const t = ang(a, b), m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  let rot = t; if (Math.cos(rot) < 0) rot += Math.PI;
  const down = a.y >= b.y ? b : a, up = down === a ? b : a, dir = ang(up, down);
  return [
    { id: uid(), type: 'line', layer, p1: up, p2: down },
    { id: uid(), type: 'hatch', layer, pat: 'SOLID', loops: [[down, polar(down, h * 1.2, dir + Math.PI + 0.3), polar(down, h * 1.2, dir + Math.PI - 0.3)]] },
    { id: uid(), type: 'text', layer, p: polar(m, h * 0.6, t + Math.PI / 2 * (Math.cos(t) < 0 ? -1 : 1)), h, text, rot, align: 'center' },
  ];
}

// 물량 산출
export function quantities(ents) {
  const rows = new Map();
  const key = (e) => `${e.layer}\u0001${e.type === 'insert' ? '블록:' + e.name : TYPE_K[e.type] || e.type}`;
  for (const e of ents) {
    if (e.type === 'dim') continue;
    const k = key(e); const r = rows.get(k) || { layer: e.layer, item: k.split('\u0001')[1], count: 0, length: 0, area: 0 };
    r.count++; r.length += entLength(e); r.area += entArea(e);
    rows.set(k, r);
  }
  return [...rows.values()].sort((a, b) => a.layer.localeCompare(b.layer) || a.item.localeCompare(b.item));
}
export const TYPE_K = { line: '선', poly: '폴리선', circle: '원', arc: '호', ellipse: '타원', spline: '스플라인', text: '문자', dim: '치수', hatch: '해치', point: '점', insert: '블록', leader: '지시선', tol: '기하공차', datum: '데이텀' };
export function qtoCSV(rows, unitDiv = 1) {
  const head = '도면층,항목,개수,길이,면적\r\n';
  return '﻿' + head + rows.map((r) => [r.layer, r.item, r.count, fmt(r.length / unitDiv, 3), fmt(r.area / (unitDiv * unitDiv), 3)].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\r\n');
}
export function qtoTable(rows, origin, h = 3.5, layer = '문자') {
  const out = [], cw = [h * 10, h * 14, h * 5, h * 8, h * 8], rh = h * 2;
  const head = ['도면층', '항목', '개수', '길이', '면적'];
  const W = cw.reduce((a, b) => a + b, 0); const all = [head, ...rows.map((r) => [r.layer, r.item, String(r.count), fmt(r.length, 1), fmt(r.area, 1)])];
  const H = all.length * rh;
  out.push({ id: uid(), type: 'poly', layer, closed: true, pts: [origin, { x: origin.x + W, y: origin.y }, { x: origin.x + W, y: origin.y - H }, { x: origin.x, y: origin.y - H }] });
  all.forEach((row, i) => {
    const y = origin.y - (i + 1) * rh; if (i < all.length - 1) out.push({ id: uid(), type: 'line', layer, p1: { x: origin.x, y }, p2: { x: origin.x + W, y } });
    let x = origin.x; row.forEach((c, j) => { out.push({ id: uid(), type: 'text', layer, p: { x: x + h * 0.5, y: y + h * 0.5 }, h: h * 0.8, text: c, rot: 0 }); x += cw[j]; });
  });
  let x = origin.x; for (let j = 0; j < cw.length - 1; j++) { x += cw[j]; out.push({ id: uid(), type: 'line', layer, p1: { x, y: origin.y }, p2: { x, y: origin.y - H } }); }
  return out;
}

// 이중선 벽
export function makeWall(pts, t, just = 'center', layer = '0') {
  if (pts.length < 2) return [];
  const off = (d) => { const res = []; for (let i = 0; i < pts.length; i++) { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)]; const n = ang(a, b) + Math.PI / 2; if (i === 0 || i === pts.length - 1) { res.push(polar(pts[i], d, n)); continue; } const n1 = ang(pts[i - 1], pts[i]) + Math.PI / 2, n2 = ang(pts[i], pts[i + 1]) + Math.PI / 2; const h = (n1 + n2) / 2 + (Math.abs(n1 - n2) > Math.PI ? Math.PI : 0); const k = d / Math.cos((n2 - n1) / 2); res.push(polar(pts[i], k, h)); } return res; };
  const [d1, d2] = just === 'left' ? [t, 0] : just === 'right' ? [0, -t] : [t / 2, -t / 2];
  const A1 = off(d1), A2 = off(d2);
  const closed = pts.length > 2 && dist(pts[0], pts[pts.length - 1]) < 1e-6;
  if (closed) return [{ id: uid(), type: 'poly', layer, closed: true, pts: A1.slice(0, -1) }, { id: uid(), type: 'poly', layer, closed: true, pts: A2.slice(0, -1) }];
  return [{ id: uid(), type: 'poly', layer, closed: true, pts: [...A1, ...A2.reverse()] }];
}
export { extents, prims };
