// ===== PDF 플롯 (벡터 선 + 한글 문자는 고해상도 이미지) =====
import { jsPDF } from 'jspdf';
import { prims, extents } from './geom.js';
import { styleOf, LT_DASH } from './export.js';

export const PAPER = { A4: [297, 210], A3: [420, 297], A2: [594, 420], A1: [841, 594], A0: [1189, 841] };
const toRgb = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const cache = new Map();
function textImage(text, hpx, color) {
  const key = text + '|' + color; if (cache.has(key)) return cache.get(key);
  const c = document.createElement('canvas'), x = c.getContext('2d');
  const font = `${hpx}px "Noto Sans KR", "Malgun Gothic", sans-serif`;
  x.font = font; const w = Math.ceil(x.measureText(text).width) + 4;
  c.width = Math.max(4, w); c.height = Math.ceil(hpx * 1.3);
  x.font = font; x.fillStyle = color; x.textBaseline = 'alphabetic'; x.fillText(text, 2, hpx);
  const r = { url: c.toDataURL('image/png'), w: c.width, h: c.height }; if (cache.size > 500) cache.clear(); cache.set(key, r); return r;
}

export function toPDF(ents, layers, opt = {}) {
  const size = PAPER[opt.paper || 'A3'];
  const land = opt.orient !== 'portrait';
  const [W, H] = land ? size : [size[1], size[0]];
  const doc = new jsPDF({ orientation: land ? 'landscape' : 'portrait', unit: 'mm', format: [W, H], compress: true });
  let vis = ents.filter((e) => styleOf(e, layers).visible);
  const ex = opt.window || extents(vis) || { x1: 0, y1: 0, x2: 100, y2: 100 };
  const margin = 10, tb = opt.titleBlock ? 14 : 0;
  const aw = W - margin * 2, ah = H - margin * 2 - tb;
  const ew = ex.x2 - ex.x1 || 1, eh = ex.y2 - ex.y1 || 1;
  let k = Math.min(aw / ew, ah / eh);
  if (opt.scale && opt.scale > 0) k = 1 / opt.scale;
  const ox = margin + (aw - ew * k) / 2, oy = margin + (ah - eh * k) / 2;
  const X = (p) => ox + (p.x - ex.x1) * k, Y = (p) => oy + (ex.y2 - p.y) * k;
  const mono = opt.mono !== false;
  const lines = (pts, closed, style) => { if (pts.length < 2) return; const segs = []; for (let i = 1; i < pts.length; i++) segs.push([X(pts[i]) - X(pts[i - 1]), Y(pts[i]) - Y(pts[i - 1])]); doc.lines(segs, X(pts[0]), Y(pts[0]), [1, 1], style, closed); };
  for (const e of vis) {
    const s = styleOf(e, layers);
    let col = mono ? '#000000' : s.color;
    if (!mono && /^#(f{6}|e8eef0)$/i.test(col)) col = '#000000';
    const [r, g, b] = toRgb(col);
    doc.setDrawColor(r, g, b); doc.setFillColor(r, g, b);
    doc.setLineWidth(opt.lw === false ? 0.18 : Math.max(0.1, s.lw));
    const dash = LT_DASH[s.lt].map((v) => v * (opt.ltscale || 1));
    doc.setLineDashPattern(dash, 0);
    for (const p of prims(e, ents)) {
      if (p.k === 'line') doc.line(X(p.a), Y(p.a), X(p.b), Y(p.b));
      else if (p.k === 'poly') lines(p.pts, !!p.closed, 'S');
      else if (p.k === 'fill') { doc.setLineDashPattern([], 0); lines(p.pts, true, 'F'); doc.setLineDashPattern(dash, 0); }
      else if (p.k === 'circle') doc.circle(X(p.c), Y(p.c), p.r * k, 'S');
      else if (p.k === 'arc') {
        let a1 = p.a1, a2 = p.a2; if (a2 <= a1) a2 += Math.PI * 2;
        const N = Math.max(8, Math.ceil(((a2 - a1) * p.r * k) / 1.5));
        const pts = []; for (let i = 0; i <= N; i++) { const t = a1 + ((a2 - a1) * i) / N; pts.push({ x: p.c.x + p.r * Math.cos(t), y: p.c.y + p.r * Math.sin(t) }); }
        lines(pts, false, 'S');
      } else if (p.k === 'text') {
        const hmm = p.h * k; if (hmm < 0.3) continue;
        const img = textImage(p.text, 96, col);
        const wmm = (img.w / 96) * hmm, hImg = (img.h / 96) * hmm;
        const rot = ((p.rot || 0) * 180) / Math.PI;
        const shift = p.align === 'center' ? wmm / 2 : 0;
        const c = Math.cos(p.rot || 0), sn = Math.sin(p.rot || 0);
        const tlx = X(p.p) - shift * c - hmm * sn, tly = Y(p.p) + shift * sn - hmm * c;
        doc.addImage(img.url, 'PNG', tlx, tly, wmm, hImg, undefined, 'FAST', rot);
      }
    }
  }
  doc.setLineDashPattern([], 0);
  if (opt.titleBlock) {
    doc.setDrawColor(0, 0, 0); doc.setLineWidth(0.35);
    doc.rect(margin / 2, margin / 2, W - margin, H - margin);
    doc.line(margin / 2, H - margin / 2 - tb, W - margin / 2, H - margin / 2 - tb);
    const info = [`도면명: ${opt.title || '제목 없음'}`, `축척: ${opt.scale ? '1/' + opt.scale : '용지 맞춤'}`, `용지: ${opt.paper || 'A3'}`, `날짜: ${new Date().toISOString().slice(0, 10)}`];
    let x = margin;
    for (const t of info) { const img = textImage(t, 64, '#000000'); const h = 3.6, w = (img.w / 64) * h; doc.addImage(img.url, 'PNG', x, H - margin / 2 - tb / 2 - h * 0.7, w, (img.h / 64) * h); x += w + 12; }
  }
  return doc.output('arraybuffer');
}
