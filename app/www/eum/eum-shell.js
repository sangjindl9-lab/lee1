/*
 * 이음과 문서 앱 화면 — 편집기(rhwp-studio) 위에 얹는 모바일 껍데기.
 *  - 홈(문서 열기·새 문서·최근 문서), 상단 바(보기/편집 전환·저장·더보기)
 *  - 휴대폰 파일 열기/저장/인쇄/공유를 안드로이드 플러그인(EumFiles)으로 연결
 * 편집기보다 먼저 실행되어야 한다(파일 선택기를 바꿔 끼우기 때문).
 */
(function () {
  'use strict';

  // ── 안드로이드 연결 ─────────────────────────────────────────
  const cap = window.Capacitor;
  const isNative = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  // 테스트에서는 window.__eumNativeMock 으로 같은 모양의 가짜를 넣는다.
  const native = window.__eumNativeMock
    || (isNative ? new Proxy({}, { get: (_, m) => (o) => cap.nativePromise('EumFiles', m, o || {}) }) : null);

  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };

  function b64ToBytes(b64) {
    const bin = atob(b64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function blobToB64(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1] || '');
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  }
  const abort = () => new DOMException(tr('취소됨'), 'AbortError');

  // ── 최근 문서 ──────────────────────────────────────────────
  const RECENT_KEY = 'eum.recents';
  function recents() {
    try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; }
  }
  function saveRecents(list) {
    let n = 0; // 즐겨찾기는 20개 제한에 넣지 않는다
    try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.filter((r) => r.fav || n++ < 20))); } catch { /* 저장 공간 없음 */ }
  }
  function remember(uri, name, copy) {
    const old = recents().find((r) => r.uri === uri);
    saveRecents([{ uri, name, t: Date.now(), copy: copy || (old && old.copy), fav: (old && old.fav) || undefined }, ...recents().filter((r) => r.uri !== uri)]);
  }
  function toggleFav(uri) {
    saveRecents(recents().map((r) => (r.uri === uri ? { ...r, fav: r.fav ? undefined : true } : r)));
  }
  function forget(uri) {
    saveRecents(recents().filter((r) => r.uri !== uri));
  }

  // ── 파일 핸들: 편집기가 쓰는 File System Access 모양을 안드로이드 파일로 흉내 낸다 ──
  function makeHandle(uri, name) {
    return {
      kind: 'file',
      name,
      eumUri: uri,
      async getFile() {
        const r = await native.read({ uri });
        return new File([b64ToBytes(r.data)], name);
      },
      async createWritable() {
        let blob = null;
        return {
          async write(data) { blob = data; },
          async close() {
            await native.write({ uri, data: await blobToB64(blob) });
            remember(uri, name);
          },
        };
      },
      async isSameEntry(other) { return !!other && other.eumUri === uri; },
      async queryPermission() { return 'granted'; },
      async requestPermission() { return 'granted'; },
    };
  }

  let launchConsumer = null;
  let pendingLaunch = null;
  function openHandle(handle) {
    armed = true;
    const params = { files: [handle] };
    if (launchConsumer) launchConsumer(params); else pendingLaunch = params;
  }
  // ── 한글 외 문서(엑셀·워드·PPT) 화면 ──────────────────────
  let viewersLoaded;
  const viewersReady = new Promise((resolve) => { viewersLoaded = resolve; }); // 화면 코드가 실린 뒤
  const VIEWER_NAMES = ['EumSheet', 'EumOffice', 'EumPdf', 'EumText'];
  const viewers = () => VIEWER_NAMES.map((k) => window[k]).filter(Boolean);
  // 확장자 → 화면. 구형 xls 는 엑셀 화면이 xlsx 로 바꿔 열고, 구형 doc·ppt 는 글자만 뽑아 보여 준다.
  const ROUTE = {
    xlsx: 'EumSheet', xlsm: 'EumSheet', xls: 'EumSheet', csv: 'EumSheet',
    docx: 'EumOffice', pptx: 'EumOffice',
    pdf: 'EumPdf',
    txt: 'EumText', log: 'EumText', md: 'EumText', doc: 'EumText', ppt: 'EumText',
  };
  const openViewer = () => viewers().find((v) => v.isOpen());
  /** 다른 문서로 넘어가기 전에, 저장 안 한 엑셀·워드·PPT 가 있으면 물어본다. */
  function leaveViewer() {
    const v = openViewer();
    return !v || !v.isDirty() || confirm(tr('저장하지 않은 변경 내용이 있습니다. 버리고 계속할까요?'));
  }
  /** 엑셀·워드·PPT 면 해당 화면으로 보내고 true. 한글 문서면 false. */
  function routeOther(uri, name) {
    const ext = (name.split('.').pop() || '').toLowerCase();
    const key = ROUTE[ext];
    if (!key) return false;
    if (!leaveViewer()) return true;
    openIn(key, uri, name);
    return true;
  }
  function openIn(key, uri, name, opts) {
    return viewersReady.then(() => {
      for (const v of viewers()) if (v !== window[key]) v.close();
      if (!(opts && opts.bytes)) { draftRev = -1; drafts.clear(); }
      return window[key].open(uri, name, opts);
    }).then((ok) => { if (ok) hideHome(); return ok; });
  }

  // ── 자동 저장(임시 보관)·복구 ─────────────────────────────
  // 엑셀·워드·PPT·텍스트를 고치는 중 앱이 꺼져도 되살릴 수 있게, 바뀐 문서를 앱 안(IndexedDB)에 한 부 보관한다.
  // (한글 문서는 편집기에 들어 있는 자체 복구 기능이 맡는다.)
  const drafts = (() => {
    const db = () => new Promise((resolve) => {
      let rq;
      try { rq = indexedDB.open('eumDrafts', 1); } catch { resolve(null); return; }
      rq.onupgradeneeded = () => rq.result.createObjectStore('d');
      rq.onsuccess = () => resolve(rq.result);
      rq.onerror = () => resolve(null);
    });
    const tx = async (mode, fn) => {
      const d = await db();
      if (!d) return null;
      return new Promise((resolve) => {
        const t = d.transaction('d', mode), rq = fn(t.objectStore('d'));
        t.oncomplete = () => { d.close(); resolve(rq.result); };
        t.onabort = t.onerror = () => { d.close(); resolve(null); };
      });
    };
    let has = true; // 처음 한 번은 남은 것이 있는지 모르므로 지우기를 그대로 보낸다
    return {
      put: (rec) => { has = true; return tx('readwrite', (s) => s.put(rec, 'cur')); },
      get: () => tx('readonly', (s) => s.get('cur')),
      clear: () => { if (!has) return Promise.resolve(); has = false; return tx('readwrite', (s) => s.delete('cur')); },
    };
  })();
  let draftRev = -1, draftBusy = false;
  /** 바뀐 내용이 있으면 보관하고, 저장됐거나 닫혔으면 보관본을 지운다. force: 입력이 잠잠해지기를 기다리지 않는다 */
  async function draftTick(force) {
    if (draftBusy) return;
    const v = openViewer();
    if (!v || !v.isDirty() || !v.snapshot) { draftRev = -1; drafts.clear(); return; }
    const st = v.state();
    if (st.rev === draftRev || (!force && Date.now() - st.changedAt < 4000)) return;
    draftBusy = true;
    try {
      const data = await v.snapshot();
      if (data && openViewer() === v && v.isDirty()) {
        await drafts.put({ viewer: VIEWER_NAMES.find((k) => window[k] === v), uri: st.uri, name: st.name, data, t: Date.now() });
        draftRev = st.rev;
      }
    } catch { /* 보관 실패는 편집을 막지 않는다 */ }
    draftBusy = false;
  }
  /** 앱을 켰을 때 남아 있는 보관본을 되살릴지 묻는다. 되살렸으면 true */
  async function recoverDraft() {
    draftBusy = true; // 묻는 동안에는 보관본을 건드리지 않는다
    try {
      const d = await drafts.get();
      if (!d || !d.data || !window[d.viewer]) return false;
      if (await ask(tr('저장하지 않고 닫힌 문서가 있습니다.\n\n「{name}」 ({date})\n\n고치던 내용을 되살릴까요?', { name: d.name, date: fmtDate(d.t) }), tr('되살리기'))) {
        return !!(await openIn(d.viewer, d.uri, d.name, { bytes: d.data }));
      }
      return false;
    } finally { draftBusy = false; }
  }
  async function openUri(uri, name, copy) {
    // 다른 앱이 잠시 열어 준 파일은 앱을 다시 켜면 접근 권한이 사라진다 → 앱 안에 둔 복사본을 열고, 그것도 없으면 다시 고르게 한다.
    if (typeof native.canRead === 'function' && !(await native.canRead({ uri })).ok) {
      const saved = recents().find((r) => r.uri === uri);
      if (saved && saved.copy && (await native.canRead({ uri: saved.copy })).ok) {
        toast(tr('원본에 접근할 수 없어 앱 안에 보관한 복사본을 엽니다.'));
        forget(uri);
        return openUri(saved.copy, name);
      }
      forget(uri);
      renderHome();
      if (await ask(tr('「{name}」에 지금은 접근할 수 없습니다.\n다른 앱에서 잠시 열어 준 파일은 앱을 다시 켜면 권한이 사라집니다.\n\n파일을 다시 선택할까요?', { name }), tr('파일 선택'))) pickAndOpen();
      return;
    }
    if (copy) remember(uri, name, copy);
    if (routeOther(uri, name)) return;
    if (!leaveViewer()) return;
    remember(uri, name);
    openHandle(makeHandle(uri, name));
  }

  if (native) {
    window.showOpenFilePicker = async () => {
      const r = await native.pickOpen();
      if (!r || !r.uri) throw abort();
      if (routeOther(r.uri, r.name) || !leaveViewer()) throw abort();
      remember(r.uri, r.name);
      return [makeHandle(r.uri, r.name)];
    };
    window.showSaveFilePicker = async (opts) => {
      const suggested = (opts && opts.suggestedName) || tr('문서.hwp');
      const r = await native.pickSave({ name: suggested });
      if (!r || !r.uri) throw abort();
      const ext = suggested.slice(suggested.lastIndexOf('.')).toLowerCase();
      // 안드로이드가 확장자를 떼어 버린 이름을 돌려주면 편집기 검증에 걸리므로 원래 이름을 쓴다.
      const name = r.name && r.name.toLowerCase().endsWith(ext) ? r.name : suggested;
      return makeHandle(r.uri, name);
    };
    // 다른 앱에서 넘어온 파일·최근 문서를 편집기의 "파일로 실행" 통로에 넣는다.
    Object.defineProperty(window, 'launchQueue', {
      configurable: true,
      value: {
        setConsumer(fn) {
          launchConsumer = fn;
          if (pendingLaunch) { fn(pendingLaunch); pendingLaunch = null; }
        },
      },
    });
    window.addEventListener('eumLaunch', (e) => {
      const f = typeof e.detail === 'string' ? JSON.parse(e.detail) : (e.detail || e);
      if (f && f.uri) openUri(f.uri, f.name, f.copy);
    });
    native.getLaunch().then(async (f) => {
      await viewersReady;
      if (!(await recoverDraft()) && f && f.uri) openUri(f.uri, f.name, f.copy);
    }).catch(() => {});

    // 웹뷰에서는 <a download> 가 동작하지 않는다 → 저장 위치를 물어 직접 쓴다(HTML 내보내기 등).
    const anchorClick = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (!this.download || !this.href.startsWith('blob:')) return anchorClick.call(this);
      const name = this.download;
      fetch(this.href).then((r) => r.blob()).then(async (blob) => {
        const r = await native.pickSave({ name });
        if (!r || !r.uri) return;
        await native.write({ uri: r.uri, data: await blobToB64(blob) });
        toast(tr('저장했습니다: ') + (r.name || name));
      }).catch((err) => toast(tr('저장하지 못했습니다: ') + (err && err.message || err)));
    };
  }

  // ── 편집기 접근 ────────────────────────────────────────────
  const studio = () => window.rhwpStudio && window.rhwpStudio.automation;
  function run(id) {
    const a = studio();
    if (!a) return;
    try { return a.execute(id, {}, { allowDialog: true }); } catch (e) { toast(String(e && e.message || e)); }
  }
  const ctx = () => (studio() ? studio().getContext() : {});
  const fileName = () => (window.__wasm && window.__wasm.fileName) || tr('문서');
  const isDirty = () => !!(window.__documentState && window.__documentState.isDirty());

  // ── 상태 ──────────────────────────────────────────────────
  let mode = 'view';       // 'view' | 'edit'
  let docOpened = false;   // 홈에서 문서를 열거나 새로 만든 적이 있는가
  let wantEditOnLoad = false;
  let armed = false;       // 사용자가 문서를 열거나 만들라고 한 뒤인가

  function toast(msg) {
    let t = $('eum-toast');
    if (!t) { t = el('div'); t.id = 'eum-toast'; document.body.appendChild(t); }
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  /** 불러오기 진행률 상자: box.set(퍼센트, 설명) — 화면이 실제로 갱신되도록 한 프레임 기다린다 */
  function progressBox(className) {
    const box = el('div', className);
    const bar = el('div', 'eum-prog'); const fill = el('b'); bar.append(fill);
    const label = el('span', null, '');
    box.append(bar, label);
    box.set = async (pct, text) => {
      fill.style.width = Math.max(0, Math.min(100, pct)) + '%';
      label.textContent = `${text} ${Math.round(pct)}%`;
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    };
    return box;
  }

  function setMode(next) {
    mode = next;
    document.documentElement.classList.toggle('eum-view', mode === 'view');
    document.documentElement.classList.toggle('eum-edit', mode === 'edit');
    // 보기 모드 = 편집기의 "양식 모드"(본문 수정 불가). 실수로 문서가 바뀌지 않게 한다.
    if (ctx().hasDocument && !!ctx().isFormMode !== (mode === 'view')) run('view:form-mode');
    const ae = document.activeElement;
    if (ae && ae.tagName === 'TEXTAREA') {
      if (mode === 'view') { ae.setAttribute('inputmode', 'none'); ae.blur(); } else ae.removeAttribute('inputmode');
    }
    const b = $('eum-mode');
    if (b) b.textContent = mode === 'view' ? tr('편집') : tr('완료');
    window.dispatchEvent(new Event('resize'));
  }

  function refreshBar() {
    const t = $('eum-title');
    if (t) t.textContent = (isDirty() ? '● ' : '') + fileName();
  }

  // ── 홈 화면 ───────────────────────────────────────────────
  function fmtDate(ms) {
    const d = new Date(ms);
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }

  // 홈 검색·종류 거르기
  const KINDS = { 한글: ['hwp', 'hwpx'], 엑셀: ['xlsx', 'xlsm', 'xls', 'csv'], 워드: ['docx', 'doc'], PPT: ['pptx', 'ppt'], PDF: ['pdf'] };
  let homeQuery = '';
  let homeKind = '';

  function renderHome() {
    const list = $('eum-recents');
    list.textContent = '';
    const other = openViewer();
    if (docOpened || other) {
      const cur = el('button', 'eum-row eum-current');
      cur.append(el('span', 'eum-ext', tr('열림')), el('span', 'eum-row-main', other ? other.name() : fileName()), el('span', 'eum-row-sub', tr('열어 둔 문서로 돌아가기')));
      cur.onclick = hideHome;
      list.append(cur);
    }
    const all = recents();
    const q = homeQuery.trim().toLowerCase();
    const items = all.filter((r) => {
      const ext = (r.name.split('.').pop() || '').toLowerCase();
      return (!homeKind || KINDS[homeKind].includes(ext)) && (!q || r.name.toLowerCase().includes(q));
    }).sort((a, b) => !!b.fav - !!a.fav); // 즐겨찾기를 위로(같은 묶음 안에서는 최근 순 그대로)
    if (all.length && !items.length) {
      list.append(el('p', 'eum-empty', tr('찾는 문서가 없습니다.')));
      return;
    }
    if (!items.length) {
      list.append(el('p', 'eum-empty', native
        ? tr('최근에 연 문서가 없습니다.\n「문서 열기」로 한글 · 엑셀 · 워드 · PPT · PDF · 텍스트 파일을 선택하세요.')
        : tr('「문서 열기」로 hwp · hwpx 파일을 선택하세요.')));
      return;
    }
    for (const r of items) {
      const row = el('div', 'eum-row');
      const ext = (r.name.split('.').pop() || '').toLowerCase();
      const open = el('button', 'eum-row-open');
      open.append(el('span', 'eum-ext eum-ext-' + ext, ext.toUpperCase()), el('span', 'eum-row-main', r.name), el('span', 'eum-row-sub' + (r.fav ? ' eum-fav' : ''), (r.fav ? tr('★ 즐겨찾기 · ') : '') + fmtDate(r.t)));
      // 길게 누르면 외부 공유 창. 길게 누른 뒤 손을 떼며 생기는 누름(click)은 열기로 치지 않는다.
      let hold = 0, held = false;
      const drop = () => clearTimeout(hold);
      open.onpointerdown = () => { held = false; hold = setTimeout(() => { held = true; shareSheet(r.uri, r.name, r.copy, [
        [r.fav ? tr('즐겨찾기 해제') : tr('즐겨찾기에 추가'), () => { toggleFav(r.uri); renderHome(); }],
        [tr('목록에서 지우기'), () => { forget(r.uri); renderHome(); }],
      ]); }, 550); };
      open.onpointerup = open.onpointerleave = open.onpointercancel = drop;
      open.oncontextmenu = (e) => e.preventDefault();
      open.onclick = () => { if (held) { held = false; return; } wantEditOnLoad = false; openUri(r.uri, r.name); };
      const del = el('button', 'eum-row-del', '✕');
      del.title = tr('목록에서 지우기');
      del.onclick = () => { forget(r.uri); renderHome(); };
      row.append(open, del);
      list.append(row);
    }
  }
  // ── 홈 배너(자체 광고): 통합 광고 서버에서 받아 상단·하단 자리에 표시. 켜진 배너가 없으면 자리 숨김 ──
  const ADS_BASE = 'https://ads-production-a599.up.railway.app';
  let bannersLoadedAt = 0;
  async function loadBanners() {
    if (Date.now() - bannersLoadedAt < 10 * 60 * 1000) return;
    let list;
    try {
      const r = await fetch(ADS_BASE + '/api/banners?app=eum-docs', { cache: 'no-store' });
      if (!r.ok) return;
      list = await r.json();
    } catch (e) { return; }
    if (!Array.isArray(list)) return;
    bannersLoadedAt = Date.now(); // 실패하면 다음 홈 진입 때 다시 받는다
    for (const slot of ['top', 'bottom']) {
      const box = $('eum-ad-' + slot);
      const b = list.find((x) => x && typeof x === 'object' && x.slot === slot);
      box.textContent = '';
      box.hidden = !(b && b.image);
      if (box.hidden) continue;
      const img = el('img'); img.alt = b.title || tr('광고');
      img.src = /^https?:/.test(b.image) ? b.image : ADS_BASE + b.image;
      img.onerror = () => { box.hidden = true; };
      img.onload = () => { fetch(ADS_BASE + '/api/banners/' + b.id + '/imp', { method: 'POST' }).catch(() => {}); };
      if (b.link) {
        const a = el('a'); a.href = b.link; a.target = '_blank'; a.rel = 'noopener';
        a.onclick = () => { fetch(ADS_BASE + '/api/banners/' + b.id + '/click', { method: 'POST' }).catch(() => {}); };
        a.append(img); box.append(a);
      } else box.append(img);
    }
  }

  /** 홈이 떠 있는 동안에는 편집기의 숨은 입력 칸이 초점을 잡지 못하게 한다(iOS 에서 자판이 저절로 올라온다) */
  function dropFocus() {
    const a = document.activeElement;
    if (a && a !== document.body && a.blur && !a.closest('#eum-home, #eum-ask')) a.blur();
  }
  function showHome() { renderHome(); loadBanners(); $('eum-home').hidden = false; dropFocus(); }
  function hideHome() { $('eum-home').hidden = true; refreshBar(); }

  // ── 더보기 메뉴 ───────────────────────────────────────────
  function closeMenu() { $('eum-menu').hidden = true; }
  /** 외부 공유 창: 카카오톡으로 바로 보내기 / 다른 앱 고르기. 아이폰은 카카오톡을 바로 지정할 수 없어 시스템 공유 창을 연다. */
  async function sendOut(uri, name, copy, app) {
    try { await native.share({ uri, name, app }); } catch (e) {
      if (!copy) { toast(String(e && e.message || e)); return; }
      try { await native.share({ uri: copy, name, app }); } catch (e2) { toast(String(e2 && e2.message || e2)); }
    }
  }
  /** 아래에서 올라오는 고르는 창. buttons: [[이름, 할 일, class]…] — 맨 아래에 「취소」가 붙는다 */
  function pickSheet(title, buttons) {
    const pop = el('div', 'eum-pop eum-share');
    const card = el('div', 'eum-share-card');
    const close = () => pop.remove();
    card.append(el('p', 'eum-share-name', title));
    for (const [label, fn, cls] of [...buttons, [tr('취소'), null, 'eum-share-cancel']]) {
      const b = el('button', cls || '', label);
      b.onclick = () => { close(); if (fn) fn(); };
      card.append(b);
    }
    pop.append(card);
    pop.onclick = (e) => { if (e.target === pop) close(); };
    document.body.append(pop);
  }
  /** extra: [[이름, 할 일]…] 공유 말고 더 보여 줄 단추(즐겨찾기 등) */
  function shareSheet(uri, name, copy, extra) {
    if (!native || !uri) return;
    const cap = window.Capacitor;
    const ios = cap && cap.getPlatform && cap.getPlatform() === 'ios';
    if (ios && !extra) { sendOut(uri, name, copy); return; }
    pickSheet(name, [
      ...(ios ? [[tr('공유'), () => sendOut(uri, name, copy)]] : [
        [tr('카카오톡으로 보내기'), () => sendOut(uri, name, copy, 'kakao'), 'eum-share-kakao'],
        [tr('다른 앱으로 공유'), () => sendOut(uri, name, copy, '')],
      ]),
      ...(extra || []),
    ]);
  }
  async function share() {
    const h = window.__wasm && window.__wasm.currentFileHandle;
    if (!native || !h || !h.eumUri || isDirty()) { toast(tr('먼저 문서를 저장해 주세요.')); return; }
    shareSheet(h.eumUri, h.name);
  }
  const MENU = [
    [tr('다른 이름으로 저장'), () => run('file:save-as')],
    [tr('PDF로 저장 · 인쇄'), () => run('file:print-to-pdf')],
    [tr('공유'), share],
    [tr('찾기'), () => run('edit:find')],
    [tr('폭 맞춤'), () => run('view:zoom-fit-width')],
    [tr('쪽 맞춤'), () => run('view:zoom-fit-page')],
    [tr('편집 용지'), () => run('file:page-setup')],
    [tr('프로그램 정보'), () => { $('eum-about').hidden = false; }],
  ];

  // ── 인쇄: 편집기가 숨은 iframe 에 만든 인쇄용 쪽들을 본 화면으로 옮겨 안드로이드 인쇄 창에 넘긴다 ──
  function hookPrintFrame(frame) {
    frame.addEventListener('load', () => {
      try { frame.contentWindow.print = () => nativePrint(frame.contentDocument); } catch { /* 접근 불가 */ }
    });
  }
  async function nativePrint(doc) {
    let root = $('eum-print-root');
    if (root) root.remove();
    root = el('div');
    root.id = 'eum-print-root';
    for (const s of doc.querySelectorAll('style')) root.append(s.cloneNode(true));
    for (const n of doc.body.children) root.append(document.importNode(n, true));
    document.body.append(root);
    try {
      await native.print({ name: fileName().replace(/\.(hwp|hwpx|hml)$/i, '') });
    } catch (e) {
      toast(tr('인쇄 창을 열지 못했습니다: ') + (e && e.message || e));
    }
    // 인쇄 창이 내용을 읽어 갈 시간을 준 뒤, 앱으로 돌아오면 치운다.
    const cleanup = () => { if (!document.hidden) { root.remove(); document.removeEventListener('visibilitychange', cleanup); } };
    setTimeout(() => document.addEventListener('visibilitychange', cleanup), 1500);
  }

  /** 보기 화면(rootEl) 가운데 문서 부분(keepEl)만 인쇄 창에 넘긴다 — 인쇄 창에서 「PDF로 저장」을 고를 수 있다 */
  async function printView(rootEl, keepEl, name) {
    const marks = [[document.body, 'eum-print-view'], [rootEl, 'eum-printing'], [keepEl, 'eum-print-keep']];
    for (const [n, c] of marks) n.classList.add(c);
    try { await native.print({ name: name.replace(/\.[^.]+$/, '') }); } catch (e) { toast(tr('인쇄 창을 열지 못했습니다: ') + (e && e.message || e)); }
    const cleanup = () => { if (!document.hidden) { for (const [n, c] of marks) n.classList.remove(c); document.removeEventListener('visibilitychange', cleanup); } };
    setTimeout(() => document.addEventListener('visibilitychange', cleanup), 1500);
  }

  // ── 새 엑셀·워드 문서: 빈 파일을 만들어 저장할 곳을 고르게 한 뒤 연다 ──
  const BLANK = {
    xlsx: {
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      parts: {
        '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>',
        '_rels/.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
        'xl/workbook.xml': '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>',
        'xl/_rels/workbook.xml.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
        'xl/worksheets/sheet1.xml': '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>',
        'xl/styles.xml': '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="맑은 고딕"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs></styleSheet>',
      },
    },
    docx: {
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      parts: {
        '[Content_Types].xml': '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
        '_rels/.rels': '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
        'word/document.xml': '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>' + tr('여기를 눌러 내용을 입력하세요') + '</w:t></w:r></w:p><w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>',
      },
    },
  };
  async function newOffice(kind) {
    if (!native) { toast(tr('휴대폰 앱에서만 만들 수 있습니다.')); return; }
    if (!leaveViewer()) return;
    try {
      if (!window.JSZip) {
        await new Promise((resolve, reject) => { const js = el('script'); js.src = 'eum/lib/jszip.min.js'; js.onload = resolve; js.onerror = () => reject(new Error(tr('준비하지 못했습니다'))); document.head.append(js); });
      }
      const zip = new window.JSZip();
      for (const [path, xml] of Object.entries(BLANK[kind].parts)) zip.file(path, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + xml);
      const blob = await zip.generateAsync({ type: 'blob' });
      const suggested = tr('새 문서.') + kind;
      const r = await native.pickSave({ name: suggested, mime: BLANK[kind].mime });
      if (!r || !r.uri) return;
      await native.write({ uri: r.uri, data: await blobToB64(blob) });
      openUri(r.uri, r.name && r.name.toLowerCase().endsWith('.' + kind) ? r.name : suggested);
    } catch (e) { toast(tr('새 문서를 만들지 못했습니다: ') + (e && e.message || e)); }
  }

  // ── 밝은 화면 / 어두운 화면 ────────────────────────────────
  function setTheme(mode) {
    const root = document.documentElement;
    try {
      localStorage.setItem('eum.theme', mode);
      const st = JSON.parse(localStorage.getItem('rhwp-settings') || '{}');
      st.theme = { skin: 'default', skinChosen: false, ...(st.theme || {}), mode };
      localStorage.setItem('rhwp-settings', JSON.stringify(st));
    } catch { /* 저장 못 해도 이번 실행에는 적용 */ }
    root.dataset.eumTheme = mode;
    root.dataset.themeMode = mode;
    root.dataset.themeEffective = mode;
    root.style.colorScheme = 'only ' + mode;
  }

  // ── 두 손가락 확대/축소 ───────────────────────────────────
  function installPinch(container) {
    let d0 = 0, z0 = 1, raf = 0, want = 0;
    const dist = (t) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const vm = () => window.__canvasView && window.__canvasView.getViewportManager();
    container.addEventListener('touchstart', (e) => {
      if (e.touches.length === 2 && vm()) { d0 = dist(e.touches); z0 = vm().getZoom(); }
    }, { passive: true });
    container.addEventListener('touchmove', (e) => {
      if (e.touches.length !== 2 || !d0) return;
      e.preventDefault();
      want = Math.max(0.25, Math.min(5, z0 * dist(e.touches) / d0));
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; vm().setZoom(want); });
    }, { passive: false });
    container.addEventListener('touchend', (e) => { if (e.touches.length < 2) d0 = 0; }, { passive: true });
  }

  // ── 뒤로 가기 ─────────────────────────────────────────────
  /** 파일을 먼저 고르고, 종류에 맞는 화면으로 보낸다. */
  async function pickAndOpen() {
    const r = await native.pickOpen();
    if (r && r.uri) openUri(r.uri, r.name);
  }

  /** 확인 창. 확인을 누르면 true */
  let askClose = null;
  function ask(message, okLabel) {
    return new Promise((resolve) => {
      const box = $('eum-ask');
      box.textContent = '';
      const card = el('div', 'eum-ask-card');
      const acts = el('div', 'eum-edit-acts');
      const cancel = el('button', null, tr('취소')), ok = el('button', 'eum-edit-ok', okLabel);
      askClose = (v) => { box.hidden = true; askClose = null; resolve(v); };
      cancel.onclick = () => askClose(false);
      ok.onclick = () => askClose(true);
      acts.append(cancel, ok);
      card.append(el('p', null, message), acts);
      box.append(card);
      box.hidden = false;
    });
  }

  /** 목록에서 하나 고르기. options: [[표시, 값, 꾸밈(css)?]…] → 값 또는 null */
  function choose(title, options) {
    return new Promise((resolve) => {
      const box = $('eum-ask');
      box.textContent = '';
      const card = el('div', 'eum-ask-card eum-choose');
      askClose = (v) => { box.hidden = true; askClose = null; resolve(v === false ? null : v); };
      const list = el('div', 'eum-choose-list');
      for (const [label, value, css] of options) {
        const b = el('button', null, label);
        if (css) b.style.cssText = css;
        b.onclick = () => askClose(value);
        list.append(b);
      }
      const cancel = el('button', 'eum-choose-cancel', tr('취소'));
      cancel.onclick = () => askClose(false);
      card.append(el('h3', null, title), list, cancel);
      box.append(card);
      box.onclick = (e) => { if (e.target === box) askClose(false); };
      box.hidden = false;
    });
  }
  /** 여러 개 고르기. items: [문자열…], on: 처음에 켜 둘 것(Set) → Set 또는 null */
  function checklist(title, items, on) {
    return new Promise((resolve) => {
      const box = $('eum-ask');
      box.textContent = '';
      const card = el('div', 'eum-ask-card eum-choose');
      askClose = (v) => { box.hidden = true; askClose = null; resolve(v || null); };
      const list = el('div', 'eum-choose-list');
      const boxes = items.map((it) => {
        const lab = el('label', 'eum-check');
        const c = document.createElement('input'); c.type = 'checkbox'; c.checked = on.has(it);
        lab.append(c, el('span', null, it === '' ? tr('(빈 칸)') : it));
        list.append(lab);
        return c;
      });
      const all = el('button', 'eum-choose-all', tr('모두 선택 / 해제'));
      all.onclick = () => { const to = !boxes.every((c) => c.checked); for (const c of boxes) c.checked = to; };
      const acts = el('div', 'eum-edit-acts');
      const cancel = el('button', null, tr('취소')), ok = el('button', 'eum-edit-ok', tr('확인'));
      cancel.onclick = () => askClose(false);
      ok.onclick = () => askClose(new Set(items.filter((_, i) => boxes[i].checked)));
      acts.append(cancel, ok);
      card.append(el('h3', null, title), all, list, acts);
      box.append(card);
      box.onclick = null;
      box.hidden = false;
    });
  }

  /**
   * 찾기·바꾸기 줄. api = { search(말) → 개수, go(번호), replace?(번호, 말, 바꿀 말) → 참/거짓, replaceAll?(말, 바꿀 말) → 개수, canReplace?() }
   * 돌려주는 것: { el, open(), close(), isOpen() }
   */
  function findBar(api) {
    const bar = el('div', 'eum-find'); bar.hidden = true;
    const row1 = el('div', 'eum-find-row'), row2 = el('div', 'eum-find-row eum-find-rep');
    const q = el('input'); q.type = 'search'; q.placeholder = tr('찾을 말'); q.autocomplete = 'off'; q.enterKeyHint = 'search';
    const count = el('span', 'eum-find-count', '');
    const prev = el('button', null, '▲'), next = el('button', null, '▼'), x = el('button', null, '✕');
    const r = el('input'); r.type = 'text'; r.placeholder = tr('바꿀 말'); r.autocomplete = 'off';
    const one = el('button', 'eum-find-txt', tr('바꾸기')), all = el('button', 'eum-find-txt', tr('모두'));
    row1.append(q, count, prev, next, x); row2.append(r, one, all);
    bar.append(row1, row2);
    let n = 0, i = -1, last = null;
    const show = () => { count.textContent = n ? `${i + 1}/${n}` : (q.value ? tr('없음') : ''); };
    const run = async (keep) => {
      last = q.value;
      n = q.value ? await api.search(q.value) : 0;
      i = n ? Math.min(Math.max(keep || 0, 0), n - 1) : -1;
      show();
      if (n) await api.go(i);
    };
    const step = async (d) => {
      if (q.value !== last) return run(0);
      if (!n) return;
      i = (i + d + n) % n; show(); await api.go(i);
    };
    const guard = (fn) => () => fn().catch((e) => toast(String(e && e.message || e)));
    q.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); guard(() => step(1))(); } };
    next.onclick = guard(() => step(1)); prev.onclick = guard(() => step(-1));
    one.onclick = guard(async () => {
      if (q.value !== last || !n) { await run(0); return; }
      if (await api.replace(i, q.value, r.value)) await run(i);
    });
    all.onclick = guard(async () => {
      if (!q.value) return;
      const c = await api.replaceAll(q.value, r.value);
      toast(c ? tr('{n}곳을 바꿨습니다.', { n: c }) : tr('바꿀 곳이 없습니다.'));
      await run(0);
    });
    const self = {
      el: bar,
      isOpen: () => !bar.hidden,
      open() {
        row2.hidden = !(api.replace && (!api.canReplace || api.canReplace()));
        bar.hidden = false; q.focus(); q.select();
      },
      close() { bar.hidden = true; n = 0; i = -1; last = null; show(); if (api.clear) api.clear(); },
    };
    x.onclick = self.close;
    return self;
  }

  async function onBack() {
    if (askClose) { askClose(false); return; }
    if (!$('eum-about').hidden) { $('eum-about').hidden = true; return; }
    if (!$('eum-menu').hidden) { closeMenu(); return; }
    const other = openViewer();
    const unsaved = other ? other.isDirty() : (docOpened && isDirty());
    if (!$('eum-home').hidden) {
      const msg = unsaved ? tr('저장하지 않은 변경 내용이 있습니다.\n앱을 종료하면 사라집니다. 종료할까요?') : tr('앱을 종료할까요?');
      if (await ask(msg, tr('종료')) && native) native.exit();
      return;
    }
    // 열려 있는 메뉴·입력 창이 있으면 그것부터 닫는다.
    if (viewers().some((v) => v.back())) return;
    if (document.querySelector('.dialog-overlay, .modal-overlay, .menu-item.open, dialog[open]')) {
      (document.activeElement || document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return;
    }
    const msg = unsaved
      ? tr('저장하지 않은 변경 내용이 있습니다.\n홈으로 나갈까요?\n\n문서는 닫히지 않고, 홈의 「열어 둔 문서」에서 다시 돌아올 수 있습니다.')
      : tr('문서 화면에서 나가 홈으로 갈까요?');
    if (await ask(msg, tr('홈으로'))) showHome();
  }

  // ── 화면 만들기 ───────────────────────────────────────────
  function build() {
    const bar = el('header'); bar.id = 'eum-bar';
    const back = el('button', 'eum-ic', '‹'); back.title = tr('홈'); back.onclick = showHome;
    const title = el('span'); title.id = 'eum-title';
    const undo = el('button', 'eum-ic eum-edit-only', '↶'); undo.title = tr('되돌리기'); undo.onclick = () => run('edit:undo');
    const redo = el('button', 'eum-ic eum-edit-only', '↷'); redo.title = tr('다시 실행'); redo.onclick = () => run('edit:redo');
    const save = el('button', 'eum-txt eum-edit-only', tr('저장')); save.onclick = () => run('file:save');
    const modeBtn = el('button', 'eum-txt eum-primary', tr('편집')); modeBtn.id = 'eum-mode';
    modeBtn.onclick = () => setMode(mode === 'view' ? 'edit' : 'view');
    const more = el('button', 'eum-ic', '⋮'); more.title = tr('더보기'); more.onclick = () => { $('eum-menu').hidden = !$('eum-menu').hidden; };
    bar.append(back, title, undo, redo, save, modeBtn, more);
    document.body.prepend(bar);

    const menu = el('div'); menu.id = 'eum-menu'; menu.hidden = true;
    const sheet = el('div', 'eum-menu-sheet');
    for (const [label, fn] of MENU) {
      const b = el('button', null, label);
      b.onclick = () => { closeMenu(); fn(); };
      sheet.append(b);
    }
    menu.append(sheet);
    menu.onclick = (e) => { if (e.target === menu) closeMenu(); };
    document.body.append(menu);

    const home = el('div'); home.id = 'eum-home';
    const head = el('div', 'eum-home-head');
    const logo = el('img', 'eum-logo'); logo.src = 'eum/icon.png'; logo.alt = '';
    const headText = el('div');
    headText.append(el('h1', null, tr('이음과 문서')), el('p', null, 'EUM DOCS'));
    const bTheme = el('button', 'eum-theme');
    const paintTheme = () => {
      const dark = document.documentElement.dataset.eumTheme !== 'light';
      bTheme.textContent = dark ? tr('밝게') : tr('어둡게');
      bTheme.title = dark ? tr('밝은 화면으로 바꾸기') : tr('어두운 화면으로 바꾸기');
    };
    bTheme.onclick = () => { setTheme(document.documentElement.dataset.eumTheme === 'light' ? 'dark' : 'light'); paintTheme(); };
    paintTheme();
    head.append(logo, headText, bTheme);
    const search = el('label', 'eum-search');
    const qIn = el('input'); qIn.type = 'search'; qIn.placeholder = tr('문서 이름으로 찾기');
    qIn.oninput = () => { homeQuery = qIn.value; renderHome(); };
    search.append(qIn);
    const chips = el('div', 'eum-chips');
    for (const k of ['', ...Object.keys(KINDS)]) {
      const c = el('button', k ? '' : 'on', k ? tr(k) : tr('전체'));
      c.onclick = () => {
        homeKind = k;
        for (const b of chips.children) b.classList.toggle('on', b === c);
        renderHome();
      };
      chips.append(c);
    }
    const acts = el('div', 'eum-home-acts');
    const bOpen = el('button', 'eum-act eum-act-primary', tr('문서 열기'));
    bOpen.onclick = async () => {
      wantEditOnLoad = false;
      if (!native) { armed = true; run('file:open'); return; }
      pickAndOpen();
    };
    const bNew = el('button', 'eum-act', tr('새 문서'));
    const newHwp = async () => {
      if (!leaveViewer()) return;
      // 앱을 켜자마자 누르면 한글 편집기가 아직 준비되지 않았을 수 있다 — 준비될 때까지 기다렸다가 연다
      if (!studio()) {
        toast(tr('편집기를 준비하는 중입니다…'));
        for (let i = 0; i < 150 && !studio(); i++) await new Promise((r) => setTimeout(r, 200));
        if (!studio()) { toast(tr('편집기를 불러오지 못했습니다. 앱을 다시 실행해 주세요.')); return; }
      }
      armed = true; wantEditOnLoad = true; run('file:new-doc');
    };
    bNew.onclick = () => pickSheet(tr('어떤 문서를 만들까요?'), [
      [tr('한글 문서 (hwp)'), newHwp],
      [tr('엑셀 문서 (xlsx)'), () => newOffice('xlsx')],
      [tr('워드 문서 (docx)'), () => newOffice('docx')],
    ]);
    window.addEventListener('eumDemo', (e) => { if (e.detail === 'new') newHwp(); });
    acts.append(bNew, bOpen);
    const sec = el('h2', null, tr('최근 문서'));
    const list = el('div'); list.id = 'eum-recents';
    const adTop = el('div', 'eum-ad'); adTop.id = 'eum-ad-top'; adTop.hidden = true;
    const adBottom = el('div', 'eum-ad'); adBottom.id = 'eum-ad-bottom'; adBottom.hidden = true;
    home.append(head, search, chips, adTop, sec, list, adBottom, acts);
    document.body.append(home);

    const about = el('div'); about.id = 'eum-about'; about.hidden = true;
    const card = el('div', 'eum-about-card');
    card.append(
      el('h2', null, tr('이음과 문서')),
      el('p', null, tr('hwp · hwpx · xlsx · docx · pptx · txt · csv 문서를 열고, 고치고, 같은 형식으로 저장합니다. pdf 와 구형 xls · doc · ppt 도 열어 볼 수 있습니다.')),
      el('p', 'eum-small', tr('문서 엔진: rhwp v0.8.7 (MIT License, © Edward Kim)\n엑셀: ExcelJS · fast-formula-parser (MIT), SSF (Apache-2.0)\n워드·PPT: docx-preview (Apache-2.0), pptx-preview (ISC), JSZip (MIT)\nPDF: PDF.js (Apache-2.0) · 구형 파일: SheetJS (Apache-2.0)\n글꼴: Pretendard · Noto · 나눔 · 고운 등 공개 글꼴 (SIL OFL 외)')),
    );
    const ok = el('button', 'eum-act eum-act-primary', tr('확인')); ok.onclick = () => { about.hidden = true; };
    card.append(ok);
    about.append(card);
    document.body.append(about);

    const askBox = el('div'); askBox.id = 'eum-ask'; askBox.hidden = true;
    document.body.append(askBox);

    renderHome();
    loadBanners();
    setMode('view');

    if (native) {
      window.EumShell = { native, toast, remember, el, blobToB64, b64ToBytes, showHome, progressBox, ask, choose, checklist, findBar, shareSheet, printView };
      const load = (src) => new Promise((resolve) => {
        const js = document.createElement('script');
        js.src = src; js.onload = resolve;
        document.head.append(js);
      });
      Promise.all(['sheet', 'office', 'pdf', 'text'].map((n) => load(`eum/eum-${n}.js`))).then(viewersLoaded);
      // 자동 저장: 입력이 잠잠할 때, 그리고 앱이 뒤로 갈 때(꺼지기 직전일 수 있다)
      setInterval(() => draftTick(false), 10000);
      document.addEventListener('visibilitychange', () => { if (document.hidden) draftTick(true); });
    }

    new MutationObserver((muts) => {
      for (const m of muts) for (const n of m.addedNodes) if (n.id === 'rhwp-print-surface' && native) hookPrintFrame(n);
    }).observe(document.body, { childList: true });

    // 보기 모드에서는 자판이 올라오지 않게 한다.
    document.addEventListener('focusin', (e) => {
      const t = e.target;
      if (t.tagName !== 'TEXTAREA' || t.closest('.dialog, .dialog-overlay, dialog')) return;
      if (mode === 'view') t.setAttribute('inputmode', 'none'); else t.removeAttribute('inputmode');
    });

    // 한글 편집기의 「문서 복구」 창에서 복구를 누르면, 홈을 닫고 그 문서를 보여 준다.
    document.addEventListener('click', (e) => {
      const b = e.target.closest && e.target.closest('button');
      if (b && b.textContent.trim() === '복구' && !b.closest('#eum-ask')) { armed = true; wantEditOnLoad = true; }
    }, true);

    document.addEventListener('focusin', () => { const h = $('eum-home'); if (h && !h.hidden) dropFocus(); });
    // iOS: 화면이 상태 표시줄 아래까지 차므로 안전 영역 값을 쓸 수 있게 한다
    const vp = document.querySelector('meta[name=viewport]');
    if (vp && !/viewport-fit/.test(vp.content)) vp.content += ', viewport-fit=cover';
    // 빌드 서버의 시뮬레이터 점검용: 앱을 "-eumDemo new" 로 띄우면 새 문서를 연다


    window.addEventListener('eumBack', onBack);
    const sc = $('scroll-container');
    if (sc) installPinch(sc);
  }

  // 편집기가 준비되면 문서 이벤트에 연결한다.
  function connect() {
    const bus = window.__eventBus;
    if (!bus || !studio()) { setTimeout(connect, 100); return; }
    // 문서 열기·새 문서 모두 초기화 끝에 이 호출을 지난다.
    const ds = window.__documentState;
    const markClean = ds.markClean.bind(ds);
    ds.markClean = (reason) => {
      markClean(reason);
      // 편집기가 시작하면서 스스로 만드는 빈 문서는 홈을 닫지 않는다.
      if (reason !== 'document-initialized' || !armed) return;
      docOpened = true;
      for (const v of viewers()) v.close();
      hideHome();
      setTimeout(() => { setMode(wantEditOnLoad ? 'edit' : 'view'); wantEditOnLoad = false; refreshBar(); }, 0);
    };
    bus.on('document-dirty-changed', refreshBar);
    refreshBar();
  }

  document.addEventListener('DOMContentLoaded', () => { build(); connect(); });
})();
