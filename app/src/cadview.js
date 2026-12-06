import { ico } from './icons.js';
// DWG·DXF 보기: 파일을 Worker 에서 읽어 WebGL(GPU)로 그린다.
// 레이어 켜고 끄기, 거리·면적·각도·반지름·호 길이 측정, 도면 글자 찾기, 수량 산출표(전체/선택 영역), 3D 보기, 도면 비교.
import { t } from './i18n.js';
import { el, menu, ask, toast, confirmBox } from './ui.js';
import { createMeasure, svgEl, kindName } from './measure.js';
import { diffModels, makeSnapFromData, textBox } from './cadgeo.js';
import { showQty, qtyTables } from './cadqty.js';
import { showCad3d } from './cad3d.js';
import { drawDiff, diffLegend } from './caddiff.js';
import { createCadEngine } from './cadgl.js';
import { loadDrawing } from './cadload.js';
import * as files from './files.js';

const UNIT_MM = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 };
const UNIT_NAME = { 1: t('인치'), 2: t('피트'), 4: 'mm', 5: 'cm', 6: 'm' };

const baseName = (n) => String(n || '도면').replace(/\.(dwg|dxf|pdf|obj|stl|gltf|glb|ply|fbx|3ds|dae|wrl|off|3mf|step|stp|iges|igs)$/i, '');
const modelOf = (r) => ({ items: r.items, bounds: r.bounds, layers: r.layers, units: r.units, xrefs: r.xrefs, stats: r.stats });

/**
 * ctx: { stage, stageEl, content, labelLayer, tools, setHint, name }
 */
