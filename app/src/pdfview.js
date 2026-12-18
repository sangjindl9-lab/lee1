import { ico } from './icons.js';
import { t } from './i18n.js';
// PDF 보기·편집: pdf.js 로 쪽을 그리고, 겹침 SVG 에 주석·측정·글자 고치기·양식 값을 그린다.
// 편집 내용은 "쪽 표시 좌표(지금 회전 상태, 1pt = 1px)" 로 저장하고, 저장할 때 pdfsave.js 가 PDF 좌표로 바꾼다.
import * as pdfjs from 'pdfjs-dist';
import { el, menu, ask, toast, confirmBox } from './ui.js';
import { createMeasure, svgEl } from './measure.js';
import { exportPdf, extractPages } from './pdfsave.js';
import * as files from './files.js';
import { init as pdfiumInit } from '@embedpdf/pdfium';
import { setupEngine, openText, unlockPdf } from './pdftext.js';

pdfjs.GlobalWorkerOptions.workerSrc = './pdf.worker.js';
const GAP = 12;
const PT_MM = 25.4 / 72;
const COLORS = [['#e53935', t('빨강')], ['#1e88e5', t('파랑')], ['#43a047', t('초록')], ['#000000', t('검정')], ['#fb8c00', t('주황')], ['#8e24aa', t('보라')]];
const HL_COLORS = [['#ffeb3b', t('노랑')], ['#69f0ae', t('연두')], ['#80d8ff', t('하늘')], ['#ff80ab', t('분홍')]];

const ENCRYPT = new TextEncoder().encode('/Encrypt');
function hasEncrypt(bytes) {
  outer: for (let i = bytes.length - ENCRYPT.length; i >= 0; i--) {
    for (let k = 0; k < ENCRYPT.length; k++) if (bytes[i + k] !== ENCRYPT[k]) continue outer;
    return true;
  }
  return false;
}
async function startPdfium() {
  await setupEngine(pdfiumInit, async () => new Uint8Array(await (await fetch('./pdfium.wasm')).arrayBuffer()));
}

/**
 * 암호가 걸린 PDF 는 암호를 물어보고 PDFium 으로 암호를 푼 사본을 만든다.
 * 열기 암호 없이 권한(인쇄·편집 제한)만 걸린 PDF 도 풀어 두어야 편집한 뒤 저장이 된다.
 */
async function loadDoc(bytes) {
  if (hasEncrypt(bytes)) {
    await startPdfium();
    let pass = '', tries = 0;
    for (;;) {
      const r = await unlockPdf(bytes, pass);
      if (r.bytes) { bytes = r.bytes; break; }
      const a = await ask(tries++ ? t('암호가 맞지 않습니다. 다시 입력하세요.') : t('암호가 걸린 PDF 입니다. 암호를 입력하세요.'),
        [{ name: 'p', type: 'password', label: t('암호') }]);
      if (!a) throw new Error(t('암호를 입력하지 않아 열지 않았습니다.'));
      pass = a.p || '';
    }
  }
  const pdf = await pdfjs.getDocument({ data: bytes.slice(), cMapUrl: './cmaps/', cMapPacked: true, standardFontDataUrl: './standard_fonts/' }).promise;
  return { bytes, pdf };
}

