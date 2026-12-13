/**
 * 이음과 문서 — 화면 글자 번역.
 * 휴대폰 언어를 보고 eum/i18n/<언어>.js 를 불러온다(한국어는 원문 그대로). tr('한국어 원문', { 이름: 값 }).
 * 한글 편집기(rhwp)는 한국어·영어만 있어서, 한국어가 아니면 영어로 띄운다.
 */
(() => {
  const SUPPORTED = ['en', 'ja', 'zh', 'pt', 'es', 'hi', 'id', 'fr', 'de'];
  const nav = ((navigator.languages && navigator.languages[0]) || navigator.language || 'ko').toLowerCase();
  const base = nav.split(/[-_]/)[0];
  const lang = base === 'ko' ? 'ko' : SUPPORTED.includes(base) ? base : 'en';
  window.EUM_LANG = lang;
  window.EUM_DICT = {};
  window.tr = (ko, vars) => {
    let s = window.EUM_DICT[ko] || ko;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
    return s;
  };
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : lang;
  try { localStorage.setItem('rhwp-locale', lang === 'ko' ? 'ko' : 'en'); } catch { /* 저장 못 해도 기본(한국어)으로 뜬다 */ }
  if (lang !== 'ko') document.write('<script src="eum/i18n/' + lang + '.js"><\/script>');
})();
