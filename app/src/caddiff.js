// 도면 개정 비교: 구 도면에는 있고 신 도면에는 없는 요소(삭제=빨강)와
// 신 도면에만 있는 요소(추가=초록)를 겹쳐 그린다. 유지된 요소는 바탕 도면(회색)으로 보인다.
import { svgEl } from './measure.js';
import { t } from './i18n.js';
import { el } from './ui.js';

const STYLE = {
  add: { color: '#22e07a', cls: 'diff-add' },
  del: { color: '#ff5566', cls: 'diff-del' },
};

function drawItem(g, it, style, px) {
  const color = style.color;
  // 겹침 SVG 는 non-scaling-stroke 라 굵기는 화면 px 로 준다(좌표는 도면 단위).
  const w = 2.2;
  const g1 = svgEl('g', { class: style.cls });
  for (const s of it.geo.segs) {
    g1.appendChild(svgEl('line', {
      x1: s[0], y1: -s[1], x2: s[2], y2: -s[3],
      stroke: color, 'stroke-width': w, 'stroke-linecap': 'round', 'vector-effect': 'non-scaling-stroke',
    }));
  }
  for (const c of it.geo.circles) {
    g1.appendChild(svgEl('circle', {
      cx: c.cx, cy: -c.cy, r: c.r, fill: 'none', stroke: color, 'stroke-width': w, 'vector-effect': 'non-scaling-stroke',
    }));
  }
  for (const p of it.geo.pts) {
    g1.appendChild(svgEl('circle', { cx: p.x, cy: -p.y, r: px(3), fill: color }));
  }
  for (const tx of it.geo.texts) {
    if (!tx.text) continue;
    const fs = Math.max(tx.h || 2.5, px(3));
    const mark = svgEl('text', {
      x: tx.x, y: -tx.y, 'font-size': fs, fill: color, stroke: 'none', 'font-weight': '700',
      'paint-order': 'stroke', 'stroke-width': Math.max(0.5, fs * 0.12), 'stroke-color': '#10161c',
    });
    mark.textContent = tx.text;
    g1.appendChild(mark);
  }
  // INSERT 는 삽입점에 표시를 하나 찍어 눈에 띄게 한다.
  if (it.type === 'INSERT' || it.type === 'DIMENSION') {
    for (const ins of it.geo.inserts.length ? it.geo.inserts : []) {
      const r = px(5);
      g1.appendChild(svgEl('circle', { cx: ins.x, cy: -ins.y, r, fill: 'none', stroke: color, 'stroke-width': 1.6, 'vector-effect': 'non-scaling-stroke' }));
    }
  }
  g.appendChild(g1);
}

/** 겹침 SVG 그룹(og)에 추가·삭제 요소를 그린다. px(n) 은 화면 n px 를 도면 단위로 바꾼다. */
export function drawDiff(g, diff, px) {
  const added = svgEl('g', { class: 'diff-layer' });
  const removed = svgEl('g', { class: 'diff-layer' });
  for (const it of diff.removed) drawItem(removed, it, STYLE.del, px);
  for (const it of diff.added) drawItem(added, it, STYLE.add, px);
  g.appendChild(removed);
  g.appendChild(added);
  return g;
}

/** 화면 위에 비교 결과 요약(범례)을 띄운다. */
export function diffLegend(diff, onClose, oldName, newName) {
  const box = el('div', 'diff-legend');
  const row = (color, label, n) => {
    const r = el('div', 'diff-row');
    const dot = el('span', 'diff-dot');
    dot.style.background = color;
    r.append(dot, el('span', 'diff-label', label), el('b', null, String(n)));
    box.appendChild(r);
  };
  const head = el('div', 'diff-head');
  head.appendChild(el('span', null, t('도면 비교')));
  const x = el('button', 'diff-x', '✕');
  x.onclick = onClose;
  head.appendChild(x);
  box.appendChild(head);
  if (oldName && newName) box.appendChild(el('div', 'diff-names', `${oldName} → ${newName}`));
  row(STYLE.add.color, t('추가됨'), diff.added.length);
  row(STYLE.del.color, t('삭제됨'), diff.removed.length);
  row('#9aa4ad', t('유지됨'), diff.same);
  return box;
}
