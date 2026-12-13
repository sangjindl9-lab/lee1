/*
 * 이음과 문서 — PDF 보기(쪽 넘기기·확대·찾기·공유). 고치기는 없다.
 * 그리기: PDF.js (eum/lib/pdfjs, 처음 열 때 불러온다). 보이는 쪽만 그리고, 멀어진 쪽은 메모리에서 내린다.
 */
(function () {
  'use strict';
  const { native, toast, remember, el, b64ToBytes, progressBox, findBar } = window.EumShell;
  const DIR = 'eum/lib/pdfjs/';
  const S = { doc: null, uri: null, name: '', pages: [], zoom: 1, base: 0, texts: new Map(), hits: [] };
  let root, view, holder, titleEl, menu, loading, find, pageNo, watcher, hitBox;

  let lib = null;
  function loadLib() {
    return lib || (lib = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = DIR + 'pdf.min.js';
      s.onload = () => { pdfjsLib.GlobalWorkerOptions.workerSrc = DIR + 'pdf.worker.min.js'; resolve(); };
      s.onerror = () => reject(new Error(tr('PDF 엔진 불러오기 실패')));
      document.head.append(s);
    }));
  }

  // ── 쪽 그리기 ─────────────────────────────────────────────
  const cssWidth = () => S.base * S.zoom;
  function sizePage(p) {
    p.div.style.width = cssWidth() + 'px';
    p.div.style.height = (cssWidth() * p.h / p.w) + 'px';
  }
  function layout() {
    holder.style.width = cssWidth() + 'px';
    for (const p of S.pages) sizePage(p);
  }
  async function renderPage(i) {
    const p = S.pages[i], doc = S.doc;
    if (!p || !doc) return;
    const page = await doc.getPage(i + 1);
    if (S.doc !== doc) return;
    const vp1 = page.getViewport({ scale: 1 });
    if (p.w !== vp1.width || p.h !== vp1.height) { p.w = vp1.width; p.h = vp1.height; sizePage(p); }
    // 화면 밀도만큼 선명하게, 다만 너무 큰 그림(메모리)은 피한다
    let scale = cssWidth() / vp1.width * Math.min(window.devicePixelRatio || 1, 2.5);
    const area = vp1.width * vp1.height * scale * scale;
    if (area > 12e6) scale *= Math.sqrt(12e6 / area);
    if (p.canvas && Math.abs(p.scale - scale) < 0.01) return;
    if (p.task) { try { p.task.cancel(); } catch { /* 이미 끝남 */ } }
    const vp = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(vp.width); canvas.height = Math.ceil(vp.height);
    const task = p.task = page.render({ canvasContext: canvas.getContext('2d'), viewport: vp });
    try { await task.promise; } catch { return; } // 취소됨
    if (p.task !== task || !p.near) return;
    if (p.canvas) p.canvas.remove();
    p.canvas = canvas; p.scale = scale; p.task = null;
    p.div.prepend(canvas);
  }
  function release(p) {
    if (p.task) { try { p.task.cancel(); } catch { /* 이미 끝남 */ } p.task = null; }
    if (p.canvas) { p.canvas.width = 0; p.canvas.remove(); p.canvas = null; p.scale = 0; }
  }
  function refreshNear() {
    S.pages.forEach((p, i) => { if (p.near) renderPage(i).catch(() => {}); });
  }
  function currentPage() {
    const mid = view.scrollTop + view.clientHeight / 3;
    let lo = 0, hi = S.pages.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (S.pages[m].div.offsetTop <= mid) lo = m; else hi = m - 1; }
    return lo;
  }
  function showPageNo() { pageNo.textContent = S.pages.length ? `${currentPage() + 1} / ${S.pages.length}` : ''; }
  function goPage(i) {
    const p = S.pages[Math.max(0, Math.min(S.pages.length - 1, i))];
    if (p) view.scrollTop = p.div.offsetTop - 6;
  }
  function setZoom(z, cx, cy) {
    z = Math.max(0.5, Math.min(5, z));
    const k = z / S.zoom;
    if (k === 1) return;
    const x = (view.scrollLeft + cx) * k - cx, y = (view.scrollTop + cy) * k - cy;
    S.zoom = z;
    layout();
    view.scrollLeft = x; view.scrollTop = y;
    clearTimeout(setZoom.timer);
    setZoom.timer = setTimeout(refreshNear, 250); // 손을 떼면 그 배율로 다시 선명하게
  }

  // ── 찾기 ──────────────────────────────────────────────────
  async function textOf(i) {
    if (!S.texts.has(i)) {
      const page = await S.doc.getPage(i + 1);
      S.texts.set(i, (await page.getTextContent()).items.filter((it) => it.str));
    }
    return S.texts.get(i);
  }
  const finder = {
    async search(q) {
      const doc = S.doc, needle = q.toLowerCase();
      S.hits = [];
      for (let i = 0; i < S.pages.length && S.doc === doc; i++) {
        for (const it of await textOf(i)) if (it.str.toLowerCase().includes(needle)) S.hits.push({ page: i, it });
      }
      return S.hits.length;
    },
    async go(n) {
      const h = S.hits[n];
      if (!h) return;
      const p = S.pages[h.page];
      const page = await S.doc.getPage(h.page + 1);
      const vp = page.getViewport({ scale: 1 });
      const [x, y] = vp.convertToViewportPoint(h.it.transform[4], h.it.transform[5]);
      const hh = h.it.height || Math.abs(h.it.transform[3]) || 10;
      if (hitBox) hitBox.remove();
      hitBox = el('div', 'eum-pdf-hit');
      // 쪽 크기에 대한 비율로 두어, 확대해도 제자리에 있게 한다
      hitBox.style.left = (x / vp.width * 100) + '%';
      hitBox.style.top = ((y - hh) / vp.height * 100) + '%';
      hitBox.style.width = (h.it.width / vp.width * 100) + '%';
      hitBox.style.height = (hh * 1.25 / vp.height * 100) + '%';
      p.div.append(hitBox);
      view.scrollTop = p.div.offsetTop + (y - hh) / vp.height * p.div.offsetHeight - view.clientHeight / 3;
    },
    clear() { if (hitBox) hitBox.remove(); hitBox = null; S.hits = []; },
  };

  // ── 열기 ──────────────────────────────────────────────────
  async function open(uri, name) {
    close();
    root.hidden = false;
    root.classList.add('eum-loading');
    titleEl.textContent = name;
    try {
      await loading.set(5, tr('준비하는 중'));
      await loadLib();
      await loading.set(20, tr('파일을 읽는 중'));
      const r = await native.read({ uri });
      await loading.set(50, tr('문서를 여는 중'));
      const task = pdfjsLib.getDocument({ data: b64ToBytes(r.data), cMapUrl: DIR + 'cmaps/', cMapPacked: true, isEvalSupported: false });
      task.onPassword = (answer, reason) => {
        const pw = prompt(reason === 1 ? tr('암호가 걸린 PDF입니다.\n암호를 입력하세요.') : tr('암호가 맞지 않습니다.\n다시 입력하세요.'));
        if (pw == null) task.destroy(); else answer(pw);
      };
      const doc = await task.promise;
      await loading.set(80, tr('화면을 그리는 중'));
      const first = (await doc.getPage(1)).getViewport({ scale: 1 });
      Object.assign(S, { doc, uri, name, zoom: 1, base: Math.max(200, view.clientWidth - 12), texts: new Map(), hits: [] });
      watcher = new IntersectionObserver((entries) => {
        for (const e of entries) {
          const i = +e.target.dataset.i, p = S.pages[i];
          if (!p) continue;
          p.near = e.isIntersecting;
          if (p.near) renderPage(i).catch(() => {}); else release(p);
        }
      }, { root: view, rootMargin: '800px 0px' });
      S.pages = [];
      for (let i = 0; i < doc.numPages; i++) {
        const div = el('div', 'eum-pdf-page');
        div.dataset.i = i;
        // 쪽 크기는 그릴 때 정확히 맞춘다. 그 전에는 첫 쪽과 같다고 본다.
        S.pages.push({ div, w: first.width, h: first.height, canvas: null, scale: 0, task: null, near: false });
        holder.append(div);
      }
      layout();
      for (const p of S.pages) watcher.observe(p.div);
      view.scrollTo(0, 0);
      showPageNo();
      await loading.set(100, tr('완료'));
      remember(uri, name);
      return true;
    } catch (e) {
      close();
      toast(tr('PDF를 열지 못했습니다: ') + (e && e.message || e));
      return false;
    } finally {
      root.classList.remove('eum-loading');
    }
  }
  function close() {
    if (root) root.hidden = true;
    if (find && find.isOpen()) find.close();
    if (watcher) { watcher.disconnect(); watcher = null; }
    for (const p of S.pages) release(p);
    if (S.doc) { try { S.doc.destroy(); } catch { /* 이미 정리됨 */ } }
    Object.assign(S, { doc: null, pages: [], texts: new Map(), hits: [] });
    if (holder) holder.textContent = '';
  }
  async function share() {
    window.EumShell.shareSheet(S.uri, S.name);
  }
  function askPage() {
    const v = prompt(tr('이동할 쪽 번호 (1 ~ {n})', { n: S.pages.length }), String(currentPage() + 1));
    const n = parseInt(v, 10);
    if (n >= 1) goPage(n - 1);
  }

  function build() {
    root = el('div'); root.id = 'eum-pdf'; root.hidden = true;
    const bar = el('header', 'eum-sbar');
    const back = el('button', 'eum-ic', '‹'); back.title = tr('홈'); back.onclick = () => window.EumShell.showHome();
    titleEl = el('span', 'eum-stitle');
    const bFind = el('button', 'eum-txt', tr('찾기')); bFind.onclick = () => find.open();
    const more = el('button', 'eum-ic', '⋮'); more.title = tr('더보기'); more.onclick = () => { menu.hidden = !menu.hidden; };
    bar.append(back, titleEl, bFind, more);

    find = findBar(finder);
    view = el('div', 'eum-pdf-view');
    holder = el('div', 'eum-pdf-pages');
    view.append(holder);
    view.onscroll = showPageNo;
    let d0 = 0, z0 = 1;
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    view.addEventListener('touchstart', (e) => { if (e.touches.length === 2) { d0 = dist(e.touches); z0 = S.zoom; } }, { passive: true });
    view.addEventListener('touchmove', (e) => {
      if (e.touches.length !== 2 || !d0) return;
      e.preventDefault();
      const r = view.getBoundingClientRect();
      setZoom(z0 * dist(e.touches) / d0, (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left, (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top);
    }, { passive: false });
    view.addEventListener('touchend', (e) => { if (e.touches.length < 2) d0 = 0; }, { passive: true });

    pageNo = el('div', 'eum-pdf-no');
    loading = progressBox('eum-sheet-loading');
    menu = el('div', 'eum-pop'); menu.hidden = true;
    const pop = el('div', 'eum-menu-sheet');
    const items = [
      [tr('쪽 이동'), askPage],
      [tr('폭 맞춤'), () => setZoom(1, 0, 0)],
      [tr('크게 보기'), () => setZoom(S.zoom * 1.5, view.clientWidth / 2, view.clientHeight / 2)],
      [tr('작게 보기'), () => setZoom(S.zoom / 1.5, view.clientWidth / 2, view.clientHeight / 2)],
      [tr('공유'), share],
    ];
    for (const [label, fn] of items) {
      const b = el('button', null, label);
      b.onclick = () => { menu.hidden = true; fn(); };
      pop.append(b);
    }
    menu.append(pop);
    menu.onclick = (e) => { if (e.target === menu) menu.hidden = true; };

    root.append(bar, find.el, view, pageNo, loading, menu);
    document.body.append(root);
  }

  function back() {
    if (!S.doc || root.hidden) return false;
    if (!menu.hidden) { menu.hidden = true; return true; }
    if (find.isOpen()) { find.close(); return true; }
    return false;
  }

  build();
  window.EumPdf = { open, back, close, isOpen: () => !!S.doc, name: () => S.name, isDirty: () => false };
})();
