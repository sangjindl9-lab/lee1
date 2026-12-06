import { ico } from './icons.js';
// DWG·DXF 보기: libredwg(WASM)·dxf-json 으로 읽어 SVG 로 그린다.
// 레이어 켜고 끄기, 거리·면적·각도·반지름·호 길이 측정, 도면 글자 찾기, 수량 산출표, 3D 보기, 도면 비교.
import { t } from './i18n.js';
import { LibreDwg, Dwg_File_Type } from '@mlightcad/libredwg-web';
import { SvgConverter } from '../node_modules/@mlightcad/libredwg-web/lib/svg/svgConverter.js';
import { DxfParser } from '@mlightcad/dxf-json';
import { el, menu, ask, toast, confirmBox } from './ui.js';
import { createMeasure, svgEl, kindName } from './measure.js';
import { buildModel, makeSnap, diffModels } from './cadgeo.js';
import { showQty, qtyTables } from './cadqty.js';
import { showCad3d } from './cad3d.js';
import { drawDiff, diffLegend } from './caddiff.js';
import * as files from './files.js';

const NOMINAL = 4000; // 도면 전체를 이 픽셀 폭 안에 놓고 무대에서 확대·축소한다.
const UNIT_MM = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 };
const UNIT_NAME = { 1: t('인치'), 2: t('피트'), 4: 'mm', 5: 'cm', 6: 'm' };
let libredwg = null;

// 한 요소(예: 깨진 TABLE)에서 오류가 나도 도면 전체가 안 열리는 일은 없게 한다.
const origEntity = SvgConverter.prototype.entityToBoundsAndElement;
SvgConverter.prototype.entityToBoundsAndElement = function (entity) {
  try { return origEntity.call(this, entity); } catch (e) { console.warn('요소 건너뜀', entity && entity.type, e.message); return null; }
};

function decodeText(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('euc-kr').decode(bytes); }
}

/** 파일 → { svg, layers:[{name, color}], entityLayer: Map(handle→layer), units, xrefs, db } */
async function parse(bytes, name) {
  const isDxf = /\.dxf$/i.test(name);
  let db;
  if (isDxf) {
    const parsed = new DxfParser().parseSync(decodeText(bytes));
    // dxf-json 과 libredwg 데이터 모양이 조금 다른 곳(MTEXT 글자 크기 등)을 맞춘다.
    const fix = (ents) => { for (const e of ents || []) {
      if (e.type === 'MTEXT') { e.textHeight ??= e.height; e.rectWidth ??= e.width; e.extentsWidth ??= e.width; }
      if (e.type === 'SOLID' && e.points && !e.corner1) [e.corner1, e.corner2, e.corner3, e.corner4] = e.points;
      // DXF 는 각도를 도(degree)로, dwg(libredwg) 는 라디안으로 준다 → 안쪽은 라디안으로 통일.
      if (e.type === 'ARC') {
        if (e.startAngle != null) e.startAngle = e.startAngle * Math.PI / 180;
        if (e.endAngle != null) e.endAngle = e.endAngle * Math.PI / 180;
      }
      if (e.type === 'ELLIPSE') {
        if (e.startAngle != null) e.startAngle = e.startAngle * Math.PI / 180;
        if (e.endAngle != null) e.endAngle = e.endAngle * Math.PI / 180;
      }
      // DXF 의 닫힌 폴리선은 flag 1, dwg 는 0x200 → 둘 다 알아보게.
      if (e.type === 'LWPOLYLINE' && (e.flag & 1) && !(e.flag & 0x200)) e.flag |= 0x200;
    } };
    fix(parsed.entities);
    for (const b of Object.values(parsed.blocks || {})) fix(b.entities);
    const blocks = Object.values(parsed.blocks || {})
      .filter((b) => !/^\*(Model|Paper)_Space/i.test(b.name))
      .map((b) => ({ name: b.name, entities: b.entities || [] }));
    db = {
      header: parsed.header || {},
      tables: {
        LAYER: { entries: (parsed.tables.LAYER && parsed.tables.LAYER.entries) || [] },
        BLOCK_RECORD: { entries: [...blocks, { name: '*Model_Space', entities: parsed.entities || [] }] },
      },
      entities: parsed.entities || [],
    };
  } else {
    if (!libredwg) libredwg = await LibreDwg.create('.');
    const ptr = libredwg.dwg_read_data(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), Dwg_File_Type.DWG);
    if (ptr == null) throw new Error(t('DWG 파일을 읽지 못했습니다.'));
    db = libredwg.convert(ptr);
    libredwg.dwg_free(ptr);
  }
  // svg-json 의 LWPOLYLINE 은 flag, libredwg 는 flag 로 닫힘을 표시한다(둘 다 0x200).
  const svg = new SvgConverter().convert(db);
  const entityLayer = new Map();
  const walk = (ents) => { for (const e of ents || []) { if (e.handle != null) entityLayer.set(String(e.handle), e.layer || '0'); if (e.entities) walk(e.entities); } };
  for (const b of db.tables.BLOCK_RECORD.entries) walk(b.entities);
  const layers = db.tables.LAYER.entries.map((l) => ({ name: l.name, colorIndex: l.colorIndex }));
  const units = db.header && (db.header.INSUNITS ?? db.header.$INSUNITS);
  // 외부 참조(xref) 블록: 내용이 다른 DWG 파일에 있어 이 파일만으로는 그릴 수 없다. (블록 플래그 4 = xref)
  const xrefs = db.tables.BLOCK_RECORD.entries.filter((b) => (b.flags & 4) && !(b.entities || []).length).map((b) => b.name);
  return { svg, layers, entityLayer, units, xrefs, db };
}

