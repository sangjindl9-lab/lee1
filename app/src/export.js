// ===== SVG · PNG 내보내기, 공통 스타일 =====
import { prims, cprims, extents } from './geom.js';

export const LT_DASH = { solid: [], dash: [6, 3], center: [12, 3, 2, 3], phantom: [12, 3, 2, 3, 2, 3], dot: [0.5, 2] };
export function styleOf(e, layers) {
  const l = layers.find((q) => q.name === e.layer);
  return { color: e.color || (l && l.color) || '#e8eef0', lt: e.lt || (l && l.lt) || 'solid', lw: e.lw || (l && l.lw) || 0.25, visible: !l || l.visible !== false };
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const inkFix = (c, white) => (white && /^#(f{6}|e8eef0|ffffff)$/i.test(c) ? '#000000' : c);

export function toSVG(ents, layers, { white = true, ltscale = 1 } = {}) {
  const vis = ents.filter((e) => styleOf(e, layers).visible);
  const b = extents(vis) || { x1: 0, y1: 0, x2: 100, y2: 100 };
  const pad = Math.max(b.x2 - b.x1, b.y2 - b.y1) * 0.03 || 5;
  const X = (p) => (p.x - b.x1 + pad).toFixed(3), Y = (p) => (b.y2 - p.y + pad).toFixed(3);
  const W = b.x2 - b.x1 + pad * 2, H = b.y2 - b.y1 + pad * 2;
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W.toFixed(3)} ${H.toFixed(3)}" width="${W.toFixed(1)}mm" height="${H.toFixed(1)}mm">`, `<rect width="100%" height="100%" fill="${white ? '#ffffff' : '#0d1b21'}"/>`];
  for (const e of vis) {
    const s = styleOf(e, layers), col = inkFix(s.color, white), dash = LT_DASH[s.lt].map((v) => v * ltscale).join(' ');
    const st = `stroke="${col}" stroke-width="${s.lw}" fill="none"${dash ? ` stroke-dasharray="${dash}"` : ''}`;
    for (const p of prims(e, ents)) {
      if (p.k === 'line') out.push(`<line x1="${X(p.a)}" y1="${Y(p.a)}" x2="${X(p.b)}" y2="${Y(p.b)}" ${st}/>`);
      else if (p.k === 'poly') out.push(`<${p.closed ? 'polygon' : 'polyline'} points="${p.pts.map((q) => X(q) + ',' + Y(q)).join(' ')}" ${st}/>`);
      else if (p.k === 'fill') out.push(`<polygon points="${p.pts.map((q) => X(q) + ',' + Y(q)).join(' ')}" fill="${col}" stroke="none"/>`);
      else if (p.k === 'circle') out.push(`<circle cx="${X(p.c)}" cy="${Y(p.c)}" r="${p.r.toFixed(3)}" ${st}/>`);
      else if (p.k === 'arc') {
        const a = { x: p.c.x + p.r * Math.cos(p.a1), y: p.c.y + p.r * Math.sin(p.a1) }, c = { x: p.c.x + p.r * Math.cos(p.a2), y: p.c.y + p.r * Math.sin(p.a2) };
        let sp = p.a2 - p.a1; if (sp <= 0) sp += Math.PI * 2;
        out.push(`<path d="M${X(a)} ${Y(a)} A${p.r.toFixed(3)} ${p.r.toFixed(3)} 0 ${sp > Math.PI ? 1 : 0} 0 ${X(c)} ${Y(c)}" ${st}/>`);
      } else if (p.k === 'text') {
        const deg = (-(p.rot || 0) * 180) / Math.PI;
        out.push(`<text x="${X(p.p)}" y="${Y(p.p)}" font-size="${p.h.toFixed(3)}" font-family="Noto Sans KR, Malgun Gothic, sans-serif" fill="${col}"${p.align === 'center' ? ' text-anchor="middle"' : ''} transform="rotate(${deg.toFixed(3)} ${X(p.p)} ${Y(p.p)})">${esc(p.text)}</text>`);
      }
    }
  }
  out.push('</svg>');
  return out.join('\n');
}

export function toPNG(ents, layers, { white = true, px = 3000 } = {}) {
  const vis = ents.filter((e) => styleOf(e, layers).visible);
  const b = extents(vis) || { x1: 0, y1: 0, x2: 100, y2: 100 };
  const w = b.x2 - b.x1 || 1, h = b.y2 - b.y1 || 1, pad = 0.03;
  const k = px / (Math.max(w, h) * (1 + pad * 2));
  const cv = document.createElement('canvas'); cv.width = Math.ceil(w * (1 + pad * 2) * k); cv.height = Math.ceil(h * (1 + pad * 2) * k);
  const x = cv.getContext('2d');
  x.fillStyle = white ? '#ffffff' : '#0d1b21'; x.fillRect(0, 0, cv.width, cv.height);
  const ox = w * pad * k - b.x1 * k, oy = h * pad * k + b.y2 * k;
  const S = (p) => ({ x: p.x * k + ox, y: -p.y * k + oy });
  drawPrimsTo(x, vis, ents, layers, S, k, white);
  return new Promise((res) => cv.toBlob(res, 'image/png'));
}

// 캔버스 그리기 공통
export function drawPrimsTo(ctx, list, ents, layers, S, k, white, opts = {}) {
  for (const e of list) {
    const s = styleOf(e, layers); if (!s.visible) continue;
    const col = inkFix(opts.colorOf ? opts.colorOf(e, s) : s.color, white);
    ctx.strokeStyle = col; ctx.fillStyle = col;
    ctx.lineWidth = opts.lwOn === false ? 1 : Math.max(1, s.lw * (opts.lwPx || 3.78));
    ctx.setLineDash(LT_DASH[s.lt].map((v) => Math.max(1, v * (opts.ltPx || 3))));
    for (const p of cprims(e, ents)) {
      if (p.k === 'line') { const a = S(p.a), b = S(p.b); ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke(); }
      else if (p.k === 'poly' || p.k === 'fill') { ctx.beginPath(); p.pts.forEach((q, i) => { const t = S(q); i ? ctx.lineTo(t.x, t.y) : ctx.moveTo(t.x, t.y); }); if (p.closed || p.k === 'fill') ctx.closePath(); if (p.k === 'fill') { if (opts.fill !== false) ctx.fill(); else ctx.stroke(); } else ctx.stroke(); }
      else if (p.k === 'circle') { const c = S(p.c); ctx.beginPath(); ctx.arc(c.x, c.y, Math.max(0.5, p.r * k), 0, Math.PI * 2); ctx.stroke(); }
      else if (p.k === 'arc') { const c = S(p.c); ctx.beginPath(); ctx.arc(c.x, c.y, Math.max(0.5, p.r * k), -p.a1, -p.a2, true); ctx.stroke(); }
      else if (p.k === 'text') {
        const hp = p.h * k; if (hp < 2) continue;
        const t = S(p.p); ctx.save(); ctx.translate(t.x, t.y); ctx.rotate(-(p.rot || 0));
        ctx.font = `${hp}px "Noto Sans KR", sans-serif`; ctx.textAlign = p.align === 'center' ? 'center' : 'left'; ctx.textBaseline = 'alphabetic';
        ctx.fillText(p.text, 0, 0); ctx.restore();
      }
    }
  }
  ctx.setLineDash([]);
}

// ===== 빠른 화면 그리기: 스타일별로 묶은 Path2D를 한 번만 만들어 재사용 =====
const batchCache = new WeakMap();
export function getBatches(ents, layers, mono, white, blocksRef) {
  const hit = batchCache.get(ents);
  if (hit && hit.layers === layers && hit.mono === mono && hit.white === white && hit.blocks === blocksRef) return hit;
  let O = null;
  for (const e of ents) { const p = e.p1 || e.c || e.p || (e.pts && e.pts[0]) || (e.loops && e.loops[0] && e.loops[0][0]) || (e.a && e.a.x != null ? e.a : null); if (p && isFinite(p.x)) { O = { x: p.x, y: p.y }; break; } }
  O = O || { x: 0, y: 0 };
  const strokes = new Map(), fills = new Map(), texts = [];
  const lmap = new Map(layers.map((l) => [l.name, l]));
  const X = (q) => q.x - O.x, Y = (q) => q.y - O.y;
  for (const e of ents) {
    const l = lmap.get(e.layer); if (l && l.visible === false) continue;
    let col = mono ? (white ? '#000000' : '#ffffff') : e.color || (l && l.color) || '#e8eef0';
    col = inkFix(col, white);
    const lt = e.lt || (l && l.lt) || 'solid', lw = e.lw || (l && l.lw) || 0.25;
    const key = col + '|' + lt + '|' + lw;
    let sp = null, fp = null;
    const S = () => { if (!sp) { let g = strokes.get(key); if (!g) { g = { col, lt, lw, path: new Path2D(), fillPath: null }; strokes.set(key, g); } sp = g.path; } return sp; };
    const F = () => { if (!fp) { let g = fills.get(col); if (!g) { g = { col, path: new Path2D() }; fills.set(col, g); } fp = g.path; } return fp; };
    for (const p of cprims(e, ents)) {
      if (p.k === 'line') { const P = S(); P.moveTo(X(p.a), Y(p.a)); P.lineTo(X(p.b), Y(p.b)); }
      else if (p.k === 'poly') { const P = S(), pts = p.pts; if (pts.length < 2) continue; P.moveTo(X(pts[0]), Y(pts[0])); for (let i = 1; i < pts.length; i++) P.lineTo(X(pts[i]), Y(pts[i])); if (p.closed) P.closePath(); }
      else if (p.k === 'fill') { const P = F(), pts = p.pts; if (pts.length < 3) continue; P.moveTo(X(pts[0]), Y(pts[0])); for (let i = 1; i < pts.length; i++) P.lineTo(X(pts[i]), Y(pts[i])); P.closePath(); }
      else if (p.k === 'circle') { const P = S(); P.moveTo(X(p.c) + p.r, Y(p.c)); P.arc(X(p.c), Y(p.c), p.r, 0, Math.PI * 2); }
      else if (p.k === 'arc') { const P = S(); let a2 = p.a2; if (a2 <= p.a1) a2 += Math.PI * 2; P.moveTo(X(p.c) + p.r * Math.cos(p.a1), Y(p.c) + p.r * Math.sin(p.a1)); P.arc(X(p.c), Y(p.c), p.r, p.a1, a2, false); }
      else if (p.k === 'text') texts.push({ x: p.p.x, y: p.p.y, h: p.h, text: p.text, rot: p.rot || 0, align: p.align, col });
    }
  }
  const out = { layers, mono, white, blocks: blocksRef, O, strokes: [...strokes.values()], fills: [...fills.values()], texts };
  batchCache.set(ents, out);
  return out;
}
// view: {s, ox, oy}; W,H: CSS px; dpr
export function drawBatches(ctx, b, view, W, H, dpr, opts = {}) {
  const s = view.s;
  ctx.save();
  ctx.setTransform(dpr * s, 0, 0, -dpr * s, dpr * (view.ox + b.O.x * s), dpr * (view.oy - b.O.y * s));
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  if (opts.fill !== false) for (const f of b.fills) { ctx.fillStyle = f.col; ctx.fill(f.path); }
  for (const g of b.strokes) {
    ctx.strokeStyle = g.col;
    ctx.lineWidth = (opts.lwOn === false ? 1 : Math.max(1, g.lw * (opts.lwPx || 2.2))) / s;
    ctx.setLineDash(LT_DASH[g.lt].length ? LT_DASH[g.lt].map((v) => Math.max(1, v * (opts.ltPx || 2.2)) / s) : []);
    ctx.stroke(g.path);
  }
  if (opts.fill === false) for (const f of b.fills) { ctx.strokeStyle = f.col; ctx.lineWidth = 1 / s; ctx.setLineDash([]); ctx.stroke(f.path); }
  ctx.restore();
  // 문자: 화면 좌표로
  ctx.save(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.textBaseline = 'alphabetic';
  let lastFont = '';
  for (const t of b.texts) {
    const hp = t.h * s; if (hp < 2.5) continue;
    const x = t.x * s + view.ox, y = -t.y * s + view.oy; const r = hp * Math.max(1, t.text.length);
    if (x < -r || x > W + r || y < -r || y > H + r) continue;
    const font = `${hp.toFixed(1)}px "Noto Sans KR", sans-serif`; if (font !== lastFont) { ctx.font = font; lastFont = font; }
    ctx.fillStyle = t.col; ctx.textAlign = t.align === 'center' ? 'center' : 'left';
    if (t.rot) { ctx.save(); ctx.translate(x, y); ctx.rotate(-t.rot); ctx.fillText(t.text, 0, 0); ctx.restore(); } else ctx.fillText(t.text, x, y);
  }
  ctx.restore();
}
