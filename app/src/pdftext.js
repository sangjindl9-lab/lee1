// 기존 PDF 글자를 실제로 바꾸는 엔진(PDFium, WebAssembly).
// @openlibsdev/pdf-editor 1.0.0(MIT, © OpenLibsDev)의 문단 찾기·문단 바꾸기·저장 부분을
// 이음뷰어에 맞게 줄여 옮겼다. 고친 문단은 한글이 들어 있는 Noto Sans KR(앱에 포함된 글꼴)로 쓴다.
// 좌표: page space = PDF 사용자 공간(포인트, 왼쪽 아래가 원점, y 위로).

const OBJ_TEXT = 1;
let enginePromise = null, P = null;

/** PDFium 을 한 번만 띄운다. init 은 @embedpdf/pdfium 의 init, wasm 은 pdfium.wasm 바이트. */
export function setupEngine(init, loadWasm) {
  if (!enginePromise) enginePromise = (async () => {
    const pdfium = await init({ wasmBinary: await loadWasm() });
    pdfium.FPDF_InitLibrary();
    P = pdfium;
    return pdfium;
  })();
  return enginePromise;
}

const M = () => P.pdfium;
const malloc = (n) => M().wasmExports.malloc(n);
const free = (p) => { if (p) M().wasmExports.free(p); };
function withMem(n, fn) { const p = malloc(n); try { return fn(p); } finally { free(p); } }
const f32 = (ptr, n) => Array.from(new Float32Array(M().HEAPU8.buffer, ptr, n));
function copyIn(bytes) { const p = malloc(bytes.length); M().HEAPU8.set(bytes, p); return p; }
function utf16(str) { const n = (str.length + 1) * 2, p = malloc(n); M().stringToUTF16(str, p, n); return p; }
const hexToRgb = (hex) => { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex || '#000000'); return m ? [1, 2, 3].map((k) => parseInt(m[k], 16)) : [0, 0, 0]; };
const rgbToHex = (c) => '#' + c.slice(0, 3).map((v) => ('0' + Math.round(v).toString(16)).slice(-2)).join('');

export async function openText(bytes) {
  if (!enginePromise) throw new Error('PDF 글자 엔진이 준비되지 않았습니다');
  await enginePromise;
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const ptr = copyIn(b);
  const doc = P.FPDF_LoadMemDocument(ptr, b.length, '');
  if (!doc) { free(ptr); throw new Error('PDF 를 열 수 없습니다 (오류 ' + P.FPDF_GetLastError() + ')'); }
  return new TextDoc(doc, [ptr]);
}

class TextDoc {
  constructor(doc, buffers) { this._doc = doc; this._buffers = buffers; this._fonts = {}; this._pages = {}; }
  get pageCount() { return P.FPDF_GetPageCount(this._doc); }
  _page(i) {
    if (this._pages[i]) return this._pages[i];
    const h = P.FPDF_LoadPage(this._doc, i);
    if (!h) throw new Error((i + 1) + '쪽을 읽을 수 없습니다');
    return (this._pages[i] = h);
  }
  _closePages() { for (const k in this._pages) P.FPDF_ClosePage(this._pages[k]); this._pages = {}; }
  pageSize(i) { const p = this._page(i); return { width: P.FPDF_GetPageWidthF(p), height: P.FPDF_GetPageHeightF(p) }; }
  _bounds(o) { return withMem(16, (m) => { P.FPDFPageObj_GetBounds(o, m, m + 4, m + 8, m + 12); const b = f32(m, 4); return { x0: b[0], y0: b[1], x1: b[2], y1: b[3] }; }); }
  _matrix(o) { return withMem(24, (m) => { P.FPDFPageObj_GetMatrix(o, m); return f32(m, 6); }); }
  _fill(o) { return withMem(16, (m) => { P.FPDFPageObj_GetFillColor(o, m, m + 4, m + 8, m + 12); return Array.from(new Uint32Array(M().HEAPU8.buffer, m, 4)); }); }

