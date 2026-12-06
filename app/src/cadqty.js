// 수량 산출표: 블록(INSERT) 개수, 레이어별 선·호 길이, 레이어별 닫힌 영역 면적 → 표·CSV·PDF.
// 전체 도면과 선택 영역(드래그한 사각형) 두 가지로 낼 수 있다.
import { PDFDocument, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { t } from './i18n.js';
import { el, toast } from './ui.js';
import * as files from './files.js';
import { quantities } from './cadgeo.js';

/** 도면 단위 → m / ㎡ 로 바꾼 표 데이터. region(도면 좌표)을 주면 그 안쪽만 집계한다. */
export function qtyTables(model, unitMm, region) {
  const q = quantities(model, region);
  const k = (unitMm || 1) / 1000; // 도면 단위 → m
  const blocks = q.blocks.map((b) => ({ name: b.name, count: b.count, layers: [...b.layers].join(', ') }));
  const layers = q.layers.map((l) => ({ name: l.name, len: l.len * k, area: l.area * k * k, lines: l.lines, areas: l.areas }));
  const totals = {
    blocks: blocks.reduce((s, b) => s + b.count, 0),
    len: layers.reduce((s, l) => s + l.len, 0),
    area: layers.reduce((s, l) => s + l.area, 0),
  };
  const regionOut = region ? { x0: region.x0, y0: region.y0, x1: region.x1, y1: region.y1, w: (region.x1 - region.x0) * k, h: (region.y1 - region.y0) * k } : null;
  return { blocks, layers, totals, region: regionOut };
}

const m = (v) => (v >= 1000 ? (v / 1000).toFixed(3) + ' km' : v.toFixed(2) + ' m');
const m2 = (v) => v.toFixed(2) + ' ㎡';
const regionNote = () => t('선택한 사각형 안쪽만 집계했습니다. 선·호는 사각형에 잘린 길이, 면적은 사각형과 겹치는 부분, 블록은 삽입점이 영역 안에 있는 것만입니다.');

export function qtyCsv({ blocks, layers, region }, name, unitName) {
  const rows = [];
  const cell = (v) => {
    const s = String(v == null ? '' : v);
    return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  rows.push(['도면', name || '', '단위', unitName || 'mm'].map(cell).join(','));
  if (region) {
    rows.push([t('집계 범위'), t('선택 영역')].map(cell).join(','));
    rows.push([t('영역 크기'), `${region.w.toFixed(2)} m × ${region.h.toFixed(2)} m`].map(cell).join(','));
    rows.push([t('집계 기준'), regionNote()].map(cell).join(','));
  } else {
    rows.push(t('집계 범위') + ',' + t('전체 도면'));
  }
  rows.push('');
  rows.push(['블록(기구) 수량'].map(cell).join(','));
  rows.push(['블록 이름', '개수', '레이어'].map(cell).join(','));
  for (const b of blocks) rows.push([b.name, b.count, b.layers].map(cell).join(','));
  rows.push('');
  rows.push(['레이어별 선·호 길이'].map(cell).join(','));
  rows.push(['레이어', '길이(m)', '요소 수'].map(cell).join(','));
  for (const l of layers) rows.push([l.name, l.len.toFixed(3), l.lines].map(cell).join(','));
  rows.push('');
  rows.push(['레이어별 닫힌 영역 면적'].map(cell).join(','));
  rows.push(['레이어', '면적(㎡)', '영역 수'].map(cell).join(','));
  for (const l of layers) rows.push([l.name, l.area.toFixed(3), l.areas].map(cell).join(','));
  return '\ufeff' + rows.join('\r\n');
}

/** 수량 산출표를 PDF(A4)로. 한글 글꼴을 넣어 표를 그린다. */
export async function qtyPdf(tables, name, unitName) {
  let fontBytes = null;
  try {
    fontBytes = new Uint8Array(await (await fetch('./NotoSansKR-sub.ttf')).arrayBuffer());
  } catch { /* 글꼴이 없으면 영문 글꼴로 */ }
  const doc = await PDFDocument.create();
  doc.registerFontkit(fontkit);
  const font = fontBytes ? await doc.embedFont(fontBytes, { subset: false }) : await doc.embedFont('Helvetica');
  const W = 595.28, H = 841.89, M = 48;
  let page = doc.addPage([W, H]);
  let y = H - M;
  const text = (s, size = 10, x = M, color = rgb(0.1, 0.1, 0.1)) => {
    if (y < M + 40) { page = doc.addPage([W, H]); y = H - M; }
    page.drawText(String(s), { x, y, size, font, color });
  };
  const title = (s) => { text(s, 14, M, rgb(0.05, 0.05, 0.05)); y -= 4; };
  const rule = () => {
    page.drawLine({ start: { x: M, y }, end: { x: W - M, y }, thickness: 0.6, color: rgb(0.8, 0.8, 0.8) });
    y -= 6;
  };
  title(t('수량 산출표') + (tables.region ? ' · ' + t('선택 영역') : ''));
  text((name || '') + '   ·   ' + t('도면 단위') + ': ' + (unitName || 'mm'), 9, M, rgb(0.35, 0.35, 0.35));
  y -= 6;
  if (tables.region) text(t('영역 크기') + ': ' + tables.region.w.toFixed(2) + ' m × ' + tables.region.h.toFixed(2) + ' m', 9, M, rgb(0.35, 0.35, 0.35));
  y -= 6;
  rule();
  title(t('블록(기구) 수량') + '  ' + tables.totals.blocks + t('개'));
  if (!tables.blocks.length) text(t('블록(INSERT)이 없습니다'), 9, M, rgb(0.45, 0.45, 0.45));
  for (const b of tables.blocks) text(`${b.name}   × ${b.count}   (${b.layers})`, 10);
  y -= 8; rule();
  title(t('레이어별 선·호 길이'));
  if (!tables.layers.length) text(t('선·호가 없습니다'), 9, M, rgb(0.45, 0.45, 0.45));
  for (const l of tables.layers) text(`${l.name}   ${m(l.len)}   · ${l.lines}${t('개')}`, 10);
  text(t('합계') + ': ' + m(tables.totals.len), 10, M, rgb(0.06, 0.06, 0.06));
  y -= 8; rule();
  title(t('레이어별 닫힌 영역 면적'));
  if (!tables.layers.some((l) => l.area > 0)) text(t('닫힌 영역이 없습니다'), 9, M, rgb(0.45, 0.45, 0.45));
  for (const l of tables.layers.filter((x) => x.area > 0)) text(`${l.name}   ${m2(l.area)}   · ${l.areas}${t('개')}`, 10);
  text(t('합계') + ': ' + m2(tables.totals.area), 10, M, rgb(0.06, 0.06, 0.06));
  y -= 14;
  if (tables.region) { text(regionNote(), 8, M, rgb(0.5, 0.5, 0.5)); y -= 10; }
  text(t('이음뷰어로 도면에서 자동 집계한 값입니다. 블록 안의 선은 레이어 길이에 넣지 않았습니다.'), 8, M, rgb(0.5, 0.5, 0.5));
  return doc.save();
}

/** 표를 아래에서 올라오는 패널로 보여 준다. region·onRegion·onAll 을 주면 영역 선택 단추가 붙는다. */
export function showQty({ tables, name, unitName, shareNameBase, region, onRegion, onAll }) {
  const back = el('div', 'backdrop');
  const panel = el('div', 'panel');
  const head = el('div', 'panel-head');
  head.appendChild(el('span', null, t('수량 산출표') + (region ? ' · ' + t('선택 영역') : '')));
  const close = el('button', 'btn', t('닫기'));
  close.onclick = () => back.remove();
  head.appendChild(close);
  panel.appendChild(head);

  const list = el('div', 'panel-list');
  if (region) {
    const box = el('div', 'qty-region');
    box.appendChild(el('div', 'qty-region-title', t('선택 영역') + ` · ${region.w.toFixed(2)} m × ${region.h.toFixed(2)} m`));
    box.appendChild(el('div', 'qty-note', regionNote()));
    list.appendChild(box);
  }
  const sec = (title, note) => {
    const h = el('div', 'qty-sec');
    h.appendChild(el('div', 'qty-h', title));
    if (note) h.appendChild(el('div', 'qty-note', note));
    list.appendChild(h);
    return h;
  };
  const table = (cols, rows) => {
    const tb = el('table', 'qty');
    const tr = el('tr');
    for (const c of cols) tr.appendChild(el('th', null, c));
    tb.appendChild(tr);
    for (const r of rows) {
      const row = el('tr');
      for (const c of r) row.appendChild(el('td', null, String(c)));
      tb.appendChild(row);
    }
    list.appendChild(tb);
    return tb;
  };
  sec(t('블록(기구) 수량') + ' · ' + t('{n}개', { n: tables.totals.blocks }));
  if (tables.blocks.length) table([t('블록 이름'), t('개수'), t('레이어')], tables.blocks.map((b) => [b.name, b.count, b.layers]));
  else list.appendChild(el('div', 'qty-empty', t(region ? '선택 영역에 블록이 없습니다' : '도면에 블록(INSERT)이 없습니다')));
  sec(t('레이어별 선·호 길이') + ' · ' + m(tables.totals.len));
  if (tables.layers.length) table([t('레이어'), t('길이'), t('요소')], tables.layers.map((l) => [l.name, m(l.len), l.lines]));
  else list.appendChild(el('div', 'qty-empty', t('선·호가 없습니다')));
  sec(t('레이어별 닫힌 영역 면적') + ' · ' + m2(tables.totals.area), t(region ? '' : '닫힌 폴리선·원의 면적을 더한 값입니다(겹치는 영역은 두 번 더해질 수 있음).'));
  const areaRows = tables.layers.filter((l) => l.area > 0);
  if (areaRows.length) table([t('레이어'), t('면적'), t('영역')], areaRows.map((l) => [l.name, m2(l.area), l.areas]));
  else list.appendChild(el('div', 'qty-empty', t('닫힌 폴리선·원이 없습니다')));
  panel.appendChild(list);

  if (onRegion || onAll) {
    const pickRow = el('div', 'qty-modes');
    if (onRegion) {
      const rb = el('button', 'btn', t('영역 선택'));
      rb.onclick = () => { back.remove(); onRegion(); };
      pickRow.appendChild(rb);
    }
    if (onAll) {
      const all = el('button', 'btn' + (region ? '' : ' primary'), t('전체 도면'));
      all.onclick = () => { back.remove(); onAll(); };
      pickRow.appendChild(all);
    }
    panel.appendChild(pickRow);
  }

  const foot = el('div', 'panel-foot');
  const csv = el('button', 'btn', t('CSV 저장'));
  csv.onclick = async () => {
    const text = qtyCsv(tables, name, unitName);
    const out = await files.pickSave((shareNameBase || '수량산출표') + '.csv', 'text/csv');
    if (!out) return;
    await files.writeFile(out.uri, new TextEncoder().encode(text), out.name);
    toast(t('CSV로 저장했습니다: ') + out.name);
  };
  const pdf = el('button', 'btn primary', t('PDF 저장'));
  pdf.onclick = async () => {
    try {
      const bytes = await qtyPdf(tables, name, unitName);
      const out = await files.pickSave((shareNameBase || '수량산출표') + '.pdf', 'application/pdf');
      if (!out) return;
      await files.writeFile(out.uri, bytes, out.name);
      toast(t('PDF로 저장했습니다: ') + out.name);
    } catch (e) { toast(t('PDF를 만들지 못했습니다: ') + (e.message || e)); }
  };
  foot.append(csv, pdf);
  panel.appendChild(foot);
  back.appendChild(panel);
  back.onclick = (e) => { if (e.target === back) back.remove(); };
  document.body.appendChild(back);
  requestAnimationFrame(() => back.classList.add('show'));
  return back;
}