export async function openPdf(bytes, ctx) {
  const { stage, content, labelLayer, tools, setHint } = ctx;
  setHint(t('문서를 여는 중…'));
  const docs = [await loadDoc(bytes)];
  const state = { docs, pages: [], formValues: {}, mmPerPt: null, dirty: false };
  const dpr = Math.min(3, window.devicePixelRatio || 1);

  // ── 쪽 목록 만들기 ──
  for (let i = 0; i < docs[0].pdf.numPages; i++) state.pages.push(await makePage(0, i));
  async function makePage(docIndex, idx) {
    const p = await docs[docIndex].pdf.getPage(idx + 1);
    return { doc: docIndex, idx, page: p, baseRot: p.rotate || 0, rot: 0, edits: [], texts: null, widgets: null, renderedScale: null, task: null };
  }
  function viewport(pg, scale = 1) { return pg.page.getViewport({ scale, rotation: (pg.baseRot + pg.rot) % 360 }); }

  // ── 도구 상태 ──
  let mode = null; // null|'ink'|'highlight'|'text'|'shape'|'image'|'textfix'|'form'|'measure'
  let shape = 'rect';
  let color = COLORS[0][0], hlColor = HL_COLORS[0][0], width = 2;
  let textSize = 12;
  let temp = null;
  const undoStack = [];

  // ── 배치 ──
  content.innerHTML = '';
  const overlay = svgEl('svg', { class: 'pdf-overlay' });
  let layoutW = 0, layoutH = 0;
  function layout() {
    let y = GAP, maxW = 0;
    for (const pg of state.pages) {
      const vp = viewport(pg);
      pg.w = vp.width; pg.h = vp.height;
      maxW = Math.max(maxW, pg.w);
    }
    for (const pg of state.pages) {
      pg.x0 = Math.round((maxW - pg.w) / 2) + GAP; pg.y0 = y;
      y += pg.h + GAP;
      if (!pg.el) {
        pg.el = el('div', 'page');
        pg.canvas = el('canvas');
        pg.el.appendChild(pg.canvas);
        pg.num = el('div', 'pagenum');
        pg.el.appendChild(pg.num);
        pg.g = svgEl('g', {});
      }
      pg.el.style.left = pg.x0 + 'px'; pg.el.style.top = pg.y0 + 'px';
      pg.el.style.width = pg.w + 'px'; pg.el.style.height = pg.h + 'px';
      pg.g.setAttribute('transform', `translate(${pg.x0},${pg.y0})`);
      pg.num.textContent = state.pages.indexOf(pg) + 1;
    }
    layoutW = maxW + GAP * 2; layoutH = y;
    content.querySelectorAll('.page').forEach((e) => e.remove());
    overlay.innerHTML = '';
    for (const pg of state.pages) { content.appendChild(pg.el); overlay.appendChild(pg.g); drawEdits(pg); }
    content.appendChild(overlay);
    overlay.setAttribute('width', layoutW); overlay.setAttribute('height', layoutH);
    overlay.setAttribute('viewBox', `0 0 ${layoutW} ${layoutH}`);
    stage.setContentSize(layoutW, layoutH);
  }
  layout();
  stage.setDocMode(true);
  stage.fitWidth();
  if (state.pages.length === 1 && state.pages[0].h * stage.transform.s > stage.visibleRect().h * stage.transform.s) { /* 세로로 긴 쪽은 폭 맞춤 유지 */ }

  // ── 그리기(렌더링) ──
  let renderTimer = null, closed = false;
  function scheduleRender(final) {
    clearTimeout(renderTimer);
    renderTimer = setTimeout(renderVisible, final ? 60 : 250);
  }
  stage.onChange((t, final) => scheduleRender(final));
  function renderVisible() {
    if (closed) return;
    const vis = stage.visibleRect();
    const s = stage.transform.s;
    const target = Math.min(4, Math.max(0.5, Math.ceil(s * dpr * 4) / 4));
    for (const pg of state.pages) {
      const near = pg.y0 < vis.y + vis.h * 2 && pg.y0 + pg.h > vis.y - vis.h;
      if (!near) {
        if (pg.renderedScale != null) { if (pg.task) pg.task.cancel(); pg.canvas.width = pg.canvas.height = 1; pg.renderedScale = null; }
        continue;
      }
      if (pg.renderedScale === target || pg.rendering === target) continue;
      renderPage(pg, target);
    }
  }
  function renderPage(pg, scale) {
    if (pg.task) { pg.task.cancel(); pg.task = null; }
    const vp = viewport(pg, scale);
    const c = document.createElement('canvas');
    c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
    pg.rendering = scale;
    const task = pg.page.render({ canvasContext: c.getContext('2d'), viewport: vp });
    pg.task = task;
    task.promise.then(() => {
      if (pg.task !== task) return;
      pg.task = null; pg.rendering = null;
      pg.canvas.width = c.width; pg.canvas.height = c.height;
      pg.canvas.getContext('2d').drawImage(c, 0, 0);
      pg.renderedScale = scale;
    }).catch(() => { if (pg.task === task) { pg.task = null; pg.rendering = null; } });
  }
  renderVisible();

  // ── 좌표 ──
  function pageAt(pt) {
    for (const pg of state.pages) {
      if (pt.x >= pg.x0 && pt.x <= pg.x0 + pg.w && pt.y >= pg.y0 && pt.y <= pg.y0 + pg.h) return pg;
    }
    return null;
  }
  const local = (pg, pt) => ({ x: pt.x - pg.x0, y: pt.y - pg.y0 });

  // ── 편집 요소 그리기 ──
  function drawEdits(pg) {
    pg.g.querySelectorAll('.edit').forEach((e) => e.remove());
    for (const ed of pg.edits) {
      const e = editEl(ed);
      if (e) { e.classList.add('edit'); pg.g.appendChild(e); }
    }
    if (mode === 'textfix') drawTextBoxes(pg);
    if (mode === 'form') drawWidgets(pg);
    if (mode === 'search') drawHits(pg);
  }
  function editEl(ed) {
    switch (ed.type) {
      case 'ink': case 'highlight':
        return svgEl('polyline', { points: ed.pts.map((p) => `${p.x},${p.y}`).join(' '), fill: 'none', stroke: ed.color, 'stroke-width': ed.width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', opacity: ed.type === 'highlight' ? 0.45 : 1, style: ed.type === 'highlight' ? 'mix-blend-mode:multiply' : '' });
      case 'text': {
        const t = svgEl('text', { x: ed.x, y: ed.y + ed.size * 0.88, 'font-size': ed.size, fill: ed.color, 'font-family': 'EumFont, sans-serif' });
        ed.text.split('\n').forEach((line, i) => { const ts = svgEl('tspan', { x: ed.x, dy: i ? ed.size * 1.2 : 0 }); ts.textContent = line; t.appendChild(ts); });
        return t;
      }
      case 'rect': return svgEl('rect', { x: Math.min(ed.x1, ed.x2), y: Math.min(ed.y1, ed.y2), width: Math.abs(ed.x2 - ed.x1), height: Math.abs(ed.y2 - ed.y1), fill: 'none', stroke: ed.color, 'stroke-width': ed.width });
      case 'ellipse': return svgEl('ellipse', { cx: (ed.x1 + ed.x2) / 2, cy: (ed.y1 + ed.y2) / 2, rx: Math.abs(ed.x2 - ed.x1) / 2, ry: Math.abs(ed.y2 - ed.y1) / 2, fill: 'none', stroke: ed.color, 'stroke-width': ed.width });
      case 'line': return svgEl('line', { x1: ed.x1, y1: ed.y1, x2: ed.x2, y2: ed.y2, stroke: ed.color, 'stroke-width': ed.width, 'stroke-linecap': 'round' });
      case 'arrow': {
        const g = svgEl('g', { stroke: ed.color, fill: ed.color, 'stroke-width': ed.width, 'stroke-linecap': 'round' });
        g.appendChild(svgEl('line', { x1: ed.x1, y1: ed.y1, x2: ed.x2, y2: ed.y2 }));
        const [a, b] = arrowHead(ed);
        g.appendChild(svgEl('polygon', { points: `${ed.x2},${ed.y2} ${a.x},${a.y} ${b.x},${b.y}` }));
        return g;
      }
      case 'image': return svgEl('image', { x: ed.x, y: ed.y, width: ed.w, height: ed.h, href: ed.dataUrl, preserveAspectRatio: 'none' });
      case 'textedit': {
        if (ed.shown) return null; // 고친 결과를 쪽 그림에 이미 반영함
        // 실제 교체는 저장할 때 PDFium 이 한다. 쪽을 다시 그리기 전까지는 흰 바탕으로 가리고 새 글을 보여 준다.
        const g = svgEl('g', {});
        g.appendChild(svgEl('rect', { x: ed.x - 1, y: ed.y - 1, width: ed.w + 2, height: ed.h + 2, fill: '#fff' }));
        const fo = svgEl('foreignObject', { x: ed.x, y: ed.y, width: Math.max(ed.w, 40), height: ed.h * 4 + 40 });
        const div = document.createElement('div');
        div.style.cssText = `font:${ed.fs}px/${ed.lh}px EumFont,sans-serif;color:${ed.color};background:#fff;white-space:pre-wrap;word-break:keep-all;overflow-wrap:anywhere`;
        div.textContent = ed.text;
        fo.appendChild(div); g.appendChild(fo);
        return g;
      }
      case 'textfix': {
        const g = svgEl('g', {});
        g.appendChild(svgEl('rect', { x: ed.x - 1, y: ed.y - 1, width: ed.w + 2, height: ed.h + 2, fill: '#fff' }));
        const t = svgEl('text', { x: ed.x, y: ed.y + ed.h * 0.82, 'font-size': ed.h * 0.95, fill: ed.color, 'font-family': 'EumFont, sans-serif' });
        t.textContent = ed.text;
        g.appendChild(t);
        return g;
      }
    }
    return null;
  }
  function arrowHead(ed) {
    const ang = Math.atan2(ed.y2 - ed.y1, ed.x2 - ed.x1), L = 4 + ed.width * 3;
    return [{ x: ed.x2 - L * Math.cos(ang - 0.45), y: ed.y2 - L * Math.sin(ang - 0.45) }, { x: ed.x2 - L * Math.cos(ang + 0.45), y: ed.y2 - L * Math.sin(ang + 0.45) }];
  }

  // ── 글자 고치기: 쪽의 글자 상자 ──
  async function loadTexts(pg) {
    if (pg.texts) return pg.texts;
    const tc = await pg.page.getTextContent();
    const vp = viewport(pg);
    pg.texts = [];
    for (const it of tc.items) {
      if (!it.str || !it.str.trim() || !it.transform) continue;
      const [a, b, c, d, e, f] = it.transform;
      const fs = Math.hypot(c, d) || Math.hypot(a, b);
      const corners = [[e, f], [e + it.width, f], [e, f + fs], [e + it.width, f + fs]].map(([x, y]) => vp.convertToViewportPoint(x, y));
      const xs = corners.map((p) => p[0]), ys = corners.map((p) => p[1]);
      pg.texts.push({ str: it.str, x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) });
    }
    return pg.texts;
  }
  function drawTextBoxes(pg) {
    pg.g.querySelectorAll('.tbox').forEach((e) => e.remove());
    for (const t of pg.texts || []) pg.g.appendChild(svgEl('rect', { class: 'tbox edit', x: t.x, y: t.y, width: t.w, height: t.h }));
  }
  // ── 문서 안 검색 ──
  // 쪽의 글자 조각을 이어 붙여(공백·대소문자 무시) 찾는다. 낱말이 여러 조각으로 나뉜 PDF 에서도 찾을 수 있다.
  let hits = [], hitIdx = -1, query = '';
  const norm = (s) => s.toLowerCase().replace(/\s+/g, '');
  async function search() {
    const r = await ask(t('문서에서 찾기'), [{ name: 'q', type: 'text', value: query, placeholder: t('찾을 글자') }], t('찾기'));
    if (!r || !norm(r.q)) return;
    query = r.q.trim();
    const q = norm(query);
    setHint(t('찾는 중…'));
    hits = [];
    for (const pg of state.pages) {
      const texts = await loadTexts(pg);
      let all = '';
      const map = []; // 이어 붙인 글자 하나마다 [조각, 조각 안 위치]
      for (const it of texts) for (let i = 0; i < it.str.length; i++) {
        const ch = norm(it.str[i]);
        for (let k = 0; k < ch.length; k++) { all += ch[k]; map.push([it, i]); }
      }
      for (let at = all.indexOf(q); at >= 0; at = all.indexOf(q, at + q.length)) {
        const rects = [];
        for (let i = at; i < at + q.length; i++) {
          const [it, ci] = map[i];
          const last = rects[rects.length - 1];
          if (last && last.it === it) last.b = ci + 1; else rects.push({ it, a: ci, b: ci + 1 });
        }
        // 조각 안에서의 위치는 글자 수 비율로 어림한다(가로쓰기 기준, 세로로 놓인 글자는 조각 전체)
        hits.push({ pg, rects: rects.map(({ it, a, b }) => {
          const n = it.str.length;
          return it.w >= it.h || n === 1 ? { x: it.x + it.w * a / n, y: it.y, w: it.w * (b - a) / n, h: it.h } : { x: it.x, y: it.y, w: it.w, h: it.h };
        }) });
      }
    }
    if (!hits.length) {
      hitIdx = -1;
      const noText = state.pages.every((pg) => !pg.texts.length);
      toast(noText ? t('글자 정보가 없는 문서(스캔본)라서 검색할 수 없습니다') : t('"{q}"을(를) 찾지 못했습니다', { q: query }), 3000);
      if (mode === 'search') setMode(null); else updateTools();
      return;
    }
    hitIdx = 0;
    setMode('search');
    showHit();
  }
  function drawHits(pg) {
    hits.forEach((h, i) => {
      if (h.pg !== pg) return;
      for (const r of h.rects) pg.g.appendChild(svgEl('rect', { class: 'hit edit' + (i === hitIdx ? ' cur' : ''), x: r.x - 1, y: r.y - 1, width: r.w + 2, height: r.h + 2 }));
    });
  }
  function moveHit(d) {
    const prev = hits[hitIdx].pg;
    hitIdx = (hitIdx + d + hits.length) % hits.length;
    drawEdits(prev);
    showHit();
  }
  /** 지금 찾은 곳이 화면에 보이게 옮긴다. */
  function showHit() {
    const h = hits[hitIdx], r = h.rects[0];
    drawEdits(h.pg);
    const vis = stage.visibleRect(), s = stage.transform.s;
    const x = h.pg.x0 + r.x, y = h.pg.y0 + r.y;
    const nt = { ty: -y * s + vis.h * s / 3 };
    if (x < vis.x || x + r.w > vis.x + vis.w) nt.tx = -x * s + vis.w * s / 3;
    stage.set(nt);
    updateTools();
  }

  // ── 양식(폼) 칸 ──
  async function loadWidgets(pg) {
    if (pg.widgets) return pg.widgets;
    pg.widgets = [];
    if (pg.doc !== 0) return pg.widgets;
    const anns = await pg.page.getAnnotations();
    const vp = viewport(pg);
    for (const a of anns) {
      if (a.subtype !== 'Widget' || !a.fieldName) continue;
      const r = vp.convertToViewportRectangle(a.rect);
      pg.widgets.push({ name: a.fieldName, type: a.fieldType, checkBox: !!a.checkBox, radio: !!a.radioButton, exportValue: a.exportValue, options: a.options || [], value: a.fieldValue, x: Math.min(r[0], r[2]), y: Math.min(r[1], r[3]), w: Math.abs(r[2] - r[0]), h: Math.abs(r[3] - r[1]), readOnly: !!a.readOnly });
    }
    return pg.widgets;
  }
  function drawWidgets(pg) {
    pg.g.querySelectorAll('.wbox').forEach((e) => e.remove());
    for (const w of pg.widgets || []) {
      const g = svgEl('g', { class: 'wbox edit' });
      g.appendChild(svgEl('rect', { x: w.x, y: w.y, width: w.w, height: w.h }));
      const v = state.formValues[w.name];
      if (v !== undefined) {
        const t = svgEl('text', { x: w.x + 2, y: w.y + Math.min(w.h * 0.75, 11), 'font-size': Math.min(w.h * 0.7, 10), 'font-family': 'EumFont, sans-serif' });
        t.textContent = w.checkBox || w.radio ? (v ? '✔' : '') : String(v);
        g.appendChild(t);
      }
      pg.g.appendChild(g);
    }
  }

  // ── 측정 ──
  const measure = createMeasure({
    stage, labelLayer,
    locate(pt) {
      const pg = pageAt(pt);
      if (!pg) return null;
      const l = local(pg, pt);
      return { key: pg, x: l.x, y: l.y, origin: { x: pg.x0, y: pg.y0 }, g: pg.g };
    },
    mmPerUnit: () => state.mmPerPt,
    async askScale(pg, p1, p2) {
      const d = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const r = await ask(t('이 두 점 사이의 실제 길이'), [{ name: 'mm', label: t('실제 길이 (mm)'), type: 'number', placeholder: t('예: 3000') }]);
      if (!r || !(r.mm > 0)) return false;
      state.mmPerPt = r.mm / d;
      measure.relabel();
      toast(t('축척이 정해졌습니다. 이제 점을 찍어 재세요.'));
      return true;
    },
    onChange() { state.dirty = true; updateTools(); },
  });
  async function setScaleByRatio() {
    const r = await ask(t('도면 축척'), [{ name: 'n', label: t('1 : N (예: 100)'), type: 'number', value: 100 }]);
    if (!r || !(r.n > 0)) return;
    state.mmPerPt = PT_MM * r.n;
    measure.relabel();
    toast(t('축척 1:{n} 로 잽니다', { n: r.n }));
  }

  // ── 도구 ──
  function addEdit(pg, ed) { pg.edits.push(ed); undoStack.push({ pg, ed }); state.dirty = true; drawEdits(pg); }
  function undo() {
    if (mode === 'measure') { if (!measure.undo()) toast(t('되돌릴 것이 없습니다')); return; }
    const u = undoStack.pop();
    if (!u) { toast(t('되돌릴 것이 없습니다')); return; }
    if (u.form) { if (u.prev === undefined) delete state.formValues[u.form]; else state.formValues[u.form] = u.prev; for (const pg of state.pages) drawEdits(pg); return; }
    const i = u.pg.edits.lastIndexOf(u.ed);
    if (i >= 0) u.pg.edits.splice(i, 1);
    drawEdits(u.pg);
    if (u.ed.type === 'textedit') showTextEdits(u.pg.doc);
  }

  stage.setTapHandler((pt) => { if (!mode || mode === 'search') return false; onTap(pt); return true; });
  // ── 글자 고치기(실제 교체): 누른 곳의 문단을 PDFium 으로 찾아 새 글을 받는다 ──
  const textDocs = [];
  async function textDocFor(d) {
    await startPdfium();
    if (!textDocs[d]) textDocs[d] = openText(docs[d].bytes);
    return textDocs[d];
  }
  async function editParagraphAt(pg, l) {
    // 이미 고친 문단을 다시 누르면 그 글을 고친다
    const prev = pg.edits.find((e) => e.type === 'textedit' && l.x >= e.x && l.x <= e.x + e.w && l.y >= e.y && l.y <= e.y + e.h);
    let para = null;
    if (!prev) {
      try {
        setHint(t('글자를 읽는 중…'));
        const td = await textDocFor(pg.doc);
        const [X, Y] = viewport(pg).convertToPdfPoint(l.x, l.y);
        para = td.paragraphAt(pg.idx, X, Y);
        if (para) para.at = { X, Y };
      } catch (e) { console.warn('글자 엔진', e); return false; } finally { setHint(''); updateTools(); }
      if (!para) return false;
    }
    const old = prev ? prev.text : para.text;
    const r = await ask(t('글자 고치기'), [{ name: 't', type: 'textarea', value: old, paste: files.readClipboard }]);
    if (!r || r.t === old) return true;
    if (prev) { prev.text = r.t; prev.shown = false; state.dirty = true; drawEdits(pg); showTextEdits(pg.doc); return true; }
    const vp = viewport(pg);
    const a = vp.convertToViewportPoint(para.x0, para.y1), b = vp.convertToViewportPoint(para.x1, para.y0);
    const s = vp.width / pg.page.view[2] || 1;
    addEdit(pg, {
      type: 'textedit', at: para.at, text: r.t, color: para.color || '#000000',
      x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(b[0] - a[0]), h: Math.abs(b[1] - a[1]),
      fs: para.size * s, lh: para.lineStep * s,
    });
    showTextEdits(pg.doc);
    return true;
  }
  /** 고친 문단을 실제로 적용한 PDF 로 그 문서의 쪽들을 다시 그린다(원본 바이트는 그대로 두고 저장 때 다시 적용). */
  let showSeq = 0;
  async function showTextEdits(d) {
    const seq = ++showSeq;
    try {
      const patched = (await docsWithTextEdits())[d];
      const pdf = await pdfjs.getDocument({ data: patched.bytes.slice(), cMapUrl: './cmaps/', cMapPacked: true, standardFontDataUrl: './standard_fonts/' }).promise;
      if (seq !== showSeq || closed) { pdf.destroy(); return; }
      const old = docs[d].view;
      docs[d].view = pdf;
      for (const pg of state.pages) {
        if (pg.doc !== d) continue;
        if (pg.task) { pg.task.cancel(); pg.task = null; }
        pg.page = await pdf.getPage(pg.idx + 1);
        pg.texts = null; pg.renderedScale = null; pg.rendering = null;
        for (const e of pg.edits) if (e.type === 'textedit') e.shown = true;
        drawEdits(pg);
      }
      if (old) old.destroy();
      renderVisible();
    } catch (e) { console.warn('고친 글 미리보기', e); }
  }
  /** 문단 고치기를 원본 PDF 바이트에 실제로 적용한 docs 를 돌려준다(아래 문단부터 고쳐야 위 문단 자리가 안 바뀐다). */
  async function docsWithTextEdits() {
    const out = docs.slice();
    for (let d = 0; d < docs.length; d++) {
      const list = state.pages.filter((pg) => pg.doc === d).flatMap((pg) => pg.edits.filter((e) => e.type === 'textedit').map((e) => ({ pg, e })));
      if (!list.length) continue;
      await textDocFor(d);
      const td = await openText(docs[d].bytes);
      try {
        const kr = { name: 'NotoSansKR', bytes: await fontBytes() };
        list.sort((p, q) => p.pg.idx - q.pg.idx || p.e.at.Y - q.e.at.Y);
        for (const { pg, e } of list) {
          const para = td.paragraphAt(pg.idx, e.at.X, e.at.Y);
          if (para) td.editParagraph(pg.idx, para, e.text, kr);
        }
        out[d] = { ...docs[d], bytes: td.save() };
      } finally { td.close(); }
    }
    return out;
  }

  async function onTap(pt) {
    const pg = pageAt(pt);
    if (!pg) return;
    const l = local(pg, pt);
    if (mode === 'measure') return measure.addPoint(pt);
    if (mode === 'text') {
      const r = await ask(t('글 넣기'), [{ name: 't', type: 'textarea', placeholder: t('내용'), paste: files.readClipboard }, { name: 's', label: t('글자 크기(pt)'), type: 'number', value: textSize }]);
      if (!r || !r.t.trim()) return;
      textSize = r.s || 12;
      addEdit(pg, { type: 'text', x: l.x, y: l.y, text: r.t, size: textSize, color });
    } else if (mode === 'image') {
      const f = await files.pickOpen('image/*');
      if (!f) return;
      const bytes = await files.readFile(f.uri);
      const mime = /\.png$/i.test(f.name) ? 'image/png' : 'image/jpeg';
      const blob = new Blob([bytes], { type: mime });
      const dataUrl = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = dataUrl; });
      const r = await ask(t('이미지 크기'), [{ name: 'mm', label: t('가로 길이(mm)'), type: 'number', value: 30 }]);
      if (!r || !(r.mm > 0)) return;
      const w = r.mm / PT_MM, h = w * img.height / img.width;
      addEdit(pg, { type: 'image', x: l.x - w / 2, y: l.y - h / 2, w, h, dataUrl, bytes, mime });
    } else if (mode === 'textfix') {
      if (await editParagraphAt(pg, l)) return;
      const texts = await loadTexts(pg);
      const hit = texts.find((t) => l.x >= t.x - 2 && l.x <= t.x + t.w + 2 && l.y >= t.y - 2 && l.y <= t.y + t.h + 2);
      if (!hit) { toast(t('글자 정보가 없는 곳입니다(스캔본 등). 고칠 글자를 한 손가락으로 네모로 둘러 끌어 주세요.'), 3500); return; }
      const r = await ask(t('글자 고치기'), [{ name: 't', value: hit.str, type: 'text', paste: files.readClipboard }]);
      if (!r) return;
      addEdit(pg, { type: 'textfix', x: hit.x, y: hit.y, w: hit.w, h: hit.h, text: r.t, color: '#000000' });
    } else if (mode === 'form') {
      const ws = await loadWidgets(pg);
      const w = ws.find((t) => l.x >= t.x && l.x <= t.x + t.w && l.y >= t.y && l.y <= t.y + t.h);
      if (!w) { toast(t('입력란 위를 누르세요')); return; }
      if (w.readOnly) { toast(t('읽기 전용 칸입니다')); return; }
      const prev = state.formValues[w.name];
      let v;
      if (w.checkBox) v = !(prev !== undefined ? prev : (w.value && w.value !== 'Off'));
      else if (w.radio) v = w.exportValue;
      else if (w.options && w.options.length) {
        const r = await ask(w.name, [{ name: 'v', type: 'select', value: prev ?? w.value, options: w.options.map((o) => ({ label: o.displayValue, value: o.exportValue })) }]);
        if (!r) return; v = r.v;
      } else {
        const r = await ask(w.name, [{ name: 'v', type: 'text', value: prev ?? (w.value || '') }]);
        if (!r) return; v = r.v;
      }
      state.formValues[w.name] = v;
      undoStack.push({ form: w.name, prev });
      state.dirty = true;
      drawEdits(pg);
    }
  }

  // 펜·형광펜·도형: 한 손가락으로 그리기
  function drawHandler() {
    return {
      start(pt) {
        const pg = pageAt(pt); if (!pg) { temp = null; return; }
        const l = local(pg, pt);
        if (mode === 'ink' || mode === 'highlight') temp = { pg, ed: { type: mode, pts: [l], color: mode === 'ink' ? color : hlColor, width: mode === 'ink' ? width : width * 7 } };
        else temp = { pg, ed: { type: shape, x1: l.x, y1: l.y, x2: l.x, y2: l.y, color, width } };
        temp.el = editEl(temp.ed); temp.el.classList.add('edit'); pg.g.appendChild(temp.el);
      },
      move(pt) {
        if (!temp) return;
        const l = local(temp.pg, pt);
        if (temp.ed.pts) temp.ed.pts.push(l); else { temp.ed.x2 = l.x; temp.ed.y2 = l.y; }
        temp.el.remove(); temp.el = editEl(temp.ed); temp.el.classList.add('edit'); temp.pg.g.appendChild(temp.el);
      },
      end(pt, isTap) {
        if (!temp) return;
        temp.el.remove();
        const ed = temp.ed;
        const ok = ed.pts ? ed.pts.length > 1 : Math.hypot(ed.x2 - ed.x1, ed.y2 - ed.y1) > 2;
        if (ok) addEdit(temp.pg, ed);
        temp = null;
      },
      cancel() { if (temp) { temp.el.remove(); temp = null; } },
    };
  }

  // 글자 고치기: 글자 정보가 없는 스캔본은 고칠 자리를 네모로 끌어 흰 상자로 덮고 새 글자를 쓴다. 그냥 누르면 글자 정보로 찾는다.
  function textfixHandler() {
    let box = null;
    return {
      start(pt) { const pg = pageAt(pt); if (!pg) { box = null; return; } const l = local(pg, pt); box = { pg, x1: l.x, y1: l.y, x2: l.x, y2: l.y, el: null }; },
      move(pt) {
        if (!box) return;
        const l = local(box.pg, pt); box.x2 = l.x; box.y2 = l.y;
        if (box.el) box.el.remove();
        box.el = svgEl('rect', { x: Math.min(box.x1, box.x2), y: Math.min(box.y1, box.y2), width: Math.abs(box.x2 - box.x1), height: Math.abs(box.y2 - box.y1), fill: 'rgba(255,255,255,.6)', stroke: '#111111', 'stroke-width': 1, 'stroke-dasharray': '4 3' });
        box.el.classList.add('edit'); box.pg.g.appendChild(box.el);
      },
      async end(pt, isTap) {
        if (!box) return;
        if (box.el) box.el.remove();
        const b = box; box = null;
        if (isTap) return onTap(pt);
        const x = Math.min(b.x1, b.x2), y = Math.min(b.y1, b.y2), w = Math.abs(b.x2 - b.x1), h = Math.abs(b.y2 - b.y1);
        if (w < 4 || h < 4) return;
        const r = await ask(t('글자 고치기'), [{ name: 't', type: 'text', placeholder: t('새 글자(비우면 흰 상자로 지우기만)'), paste: files.readClipboard }]);
        if (!r) return;
        addEdit(b.pg, { type: 'textfix', x, y, w, h, text: r.t || '', color: '#000000' });
      },
      cancel() { if (box && box.el) box.el.remove(); box = null; },
    };
  }

  const btn = (label, icon, on, cls) => { const b = el('button', 'tool' + (cls ? ' ' + cls : '')); b.innerHTML = `<span class="ic">${ico(icon)}</span>${label}`; b.onclick = on; return b; };
  function setMode(m) {
    if (mode === 'measure' && m !== 'measure') measure.setMode(null);
    if (m !== 'search') { hits = []; hitIdx = -1; }
    mode = m;
    stage.setDrawHandler(['ink', 'highlight', 'shape'].includes(m) ? drawHandler() : m === 'textfix' ? textfixHandler() : null);
    if (m === 'textfix') for (const pg of state.pages) loadTexts(pg).then(() => drawEdits(pg));
    else if (m === 'form') for (const pg of state.pages) loadWidgets(pg).then(() => drawEdits(pg));
    for (const pg of state.pages) drawEdits(pg);
    updateTools();
  }
  function updateTools() {
    tools.innerHTML = '';
    const on = (m) => (mode === m ? 'on' : '');
    const sw = (c) => `<span class="swatch" style="background:${c}"></span>`;
    if (mode === 'measure') {
      const mm = measure.mode;
      tools.appendChild(btn(t('나가기'), '←', () => setMode(null)));
      tools.appendChild(btn(t('거리'), '📏', () => { measure.setMode('distance'); updateTools(); }, mm === 'distance' ? 'on' : ''));
      tools.appendChild(btn(t('면적'), '⬠', () => { measure.setMode('area'); updateTools(); }, mm === 'area' ? 'on' : ''));
      tools.appendChild(btn(t('완료'), '✓', () => { measure.finish(); updateTools(); }));
      tools.appendChild(btn(t('되돌리기'), '↶', undo));
      tools.appendChild(btn(t('축척'), '1:N', setScaleByRatio));
      setHint(state.mmPerPt == null ? t('축척을 모릅니다 → "축척" 버튼으로 1:N 을 넣거나, 길이를 아는 두 점을 먼저 누르세요')
        : mm === 'area' ? t('꼭짓점을 차례로 누른 뒤 완료') : t('점을 차례로 누르세요 · 완료로 끝내기'));
      return;
    }
    if (mode === 'search') {
      tools.appendChild(btn(t('나가기'), '←', () => setMode(null)));
      tools.appendChild(btn(t('이전'), '▲', () => moveHit(-1)));
      tools.appendChild(btn(t('다음'), '▼', () => moveHit(1)));
      tools.appendChild(btn(t('다시 찾기'), '🔍', search));
      setHint(t('"{q}" {i} / {n} · {p}쪽', { q: query, i: hitIdx + 1, n: hits.length, p: state.pages.indexOf(hits[hitIdx].pg) + 1 }));
      return;
    }
    tools.appendChild(btn(t('보기'), '✋', () => setMode(null), mode == null ? 'on' : ''));
    tools.appendChild(btn(t('검색'), '🔍', search));
    tools.appendChild(btn(t('펜'), '✎', () => setMode('ink'), on('ink')));
    tools.appendChild(btn(t('형광펜'), '▬', () => setMode('highlight'), on('highlight')));
    tools.appendChild(btn(t('글'), 'T', () => setMode('text'), on('text')));
    tools.appendChild(btn(t('도형'), { rect: '▭', ellipse: '◯', line: '╱', arrow: '➚' }[shape], async () => {
      if (mode !== 'shape') return setMode('shape');
      const p = await menu([{ label: t('사각형'), id: 'rect', icon: '▭' }, { label: t('타원'), id: 'ellipse', icon: '◯' }, { label: t('직선'), id: 'line', icon: '╱' }, { label: t('화살표'), id: 'arrow', icon: '➚' }], t('도형'));
      if (p) { shape = p.id; updateTools(); }
    }, on('shape')));
    tools.appendChild(btn(t('이미지'), '🖼', () => setMode('image'), on('image')));
    tools.appendChild(btn(t('글자고치기'), '✐', () => setMode('textfix'), on('textfix')));
    tools.appendChild(btn(t('양식'), '☑', () => setMode('form'), on('form')));
    tools.appendChild(btn(t('측정'), '📏', () => setMode('measure'), on('measure')));
    tools.appendChild(btn(t('쪽'), '▤', pagesPanel));
    if (['ink', 'text', 'shape'].includes(mode)) tools.appendChild(btn(t('색'), sw(color), async () => {
      const p = await menu(COLORS.map(([c, n]) => ({ label: n, icon: sw(c), c })), t('색'));
      if (p) { color = p.c; updateTools(); }
    }));
    if (mode === 'highlight') tools.appendChild(btn(t('색'), sw(hlColor), async () => {
      const p = await menu(HL_COLORS.map(([c, n]) => ({ label: n, icon: sw(c), c })), t('형광 색'));
      if (p) { hlColor = p.c; updateTools(); }
    }));
    if (['ink', 'highlight', 'shape'].includes(mode)) tools.appendChild(btn(t('굵기'), String(width), async () => {
      const p = await menu([1, 2, 4, 6].map((w) => ({ label: w + 'pt', w })), t('굵기'));
      if (p) { width = p.w; updateTools(); }
    }));
    if (mode) tools.appendChild(btn(t('되돌리기'), '↶', undo));
    setHint(t({ ink: '한 손가락으로 그립니다 · 두 손가락으로 이동·확대', highlight: '한 손가락으로 칠합니다', text: '글을 넣을 자리를 누르세요', shape: '한 손가락으로 끌어 그립니다 · 도형 버튼을 다시 누르면 종류 선택',
      image: '이미지를 넣을 자리를 누르세요(도장·서명 등)', textfix: '고칠 글자를 누르거나, 스캔본이면 고칠 자리를 네모로 끌어 주세요(흰 상자로 덮고 새 글자) · 두 손가락으로 이동', form: '입력란을 누르세요' }[mode] || ''));
  }
  // 메뉴 아이콘에 HTML(색 견본)을 쓰므로 menu 의 아이콘 칸은 innerHTML 로
  updateTools();

  // ── 쪽 관리 ──
  async function pagesPanel() {
    const back = el('div', 'backdrop');
    const panel = el('div', 'panel');
    const head = el('div', 'panel-head');
    head.appendChild(el('span', null, t('쪽 관리 ({n}쪽)', { n: state.pages.length })));
    const close = el('button', 'btn', t('닫기'));
    close.onclick = () => back.remove();
    head.appendChild(close);
    panel.appendChild(head);
    const list = el('div', 'panel-list');
    panel.appendChild(list);
    const foot = el('div', 'panel-foot');
    const ins = el('button', 'btn', t('PDF 끼워넣기'));
    ins.onclick = async () => {
      const f = await files.pickOpen('application/pdf');
      if (!f) return;
      try {
        const d = await loadDoc(await files.readFile(f.uri));
        docs.push(d);
        for (let i = 0; i < d.pdf.numPages; i++) state.pages.push(await makePage(docs.length - 1, i));
        state.dirty = true; layout(); renderVisible(); refresh();
        toast(t('{n}쪽을 끝에 넣었습니다. 순서는 ↑↓ 로 옮기세요.', { n: d.pdf.numPages }));
      } catch (e) { toast(t('PDF 를 열 수 없습니다: ') + e.message); }
    };
    const ext = el('button', 'btn', t('일부 쪽만 저장(나누기)'));
    ext.onclick = async () => {
      const r = await ask(t('저장할 쪽'), [{ name: 'r', label: t('예: 1-3,5'), placeholder: '1-3,5', value: '1-' + state.pages.length }]);
      if (!r) return;
      const idx = parseRange(r.r, state.pages.length);
      if (!idx.length) return toast(t('쪽 범위가 잘못됐습니다'));
      const target = await files.pickSave(ctx.name.replace(/\.pdf$/i, '') + t('_일부') + '.pdf');
      if (!target) return;
      setHint(t('저장 중…'));
      try {
        const bytes = await extractPages({ ...state, docs: await docsWithTextEdits() }, idx, await fontBytes());
        await files.writeFile(target.uri, bytes, target.name);
        toast(t('저장했습니다: ') + target.name);
      } catch (e) { toast(t('저장 실패: ') + e.message); }
      setHint('');
    };
    foot.append(ins, ext);
    panel.appendChild(foot);
    back.appendChild(panel);
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add('show'));
    function refresh() {
      list.innerHTML = '';
      head.firstChild.textContent = t('쪽 관리 ({n}쪽)', { n: state.pages.length });
      state.pages.forEach((pg, i) => {
        const row = el('div', 'prow');
        const th = el('canvas', 'thumb');
        row.appendChild(th);
        thumb(pg, th);
        row.appendChild(el('span', 'pname', t('{n}쪽', { n: i + 1 })));
        const b = (t, fn) => { const x = el('button', 'btn small', t); x.onclick = fn; row.appendChild(x); };
        b('↑', () => { if (i > 0) { state.pages.splice(i - 1, 0, state.pages.splice(i, 1)[0]); after(); } });
        b('↓', () => { if (i < state.pages.length - 1) { state.pages.splice(i + 1, 0, state.pages.splice(i, 1)[0]); after(); } });
        b('⟳', () => { rotatePage(pg); after(); });
        b('✕', async () => { if (state.pages.length === 1) return toast(t('마지막 쪽은 지울 수 없습니다')); if (await confirmBox(t('{n}쪽을 지울까요?', { n: i + 1 }), t('지우기'))) { state.pages.splice(i, 1); after(); } });
        list.appendChild(row);
      });
    }
    function after() { if (mode === 'search') setMode(null); state.dirty = true; layout(); renderVisible(); measure.redraw((pg) => state.pages.includes(pg) ? { g: pg.g, origin: { x: pg.x0, y: pg.y0 } } : null); refresh(); }
    refresh();
  }
  function thumb(pg, canvas) {
    const vp = viewport(pg, 0.25);
    canvas.width = vp.width; canvas.height = vp.height;
    pg.page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise.catch(() => {});
  }
  function rotatePage(pg) {
    const h = pg.h;
    const map = (p) => ({ x: h - p.y, y: p.x });
    pg.rot = (pg.rot + 90) % 360;
    for (const ed of pg.edits) {
      if (ed.pts) ed.pts = ed.pts.map(map);
      else if ('x1' in ed) { const a = map({ x: ed.x1, y: ed.y1 }), b = map({ x: ed.x2, y: ed.y2 }); ed.x1 = a.x; ed.y1 = a.y; ed.x2 = b.x; ed.y2 = b.y; }
      else if (ed.type === 'image' || ed.type === 'textfix') { const a = map({ x: ed.x, y: ed.y + ed.h }); ed.x = a.x; ed.y = a.y; [ed.w, ed.h] = [ed.h, ed.w]; }
      else { const a = map({ x: ed.x, y: ed.y }); ed.x = a.x; ed.y = a.y; }
    }
    pg.texts = null; pg.widgets = null; pg.renderedScale = null;
    for (const it of measure.items) if (it.key === pg) it.pts = it.pts.map(map);
  }
  function parseRange(s, n) {
    const out = [];
    for (const part of s.split(',')) {
      const m = part.trim().match(/^(\d+)?\s*-?\s*(\d+)?$/);
      if (!m || !part.trim()) continue;
      if (part.includes('-')) { const a = Number(m[1] || 1), b = Number(m[2] || n); for (let i = a; i <= b; i++) if (i >= 1 && i <= n && !out.includes(i - 1)) out.push(i - 1); }
      else { const i = Number(m[1]); if (i >= 1 && i <= n && !out.includes(i - 1)) out.push(i - 1); }
    }
    return out;
  }

  let font = null;
  async function fontBytes() {
    if (!font) font = new Uint8Array(await (await fetch('./NotoSansKR-sub.ttf')).arrayBuffer());
    return font;
  }

  async function save(target) {
    setHint(t('저장 중…'));
    try {
      const bytes = await exportPdf({ ...state, docs: await docsWithTextEdits() }, measure.items, measure.labelFor, await fontBytes());
      await files.writeFile(target.uri, bytes, target.name);
      state.dirty = false;
      toast(t('저장했습니다: ') + target.name);
      return true;
    } catch (e) {
      console.error(e);
      toast(t('저장 실패: ') + e.message, 4000);
      return false;
    } finally { setHint(''); updateTools(); }
  }

  return {
    type: 'pdf',
    dirty: () => state.dirty,
    // 다른 앱에서 넘어온 파일은 앱 안의 복사본이라 원본 위치에 쓸 수 없다 → 저장 위치를 고르게 한다.
    save() { return ctx.uri.startsWith('file://') ? this.saveAs() : save({ uri: ctx.uri, name: ctx.name }); },
    async saveAs() {
      const t = await files.pickSave(ctx.name);
      if (!t) return false;
      const ok = await save(t);
      if (ok) { ctx.uri = t.uri; ctx.name = t.name; files.remember(t.uri, t.name); }
      return ok;
    },
    async more() {
      const pick = await menu([
        { label: t('저장'), icon: '💾', id: 'save' },
        { label: t('다른 이름으로 저장'), icon: '📄', id: 'saveas' },
        { label: t('공유'), icon: '📤', id: 'share' },
        '-',
        { label: t('문서에서 찾기'), icon: '🔍', id: 'search' },
        { label: t('쪽 관리(회전·삭제·순서·합치기·나누기)'), icon: '▤', id: 'pages' },
        { label: t('축척 정하기(1:N)'), icon: '📐', id: 'scale' },
        { label: t('측정 모두 지우기'), icon: '🧹', id: 'clear' },
        { label: t('폭 맞춤'), icon: '⤢', id: 'fit' },
      ]);
      if (!pick) return;
      if (pick.id === 'save') await this.save();
      if (pick.id === 'saveas') await this.saveAs();
      if (pick.id === 'share') { if (!state.dirty || await this.save()) await files.share(ctx.uri, ctx.name); }
      if (pick.id === 'search') search();
      if (pick.id === 'pages') pagesPanel();
      if (pick.id === 'scale') setScaleByRatio();
      if (pick.id === 'clear') measure.clear();
      if (pick.id === 'fit') stage.fitWidth();
    },
    destroy() {
      closed = true; clearTimeout(renderTimer);
      for (const pg of state.pages) if (pg.task) pg.task.cancel();
      for (const d of docs) d.pdf.destroy();
      measure.clear(); content.innerHTML = ''; labelLayer.innerHTML = ''; stage.setTapHandler(null); stage.setDrawHandler(null);
    },
  };
}