export async function openCad(bytes, ctx) {
  const { stageEl, content, labelLayer, tools, setHint } = ctx;
  setHint(t('도면을 읽는 중…'));
  const t0 = performance.now();
  const res = await loadDrawing(bytes, ctx.name, (p) => setHint(t('도면을 읽는 중… {p}%', { p: Math.round(p * 100) })));
  const tRead = performance.now();
  const model = modelOf(res);
  if (!model.bounds || !(model.bounds.width > 0) || !(model.bounds.height > 0)) {
    throw new Error(t('도면에 그릴 내용이 없습니다(모델 공간이 비어 있음).'));
  }
  content.innerHTML = ''; // 이전 화면 정리
  const engine = createCadEngine(stageEl, { model, layers: model.layers });
  const pad = Math.max(model.bounds.width, model.bounds.height) * 0.02;
  engine.fit({ x: model.bounds.x - pad, y: model.bounds.y - pad, width: model.bounds.width + pad * 2, height: model.bounds.height + pad * 2 }, 10);
  if (typeof window !== 'undefined') window.__cadStats = { readMs: Math.round(tRead - t0), engineMs: Math.round(performance.now() - tRead), workerMs: (model.stats && model.stats.parseMs) || 0, entities: model.items.length, segments: model.items.reduce((s, i) => s + i.geo.segs.length, 0) };
  stageEl.classList.add('cad-stage');

  if (model.xrefs.length) setTimeout(() => confirmBox(t('외부 참조(xref) 도면 {n}개가 이 파일에 포함되어 있지 않아 그 부분은 표시되지 않습니다: {names}\n\n원본 CAD에서 xref를 결합(bind)해 저장한 파일을 열면 전체가 보입니다.', { n: model.xrefs.length, names: model.xrefs.join(', ') }), t('닫기')), 400);

  // ── 레이어 ──────────────────────────────────────────────────────
  const layerList = model.layers.length ? model.layers.map((l) => l.name) : [...new Set(model.items.map((it) => it.layer || '0'))];
  const hidden = new Set();

  // ── 단위 ────────────────────────────────────────────────────────
  let unitMm = UNIT_MM[model.units] || 1;
  let unitName = UNIT_NAME[model.units] || 'mm';

  // ── 스냅 ────────────────────────────────────────────────────────
  const snapIndex = res.snap ? makeSnapFromData(res.snap) : null;
  function snap(pt) {
    if (!snapIndex) return null;
    const tol = 16 / engine.scale; // 화면 16px
    const hit = snapIndex.find(pt.x, pt.y, tol);
    return hit ? { x: hit.x, y: hit.y, kind: hit.kind } : null;
  }

  // ── 측정 ────────────────────────────────────────────────────────
  const measure = createMeasure({
    stage: engine,
    labelLayer,
    locate(pt) {
      const s = snap(pt) || { x: pt.x, y: pt.y };
      return {
        key: 'cad', x: s.x, y: s.y, origin: { x: 0, y: 0 },
        g: engine.og, toContent: (p) => p,
        markerR: () => 4 / engine.scale,
      };
    },
    mmPerUnit: () => unitMm,
    onChange() { if (mode !== 'find') updateTools(); },
  });
  engine.setTapHandler((pt) => {
    if (mode === 'find' || mode === 'region') return false;
    if (!measure.mode) return false;
    measure.addPoint(pt); return true;
  });

  // ── 도면 글자 찾기(좌표에서 바로 상자를 계산: getBBox 불필요) ────────
  const texts = [];
  for (const it of model.items) for (const tx of it.geo.texts) if (tx.text) texts.push(tx);
  const norm = (s) => String(s).toLowerCase().replace(/\s+/g, '');
  let findHits = [], findIdx = -1, findQuery = '';
  function findText(q) {
    const needle = norm(q);
    findHits = [];
    if (!needle) return findHits;
    for (const it of texts) {
      const hay = norm(it.text);
      let at = hay.indexOf(needle);
      while (at >= 0) { findHits.push({ text: it.text, box: textBox(it), at }); at = hay.indexOf(needle, at + needle.length); }
    }
    return findHits;
  }
  function drawFind() {
    engine.findg.innerHTML = '';
    findHits.forEach((h, i) => {
      const b = h.box;
      const w = b.x1 - b.x0, hh = b.y1 - b.y0;
      const r = svgEl('rect', {
        x: b.x0 - w * 0.04, y: -b.y1 - hh * 0.18, width: w * 1.12, height: hh * 1.36,
        class: 'findhit' + (i === findIdx ? ' cur' : ''), rx: Math.min(hh * 0.2, 6),
      });
      engine.findg.appendChild(r);
    });
  }
  function centerOn(box) {
    const cx = (box.x0 + box.x1) / 2, cy = (box.y0 + box.y1) / 2;
    const w = Math.max(1e-6, box.x1 - box.x0), h = Math.max(1e-6, box.y1 - box.y0);
    const s = Math.max(engine.scale * 0.8, Math.min(engine.scale * 60, Math.min(engine.width * 0.45 / w, engine.height * 0.45 / h)));
    engine.set({ s, tx: engine.width / 2 - cx * s, ty: engine.height / 2 + cy * s });
  }
  function showFindHit(d = 0) {
    if (!findHits.length) return;
    if (findIdx < 0) findIdx = 0;
    else findIdx = (findIdx + d + findHits.length) % findHits.length;
    drawFind();
    centerOn(findHits[findIdx].box);
    setHint(t('"{q}" {i} / {n} · 이전·다음으로 이동, 복사로 글자를 복사합니다', { q: findQuery, i: findIdx + 1, n: findHits.length }));
  }
  async function copyFindText() {
    const hit = findHits[findIdx];
    if (!hit) return;
    const text = hit.text;
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch { /* 아래 대체 방법 */ }
    if (!ok) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
        document.body.appendChild(ta); ta.select();
        ok = document.execCommand('copy');
        ta.remove();
      } catch { ok = false; }
    }
    toast(ok ? t('복사했습니다: ') + text : t('복사하지 못했습니다. 글자를 길게 눌러 복사해 주세요.'), 2600);
  }
  async function startFind() {
    const r = await ask(t('도면에서 글자 찾기'), [{ name: 'q', type: 'text', value: findQuery, placeholder: t('찾을 글자(예: 거실, 분전반, A-101)') }], t('찾기'));
    if (!r) return;
    findQuery = String(r.q || '').trim();
    if (!findQuery) return;
    setHint(t('찾는 중…'));
    const hits = findText(findQuery);
    if (!texts.length) {
      toast(t('이 도면은 글자 정보가 선(폴리선)으로 되어 있어 찾을 수 없습니다.'), 3200);
      setHint('');
      return;
    }
    if (!hits.length) {
      toast(t('"{q}"을(를) 찾지 못했습니다', { q: findQuery }), 2600);
      setHint('');
      return;
    }
    findIdx = -1;
    setMode('find');
    showFindHit();
  }

  // ── 도면 비교 ───────────────────────────────────────────────────
  let diff = null, legend = null, diffName = '';
  async function compare() {
    const f = await files.pickOpen('*/*');
    if (!f) return;
    if (!/\.(dwg|dxf)$/i.test(f.name)) { toast(t('DWG·DXF 도면끼리 비교할 수 있습니다.')); return; }
    setHint(t('도면을 비교하는 중…'));
    try {
      const bytes2 = await files.readFile(f.uri);
      const other = await loadDrawing(bytes2, f.name, (p) => setHint(t('도면을 비교하는 중… {p}%', { p: Math.round(28 + p * 60) })));
      const otherModel = modelOf(other);
      if (!otherModel.bounds) throw new Error(t('도면을 비교하지 못했습니다: ') + t('도면에 그릴 내용이 없습니다(모델 공간이 비어 있음).'));
      diff = diffModels(otherModel, model); // 고른 도면 = 구 도면, 지금 열린 도면 = 신 도면
      diffName = baseName(f.name);
      stageEl.classList.add('diffbase');
      engine.diffg.innerHTML = '';
      drawDiff(engine.diffg, diff, (n) => n / engine.scale);
      if (legend) legend.remove();
      legend = diffLegend(diff, endDiff, diffName, baseName(ctx.name));
      stageEl.appendChild(legend);
      setHint(t('추가 {a} · 삭제 {d} · 유지 {s} — 초록은 신 도면에만, 빨강은 구 도면에만 있는 요소입니다', { a: diff.added.length, d: diff.removed.length, s: diff.same }));
      toast(t('비교했습니다: 추가 {a} · 삭제 {d} · 유지 {s} ({old} → 지금 도면)', { a: diff.added.length, d: diff.removed.length, s: diff.same, old: f.name }), 3600);
    } catch (e) {
      console.error(e);
      toast(t('도면을 비교하지 못했습니다: ') + (e.message || e));
      setHint('');
    }
  }
  function endDiff() {
    diff = null; diffName = '';
    engine.diffg.innerHTML = '';
    stageEl.classList.remove('diffbase');
    if (legend) { legend.remove(); legend = null; }
    setHint('');
    updateTools();
  }

  // ── 수량 산출표(전체 / 선택 영역) ──────────────────────────────────
  let region = null;
  function drawRegionBox(r) {
    engine.selectg.innerHTML = '';
    if (!r) return;
    for (const cls of ['cadsell', 'cadsell-border']) {
      const el2 = svgEl('rect', {
        x: r.x0, y: -r.y1, width: r.x1 - r.x0, height: r.y1 - r.y0,
        class: cls, 'vector-effect': 'non-scaling-stroke',
      });
      engine.selectg.appendChild(el2);
    }
  }
  function regionInfo(r) {
    return { x0: r.x0, y0: r.y0, x1: r.x1, y1: r.y1, w: (r.x1 - r.x0) * unitMm / 1000, h: (r.y1 - r.y0) * unitMm / 1000 };
  }
  function quantity(reg = null) {
    region = reg || null;
    drawRegionBox(region);
    const tables = qtyTables(model, unitMm, region);
    showQty({
      tables, name: ctx.name, unitName,
      shareNameBase: baseName(ctx.name) + (region ? '-선택영역' : '') + '-수량산출표',
      region: region ? regionInfo(region) : null,
      onRegion: () => { startRegion(); },
      onAll: () => quantity(null),
    });
  }
  function startRegion() {
    setMode('region');
    engine.setSelectMode(true);
    setHint(t('수량을 낼 영역을 손가락으로 끌어 사각형으로 그리세요'));
  }
  engine.setSelectHandler({
    end(rect) {
      engine.setSelectMode(false);
      const w = rect.x1 - rect.x0, h = rect.y1 - rect.y0;
      if (w <= 1e-6 || h <= 1e-6) {
        toast(t('영역이 너무 작습니다. 다시 끌어 주세요.'));
        setMode(null);
        return;
      }
      setMode(null);
      quantity(rect);
    },
    cancel() { setMode(null); },
  });

  // ── 3D ──────────────────────────────────────────────────────────
  function view3d() { showCad3d({ model, unitMm, name: baseName(ctx.name) }); }

  // ── 측정 목록 ───────────────────────────────────────────────────
  function measureList() {
    const back = el('div', 'backdrop');
    const panel = el('div', 'panel');
    const head = el('div', 'panel-head');
    const list = measure.list();
    head.appendChild(el('span', null, t('측정 목록') + ' · ' + t('{n}개', { n: list.length })));
    const close = el('button', 'btn', t('닫기'));
    close.onclick = () => back.remove();
    head.appendChild(close);
    panel.appendChild(head);
    const body = el('div', 'panel-list');
    if (!list.length) body.appendChild(el('div', 'qty-empty', t('아직 잰 값이 없습니다. 거리·면적·각도·반지름·호를 눌러 재 보세요.')));
    list.forEach((it, i) => {
      const row = el('div', 'prow mrow');
      const k = el('button', 'mkind', kindName(it.kind));
      k.onclick = () => { const c = measure.focus(i); if (c) centerOn({ x0: c.x, y0: c.y, x1: c.x, y1: c.y }); };
      row.appendChild(k);
      row.appendChild(el('div', 'mval', it.value));
      const del = el('button', 'btn small danger', t('삭제'));
      del.onclick = () => { measure.removeAt(i); back.remove(); measureList(); };
      row.appendChild(del);
      body.appendChild(row);
    });
    panel.appendChild(body);
    const foot = el('div', 'panel-foot');
    const save = el('button', 'btn primary', t('목록 저장·공유'));
    save.onclick = () => saveMeasureList(list);
    foot.appendChild(save);
    panel.appendChild(foot);
    back.appendChild(panel);
    back.onclick = (e) => { if (e.target === back) back.remove(); };
    document.body.appendChild(back);
    requestAnimationFrame(() => back.classList.add('show'));
  }
  async function saveMeasureList(list) {
    if (!list.length) return toast(t('저장할 측정값이 없습니다'));
    const rows = [['종류', '값', '점'].join(',')];
    for (const it of list) {
      const pts = it.item.pts.map((p) => `(${(p.x).toFixed(1)} ${(-p.y).toFixed(1)})`).join(' ');
      rows.push([kindName(it.kind), it.value.replace(/,/g, ' '), `"${pts}"`].join(','));
    }
    const text = '\ufeff' + [t('도면') + ',' + ctx.name, t('단위') + ',' + unitName, '', ...rows].join('\r\n');
    const out = await files.pickSave(baseName(ctx.name) + '-측정목록.csv', 'text/csv');
    if (!out) return;
    await files.writeFile(out.uri, new TextEncoder().encode(text), out.name);
    toast(t('측정 목록을 저장했습니다: ') + out.name);
  }

  // ── 도구 막대 ───────────────────────────────────────────────────
  const btn = (label, icon, on, cls) => { const b = el('button', 'tool' + (cls ? ' ' + cls : '')); b.innerHTML = `<span class="ic">${ico(icon)}</span>${label}`; b.onclick = on; return b; };
  let mode = null; // null | 'find' | 'region'
  function setMode(m) {
    if (measure.mode) measure.setMode(null);
    if (m !== 'find') { findHits = []; findIdx = -1; engine.findg.innerHTML = ''; }
    if (m !== 'region') engine.setSelectMode(false);
    mode = m;
    updateTools();
  }
  function updateTools() {
    tools.innerHTML = '';
    const m = measure.mode;
    if (mode === 'find') {
      tools.appendChild(btn(t('나가기'), '←', () => setMode(null)));
      tools.appendChild(btn(t('이전'), '▲', () => showFindHit(-1)));
      tools.appendChild(btn(t('다음'), '▼', () => showFindHit(1)));
      tools.appendChild(btn(t('다시 찾기'), '🔍', startFind));
      tools.appendChild(btn(t('복사'), '⧉', copyFindText));
      if (!findHits.length) setHint(t('"{q}"을(를) 찾지 못했습니다', { q: findQuery }));
      return;
    }
    if (mode === 'region') {
      tools.appendChild(btn(t('나가기'), '←', () => { setMode(null); setHint(''); }));
      tools.appendChild(btn(t('전체 도면'), '⤢', () => { setMode(null); quantity(null); }));
      setHint(t('수량을 낼 영역을 손가락으로 끌어 사각형으로 그리세요'));
      return;
    }
    if (m) {
      tools.appendChild(btn(t('보기'), '✋', () => { measure.setMode(null); updateTools(); }));
      tools.appendChild(btn(t('거리'), '📏', () => { measure.setMode('distance'); updateTools(); }, m === 'distance' ? 'on' : ''));
      tools.appendChild(btn(t('면적'), '⬠', () => { measure.setMode('area'); updateTools(); }, m === 'area' ? 'on' : ''));
      tools.appendChild(btn(t('각도'), '∡', () => { measure.setMode('angle'); updateTools(); }, m === 'angle' ? 'on' : ''));
      tools.appendChild(btn(t('반지름'), 'R', () => { measure.setMode('radius'); updateTools(); }, m === 'radius' ? 'on' : ''));
      tools.appendChild(btn(t('호 길이'), '⌒', () => { measure.setMode('arclen'); updateTools(); }, m === 'arclen' ? 'on' : ''));
      tools.appendChild(btn(t('목록'), '☰', measureList));
      tools.appendChild(btn(t('되돌리기'), '↶', () => { if (!measure.undo()) toast(t('지울 측정이 없습니다')); }));
      setHint(t({
        distance: '점을 차례로 누르세요 · 끝점·중점·교차점 근처는 자동으로 붙습니다',
        area: '면적을 둘러싸는 꼭짓점을 차례로 누르세요(3점부터 자동 완료)',
        angle: '첫 점 → 꼭짓점 → 끝 점 순서로 세 점을 누르세요',
        radius: '원의 중심 → 원 위의 점 순서로 두 점을 누르세요',
        arclen: '호 위의 세 점(시작·중간·끝)을 차례로 누르세요',
      }[m] || ''));
      return;
    }
    tools.appendChild(btn(t('보기'), '✋', () => { measure.setMode(null); updateTools(); }, !m ? 'on' : ''));
    tools.appendChild(btn(t('거리'), '📏', () => { measure.setMode('distance'); updateTools(); }));
    tools.appendChild(btn(t('면적'), '⬠', () => { measure.setMode('area'); updateTools(); }));
    tools.appendChild(btn(t('각도'), '∡', () => { measure.setMode('angle'); updateTools(); }));
    tools.appendChild(btn(t('반지름'), 'R', () => { measure.setMode('radius'); updateTools(); }));
    tools.appendChild(btn(t('호 길이'), '⌒', () => { measure.setMode('arclen'); updateTools(); }));
    tools.appendChild(btn(t('찾기'), '🔍', startFind));
    tools.appendChild(btn(t('수량'), 'Σ', () => quantity(null)));
    tools.appendChild(btn(t('수량 산출 영역'), '▭', startRegion, region ? 'on' : ''));
    tools.appendChild(btn(t('3D'), '◫', view3d));
    tools.appendChild(btn(t('비교'), '⇄', compare, diff ? 'on' : ''));
    tools.appendChild(btn(t('레이어'), '☰', showLayers));
    tools.appendChild(btn(t('맞춤'), '⤢', () => engine.fit({ x: model.bounds.x - pad, y: model.bounds.y - pad, width: model.bounds.width + pad * 2, height: model.bounds.height + pad * 2 }, 10)));
    tools.appendChild(btn(t('단위'), unitName, pickUnit));
    setHint('');
  }
  async function showLayers() {
    const items = layerList.map((name) => ({ label: (hidden.has(name) ? '☐ ' : '☑ ') + name, name }));
    if (!items.length) return toast(t('레이어 정보가 없습니다'));
    const pick = await menu([{ label: t('모두 켜기'), icon: '◉', all: true }, '-', ...items], t('레이어'));
    if (!pick) return;
    if (pick.all) hidden.clear();
    else if (hidden.has(pick.name)) hidden.delete(pick.name); else hidden.add(pick.name);
    for (const name of layerList) engine.setLayerVisible(name, !hidden.has(name));
    if (!pick.all) showLayers();
  }
  async function pickUnit() {
    const r = await ask(t('도면 1단위의 길이'), [{ name: 'u', type: 'select', value: String(unitMm), options: [
      { label: t('mm (일반 건축·전기 도면)'), value: '1' }, { label: 'cm', value: '10' }, { label: 'm', value: '1000' }, { label: t('인치'), value: '25.4' }, { label: t('피트'), value: '304.8' },
    ] }]);
    if (!r) return;
    unitMm = Number(r.u);
    unitName = { 1: 'mm', 10: 'cm', 1000: 'm', 25.4: t('인치'), 304.8: t('피트') }[unitMm];
    measure.relabel();
    updateTools();
  }
  updateTools();
  const km = Math.max(model.bounds.width, model.bounds.height) * unitMm / 1000;
  toast(t('도면 단위: {u} (단위 버튼으로 변경)', { u: unitName }) + (km > 0 ? ` · ${km.toFixed(1)} m` : ''));

  return {
    type: 'cad',
    dirty: () => false,
    async more() {
      const pick = await menu([
        { label: t('도면에서 글자 찾기'), icon: '🔍', id: 'find' },
        { label: t('수량 산출표'), icon: 'Σ', id: 'qty' },
        { label: t('선택 영역 수량'), icon: '▭', id: 'region' },
        { label: t('3D 보기'), icon: '◫', id: '3d' },
        { label: t('도면 비교(개정 전후)'), icon: '⇄', id: 'diff' },
        { label: t('측정 목록'), icon: '☰', id: 'list' },
        '-',
        { label: t('측정 모두 지우기'), icon: '🧹', id: 'clear' },
        { label: t('도면 정보'), icon: 'ℹ', id: 'info' },
      ], t('더보기'));
      if (!pick) return;
      if (pick.id === 'find') startFind();
      if (pick.id === 'qty') quantity(null);
      if (pick.id === 'region') startRegion();
      if (pick.id === '3d') view3d();
      if (pick.id === 'diff') compare();
      if (pick.id === 'list') measureList();
      if (pick.id === 'clear') { measure.clear(); if (diff) endDiff(); }
      if (pick.id === 'info') await ask(ctx.name, [
        { name: 'a', label: t('크기(도면 단위)'), value: `${model.bounds.width.toFixed(1)} × ${model.bounds.height.toFixed(1)} ${unitName}` },
        { name: 'b', label: t('레이어 수'), value: String(layerList.length) },
        { name: 'c', label: t('요소 수'), value: String(model.items.length) },
        { name: 'd', label: t('블록(기구) 수'), value: String(model.items.filter((i) => i.type === 'INSERT' || i.type === 'DIMENSION').length) },
        { name: 'e', label: t('찾을 수 있는 글자'), value: String(texts.length) },
        { name: 'f', label: t('읽기·그리기(ms) / 선 수'), value: `${model.stats ? model.stats.parseMs : 0} / ${model.items.reduce((s, i) => s + i.geo.segs.length, 0)}` },
      ], t('닫기'));
    },
    destroy() {
      measure.clear(); setMode(null); endDiff();
      if (legend) legend.remove();
      engine.destroy();
      stageEl.classList.remove('cad-stage');
      content.innerHTML = ''; labelLayer.innerHTML = '';
    },
  };
}