  textObjects(i) {
    const p = this._page(i), tp = P.FPDFText_LoadPage(p), out = [];
    try {
      const n = P.FPDFPage_CountObjects(p);
      for (let k = 0; k < n; k++) {
        const o = P.FPDFPage_GetObject(p, k);
        if (P.FPDFPageObj_GetType(o) !== OBJ_TEXT) continue;
        const len = P.FPDFTextObj_GetText(o, tp, 0, 0);
        const text = len > 2 ? withMem(len, (m) => { P.FPDFTextObj_GetText(o, tp, m, len); return M().UTF16ToString(m); }) : '';
        if (!text) continue;
        const mtx = this._matrix(o);
        const fs = withMem(4, (m) => { P.FPDFTextObj_GetFontSize(o, m); return new Float32Array(M().HEAPU8.buffer, m, 1)[0]; });
        out.push({
          obj: o, text, bounds: this._bounds(o), baseline: mtx[5], x: mtx[4],
          size: fs * (Math.hypot(mtx[2], mtx[3]) || 1), rotated: Math.abs(mtx[1]) > 1e-3 || Math.abs(mtx[2]) > 1e-3,
          color: rgbToHex(this._fill(o)), font: P.FPDFTextObj_GetFont(o), invisible: P.FPDFTextObj_GetTextRenderMode(o) === 3,
        });
      }
    } finally { P.FPDFText_ClosePage(tp); }
    return out;
  }

  /** 글자 조각을 줄(같은 기준선)로, 줄을 문단(같은 단·같은 크기·고른 줄 간격)으로 묶는다. */
  paragraphs(i) {
    const objs = this.textObjects(i).filter((o) => !o.invisible);
    const lines = [];
    objs.slice().sort((a, b) => b.baseline - a.baseline || a.bounds.x0 - b.bounds.x0).forEach((o) => {
      const line = !o.rotated && lines.find((l) => !l.rotated && Math.abs(l.baseline - o.baseline) < Math.max(1, 0.3 * Math.min(l.size, o.size)) &&
        o.bounds.x0 - l.x1 < 1.5 * o.size && l.x0 - o.bounds.x1 < 1.5 * o.size);
      if (line) { line.objs.push(o); line.x0 = Math.min(line.x0, o.bounds.x0); line.x1 = Math.max(line.x1, o.bounds.x1); line.y0 = Math.min(line.y0, o.bounds.y0); line.y1 = Math.max(line.y1, o.bounds.y1); line.size = Math.max(line.size, o.size); }
      else lines.push({ objs: [o], baseline: o.baseline, x0: o.bounds.x0, x1: o.bounds.x1, y0: o.bounds.y0, y1: o.bounds.y1, size: o.size, rotated: o.rotated });
    });
    // 줄의 글자는 PDFium 글자 추출로 읽는다(조각 사이 간격으로 띄어쓰기를 짐작하면 한글이 "서 울시"처럼 깨짐).
    const tp = P.FPDFText_LoadPage(this._page(i));
    try {
      for (const l of lines) {
        l.objs.sort((a, b) => a.bounds.x0 - b.bounds.x0);
        // 기준선 위 글자 몸통 높이의 가운데 띠만 읽어 윗줄·아랫줄 글자가 섞이지 않게 한다
        const pad = l.size * 0.15, top = l.baseline + l.size * 0.7, bot = l.baseline;
        const n = P.FPDFText_GetBoundedText(tp, l.x0 - pad, top, l.x1 + pad, bot, 0, 0);
        const text = n > 0 ? withMem((n + 1) * 2, (m) => { P.FPDFText_GetBoundedText(tp, l.x0 - pad, top, l.x1 + pad, bot, m, n); return M().UTF16ToString(m, n * 2); }) : l.objs.map((o) => o.text).join('');
        l.text = text.replace(/[\r\n]+/g, ' ').replace(/ {2,}/g, ' ').trim();
      }
    } finally { P.FPDFText_ClosePage(tp); }
    lines.sort((a, b) => b.baseline - a.baseline);
    const paras = [];
    for (const l of lines) {
      const p = !l.rotated && paras.find((q) => {
        const last = q.lines[q.lines.length - 1], step = last.baseline - l.baseline;
        return !q.rotated && Math.abs(q.size - l.size) <= 0.15 * q.size && step > 0 && step <= 1.75 * q.size &&
          (q.lineStep ? Math.abs(step - q.lineStep) <= 0.25 * q.lineStep : true) &&
          Math.abs(l.x0 - q.x0) <= 2 * q.size && l.x0 < q.x1 && l.x1 > q.x0 - q.size;
      });
      if (p) { p.lineStep = p.lineStep || (p.lines[p.lines.length - 1].baseline - l.baseline); p.lines.push(l); p.x0 = Math.min(p.x0, l.x0); p.x1 = Math.max(p.x1, l.x1); p.y0 = Math.min(p.y0, l.y0); }
      else paras.push({ lines: [l], x0: l.x0, x1: l.x1, y0: l.y0, y1: l.y1, size: l.size, rotated: l.rotated, lineStep: 0 });
    }
    paras.forEach((p, k) => {
      const first = p.lines[0].objs[0];
      p.index = k;
      p.text = p.lines.map((l) => l.text.trim()).join(' ');
      p.objs = p.lines.flatMap((l) => l.objs);
      p.baseline = p.lines[0].baseline;
      p.lineStep = p.lineStep || p.size * 1.2;
      p.color = first.color; p.font = first.font;
    });
    return paras;
  }

