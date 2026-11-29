// ===== 프로젝트 범례 =====
import React from 'react';
import * as G from './geom.js';

const LIB = 'eumcad.legends';
export function loadLegendLib() { try { const o = JSON.parse(localStorage.getItem(LIB)); return o && typeof o === 'object' ? o : {}; } catch { return {}; } }
export function saveLegendLib(lib) { try { localStorage.setItem(LIB, JSON.stringify(lib)); } catch {} }
export const newLegend = (name) => ({ name: name || '새 프로젝트', strict: false, items: [] });

// 범례 항목의 실제 크기(축척 적용)
export function itemSize(it) {
  const b = G.extents(it.def.ents); if (!b) return '?';
  const k = it.sc || 1; return `${G.fmt((b.x2 - b.x1) * k, 0)}×${G.fmt((b.y2 - b.y1) * k, 0)}`;
}
// 기호 정의 정리: 중심을 기준점으로
export function normDef(ents, base) {
  const clean = ents.map((e) => { const n = JSON.parse(JSON.stringify(e)); delete n.gid; n.layer = n.layer || '0'; return n; });
  if (base) return { base, ents: clean };
  const b = G.extents(clean) || { x1: 0, y1: 0, x2: 0, y2: 0 };
  return { base: { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 }, ents: clean };
}

export function Thumb({ def, size = 60 }) {
  const ents = def.ents || []; const b = G.extents(ents) || { x1: -1, y1: -1, x2: 1, y2: 1 };
  const k = (size * 0.74) / Math.max(b.x2 - b.x1 || 1, b.y2 - b.y1 || 1), c = size / 2;
  const X = (q) => (c + (q.x - (b.x1 + b.x2) / 2) * k).toFixed(1), Y = (q) => (c - (q.y - (b.y1 + b.y2) / 2) * k).toFixed(1);
  const parts = [], fills = [], texts = [];
  for (const e of ents) for (const p of G.prims(e, ents)) {
    if (p.k === 'line') parts.push(`M${X(p.a)} ${Y(p.a)}L${X(p.b)} ${Y(p.b)}`);
    else if (p.k === 'poly') parts.push('M' + p.pts.map((q) => `${X(q)} ${Y(q)}`).join('L') + (p.closed ? 'Z' : ''));
    else if (p.k === 'fill') fills.push('M' + p.pts.map((q) => `${X(q)} ${Y(q)}`).join('L') + 'Z');
    else if (p.k === 'circle' || p.k === 'arc') { const pts = G.sampleArc(p.c, p.r, p.k === 'circle' ? 0 : p.a1, p.k === 'circle' ? Math.PI * 2 : p.a2, 24); parts.push('M' + pts.map((q) => `${X(q)} ${Y(q)}`).join('L')); }
    else if (p.k === 'text' && p.h * k > 3) texts.push(<text key={texts.length} x={X(p.p)} y={Y(p.p)} fontSize={p.h * k} textAnchor={p.align === 'center' ? 'middle' : 'start'} fill="currentColor">{p.text}</text>);
  }
  return <svg viewBox={`0 0 ${size} ${size}`} width={size} height={size} aria-hidden="true"><path d={fills.join(' ')} fill="currentColor" stroke="none" /><path d={parts.join(' ')} fill="none" stroke="currentColor" strokeWidth="1.2" />{texts}</svg>;
}

export function LegendPanel({ legend, lib, busy, onSwitch, onNew, onDelete, onRename, onStrict, onEdit, onRemove, onInsert, onAdd, onTable, onCheck, onExport }) {
  const names = Object.keys(lib);
  return (
    <div className="pane legend">
      <div className="lgtop">
        <label className="fld"><span>프로젝트 범례</span>
          <select value={legend ? legend.name : ''} onChange={(e) => (e.target.value === '__new' ? onNew() : onSwitch(e.target.value || null))}>
            <option value="">(범례 사용 안 함)</option>
            {names.map((n) => <option key={n} value={n}>{n} ({lib[n].items.length})</option>)}
            <option value="__new">+ 새 프로젝트 범례…</option>
          </select>
        </label>
        {legend && <div className="row"><button onClick={onRename}>이름 바꾸기</button><button onClick={onExport}>범례 파일 저장</button><button className="danger" onClick={onDelete}>삭제</button></div>}
      </div>
      {!legend && (
        <div className="lgempty">
          <p>프로젝트마다 범례표를 정해 두면 그 프로젝트 도면은 범례 기호로만 그려집니다. 기호 삽입 창과 캐디가 범례를 먼저 씁니다.</p>
          <button className="pri" onClick={onNew}>새 프로젝트 범례 만들기</button>
          <button onClick={() => onAdd('json')}>범례 파일(JSON) 불러오기</button>
        </div>
      )}
      {legend && (<>
        <label className="fld chk"><input type="checkbox" checked={!!legend.strict} onChange={(e) => onStrict(e.target.checked)} /> 범례 기호만 쓰기 (다른 기호 숨김, 캐디도 범례만 사용)</label>
        <div className="lgadd">
          <span className="mut">범례 기호 추가</span>
          <div className="row wrap">
            <button onClick={() => onAdd('photo')} disabled={busy}>{busy ? '사진 읽는 중…' : '범례표 사진'}</button>
            <button onClick={() => onAdd('dxf')}>DXF·DWG 블록</button>
            <button onClick={() => onAdd('sel')}>선택한 객체</button>
            <button onClick={() => onAdd('lib')}>기호 모음</button>
            <button onClick={() => onAdd('json')}>범례 파일</button>
          </div>
        </div>
        {!legend.items.length && <p className="note">아직 기호가 없습니다. 범례표를 사진으로 찍어 올리거나, 회사 범례 DXF·DWG의 블록을 불러오거나, 도면에 그린 기호를 선택해서 추가하세요.</p>}
        <ul className="lglist">
          {legend.items.map((it, i) => (
            <li key={it.name + i}>
              <button className="lgsym" title="도면에 삽입" onClick={() => onInsert(it)}><Thumb def={it.def} size={44} /></button>
              <div className="lgtxt">
                <input defaultValue={it.name} key={'n' + it.name} aria-label="기호 이름" onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== it.name) onEdit(i, { name: v }); }} />
                <input defaultValue={it.desc || ''} key={'d' + it.name + (it.desc || '')} placeholder="설명·규격" aria-label="설명" onBlur={(e) => e.target.value !== (it.desc || '') && onEdit(i, { desc: e.target.value })} />
              </div>
              <label className="lgsc" title="삽입 축척"><span>축척</span><input type="number" step="any" defaultValue={it.sc || 1} key={'s' + it.name + it.sc} onBlur={(e) => { const v = +e.target.value; if (v > 0 && v !== it.sc) onEdit(i, { sc: v }); }} /></label>
              <button className="lb" title="범례에서 빼기" aria-label="범례에서 빼기" onClick={() => onRemove(i)}>✕</button>
            </li>
          ))}
        </ul>
        {legend.items.length > 0 && <div className="row wrap"><button className="pri" onClick={onTable}>범례표 도면에 넣기</button><button onClick={onCheck}>범례 검사</button></div>}
        <p className="note">기호를 누르면 도면에 삽입합니다. 축척은 기호 원본 크기에 곱하는 값입니다(사진·기호 모음에서 온 기호는 약 10 단위 크기).</p>
      </>)}
    </div>
  );
}
