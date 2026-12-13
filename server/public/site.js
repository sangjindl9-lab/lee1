(() => {
  const here = location.pathname.replace(/\/$/, '') || '/';
  const links = [['/', '제품 소개'], ['/download', '다운로드'], ['/guide', '설치 안내'], ['/updates', '업데이트'], ['/support', '고객지원']];
  const h = document.createElement('header');
  h.className = 'top';
  h.innerHTML = `<div class="wrap"><a class="brand" href="/"><img src="/icon.png" alt=""><span>파일 관리자 2<br><small>PC CONNECT</small></span></a>
    <nav class="menu">${links.map(([u, t]) => `<a href="${u}" class="${u === here ? 'on' : ''}">${t}</a>`).join('')}</nav></div>`;
  document.body.prepend(h);
  const f = document.createElement('footer');
  f.innerHTML = `<div class="wrap"><div style="margin-bottom:10px"><a href="/privacy">개인정보처리방침</a><a href="/terms">이용약관</a><a href="/support">고객지원</a></div>
    이음소프트웨어 · 문의 pm999@naver.com<br>© ${new Date().getFullYear()} <span>파일 관리자 2</span></div>`;
  document.body.append(f);
  window.fmt = {
    size: (b) => { if (!b && b !== 0) return '-'; const u = ['B', 'KB', 'MB', 'GB']; let i = 0; while (b >= 1024 && i < 3) { b /= 1024; i++; } return b.toFixed(i ? 1 : 0) + ' ' + u[i]; },
    date: (s) => s ? new Date(s).toLocaleDateString(({ko:'ko-KR',en:'en-US',ja:'ja-JP',zh:'zh-CN',fr:'fr-FR',de:'de-DE',pt:'pt-BR',hi:'hi-IN'})[window.fm2lang]||'en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : '-',
  };
  window.isAndroid = /Android/i.test(navigator.userAgent);
  window.isWindows = /Windows/i.test(navigator.userAgent);
})();

/* ---- 다국어 (ko 원문 → /i18n/<lang>.json) ---- */
(() => {
  const SUP = ['ko', 'en', 'ja', 'zh', 'fr', 'de', 'pt', 'hi'];
  const NAMES = { ko: '한국어', en: 'English', ja: '日本語', zh: '中文', fr: 'Français', de: 'Deutsch', pt: 'Português', hi: 'हिन्दी' };
  const q = new URLSearchParams(location.search).get('lang');
  let saved = null; try { saved = localStorage.getItem('fm2lang'); } catch (e) {}
  const pick = () => { for (const l of (navigator.languages || [navigator.language || 'ko'])) { const b = (l || '').toLowerCase().split('-')[0]; if (SUP.includes(b)) return b; } return 'en'; };
  const lang = SUP.includes(q) ? q : SUP.includes(saved) ? saved : pick();
  if (SUP.includes(q)) { try { localStorage.setItem('fm2lang', q); } catch (e) {} }
  window.fm2lang = lang;
  // 언어 선택
  const top = document.querySelector('header.top .wrap');
  if (top) {
    const sel = document.createElement('select');
    sel.className = 'lang'; sel.setAttribute('data-noi18n', '1'); sel.setAttribute('aria-label', 'Language');
    sel.innerHTML = SUP.map(l => `<option value="${l}"${l === lang ? ' selected' : ''}>${NAMES[l]}</option>`).join('');
    sel.onchange = () => { try { localStorage.setItem('fm2lang', sel.value); } catch (e) {} const u = new URL(location.href); u.searchParams.delete('lang'); location.href = u.toString(); };
    top.append(sel);
  }
  if (lang === 'ko') return;
  document.documentElement.lang = lang;
  const root = document.documentElement; root.style.visibility = 'hidden';
  const show = () => { root.style.visibility = ''; };
  const failsafe = setTimeout(show, 2500);
  const norm = (t) => (t || '').replace(/\s+/g, ' ').trim();
  const HAN = /[가-힣]/;
  const SKIP = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEXTAREA', 'SELECT', 'OPTION']);
  let D = null;
  const strip = (h) => { const d = document.createElement('div'); d.innerHTML = h; return d.textContent; };
  const walk = (n) => {
    if (n.nodeType === 3) { const k = norm(n.nodeValue); if (k && HAN.test(k) && D[k] != null) { const v = strip(D[k]); n.nodeValue = (/^\s/.test(n.nodeValue) ? ' ' : '') + v + (/\s$/.test(n.nodeValue) ? ' ' : ''); } return; }
    if (n.nodeType !== 1 || SKIP.has(n.tagName) || n.hasAttribute('data-noi18n')) return;
    if (n.placeholder && D[norm(n.placeholder)] != null) n.placeholder = strip(D[norm(n.placeholder)]);
    const k = norm(n.textContent);
    if (k && HAN.test(k) && D[k] != null && !n.querySelector('input,select,textarea,img,svg,canvas,[data-noi18n]')) {
      const keep = {}; n.querySelectorAll('[id]').forEach(e => { keep[e.id] = e; });
      n.innerHTML = D[k];
      n.querySelectorAll('[id]').forEach(e => { if (keep[e.id]) e.replaceWith(keep[e.id]); });
      return;
    }
    for (const c of Array.from(n.childNodes)) walk(c);
  };
  fetch('/i18n/' + lang + '.json').then(r => r.json()).then(d => {
    D = d;
    const t = norm(document.title); if (D[t]) document.title = strip(D[t]);
    const md = document.querySelector('meta[name=description]'); if (md && D[norm(md.content)]) md.content = strip(D[norm(md.content)]);
    walk(document.body);
    new MutationObserver(ms => { for (const m of ms) for (const a of m.addedNodes) { if (a.nodeType === 3 && a.parentNode) walk(a.parentNode); else walk(a); } }).observe(document.body, { childList: true, subtree: true });
    clearTimeout(failsafe); show();
  }).catch(show);
})();