  /** 한 점(page space) 아래의 문단. */
  paragraphAt(i, x, y) {
    let best = null, dist = Infinity;
    for (const p of this.paragraphs(i)) {
      const pad = Math.max(3, p.size * 0.35);
      if (x >= p.x0 - pad && x <= p.x1 + pad && y >= p.y0 - pad && y <= p.y1 + pad) {
        const d = Math.abs(y - (p.y0 + p.y1) / 2); if (d < dist) { dist = d; best = p; }
      }
    }
    return best;
  }

  _loadFont(name, bytes) {
    if (this._fonts[name]) return this._fonts[name];
    const ptr = copyIn(bytes);
    this._buffers.push(ptr);
    const h = P.FPDFText_LoadFont(this._doc, ptr, bytes.length, 2, true); // 2 = TrueType, CID(한글) 글꼴로 넣음
    if (!h) throw new Error('글꼴을 PDF 에 넣지 못했습니다');
    return (this._fonts[name] = h);
  }
  _textObject(font, size, text, color) {
    const o = P.FPDFPageObj_CreateTextObj(this._doc, font, size);
    const t = utf16(text); P.FPDFText_SetText(o, t); free(t);
    const c = hexToRgb(color); P.FPDFPageObj_SetFillColor(o, c[0], c[1], c[2], 255);
    return o;
  }
  _width(font, size, text) {
    if (!text) return 0;
    const o = this._textObject(font, size, text, '#000000');
    const b = this._bounds(o); P.FPDFPageObj_Destroy(o);
    return Math.max(0, b.x1 - b.x0);
  }
  /** 글꼴의 실제 글자 폭으로 줄을 나눈다. 띄어쓰기가 없으면(한글 긴 낱말 등) 글자 단위로 자른다. */
  wrap(font, size, text, maxWidth) {
    const out = [];
    for (const para of String(text).split(/\n/)) {
      let cur = '';
      for (const w of para.split(/(\s+)/).filter((s) => s.length)) {
        const test = cur + w;
        if (this._width(font, size, test.replace(/\s+$/, '')) <= maxWidth || !cur.trim()) { cur = test; continue; }
        out.push(cur.replace(/\s+$/, '')); cur = w.replace(/^\s+/, '');
      }
      // 한 낱말이 단보다 길면 글자 단위로 자름
      while (cur && this._width(font, size, cur) > maxWidth && cur.length > 1) {
        let n = cur.length - 1;
        while (n > 1 && this._width(font, size, cur.slice(0, n)) > maxWidth) n--;
        out.push(cur.slice(0, n)); cur = cur.slice(n);
      }
      out.push(cur.replace(/\s+$/, ''));
    }
    return out;
  }
  _shift(page, belowY, x0, x1, dy, skip) {
    if (Math.abs(dy) < 0.01) return;
    const n = P.FPDFPage_CountObjects(page);
    for (let k = 0; k < n; k++) {
      const o = P.FPDFPage_GetObject(page, k);
      if (skip.includes(o)) continue;
      const b = this._bounds(o);
      if (b.y1 <= belowY + 0.5 && b.x1 > x0 && b.x0 < x1) P.FPDFPageObj_Transform(o, 1, 0, 0, 1, 0, dy);
    }
  }