/**
 * 실제로 그려진 요소들로 보기 영역을 정한다(변환기의 viewBox 는 빈 xref 삽입·원점 잔재 때문에 엉뚱하게 커질 때가 있음).
 * 요소 95% 가 모여 있는 묶음을 기준으로 잡아, 원점 근처의 잔재 한두 개 때문에 도면이 점처럼 작아지는 일을 막는다.
 * 돌려주는 값은 viewBox 좌표(도면 y 뒤집힘).
 */
function contentBox(svgRoot) {
  // 구조: svg > g(y 뒤집기) > g#*Model_Space > g(엔티티)...
  const main = svgRoot.querySelector(':scope > g > g') || svgRoot.querySelector(':scope > g');
  if (!main) return null;
  const boxes = [];
  for (const g of main.children) {
    let b;
    try { b = g.getBBox(); } catch { continue; }
    if (!isFinite(b.width) || !isFinite(b.height) || (b.width === 0 && b.height === 0)) continue;
    boxes.push({ x: b.x, y: -(b.y + b.height), w: b.width, h: b.height, cx: b.x + b.width / 2, cy: -(b.y + b.height / 2) });
  }
  if (!boxes.length) return null;
  const med = (a) => { const s = [...a].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
  const mx = med(boxes.map((b) => b.cx)), my = med(boxes.map((b) => b.cy));
  boxes.sort((a, b) => Math.hypot(a.cx - mx, a.cy - my) - Math.hypot(b.cx - mx, b.cy - my));
  const keep = boxes.length < 10 ? boxes : boxes.slice(0, Math.ceil(boxes.length * 0.95));
  const x0 = Math.min(...keep.map((b) => b.x)), y0 = Math.min(...keep.map((b) => b.y));
  const x1 = Math.max(...keep.map((b) => b.x + b.w)), y1 = Math.max(...keep.map((b) => b.y + b.h));
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

const baseName = (n) => String(n || '도면').replace(/\.(dwg|dxf|pdf)$/i, '');

/**
 * ctx: { stage, content, labelLayer, tools, setHint, name }
 */
export async function openCad(bytes, ctx) {
  const { stage, content, labelLayer, tools, setHint } = ctx;
  setHint(t('도면을 읽는 중…'));
  const { svg, layers, entityLayer, units, xrefs, db } = await parse(bytes, ctx.name);
  const model = buildModel(db);

  // SVG 넣기 — 검은 바탕에 맞게 검은 선은 밝게, 선 굵기는 화면 기준 1px 로.
  const holder = el('div', 'cad');
  holder.innerHTML = svg
    .replace(/stroke="#000000"/g, 'stroke="#e6e6e6"')
    .replace(/stroke="black"/g, 'stroke="#e6e6e6"')
    .replace(/fill="#000000"/g, 'fill="#e6e6e6"')
    .replace('stroke-width="0.1%"', 'stroke-width="1"');
  const svgRoot = holder.querySelector('svg');
  content.innerHTML = '';
  content.appendChild(holder); // getBBox 를 쓰려면 화면에 붙어 있어야 한다
  const vb = contentBox(svgRoot) || svgRoot.viewBox.baseVal;
  if (!vb.width || !vb.height) throw new Error(t('도면에 그릴 내용이 없습니다(모델 공간이 비어 있음).'));
  const pad = Math.max(vb.width, vb.height) * 0.02;
  const vbox = { x: vb.x - pad, y: vb.y - pad, w: vb.width + pad * 2, h: vb.height + pad * 2 };
  svgRoot.setAttribute('viewBox', `${vbox.x} ${vbox.y} ${vbox.w} ${vbox.h}`);
  svgRoot.removeAttribute('preserveAspectRatio');
  const pxW = NOMINAL, pxH = NOMINAL * vbox.h / vbox.w;
  svgRoot.setAttribute('width', pxW);
  svgRoot.setAttribute('height', pxH);
  // 측정 그림용 겹침 SVG(같은 viewBox, y 뒤집기 없음 → 도면 y 는 -y)
  const overlay = svgEl('svg', { class: 'cad-overlay', viewBox: `${vbox.x} ${vbox.y} ${vbox.w} ${vbox.h}`, width: pxW, height: pxH });
  const og = svgEl('g', {});
  const findg = svgEl('g', { class: 'findg' });
  const diffg = svgEl('g', { class: 'diffg' });
  overlay.appendChild(diffg);
  overlay.appendChild(og);
  overlay.appendChild(findg);
  holder.appendChild(overlay);
  stage.setContentSize(pxW, pxH);
  stage.fit();
  if (xrefs.length) setTimeout(() => confirmBox(t('외부 참조(xref) 도면 {n}개가 이 파일에 포함되어 있지 않아 그 부분은 표시되지 않습니다: {names}\n\n원본 CAD에서 xref를 결합(bind)해 저장한 파일을 열면 전체가 보입니다.', { n: xrefs.length, names: xrefs.join(', ') }), t('닫기')), 400);
  const unitsPerPx = vbox.w / pxW; // 내용 좌표 1px = 도면 단위 몇 개

  // 레이어 ↔ 요소
  const byLayer = new Map();
  for (const g of svgRoot.querySelectorAll('g[id]')) {
    const layer = entityLayer.get(g.id);
    if (layer == null) continue;
    if (!byLayer.has(layer)) byLayer.set(layer, []);
    byLayer.get(layer).push(g);
  }
  const layerList = layers.length ? layers.map((l) => l.name) : [...byLayer.keys()];
  const hidden = new Set();

  // 단위
  let unitMm = UNIT_MM[units] || 1;
  let unitName = UNIT_NAME[units] || 'mm';

  // 끝점·중점·원중심·교차점 잡기(스냅)
  const snapIndex = makeSnap(model, { cell: Math.max(vbox.w, vbox.h) / 220 });
  function snap(pt) { // pt: overlay 좌표(도면 x, -도면 y)
    const tol = 16 / stage.transform.s * unitsPerPx; // 화면 16px
    const hit = snapIndex.find(pt.x, pt.y, tol);
    return hit ? { x: hit.x, y: hit.y, kind: hit.kind } : null;
  }

  // 측정: 겹침 SVG 좌표 = 도면 단위
  const measure = createMeasure({
    stage, labelLayer,
    locate(pt) {
      const x = vbox.x + pt.x * unitsPerPx, y = vbox.y + pt.y * unitsPerPx;
      const s = snap({ x, y }) || { x, y };
      return { key: 'cad', x: s.x, y: s.y, origin: { x: 0, y: 0 }, g: og, toContent: (p) => ({ x: (p.x - vbox.x) / unitsPerPx, y: (p.y - vbox.y) / unitsPerPx }), markerR: () => 4 / stage.transform.s * unitsPerPx };
    },
    mmPerUnit: () => unitMm,
    onChange() { if (mode !== 'find') updateTools(); },
  });
  stage.setTapHandler((pt) => {
    if (mode === 'find') return false;
    if (!measure.mode) return false;
    measure.addPoint(pt); return true;
  });

  // ── 도면 글자 찾기 ──────────────────────────────────────────────
  // SVG 의 <text> 를 화면 위치로 재어 두고(글자 크기·회전·블록 변환이 모두 반영된 위치), 찾은 곳에 형광 표시를 한다.
  let textEls = null;
  function collectTexts() {
    if (textEls) return textEls;
    textEls = [];
    const rootCTM = svgRoot.getCTM();
    const inv = rootCTM ? rootCTM.inverse() : null;
    for (const e of svgRoot.querySelectorAll('text')) {
      const text = (e.textContent || '').replace(/\s+/g, ' ').trim();
      if (!text) continue;
      let x, y, w, h;
      try {
        const b = e.getBBox();
        const m = e.getCTM();
        if (!b.width || !b.height || !m || !inv) continue;
        const corners = [[b.x, b.y], [b.x + b.width, b.y], [b.x, b.y + b.height], [b.x + b.width, b.y + b.height]]
          .map(([px, py]) => new DOMPoint(px, py).matrixTransform(m).matrixTransform(inv));
        x = Math.min(...corners.map((p) => p.x));
        y = Math.min(...corners.map((p) => p.y));
        w = Math.max(...corners.map((p) => p.x)) - x;
        h = Math.max(...corners.map((p) => p.y)) - y;
      } catch { continue; }
      if (!w || !h) continue;
      textEls.push({ el: e, text, x, y, w, h });
    }
    return textEls;
  }
  const norm = (s) => String(s).toLowerCase().replace(/\s+/g, '');
  let findHits = [], findIdx = -1, findQuery = '';
  function findText(q) {
    const needle = norm(q);
    findHits = [];
    if (!needle) return findHits;
    for (const it of collectTexts()) {
      const hay = norm(it.text);
      let at = hay.indexOf(needle);
      while (at >= 0) {
        // 형광은 글자 전체에 친다(글자 조각 위치를 정확히 나누기 어려움).
        findHits.push({ ...it, at });
        at = hay.indexOf(needle, at + needle.length);
      }
    }
    return findHits;
  }
  function drawFind() {
    findg.innerHTML = '';
    findHits.forEach((h, i) => {
      const r = svgEl('rect', {
        x: h.x - h.w * 0.04, y: h.y - h.h * 0.18, width: h.w * 1.12, height: h.h * 1.36,
        class: 'findhit' + (i === findIdx ? ' cur' : ''),
        rx: Math.min(h.h * 0.2, 6),
      });
      findg.appendChild(r);
    });
  }
  function centerOn(box) {
    const r = document.getElementById('stage').getBoundingClientRect();
    const cx = (box.x + box.w / 2 - vbox.x) / unitsPerPx, cy = (box.y + box.h / 2 - vbox.y) / unitsPerPx;
    const s = Math.min(Math.max(stage.transform.s, 0.16), 0.3);
    stage.set({ s, tx: r.width / 2 - cx * s, ty: r.height / 2 - cy * s });
  }
  function showFindHit(d = 0) {
    if (!findHits.length) return;
    if (findIdx < 0) findIdx = 0;
    else findIdx = (findIdx + d + findHits.length) % findHits.length;
    drawFind();
    centerOn(findHits[findIdx]);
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
    if (!textEls || !textEls.length) {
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
    let bytes2;
    try { bytes2 = await files.readFile(f.uri); } catch (e) { toast(t('파일을 읽지 못했습니다: ') + (e.message || e)); return; }
    if (!/\.(dwg|dxf)$/i.test(f.name)) { toast(t('DWG·DXF 도면끼리 비교할 수 있습니다.')); return; }
    setHint(t('도면을 비교하는 중…'));
    try {
      const other = await parse(bytes2, f.name);
      const otherModel = buildModel(other.db);
      diff = diffModels(otherModel, model); // 고른 도면 = 구 도면, 지금 열린 도면 = 신 도면
      stage.fit();
      diffName = baseName(f.name);
      holder.classList.add('diffbase');
      diffg.innerHTML = '';
      const px = (n) => n / stage.transform.s * unitsPerPx;
      drawDiff(diffg, diff, px);
      if (legend) legend.remove();
      legend = diffLegend(diff, endDiff, diffName, baseName(ctx.name));
      document.getElementById('stage').appendChild(legend);
      requestAnimationFrame(() => stage.fit());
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
    diffg.innerHTML = '';
    holder.classList.remove('diffbase');
    if (legend) { legend.remove(); legend = null; }
    setHint('');
    updateTools();
  }

  // ── 수량 산출표 / 3D ────────────────────────────────────────────
  function quantity() {
    const tables = qtyTables(model, unitMm);
    showQty({ tables, name: ctx.name, unitName, shareNameBase: baseName(ctx.name) + '-수량산출표' });
  }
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
      k.onclick = () => { const c = measure.focus(i); if (c) centerOn({ x: vbox.x + c.x * unitsPerPx, y: vbox.y + c.y * unitsPerPx, w: 0, h: 0 }); };
      row.appendChild(k);
      const v = el('div', 'mval', it.value);
      row.appendChild(v);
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
      const pts = it.item.pts.map((p) => `(${(p.x).toFixed(1)} ${(p.y).toFixed(1)})`).join(' ');
      rows.push([kindName(it.kind), it.value.replace(/,/g, ' '), `"${pts}"`].join(','));
    }
    const text = '\ufeff' + [t('도면') + ',' + ctx.name, t('단위') + ',' + unitName, '', ...rows].join('\r\n');
    const out = await files.pickSave(baseName(ctx.name) + '-측정목록.csv', 'text/csv');
    if (!out) return;
    await files.writeFile(out.uri, new TextEncoder().encode(text), out.name);
    toast(t('측정 목록을 저장했습니다: ') + out.name);
  }

  // 도구 막대
  const btn = (label, icon, on, cls) => { const b = el('button', 'tool' + (cls ? ' ' + cls : '')); b.innerHTML = `<span class="ic">${ico(icon)}</span>${label}`; b.onclick = on; return b; };
  let mode = null; // null | 'find'
  function setMode(m) {
    if (measure.mode) measure.setMode(null);
    if (m !== 'find') { findHits = []; findIdx = -1; findg.innerHTML = ''; }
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
    tools.appendChild(btn(t('수량'), 'Σ', quantity));
    tools.appendChild(btn(t('3D'), '◫', view3d));
    tools.appendChild(btn(t('비교'), '⇄', compare, diff ? 'on' : ''));
    tools.appendChild(btn(t('레이어'), '☰', showLayers));
    tools.appendChild(btn(t('맞춤'), '⤢', () => stage.fit()));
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
    for (const [layer, els] of byLayer) for (const g of els) g.style.display = hidden.has(layer) ? 'none' : '';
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
  toast(t('도면 단위: {u} (단위 버튼으로 변경)', { u: unitName }));

  return {
    type: 'cad',
    dirty: () => false,
    async more() {
      const pick = await menu([
        { label: t('도면에서 글자 찾기'), icon: '🔍', id: 'find' },
        { label: t('수량 산출표'), icon: 'Σ', id: 'qty' },
        { label: t('3D 보기'), icon: '◫', id: '3d' },
        { label: t('도면 비교(개정 전후)'), icon: '⇄', id: 'diff' },
        { label: t('측정 목록'), icon: '☰', id: 'list' },
        '-',
        { label: t('측정 모두 지우기'), icon: '🧹', id: 'clear' },
        { label: t('도면 정보'), icon: 'ℹ', id: 'info' },
      ], t('더보기'));
      if (!pick) return;
      if (pick.id === 'find') startFind();
      if (pick.id === 'qty') quantity();
      if (pick.id === '3d') view3d();
      if (pick.id === 'diff') compare();
      if (pick.id === 'list') measureList();
      if (pick.id === 'clear') { measure.clear(); if (diff) endDiff(); }
      if (pick.id === 'info') await ask(ctx.name, [
        { name: 'a', label: t('크기(도면 단위)'), value: `${vb.width.toFixed(1)} × ${vb.height.toFixed(1)} ${unitName}` },
        { name: 'b', label: t('레이어 수'), value: String(layerList.length) },
        { name: 'c', label: t('요소 수'), value: String(entityLayer.size) },
        { name: 'd', label: t('블록(기구) 수'), value: String(model.items.filter((i) => i.type === 'INSERT' || i.type === 'DIMENSION').length) },
        { name: 'e', label: t('찾을 수 있는 글자'), value: String(collectTexts().length) },
      ], t('닫기'));
    },
    destroy() {
      measure.clear(); setMode(null); endDiff();
      if (legend) legend.remove();
      content.innerHTML = ''; labelLayer.innerHTML = ''; stage.setTapHandler(null); stage.setDrawHandler(null);
    },
  };
}
