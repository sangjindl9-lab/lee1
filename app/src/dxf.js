// ===== DXF 입출력 =====
import { uid, prims, extents, CTX, sampleArc } from './geom.js';

export const ACI = { 1: '#ff0000', 2: '#ffff00', 3: '#00ff00', 4: '#00ffff', 5: '#0000ff', 6: '#ff00ff', 7: '#ffffff', 8: '#808080', 9: '#c0c0c0', 10: '#ff0000', 30: '#ff7f00', 40: '#ffbf00', 50: '#ffff00', 90: '#00ff00', 130: '#00ffff', 140: '#00bfff', 150: '#007fff', 170: '#0000ff', 210: '#ff00ff', 250: '#333333', 251: '#505050', 252: '#696969', 253: '#828282', 254: '#bebebe', 255: '#ffffff' };
const hexToRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
export function nearestAci(hex) {
  const [r, g, b] = hexToRgb(hex || '#ffffff'); let best = 7, bd = Infinity;
  for (const [k, v] of Object.entries(ACI)) { const [R, G, B] = hexToRgb(v); const d = (R - r) ** 2 + (G - g) ** 2 + (B - b) ** 2; if (d < bd) { bd = d; best = +k; } }
  return best === 255 ? 7 : best;
}
const LT_OUT = { solid: 'CONTINUOUS', dash: 'DASHED', center: 'CENTER', phantom: 'PHANTOM', dot: 'DOT' };
const LT_IN = (n) => { n = String(n || '').toUpperCase(); if (/HIDDEN|DASH/.test(n)) return 'dash'; if (/CENTER|CENTRE|중심/.test(n)) return 'center'; if (/PHANTOM|DIVIDE/.test(n)) return 'phantom'; if (/DOT/.test(n)) return 'dot'; return undefined; };
const enc = (s) => [...String(s)].map((ch) => { const c = ch.codePointAt(0); return c > 126 ? '\\U+' + c.toString(16).toUpperCase().padStart(4, '0') : ch; }).join('');
const deg = (r) => (r * 180) / Math.PI;
const n6 = (v) => (Math.round(v * 1e6) / 1e6).toString();

