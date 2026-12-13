/*
 * 이음과 문서 — 텍스트(txt · md · log) 보기·고치기·저장, 그리고 구형 워드(doc) · 파워포인트(ppt)의 글자 보기.
 * 구형 doc · ppt 는 글자만 뽑아 보여 준다(표·그림·서식 없음, 고치기 없음). 파일 구조(OLE)는 SheetJS 의 CFB 로 푼다.
 */
(function () {
  'use strict';
  const { native, toast, remember, el, blobToB64, b64ToBytes, progressBox, findBar } = window.EumShell;
  // blocks: [{ title, text }] — 텍스트 파일은 한 덩어리, ppt 는 슬라이드마다 한 덩어리
  const S = { open: false, kind: 'txt', uri: null, name: '', blocks: [], dirty: false, edit: false, bom: false, eol: '\n', rev: 0, changedAt: 0, q: '', cur: -1 };
  let root, view, titleEl, modeBtn, menu, loading, find, note, area;

  let cfbLib = null;
  function loadCfb() {
    return cfbLib || (cfbLib = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'eum/lib/xlsx.full.min.js'; s.onload = resolve; s.onerror = () => reject(new Error(tr('구형 파일 엔진 불러오기 실패')));
      document.head.append(s);
    }));
  }

  // ── 글자 풀기 ─────────────────────────────────────────────
  /** 텍스트 파일: BOM → UTF-8 → 안 맞으면 한글 완성형(EUC-KR/CP949) */
  function decodeText(bytes) {
    if (bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) return { text: new TextDecoder('utf-8').decode(bytes.subarray(3)), bom: true };
    if (bytes[0] === 0xFF && bytes[1] === 0xFE) return { text: new TextDecoder('utf-16le').decode(bytes.subarray(2)) };
    if (bytes[0] === 0xFE && bytes[1] === 0xFF) return { text: new TextDecoder('utf-16be').decode(bytes.subarray(2)) };
    try { return { text: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }; } catch { /* UTF-8 아님 */ }
    return { text: new TextDecoder('euc-kr').decode(bytes) };
  }

  const stream = (cfb, name) => {
    const e = XLSX.CFB.find(cfb, name);
    return e && e.content ? (e.content instanceof Uint8Array ? e.content : Uint8Array.from(e.content)) : null;
  };
  const dv = (u8) => new DataView(u8.buffer, u8.byteOffset, u8.byteLength);

  /** 구형 워드(doc): 조각 표(piece table)를 따라 본문 글자를 모은다 */
  function docText(bytes) {
    const cfb = XLSX.CFB.read(bytes, { type: 'array' });
    const wd = stream(cfb, 'WordDocument');
    if (!wd || wd.length < 0x1AA) throw new Error(tr('워드 문서 구조를 찾지 못했습니다.'));
    const w = dv(wd), flags = w.getUint16(0x0A, true);
    if (flags & 0x0100) throw new Error(tr('암호가 걸린 문서는 열 수 없습니다.'));
    const table = stream(cfb, flags & 0x0200 ? '1Table' : '0Table');
    if (!table) throw new Error(tr('워드 문서 구조를 찾지 못했습니다.'));
    const ccpText = w.getInt32(0x4C, true), fcClx = w.getUint32(0x1A2, true), lcbClx = w.getUint32(0x1A6, true);
    const t = dv(table);
    let pos = fcClx;
    const end = fcClx + lcbClx;
    while (pos < end && table[pos] === 0x01) pos += 3 + t.getUint16(pos + 1, true); // 서식 묶음은 건너뛴다
    if (table[pos] !== 0x02) throw new Error(tr('워드 문서 구조를 읽지 못했습니다.'));
    const lcb = t.getUint32(pos + 1, true), plc = pos + 5, n = (lcb - 4) / 12;
    const latin = new TextDecoder('windows-1252'), wide = new TextDecoder('utf-16le');
    let out = '';
    for (let i = 0; i < n; i++) {
      const cp0 = t.getUint32(plc + i * 4, true), cp1 = t.getUint32(plc + (i + 1) * 4, true);
      if (cp0 >= ccpText) break; // 본문 뒤(각주·머리말 등)는 뺀다
      const fcRaw = t.getUint32(plc + (n + 1) * 4 + i * 8 + 2, true);
      const len = Math.min(cp1, ccpText) - cp0, fc = fcRaw & 0x3FFFFFFF;
      out += fcRaw & 0x40000000 ? latin.decode(wd.subarray(fc / 2, fc / 2 + len)) : wide.decode(wd.subarray(fc, fc + len * 2));
    }
    return out
      .replace(/\x13[^\x14\x15]*\x14/g, '').replace(/\x13[^\x15]*\x15/g, '').replace(/\x15/g, '') // 필드: 명령은 빼고 결과만
      .replace(/\x07\x07/g, '\x07\n').replace(/\x07/g, '\t') // 표: 칸 끝은 탭, 줄 끝(칸 끝이 두 번)은 줄바꿈
      .replace(/[\r\x0b\x0c]/g, '\n')         // 문단·줄·쪽 나눔
      .replace(/\x1e/g, '-').replace(/[\x00-\x08\x0e-\x1f]/g, '');
  }

  /** 구형 파워포인트(ppt): 슬라이드 순서대로 글자를 모은다 → [{ title, text }] */
  function pptBlocks(bytes) {
    const cfb = XLSX.CFB.read(bytes, { type: 'array' });
    const doc = stream(cfb, 'PowerPoint Document');
    if (!doc) throw new Error(tr('파워포인트 문서 구조를 찾지 못했습니다.'));
    const d = dv(doc);
    const head = (p) => ({ ver: d.getUint16(p, true) & 0xF, inst: d.getUint16(p, true) >> 4, type: d.getUint16(p + 2, true), len: d.getUint32(p + 4, true) });
    const wide = new TextDecoder('utf-16le');
    const clean = (s) => s.replace(/[\r\x0b]/g, '\n').replace(/[\x00-\x08\x0e-\x1f]/g, '').trim();
    const atomText = (h, p) => (h.type === 0x0FA0 ? wide.decode(doc.subarray(p + 8, p + 8 + h.len))
      : String.fromCharCode.apply(null, doc.subarray(p + 8, p + 8 + Math.min(h.len, 60000))));
    /** [from, to) 안의 모든 글자 조각을 차례로 */
    function texts(from, to, out) {
      for (let p = from; p + 8 <= to;) {
        const h = head(p);
        if (h.type === 0x0FA0 || h.type === 0x0FA8) { const s = clean(atomText(h, p)); if (s) out.push(s); }
        else if (h.ver === 0xF) texts(p + 8, Math.min(to, p + 8 + h.len), out);
        p += 8 + h.len;
      }
      return out;
    }
    // 저장 이력(편집 기록)을 따라가 "번호 → 파일 안 위치" 표를 만든다. 최신 기록이 우선.
    const where = new Map();
    const cu = stream(cfb, 'Current User');
    if (cu && cu.length >= 20) {
      let edit = dv(cu).getUint32(16, true);
      for (let guard = 0; edit && edit + 8 + 16 <= doc.length && guard < 1000; guard++) {
        if (head(edit).type !== 0x0FF5) break;
        const dir = d.getUint32(edit + 8 + 12, true), dh = head(dir);
        if (dh.type === 0x1772) {
          for (let p = dir + 8; p + 4 <= dir + 8 + dh.len;) {
            const v = d.getUint32(p, true), id = v & 0xFFFFF, cnt = v >>> 20;
            p += 4;
            for (let k = 0; k < cnt; k++, p += 4) if (!where.has(id + k)) where.set(id + k, d.getUint32(p, true));
          }
        }
        edit = d.getUint32(edit + 8 + 8, true);
      }
    }
    // 문서 묶음 → 슬라이드 목록(개요 글자 포함)
    const slides = [];
    for (let p = 0; p + 8 <= doc.length;) {
      const h = head(p);
      if (h.type === 0x03E8 && h.ver === 0xF) {
        for (let q = p + 8; q + 8 <= p + 8 + h.len;) {
          const g = head(q);
          if (g.type === 0x0FF0 && g.inst === 0) {
            let cur = null;
            for (let r = q + 8; r + 8 <= q + 8 + g.len;) {
              const a = head(r);
              if (a.type === 0x03F3) { cur = { ref: d.getUint32(r + 8, true), lines: [] }; slides.push(cur); }
              else if (cur && (a.type === 0x0FA0 || a.type === 0x0FA8)) { const s = clean(atomText(a, r)); if (s) cur.lines.push(s); }
              r += 8 + a.len;
            }
          }
          q += 8 + g.len;
        }
      }
      p += 8 + h.len;
    }
    const out = slides.map((s, i) => {
      const at = where.get(s.ref);
      if (at != null && at + 8 <= doc.length && head(at).type === 0x03EE) texts(at + 8, at + 8 + head(at).len, s.lines);
      return { title: tr('슬라이드 {n}', { n: i + 1 }), text: s.lines.join('\n') };
    });
    if (out.length) return out;
    const all = texts(0, doc.length, []); // 구조를 못 따라가면 있는 글자를 모두
    if (!all.length) throw new Error(tr('이 파일에서 글자를 찾지 못했습니다.'));
    return [{ title: '', text: all.join('\n') }];
  }

  // ── 그리기 ────────────────────────────────────────────────
  const editable = () => S.kind === 'txt';
  function render() {
    view.textContent = '';
    if (S.edit) {
      area = document.createElement('textarea');
      area.value = S.blocks[0].text;
      area.spellcheck = false;
      area.oninput = () => { S.blocks[0].text = area.value; setDirty(true); };
      view.append(area);
      return;
    }
    area = null;
    const needle = S.q.toLowerCase();
    let n = 0, curMark = null;
    for (const b of S.blocks) {
      if (b.title) view.append(el('h4', null, b.title));
      const pre = document.createElement('pre');
      if (!needle) pre.textContent = b.text;
      else {
        const low = b.text.toLowerCase();
        let at = 0;
        for (let i = low.indexOf(needle); i >= 0; i = low.indexOf(needle, at)) {
          pre.append(b.text.slice(at, i));
          const m = el('mark', n === S.cur ? 'cur' : null, b.text.slice(i, i + needle.length));
          if (n === S.cur) curMark = m;
          pre.append(m);
          at = i + needle.length; n++;
        }
        pre.append(b.text.slice(at));
      }
      view.append(pre);
    }
    if (curMark) curMark.scrollIntoView({ block: 'center' });
  }
  const countHits = (q) => {
    const needle = q.toLowerCase();
    let n = 0;
    for (const b of S.blocks) { const low = b.text.toLowerCase(); for (let i = low.indexOf(needle); i >= 0; i = low.indexOf(needle, i + needle.length)) n++; }
    return n;
  };
  const finder = {
    search(q) { if (S.edit) setEdit(false); S.q = q; S.cur = -1; const n = countHits(q); if (!n) render(); return n; },
    go(i) { S.cur = i; render(); },
    canReplace: editable,
    replace(i, q, to) {
      const b = S.blocks[0], low = b.text.toLowerCase(), needle = q.toLowerCase();
      let at = -1;
      for (let k = 0; k <= i; k++) { at = low.indexOf(needle, at < 0 ? 0 : at + needle.length); if (at < 0) return false; }
      b.text = b.text.slice(0, at) + to + b.text.slice(at + q.length);
      setDirty(true);
      return true;
    },
    replaceAll(q, to) {
      const b = S.blocks[0], n = countHits(q);
      if (!n) return 0;
      b.text = b.text.replace(new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), () => to);
      setDirty(true);
      return n;
    },
    clear() { S.q = ''; S.cur = -1; if (S.open && !S.edit) render(); },
  };

  // ── 열기·저장 ─────────────────────────────────────────────
  function setDirty(d) {
    S.dirty = d;
    if (d) { S.rev++; S.changedAt = Date.now(); }
    titleEl.textContent = (d ? '● ' : '') + S.name;
  }
  function setEdit(on) {
    if (on && find.isOpen()) find.close();
    S.edit = on;
    root.classList.toggle('eum-text-edit', on);
    modeBtn.textContent = on ? tr('완료') : tr('편집');
    render();
    if (on) area.focus();
  }
  const fileBytes = () => {
    const body = new TextEncoder().encode(S.blocks[0].text.replace(/\n/g, S.eol));
    if (!S.bom) return body;
    const out = new Uint8Array(body.length + 3);
    out.set([0xEF, 0xBB, 0xBF]); out.set(body, 3);
    return out;
  };

  async function open(uri, name, opts) {
    close();
    const ext = (name.split('.').pop() || '').toLowerCase();
    const kind = ext === 'doc' || ext === 'ppt' ? ext : 'txt';
    root.hidden = false;
    root.className = 'eum-loading' + (kind === 'txt' ? '' : ' eum-text-ro');
    titleEl.textContent = name;
    try {
      await loading.set(10, tr('파일을 읽는 중'));
      const bytes = opts && opts.bytes ? opts.bytes : b64ToBytes((await native.read({ uri })).data);
      await loading.set(50, tr('글자를 푸는 중'));
      let blocks, bom = false, eol = '\n';
      if (kind === 'txt') {
        const t = decodeText(bytes);
        bom = !!t.bom;
        if (t.text.includes('\r\n')) eol = '\r\n';
        blocks = [{ title: '', text: t.text.replace(/\r\n?/g, '\n') }];
      } else {
        await loadCfb();
        blocks = kind === 'doc' ? [{ title: '', text: docText(bytes) }] : pptBlocks(bytes);
      }
      Object.assign(S, { open: true, kind, uri, name, blocks, bom, eol, edit: false, q: '', cur: -1 });
      note.hidden = kind === 'txt';
      note.textContent = kind === 'txt' ? '' : tr('구형 {k} 파일은 글자만 보여 줍니다(표·그림·서식 제외). 고치려면 {k}x 로 저장한 파일을 열어 주세요.', { k: kind });
      modeBtn.textContent = tr('편집');
      setDirty(!!(opts && opts.bytes));
      render();
      view.scrollTo(0, 0);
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

  async function writeTo(uri, bytes) { await native.write({ uri, data: await blobToB64(new Blob([bytes])) }); }
  async function save() {
    try {
      await writeTo(S.uri, fileBytes());
      setDirty(false);
      toast(tr('저장했습니다.'));
    } catch (e) {
      toast(tr('원본 위치에는 저장할 수 없어 저장할 곳을 선택합니다.'));
      await saveAs();
    }
  }
  /** 텍스트 파일은 그대로, 구형 doc · ppt 는 뽑은 글자를 txt 로 */
  async function saveAs() {
    const isText = editable();
    const suggested = isText ? S.name : S.name.replace(/\.[^.]+$/, '') + '.txt';
    try {
      const r = await native.pickSave({ name: suggested, mime: 'text/plain' });
      if (!r || !r.uri) return;
      if (isText) {
        await writeTo(r.uri, fileBytes());
        S.uri = r.uri; S.name = r.name || suggested;
        remember(S.uri, S.name);
        setDirty(false);
      } else {
        const text = S.blocks.map((b) => (b.title ? `[${b.title}]\n` : '') + b.text).join('\n\n');
        await writeTo(r.uri, new TextEncoder().encode(text));
      }
      toast(tr('저장했습니다.'));
    } catch (e) { toast(tr('저장하지 못했습니다: ') + (e && e.message || e)); }
  }
  async function share() {
    if (S.dirty) { toast(tr('먼저 저장해 주세요.')); return; }
    window.EumShell.shareSheet(S.uri, S.name);
  }
  function close() {
    if (root) root.hidden = true;
    if (find && find.isOpen()) find.close();
    Object.assign(S, { open: false, blocks: [], dirty: false, edit: false, q: '', cur: -1 });
    if (view) view.textContent = '';
  }

  function build() {
    root = el('div'); root.id = 'eum-text'; root.hidden = true;
    const bar = el('header', 'eum-sbar');
    const back = el('button', 'eum-ic', '‹'); back.title = tr('홈'); back.onclick = () => window.EumShell.showHome();
    titleEl = el('span', 'eum-stitle');
    const bSave = el('button', 'eum-txt eum-tedit', tr('저장')); bSave.onclick = save;
    modeBtn = el('button', 'eum-txt eum-primary eum-tmode', tr('편집')); modeBtn.onclick = () => setEdit(!S.edit);
    const more = el('button', 'eum-ic', '⋮'); more.title = tr('더보기'); more.onclick = () => { menu.hidden = !menu.hidden; };
    bar.append(back, titleEl, bSave, modeBtn, more);

    find = findBar(finder);
    note = el('div', 'eum-text-note'); note.hidden = true;
    view = el('div', 'eum-text-view');
    loading = progressBox('eum-sheet-loading');
    menu = el('div', 'eum-pop'); menu.hidden = true;
    const pop = el('div', 'eum-menu-sheet');
    const bFind = el('button', null, tr('찾기 · 바꾸기')); bFind.onclick = () => { menu.hidden = true; find.open(); };
    const bAs = el('button', null, tr('다른 이름으로 저장')); bAs.onclick = () => { menu.hidden = true; saveAs(); };
    const bShare = el('button', null, tr('공유')); bShare.onclick = () => { menu.hidden = true; share(); };
    pop.append(bFind, bAs, bShare);
    menu.append(pop);
    menu.onclick = (e) => { if (e.target === menu) menu.hidden = true; };
    more.addEventListener('click', () => { bAs.textContent = editable() ? tr('다른 이름으로 저장') : tr('글자를 txt 로 저장'); });

    root.append(bar, find.el, note, view, loading, menu);
    document.body.append(root);
  }

  function back() {
    if (!S.open || root.hidden) return false;
    if (!menu.hidden) { menu.hidden = true; return true; }
    if (find.isOpen()) { find.close(); return true; }
    if (S.edit) { setEdit(false); return true; }
    return false;
  }

  build();
  window.EumText = {
    open, back, close,
    isOpen: () => S.open,
    name: () => S.name,
    isDirty: () => S.dirty,
    state: () => ({ rev: S.rev, changedAt: S.changedAt, uri: S.uri, name: S.name }),
    snapshot: async () => (editable() ? fileBytes() : null),
  };
})();