  /**
   * 문단 글자를 바꾼다. 새 글자는 fallback 글꼴({name, bytes})로 쓴다.
   * 줄은 문단의 단 폭에 맞춰 나누고, 줄 수가 바뀌면 아래 내용을 올리거나 내린다.
   */
  editParagraph(i, para, newText, fallback) {
    const page = this._page(i), text = String(newText);
    // 원래 PDF 의 내장 글꼴은 일부 글자만 담겼거나(부분 글꼴) Type3 라 다시 쓰면 깨지기 쉽다 → 늘 앱의 한글 글꼴로 쓴다
    const font = this._loadFont(fallback.name, fallback.bytes);
    const size = para.size, color = para.color;
    const pageW = this.pageSize(i).width;
    let right = para.x1;
    for (const q of this.paragraphs(i)) if (Math.abs(q.x0 - para.x0) < 2 * para.size && q.x1 > right) right = q.x1;
    if (para.lines.length === 1) right = Math.max(right, pageW - Math.max(18, para.x0));
    right = Math.min(Math.max(right, para.x1), pageW - 18);
    const step = para.lineStep;
    const lines = text.trim() ? this.wrap(font, size, text, Math.max(size * 2, right - para.x0)) : [];
    const x = para.lines[0].objs[0].x, baseline = para.baseline;
    for (const o of para.objs) { P.FPDFPage_RemoveObject(page, o.obj); P.FPDFPageObj_Destroy(o.obj); }
    const made = [];
    lines.forEach((line, k) => {
      if (!line) return;
      const o = this._textObject(font, size, line, color);
      P.FPDFPageObj_Transform(o, 1, 0, 0, 1, x, baseline - k * step);
      P.FPDFPage_InsertObject(page, o); made.push(o);
    });
    this._shift(page, para.y0, para.x0, right, (para.lines.length - lines.length) * step, made);
    P.FPDFPage_GenerateContent(page);
    return { lines: lines.length };
  }

  save(flags = 0) {
    this._closePages();
    const chunks = [];
    const fn = M().addFunction((pThis, pData, size) => { chunks.push(M().HEAPU8.slice(pData, pData + size)); return 1; }, 'iiii');
    const fw = malloc(8);
    try {
      M().setValue(fw, 1, 'i32'); M().setValue(fw + 4, fn, 'i32');
      if (!P.FPDF_SaveAsCopy(this._doc, fw, flags)) throw new Error('PDF 를 저장하지 못했습니다');
    } finally { M().removeFunction(fn); free(fw); }
    const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
    let off = 0; for (const c of chunks) { out.set(c, off); off += c.length; }
    return out;
  }
  close() {
    this._closePages();
    if (this._doc) P.FPDF_CloseDocument(this._doc);
    this._buffers.forEach(free); this._buffers = []; this._doc = 0;
  }
}

/**
 * 암호가 걸린 PDF 를 연다. 맞는 암호면 암호를 푼 PDF 바이트를 돌려준다(보기·편집·저장이 모두 이 바이트로 동작).
 * 돌려주는 값: { bytes } 또는 { needPassword: true }(암호가 없거나 틀림).
 */
export async function unlockPdf(bytes, password) {
  if (!enginePromise) throw new Error('PDF 글자 엔진이 준비되지 않았습니다');
  await enginePromise;
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const ptr = copyIn(b);
  try {
    const doc = P.FPDF_LoadMemDocument(ptr, b.length, password || '');
    if (!doc) {
      const err = P.FPDF_GetLastError();
      if (err === 4) return { needPassword: true }; // FPDF_ERR_PASSWORD
      throw new Error('PDF 를 열 수 없습니다 (오류 ' + err + ')');
    }
    const d = new TextDoc(doc, []);
    try { return { bytes: d.save(3) }; } // 3 = FPDF_REMOVE_SECURITY: 암호·권한 제한을 뺀 사본
    finally { d.close(); }
  } finally { free(ptr); }
}