export function toDXF(ents, layers) {
  const L = [];
  const g = (c, v) => { L.push(String(c), String(v)); };
  const ex = extents(ents) || { x1: 0, y1: 0, x2: 100, y2: 100 };
  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1009'); g(9, '$INSUNITS'); g(70, 4);
  g(9, '$EXTMIN'); g(10, n6(ex.x1)); g(20, n6(ex.y1)); g(9, '$EXTMAX'); g(10, n6(ex.x2)); g(20, n6(ex.y2));
  g(9, '$LTSCALE'); g(40, 1);
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES');
  const LTS = [['CONTINUOUS', 'Solid line', []], ['DASHED', '__ __ __', [6, -3]], ['CENTER', '____ _ ____', [12, -3, 2, -3]], ['PHANTOM', '____ _ _ ____', [12, -3, 2, -3, 2, -3]], ['DOT', '. . . .', [0, -2]]];
  g(0, 'TABLE'); g(2, 'LTYPE'); g(70, LTS.length);
  for (const [n, d, pat] of LTS) { g(0, 'LTYPE'); g(2, n); g(70, 0); g(3, d); g(72, 65); g(73, pat.length); g(40, pat.reduce((s, v) => s + Math.abs(v), 0)); for (const v of pat) g(49, v); }
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, layers.length);
  for (const l of layers) { g(0, 'LAYER'); g(2, enc(l.name)); g(70, l.locked ? 4 : 0); g(62, (l.visible === false ? -1 : 1) * nearestAci(l.color)); g(6, LT_OUT[l.lt] || 'CONTINUOUS'); }
  g(0, 'ENDTAB');
  g(0, 'TABLE'); g(2, 'STYLE'); g(70, 1); g(0, 'STYLE'); g(2, 'STANDARD'); g(70, 0); g(40, 0); g(41, 1); g(50, 0); g(71, 0); g(42, 2.5); g(3, 'txt'); g(4, ''); g(0, 'ENDTAB');
  g(0, 'ENDSEC');
  // 블록
  const used = new Set();
  const collect = (list) => { for (const e of list) if (e.type === 'insert' && !used.has(e.name) && CTX.blocks[e.name]) { used.add(e.name); collect(CTX.blocks[e.name].ents); } };
  collect(ents);
  const bname = (n) => enc(n.replace(/[<>/\\":;?*|=`]/g, '_'));
  const emit = (e, list) => {
    const lay = enc(e.layer || '0');
    const head = (t) => { g(0, t); g(8, lay); if (e.color) g(62, nearestAci(e.color)); if (e.lt && e.lt !== 'solid') g(6, LT_OUT[e.lt]); };
    if (e.type === 'insert') { head('INSERT'); g(2, bname(e.name)); g(10, n6(e.p.x)); g(20, n6(e.p.y)); g(30, 0); g(41, n6(e.sx || 1)); g(42, n6(e.sy || 1)); g(43, 1); g(50, n6(deg(e.rot || 0))); return; }
    for (const p of prims(e, list)) {
      if (p.k === 'line') { head('LINE'); g(10, n6(p.a.x)); g(20, n6(p.a.y)); g(30, 0); g(11, n6(p.b.x)); g(21, n6(p.b.y)); g(31, 0); }
      else if (p.k === 'circle') { head('CIRCLE'); g(10, n6(p.c.x)); g(20, n6(p.c.y)); g(30, 0); g(40, n6(p.r)); }
      else if (p.k === 'arc') { head('ARC'); g(10, n6(p.c.x)); g(20, n6(p.c.y)); g(30, 0); g(40, n6(p.r)); g(50, n6(deg(p.a1))); g(51, n6(deg(p.a2))); }
      else if (p.k === 'fill') {
        for (let i = 1; i + 1 < p.pts.length; i++) { head('SOLID'); const q = [p.pts[0], p.pts[i], p.pts[i + 1], p.pts[i + 1]]; q.forEach((v, k) => { g(10 + k, n6(v.x)); g(20 + k, n6(v.y)); g(30 + k, 0); }); }
      } else if (p.k === 'poly') {
        head('POLYLINE'); g(66, 1); g(10, 0); g(20, 0); g(30, 0); g(70, p.closed ? 1 : 0);
        for (const v of p.pts) { g(0, 'VERTEX'); g(8, lay); g(10, n6(v.x)); g(20, n6(v.y)); g(30, 0); }
        g(0, 'SEQEND'); g(8, lay);
      } else if (p.k === 'text') {
        head('TEXT'); g(10, n6(p.p.x)); g(20, n6(p.p.y)); g(30, 0); g(40, n6(p.h)); g(1, enc(p.text)); g(50, n6(deg(p.rot || 0)));
        if (p.align === 'center') { g(72, 1); g(11, n6(p.p.x)); g(21, n6(p.p.y)); g(31, 0); }
      }
    }
  };
  g(0, 'SECTION'); g(2, 'BLOCKS');
  for (const n of used) { const b = CTX.blocks[n]; g(0, 'BLOCK'); g(8, '0'); g(2, bname(n)); g(70, 0); g(10, n6(b.base.x)); g(20, n6(b.base.y)); g(30, 0); g(3, bname(n)); for (const e of b.ents) emit(e, b.ents); g(0, 'ENDBLK'); g(8, '0'); }
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');
  for (const e of ents) emit(e, ents);
  g(0, 'ENDSEC'); g(0, 'EOF');
  return L.join('\r\n') + '\r\n';
}

// ---- 가져오기 ----
const decU = (s) => s.replace(/\\U\+([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const cleanMtext = (s) => decU(s).replace(/\\P/g, '\n').replace(/\\[A-Za-z][^;\\]*;/g, '').replace(/[{}]/g, '').replace(/\\~/g, ' ');

export function decodeDXF(buf) {
  const u8 = new Uint8Array(buf);
  const head = new TextDecoder('latin1').decode(u8.slice(0, 20000));
  if (head.startsWith('AutoCAD Binary DXF')) throw new Error('바이너리 DXF는 지원하지 않습니다. ASCII DXF로 저장해 주세요.');
  const m = head.match(/\$DWGCODEPAGE\s*\r?\n\s*3\s*\r?\n\s*(\S+)/);
  const ver = head.match(/\$ACADVER\s*\r?\n\s*1\s*\r?\n\s*(AC\d+)/);
  const newer = ver && +ver[1].slice(2) >= 1021;
  let label = 'utf-8';
  if (!newer && m && /949|KSC|KOR/i.test(m[1])) label = 'euc-kr';
  try { return new TextDecoder(label, { fatal: label === 'utf-8' }).decode(u8); } catch { return new TextDecoder('euc-kr').decode(u8); }
}

export function parseDXF(text) {
  const lines = text.split(/\r?\n/);
  const pairs = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([parseInt(lines[i].trim(), 10), lines[i + 1].replace(/^\s+|\s+$/g, '')]);
  const layers = []; const ents = []; const warn = new Set(); const blocks = {};
  let i = 0, section = null, curBlock = null;
  const read = () => { const o = { _t: pairs[i][1], g: [] }; i++; while (i < pairs.length && pairs[i][0] !== 0) { o.g.push(pairs[i]); i++; } return o; };
  const v = (o, c, d) => { const x = o.g.find((p) => p[0] === c); return x ? x[1] : d; };
  const f = (o, c, d = 0) => { const x = v(o, c); return x === undefined ? d : parseFloat(x); };
  const sink = () => (curBlock ? curBlock.ents : ents);
  const baseOf = (o) => {
    const layer = decU(v(o, 8, '0'));
    const aci = v(o, 62); const color = aci && ACI[Math.abs(+aci)] && +aci !== 7 && +aci !== 256 && +aci !== 0 ? ACI[Math.abs(+aci)] : undefined;
    const b = { id: uid(), layer }; if (color) b.color = color;
    const lt = LT_IN(v(o, 6)); if (lt) b.lt = lt;
    const lw = +v(o, 370, -1); if (lw > 0) b.lw = lw / 100;
    return b;
  };
  const convert = (o, out) => {
    const base = baseOf(o);
    switch (o._t) {
      case 'LINE': out.push({ ...base, type: 'line', p1: { x: f(o, 10), y: f(o, 20) }, p2: { x: f(o, 11), y: f(o, 21) } }); break;
      case 'CIRCLE': out.push({ ...base, type: 'circle', c: { x: f(o, 10), y: f(o, 20) }, r: f(o, 40) }); break;
      case 'ARC': out.push({ ...base, type: 'arc', c: { x: f(o, 10), y: f(o, 20) }, r: f(o, 40), a1: (f(o, 50) * Math.PI) / 180, a2: (f(o, 51) * Math.PI) / 180 }); break;
      case 'LWPOLYLINE': {
        const pts = []; let cur = null; const bul = [];
        for (const [c, val] of o.g) { if (c === 10) { cur = { x: +val, y: 0 }; pts.push(cur); bul.push(0); } else if (c === 20 && cur) cur.y = +val; else if (c === 42 && cur) bul[bul.length - 1] = +val; }
        const closed = (f(o, 70) & 1) === 1;
        const outPts = bulgeExpand(pts, bul, closed);
        if (outPts.length > 1) out.push({ ...base, type: 'poly', pts: outPts, closed });
        break;
      }
      case 'TEXT': case 'MTEXT': case 'ATTRIB': case 'ATTDEF': {
        if (o._t === 'ATTDEF') break;
        let t = o.g.filter((p) => p[0] === 3).map((p) => p[1]).join('') + v(o, 1, '');
        t = o._t === 'MTEXT' ? cleanMtext(t) : decU(t).replace(/%%[cC]/g, 'Ø').replace(/%%[dD]/g, '°').replace(/%%[pP]/g, '±');
        const al = +v(o, 72, 0);
        const px = al && v(o, 11) !== undefined ? f(o, 11) : f(o, 10), py = al && v(o, 21) !== undefined ? f(o, 21) : f(o, 20);
        let rot = (f(o, 50) * Math.PI) / 180; if (o._t === 'MTEXT' && v(o, 11) !== undefined) rot = Math.atan2(f(o, 21), f(o, 11));
        const h = f(o, 40, 2.5) || 2.5;
        const ap = +v(o, 71, 1), lines = t.split('\n');
        lines.forEach((ln, k) => { const top = o._t === 'MTEXT' && ap <= 3; out.push({ ...base, id: uid(), type: 'text', p: { x: px, y: py - (top ? h : 0) - k * h * 1.6 }, h, text: ln, rot, ...(al === 1 || al === 4 || ap === 2 || ap === 5 || ap === 8 ? { align: 'center' } : {}) }); });
        break;
      }
      case 'POINT': out.push({ ...base, type: 'point', p: { x: f(o, 10), y: f(o, 20) }, size: 1 }); break;
      case 'SOLID': case 'TRACE': case '3DFACE': {
        const pts = [0, 1, 2, 3].map((k) => ({ x: f(o, 10 + k), y: f(o, 20 + k) }));
        const q = o._t === '3DFACE' ? pts : [pts[0], pts[1], pts[3], pts[2]];
        out.push(o._t === '3DFACE' ? { ...base, type: 'poly', pts: q, closed: true } : { ...base, type: 'hatch', pat: 'SOLID', loops: [q] }); break;
      }
      case 'ELLIPSE': {
        const mx = f(o, 11), my = f(o, 21), ratio = f(o, 40, 1), s = f(o, 41, 0), e = f(o, 42, Math.PI * 2), R = Math.hypot(mx, my);
        out.push({ ...base, type: 'ellipse', c: { x: f(o, 10), y: f(o, 20) }, rx: R, ry: R * ratio, rot: Math.atan2(my, mx), a1: s, a2: e }); break;
      }
      case 'SPLINE': {
        const fit = [], ctl = []; let cur = null, cur2 = null;
        for (const [c, val] of o.g) { if (c === 11) { cur = { x: +val, y: 0 }; fit.push(cur); } else if (c === 21 && cur) cur.y = +val; else if (c === 10) { cur2 = { x: +val, y: 0 }; ctl.push(cur2); } else if (c === 20 && cur2) cur2.y = +val; }
        const closed = (f(o, 70) & 1) === 1;
        if (fit.length > 1) out.push({ ...base, type: 'spline', pts: fit, closed });
        else if (ctl.length > 1) out.push({ ...base, type: 'poly', pts: bspline(ctl, +v(o, 71, 3)), closed: false });
        break;
      }
      case 'HATCH': {
        const loops = hatchLoops(o.g); const pat = (v(o, 2, '') || '').toUpperCase();
        if (loops.length) out.push({ ...base, type: 'hatch', pat: pat === 'SOLID' || +v(o, 70, 0) === 1 ? 'SOLID' : /ANSI37|NET|CROSS/.test(pat) ? 'ANSI37' : 'ANSI31', sc: f(o, 41, 1) || 1, ang: f(o, 52, 0), loops });
        break;
      }
      case 'LEADER': {
        const pts = []; let cur = null; for (const [c, val] of o.g) { if (c === 10) { cur = { x: +val, y: 0 }; pts.push(cur); } else if (c === 20 && cur) cur.y = +val; }
        if (pts.length > 1) out.push({ ...base, type: 'poly', pts, closed: false }); break;
      }
      case 'VIEWPORT': case 'ATTRIB_': break;
      default: warn.add(o._t + ' 객체는 건너뜀');
    }
  };
  while (i < pairs.length) {
    const [c, val] = pairs[i];
    if (c === 0 && val === 'SECTION') { i++; section = pairs[i] && pairs[i][1]; i++; continue; }
    if (c === 0 && val === 'ENDSEC') { section = null; i++; continue; }
    if (c !== 0) { i++; continue; }
    if (section === 'TABLES' && val === 'LAYER') {
      const o = read(); const name = v(o, 2);
      if (name !== undefined) { const aci = +v(o, 62, 7); const l = { name: decU(name), color: ACI[Math.abs(aci)] || '#ffffff', visible: aci >= 0, locked: (f(o, 70) & 4) === 4 }; const lt = LT_IN(v(o, 6)); if (lt) l.lt = lt; const lw = +v(o, 370, -1); if (lw > 0) l.lw = lw / 100; layers.push(l); }
      continue;
    }
    if (section === 'BLOCKS') {
      if (val === 'BLOCK') { const o = read(); curBlock = { name: decU(v(o, 2, '')), base: { x: f(o, 10), y: f(o, 20) }, ents: [] }; continue; }
      if (val === 'ENDBLK') { if (curBlock && !/^\*(MODEL|PAPER)_SPACE/i.test(curBlock.name)) blocks[curBlock.name] = curBlock; curBlock = null; read(); continue; }
    }
    if (section === 'ENTITIES' || (section === 'BLOCKS' && curBlock)) {
      if (val === 'POLYLINE') {
        const o = read(); const pts = [], bul = [];
        while (i < pairs.length && pairs[i][1] === 'VERTEX') { const vx = read(); if ((f(vx, 70) & 16) === 0) { pts.push({ x: f(vx, 10), y: f(vx, 20) }); bul.push(f(vx, 42, 0)); } }
        if (i < pairs.length && pairs[i][1] === 'SEQEND') read();
        const closed = (f(o, 70) & 1) === 1;
        if (pts.length > 1) sink().push({ ...baseOf(o), type: 'poly', pts: bulgeExpand(pts, bul, closed), closed });
        continue;
      }
      if (val === 'INSERT' || val === 'DIMENSION') {
        const o = read();
        const name = decU(v(o, 2, ''));
        if (name) sink().push({ ...baseOf(o), type: 'insert', name, p: val === 'DIMENSION' ? { x: 0, y: 0 } : { x: f(o, 10), y: f(o, 20) }, sx: val === 'DIMENSION' ? 1 : f(o, 41, 1), sy: val === 'DIMENSION' ? 1 : f(o, 42, 1), rot: val === 'DIMENSION' ? 0 : (f(o, 50) * Math.PI) / 180, _cols: +v(o, 70, 1), _rows: +v(o, 71, 1), _cs: f(o, 44), _rs: f(o, 45) });
        while (i < pairs.length && (pairs[i][1] === 'ATTRIB')) { const at = read(); convert(at, sink()); }
        if (i < pairs.length && pairs[i][1] === 'SEQEND') read();
        continue;
      }
      const o = read(); convert(o, sink()); continue;
    }
    i++;
  }
  // 배열 INSERT 전개 + 정의 없는 블록 제거
  const fixInserts = (list) => {
    const out = [];
    for (const e of list) {
      if (e.type !== 'insert') { out.push(e); continue; }
      if (!blocks[e.name]) { warn.add(`블록 정의 없음: ${e.name}`); continue; }
      const { _cols = 1, _rows = 1, _cs = 0, _rs = 0 } = e; delete e._cols; delete e._rows; delete e._cs; delete e._rs;
      for (let r = 0; r < Math.max(1, _rows); r++) for (let c = 0; c < Math.max(1, _cols); c++) out.push({ ...e, id: r || c ? uid() : e.id, p: { x: e.p.x + c * _cs * Math.cos(e.rot) - r * _rs * Math.sin(e.rot), y: e.p.y + c * _cs * Math.sin(e.rot) + r * _rs * Math.cos(e.rot) } });
    }
    return out;
  };
  for (const b of Object.values(blocks)) b.ents = fixInserts(b.ents);
  const all = fixInserts(ents).filter((e) => [e.p1, e.p2, e.c, e.p].every((p) => !p || (isFinite(p.x) && isFinite(p.y))));
  for (const e of all) if (!layers.some((l) => l.name === e.layer)) layers.push({ name: e.layer, color: '#ffffff', visible: true, locked: false });
  if (!layers.some((l) => l.name === '0')) layers.unshift({ name: '0', color: '#ffffff', visible: true, locked: false });
  return { ents: all, layers, blocks, warnings: [...warn] };
}
function bulgeExpand(pts, bul, closed) {
  if (!bul.some((b) => b)) return pts;
  const out = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    out.push(pts[i]);
    const b = bul[i]; if (!b || (!closed && i === n - 1)) continue;
    const a = pts[i], c = pts[(i + 1) % n];
    const th = 4 * Math.atan(b), d = Math.hypot(c.x - a.x, c.y - a.y); if (!d) continue;
    const r = d / (2 * Math.sin(th / 2)), m = { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 }, h = r * Math.cos(th / 2);
    const u = Math.atan2(c.y - a.y, c.x - a.x) + Math.PI / 2;
    const ctr = { x: m.x + h * Math.cos(u), y: m.y + h * Math.sin(u) };
    const a1 = Math.atan2(a.y - ctr.y, a.x - ctr.x), steps = Math.max(4, Math.ceil(Math.abs(th) / 0.15));
    for (let k = 1; k < steps; k++) { const t = a1 + (th * k) / steps; out.push({ x: ctr.x + Math.abs(r) * Math.cos(t) * Math.sign(r) * Math.sign(r), y: ctr.y + Math.abs(r) * Math.sin(t) }); }
  }
  return out;
}
function bspline(ctl, deg = 3) {
  const n = ctl.length; if (n <= deg) return ctl;
  const knots = []; for (let i = 0; i <= n + deg; i++) knots.push(i <= deg ? 0 : i >= n ? n - deg : i - deg);
  const N = (i, k, t) => { if (k === 0) return (knots[i] <= t && t < knots[i + 1]) || (t === knots[knots.length - 1] && knots[i + 1] === t && knots[i] < t) ? 1 : 0; const d1 = knots[i + k] - knots[i], d2 = knots[i + k + 1] - knots[i + 1]; return (d1 ? ((t - knots[i]) / d1) * N(i, k - 1, t) : 0) + (d2 ? ((knots[i + k + 1] - t) / d2) * N(i + 1, k - 1, t) : 0); };
  const out = [], max = n - deg, S = n * 8;
  for (let s = 0; s <= S; s++) { const t = (max * s) / S; let x = 0, y = 0; for (let i = 0; i < n; i++) { const w = N(i, deg, t); x += w * ctl[i].x; y += w * ctl[i].y; } out.push({ x, y }); }
  return out;
}
function hatchLoops(g) {
  const loops = []; let k = g.findIndex((p) => p[0] === 91); if (k < 0) return loops;
  const nLoops = +g[k][1]; k++;
  const num = () => +g[k++][1];
  for (let L = 0; L < nLoops && k < g.length; L++) {
    while (k < g.length && g[k][0] !== 92) k++; if (k >= g.length) break;
    const flag = num(); const pts = [];
    if (flag & 2) {
      while (k < g.length && g[k][0] !== 72) k++; const hasB = num(); while (k < g.length && g[k][0] !== 93) k++; const nv = num();
      const P = [], B = [];
      for (let j = 0; j < nv && k < g.length; j++) { while (g[k] && g[k][0] !== 10) k++; const x = num(); const y = num(); P.push({ x, y }); let b = 0; if (hasB && g[k] && g[k][0] === 42) b = num(); B.push(b); }
      pts.push(...bulgeExpand(P, B, true));
    } else {
      while (k < g.length && g[k][0] !== 93) k++; const ne = num();
      for (let j = 0; j < ne && k < g.length; j++) {
        while (k < g.length && g[k][0] !== 72) k++; const et = num();
        const take = (code) => { while (k < g.length && g[k][0] !== code) k++; return num(); };
        if (et === 1) { const x1 = take(10), y1 = take(20); take(11); take(21); pts.push({ x: x1, y: y1 }); }
        else if (et === 2) { const cx = take(10), cy = take(20), r = take(40), s = take(50), e = take(51), ccw = take(73); const a1 = (s * Math.PI) / 180, a2 = (e * Math.PI) / 180; const arc = ccw ? sampleArc({ x: cx, y: cy }, r, a1, a2, 12) : sampleArc({ x: cx, y: cy }, r, -a1, -a2, 12).map((p) => ({ x: p.x, y: 2 * cy - p.y })); pts.push(...arc.slice(0, -1)); }
        else if (et === 3) { const cx = take(10), cy = take(20), mx = take(11), my = take(21), rat = take(40), s = take(50), e = take(51); take(73); const R = Math.hypot(mx, my), rot = Math.atan2(my, mx); const a1 = (s * Math.PI) / 180, a2 = (e * Math.PI) / 180; for (let q = 0; q < 12; q++) { const t = a1 + ((a2 - a1) * q) / 12, x = R * Math.cos(t), y = R * rat * Math.sin(t); pts.push({ x: cx + x * Math.cos(rot) - y * Math.sin(rot), y: cy + x * Math.sin(rot) + y * Math.cos(rot) }); } }
        else { /* 스플라인 경계는 생략 */ }
      }
    }
    if (pts.length > 2) loops.push(pts);
  }
  return loops;
}
