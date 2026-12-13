/*
 * 이음과 문서 — 워드(docx) · 파워포인트(pptx) 보기와 고치기.
 * 보기: docx-preview / pptx-preview. 고치기: 원본 파일 안의 XML 에서 필요한 곳만 바꾼다 —
 * 글자, 글자 모양(굵게·기울임·밑줄·크기·색), 문단 추가·삭제, 슬라이드 복제·삭제, 찾기·바꾸기.
 * 손대지 않은 그림·표·레이아웃은 원본 그대로 저장된다. (라이브러리는 eum/lib, 처음 열 때 불러온다)
 */
(function () {
  'use strict';
  const { native, toast, remember, el, blobToB64, b64ToBytes, progressBox, ask, choose, findBar } = window.EumShell;
  const NS = {
    docx: { ns: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main', p: 'p', r: 'r', t: 't', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' },
    pptx: { ns: 'http://schemas.openxmlformats.org/drawingml/2006/main', p: 'p', r: 'r', t: 't', mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation' },
  };
  const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

  const S = { kind: null, zip: null, uri: null, name: '', dirty: false, edit: false, parts: new Map(), slides: [], undo: [], map: new Map(), zoom: 1, fit: 1, pv: null, hits: [], rev: 0, changedAt: 0 };
  let root, view, titleEl, modeBtn, menu, sheet, loading, find;

  // ── 라이브러리 ────────────────────────────────────────────
  const loaded = {};
  function lib(src) {
    return loaded[src] || (loaded[src] = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'eum/lib/' + src; s.onload = resolve; s.onerror = () => reject(new Error(src + tr(' 불러오기 실패')));
      document.head.append(s);
    }));
  }

  // ── 원본 XML 다루기 ───────────────────────────────────────
  async function part(path) {
    if (!S.parts.has(path)) {
      const f = S.zip.file(path);
      if (!f) throw new Error(tr('문서 구성 파일이 없습니다: ') + path);
      S.parts.set(path, new DOMParser().parseFromString(await f.async('string'), 'application/xml'));
    }
    return S.parts.get(path);
  }
  function putPart(path) {
    S.zip.file(path, XML_HEAD + new XMLSerializer().serializeToString(S.parts.get(path)).replace(/^<\?xml[^>]*\?>\s*/, ''));
  }
  const K = () => NS[S.kind];
  const paragraphs = (doc) => Array.from(doc.getElementsByTagNameNS(K().ns, K().p));
  const textNodes = (p) => Array.from(p.getElementsByTagNameNS(K().ns, K().t)).filter((t) => nearestPara(t) === p);
  function nearestPara(node) {
    for (let n = node.parentNode; n; n = n.parentNode) if (n.namespaceURI === K().ns && n.localName === K().p) return n;
    return null;
  }
  const paraText = (p) => textNodes(p).map((t) => t.textContent).join('');

  /** old → next 로 바꾸는 데 필요한 조각들 [{from, to, insert}] (old 기준 위치). 바뀌지 않은 글자는 건드리지 않는다. */
  function diffHunks(old, next) {
    let a = 0;
    while (a < old.length && a < next.length && old[a] === next[a]) a++;
    let b = 0;
    while (b < old.length - a && b < next.length - a && old[old.length - 1 - b] === next[next.length - 1 - b]) b++;
    const o = old.slice(a, old.length - b), n = next.slice(a, next.length - b);
    if (!o.length || !n.length || o.length * n.length > 4e6) return [{ from: a, to: a + o.length, insert: n }];
    // 가장 긴 공통 부분(LCS)으로 여러 군데 고친 것을 따로따로 찾는다.
    const W = n.length + 1, L = new Uint16Array((o.length + 1) * W);
    for (let i = o.length - 1; i >= 0; i--) for (let j = n.length - 1; j >= 0; j--) {
      L[i * W + j] = o[i] === n[j] ? L[(i + 1) * W + j + 1] + 1 : Math.max(L[(i + 1) * W + j], L[i * W + j + 1]);
    }
    const hunks = [];
    let i = 0, j = 0, cur = null;
    while (i < o.length || j < n.length) {
      if (i < o.length && j < n.length && o[i] === n[j]) { cur = null; i++; j++; continue; }
      if (!cur) { cur = { from: a + i, to: a + i, insert: '' }; hunks.push(cur); }
      if (j < n.length && (i === o.length || L[i * W + j + 1] >= L[(i + 1) * W + j])) cur.insert += n[j++];
      else { i++; cur.to = a + i; }
    }
    return hunks;
  }

  /** 문단 글자를 바꾼다. 바뀐 곳만 고치므로 나머지 글자의 모양(굵게·색 등)이 유지된다. */
  function setParaText(p, next) {
    const ts = textNodes(p);
    const old = ts.map((t) => t.textContent).join('');
    if (old === next) return false;
    if (!ts.length) ts.push(newRun(p));
    // 뒤에서부터 고쳐야 앞쪽 위치가 밀리지 않는다.
    for (const h of diffHunks(old, next).reverse()) replaceRange(ts, h.from, h.to, h.insert);
    return true;
  }
  /** 글자 조각들에서 [a, delEnd) 를 지우고 그 자리에 insert 를 넣는다. */
  function replaceRange(ts, a, delEnd, insert) {
    let pos = 0, placed = false;
    for (const t of ts) {
      const s = t.textContent, start = pos, end = pos + s.length;
      pos = end;
      const from = Math.max(a, start) - start, to = Math.min(delEnd, end) - start;
      // 넣을 자리: 바뀌는 구간이 시작되는 글자 조각(끝에 붙이는 경우는 마지막 조각)
      const here = !placed && a >= start && (a < end || t === ts[ts.length - 1]);
      if (!here && from >= to) continue;
      const cutFrom = here ? a - start : from, cutTo = Math.max(cutFrom, to);
      t.textContent = s.slice(0, cutFrom) + (here ? insert : '') + s.slice(cutTo);
      if (here) placed = true;
      t.setAttributeNS('http://www.w3.org/XML/1998/namespace', 'xml:space', 'preserve');
    }
  }
  /** 글자가 없는 빈 문단에 글자 조각을 만든다. */
  function newRun(p) {
    const d = p.ownerDocument, k = K();
    const prefix = p.prefix ? p.prefix + ':' : '';
    const r = d.createElementNS(k.ns, prefix + k.r), t = d.createElementNS(k.ns, prefix + k.t);
    r.append(t);
    // pptx 는 문단 끝 속성(endParaRPr) 앞에, docx 는 문단 끝에 둔다.
    const tail = S.kind === 'pptx' ? Array.from(p.childNodes).find((n) => n.localName === 'endParaRPr') : null;
    p.insertBefore(r, tail || null);
    return t;
  }

  // ── 그리기 ────────────────────────────────────────────────
  async function currentBytes() {
    return S.zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' });
  }

  async function render() {
    const top = view.scrollTop;
    const bytes = await currentBytes();
    const host = el('div', 'eum-office-doc');
    if (S.kind === 'docx') {
      await docx.renderAsync(new Blob([bytes]), host, null, {
        inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: true,
        renderHeaders: true, renderFooters: true, renderFootnotes: false, renderEndnotes: false,
      });
      view.replaceChildren(host);
      const sec = host.querySelector('section.docx');
      S.fit = sec ? Math.min(1, (view.clientWidth - 12) / sec.offsetWidth) : 1;
      mapDocx(host, await part('word/document.xml'));
    } else {
      view.replaceChildren(host);
      if (S.pv) { try { S.pv.destroy(); } catch { /* 이미 정리됨 */ } }
      const w = view.clientWidth - 12;
      S.pv = pptxPreview.init(host, { width: w, height: Math.round(w * 0.5625), mode: 'list' });
      await S.pv.preview(bytes);
      S.fit = 1;
    }
    applyZoom();
    view.scrollTop = top;
  }
  function applyZoom() {
    const doc = view.firstElementChild;
    if (doc) doc.style.zoom = S.fit * S.zoom;
  }

  /** 화면의 문단 ↔ 원본 문단 짝짓기. 글자가 똑같은 것만 짝지어, 확실한 문단만 고칠 수 있게 한다. */
  function mapDocx(host, doc) {
    S.map = new Map();
    const norm = (s) => s.replace(/\s+/g, '');
    const body = doc.getElementsByTagNameNS(K().ns, 'body')[0];
    const xml = paragraphs(body).map((p) => ({ p, text: norm(paraText(p)) }));
    let j = 0;
    for (const dom of host.querySelectorAll('article p')) {
      const text = norm(dom.textContent);
      for (let k = j; k < Math.min(j + 8, xml.length); k++) {
        if (xml[k].text !== text) continue;
        S.map.set(dom, xml[k].p);
        j = k + 1;
        break;
      }
    }
  }

  // ── 슬라이드 순서 (pptx) ──────────────────────────────────
  async function loadSlides() {
    const pres = await part('ppt/presentation.xml');
    const rels = await part('ppt/_rels/presentation.xml.rels');
    const target = {};
    for (const r of Array.from(rels.getElementsByTagName('Relationship'))) target[r.getAttribute('Id')] = r.getAttribute('Target');
    const RID = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
    S.slides = Array.from(pres.getElementsByTagNameNS('*', 'sldId'))
      .map((s) => target[s.getAttributeNS(RID, 'id')])
      .filter(Boolean)
      .map((t) => (t[0] === '/' ? t.slice(1) : 'ppt/' + t));
  }

  // ── 글자 모양 ─────────────────────────────────────────────
  const child = (node, name) => Array.from(node.children).find((n) => n.localName === name) || null;
  const runsOf = (p) => Array.from(p.getElementsByTagNameNS(K().ns, K().r)).filter((r) => nearestPara(r) === p);
  // 워드의 글자 속성은 정해진 순서로 놓여야 한다
  const W_ORDER = ['rStyle', 'rFonts', 'b', 'bCs', 'i', 'iCs', 'caps', 'smallCaps', 'strike', 'dstrike', 'outline', 'shadow', 'emboss', 'imprint', 'noProof', 'snapToGrid', 'vanish', 'webHidden', 'color', 'spacing', 'w', 'kern', 'position', 'sz', 'szCs', 'highlight', 'u', 'effect', 'bdr', 'shd', 'fitText', 'vertAlign', 'rtl', 'cs', 'em', 'lang', 'eastAsianLayout', 'specVanish', 'oMath'];
  const off = (v) => v === '0' || v === 'false' || v === 'none';

  /** 문단 첫 글자의 지금 모양 { b, i, u } */
  function readFmt(p) {
    const run = runsOf(p)[0], rPr = run && child(run, 'rPr');
    if (!rPr) return {};
    if (S.kind === 'pptx') return { b: rPr.getAttribute('b') === '1', i: rPr.getAttribute('i') === '1', u: !!rPr.getAttribute('u') && rPr.getAttribute('u') !== 'none' };
    const has = (name) => { const e = child(rPr, name); return !!e && !off(e.getAttributeNS(K().ns, 'val')); };
    return { b: has('b'), i: has('i'), u: has('u') };
  }
  /** 문단 전체 글자에 모양을 입힌다. f = { b?, i?, u?, size?(pt), color?('RRGGBB') } — 없는 항목은 그대로 둔다 */
  function applyFmt(p, f) {
    const runs = runsOf(p);
    if (!f || !Object.keys(f).length || !runs.length) return false;
    const d = p.ownerDocument, ns = K().ns, pre = p.prefix ? p.prefix + ':' : '';
    for (const run of runs) {
      let rPr = child(run, 'rPr');
      if (!rPr) { rPr = d.createElementNS(ns, pre + 'rPr'); run.insertBefore(rPr, run.firstChild); }
      if (S.kind === 'pptx') {
        if ('b' in f) rPr.setAttribute('b', f.b ? '1' : '0');
        if ('i' in f) rPr.setAttribute('i', f.i ? '1' : '0');
        if ('u' in f) rPr.setAttribute('u', f.u ? 'sng' : 'none');
        if (f.size) rPr.setAttribute('sz', String(Math.round(f.size * 100)));
        if (f.color) {
          for (const ch of Array.from(rPr.children)) if (/Fill$/.test(ch.localName)) ch.remove();
          const fill = d.createElementNS(ns, pre + 'solidFill'), clr = d.createElementNS(ns, pre + 'srgbClr');
          clr.setAttribute('val', f.color); fill.append(clr);
          const ln = child(rPr, 'ln'); // 순서: 선(ln) 다음에 채우기
          rPr.insertBefore(fill, ln ? ln.nextSibling : rPr.firstChild);
        }
      } else {
        const set = (name, val) => {
          for (const ch of Array.from(rPr.children)) if (ch.localName === name) ch.remove();
          const e = d.createElementNS(ns, pre + name);
          if (val != null) e.setAttributeNS(ns, pre + 'val', val);
          const at = W_ORDER.indexOf(name);
          rPr.insertBefore(e, Array.from(rPr.children).find((ch) => W_ORDER.indexOf(ch.localName) > at) || null);
        };
        if ('b' in f) { set('b', f.b ? null : '0'); set('bCs', f.b ? null : '0'); }
        if ('i' in f) { set('i', f.i ? null : '0'); set('iCs', f.i ? null : '0'); }
        if ('u' in f) set('u', f.u ? 'single' : 'none');
        if (f.size) { set('sz', String(Math.round(f.size * 2))); set('szCs', String(Math.round(f.size * 2))); }
        if (f.color) set('color', f.color);
      }
    }
    return true;
  }

  // ── 고치기 창 ─────────────────────────────────────────────
  const COLORS = [[tr('검정'), '000000'], [tr('빨강'), 'FF0000'], [tr('파랑'), '0000FF'], [tr('초록'), '008000'], [tr('주황'), 'FF8C00'], [tr('보라'), '7030A0'], [tr('회색'), '808080'], [tr('흰색'), 'FFFFFF']];
  /**
   * 문단들의 글자와 모양을 고치는 창. extra: [[이름, 할 일, 위험한가]…] 는 창 아래 단추(문단 추가·삭제 등).
   * → { texts, fmts } | { action } | null(취소)
   */
  function askTexts(title, paras, extra) {
    return new Promise((resolve) => {
      sheet.textContent = '';
      const card = el('div', 'eum-edit-card');
      const list = el('div', 'eum-edit-list');
      const fmts = paras.map(() => ({})), now = paras.map(readFmt);
      let cur = 0;
      const done = (v) => { sheet.hidden = true; resolve(v); };
      const bar = el('div', 'eum-fmt');
      const flips = [['b', tr('가'), 'font-weight:800'], ['i', tr('가'), 'font-style:italic'], ['u', tr('가'), 'text-decoration:underline']].map(([key, label, css]) => {
        const b = el('button', null, label); b.style.cssText = css;
        b.onclick = () => { fmts[cur][key] = !(key in fmts[cur] ? fmts[cur][key] : now[cur][key]); show(); };
        bar.append(b);
        return [key, b];
      });
      const bSize = el('button', null, tr('크기')), bColor = el('button', null, tr('글자색'));
      bSize.onclick = async () => {
        const v = await choose(tr('글자 크기'), [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 44, 54, 72].map((n) => [n + ' pt', n]));
        if (v) { fmts[cur].size = v; show(); }
      };
      bColor.onclick = async () => {
        const v = await choose(tr('글자색'), COLORS.map(([label, hex]) => [label, hex, `border-left:22px solid #${hex};margin:2px 0;`]));
        if (v) { fmts[cur].color = v; show(); }
      };
      bar.append(bSize, bColor);
      const areas = paras.map((p, i) => {
        const t = paraText(p), a = document.createElement('textarea');
        a.value = t; a.rows = Math.min(6, Math.max(1, Math.ceil(t.length / 22)));
        a.onfocus = () => { cur = i; show(); };
        list.append(a);
        return a;
      });
      function show() {
        const f = fmts[cur] || {}, n = now[cur] || {};
        for (const [key, b] of flips) b.classList.toggle('on', key in f ? f[key] : !!n[key]);
        bSize.textContent = f.size ? tr('크기 {n}', { n: f.size }) : tr('크기');
        bSize.classList.toggle('on', !!f.size);
        bColor.style.borderBottom = f.color ? `4px solid #${f.color}` : '';
        areas.forEach((a, i) => a.classList.toggle('cur', areas.length > 1 && i === cur));
      }
      const acts = el('div', 'eum-edit-acts');
      const cancel = el('button', null, tr('취소')), ok = el('button', 'eum-edit-ok', tr('확인'));
      cancel.onclick = () => done(null);
      // 한 문단은 한 줄이다. 줄바꿈을 넣으면 빈칸으로 바꾼다.
      ok.onclick = () => done({ texts: areas.map((a) => a.value.replace(/\r?\n/g, ' ')), fmts });
      acts.append(cancel, ok);
      card.append(el('h3', null, title));
      if (paras.length) card.append(bar, list); else card.append(el('p', null, tr('이 슬라이드에는 고칠 글자가 없습니다.')));
      if (extra && extra.length) {
        const row = el('div', 'eum-edit-extra');
        for (const [label, fn, danger] of extra) {
          const b = el('button', danger ? 'eum-danger' : null, label);
          b.onclick = () => done({ action: fn });
          row.append(b);
        }
        card.append(row);
      }
      card.append(acts);
      sheet.append(card);
      const t = document.getElementById('eum-toast');
      if (t) t.classList.remove('show');
      sheet.hidden = false;
      sheet.cancel = () => done(null);
      show();
      if (areas.length === 1) areas[0].focus();
    });
  }

  // ── 되돌리기: 바꾸기 전 파일 조각을 통째로 보관한다 ───────
  const relsOf = (path) => path.replace(/([^/]+)$/, '_rels/$1.rels');
  async function snap(paths) {
    const files = {};
    for (const path of paths) { const f = S.zip.file(path); files[path] = f ? await f.async('string') : null; }
    return { files };
  }
  async function changed(u) {
    S.undo.push(u);
    setDirty(true);
    await render();
  }
  async function undo() {
    const u = S.undo.pop();
    if (!u) { toast(tr('되돌릴 내용이 없습니다.')); return; }
    for (const [path, xml] of Object.entries(u.files)) {
      if (xml == null) S.zip.remove(path); else S.zip.file(path, xml);
      S.parts.delete(path);
    }
    if (S.kind === 'pptx') await loadSlides();
    setDirty(true);
    await render();
  }

  async function editParas(path, paras, title, extra) {
    const res = await askTexts(title, paras, extra);
    if (!res) return;
    if (res.action) { await res.action(); return; }
    const u = await snap([path]);
    let any = false;
    paras.forEach((p, i) => {
      if (setParaText(p, res.texts[i])) any = true;
      if (applyFmt(p, res.fmts[i])) any = true;
    });
    if (!any) return;
    putPart(path);
    await changed(u);
  }

  // ── 문단 추가·삭제 (docx) ─────────────────────────────────
  const DOC = 'word/document.xml';
  async function addParaAfter(p) {
    const u = await snap([DOC]);
    const d = p.ownerDocument, ns = K().ns, pre = p.prefix ? p.prefix + ':' : '';
    const np = d.createElementNS(ns, pre + 'p');
    const pPr = child(p, 'pPr');
    if (pPr) {
      const c = pPr.cloneNode(true);
      for (const sec of Array.from(c.getElementsByTagNameNS(ns, 'sectPr'))) sec.remove(); // 쪽 설정은 원래 문단에만
      np.append(c);
    }
    const r = d.createElementNS(ns, pre + 'r'), t = d.createElementNS(ns, pre + 't');
    const first = runsOf(p)[0], rPr = first && child(first, 'rPr');
    if (rPr) r.append(rPr.cloneNode(true));
    t.textContent = tr('새 문단');
    r.append(t); np.append(r);
    p.parentNode.insertBefore(np, p.nextSibling);
    putPart(DOC);
    await changed(u);
    toast(tr('아래에 「새 문단」을 넣었습니다. 눌러서 내용을 고치세요.'));
  }
  async function removePara(p) {
    const ns = K().ns;
    if (p.getElementsByTagNameNS(ns, 'sectPr').length) { toast(tr('쪽 설정이 들어 있는 문단은 지울 수 없습니다. 글자만 지워 주세요.')); return; }
    if (p.getElementsByTagNameNS(ns, 'drawing').length || p.getElementsByTagNameNS(ns, 'pict').length || p.getElementsByTagNameNS(ns, 'object').length) {
      toast(tr('그림·도형이 들어 있는 문단은 지울 수 없습니다.')); return;
    }
    const u = await snap([DOC]);
    const only = p.parentNode.localName === 'tc' && Array.from(p.parentNode.children).filter((n) => n.localName === 'p').length === 1;
    if (only) setParaText(p, ''); else p.remove(); // 표의 칸에는 문단이 하나는 있어야 한다
    putPart(DOC);
    await changed(u);
  }

  // ── 슬라이드 복제·삭제 (pptx) ─────────────────────────────
  const CT = '[Content_Types].xml', PRES = 'ppt/presentation.xml', PRELS = 'ppt/_rels/presentation.xml.rels';
  const P_NS = 'http://schemas.openxmlformats.org/presentationml/2006/main';
  const RID = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
  const PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
  /** 발표 순서 목록의 항목들 (S.slides 와 같은 순서) */
  async function slideIds() {
    const lst = (await part(PRES)).getElementsByTagNameNS(P_NS, 'sldIdLst')[0];
    return lst ? Array.from(lst.children).filter((n) => n.localName === 'sldId') : [];
  }
  const ridAttr = (node) => Array.from(node.attributes).find((a) => a.namespaceURI === RID);

  async function dupSlide(idx) {
    const path = S.slides[idx], ids = await slideIds(), cur = ids[idx];
    if (!path || !cur || ids.length !== S.slides.length) { toast(tr('이 파일은 슬라이드를 복제할 수 없는 구조입니다.')); return; }
    let n = 1;
    while (S.zip.file(`ppt/slides/slideEum${n}.xml`)) n++;
    const np = `ppt/slides/slideEum${n}.xml`;
    const u = await snap([np, relsOf(np), CT, PRES, PRELS]);
    S.zip.file(np, await S.zip.file(path).async('string'));
    const rf = S.zip.file(relsOf(path));
    // 슬라이드 노트는 원래 슬라이드 것이므로 물려받지 않는다
    if (rf) S.zip.file(relsOf(np), (await rf.async('string')).replace(/<Relationship\b[^>]*\/notesSlide"[^>]*\/>/g, ''));
    S.zip.file(CT, (await S.zip.file(CT).async('string')).replace('</Types>', `<Override PartName="/${np}" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/></Types>`));
    const rels = await part(PRELS);
    const used = new Set(Array.from(rels.getElementsByTagName('Relationship')).map((r) => r.getAttribute('Id')));
    let k = 1;
    while (used.has('rIdEum' + k)) k++;
    const rel = rels.createElementNS(PKG_REL, 'Relationship');
    rel.setAttribute('Id', 'rIdEum' + k);
    rel.setAttribute('Type', RID + '/slide');
    rel.setAttribute('Target', `slides/slideEum${n}.xml`);
    rels.documentElement.append(rel);
    putPart(PRELS);
    const node = cur.cloneNode(false);
    node.setAttribute('id', String(Math.max(255, ...ids.map((s) => +s.getAttribute('id') || 0)) + 1));
    node.setAttributeNS(RID, ridAttr(cur).name, 'rIdEum' + k);
    cur.after(node);
    putPart(PRES);
    await loadSlides();
    await changed(u);
    showSlide(idx + 1);
    toast(tr('슬라이드 {n} 을 복제해 바로 뒤에 넣었습니다.', { n: idx + 1 }));
  }

  async function deleteSlide(idx) {
    const path = S.slides[idx], ids = await slideIds(), cur = ids[idx];
    if (!path || !cur || ids.length !== S.slides.length) { toast(tr('이 파일은 슬라이드를 지울 수 없는 구조입니다.')); return; }
    if (ids.length <= 1) { toast(tr('마지막 남은 슬라이드는 지울 수 없습니다.')); return; }
    if (!(await ask(tr('슬라이드 {n} 을 지울까요?', { n: idx + 1 }), tr('지우기')))) return;
    const rf = S.zip.file(relsOf(path)), relXml = rf ? await rf.async('string') : '';
    // 이 슬라이드에만 딸린 노트도 함께 지운다
    const m = /<Relationship\b[^>]*\/notesSlide"[^>]*\/>/.exec(relXml), t = m && /Target="([^"]+)"/.exec(m[0]);
    const notes = t ? (t[1][0] === '/' ? t[1].slice(1) : 'ppt/' + t[1].replace(/^\.\.\//, '')) : null;
    const gone = [path, relsOf(path)].concat(notes ? [notes, relsOf(notes)] : []);
    const u = await snap(gone.concat([CT, PRES, PRELS]));
    const rid = ridAttr(cur).value, id = cur.getAttribute('id');
    const pres = await part(PRES);
    for (const s of Array.from(pres.getElementsByTagNameNS('*', 'sldId'))) if (s.getAttribute('id') === id) s.remove(); // 구역 목록의 같은 번호도
    putPart(PRES);
    const rels = await part(PRELS);
    for (const r of Array.from(rels.getElementsByTagName('Relationship'))) if (r.getAttribute('Id') === rid) r.remove();
    putPart(PRELS);
    let ct = await S.zip.file(CT).async('string');
    for (const g of gone) { S.zip.remove(g); S.parts.delete(g); ct = ct.replace(new RegExp(`<Override\\b[^>]*PartName="/${g.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}"[^>]*/>`), ''); }
    S.zip.file(CT, ct);
    await loadSlides();
    await changed(u);
  }
  const slideEls = () => Array.from(view.querySelectorAll('[class*="pptx-preview-slide-wrapper-"]'));
  const slideIndex = (node) => Number(/slide-wrapper-(\d+)/.exec(node.className)[1]);
  function showSlide(idx) {
    const node = slideEls().find((s) => slideIndex(s) === idx);
    if (node) node.scrollIntoView({ block: 'center' });
    return node;
  }

  async function onTap(e) {
    if (!S.edit) return;
    if (S.kind === 'docx') {
      const dom = e.target.closest('p');
      if (!dom) return;
      const p = S.map.get(dom);
      if (!p) { toast(tr('이 부분은 여기서 고칠 수 없습니다(머리말·글상자·쪽 나눔 문단 등).')); return; }
      await editParas(DOC, [p], tr('문단 고치기'), [[tr('아래에 문단 추가'), () => addParaAfter(p)], [tr('이 문단 삭제'), () => removePara(p), true]]);
    } else {
      const slide = e.target.closest('[class*="pptx-preview-slide-wrapper-"]');
      if (!slide) return;
      const idx = slideIndex(slide), path = S.slides[idx];
      if (!path) return;
      const paras = paragraphs(await part(path)).filter((p) => paraText(p) !== '');
      await editParas(path, paras, tr('슬라이드 {n} 고치기', { n: idx + 1 }), [[tr('슬라이드 복제'), () => dupSlide(idx)], [tr('슬라이드 삭제'), () => deleteSlide(idx), true]]);
    }
  }

  // ── 찾기·바꾸기 ───────────────────────────────────────────
  const escRe = (q, flags) => new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
  const clearHit = () => { for (const n of view.querySelectorAll('.eum-hit')) n.classList.remove('eum-hit'); };
  const finder = {
    async search(q) {
      const needle = q.toLowerCase();
      S.hits = [];
      const scan = async (path, idx) => {
        const doc = await part(path), scope = S.kind === 'docx' ? doc.getElementsByTagNameNS(K().ns, 'body')[0] : doc;
        for (const p of paragraphs(scope)) if (paraText(p).toLowerCase().includes(needle)) S.hits.push({ path, idx, p });
      };
      if (S.kind === 'docx') await scan(DOC, 0);
      else for (let i = 0; i < S.slides.length; i++) await scan(S.slides[i], i);
      return S.hits.length;
    },
    go(i) {
      const h = S.hits[i];
      if (!h) return;
      clearHit();
      let node;
      if (S.kind === 'docx') { for (const [dom, p] of S.map) if (p === h.p) { node = dom; break; } } else node = showSlide(h.idx);
      if (!node) { toast(tr('화면에 위치를 표시할 수 없는 곳입니다(글상자·쪽 나눔 문단 등).')); return; }
      node.classList.add('eum-hit');
      node.scrollIntoView({ block: 'center' });
    },
    canReplace: () => S.edit,
    async replace(i, q, to) {
      const h = S.hits[i];
      if (!h) return false;
      const u = await snap([h.path]);
      if (!setParaText(h.p, paraText(h.p).replace(escRe(q, 'i'), () => to))) return false;
      putPart(h.path);
      await changed(u);
      return true;
    },
    async replaceAll(q, to) {
      await finder.search(q);
      if (!S.hits.length) return 0;
      const paths = [...new Set(S.hits.map((h) => h.path))], u = await snap(paths), re = escRe(q, 'gi');
      let n = 0;
      for (const h of S.hits) { const t = paraText(h.p); n += (t.match(re) || []).length; setParaText(h.p, t.replace(re, () => to)); }
      for (const path of paths) putPart(path);
      await changed(u);
      return n;
    },
    clear() { S.hits = []; if (view) clearHit(); },
  };

  // ── 열기·저장 ─────────────────────────────────────────────
  function setDirty(d) {
    S.dirty = d;
    if (d) { S.rev++; S.changedAt = Date.now(); }
    titleEl.textContent = (d ? '● ' : '') + S.name;
  }
  function setEdit(on) {
    S.edit = on;
    root.classList.toggle('eum-office-edit', on);
    modeBtn.textContent = on ? tr('완료') : tr('편집');
    if (on) toast(S.kind === 'docx' ? tr('고칠 문단을 누르세요. 글자·모양을 고치고 문단을 넣거나 지울 수 있습니다.') : tr('고칠 슬라이드를 누르세요. 글자·모양을 고치고 슬라이드를 복제하거나 지울 수 있습니다.'));
  }

  async function open(uri, name, opts) {
    const kind = /\.pptx$/i.test(name) ? 'pptx' : 'docx';
    root.hidden = false;
    root.className = 'eum-loading eum-office-' + kind;
    titleEl.textContent = name;
    view.textContent = '';
    try {
      await loading.set(5, tr('준비하는 중'));
      await lib('jszip.min.js');
      await lib(kind === 'docx' ? 'docx-preview.min.js' : 'pptx-preview.umd.js');
      await loading.set(15, tr('파일을 읽는 중'));
      const bytes = opts && opts.bytes ? opts.bytes : b64ToBytes((await native.read({ uri })).data);
      await loading.set(40, tr('문서를 푸는 중'));
      const zip = await JSZip.loadAsync(bytes);
      Object.assign(S, { kind, zip, uri, name, parts: new Map(), undo: [], slides: [], zoom: 1, pv: null, hits: [] });
      if (kind === 'pptx') await loadSlides();
      setDirty(!!(opts && opts.bytes));
      S.edit = false; modeBtn.textContent = tr('편집');
      await loading.set(60, tr('화면을 그리는 중'));
      await render();
      await loading.set(100, tr('완료'));
      remember(uri, name);
      return true;
    } catch (e) {
      close();
      toast(tr('파일을 열지 못했습니다: ') + (e && e.message || e));
      return false;
    } finally {
      root.classList.remove('eum-loading');
    }
  }

  async function write(uri) {
    const blob = await S.zip.generateAsync({ type: 'blob', compression: 'DEFLATE' });
    await native.write({ uri, data: await blobToB64(blob) });
  }
  async function save() {
    try {
      await write(S.uri);
      setDirty(false);
      toast(tr('저장했습니다.'));
    } catch (e) {
      toast(tr('원본 위치에는 저장할 수 없어 저장할 곳을 선택합니다.'));
      await saveAs();
    }
  }
  async function saveAs() {
    try {
      const r = await native.pickSave({ name: S.name, mime: K().mime });
      if (!r || !r.uri) return;
      await write(r.uri);
      S.uri = r.uri;
      if (r.name && r.name.toLowerCase().endsWith('.' + S.kind)) S.name = r.name;
      remember(S.uri, S.name);
      setDirty(false);
      toast(tr('저장했습니다.'));
    } catch (e) { toast(tr('저장하지 못했습니다: ') + (e && e.message || e)); }
  }
  async function share() {
    if (S.dirty) { toast(tr('먼저 저장해 주세요.')); return; }
    window.EumShell.shareSheet(S.uri, S.name);
  }
  function close() {
    root.hidden = true;
    if (S.pv) { try { S.pv.destroy(); } catch { /* 이미 정리됨 */ } }
    if (find && find.isOpen()) find.close();
    Object.assign(S, { kind: null, zip: null, dirty: false, undo: [], parts: new Map(), pv: null, hits: [] });
    if (view) view.textContent = '';
  }

  // ── 화면 만들기 ───────────────────────────────────────────
  function build() {
    root = el('div'); root.id = 'eum-office'; root.hidden = true;
    const bar = el('header', 'eum-sbar');
    const back = el('button', 'eum-ic', '‹'); back.title = tr('홈'); back.onclick = () => window.EumShell.showHome();
    titleEl = el('span', 'eum-stitle');
    const bUndo = el('button', 'eum-ic eum-oedit', '↶'); bUndo.title = tr('되돌리기'); bUndo.onclick = undo;
    const bSave = el('button', 'eum-txt eum-oedit', tr('저장')); bSave.onclick = save;
    modeBtn = el('button', 'eum-txt eum-primary', tr('편집')); modeBtn.onclick = () => setEdit(!S.edit);
    const more = el('button', 'eum-ic', '⋮'); more.title = tr('더보기'); more.onclick = () => { menu.hidden = !menu.hidden; };
    bar.append(back, titleEl, bUndo, bSave, modeBtn, more);

    view = el('div', 'eum-office-view');
    view.onclick = (e) => { onTap(e).catch((err) => toast(String(err && err.message || err))); };
    let d0 = 0, z0 = 1;
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    view.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { d0 = dist(e.touches); z0 = S.zoom; } }, { passive: true });
    view.addEventListener('touchmove', (e) => {
      if (e.touches.length !== 2 || !d0) return;
      e.preventDefault();
      S.zoom = Math.max(0.5, Math.min(4, z0 * dist(e.touches) / d0));
      applyZoom();
    }, { passive: false });
    view.addEventListener('touchend', (e) => { if (e.touches.length < 2) d0 = 0; }, { passive: true });

    loading = progressBox('eum-sheet-loading');
    menu = el('div', 'eum-pop'); menu.hidden = true;
    const pop = el('div', 'eum-menu-sheet');
    for (const [label, fn] of [[tr('찾기 · 바꾸기'), () => find.open()], [tr('다른 이름으로 저장'), saveAs], [tr('PDF로 저장 · 인쇄'), () => window.EumShell.printView(root, view, S.name)], [tr('공유'), share]]) {
      const b = el('button', null, label);
      b.onclick = () => { menu.hidden = true; fn(); };
      pop.append(b);
    }
    menu.append(pop);
    menu.onclick = (e) => { if (e.target === menu) menu.hidden = true; };
    sheet = el('div', 'eum-edit-sheet'); sheet.hidden = true;

    find = findBar(finder);
    root.append(bar, find.el, view, loading, menu, sheet);
    document.body.append(root);
  }

  /** 뒤로 가기. 처리했으면 true */
  function back() {
    if (!S.zip || root.hidden) return false;
    if (!sheet.hidden) { sheet.cancel(); return true; }
    if (!menu.hidden) { menu.hidden = true; return true; }
    if (find.isOpen()) { find.close(); return true; }
    return false;
  }

  build();
  window.EumOffice = {
    open, back, close,
    isOpen: () => !!S.zip,
    name: () => S.name,
    isDirty: () => S.dirty,
    state: () => ({ rev: S.rev, changedAt: S.changedAt, uri: S.uri, name: S.name }),
    snapshot: async () => new Uint8Array(await currentBytes()),
  };
})();
