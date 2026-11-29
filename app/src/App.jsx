import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as G from './geom.js';
import * as M from './modify.js';
import * as SY from './symbols.js';
import { toDXF, parseDXF, decodeDXF } from './dxf.js';
import { toPDF } from './pdf.js';
import { toSVG, toPNG, drawPrimsTo, styleOf, getBatches, drawBatches } from './export.js';
import { askCaddy, localCaddy, askLegend } from './ai.js';
const AI_MODELS = [
  { id: 'auto', label: '자동 (복잡한 작업용 기본)', short: '자동', tier: 'complex' },
  { id: 'opus', label: 'Claude Opus 5.5 — 고성능', short: 'Opus 5.5', tier: 'complex', model: 'claude-opus-5-5' },
  { id: 'sonnet', label: 'Claude Sonnet 5.5 — 균형', short: 'Sonnet 5.5', tier: 'default', model: 'claude-sonnet-5-5' },
  { id: 'haiku', label: 'Claude Haiku 5.5 — 빠름', short: 'Haiku 5.5', tier: 'quick', model: 'claude-haiku-5-5' },
  { id: 'fable', label: 'Claude Fable 5.2 — 최상위', short: 'Fable 5.2', tier: 'complex', model: 'claude-fable-5-2' },
  { id: 'quick', label: '빠른 등급 (자동 선택)', short: '빠름', tier: 'quick' },
];
import { LegendPanel, Thumb, loadLegendLib, saveLegendLib, newLegend, normDef, itemSize } from './legend.jsx';
import { CMD, ALIAS, RIBBON, VIEW_LABEL, ICON, SNAPNAME } from './commands.js';

const STORE = 'eumcad.v2';
const EMPTY = [];
const LT_NAMES = { solid: '실선', dash: '파선', center: '1점쇄선', phantom: '2점쇄선', dot: '점선' };
const ACI9 = ['#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ffffff', '#808080', '#c0c0c0'];
const DEF_LAYERS = [
  { name: '0', color: '#ffffff', lt: 'solid', lw: 0.25 },
  { name: '외형선', color: '#ffffff', lt: 'solid', lw: 0.5 },
  { name: '숨은선', color: '#ffff00', lt: 'dash', lw: 0.35 },
  { name: '중심선', color: '#ff0000', lt: 'center', lw: 0.25 },
  { name: '가상선', color: '#ff00ff', lt: 'phantom', lw: 0.25 },
  { name: '치수', color: '#00ffff', lt: 'solid', lw: 0.25 },
  { name: '문자', color: '#00ff00', lt: 'solid', lw: 0.25 },
  { name: '해치', color: '#808080', lt: 'solid', lw: 0.18 },
  { name: '가는선', color: '#c0c0c0', lt: 'solid', lw: 0.18 },
  { name: '도면틀', color: '#ffffff', lt: 'solid', lw: 0.5 },
  { name: '채움', color: '#808080', lt: 'solid', lw: 0.18 },
].map((l) => ({ visible: true, locked: false, ...l }));
const TYPE_K = SY.TYPE_K;
const DWG_VER = { AC1012: 'R13', AC1014: 'R14', AC1015: '2000', AC1018: '2004', AC1021: '2007', AC1024: '2010', AC1027: '2013', AC1032: '2018 이후' };
const niceH = (v) => { const p = Math.pow(10, Math.floor(Math.log10(v))); const m = v / p; return (m < 1.5 ? 1 : m < 3.5 ? 2.5 : m < 7.5 ? 5 : 10) * p; };
const coarse = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer:coarse)').matches;
const EXAMPLES = [
  '가로 120 세로 80 플레이트에 모서리마다 M5 구멍 4개, 가운데 지름 30 구멍, 치수까지',
  '10m × 8m 원룸 평면도 (벽 두께 200, 문·창문)',
  '외경 60 내경 30 두께 10 와셔의 정면도와 단면도 (해치)',
  '외경 100 플랜지, PCD 85에 Ø10 구멍 12개',
  '40평 전원주택 평면도 (방 3 · 욕실 2 · 거실 · 주방)',
  '사무실 6m×5m 천장에 LED 평판등 6개와 콘센트 배치',
  '구멍 위치에 위치도 공차와 데이텀 넣어줘',
];

function loadDoc() { try { const s = JSON.parse(localStorage.getItem(STORE)); if (s && Array.isArray(s.ents)) return s; } catch {} return null; }
function sampleDoc() {
  const id = 'plate';
  return {
    name: '예시 도면', curLayer: '외형선', layers: DEF_LAYERS, blocks: {},
    ents: [
      { id, type: 'poly', layer: '외형선', closed: true, pts: [{ x: 0, y: 0 }, { x: 120, y: 0 }, { x: 120, y: 80 }, { x: 0, y: 80 }] },
      { id: 'h0', type: 'circle', layer: '외형선', c: { x: 60, y: 40 }, r: 15 },
      ...[[10, 10], [110, 10], [110, 70], [10, 70]].map(([x, y], i) => ({ id: 'm' + i, type: 'circle', layer: '외형선', c: { x, y }, r: 2.75 })),
      { id: 'cl1', type: 'line', layer: '중심선', p1: { x: 40, y: 40 }, p2: { x: 80, y: 40 } },
      { id: 'cl2', type: 'line', layer: '중심선', p1: { x: 60, y: 20 }, p2: { x: 60, y: 60 } },
      { id: 'd1', type: 'dim', layer: '치수', kind: 'horizontal', th: 3.5, a: { x: 0, y: 0, ref: { id, key: 'v0' } }, b: { x: 120, y: 0, ref: { id, key: 'v1' } }, off: -14 },
      { id: 'd2', type: 'dim', layer: '치수', kind: 'vertical', th: 3.5, a: { x: 120, y: 0, ref: { id, key: 'v1' } }, b: { x: 120, y: 80, ref: { id, key: 'v2' } }, off: 14 },
      { id: 'd3', type: 'dim', layer: '치수', kind: 'diameter', th: 3.5, ref: 'h0', angle: Math.PI / 4 },
      { id: 'l1', type: 'leader', layer: '치수', pts: [{ x: 111.9, y: 71.9 }, { x: 125, y: 92 }, { x: 132, y: 92 }], text: '4-M5', h: 3.5 },
      { id: 't1', type: 'text', layer: '문자', p: { x: 0, y: 100 }, h: 6, text: '예시: 플레이트 120×80 — 꼭짓점을 끌면 치수가 따라옵니다', rot: 0 },
    ],
  };
}

export default function App() {
  const cvRef = useRef(null), wrapRef = useRef(null), cmdRef = useRef(null), fileRef = useRef(null), fileMode = useRef('open'), coordRef = useRef(null), chatRef = useRef(null);
  const S = useRef(null);
  if (!S.current) {
    const d = loadDoc() || sampleDoc();
    S.current = {
      ents: d.ents, layers: d.layers?.length ? d.layers.map((l) => ({ lt: 'solid', lw: 0.25, visible: true, locked: false, ...l })) : DEF_LAYERS, curLayer: d.curLayer || '0', name: d.name || '새 도면', blocks: d.blocks || {}, legend: d.legend || null,
      view: { ox: 0, oy: 0, s: 1 }, viewStack: [], sel: new Set(), hover: null, cursor: null, raw: null, snap: null, track: null,
      tool: { id: 'select', pts: [], stage: 0, data: {} }, lastCmd: null, drag: null, undo: [], redo: [], clip: null, macro: null, macroRec: null, hist: [],
      set: { grid: true, snapGrid: false, ortho: false, osnap: true, polar: true, dyn: true, lw: true, mono: false, fill: true, white: false, wheelPan: false, gridStep: 10, polarInc: 15, textH: 0, dimTh: 0,
        modes: { end: true, mid: true, cen: true, qua: true, int: true, nea: false, ins: true, nod: true, per: false, tan: false },
        hatch: { pat: 'ANSI31', sc: 1, ang: 0 }, fillet: 0, chamfer: [5, 5], offset: 10, wall: 200, polySides: 6, lenMode: 'delta', lenVal: 10, mirrorDel: false, slope: 'ratio' },
      pointers: new Map(), pinch: null, replay: null,
    };
    G.CTX.blocks = S.current.blocks;
    if (d.dimStyle) Object.assign(G.CTX.dim, d.dimStyle);
  }
  const [, setTick] = useState(0);
  const rerender = useCallback(() => setTick((t) => (t + 1) % 1e9), []);
  const [log, setLog] = useState([{ t: '명령을 입력하거나(L, C, REC, TR…) 말로 쓰세요. HELP = 명령 목록. 리본 버튼도 같은 명령을 실행합니다.' }]);
  const [cmd, setCmd] = useState('');
  const [rtab, setRtab] = useState('홈');
  const [ribbonOpen, setRibbonOpen] = useState(true);
  const [leftOpen, setLeftOpen] = useState(() => !coarse() && window.innerWidth > 1180);
  const [leftTab, setLeftTab] = useState('layer');
  const [rightOpen, setRightOpen] = useState(() => !coarse() && window.innerWidth > 1000);
  const [cad, setCad] = useState(() => ({ open: !coarse(), x: null, y: null, big: false, set: false }));
  const [cmdBig, setCmdBig] = useState(false);
  const [dark, setDark] = useState(true);
  const [dlg, setDlg] = useState(null);
  const [toast, setToast] = useState('');
  const [ai, setAi] = useState(() => { let m = {}; try { m = JSON.parse(localStorage.getItem('eumcad.aimodel') || '{}') || {}; } catch { m = {}; } return { sample: null, down: null, img: null, busy: false, chat: [], engine: 'claude', model: m.model || 'auto', effort: m.effort || 'auto', applied: '' }; });
  useEffect(() => { try { localStorage.setItem('eumcad.aimodel', JSON.stringify({ model: ai.model, effort: ai.effort })); } catch { /* 저장 안 됨 */ } }, [ai.model, ai.effort]);
  const aiRef = useRef(ai); aiRef.current = ai;
  const [aiText, setAiText] = useState('');
  const [lgLib, setLgLib] = useState(loadLegendLib);
  const [lgBusy, setLgBusy] = useState(false);
  const [atts, setAtts] = useState([]);
  const [attMode, setAttMode] = useState('draw');
  const attRef = useRef(null);

  const say = (t, kind) => setLog((l) => [...l.slice(-300), { t, kind }]);
  const flash = (t) => { setToast(t); clearTimeout(flash.h); flash.h = setTimeout(() => setToast(''), 2600); };

  // ---------- 좌표 ----------
  const W2S = (p) => { const v = S.current.view; return { x: p.x * v.s + v.ox, y: -p.y * v.s + v.oy }; };
  const S2W = (x, y) => { const v = S.current.view; return { x: (x - v.ox) / v.s, y: -(y - v.oy) / v.s }; };
  const lmapRef = useRef({ layers: null, map: null });
  const layerOf = (n) => { const r = lmapRef.current, L = S.current.layers; if (r.layers !== L) { r.layers = L; r.map = new Map(L.map((l) => [l.name, l])); } return r.map.get(n); };
  const isLocked = (e) => { const l = e && layerOf(e.layer); return !!(l && l.locked); };
  const isVisible = (e) => { const l = layerOf(e.layer); return !l || l.visible !== false; };
  const layerFor = (n) => (layerOf(n) ? n : S.current.curLayer);

  // ---------- 그리기 ----------
  const sceneRef = useRef({ cv: null });
  const idleRef = useRef(0);
  const renderScene = (W, H, dpr) => {
    const s = S.current, v = s.view, white = s.set.white, sc = sceneRef.current;
    if (!sc.cv) sc.cv = document.createElement('canvas');
    const c = sc.cv, pw = Math.round(W * dpr), ph = Math.round(H * dpr);
    if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = white ? '#ffffff' : '#0f1b24'; ctx.fillRect(0, 0, W, H);
    if (s.set.grid) {
      let step = s.set.gridStep; while (step * v.s < 8) step *= 5; while (step * v.s > 80) step /= 5;
      const a = S2W(0, H), b = S2W(W, 0);
      for (const [k, col] of [[1, white ? 'rgba(0,0,0,0.05)' : 'rgba(130,170,190,0.07)'], [5, white ? 'rgba(0,0,0,0.11)' : 'rgba(130,170,190,0.16)']]) {
        const g = step * k; if ((b.x - a.x) / g > 400 || (b.y - a.y) / g > 400) continue;
        ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.beginPath();
        for (let x = Math.floor(a.x / g) * g; x <= b.x; x += g) { const X = Math.round(x * v.s + v.ox) + 0.5; ctx.moveTo(X, 0); ctx.lineTo(X, H); }
        for (let y = Math.floor(a.y / g) * g; y <= b.y; y += g) { const Y = Math.round(-y * v.s + v.oy) + 0.5; ctx.moveTo(0, Y); ctx.lineTo(W, Y); }
        ctx.stroke();
      }
    }
    const bt = getBatches(s.ents, s.layers, s.set.mono, white, s.blocks);
    drawBatches(ctx, bt, v, W, H, dpr, { lwOn: s.set.lw, fill: s.set.fill });
    Object.assign(sc, { view: { ...v }, ents: s.ents, layers: s.layers, blocks: s.blocks, size: W + 'x' + H, st: styleKey() });
  };
  const styleKey = () => { const t = S.current.set; return [t.grid, t.gridStep, t.white, t.mono, t.lw, t.fill].join('|'); };
  const draw = () => {
    const cv = cvRef.current; if (!cv) return;
    const s = S.current, v = s.view, ctx = cv.getContext('2d'), white = s.set.white;
    const dpr = window.devicePixelRatio || 1, W = cv.width / dpr, H = cv.height / dpr;
    const sc = sceneRef.current;
    const sameDoc = sc.cv && sc.ents === s.ents && sc.layers === s.layers && sc.blocks === s.blocks && sc.size === W + 'x' + H && sc.st === styleKey();
    const sameView = sameDoc && sc.view.s === v.s && sc.view.ox === v.ox && sc.view.oy === v.oy;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (sameView) ctx.drawImage(sc.cv, 0, 0);
    else if (sameDoc && s.interacting) {
      // 이동·확대 중에는 이미 그린 그림을 옮기기만 하고, 멈추면 다시 그림
      const k = v.s / sc.view.s;
      ctx.fillStyle = white ? '#ffffff' : '#0f1b24'; ctx.fillRect(0, 0, cv.width, cv.height);
      ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (v.ox - sc.view.ox * k), dpr * (v.oy - sc.view.oy * k));
      ctx.drawImage(sc.cv, 0, 0, W, H);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      clearTimeout(idleRef.current); idleRef.current = setTimeout(() => { S.current.interacting = false; redraw(); }, 160);
    } else { renderScene(W, H, dpr); ctx.drawImage(sc.cv, 0, 0); }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const hl = (e, col, w) => { const n = { ...e }; delete n.color; delete n.lt; delete n.lw; drawPrimsTo(ctx, [n], s.ents, [{ name: e.layer, color: col, lt: 'solid', lw: w, visible: true }], W2S, v.s, false, { lwPx: 1, colorOf: () => col }); };
    if (s.sel.size) {
      if (s.sel.size <= 300) { for (const e of s.ents) if (s.sel.has(e.id) && isVisible(e)) hl(e, '#3b9cff', 2.4); }
      else if (!s.interacting) {
        const key = s.sel.size + '|' + s.ents.length + '|' + v.s + '|' + v.ox + '|' + v.oy + '|' + W + 'x' + H;
        if (sc.selKey !== key || sc.selEnts !== s.ents) {
          const arr = s.ents.filter((e) => s.sel.has(e.id));
          const bt = getBatches(arr, EMPTY, true, false, s.blocks);
          if (!sc.selCv) sc.selCv = document.createElement('canvas');
          const c2 = sc.selCv; c2.width = cv.width; c2.height = cv.height; const x2 = c2.getContext('2d');
          drawBatches(x2, { ...bt, strokes: bt.strokes.map((g) => ({ ...g, col: '#3b9cff', lw: 1.1, lt: 'solid' })), fills: [], texts: [] }, v, W, H, dpr, {});
          sc.selKey = key; sc.selEnts = s.ents;
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 0.9; ctx.drawImage(sc.selCv, 0, 0); ctx.globalAlpha = 1; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    }
    if (s.hover) { const e = s.ents.find((x) => x.id === s.hover); if (e && !s.sel.has(e.id)) hl(e, white ? '#e2621b' : '#ffd166', 2); }
    const o = W2S({ x: 0, y: 0 });
    ctx.lineWidth = 1.5; ctx.strokeStyle = '#ef4444'; ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(o.x + 30, o.y); ctx.stroke();
    ctx.strokeStyle = '#22c55e'; ctx.beginPath(); ctx.moveTo(o.x, o.y); ctx.lineTo(o.x, o.y - 30); ctx.stroke();
    if (s.tool.id === 'select' && s.sel.size && s.sel.size <= 80) {
      ctx.fillStyle = '#3b82f6'; ctx.strokeStyle = '#dbeafe'; ctx.lineWidth = 1;
      for (const g of allGrips()) { const q = W2S(g.p); ctx.fillRect(q.x - 4.5, q.y - 4.5, 9, 9); ctx.strokeRect(q.x - 4.5, q.y - 4.5, 9, 9); }
    }
    const pv = preview();
    if (pv.length) drawPrimsTo(ctx, pv, s.ents, [], W2S, v.s, false, { lwOn: false, colorOf: () => '#38bdf8' });
    if (s.track && s.cursor) { const a = W2S(s.track.from), b = W2S(s.cursor); ctx.setLineDash([4, 4]); ctx.strokeStyle = '#22c55e'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x + (b.x - a.x) * 4, b.y + (b.y - a.y) * 4); ctx.stroke(); ctx.setLineDash([]); }
    const d = s.drag;
    const winRect = d && d.kind === 'window' && d.moved ? [d.a, d.b] : s.tool.data.win1 && s.cursor ? [s.tool.data.win1, s.cursor] : null;
    if (winRect) {
      const a = W2S(winRect[0]), b = W2S(winRect[1]), cross = b.x < a.x || s.tool.id === 'stretch';
      ctx.fillStyle = cross ? 'rgba(34,197,94,0.12)' : 'rgba(59,130,246,0.12)'; ctx.strokeStyle = cross ? '#22c55e' : '#3b82f6';
      ctx.setLineDash(cross ? [6, 4] : []); ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.strokeRect(a.x, a.y, b.x - a.x, b.y - a.y); ctx.setLineDash([]);
    }
    if (s.snap && s.cursor) {
      const q = W2S(s.snap.p); ctx.strokeStyle = '#facc15'; ctx.lineWidth = 2; ctx.beginPath();
      const r = 7, k = s.snap.kind;
      if (k === 'end') ctx.rect(q.x - r, q.y - r, r * 2, r * 2);
      else if (k === 'mid') { ctx.moveTo(q.x, q.y - r); ctx.lineTo(q.x + r, q.y + r); ctx.lineTo(q.x - r, q.y + r); ctx.closePath(); }
      else if (k === 'cen' || k === 'nod') { ctx.arc(q.x, q.y, r, 0, Math.PI * 2); if (k === 'nod') { ctx.moveTo(q.x - r, q.y - r); ctx.lineTo(q.x + r, q.y + r); } }
      else if (k === 'qua') { ctx.moveTo(q.x, q.y - r); ctx.lineTo(q.x + r, q.y); ctx.lineTo(q.x, q.y + r); ctx.lineTo(q.x - r, q.y); ctx.closePath(); }
      else if (k === 'int') { ctx.moveTo(q.x - r, q.y - r); ctx.lineTo(q.x + r, q.y + r); ctx.moveTo(q.x + r, q.y - r); ctx.lineTo(q.x - r, q.y + r); }
      else if (k === 'per') { ctx.moveTo(q.x - r, q.y + r); ctx.lineTo(q.x + r, q.y + r); ctx.moveTo(q.x - r, q.y + r); ctx.lineTo(q.x - r, q.y - r); ctx.moveTo(q.x - r, q.y); ctx.lineTo(q.x, q.y); ctx.lineTo(q.x, q.y + r); }
      else if (k === 'tan') { ctx.arc(q.x, q.y, r * 0.7, 0, Math.PI * 2); ctx.moveTo(q.x - r, q.y - r); ctx.lineTo(q.x + r, q.y - r); }
      else if (k === 'ins') { ctx.rect(q.x - r, q.y - r, r, r); ctx.rect(q.x, q.y, r, r); }
      else { ctx.moveTo(q.x - r, q.y - r); ctx.lineTo(q.x + r, q.y - r); ctx.lineTo(q.x - r, q.y + r); ctx.lineTo(q.x + r, q.y + r); ctx.closePath(); }
      ctx.stroke();
      ctx.font = '12px "Noto Sans KR", sans-serif'; ctx.fillStyle = '#facc15'; ctx.fillText(SNAPNAME[k] || '', q.x + 10, q.y - 10);
    }
    if (s.cursor && s.tool.id !== 'pan') {
      const c = W2S(s.cursor); ctx.strokeStyle = white ? 'rgba(0,0,0,0.6)' : 'rgba(232,238,240,0.6)'; ctx.lineWidth = 1; ctx.beginPath();
      ctx.moveTo(c.x - 24, c.y + 0.5); ctx.lineTo(c.x + 24, c.y + 0.5); ctx.moveTo(c.x + 0.5, c.y - 24); ctx.lineTo(c.x + 0.5, c.y + 24); ctx.stroke();
      if (s.tool.id === 'select' || pickMode()) ctx.strokeRect(c.x - 4.5, c.y - 4.5, 9, 9);
      const lp = lastPt();
      if (s.set.dyn && lp && s.tool.id !== 'select' && !pickMode()) {
        const t = `${G.fmt(G.dist(lp, s.cursor))} < ${G.fmt((G.norm(G.ang(lp, s.cursor)) * 180) / Math.PI, 1)}°`;
        ctx.font = '12px "JetBrains Mono", monospace'; const w = ctx.measureText(t).width + 12;
        ctx.fillStyle = '#0b2530'; ctx.strokeStyle = '#38bdf8'; ctx.fillRect(c.x + 16, c.y + 14, w, 20); ctx.strokeRect(c.x + 16.5, c.y + 14.5, w, 20);
        ctx.fillStyle = '#e0f2fe'; ctx.fillText(t, c.x + 22, c.y + 28);
      }
    }
  };
  const raf = useRef(0);
  const redraw = () => { cancelAnimationFrame(raf.current); raf.current = requestAnimationFrame(draw); };

  // ---------- 문서 ----------
  const persistT = useRef(0);
  const persist = () => { clearTimeout(persistT.current); persistT.current = setTimeout(persistNow, 700); };
  const persistNow = () => { const s = S.current; try { localStorage.setItem(STORE, JSON.stringify({ ents: s.ents, layers: s.layers, curLayer: s.curLayer, name: s.name, blocks: s.blocks, dimStyle: G.CTX.dim, legend: s.legend })); } catch {} };
  const snapshot = () => ({ ents: S.current.ents, layers: S.current.layers, blocks: S.current.blocks });
  const restore = (o) => { const s = S.current; const pb = s.blocks; s.ents = o.ents; s.layers = o.layers; s.blocks = o.blocks || {}; G.CTX.blocks = s.blocks; if (pb !== s.blocks) G.clearCaches(); if (!layerOf(s.curLayer)) s.curLayer = s.layers[0].name; };
  const pushUndo = () => { const s = S.current; s.undo.push(snapshot()); if (s.undo.length > 120) s.undo.shift(); s.redo = []; };
  const commit = (ents, layers, blocks) => {
    const s = S.current; pushUndo();
    s.ents = ents; if (layers) s.layers = layers; if (blocks) { s.blocks = blocks; G.CTX.blocks = blocks; G.clearCaches(); }
    const ids = new Set(ents.map((e) => e.id)); for (const id of [...s.sel]) if (!ids.has(id)) s.sel.delete(id);
    persist(); rerender(); redraw();
  };
  const undo = () => { const s = S.current; if (!s.undo.length) return flash('되돌릴 작업이 없습니다'); s.redo.push(snapshot()); restore(s.undo.pop()); s.sel.clear(); persist(); rerender(); redraw(); say('명령: 실행취소'); };
  const redoF = () => { const s = S.current; if (!s.redo.length) return flash('다시 실행할 작업이 없습니다'); s.undo.push(snapshot()); restore(s.redo.pop()); persist(); rerender(); redraw(); say('명령: 다시 실행'); };
  const clean = (e) => { for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k]; return e; };
  const addEnts = (list) => { const s = S.current; if (!list.length) return []; const out = list.map((e) => clean({ layer: s.curLayer, ...e, id: e.id && !s.ents.some((x) => x.id === e.id) ? e.id : G.uid() })); commit([...s.ents, ...out]); return out; };
  const replace = (map, extra = []) => { const s = S.current; const out = []; for (const e of s.ents) { if (map.has(e.id)) out.push(...[].concat(map.get(e.id) || [])); else out.push(e); } commit([...out, ...extra]); };
  const freezeDims = (ents, removed) => ents.map((e) => {
    if (e.type !== 'dim') return e;
    const n = { ...e };
    for (const k of ['a', 'b', 'c', 'p1', 'p2']) if (n[k] && n[k].ref && removed.has(n[k].ref.id)) { const p = G.resolvePt(ents, n[k]); n[k] = { x: p.x, y: p.y }; }
    if (n.ref && removed.has(n.ref)) { const c = ents.find((x) => x.id === n.ref); if (c) { n.c = { ...c.c }; n.r = c.r; } delete n.ref; }
    return n;
  });
  const removeIds = (ids) => { const s = S.current; const set = new Set(ids); commit(freezeDims(s.ents, set).filter((e) => !set.has(e.id))); s.sel.clear(); };
  const syncDims = (ents) => ents.map((e) => {
    if (e.type !== 'dim') return e;
    const n = { ...e }; for (const k of ['a', 'b', 'c', 'p1', 'p2']) if (n[k] && n[k].ref) { const p = G.refPoint(ents, n[k].ref); if (p) n[k] = { ...n[k], x: p.x, y: p.y }; }
    return n;
  });
  const selection = () => S.current.ents.filter((e) => S.current.sel.has(e.id) && !isLocked(e));
  const selectWithGroup = (e, add = true) => { const s = S.current; const ids = e.gid ? s.ents.filter((x) => x.gid === e.gid).map((x) => x.id) : [e.id]; for (const id of ids) add ? s.sel.add(id) : s.sel.delete(id); };

  // ---------- 화면 ----------
  const pushView = () => { const s = S.current; s.viewStack.push({ ...s.view }); if (s.viewStack.length > 30) s.viewStack.shift(); };
  const fitRect = (b, push = true) => {
    const cv = cvRef.current, s = S.current; if (!cv) return;
    const H = cv.clientHeight; if (push) pushView();
    const cadEl = cv.parentElement.querySelector('.caddy'); const cw = cadEl && cv.clientWidth > 700 ? cadEl.offsetWidth + 20 : 0;
    const W = cv.clientWidth - cw;
    if (!b) { s.view = { s: 2, ox: W / 2, oy: H / 2 }; rerender(); return redraw(); }
    const w = b.x2 - b.x1 || 100, h = b.y2 - b.y1 || 100;
    const k = Math.min((W * 0.86) / w, (H * 0.82) / h);
    s.view = { s: k, ox: W / 2 - ((b.x1 + b.x2) / 2) * k, oy: H / 2 + ((b.y1 + b.y2) / 2) * k };
    rerender(); redraw();
  };
  const fitAll = () => fitRect(G.extents(S.current.ents.filter(isVisible)));
  const zoomAt = (sx, sy, k) => { const v = S.current.view, w = S2W(sx, sy); v.s = Math.min(1e6, Math.max(1e-6, v.s * k)); v.ox = sx - w.x * v.s; v.oy = sy + w.y * v.s; redraw(); };
  const zoomCenter = (k) => { const cv = cvRef.current; pushView(); zoomAt(cv.clientWidth / 2, cv.clientHeight / 2, k); rerender(); };
  const fitIfOutside = () => { const b = G.extents(S.current.ents); const cv = cvRef.current; if (!b || !cv) return; const a = S2W(0, cv.clientHeight), c = S2W(cv.clientWidth, 0); if (b.x1 < a.x || b.x2 > c.x || b.y1 < a.y || b.y2 > c.y) fitAll(); };
  useEffect(() => {
    const cv = cvRef.current, wrap = wrapRef.current;
    const resize = () => { const dpr = window.devicePixelRatio || 1; cv.width = wrap.clientWidth * dpr; cv.height = wrap.clientHeight * dpr; cv.style.width = wrap.clientWidth + 'px'; cv.style.height = wrap.clientHeight + 'px'; redraw(); };
    const ro = new ResizeObserver(resize); ro.observe(wrap); resize(); fitAll();
    const wheel = (e) => {
      e.preventDefault(); const r = cv.getBoundingClientRect();
      S.current.interacting = true;
      if (S.current.set.wheelPan && !e.ctrlKey) { S.current.view.ox -= e.deltaX; S.current.view.oy -= e.deltaY; redraw(); return; }
      const k = e.ctrlKey ? Math.exp(-e.deltaY * 0.01) : e.deltaY < 0 ? 1.15 : 1 / 1.15;
      zoomAt(e.clientX - r.left, e.clientY - r.top, k);
    };
    cv.addEventListener('wheel', wheel, { passive: false });
    (async () => {
      try {
        if (!window.claude || !window.claude.use) return;
        const [sample, down] = await Promise.all([window.claude.use('sample').catch(() => null), window.claude.use('downloads').catch(() => null)]);
        let img = null; if (sample && sample.limits) { try { img = (await sample.limits()).images || null; } catch { img = null; } }
        setAi((a) => ({ ...a, sample, down, img }));
      } catch {}
    })();
    return () => { ro.disconnect(); cv.removeEventListener('wheel', wheel); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { window.__eum = { S: S.current, W2S, run: (x) => runCmd(x) }; });
  useEffect(() => { if (chatRef.current) chatRef.current.scrollTop = chatRef.current.scrollHeight; }, [ai.chat, ai.busy]);

  // ---------- 점 보정 ----------
  const lastPt = () => { const t = S.current.tool; return t.pts.length ? t.pts[t.pts.length - 1] : null; };
  const pickMode = () => { const t = S.current.tool; const c = CM[t.id]; return t.stage === 'sel' || !!(c && c.pick && c.pick(t)); };
  const resolveCursor = (raw, forGrip) => {
    const s = S.current; let p = raw, snap = null; s.track = null;
    const drawing = forGrip || (s.tool.id !== 'select' && s.tool.id !== 'pan' && !pickMode());
    if (s.set.osnap && drawing) {
      const tol = (12 / s.view.s) * (s.pointers.size || coarse() ? 1.8 : 1);
      snap = G.findSnap(s.ents.filter(isVisible), raw, tol, s.set.modes, forGrip ? null : lastPt());
      if (snap) p = snap.p;
    }
    if (!snap && drawing && !forGrip) {
      if (s.set.snapGrid) { const g = s.set.gridStep; p = { x: Math.round(p.x / g) * g, y: Math.round(p.y / g) * g }; }
      const lp = lastPt();
      if (lp && s.set.ortho) p = Math.abs(p.x - lp.x) > Math.abs(p.y - lp.y) ? { x: p.x, y: lp.y } : { x: lp.x, y: p.y };
      else if (lp && s.set.polar) {
        const a = G.ang(lp, p), inc = (s.set.polarInc * Math.PI) / 180, k = Math.round(a / inc) * inc;
        if (Math.abs(a - k) < (3 * Math.PI) / 180) { const d = G.dist(lp, p) * Math.cos(a - k); p = G.polar(lp, d, k); s.track = { from: lp }; }
      }
    }
    s.snap = snap; s.cursor = p; return { p, snap };
  };
  const pick = (p, tolPx = 8, types) => {
    const s = S.current, tol = tolPx / s.view.s; let best = null, bd = tol;
    for (let i = s.ents.length - 1; i >= 0; i--) {
      const e = s.ents[i]; if (!isVisible(e) || (types && !types.includes(e.type))) continue;
      const b = G.bbox(e, s.ents); if (!b || p.x < b.x1 - tol || p.x > b.x2 + tol || p.y < b.y1 - tol || p.y > b.y2 + tol) continue;
      let d = G.hitDist(e, p, s.ents); if (e.type === 'hatch' && d <= 1e-3) d = tol * 0.95;
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  };

  // ---------- 그립 ----------
  function gripsOf(e) {
    const s = S.current, out = [];
    const upd = (f) => (q) => f(JSON.parse(JSON.stringify(e)), q);
    const mv = (p0) => (q) => G.transformEnt(e, G.fMove(q.x - p0.x, q.y - p0.y));
    if (e.type === 'line') out.push({ p: e.p1, f: upd((n, q) => ((n.p1 = q), n)) }, { p: e.p2, f: upd((n, q) => ((n.p2 = q), n)) }, { p: G.mid(e.p1, e.p2), f: mv(G.mid(e.p1, e.p2)) });
    else if (e.type === 'poly' || e.type === 'spline' || e.type === 'leader') e.pts.forEach((p, i) => out.push({ p, f: upd((n, q) => ((n.pts[i] = q), n)) }));
    else if (e.type === 'circle' || e.type === 'arc') {
      out.push({ p: e.c, f: upd((n, q) => ((n.c = q), n)) });
      if (e.type === 'circle') for (let k = 0; k < 4; k++) out.push({ p: G.polar(e.c, e.r, (k * Math.PI) / 2), f: upd((n, q) => ((n.r = Math.max(1e-6, G.dist(n.c, q))), n)) });
      else out.push({ p: G.polar(e.c, e.r, e.a1), f: upd((n, q) => ((n.a1 = G.norm(G.ang(n.c, q))), n)) }, { p: G.polar(e.c, e.r, e.a2), f: upd((n, q) => ((n.a2 = G.norm(G.ang(n.c, q))), n)) }, { p: G.polar(e.c, e.r, e.a1 + G.arcSpan(e.a1, e.a2) / 2), f: upd((n, q) => ((n.r = Math.max(1e-6, G.dist(n.c, q))), n)) });
    } else if (e.type === 'ellipse') { out.push({ p: e.c, f: upd((n, q) => ((n.c = q), n)) }); const ax = G.polar(e.c, e.rx, e.rot || 0), ay = G.polar(e.c, e.ry, (e.rot || 0) + Math.PI / 2); out.push({ p: ax, f: upd((n, q) => ((n.rx = G.dist(n.c, q)), (n.rot = G.ang(n.c, q)), n)) }, { p: ay, f: upd((n, q) => ((n.ry = G.dist(n.c, q)), n)) }); }
    else if (['text', 'point', 'insert', 'tol', 'datum'].includes(e.type)) out.push({ p: e.p, f: upd((n, q) => ((n.p = q), n)) });
    else if (e.type === 'hatch') e.loops.forEach((l, li) => l.length <= 40 && l.forEach((p, i) => out.push({ p, f: upd((n, q) => ((n.loops[li][i] = q), n)) })));
    else if (e.type === 'dim') {
      const tx = G.dimPrims(e, s.ents).find((x) => x.k === 'text');
      if (tx) out.push({ p: tx.p, f: upd((n, q) => placeDim(n, q)) });
      for (const k of ['a', 'b', 'c', 'p1', 'p2']) if (e[k] && !e[k].ref && e[k].x != null) out.push({ p: e[k], f: upd((n, q) => ((n[k] = { x: q.x, y: q.y }), n)) });
    }
    return out.map((g) => ({ ...g, id: e.id }));
  }
  function allGrips() { const s = S.current; return s.ents.filter((e) => s.sel.has(e.id) && !isLocked(e)).flatMap(gripsOf); }
  function placeDim(n, q) {
    const ents = S.current.ents;
    if (n.kind === 'radius' || n.kind === 'diameter') { const c = n.ref ? ents.find((x) => x.id === n.ref) : n; if (c && c.c) n.angle = G.ang(c.c, q); return n; }
    if (n.kind === 'angular') { n.r = G.dist(G.resolvePt(ents, n.c), q); return n; }
    const A = G.resolvePt(ents, n.a), B = G.resolvePt(ents, n.b);
    if (n.kind === 'linear') {
      const inX = q.x > Math.min(A.x, B.x) && q.x < Math.max(A.x, B.x), inY = q.y > Math.min(A.y, B.y) && q.y < Math.max(A.y, B.y);
      n.kind = inX && !inY ? 'horizontal' : inY && !inX ? 'vertical' : Math.abs(B.x - A.x) >= Math.abs(B.y - A.y) ? 'horizontal' : 'vertical';
    }
    const t = n.kind === 'horizontal' ? 0 : n.kind === 'vertical' ? Math.PI / 2 : G.ang(A, B), nn = t + Math.PI / 2;
    n.off = (q.x - A.x) * Math.cos(nn) + (q.y - A.y) * Math.sin(nn);
    return n;
  }
  const autoTh = () => (S.current.set.dimTh > 0 ? S.current.set.dimTh : niceH(13 / S.current.view.s));
  const autoTextH = () => (S.current.set.textH > 0 ? S.current.set.textH : niceH(15 / S.current.view.s));
  const dimLayer = () => layerFor('치수');
  const end = () => { const s = S.current; s.tool = { id: 'select', pts: [], stage: 0, data: {} }; s.track = null; rerender(); redraw(); };
  const form = (title, fields, ok, note) => setDlg({ kind: 'form', title, fields, ok, note });
  const editText = (e) => form('문자 편집', [{ k: 'text', label: e.type === 'dim' ? '치수 문자 (<> = 측정값, 비우면 측정값)' : '내용', v: e.text || '', type: 'text' }, ...(e.type === 'text' ? [{ k: 'h', label: '높이', v: e.h }] : [])], (o) => replace(new Map([[e.id, clean({ ...e, text: o.text || (e.type === 'dim' ? undefined : ''), ...(o.h > 0 ? { h: +o.h } : {}) })]])));

  // ---------- 프로젝트 범례 ----------
  const ensureLegendBlocks = () => { const s = S.current, lg = s.legend; if (!lg) return; let ch = false; const blocks = { ...s.blocks }; for (const it of lg.items) if (blocks[it.name] !== it.def) { blocks[it.name] = it.def; ch = true; } if (ch) { s.blocks = blocks; G.CTX.blocks = blocks; G.clearCaches(); redraw(); } };
  const legendSave = (lg, oldName) => {
    const s = S.current; s.legend = lg;
    const lib = { ...loadLegendLib() }; if (oldName && oldName !== lg?.name) delete lib[oldName]; if (lg) lib[lg.name] = lg; saveLegendLib(lib); setLgLib(lib);
    ensureLegendBlocks(); persist(); rerender();
  };
  const legendAdd = (items, src) => {
    const s = S.current; const lg = s.legend ? { ...s.legend, items: [...s.legend.items] } : newLegend(s.name);
    for (const it of items) { const i = lg.items.findIndex((x) => x.name === it.name); if (i >= 0) lg.items[i] = it; else lg.items.push(it); }
    legendSave(lg); setLeftOpen(true); setLeftTab('legend'); say(`범례 "${lg.name}"에 기호 ${items.length}개 추가 (${src})`, 'ok');
  };
  const legendForAI = () => { const lg = S.current.legend; if (!lg || !lg.items.length) return null; return { name: lg.name, strict: lg.strict, items: lg.items.map((it) => ({ name: it.name, desc: it.desc, sc: it.sc || 1, size: itemSize(it) })) }; };
  const insertLegend = (it) => { ensureLegendBlocks(); startTool('insert', { name: it.name, sc: it.sc || 1, rot: 0 }); if (coarse()) setLeftOpen(false); };
  const flattenDef = (ents, blocks, depth = 0) => { const prev = G.CTX.blocks; G.CTX.blocks = blocks; const out = []; for (const e of ents) { if (e.type === 'insert' && depth < 6) out.push(...flattenDef(G.explode(e, ents), blocks, depth + 1)); else out.push(e); } G.CTX.blocks = prev; return out; };
  const legendTableEnts = (o) => {
    const s = S.current, lg = s.legend; if (!lg) return [];
    const h = autoTextH(), rh = h * 3.2, cw = [h * 6, h * 14, h * 16], W = cw[0] + cw[1] + cw[2], lay = layerFor('문자'), out = [];
    const rows = lg.items.length + 1, H = rh * rows;
    out.push({ type: 'text', layer: lay, p: { x: o.x + W / 2, y: o.y + h * 0.8 }, h: h * 1.4, text: `범  례${lg.name ? `  (${lg.name})` : ''}`, rot: 0, align: 'center' });
    out.push({ type: 'poly', layer: lay, closed: true, pts: [o, { x: o.x + W, y: o.y }, { x: o.x + W, y: o.y - H }, { x: o.x, y: o.y - H }] });
    for (let r = 1; r < rows; r++) out.push({ type: 'line', layer: lay, p1: { x: o.x, y: o.y - r * rh }, p2: { x: o.x + W, y: o.y - r * rh } });
    out.push({ type: 'line', layer: lay, p1: { x: o.x + cw[0], y: o.y }, p2: { x: o.x + cw[0], y: o.y - H } }, { type: 'line', layer: lay, p1: { x: o.x + cw[0] + cw[1], y: o.y }, p2: { x: o.x + cw[0] + cw[1], y: o.y - H } });
    ['기호', '명칭', '비고'].forEach((t, j) => out.push({ type: 'text', layer: lay, p: { x: o.x + cw.slice(0, j).reduce((a, b) => a + b, 0) + cw[j] / 2, y: o.y - rh / 2 - h * 0.35 }, h, text: t, rot: 0, align: 'center' }));
    lg.items.forEach((it, i) => {
      const cy = o.y - (i + 1.5) * rh, cx = o.x + cw[0] / 2;
      const b = G.extents(it.def.ents); if (b) { const k = (rh * 0.62) / Math.max(b.x2 - b.x1 || 1, b.y2 - b.y1 || 1); const bc = { x: (b.x1 + b.x2) / 2, y: (b.y1 + b.y2) / 2 }; out.push({ type: 'insert', layer: lay, name: it.name, p: { x: cx - (bc.x - it.def.base.x) * k, y: cy - (bc.y - it.def.base.y) * k }, sx: k, sy: k, rot: 0 }); }
      out.push({ type: 'text', layer: lay, p: { x: o.x + cw[0] + h * 0.6, y: cy - h * 0.35 }, h, text: it.name, rot: 0 });
      if (it.desc) out.push({ type: 'text', layer: lay, p: { x: o.x + cw[0] + cw[1] + h * 0.6, y: cy - h * 0.35 }, h: h * 0.85, text: it.desc, rot: 0 });
    });
    return out;
  };
  const legendCheck = () => {
    const s = S.current, lg = s.legend; if (!lg) { say('프로젝트 범례가 없습니다.', 'warn'); return; }
    const names = new Set(lg.items.map((x) => x.name)); const ins = s.ents.filter((e) => e.type === 'insert' && !String(e.name).startsWith('*'));
    const bad = ins.filter((e) => !names.has(e.name));
    const cnt = {}; for (const e of ins) if (names.has(e.name)) cnt[e.name] = (cnt[e.name] || 0) + 1;
    s.sel.clear(); bad.forEach((e) => s.sel.add(e.id)); rerender(); redraw();
    say(`범례 검사: 범례 기호 ${ins.length - bad.length}개 (${Object.entries(cnt).map(([k, v]) => `${k} ${v}`).join(', ') || '없음'})`, 'ok');
    if (bad.length) say(`범례에 없는 기호 ${bad.length}개 선택됨: ${[...new Set(bad.map((e) => e.name))].slice(0, 8).join(', ')} — 지우거나 범례 기호로 바꾸세요.`, 'warn'); else say('범례에 없는 기호가 없습니다.', 'ok');
  };
  const legendFromSel = () => {
    const sel = selection(); if (!sel.length) return;
    form('선택 → 범례 기호', [{ k: 'name', label: '기호 이름', v: '', type: 'text' }, { k: 'desc', label: '설명·규격', v: '', type: 'text' }, { k: 'rep', label: '선택한 객체를 이 기호로 바꾸기', v: true, type: 'check' }], (o) => {
      const name = String(o.name).trim(); if (!name) return flash('이름을 입력하세요');
      const s = S.current; const def = normDef(flattenDef(sel.filter((e) => e.type !== 'dim'), s.blocks));
      legendAdd([{ name, desc: String(o.desc || ''), sc: 1, def }], '선택한 객체');
      if (o.rep) { const ids = new Set(sel.map((e) => e.id)); commit([...freezeDims(s.ents, ids).filter((e) => !ids.has(e.id)), { id: G.uid(), type: 'insert', layer: sel[0].layer, name, p: def.base, sx: 1, sy: 1, rot: 0 }]); s.sel.clear(); }
    });
  };
  async function legendFromPhoto(files) {
    const a = aiRef.current;
    if (!a.sample || !a.img) { setDlg({ kind: 'msg', title: '사진으로 범례 만들기', text: '사진 읽기는 claude.ai에서 이 페이지를 열고 AI 사용을 허용했을 때만 됩니다. 지금은 DXF·DWG 블록이나 선택한 객체로 범례를 만들 수 있습니다.' }); return; }
    setLgBusy(true); setCad((v) => ({ ...v, open: true }));
    const chat = [...a.chat, { role: 'user', content: '범례표 사진으로 프로젝트 범례 만들기', imgs: files.map((f) => URL.createObjectURL(f)) }];
    setAi((x) => ({ ...x, busy: true, chat }));
    try {
      const o = await askLegend(a.sample, files, '', modelOpts());
      const items = o.symbols.map((sym) => { const ents = (sym.ents || []).map((e) => G.sanitize(e, null)).filter(Boolean); return ents.length ? { name: String(sym.name || '').trim().slice(0, 60), desc: String(sym.desc || '').slice(0, 120), sc: 10, def: normDef(ents) } : null; }).filter((x) => x && x.name);
      if (!S.current.legend) legendSave(newLegend(String(o.project || '').trim() || S.current.name));
      legendAdd(items, '범례표 사진');
      setAi((x) => ({ ...x, busy: false, chat: [...chat, { role: 'assistant', content: `범례표에서 기호 ${items.length}개를 읽어 "${S.current.legend.name}" 범례에 넣었습니다. 왼쪽 범례 패널에서 모양·이름을 확인하고, 다르게 읽힌 기호는 고치거나 빼 주세요.` }] }));
    } catch (err) {
      setAi((x) => ({ ...x, busy: false, chat: [...chat, { role: 'assistant', content: aiErr(err) }] }));
    } finally { setLgBusy(false); }
  }
  const aiErr = (err) => (err && err.code === 'not_granted' ? 'AI 사용이 허용되지 않았습니다.' : err && err.code === 'rate_limited' ? '요청이 많아 잠시 후 다시 시도해 주세요.' : err && err.code === 'image_rejected' ? '사진을 읽을 수 없습니다. JPG·PNG 사진(20MB 이하)으로 다시 올려 주세요.' : err && err.code === 'images_unavailable' ? '이 화면에서는 사진을 보낼 수 없습니다.' : 'AI 처리 중 오류: ' + (err?.message || err));
  const legendAddKind = (k) => {
    if (k === 'photo') return fileOpen('legendphoto', 'image/*');
    if (k === 'dxf') return fileOpen('legenddxf', '.dxf,.dwg');
    if (k === 'json') return fileOpen('legendjson', '.json');
    if (k === 'sel') return startTool('legendsel');
    if (k === 'lib') return setDlg({ kind: 'insert', tab: 'lib', toLegend: true });
  };

  // 닫힌 경계 (해치)
  const closedLoops = () => S.current.ents.filter(isVisible).map((e) => {
    if (e.type === 'poly' && e.closed) return { pts: e.pts };
    if (e.type === 'circle') return { pts: G.sampleArc(e.c, e.r, 0, Math.PI * 2, 72).slice(0, -1) };
    if (e.type === 'ellipse' && (e.a1 == null || G.arcSpan(e.a1, e.a2) >= Math.PI * 2 - 1e-6)) return { pts: G.sampleEllipse(e, 96).slice(0, -1) };
    if (e.type === 'spline' && e.closed) return { pts: G.sampleSpline(e.pts, true).slice(0, -1) };
    return null;
  }).filter(Boolean);
  const boundaryAt = (p) => {
    const L = closedLoops(); const cont = L.filter((l) => G.pointInPoly(p, l.pts)).sort((a, b) => Math.abs(G.polyArea(a.pts)) - Math.abs(G.polyArea(b.pts)));
    if (!cont.length) return null;
    const outer = cont[0];
    const holes = L.filter((l) => l !== outer && !G.pointInPoly(p, l.pts) && l.pts.every((q) => G.pointInPoly(q, outer.pts)));
    const top = holes.filter((h) => !holes.some((o) => o !== h && h.pts.every((q) => G.pointInPoly(q, o.pts))));
    return [outer.pts, ...top.map((h) => h.pts)];
  };

  // ---------- 명령 정의 ----------
  const pickOf = (types) => (p) => { const e = pick(p, 10, types); if (e && !isLocked(e)) return e; say(`${types.map((x) => TYPE_K[x]).join('·')} 중에서 선택하세요.`, 'warn'); return null; };
  const xfOf = (kind, b, p) => (kind === 'rotate' ? G.fRot(b, G.ang(b, p)) : kind === 'mirror' ? G.fMirror(b, p) : G.fMove(p.x - b.x, p.y - b.y));
  const applyXf = (f, keep, opts) => {
    const s = S.current, sel = selection(), ids = new Set(sel.map((e) => e.id));
    if (keep) {
      const map = {}, gmap = {}; const copies = sel.map((e) => { const n = G.transformEnt(e, f, opts); n.id = G.uid(); map[e.id] = n.id; if (n.gid) n.gid = gmap[n.gid] ||= G.uid(); return n; });
      for (const c of copies) if (c.type === 'dim') { for (const k of ['a', 'b', 'c', 'p1', 'p2']) if (c[k]?.ref) { if (map[c[k].ref.id]) c[k] = { ...c[k], ref: { ...c[k].ref, id: map[c[k].ref.id] } }; else { const q = f(G.resolvePt(s.ents, c[k])); c[k] = { x: q.x, y: q.y }; } } if (c.ref && map[c.ref]) c.ref = map[c.ref]; }
      commit([...s.ents, ...copies]);
    } else {
      commit(s.ents.map((e) => {
        if (!ids.has(e.id)) return e;
        const n = G.transformEnt(e, f, opts);
        if (n.type === 'dim') for (const k of ['a', 'b', 'c', 'p1', 'p2']) if (n[k]?.ref && !ids.has(n[k].ref.id)) { const q = f(G.resolvePt(s.ents, n[k])); n[k] = { x: q.x, y: q.y }; }
        return n;
      }));
    }
  };
  const xfTool = (kind) => ({
    sel: true,
    prompt: (t) => (t.pts.length ? { move: '두 번째 점 (@거리 가능)', copy: '두 번째 점 · Enter 종료', rotate: '회전 각도(°) 입력 또는 점', mirror: `대칭선 두 번째 점 (원본 지우기 ${S.current.set.mirrorDel ? 'Y' : 'N'} · Y/N)`, scale: '축척 비율 입력 (예: 2, 0.5)' }[kind] : kind === 'mirror' ? '대칭선 첫 번째 점' : '기준점'),
    point(t, p) {
      if (!t.pts.length || kind === 'scale') { if (!t.pts.length) t.pts.push(p); return; }
      const f = xfOf(kind, t.pts[0], p);
      if (kind === 'mirror') { applyXf(f, !S.current.set.mirrorDel, { mirror: true }); end(); return; }
      applyXf(f, kind === 'copy', {}); if (kind !== 'copy') end(); else say('복사됨 — 다음 위치 또는 Enter');
    },
    text(t, s) {
      if (t.pts.length === 1 && kind === 'rotate' && /^-?[\d.]+$/.test(s)) { applyXf(G.fRot(t.pts[0], (+s * Math.PI) / 180), false, {}); end(); return true; }
      if (t.pts.length === 1 && kind === 'scale' && /^[\d.]+$/.test(s) && +s > 0) { applyXf(G.fScale(t.pts[0], +s), false, { scale: +s }); end(); return true; }
      if (kind === 'mirror' && /^[YN]$/i.test(s)) { S.current.set.mirrorDel = /Y/i.test(s); return true; }
      return false;
    },
    preview(t, c) {
      if (!t.pts.length || kind === 'scale') return t.pts.length ? [{ type: 'line', p1: t.pts[0], p2: c }] : [];
      const f = xfOf(kind, t.pts[0], c);
      return [...selection().map((e) => G.transformEnt(e, f, { mirror: kind === 'mirror' })), { type: 'line', p1: t.pts[0], p2: c }];
    },
  });
  const dimLinTool = (kind) => ({
    prompt: (t) => (t.data.pickObj ? '치수를 넣을 선 선택' : ['첫 번째 치수보조선 원점 (Enter: 선 선택)', '두 번째 치수보조선 원점', '치수선 위치 (T: 문자 지정)'][t.pts.length]),
    pick: (t) => !!t.data.pickObj,
    point(t, p, snap) {
      if (t.data.pickObj) { const e = pick(p, 10, ['line']); if (e) { t.pts = [e.p1, e.p2]; t.data.refs = [{ ...e.p1, ref: { id: e.id, key: 'p1' } }, { ...e.p2, ref: { id: e.id, key: 'p2' } }]; t.data.pickObj = false; } else say('선을 선택하세요.', 'warn'); return; }
      const R = snap && snap.ref ? { x: p.x, y: p.y, ref: snap.ref } : { x: p.x, y: p.y };
      if (t.pts.length < 2) { t.pts.push(p); (t.data.refs ||= []).push(R); return; }
      const n = { type: 'dim', layer: dimLayer(), kind, th: autoTh(), a: t.data.refs[0], b: t.data.refs[1], ...(t.data.txt ? { text: t.data.txt } : {}) };
      placeDim(n, p); const [d] = addEnts([n]); S.current.lastDim = d.id; say(`치수 = ${G.fmtD(G.dimPrims(d, S.current.ents).value || 0)}`); t.pts = []; t.data = {};
    },
    enter(t) { if (!t.pts.length && !t.data.pickObj) { t.data.pickObj = true; return true; } return false; },
    text(t, s) { if (t.pts.length === 2 && /^T$/i.test(s)) { t.data.askTxt = true; say('치수 문자 입력 (<> = 측정값)'); return true; } if (t.data.askTxt) { t.data.txt = s; t.data.askTxt = false; return true; } return false; },
    preview(t, c) { if (t.pts.length === 1) return [{ type: 'line', p1: t.pts[0], p2: c }]; if (t.pts.length === 2) { const d = { type: 'dim', kind, th: autoTh(), a: t.data.refs[0], b: t.data.refs[1] }; placeDim(d, c); return [d]; } return []; },
  });
  const chainDim = (base) => ({
    init(t) { const s = S.current; const d = s.ents.find((x) => x.id === s.lastDim && x.a) || [...s.ents].reverse().find((x) => x.type === 'dim' && x.a); if (!d) { say('먼저 선형 치수를 하나 넣으세요.', 'warn'); return 'done'; } t.data.prev = d.id; t.data.first = d.a; },
    prompt: () => '다음 치수보조선 원점 · Enter 종료',
    point(t, p, snap) {
      const s = S.current, prev = s.ents.find((x) => x.id === t.data.prev); if (!prev) return end();
      const R = snap && snap.ref ? { x: p.x, y: p.y, ref: snap.ref } : { x: p.x, y: p.y };
      const n = { type: 'dim', layer: prev.layer, kind: prev.kind, th: prev.th, a: base ? t.data.first : prev.b, b: R, off: base ? prev.off + Math.sign(prev.off || 1) * prev.th * 2.2 : prev.off };
      const [d] = addEnts([n]); t.data.prev = d.id; s.lastDim = d.id;
    },
    preview(t, c) { const prev = S.current.ents.find((x) => x.id === t.data.prev); if (!prev) return []; return [{ type: 'dim', kind: prev.kind, th: prev.th, a: base ? t.data.first : prev.b, b: c, off: base ? prev.off + Math.sign(prev.off || 1) * prev.th * 2.2 : prev.off }]; },
  });
  const ptsAlongTool = (mode) => ({
    pick: (t) => !t.data.e,
    prompt: (t) => (t.data.e ? (mode === 'divide' ? '등분 개수 입력' : '분할 길이 입력') : '대상 객체 선택'),
    point(t, p) { const e = pickOf(['line', 'poly', 'circle', 'arc', 'ellipse', 'spline'])(p); if (e) t.data.e = e; },
    text(t, s) { if (!t.data.e || !(+s > 0)) return false; const pts = M.pointsAlong(t.data.e, mode === 'divide' ? { n: Math.round(+s) } : { step: +s }); addEnts(pts.map((q) => ({ type: 'point', p: { x: q.x, y: q.y }, size: autoTextH() * 0.6 }))); say(`점 ${pts.length}개 배치`, 'ok'); end(); return true; },
  });
  const cornerTool = (isCh) => ({
    pick: () => true,
    prompt: (t) => { const s = S.current.set; const opt = isCh ? `거리 ${s.chamfer[0]}, ${s.chamfer[1]} · D 거리` : `반지름 ${s.fillet} · R 반지름`; return t.data.ask ? (isCh ? '모따기 거리 입력 (예: 5 또는 5,10)' : '모깎기 반지름 입력') : t.data.mode === 'P' ? '폴리선 선택' : t.data.e1 ? '두 번째 선 선택' : `첫 번째 선 선택 (${opt} · P 폴리선 전체)`; },
    point(t, p) {
      const s = S.current.set;
      if (t.data.mode === 'P') { const e = pickOf(['poly'])(p); if (!e) return; const n = M.polyCorners(e, isCh ? s.chamfer[0] : s.fillet, isCh); if (n) replace(new Map([[e.id, n]])); t.data.mode = null; return; }
      const e = pick(p, 10, ['line']); if (!e || isLocked(e)) return say('선을 선택하세요.', 'warn');
      if (!t.data.e1) { t.data.e1 = e; t.data.p1 = p; return; }
      if (e.id === t.data.e1.id) return;
      const r = isCh ? M.chamferLines(t.data.e1, t.data.p1, e, p, s.chamfer[0], s.chamfer[1]) : M.filletLines(t.data.e1, t.data.p1, e, p, s.fillet);
      if (!r) { say('평행하거나 처리할 수 없는 선입니다.', 'warn'); t.data = {}; return; }
      if (r.err) { say(r.err, 'warn'); t.data = {}; return; }
      replace(new Map([[t.data.e1.id, r.lines[0]], [e.id, r.lines[1]]]), [r.arc, r.extra].filter(Boolean));
      t.data = {};
    },
    text(t, s) {
      const set = S.current.set;
      if (/^P$/i.test(s)) { t.data.mode = 'P'; return true; }
      if (!isCh && /^R$/i.test(s)) { t.data.ask = 'r'; return true; }
      if (isCh && /^D$/i.test(s)) { t.data.ask = 'd'; return true; }
      if (t.data.ask === 'd' && /^[\d.]+(,[\d.]+)?$/.test(s)) { const [a, b] = s.split(',').map(Number); set.chamfer = [a, b ?? a]; t.data.ask = null; return true; }
      if (!isCh && /^[\d.]+$/.test(s)) { set.fillet = +s; t.data.ask = null; return true; }
      return false;
    },
  });
  const radTool = (kind) => ({
    pick: (t) => !t.data.target,
    prompt: (t) => (t.data.target ? '치수선 위치' : '원 또는 호 선택'),
    point(t, p) {
      if (!t.data.target) { const e = pick(p, 10, ['circle', 'arc']); if (e) t.data.target = e.id; else say('원 또는 호를 선택하세요.', 'warn'); return; }
      const c = S.current.ents.find((x) => x.id === t.data.target); addEnts([{ type: 'dim', layer: dimLayer(), kind, th: autoTh(), ref: c.id, angle: G.ang(c.c, p) }]); t.data = {};
    },
    preview(t, c) { const e = t.data.target && S.current.ents.find((x) => x.id === t.data.target); return e ? [{ type: 'dim', kind, th: autoTh(), ref: e.id, angle: G.ang(e.c, c) }] : []; },
  });
  const polyOf = (t, p) => { const c = t.pts[0], n = t.data.n, a0 = G.ang(c, p); let r = G.dist(c, p); if (t.data.mode === 'C') r /= Math.cos(Math.PI / n); const pts = []; for (let i = 0; i < n; i++) pts.push(G.polar(c, r, a0 + (i * 2 * Math.PI) / n)); return { type: 'poly', closed: true, pts }; };
  const ellOf = (c, a, p) => { const q = G.closestOnLine(p, c, a); return { type: 'ellipse', c, rx: G.dist(c, a) || 1, ry: Math.max(1e-6, G.dist(q, p)), rot: G.ang(c, a) }; };
  const doBreak = (t, b) => { const r = M.breakEnt(t.data.e, t.data.a, b); if (!r) say('끊을 수 없습니다.', 'warn'); else { const s = S.current; const out = s.ents.flatMap((x) => (x.id === t.data.e.id ? r : [x])); commit(r.some((x) => x.id === t.data.e.id) ? out : freezeDims(out, new Set([t.data.e.id]))); } end(); };
  const hatchDlg = () => { const h = S.current.set.hatch; form('해치 설정', [{ k: 'pat', label: '무늬', v: h.pat, type: 'select', options: G.HATCHES }, { k: 'sc', label: '축척', v: h.sc }, { k: 'ang', label: '각도 (°)', v: h.ang }], (o) => { Object.assign(h, { pat: o.pat, sc: +o.sc > 0 ? +o.sc : 1, ang: +o.ang || 0 }); rerender(); }); };
  const fileOpen = (mode, accept) => { fileMode.current = mode; fileRef.current.accept = accept; fileRef.current.click(); return 'done'; };

  const CM = {
    select: { prompt: () => '객체 선택 (끌기: 왼→오 창 선택, 오→왼 걸침 선택) · Shift 추가/제외 · 더블클릭 편집' },
    pan: { prompt: () => '끌어서 화면 이동 · Esc 종료' },
    line: {
      prompt: (t) => (t.pts.length ? '다음 점 (좌표 · @상대 · 길이) · C 닫기 · U 취소 · Enter 종료' : '첫 번째 점'),
      point(t, p) { if (t.pts.length) { const [e] = addEnts([{ type: 'line', p1: t.pts[t.pts.length - 1], p2: p }]); (t.data.made ||= []).push(e.id); } t.pts.push(p); },
      text(t, s) {
        if (/^C$/i.test(s) && t.pts.length >= 3) { addEnts([{ type: 'line', p1: t.pts[t.pts.length - 1], p2: t.pts[0] }]); end(); return true; }
        if (/^U$/i.test(s) && t.pts.length) { t.pts.pop(); const id = (t.data.made || []).pop(); if (id) removeIds([id]); return true; }
        return false;
      },
      preview: (t, c) => (t.pts.length ? [{ type: 'line', p1: t.pts[t.pts.length - 1], p2: c }] : []),
    },
    poly: {
      prompt: (t) => (t.pts.length ? '다음 점 · C 닫기 · U 취소 · Enter 완료' : '시작점'),
      point(t, p) { t.pts.push(p); },
      text(t, s) { if (/^C$/i.test(s) && t.pts.length >= 3) { addEnts([{ type: 'poly', pts: t.pts, closed: true }]); end(); return true; } if (/^U$/i.test(s)) { t.pts.pop(); return true; } return false; },
      enter(t) { if (t.pts.length >= 2) addEnts([{ type: 'poly', pts: t.pts, closed: false }]); return false; },
      preview: (t, c) => (t.pts.length ? [{ type: 'poly', pts: [...t.pts, c] }] : []),
    },
    spline: {
      prompt: (t) => (t.pts.length ? '다음 맞춤점 · C 닫기 · Enter 완료' : '첫 번째 맞춤점'),
      point(t, p) { t.pts.push(p); },
      text(t, s) { if (/^C$/i.test(s) && t.pts.length >= 3) { addEnts([{ type: 'spline', pts: t.pts, closed: true }]); end(); return true; } return false; },
      enter(t) { if (t.pts.length >= 2) addEnts([{ type: 'spline', pts: t.pts, closed: false }]); return false; },
      preview: (t, c) => (t.pts.length ? [{ type: 'spline', pts: [...t.pts, c] }] : []),
    },
    rect: {
      prompt: (t) => (t.pts.length ? '반대 구석점 (@가로,세로)' : '첫 번째 구석점'),
      point(t, p) { if (!t.pts.length) { t.pts.push(p); return; } const a = t.pts[0]; addEnts([{ type: 'poly', closed: true, pts: [a, { x: p.x, y: a.y }, p, { x: a.x, y: p.y }] }]); t.pts = []; },
      preview: (t, c) => { if (!t.pts.length) return []; const a = t.pts[0]; return [{ type: 'poly', closed: true, pts: [a, { x: c.x, y: a.y }, c, { x: a.x, y: c.y }] }]; },
    },
    circle: {
      prompt: (t) => (t.data.mode === '3P' ? ['첫 번째 점', '두 번째 점', '세 번째 점'][t.pts.length] : t.data.mode === '2P' ? ['지름 첫 점', '지름 끝점'][t.pts.length] : t.pts.length ? '반지름 (숫자/점) · D값 = 지름' : '중심점 · 3P · 2P'),
      point(t, p) {
        t.pts.push(p);
        if (t.data.mode === '3P' && t.pts.length === 3) { const a = G.arcFrom3(...t.pts); if (a) addEnts([{ type: 'circle', c: a.c, r: a.r }]); t.pts = []; }
        else if (t.data.mode === '2P' && t.pts.length === 2) { addEnts([{ type: 'circle', c: G.mid(t.pts[0], t.pts[1]), r: G.dist(t.pts[0], t.pts[1]) / 2 }]); t.pts = []; }
        else if (!t.data.mode && t.pts.length === 2) { addEnts([{ type: 'circle', c: t.pts[0], r: G.dist(t.pts[0], p) || 1 }]); t.pts = []; }
      },
      text(t, s) {
        if (!t.pts.length && /^(3P|2P)$/i.test(s)) { t.data.mode = s.toUpperCase(); return true; }
        if (t.pts.length === 1 && !t.data.mode) { let m; if ((m = s.match(/^D\s*([\d.]+)$/i))) { addEnts([{ type: 'circle', c: t.pts[0], r: +m[1] / 2 }]); t.pts = []; return true; } if (/^[\d.]+$/.test(s) && +s > 0) { addEnts([{ type: 'circle', c: t.pts[0], r: +s }]); t.pts = []; return true; } }
        return false;
      },
      preview(t, c) { const n = t.pts.length; if (!n) return []; if (t.data.mode === '3P') { if (n === 2) { const a = G.arcFrom3(t.pts[0], t.pts[1], c); return a ? [{ type: 'circle', c: a.c, r: a.r }] : []; } return [{ type: 'line', p1: t.pts[0], p2: c }]; } if (t.data.mode === '2P') return [{ type: 'circle', c: G.mid(t.pts[0], c), r: G.dist(t.pts[0], c) / 2 }]; return [{ type: 'circle', c: t.pts[0], r: G.dist(t.pts[0], c) }, { type: 'line', p1: t.pts[0], p2: c }]; },
    },
    arc: {
      prompt: (t) => (t.data.mode === 'C' ? ['중심점', '시작점', '끝점 (반시계 방향)'][t.pts.length] : ['호의 시작점 · C 중심 지정', '호의 두 번째 점', '호의 끝점'][t.pts.length]),
      point(t, p) {
        t.pts.push(p); if (t.pts.length < 3) return;
        const a = t.data.mode === 'C' ? { c: t.pts[0], r: G.dist(t.pts[0], t.pts[1]), a1: G.norm(G.ang(t.pts[0], t.pts[1])), a2: G.norm(G.ang(t.pts[0], p)) } : G.arcFrom3(...t.pts);
        if (a) addEnts([{ type: 'arc', ...a }]); else say('세 점이 한 직선 위에 있습니다.', 'warn'); t.pts = [];
      },
      text(t, s) { if (!t.pts.length && /^C$/i.test(s)) { t.data.mode = 'C'; return true; } return false; },
      preview(t, c) { const n = t.pts.length; if (n === 1) return [{ type: 'line', p1: t.pts[0], p2: c }]; if (n === 2) { if (t.data.mode === 'C') return [{ type: 'arc', c: t.pts[0], r: G.dist(t.pts[0], t.pts[1]), a1: G.ang(t.pts[0], t.pts[1]), a2: G.ang(t.pts[0], c) }]; const a = G.arcFrom3(t.pts[0], t.pts[1], c); return a ? [{ type: 'arc', ...a }] : []; } return []; },
    },
    polygon: {
      init(t) { t.data.n = S.current.set.polySides; t.data.mode = 'I'; },
      prompt: (t) => (t.pts.length ? `반지름 점 또는 숫자 (${t.data.mode === 'I' ? '내접' : '외접'} · I/C)` : `중심점 · 변의 수 입력 <${t.data.n}>`),
      point(t, p) { if (!t.pts.length) { t.pts.push(p); return; } addEnts([polyOf(t, p)]); t.pts = []; },
      text(t, s) {
        if (/^[IC]$/i.test(s)) { t.data.mode = s.toUpperCase(); return true; }
        if (!t.pts.length && /^\d+$/.test(s) && +s >= 3 && +s <= 1024) { t.data.n = +s; S.current.set.polySides = +s; return true; }
        if (t.pts.length && /^[\d.]+$/.test(s)) { addEnts([polyOf(t, G.polar(t.pts[0], +s, Math.PI / 2))]); t.pts = []; return true; }
        return false;
      },
      preview: (t, c) => (t.pts.length ? [polyOf(t, c)] : []),
    },
    ellipse: {
      prompt: (t) => ['타원 중심', '첫 번째 축 끝점', '다른 축 거리 (점 또는 숫자)'][t.pts.length],
      point(t, p) { t.pts.push(p); if (t.pts.length === 3) { addEnts([ellOf(t.pts[0], t.pts[1], p)]); t.pts = []; } },
      text(t, s) { if (t.pts.length === 2 && /^[\d.]+$/.test(s)) { const [c, a] = t.pts; addEnts([{ type: 'ellipse', c, rx: G.dist(c, a), ry: +s, rot: G.ang(c, a) }]); t.pts = []; return true; } return false; },
      preview(t, c) { if (t.pts.length === 1) return [{ type: 'line', p1: t.pts[0], p2: c }]; if (t.pts.length === 2) return [ellOf(t.pts[0], t.pts[1], c)]; return []; },
    },
    hatch: {
      pick: () => true,
      prompt: () => `닫힌 영역 안쪽 클릭 (무늬 ${S.current.set.hatch.pat}, 축척 ${S.current.set.hatch.sc}) · P 무늬 설정 · Enter 종료`,
      point(t, p) { const loops = boundaryAt(p); if (!loops) { say('닫힌 경계(닫힌 폴리선·원·타원·닫힌 스플라인)를 찾지 못했습니다.', 'warn'); return; } const h = S.current.set.hatch; addEnts([{ type: 'hatch', layer: layerFor('해치'), pat: h.pat, sc: h.sc, ang: h.ang, loops }]); say(`해치 면적 = ${G.fmt(G.entArea({ type: 'hatch', loops }), 3)}`); },
      text(t, s) { if (/^P$/i.test(s)) { hatchDlg(); return true; } return false; },
    },
    point: { prompt: () => '점 위치 · Enter 종료', point(t, p) { addEnts([{ type: 'point', p, size: autoTextH() * 0.6 }]); } },
    wall: {
      prompt: (t) => (t.pts.length ? `다음 점 · C 닫기 · Enter 완료 (두께 ${S.current.set.wall})` : `벽 시작점 · 두께 입력 <${S.current.set.wall}>`),
      point(t, p) { t.pts.push(p); },
      text(t, s) { if (!t.pts.length && /^[\d.]+$/.test(s) && +s > 0) { S.current.set.wall = +s; return true; } if (/^C$/i.test(s) && t.pts.length >= 3) { addEnts(SY.makeWall([...t.pts, t.pts[0]], S.current.set.wall, 'center', layerFor('외형선'))); end(); return true; } return false; },
      enter(t) { if (t.pts.length >= 2) addEnts(SY.makeWall(t.pts, S.current.set.wall, 'center', layerFor('외형선'))); return false; },
      preview: (t, c) => (t.pts.length ? SY.makeWall([...t.pts, c], S.current.set.wall) : []),
    },
    text: {
      prompt: (t) => (t.stage === 'txt' ? '문자 입력 후 Enter (빈 줄 Enter = 끝)' : `문자 시작점 (높이 ${G.fmt(autoTextH())})`),
      point(t, p) { if (t.stage === 'txt') return; t.pts = [p]; t.stage = 'txt'; t.data.h = autoTextH(); setTimeout(() => cmdRef.current?.focus(), 30); },
      text(t, s) { if (t.stage !== 'txt') return false; if (!s) { end(); return true; } addEnts([{ type: 'text', layer: layerFor('문자'), p: t.pts[0], h: t.data.h, text: s, rot: 0 }]); t.pts = [{ x: t.pts[0].x, y: t.pts[0].y - t.data.h * 1.6 }]; return true; },
      acceptEmpty: (t) => t.stage === 'txt',
    },
    move: xfTool('move'), copy: xfTool('copy'), rotate: xfTool('rotate'), mirror: xfTool('mirror'), scale: xfTool('scale'),
    erase: { sel: true, init() { const ids = selection().map((e) => e.id); removeIds(ids); say(`지우기: ${ids.length}개`); return 'done'; } },
    explode: { sel: true, init() { const s = S.current, sel = selection(); const map = new Map(); let n = 0; for (const e of sel) { const ex = G.explode(e, s.ents); if (ex.length === 1 && ex[0] === e) continue; map.set(e.id, ex.map((x) => clean({ ...x, gid: undefined }))); n++; } if (n) replace(map); say(`분해: ${n}개`); s.sel.clear(); return 'done'; } },
    join: { sel: true, init() { const s = S.current, sel = selection(); const res = M.joinEnts(sel, Math.max(1e-6, 0.5 / s.view.s)); const ids = new Set(sel.map((e) => e.id)); commit(freezeDims([...s.ents.filter((e) => !ids.has(e.id)), ...res.map(clean)], ids)); say(`결합: ${sel.length}개 → ${res.length}개`); s.sel.clear(); return 'done'; } },
    group: { sel: true, init() { const gid = G.uid(); const ids = new Set(selection().map((e) => e.id)); commit(S.current.ents.map((e) => (ids.has(e.id) ? { ...e, gid } : e))); say(`그룹: ${ids.size}개`); return 'done'; } },
    ungroup: { sel: true, init() { const ids = new Set(selection().map((e) => e.id)); commit(S.current.ents.map((e) => (ids.has(e.id) ? clean({ ...e, gid: undefined }) : e))); say('그룹 해제'); return 'done'; } },
    stretch: {
      prompt: (t) => (!t.data.r ? (t.data.win1 ? '걸침 창 반대 구석' : '걸침 창 첫 구석 (신축할 꼭짓점을 감싸기)') : t.pts.length ? '두 번째 점' : '기준점'),
      point(t, p) {
        if (!t.data.r && !t.data.win1) { t.data.win1 = p; return; }
        if (!t.data.r) { const a = t.data.win1; t.data.r = { x1: Math.min(a.x, p.x), y1: Math.min(a.y, p.y), x2: Math.max(a.x, p.x), y2: Math.max(a.y, p.y) }; delete t.data.win1; t.data.ids = S.current.ents.filter((e) => isVisible(e) && !isLocked(e) && G.inWindow(e, S.current.ents, t.data.r, true)).map((e) => e.id); say(`${t.data.ids.length}개 객체`); return; }
        if (!t.pts.length) { t.pts.push(p); return; }
        const f = G.fMove(p.x - t.pts[0].x, p.y - t.pts[0].y), ids = new Set(t.data.ids);
        commit(S.current.ents.map((e) => (ids.has(e.id) ? M.stretchEnt(e, t.data.r, f) : e))); end();
      },
      preview(t, c) { if (!t.pts.length || !t.data.r) return []; const f = G.fMove(c.x - t.pts[0].x, c.y - t.pts[0].y), ids = new Set(t.data.ids); return [...S.current.ents.filter((e) => ids.has(e.id)).map((e) => M.stretchEnt(e, t.data.r, f)), { type: 'line', p1: t.pts[0], p2: c }]; },
    },
    offset: {
      pick: (t) => t.data.d != null && !t.data.e,
      init(t) { t.data.d = null; },
      prompt: (t) => (t.data.d == null ? `간격 거리 입력 <${S.current.set.offset}> · Enter 기본값` : t.data.e ? '띄울 쪽 클릭' : `간격띄우기할 객체 선택 (거리 ${t.data.d}) · Enter 종료`),
      point(t, p) {
        if (t.data.d == null) { t.data.d = S.current.set.offset; }
        if (!t.data.e) { const e = pickOf(['line', 'poly', 'circle', 'arc', 'ellipse', 'spline'])(p); if (e) t.data.e = e; return; }
        const n = M.offsetEnt(t.data.e, t.data.d, p); if (n) addEnts([n]); else say('간격띄우기를 할 수 없습니다.', 'warn'); t.data.e = null;
      },
      text(t, s) { if (t.data.d == null && /^[\d.]+$/.test(s) && +s > 0) { t.data.d = +s; S.current.set.offset = +s; return true; } return false; },
      enter(t) { if (t.data.d == null) { t.data.d = S.current.set.offset; return true; } return false; },
      preview(t, c) { if (!t.data.e || t.data.d == null) return []; const o = M.offsetEnt(t.data.e, t.data.d, c); return o ? [o] : []; },
    },
    arrayrect: { sel: true, init() { form('직사각형 배열', [{ k: 'rows', label: '행 개수', v: 3 }, { k: 'cols', label: '열 개수', v: 4 }, { k: 'dy', label: '행 간격 (Y)', v: 50 }, { k: 'dx', label: '열 간격 (X)', v: 50 }], (o) => { const r = Math.max(1, Math.round(o.rows)), c = Math.max(1, Math.round(o.cols)); addEnts(M.arrayRect(selection(), r, c, +o.dx, +o.dy)); say(`배열: ${r}×${c}`, 'ok'); fitIfOutside(); }); return 'done'; } },
    arraypolar: {
      sel: true, prompt: () => '배열 중심점',
      point(t, p) { form('원형 배열', [{ k: 'n', label: '항목 개수 (원본 포함)', v: 6 }, { k: 'ang', label: '채울 각도 (°)', v: 360 }, { k: 'rot', label: '항목 회전', v: true, type: 'check' }], (o) => { addEnts(M.arrayPolar(selection(), p, Math.max(2, Math.round(o.n)), +o.ang, !!o.rot)); say(`원형 배열: ${o.n}개`, 'ok'); }); end(); },
    },
    trim: { pick: () => true, prompt: () => '자를 부분 클릭 (모든 객체가 경계) · Enter 종료', point(t, p) { const e = pick(p, 10); if (!e || isLocked(e)) return say('자를 객체를 클릭하세요.', 'warn'); const r = M.trimEnt(e, p, S.current.ents.filter(isVisible)); if (!r) return say('교차하는 경계가 없습니다.', 'warn'); const s = S.current; const out = s.ents.flatMap((x) => (x.id === e.id ? r : [x])); commit(r.some((x) => x.id === e.id) ? out : freezeDims(out, new Set([e.id]))); } },
    extend: { pick: () => true, prompt: () => '연장할 끝 쪽을 클릭 · Enter 종료', point(t, p) { const e = pick(p, 10); if (!e || isLocked(e)) return say('연장할 객체를 클릭하세요.', 'warn'); const n = M.extendEnt(e, p, S.current.ents.filter(isVisible)); if (!n) return say('연장할 경계가 없습니다.', 'warn'); replace(new Map([[e.id, n]])); } },
    break: {
      pick: (t) => !t.data.e,
      prompt: (t) => (t.data.e ? '두 번째 끊기 점 (@ = 같은 점에서 분할)' : '끊을 객체 선택 (선택한 점이 첫 번째 점)'),
      point(t, p) { if (!t.data.e) { const e = pickOf(['line', 'poly', 'circle', 'arc'])(p); if (e) { t.data.e = e; t.data.a = G.nearestOn(e, p) || p; } return; } doBreak(t, G.nearestOn(t.data.e, p) || p); },
      text(t, s) { if (t.data.e && s === '@') { doBreak(t, t.data.a); return true; } return false; },
    },
    fillet: cornerTool(false), chamfer: cornerTool(true),
    lengthen: {
      pick: () => true,
      prompt: () => { const s = S.current.set; return `변경할 끝 클릭 (${{ delta: '증분', total: '전체', percent: '퍼센트' }[s.lenMode]} ${s.lenVal}) · DE/T/P 방식 · 숫자 = 값`; },
      point(t, p) { const e = pickOf(['line', 'arc'])(p); if (!e) return; const s = S.current.set; const n = M.lengthenEnt(e, p, s.lenMode, s.lenVal); if (n) replace(new Map([[e.id, n]])); else say('길이를 바꿀 수 없습니다.', 'warn'); },
      text(t, s) { const o = S.current.set; if (/^DE$/i.test(s)) o.lenMode = 'delta'; else if (/^T$/i.test(s)) o.lenMode = 'total'; else if (/^P$/i.test(s)) o.lenMode = 'percent'; else if (/^-?[\d.]+$/.test(s)) o.lenVal = +s; else return false; return true; },
    },
    matchprop: {
      pick: () => true,
      prompt: (t) => (t.data.src ? '대상 객체 선택 · Enter 종료' : '원본 객체 선택'),
      point(t, p) { const e = pick(p, 10); if (!e) return; if (!t.data.src) { t.data.src = e; say(`원본: ${TYPE_K[e.type]} (${e.layer})`); return; } if (isLocked(e)) return; const src = t.data.src; replace(new Map([[e.id, clean({ ...e, layer: src.layer, color: src.color, lt: src.lt, lw: src.lw, ...(e.type === 'text' && src.type === 'text' ? { h: src.h } : {}), ...(e.type === 'dim' && src.type === 'dim' ? { th: src.th } : {}) })]])); },
    },
    dimlin: dimLinTool('linear'), dimali: dimLinTool('aligned'),
    dimrad: radTool('radius'), dimdia: radTool('diameter'),
    dimang: {
      prompt: (t) => (t.data.vtx ? ['각도 꼭짓점', '첫 번째 끝점', '두 번째 끝점'][t.pts.length] : t.data.c ? '호 위치 지정' : t.data.l1 ? '두 번째 선 선택' : '첫 번째 선 선택 (Enter: 꼭짓점 지정)'),
      pick: (t) => !t.data.c && !t.data.vtx,
      point(t, p) {
        if (t.data.vtx) { t.pts.push(p); if (t.pts.length === 3) { t.data.c = t.pts[0]; t.data.p1 = t.pts[1]; t.data.p2 = t.pts[2]; t.data.vtx = false; t.pts = []; } return; }
        if (t.data.c) { addEnts([{ type: 'dim', layer: dimLayer(), kind: 'angular', th: autoTh(), c: t.data.c, p1: t.data.p1, p2: t.data.p2, r: G.dist(t.data.c, p) }]); end(); return; }
        const e = pick(p, 10, ['line']); if (!e) return say('선을 선택하세요.', 'warn');
        if (!t.data.l1) { t.data.l1 = e; t.data.q1 = p; return; }
        const X = G.lineLine(t.data.l1.p1, t.data.l1.p2, e.p1, e.p2); if (!X) return say('평행한 선입니다.', 'warn');
        const c = { x: X.x, y: X.y }, side = (l, q) => { const f = G.closestOnLine(q, l.p1, l.p2); return G.dist(c, f) > 1e-9 ? f : G.dist(c, l.p1) > G.dist(c, l.p2) ? l.p1 : l.p2; };
        t.data.c = c; t.data.p1 = side(t.data.l1, t.data.q1); t.data.p2 = side(e, p);
      },
      enter(t) { if (!t.data.l1 && !t.data.c && !t.data.vtx) { t.data.vtx = true; return true; } return false; },
      preview: (t, c) => (t.data.c ? [{ type: 'dim', kind: 'angular', th: autoTh(), c: t.data.c, p1: t.data.p1, p2: t.data.p2, r: G.dist(t.data.c, c) }] : []),
    },
    dimcont: chainDim(false), dimbase: chainDim(true),
    qdim: {
      sel: true, prompt: () => '치수선 위치 (도형 위·아래 = 가로, 좌·우 = 세로)',
      point(t, p) {
        const sel = selection(); const pts = []; for (const e of sel) for (const q of G.snapPoints(e)) if (['end', 'cen'].includes(q.kind)) pts.push(q);
        if (pts.length < 2) { say('치수 낼 점이 부족합니다.', 'warn'); return end(); }
        const b = G.extents(sel); const horiz = p.y < b.y1 || p.y > b.y2;
        const key = (q) => Math.round((horiz ? q.p.x : q.p.y) * 1000) / 1000;
        const uniq = [...new Map(pts.map((q) => [key(q), q])).values()].sort((a, c) => key(a) - key(c));
        const th = autoTh(), list = [];
        for (let i = 1; i < uniq.length; i++) { const A = uniq[i - 1], B = uniq[i]; const n = { type: 'dim', layer: dimLayer(), kind: horiz ? 'horizontal' : 'vertical', th, a: { ...A.p, ...(A.ref ? { ref: A.ref } : {}) }, b: { ...B.p, ...(B.ref ? { ref: B.ref } : {}) } }; placeDim(n, p); list.push(n); }
        addEnts(list); say(`빠른 치수 ${list.length}개`, 'ok'); end();
      },
    },
    leader: {
      prompt: (t) => (t.stage === 'txt' ? '지시선 문자 입력 후 Enter' : t.pts.length ? '다음 점 · Enter 문자 입력' : '화살표 끝점'),
      point(t, p) { if (t.stage !== 'txt') t.pts.push(p); },
      enter(t) { if (t.pts.length >= 2 && t.stage !== 'txt') { t.stage = 'txt'; setTimeout(() => cmdRef.current?.focus(), 30); return true; } return false; },
      text(t, s) { if (t.stage !== 'txt') return false; addEnts([{ type: 'leader', layer: dimLayer(), pts: t.pts, text: s, h: autoTh() }]); end(); return true; },
      acceptEmpty: (t) => t.stage === 'txt',
      preview: (t, c) => (t.pts.length && t.stage !== 'txt' ? [{ type: 'leader', pts: [...t.pts, c], text: '', h: autoTh() }] : []),
    },
    tol: {
      init(t) { if (t.data.cells) return; form('기하공차 기입틀', [{ k: 'sym', label: '기호', v: '⌖', type: 'select', options: ['⏤ 진직도', '⏥ 평면도', '○ 진원도', '⌭ 원통도', '⌒ 선의 윤곽도', '⌓ 면의 윤곽도', '∠ 경사도', '⫽ 평행도', '⟂ 직각도', '⌖ 위치도', '◎ 동축도', '⌯ 대칭도', '↗ 원주 흔들림'] }, { k: 'val', label: '공차 값', v: 'Ø0.1', type: 'text' }, { k: 'd1', label: '데이텀 1', v: 'A', type: 'text' }, { k: 'd2', label: '데이텀 2', v: '', type: 'text' }, { k: 'd3', label: '데이텀 3', v: '', type: 'text' }], (o) => startTool('tol', { cells: [String(o.sym).split(' ')[0], o.val, o.d1, o.d2, o.d3] }, true)); return 'done'; },
      prompt: () => '기입틀 위치', point(t, p) { addEnts([{ type: 'tol', layer: dimLayer(), p, h: autoTh(), cells: t.data.cells }]); end(); },
      preview: (t, c) => (t.data.cells ? [{ type: 'tol', p: c, h: autoTh(), cells: t.data.cells }] : []),
    },
    datum: {
      init(t) { t.data.letter = t.data.letter || 'A'; },
      prompt: (t) => `데이텀 위치 (문자 ${t.data.letter} · 다른 문자 입력 가능)`,
      point(t, p) { addEnts([{ type: 'datum', layer: dimLayer(), p, h: autoTh(), letter: t.data.letter }]); t.data.letter = String.fromCharCode(t.data.letter.charCodeAt(0) + 1); },
      text(t, s) { if (/^[A-Z]{1,2}$/i.test(s)) { t.data.letter = s.toUpperCase(); return true; } return false; },
      preview: (t, c) => [{ type: 'datum', p: c, h: autoTh(), letter: t.data.letter }],
    },
    block: {
      sel: true,
      init(t) { if (t.data.name) return; form('블록 만들기', [{ k: 'name', label: '블록 이름', v: '블록' + (Object.keys(S.current.blocks).length + 1), type: 'text' }], (o) => { const n = String(o.name).trim(); if (!n) return; if (S.current.blocks[n]) return flash('같은 이름의 블록이 있습니다'); startTool('block', { name: n }, true); }); return 'done'; },
      prompt: () => '블록 기준점',
      point(t, p) {
        const s = S.current, sel = selection(); if (!sel.length) return end();
        const ids = new Set(sel.map((e) => e.id));
        const blocks = { ...s.blocks, [t.data.name]: { base: p, ents: JSON.parse(JSON.stringify(sel)).map((e) => clean({ ...e, gid: undefined })) } };
        G.CTX.blocks = blocks;
        const ins = { id: G.uid(), type: 'insert', layer: s.curLayer, name: t.data.name, p, sx: 1, sy: 1, rot: 0 };
        commit([...freezeDims(s.ents, ids).filter((e) => !ids.has(e.id)), ins], null, blocks); s.sel.clear(); say(`블록 "${t.data.name}" 만듦`, 'ok'); end();
      },
    },
    insert: {
      init(t) { if (t.data.name) return; setDlg({ kind: 'insert', tab: 'blocks' }); return 'done'; },
      prompt: (t) => `삽입점 ("${t.data.name}", 축척 ${t.data.sc}, 회전 ${t.data.rot}°) · Enter 종료`,
      point(t, p) { addEnts([{ type: 'insert', name: t.data.name, p, sx: t.data.sc, sy: t.data.sc, rot: (t.data.rot * Math.PI) / 180 }]); },
      preview: (t, c) => [{ type: 'insert', name: t.data.name, p: c, sx: t.data.sc, sy: t.data.sc, rot: (t.data.rot * Math.PI) / 180 }],
    },
    symbols: { init() { setDlg({ kind: 'insert', tab: 'lib' }); return 'done'; } },
    paste: {
      init() { if (!S.current.clip) { say('복사한 객체가 없습니다 (Ctrl+C).', 'warn'); return 'done'; } },
      prompt: () => '붙여넣을 위치 · Enter 종료',
      point(t, p) { const c = S.current.clip; const f = G.fMove(p.x - c.base.x, p.y - c.base.y); addEnts(c.ents.map((e) => ({ ...G.transformEnt(e, f), id: G.uid() }))); },
      preview(t, c) { const cl = S.current.clip; if (!cl) return []; const f = G.fMove(c.x - cl.base.x, c.y - cl.base.y); return cl.ents.map((e) => G.transformEnt(e, f)); },
    },
    frame: {
      init(t) { if (t.data.opt) return; form('도면틀·표제란', [{ k: 'paper', label: '용지', v: 'A3', type: 'select', options: ['A0', 'A1', 'A2', 'A3', 'A4'] }, { k: 'portrait', label: '세로 방향', v: false, type: 'check' }, { k: 'scale', label: '축척 N (1:N, 단위 mm)', v: 1 }, { k: 'title', label: '도면명', v: S.current.name, type: 'text' }, { k: 'project', label: '공사명', v: '', type: 'text' }, { k: 'number', label: '도면번호', v: '', type: 'text' }, { k: 'company', label: '작성', v: '', type: 'text' }], (o) => startTool('frame', { opt: o }, true)); return 'done'; },
      prompt: () => '도면틀 왼쪽 아래 점',
      point(t, p) { addEnts(SY.makeFrame({ ...t.data.opt, scale: +t.data.opt.scale || 1, origin: p, layer: layerFor('도면틀') })); say('도면틀 삽입', 'ok'); end(); setTimeout(fitAll, 50); },
      preview: (t, c) => (t.data.opt ? SY.makeFrame({ ...t.data.opt, scale: +t.data.opt.scale || 1, origin: c }).filter((e) => e.type !== 'text') : []),
    },
    pvarray: {
      init(t) { if (t.data.opt) return; form('태양광 배열', [{ k: 'mw', label: '모듈 가로 (mm)', v: 1134 }, { k: 'mh', label: '모듈 세로 (mm)', v: 2382 }, { k: 'watt', label: '모듈 출력 (W)', v: 600 }, { k: 'cols', label: '열 (가로 장수)', v: 12 }, { k: 'rows', label: '행 (세로 장수)', v: 4 }, { k: 'rowsPerTable', label: '구조물당 행 수', v: 2 }, { k: 'gx', label: '모듈 간격 X', v: 20 }, { k: 'gy', label: '모듈 간격 Y', v: 20 }, { k: 'aisle', label: '구조물 이격거리', v: 4000 }, { k: 'portrait', label: '세로 배치', v: true, type: 'check' }], (o) => startTool('pvarray', { opt: o }, true)); return 'done'; },
      prompt: () => '배열 왼쪽 아래 점',
      point(t, p) { const r = SY.makeSolar({ ...t.data.opt, origin: p, layer: layerFor('외형선') }); addEnts(r.ents); say(`태양광 모듈 ${r.count}장, ${G.fmt(r.kw, 2)} kWp`, 'ok'); end(); setTimeout(fitAll, 50); },
    },
    chainage: {
      pick: () => true, prompt: () => '측점을 넣을 선형(선·폴리선·스플라인) 선택',
      point(t, p) { const e = pickOf(['line', 'poly', 'spline', 'arc'])(p); if (!e) return; form('측점', [{ k: 'step', label: '간격 (도면 단위)', v: 20000 }, { k: 'div', label: 'm 환산 (도면 단위 ÷)', v: 1000 }, { k: 'start', label: '시작 측점 (도면 단위)', v: 0 }, { k: 'h', label: '문자 높이', v: autoTextH() }], (o) => { addEnts(SY.makeChainage(e, +o.step, +o.div || 1, +o.h, layerFor('문자'), +o.start || 0)); say('측점 표시', 'ok'); }); end(); },
    },
    slope: {
      prompt: (t) => (t.pts.length ? '경사 끝점' : `경사 시작점 (${S.current.set.slope === 'ratio' ? '1:n' : '%'} 표기 · R/P 전환)`),
      point(t, p) { if (!t.pts.length) { t.pts.push(p); return; } addEnts(SY.makeSlope(t.pts[0], p, S.current.set.slope, autoTextH(), layerFor('치수'))); t.pts = []; },
      text(t, s) { if (/^R$/i.test(s)) S.current.set.slope = 'ratio'; else if (/^P$/i.test(s)) S.current.set.slope = 'percent'; else return false; return true; },
      preview: (t, c) => (t.pts.length ? SY.makeSlope(t.pts[0], c, S.current.set.slope, autoTextH()) : []),
    },
    qto: { init() { setDlg({ kind: 'qto' }); return 'done'; } },
    dist: {
      prompt: (t) => (t.pts.length ? '두 번째 점' : '첫 번째 점'),
      point(t, p) { if (!t.pts.length) { t.pts.push(p); return; } const a = t.pts[0]; say(`거리 = ${G.fmt(G.dist(a, p), 4)},  각도 = ${G.fmt((G.norm(G.ang(a, p)) * 180) / Math.PI, 3)}°,  ΔX = ${G.fmt(p.x - a.x, 4)},  ΔY = ${G.fmt(p.y - a.y, 4)}`, 'ok'); end(); },
      preview: (t, c) => (t.pts.length ? [{ type: 'line', p1: t.pts[0], p2: c }] : []),
    },
    area: {
      prompt: (t) => (t.data.obj ? '객체 선택' : t.pts.length ? '다음 점 · Enter 계산' : '첫 구석점 · O 객체 선택'),
      pick: (t) => !!t.data.obj,
      point(t, p) { if (t.data.obj) { const e = pick(p, 10); if (!e) return; const A = G.entArea(e), L = G.entLength(e); say(`${TYPE_K[e.type]}: 면적 = ${G.fmt(A, 4)} (${G.fmt(A / 1e6, 4)} m²), 둘레 = ${G.fmt(L, 4)}`, 'ok'); return; } t.pts.push(p); },
      text(t, s) { if (/^O$/i.test(s)) { t.data.obj = true; return true; } return false; },
      enter(t) { if (t.pts.length >= 3) { const A = Math.abs(G.polyArea(t.pts)), L = G.polyLen(t.pts, true); say(`면적 = ${G.fmt(A, 4)} (${G.fmt(A / 1e6, 4)} m²), 둘레 = ${G.fmt(L, 4)}`, 'ok'); } return false; },
      preview: (t, c) => (t.pts.length ? [{ type: 'poly', closed: true, pts: [...t.pts, c] }] : []),
    },
    id: { prompt: () => '점 지정', point(t, p) { say(`X = ${G.fmt(p.x, 4)}   Y = ${G.fmt(p.y, 4)}`, 'ok'); end(); } },
    divide: ptsAlongTool('divide'), measure: ptsAlongTool('measure'),
    selsim: { sel: true, init() { const s = S.current, sel = selection(); const keys = new Set(sel.map((e) => e.type + '|' + e.layer + '|' + (e.name || ''))); s.ents.forEach((e) => { if (keys.has(e.type + '|' + e.layer + '|' + (e.name || '')) && isVisible(e)) s.sel.add(e.id); }); say(`유사 선택: ${s.sel.size}개`); return 'done'; } },
    selall: { init() { const s = S.current; s.ents.filter((e) => isVisible(e) && !isLocked(e)).forEach((e) => s.sel.add(e.id)); say(`전체 선택: ${s.sel.size}개`); return 'done'; } },
    list: { sel: true, init() { for (const e of selection().slice(0, 20)) { const info = [`${TYPE_K[e.type]} · 도면층 ${e.layer}`]; const L = G.entLength(e), A = G.entArea(e); if (L) info.push(`길이 ${G.fmt(L, 3)}`); if (A) info.push(`면적 ${G.fmt(A, 3)}`); if (e.type === 'dim') info.push(`측정값 ${G.fmtD(G.dimPrims(e, S.current.ents).value || 0)}`); if (e.type === 'text') info.push(`"${e.text}"`); if (e.type === 'insert') info.push(`블록 ${e.name}`); say(info.join(' · ')); } return 'done'; } },
    textedit: { pick: () => true, prompt: () => '편집할 문자·치수·지시선 선택', point(t, p) { const e = pick(p, 10, ['text', 'dim', 'leader']); if (!e) return say('문자·치수·지시선을 선택하세요.', 'warn'); editText(e); end(); } },
    dimstyle: { init() { const d = G.CTX.dim; form('치수 스타일', [{ k: 'dec', label: '소수점 자리수', v: d.dec }, { k: 'arr', label: '화살표 크기 (문자 높이의 배수)', v: d.arr }, { k: 'ext', label: '보조선 연장 (배수)', v: d.ext }, { k: 'gap', label: '문자 간격 (배수)', v: d.gap }, { k: 'unit', label: '단위 접미사 (예: mm)', v: d.unit, type: 'text' }, { k: 'th', label: '새 치수 문자 높이 (0=자동)', v: S.current.set.dimTh }], (o) => { Object.assign(G.CTX.dim, { dec: Math.max(0, Math.min(6, Math.round(o.dec))), arr: +o.arr || 1, ext: +o.ext, gap: +o.gap, unit: String(o.unit || '') }); S.current.set.dimTh = Math.max(0, +o.th); G.clearCaches(); persist(); rerender(); redraw(); }); return 'done'; } },
    dimreassoc: {
      pick: (t) => !t.data.d,
      prompt: (t) => (!t.data.d ? '다시 연결할 선형 치수 선택' : t.pts.length ? '두 번째 점 (객체 스냅 위치)' : '첫 번째 점 (객체 스냅 위치)'),
      point(t, p, snap) { if (!t.data.d) { const e = pick(p, 10, ['dim']); if (e && e.a) t.data.d = e; else say('선형 치수를 선택하세요.', 'warn'); return; } t.pts.push(p); (t.data.refs ||= []).push(snap && snap.ref ? { x: p.x, y: p.y, ref: snap.ref } : { x: p.x, y: p.y }); if (t.pts.length === 2) { replace(new Map([[t.data.d.id, { ...t.data.d, a: t.data.refs[0], b: t.data.refs[1] }]])); say('치수를 다시 연결했습니다.', 'ok'); end(); } },
    },
    dimdisassoc: { sel: true, init() { const s = S.current, ids = new Set(selection().filter((e) => e.type === 'dim').map((e) => e.id)); commit(s.ents.map((e) => { if (!ids.has(e.id)) return e; const n = { ...e }; for (const k of ['a', 'b', 'c', 'p1', 'p2']) if (n[k]?.ref) { const p = G.resolvePt(s.ents, n[k]); n[k] = { x: p.x, y: p.y }; } if (n.ref) { const c = s.ents.find((x) => x.id === n.ref); if (c) { n.c = { ...c.c }; n.r = c.r; } delete n.ref; } return n; })); say(`연결 해제: ${ids.size}개`); return 'done'; } },
    dimstatus: { init() { const s = S.current, dims = s.ents.filter((e) => e.type === 'dim'); const assoc = dims.filter((e) => e.ref || ['a', 'b', 'c', 'p1', 'p2'].some((k) => e[k]?.ref)); const broken = assoc.filter((e) => (e.ref && !s.ents.some((x) => x.id === e.ref)) || ['a', 'b'].some((k) => e[k]?.ref && !G.refPoint(s.ents, e[k].ref))); say(`치수 ${dims.length}개 — 연관 ${assoc.length}개, 끊어짐 ${broken.length}개, 일반 ${dims.length - assoc.length}개`, 'ok'); return 'done'; } },
    zoomext: { init() { fitAll(); return 'done'; } }, zoomin: { init() { zoomCenter(1.5); return 'done'; } }, zoomout: { init() { zoomCenter(1 / 1.5); return 'done'; } },
    zoompaper: { init() { const fr = S.current.ents.filter((e) => e.layer === '도면틀'); fitRect(G.extents(fr.length ? fr : S.current.ents)); return 'done'; } },
    zoomprev: { init() { const s = S.current; const v = s.viewStack.pop(); if (v) { s.view = v; rerender(); redraw(); } else flash('이전 화면이 없습니다'); return 'done'; } },
    zoomwin: { prompt: (t) => (t.data.win1 ? '반대 구석' : '첫 번째 구석'), point(t, p) { if (!t.data.win1) { t.data.win1 = p; return; } const a = t.data.win1; fitRect({ x1: Math.min(a.x, p.x), y1: Math.min(a.y, p.y), x2: Math.max(a.x, p.x), y2: Math.max(a.y, p.y) }); end(); } },
    plot: { init() { setDlg({ kind: 'pdf' }); return 'done'; } },
    plotview: { init() { const cv = cvRef.current; const a = S2W(0, cv.clientHeight), b = S2W(cv.clientWidth, 0); setDlg({ kind: 'pdf', window: { x1: a.x, y1: a.y, x2: b.x, y2: b.y } }); return 'done'; } },
    open: { init: () => fileOpen('open', '.json,.dxf,.dwg,.pdf') },
    merge: { init: () => fileOpen('merge', '.dxf,.json') },
    compare: { init: () => fileOpen('compare', '.dxf,.json') },
    script: { init: () => fileOpen('script', '.scr,.txt') },
    macro: { init() { S.current.macroRec = []; say('매크로 기록 시작 — 명령줄 입력과 클릭 좌표를 기록합니다. ACTSTOP으로 끝내세요.', 'ok'); return 'done'; } },
    actstop: { init() { const s = S.current; if (!s.macroRec) { say('기록 중이 아닙니다.', 'warn'); return 'done'; } s.macro = s.macroRec.filter((x) => !/^(ACTSTOP|MACRO|기록 끝|매크로 기록)$/i.test(x)); s.macroRec = null; say(`매크로 저장: 입력 ${s.macro.length}개 (MPLAY로 재생)`, 'ok'); return 'done'; } },
    macroplay: { init() { const s = S.current; if (!s.macro?.length) { say('저장된 매크로가 없습니다.', 'warn'); return 'done'; } const m = s.macro; setTimeout(() => runScript(m), 0); return 'done'; } },
    help: { init() { setDlg({ kind: 'help' }); return 'done'; } },
    legend: { init() { setLeftOpen(true); setLeftTab('legend'); return 'done'; } },
    legendsel: { sel: true, init() { legendFromSel(); return 'done'; } },
    legendcheck: { init() { legendCheck(); return 'done'; } },
    legendtable: {
      init() { if (!S.current.legend?.items.length) { say('범례 기호가 없습니다. 먼저 범례를 만드세요.', 'warn'); setLeftOpen(true); setLeftTab('legend'); return 'done'; } ensureLegendBlocks(); },
      prompt: () => '범례표 왼쪽 위 점',
      point(t, p) { addEnts(legendTableEnts(p)); say('범례표 삽입', 'ok'); end(); },
      preview: (t, c) => legendTableEnts(c).filter((e) => e.type !== 'text'),
    },
  };

  // ---------- 명령 실행 ----------
  function startTool(id, data = {}, quiet) {
    const s = S.current, c = CM[id];
    if (!c) { if (doAction(id)) return; say(`알 수 없는 명령: ${id}`, 'warn'); return; }
    if (id !== 'select' && id !== 'pan' && !['help', 'open', 'plot'].includes(id)) s.lastCmd = id;
    s.tool = { id, pts: [], stage: 0, data: { ...data } };
    if (!quiet && CMD[id]) say(`명령: ${CMD[id].en} — ${CMD[id].k}`);
    if (c.sel && !selection().length) { s.tool.stage = 'sel'; rerender(); redraw(); return; }
    if (c.init && c.init(s.tool) === 'done') { if (S.current.tool === s.tool) end(); rerender(); redraw(); return; }
    rerender(); redraw();
    if (!coarse()) cmdRef.current?.focus();
  }
  const finish = () => {
    const s = S.current, t = s.tool, c = CM[t.id];
    if (t.stage === 'sel') {
      if (!selection().length) { say('선택된 객체가 없습니다.', 'warn'); return; }
      t.stage = 0; if (c.init && c.init(t) === 'done') { if (S.current.tool === t) end(); } rerender(); redraw(); return;
    }
    if (c && c.enter && c.enter(t)) { rerender(); redraw(); return; }
    end();
  };
  const cancel = () => { const s = S.current; if (s.replay) replayStep(1e9); if (s.tool.id === 'select') s.sel.clear(); else say('*취소*'); s.drag = null; end(); };
  const feedPoint = (p, snap) => {
    const s = S.current, t = s.tool, c = CM[t.id]; if (!c || !c.point) return;
    if (s.macroRec && t.id !== 'select') s.macroRec.push(`${G.fmt(p.x, 6)},${G.fmt(p.y, 6)}`);
    c.point(t, p, snap);
    rerender(); redraw();
  };
  function preview() {
    const s = S.current, t = s.tool, c = CM[t.id], cur = s.cursor; const out = [];
    if (cur && c && c.preview && t.stage !== 'sel') { try { out.push(...c.preview(t, cur)); } catch { /* 미리보기 실패는 무시 */ } }
    if (s.drag && s.drag.kind === 'grip' && cur) out.push(s.drag.grip.f(cur));
    return out;
  }

  // ---------- 포인터 ----------
  const evPt = (e) => { const r = cvRef.current.getBoundingClientRect(); return { sx: e.clientX - r.left, sy: e.clientY - r.top }; };
  const onDown = (e) => {
    const s = S.current; cvRef.current.setPointerCapture(e.pointerId);
    const { sx, sy } = evPt(e); s.pointers.set(e.pointerId, { sx, sy });
    if (s.pointers.size === 2) { const [a, b] = [...s.pointers.values()]; s.pinch = { d: Math.hypot(a.sx - b.sx, a.sy - b.sy), cx: (a.sx + b.sx) / 2, cy: (a.sy + b.sy) / 2 }; s.drag = null; return; }
    if (e.button === 1 || e.button === 2 || s.tool.id === 'pan') { s.drag = { kind: 'pan', sx, sy, sx0: sx, sy0: sy, right: e.button === 2 }; return; }
    const raw = S2W(sx, sy); s.raw = raw;
    const touch = e.pointerType === 'touch';
    if (s.tool.id === 'select') {
      const tol = (touch ? 16 : 8) / s.view.s;
      const g = allGrips().find((q) => G.dist(q.p, raw) < tol);
      if (g) { s.drag = { kind: 'grip', grip: g }; return; }
      s.drag = { kind: 'window', a: raw, b: raw, moved: false, shift: e.shiftKey, sx, sy, touch };
      return;
    }
    if (s.tool.stage === 'sel') { s.drag = { kind: 'window', a: raw, b: raw, moved: false, shift: true, sx, sy, touch, selStage: true }; return; }
    const { p, snap } = resolveCursor(raw);
    s.drag = { kind: 'tap', sx, sy, p, snap, touch };
  };
  const moveQ = useRef(null);
  const onMove = (e) => {
    const first = !moveQ.current; moveQ.current = { clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId };
    if (first) requestAnimationFrame(() => { const q = moveQ.current; moveQ.current = null; if (q) moveNow(q); });
  };
  const moveNow = (e) => {
    const s = S.current; const { sx, sy } = evPt(e);
    if (s.pointers.has(e.pointerId)) s.pointers.set(e.pointerId, { sx, sy });
    if (s.pinch && s.pointers.size === 2) { s.interacting = true; const [a, b] = [...s.pointers.values()]; const d = Math.hypot(a.sx - b.sx, a.sy - b.sy), cx = (a.sx + b.sx) / 2, cy = (a.sy + b.sy) / 2; s.view.ox += cx - s.pinch.cx; s.view.oy += cy - s.pinch.cy; zoomAt(cx, cy, d / (s.pinch.d || d)); s.pinch = { d, cx, cy }; return; }
    const d = s.drag;
    if (d && d.kind === 'pan') { s.interacting = true; s.view.ox += sx - d.sx; s.view.oy += sy - d.sy; d.sx = sx; d.sy = sy; redraw(); return; }
    const raw = S2W(sx, sy); s.raw = raw;
    if (d && d.kind === 'window') { if (Math.hypot(sx - d.sx, sy - d.sy) > 5) d.moved = true; d.b = raw; s.cursor = raw; redraw(); return; }
    if (d && d.kind === 'grip') { resolveCursor(raw, true); redraw(); return; }
    if (d && d.kind === 'tap' && d.touch) { resolveCursor(raw); d.p = s.cursor; d.snap = s.snap; redraw(); return; }
    resolveCursor(raw);
    if (s.tool.id === 'select' || pickMode()) { const h = pick(raw); s.hover = h ? h.id : null; } else s.hover = null;
    const c = s.cursor; if (coordRef.current && c) coordRef.current.textContent = `${G.fmt(c.x, 4)}, ${G.fmt(c.y, 4)}`;
    redraw();
  };
  const onUp = (e) => {
    if (moveQ.current) { const q = moveQ.current; moveQ.current = null; moveNow(q); }
    const s = S.current; s.pointers.delete(e.pointerId);
    if (s.pinch) { if (s.pointers.size < 2) s.pinch = null; s.drag = null; rerender(); return; }
    const d = s.drag; s.drag = null; if (!d) return;
    if (d.kind === 'pan') { if (d.right && Math.hypot(d.sx - d.sx0, d.sy - d.sy0) < 4) rightClick(); rerender(); return; }
    if (d.kind === 'grip') { const { p } = resolveCursor(s.raw || d.grip.p, true); const n = d.grip.f(p); commit(s.ents.map((x) => (x.id === n.id ? n : x))); return; }
    if (d.kind === 'window') {
      if (!d.moved) {
        const hit = pick(d.a, d.touch ? 14 : 8);
        if (!d.shift) s.sel.clear();
        if (hit) { if (isLocked(hit)) flash(`잠긴 도면층(${hit.layer})입니다`); else selectWithGroup(hit, !(d.shift && s.sel.has(hit.id) && !d.selStage)); }
      } else {
        const r = { x1: Math.min(d.a.x, d.b.x), y1: Math.min(d.a.y, d.b.y), x2: Math.max(d.a.x, d.b.x), y2: Math.max(d.a.y, d.b.y) };
        const crossing = d.b.x < d.a.x; if (!d.shift) s.sel.clear();
        for (const x of s.ents) if (isVisible(x) && !isLocked(x) && G.inWindow(x, s.ents, r, crossing)) selectWithGroup(x);
      }
      if (s.sel.size && s.tool.id === 'select' && !coarse() && window.innerWidth > 900) setRightOpen(true);
      rerender(); redraw(); return;
    }
    if (d.kind === 'tap') feedPoint(d.p, d.snap);
  };
  const rightClick = () => { const s = S.current; if (s.tool.id !== 'select' || s.tool.stage === 'sel') finish(); else if (s.lastCmd) startTool(s.lastCmd); };
  const onLeave = () => { const s = S.current; if (s.drag) return; s.cursor = null; s.snap = null; s.hover = null; redraw(); };
  const onDbl = () => { const s = S.current; const sel = s.ents.filter((e) => s.sel.has(e.id)); if (s.tool.id !== 'select' || sel.length !== 1) return; const e = sel[0]; if (['text', 'dim', 'leader'].includes(e.type)) editText(e); else setRightOpen(true); };

  // ---------- 명령줄 ----------
  const parseCoord = (s0) => {
    const s = S.current, lp = lastPt() || { x: 0, y: 0 };
    const str = s0.replace(/\s/g, '').replace(/，/g, ',');
    let m;
    if ((m = str.match(/^([@#])?(-?\d*\.?\d+),(-?\d*\.?\d+)$/))) { const x = +m[2], y = +m[3]; return m[1] === '@' ? { x: lp.x + x, y: lp.y + y } : { x, y }; }
    if ((m = str.match(/^(@)?(-?\d*\.?\d+)<(-?\d*\.?\d+)$/))) { const base = m[1] ? lp : { x: 0, y: 0 }; return G.polar(base, +m[2], (+m[3] * Math.PI) / 180); }
    if (/^-?\d*\.?\d+$/.test(str) && lastPt() && s.cursor) { const a = G.ang(lp, s.cursor); return G.polar(lp, +str, a); }
    return null;
  };
  function runCmd(raw) {
    const s = S.current, t = s.tool, c = CM[t.id], str = raw.trim();
    if (str) { s.hist.push(str); if (s.hist.length > 100) s.hist.shift(); }
    if (s.macroRec && str) s.macroRec.push(str);
    if (c && c.acceptEmpty && c.acceptEmpty(t)) { c.text(t, str); rerender(); redraw(); return; }
    if (!str) { if (t.id === 'select') { if (s.lastCmd) startTool(s.lastCmd); } else finish(); return; }
    const up = str.toUpperCase();
    if (c && c.text && t.stage !== 'sel' && c.text(t, str)) { rerender(); redraw(); return; }
    const id = ALIAS[up] || ALIAS[str] || ALIAS[up.replace(/\s/g, '')];
    if (id) { if (doAction(id)) return; startTool(id); return; }
    if (t.id !== 'select' && t.stage !== 'sel') { const p = parseCoord(str); if (p) { s.cursor = p; say(`  ${G.fmt(p.x, 4)}, ${G.fmt(p.y, 4)}`); feedPoint(p, null); return; } }
    if (/[가-힣]/.test(str) && str.length > 4) { setCad((v) => ({ ...v, open: true })); sendAI(str); return; }
    say(`알 수 없는 명령 또는 입력: ${str}`, 'warn');
  }
  function runScript(lines) {
    let n = 0;
    for (const ln of lines) { const x = ln.replace(/;.*$/, '').trim(); if (!x && ln.trim()) continue; runCmd(x); n++; }
    say(`스크립트 실행: ${n}줄`, 'ok');
  }
  const tog = (k) => { const s = S.current; s.set[k] = !s.set[k]; flash(`${{ osnap: '객체스냅', grid: '그리드', ortho: '직교', snapGrid: '스냅', polar: '극좌표 추적', dyn: '동적 입력', lw: '선가중치', mono: '단색 표시', fill: '채움 표시', white: '흰 배경', wheelPan: '휠·트랙패드 화면이동' }[k]} ${s.set[k] ? '켜짐' : '꺼짐'}`); if (k === 'ortho' && s.set.ortho) s.set.polar = false; if (k === 'polar' && s.set.polar) s.set.ortho = false; rerender(); redraw(); };
  function doAction(id) {
    const s = S.current;
    const map = {
      undo, redo: redoF, new: () => setDlg({ kind: 'new' }), savejson: saveJSON, savedxf: exportDXF, layer: () => { setLeftOpen(true); setLeftTab('layer'); }, regen: () => { G.clearCaches(); redraw(); },
      'x:dxf': exportDXF, 'x:json': saveJSON,
      'x:dwg': () => setDlg({ kind: 'msg', title: 'DWG로 저장', text: 'DWG는 Autodesk 전용 형식이라 브라우저에서 직접 만들 수 없습니다. 대신 DXF로 저장하면 AutoCAD·ZWCAD·캐드 뷰어에서 그대로 열리고, 그 프로그램에서 DWG로 다시 저장할 수 있습니다.', ok: exportDXF, okLabel: 'DXF로 저장' }),
      'x:svg': () => download(safeName() + '.svg', toSVG(s.ents, s.layers, { white: true }), 'image/svg+xml'),
      'x:png': async () => { const b = await toPNG(s.ents, s.layers, { white: true }); download(safeName() + '.png', b); },
      'x:csv': () => download(safeName() + '_물량.csv', SY.qtoCSV(SY.quantities(s.ents)), 'text/csv'),
      'v:bg': () => tog('white'), 'v:grid': () => tog('grid'), 'v:lw': () => tog('lw'), 'v:mono': () => tog('mono'), 'v:fill': () => tog('fill'), 'v:polar': () => tog('polar'), 'v:wheel': () => tog('wheelPan'),
      'v:left': () => setLeftOpen((v) => !v), 'v:right': () => setRightOpen((v) => !v), 'v:cmdbig': () => setCmdBig((v) => !v),
    };
    if (map[id]) { map[id](); return true; }
    return false;
  }

  const onKey = (e) => {
    const tag = e.target.tagName, inCmd = e.target === cmdRef.current;
    if ((tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') && !inCmd) return;
    if (dlg) { if (e.key === 'Escape') setDlg(null); return; }
    const ctrl = e.ctrlKey || e.metaKey, k = e.key.toLowerCase(), typing = inCmd && cmd;
    if (ctrl && k === 'z') { e.preventDefault(); return undo(); }
    if (ctrl && k === 'y') { e.preventDefault(); return redoF(); }
    if (ctrl && k === 's') { e.preventDefault(); return saveJSON(); }
    if (ctrl && k === 'o') { e.preventDefault(); return startTool('open'); }
    if (ctrl && k === 'p') { e.preventDefault(); return startTool('plot'); }
    if (ctrl && k === 'a' && !typing) { e.preventDefault(); startTool('selall', {}, true); return; }
    if (ctrl && k === 'c' && !typing) { const sel = selection(); if (sel.length) { e.preventDefault(); const b = G.extents(sel); S.current.clip = { ents: JSON.parse(JSON.stringify(sel)), base: { x: b.x1, y: b.y1 } }; flash(`${sel.length}개 복사`); } return; }
    if (ctrl && k === 'v' && !typing) { e.preventDefault(); startTool('paste'); return; }
    if (ctrl && e.key === 'F1') { e.preventDefault(); setRibbonOpen((v) => !v); return; }
    if (e.key === 'Escape') { setCmd(''); cancel(); return; }
    const fk = { F2: () => setCmdBig((v) => !v), F3: () => tog('osnap'), F7: () => tog('grid'), F8: () => tog('ortho'), F9: () => tog('snapGrid'), F10: () => tog('polar'), F12: () => tog('dyn') }[e.key];
    if (fk) { e.preventDefault(); fk(); return; }
    if (e.key === 'Delete' && !typing) { if (selection().length) { removeIds(selection().map((x) => x.id)); say('지우기'); } return; }
    if (inCmd) {
      const t = S.current.tool, ac = CM[t.id]?.acceptEmpty && CM[t.id].acceptEmpty(t);
      if (e.key === 'Enter' || (e.key === ' ' && !ac && !/[가-힣]/.test(cmd))) { e.preventDefault(); runCmd(cmd); setCmd(''); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); const h = S.current.hist; if (h.length) setCmd(h[h.length - 1]); }
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); runCmd(''); return; }
    if (e.key.length === 1 && !ctrl && !e.altKey) cmdRef.current?.focus();
  };
  useEffect(() => { window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); });

  // ---------- 파일 ----------
  async function download(filename, data, type) {
    const blob = data instanceof Blob ? data : new Blob([data], { type });
    if (aiRef.current.down) { try { await aiRef.current.down.save({ filename, data: blob }); flash(`${filename} 저장`); return; } catch (err) { if (err && (err.code === 'declined' || err.code === 'cancelled')) { flash('저장을 취소했습니다'); return; } } }
    try { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); flash(`${filename} 내려받기`); }
    catch { flash('이 화면에서는 내려받기가 막혀 있습니다'); }
  }
  const safeName = () => (S.current.name || '도면').replace(/[\\/:*?"<>|]/g, '_');
  function saveJSON() { const s = S.current; download(safeName() + '.json', JSON.stringify({ app: 'EUM CAD', version: 2, name: s.name, layers: s.layers, curLayer: s.curLayer, blocks: s.blocks, dimStyle: G.CTX.dim, ents: syncDims(s.ents) }), 'application/json'); }
  function exportDXF() { const s = S.current; download(safeName() + '.dxf', toDXF(s.ents, s.layers), 'application/dxf'); say('DXF 저장 (AutoCAD R12 호환)', 'ok'); }
  const dwgRef = useRef(null);
  async function dwgToDxf(buf) {
    if (!dwgRef.current) {
      say('DWG 변환기를 불러오는 중… (처음 한 번, 약 8MB)');
      try {
        const url = (f) => new URL('./' + f, window.location.href).href;
        const mod = await import(/* @vite-ignore */ url('libredwg-web.js'));
        dwgRef.current = await mod.default({ locateFile: (f) => url(f), print: () => {}, printErr: () => {} });
      } catch (err) { throw new Error('DWG 변환기를 불러오지 못했습니다: ' + (err?.message || err)); }
    }
    const W = dwgRef.current, inp = 'in.dwg', outp = 'out.dxf';
    try {
      W.FS.writeFile(inp, new Uint8Array(buf));
      const err = W.dwg_write_dxf(inp, outp);
      const ok = W.FS.analyzePath(outp, false).exists;
      if (!ok || err >= 128) throw new Error('DWG를 해석하지 못했습니다(오류 ' + err + '). 지원하지 않는 버전이거나 손상된 파일일 수 있습니다. CAD 프로그램에서 DXF로 저장해 열어 주세요.');
      return W.FS.readFile(outp);
    } finally {
      for (const f of [inp, outp]) { try { if (W.FS.analyzePath(f, false).exists) W.FS.unlink(f); } catch { /* 무시 */ } }
    }
  }
  const readDoc = async (file) => {
    const ext = file.name.split('.').pop().toLowerCase();
    if (ext === 'json') {
      const o = JSON.parse(await file.text());
      const layers = Array.isArray(o.layers) && o.layers.length ? o.layers.map((l) => ({ name: String(l.name), color: /^#[0-9a-f]{6}$/i.test(l.color) ? l.color : '#ffffff', visible: l.visible !== false, locked: !!l.locked, lt: l.lt || 'solid', lw: +l.lw || 0.25 })) : DEF_LAYERS;
      const blocks = o.blocks && typeof o.blocks === 'object' ? o.blocks : {};
      const prev = G.CTX.blocks; G.CTX.blocks = { ...prev, ...blocks };
      const ents = (o.ents || []).map((e) => G.sanitize(e, layers)).filter(Boolean);
      G.CTX.blocks = prev;
      if (o.dimStyle) Object.assign(G.CTX.dim, o.dimStyle);
      return { ents, layers, blocks, name: o.name, curLayer: o.curLayer };
    }
    if (ext === 'dxf') { const r = parseDXF(decodeDXF(await file.arrayBuffer())); return { ...r, layers: r.layers.map((l) => ({ lt: 'solid', lw: 0.25, ...l })) }; }
    if (ext === 'dwg') {
      const buf = await file.arrayBuffer(); const head = new TextDecoder('latin1').decode(new Uint8Array(buf, 0, 6));
      if (!/^AC10\d\d$/.test(head)) throw new Error('DWG 파일이 아니거나 손상된 파일입니다.');
      const out = await dwgToDxf(buf);
      const r = parseDXF(decodeDXF(out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength)));
      return { ...r, layers: r.layers.map((l) => ({ lt: 'solid', lw: 0.25, ...l })), warnings: [`DWG ${DWG_VER[head] || head} → 변환해서 열었습니다`, ...r.warnings] };
    }
    if (ext === 'pdf') throw new Error('PDF 도면 → CAD 변환은 다음 단계에서 추가됩니다. 지금은 DXF·JSON을 열 수 있습니다.');
    throw new Error('지원 형식: JSON(편집 원본), DXF');
  };
  const onFile = async (file) => {
    const s = S.current, mode = fileMode.current, name = file.name.replace(/\.[^.]+$/, '');
    try {
      if (mode === 'script') { runScript((await file.text()).split(/\r?\n/)); return; }
      if (mode === 'legendphoto') { await legendFromPhoto([file]); return; }
      if (mode === 'legendjson') {
        const o = JSON.parse(await file.text()); const lg = o.legend || o;
        if (!lg || !Array.isArray(lg.items)) throw new Error('범례 파일이 아닙니다.');
        const items = lg.items.filter((it) => it && it.name && it.def && Array.isArray(it.def.ents)).map((it) => ({ name: String(it.name), desc: String(it.desc || ''), sc: +it.sc || 1, def: { base: it.def.base || { x: 0, y: 0 }, ents: it.def.ents.map((e) => G.sanitize(e, null)).filter(Boolean) } }));
        if (!S.current.legend) legendSave(newLegend(String(lg.name || name)));
        legendAdd(items, file.name); return;
      }
      if (mode === 'legenddxf') {
        const r = await readDoc(file);
        const items = Object.entries(r.blocks || {}).filter(([n, b]) => !n.startsWith('*') && !/^A\$C/.test(n) && b.ents.length).map(([n, b]) => ({ name: n, desc: '', sc: 1, def: { base: b.base, ents: flattenDef(b.ents, r.blocks) } }));
        if (!items.length) { setDlg({ kind: 'msg', title: '블록이 없습니다', text: '이 파일에는 기호 블록이 없습니다. 범례 도면을 열고(DXF·DWG 열기) 기호를 하나씩 선택해서 "선택 → 범례 기호"로 등록하거나, 범례표를 사진으로 올려 주세요.' }); return; }
        legendAdd(items, file.name); return;
      }
      const r = await readDoc(file);
      if (mode === 'open') {
        commit(r.ents, r.layers, r.blocks || {}); s.curLayer = r.curLayer && r.layers.some((l) => l.name === r.curLayer) ? r.curLayer : r.layers[0].name; s.name = r.name || name; s.sel.clear();
        say(`열기: ${file.name} — 객체 ${r.ents.length}개, 도면층 ${r.layers.length}개, 블록 ${Object.keys(r.blocks || {}).length}개`, 'ok');
        (r.warnings || []).slice(0, 6).forEach((w) => say('  ⚠ ' + w, 'warn'));
        persist(); setTimeout(fitAll, 30);
      } else if (mode === 'merge') {
        const layers = [...s.layers]; for (const l of r.layers) if (!layers.some((x) => x.name === l.name)) layers.push(l);
        const blocks = { ...s.blocks }; for (const [k, v] of Object.entries(r.blocks || {})) if (!blocks[k]) blocks[k] = v;
        const ids = new Set(s.ents.map((e) => e.id));
        commit([...s.ents, ...r.ents.map((e) => (ids.has(e.id) ? { ...e, id: G.uid() } : e))], layers, blocks);
        say(`합치기: ${file.name}에서 객체 ${r.ents.length}개 추가`, 'ok'); setTimeout(fitAll, 30);
      } else if (mode === 'compare') {
        const sig = (e, ents) => { const b = G.bbox(e, ents); return b ? `${e.type}|${[b.x1, b.y1, b.x2, b.y2].map((v) => Math.round(v * 100) / 100).join(',')}` : ''; };
        const prevBlocks = G.CTX.blocks; G.CTX.blocks = { ...prevBlocks, ...(r.blocks || {}) }; G.clearCaches();
        const mine = s.ents.filter((e) => !/^비교_/.test(e.layer));
        const A = new Set(mine.map((e) => sig(e, mine))), B = new Map(r.ents.map((e) => [sig(e, r.ents), e]));
        const added = [...B.entries()].filter(([k]) => !A.has(k)).map(([, e]) => e);
        const removed = mine.filter((e) => !B.has(sig(e, mine)));
        const addMarks = added.map((e) => { const b = G.bbox(e, r.ents); return b; }).filter(Boolean);
        G.CTX.blocks = prevBlocks; G.clearCaches();
        const box = (b, layer) => { const p = Math.max(0.5, (b.x2 - b.x1 + b.y2 - b.y1) * 0.04); return { id: G.uid(), type: 'poly', layer, closed: true, pts: [{ x: b.x1 - p, y: b.y1 - p }, { x: b.x2 + p, y: b.y1 - p }, { x: b.x2 + p, y: b.y2 + p }, { x: b.x1 - p, y: b.y2 + p }] }; };
        const layers = s.layers.filter((l) => !/^비교_/.test(l.name)).concat([{ name: '비교_추가', color: '#22c55e', lt: 'dash', lw: 0.5, visible: true, locked: false }, { name: '비교_삭제', color: '#ef4444', lt: 'dash', lw: 0.5, visible: true, locked: false }]);
        commit([...mine, ...addMarks.map((b) => box(b, '비교_추가')), ...removed.map((e) => box(G.bbox(e, mine), '비교_삭제'))], layers);
        say(`도면 비교 (${file.name}): 상대 도면에만 있는 객체 ${added.length}개 = 초록 상자, 현재 도면에만 있는 객체 ${removed.length}개 = 빨강 상자. 비교_ 도면층을 끄거나 지우면 됩니다.`, 'ok');
      }
    } catch (err) { say('파일 오류: ' + err.message, 'warn'); setDlg({ kind: 'msg', title: '파일을 열 수 없습니다', text: err.message }); }
  };
  const newDoc = () => { const s = S.current; commit([], JSON.parse(JSON.stringify(DEF_LAYERS)), {}); s.curLayer = '외형선'; s.name = '새 도면'; s.sel.clear(); persist(); fitRect({ x1: 0, y1: 0, x2: 420, y2: 297 }); setDlg(null); say('새 도면 (A3 · 단위 mm)'); };

  // ---------- AI 캐디 ----------
  const applyOpsTo = (ents0, layers0, ops, idmap) => {
    let ents = ents0, layers = layers0;
    for (const op of ops) {
      if (!op || typeof op !== 'object') continue;
      if (op.op === 'clear') { ents = []; continue; }
      if (op.op === 'addLayer' && op.name && !layers.some((l) => l.name === op.name)) { layers = [...layers, { name: String(op.name).slice(0, 40), color: /^#[0-9a-f]{6}$/i.test(op.color) ? op.color : '#ffffff', visible: true, locked: false, lt: ['solid', 'dash', 'center', 'phantom'].includes(op.lt) ? op.lt : 'solid', lw: 0.25 }]; continue; }
      if (op.op === 'add' && op.entity) {
        const raw = { ...op.entity }; if (!raw.layer) raw.layer = S.current.curLayer;
        const fix = (q) => (q && q.ref && idmap[q.ref.id] ? { ...q, ref: { ...q.ref, id: idmap[q.ref.id] } } : q);
        if (raw.type === 'dim') { for (const k of ['a', 'b', 'c', 'p1', 'p2']) raw[k] = fix(raw[k]); if (raw.ref && idmap[raw.ref]) raw.ref = idmap[raw.ref]; }
        const n = G.sanitize(raw, layers); if (!n) continue;
        if (ents.some((x) => x.id === n.id)) { const nid = G.uid(); idmap[n.id] = nid; n.id = nid; }
        if (n.type === 'dim') { if (!(+op.entity.th > 0)) n.th = autoTh(); for (const k of ['a', 'b', 'c', 'p1', 'p2']) if (n[k]?.ref) { const p = G.refPoint(ents, n[k].ref); n[k] = p ? { ...n[k], x: p.x, y: p.y } : { x: n[k].x, y: n[k].y }; } }
        ents = [...ents, n];
      }
      if (op.op === 'update') { const id = idmap[op.id] || op.id; const i = ents.findIndex((x) => x.id === id); if (i >= 0) { const n = G.sanitize({ ...ents[i], ...op.entity, id }, layers); if (n) { ents = ents.slice(); ents[i] = n; } } }
      if (op.op === 'delete') { const id = idmap[op.id] || op.id; ents = freezeDims(ents, new Set([id])).filter((x) => x.id !== id); }
    }
    return { ents, layers };
  };
  function replayStep(n = 1) {
    const s = S.current, r = s.replay; if (!r) return;
    const ops = r.ops.slice(r.i, r.i + n); r.i += ops.length;
    const res = applyOpsTo(s.ents, s.layers, ops, r.idmap); s.ents = res.ents; s.layers = res.layers;
    persist(); redraw(); rerender();
    if (r.i >= r.ops.length) { clearTimeout(r.timer); s.replay = null; rerender(); fitIfOutside(); }
  }
  const playReplay = () => { const r = S.current.replay; if (!r) return; r.playing = true; const tick = () => { const q = S.current.replay; if (!q || !q.playing) return; replayStep(1); if (S.current.replay) S.current.replay.timer = setTimeout(tick, 420 / S.current.replay.speed); }; tick(); rerender(); };
  const startReplay = (steps) => {
    const s = S.current; if (s.replay) replayStep(1e9);
    ensureLegendBlocks();
    const need = new Set(steps.flatMap((x) => x.ops).filter((o) => o && o.op === 'add' && o.entity && o.entity.type === 'insert').map((o) => String(o.entity.name)));
    let blocks = null; for (const n of need) if (!s.blocks[n]) { for (const cat of Object.keys(SY.SYMBOLS)) if (SY.SYMBOLS[cat][n]) { blocks = blocks || { ...s.blocks }; blocks[n] = SY.symbolBlock(cat, n); break; } }
    if (blocks) { s.blocks = blocks; G.CTX.blocks = blocks; G.clearCaches(); }
    pushUndo();
    let ops = steps.flatMap((x) => x.ops.map((o) => ({ ...o, _step: x.title })));
    const idmap = {};
    const pre = ops.filter((o) => o.op === 'addLayer' || o.op === 'clear');
    if (pre.length) { const res = applyOpsTo(s.ents, s.layers, pre, idmap); s.ents = res.ents; s.layers = res.layers; ops = ops.filter((o) => !(o.op === 'addLayer' || o.op === 'clear')); }
    try { const all = applyOpsTo(s.ents, s.layers, ops, {}); const b = G.extents(all.ents); const cv = cvRef.current; if (b && cv) { const a = S2W(0, cv.clientHeight), c = S2W(cv.clientWidth, 0); if (b.x1 < a.x || b.x2 > c.x || b.y1 < a.y || b.y2 > c.y) fitRect(b); } } catch { /* 범위 계산 실패는 무시 */ }
    s.replay = { ops, i: 0, idmap, speed: 4, playing: false };
    playReplay();
  };
  function modelOpts() {
    const a = aiRef.current, m = AI_MODELS.find((x) => x.id === a.model) || AI_MODELS[0];
    return { model: m.model, modelTier: m.tier, effort: a.effort === 'auto' ? undefined : a.effort };
  }
  async function sendAI(text) {
    const files = text == null ? atts.map((x) => x.file) : [];
    const q = (text ?? aiText).trim(); if ((!q && !files.length) || aiRef.current.busy) return;
    if (files.length && attMode === 'legend') { setAtts([]); setAiText(''); await legendFromPhoto(files); return; }
    if (files.length && !(aiRef.current.sample && aiRef.current.engine === 'claude' && aiRef.current.img)) { setAi((a) => ({ ...a, chat: [...a.chat, { role: 'assistant', content: '사진으로 그리기는 claude.ai에서 이 페이지를 열고 AI 사용을 허용했을 때만 됩니다. 설정에서 AI 엔진을 Claude로 두세요.' }] })); return; }
    setAiText(''); setAtts([]);
    const chat = [...aiRef.current.chat, { role: 'user', content: q || '첨부 사진을 도면으로 그려줘', ...(files.length ? { imgs: files.map((f) => URL.createObjectURL(f)) } : {}) }];
    setAi((a) => ({ ...a, busy: true, chat }));
    try {
      const s = S.current, useAI = aiRef.current.sample && aiRef.current.engine === 'claude';
      const libNames = Object.values(SY.SYMBOLS).flatMap((c) => Object.keys(c));
      const r = useAI ? await askCaddy(aiRef.current.sample, q, syncDims(s.ents), s.layers, aiRef.current.chat.map((m) => ({ role: m.role, content: m.content })), { images: files, legend: legendForAI(), symbols: libNames, model: modelOpts() }) : localCaddy(q, s.ents);
      setAi((a) => ({ ...a, busy: false, applied: r.applied || a.applied, chat: [...chat, { role: 'assistant', model: r.applied, content: r.message, steps: r.steps.map((x) => ({ title: x.title, cmd: x.cmd, n: x.ops.length })) }] }));
      if (r.steps.some((x) => x.ops.length)) startReplay(r.steps);
      say(`캐디: ${r.message}`, 'ok');
    } catch (err) {
      const msg = err && err.code === 'not_granted' ? 'AI 사용이 허용되지 않아 규칙 기반으로 바꿨습니다.' : aiErr(err);
      setAi((a) => ({ ...a, busy: false, ...(err && err.code === 'not_granted' ? { engine: 'rule' } : {}), chat: [...chat, { role: 'assistant', content: msg }] }));
    }
  }

  // ---------- 화면 구성 ----------
  const s = S.current, t = s.tool;
  const selEnts = s.ents.filter((e) => s.sel.has(e.id));
  const one = selEnts.length === 1 ? selEnts[0] : null;
  const promptText = (() => { const c = CM[t.id]; if (t.stage === 'sel') return `${CMD[t.id]?.k || t.id}: 객체 선택 후 Enter (오른쪽 클릭 = 확인)`; return c && c.prompt ? c.prompt(t) : ''; })();
  const setLayers = (layers) => commit(s.ents, layers);
  const editSel = (patch) => commit(s.ents.map((e) => (s.sel.has(e.id) ? G.sanitize({ ...e, ...patch(e) }, s.layers) || e : e)));
  const replay = s.replay;
  const cadStyle = cad.x != null ? { left: cad.x, top: cad.y, right: 'auto', bottom: 'auto' } : {};
  const runRibbon = (id) => { if (doAction(id)) return; startTool(id); };
  const isOn = (id) => ({ 'v:bg': s.set.white, 'v:grid': s.set.grid, 'v:lw': s.set.lw, 'v:mono': !s.set.mono, 'v:fill': s.set.fill, 'v:polar': s.set.polar, 'v:wheel': s.set.wheelPan, 'v:left': leftOpen, 'v:right': rightOpen, 'v:cmdbig': cmdBig }[id]);
  const aiOn = ai.sample && ai.engine === 'claude';
  const addAtts = (files) => {
    const imgs = files.filter((f) => f && f.type && f.type.startsWith('image/')); if (!imgs.length) return;
    const max = (ai.img && ai.img.maxCount) || 5;
    setAtts((v) => [...v, ...imgs.map((file) => ({ file, url: URL.createObjectURL(file) }))].slice(0, max));
    setCad((v) => ({ ...v, open: true }));
  };
  const dragCad = (e) => {
    if (e.target.closest('button,select')) return;
    const box = e.currentTarget.parentElement.getBoundingClientRect(), host = wrapRef.current.getBoundingClientRect(); const ox = e.clientX - box.left, oy = e.clientY - box.top;
    const mv = (ev) => setCad((v) => ({ ...v, x: Math.max(0, Math.min(host.width - 160, ev.clientX - host.left - ox)), y: Math.max(0, Math.min(host.height - 60, ev.clientY - host.top - oy)) }));
    const up = () => { window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up);
  };

  return (
    <div className={'app' + (dark ? '' : ' light') + (cmdBig ? ' cbig' : '')}>
      <header className="top">
        <div className="brand"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M4 20L20 4M4 20h7M4 20v-7" stroke="#4fb4e6" strokeWidth="2.2" fill="none" strokeLinecap="round" /></svg><b>이음 CAD</b><small>2D 제도</small><span className="beta">베타</span></div>
        <div className="qa">
          {[['new', '새 도면', () => setDlg({ kind: 'new' })], ['open', '열기 (DXF·JSON)', () => startTool('open')], ['x:dxf', 'DXF로 저장', exportDXF], ['x:dwg', 'DWG로 저장', () => doAction('x:dwg')], ['plot', '플롯 (PDF)', () => startTool('plot')], ['undo', '실행취소 (Ctrl+Z)', undo], ['redo', '다시 실행 (Ctrl+Y)', redoF], ['v:left', '왼쪽 패널', () => setLeftOpen((v) => !v)], ['v:right', '특성 패널', () => setRightOpen((v) => !v)], ['theme', '밝게/어둡게', () => setDark((v) => !v)]].map(([ic, tt, fn]) => <button key={tt} className="ib" title={tt} aria-label={tt} onClick={fn}><Icon d={ICON[ic]} s={17} /></button>)}
        </div>
        <nav className="rtabs" role="tablist">
          {Object.keys(RIBBON).map((k) => <button key={k} role="tab" aria-selected={rtab === k} className={rtab === k && ribbonOpen ? 'on' : ''} onClick={() => { if (rtab === k) setRibbonOpen((v) => !v); else { setRtab(k); setRibbonOpen(true); } }}>{k}</button>)}
          <button className="ib" title="리본 접기·펴기 (Ctrl+F1)" aria-label="리본 접기·펴기" onClick={() => setRibbonOpen((v) => !v)}><Icon d={ribbonOpen ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'} s={16} /></button>
        </nav>
        <div className="tr">
          <button className={'aib' + (aiOn ? ' ok' : '')} onClick={() => setCad((v) => ({ ...v, open: true, set: true }))}>{aiOn ? 'AI 연결됨' : 'AI 연결하기'}</button>
          <label className="docbox"><span>도면</span><input className="docname" value={s.name} onChange={(e) => { s.name = e.target.value; persist(); rerender(); }} aria-label="도면 이름" /></label>
          <span className="meta">단위 mm · 캐디에게 말로 요청하세요</span>
        </div>
      </header>

      {ribbonOpen && (
        <div className="ribbon" role="toolbar" aria-label={`${rtab} 리본`}>
          {RIBBON[rtab].map(([gname, big, small]) => (
            <section className="rg" key={gname}>
              <div className="rgb">
                {big.map((id) => <button key={id} className={'rb big' + (t.id === id ? ' on' : '') + (isOn(id) ? ' tg' : '')} title={tip(id)} onClick={() => runRibbon(id)}><Icon d={ICON[id]} s={22} /><span>{label(id)}</span></button>)}
                {small.length > 0 && <div className="smalls" style={{ gridTemplateRows: `repeat(${Math.min(3, small.length)}, 26px)` }}>{small.map((id) => <button key={id} className={'rb sm' + (t.id === id ? ' on' : '') + (isOn(id) ? ' tg' : '')} title={tip(id)} onClick={() => runRibbon(id)}><Icon d={ICON[id]} s={15} /><span>{label(id)}</span></button>)}</div>}
              </div>
              <h6>{gname}</h6>
            </section>
          ))}
          {rtab === '홈' && (
            <section className="rg">
              <div className="rgb lyrg">
                <select value={s.curLayer} onChange={(e) => { s.curLayer = e.target.value; if (selEnts.length) editSel(() => ({ layer: e.target.value })); else rerender(); }} aria-label="현재 도면층">{s.layers.map((l) => <option key={l.name}>{l.name}</option>)}</select>
                <button className="rb sm" onClick={() => { setLeftOpen(true); setLeftTab('layer'); }}><Icon d="M12 3l9 5-9 5-9-5zM3 13l9 5 9-5" s={15} /><span>도면층 특성</span></button>
              </div>
              <h6>도면층</h6>
            </section>
          )}
        </div>
      )}

      <div className="work">
        {leftOpen && (
          <aside className="left">
            <div className="tabs">{[['order', '순서'], ['layer', '도면층'], ['legend', `범례${s.legend ? ` (${s.legend.items.length})` : ''}`]].map(([k, n]) => <button key={k} className={leftTab === k ? 'on' : ''} onClick={() => setLeftTab(k)}>{n}</button>)}<button className="x" title="패널 닫기" aria-label="패널 닫기" onClick={() => setLeftOpen(false)}>✕</button></div>
            {leftTab === 'order' && (
              <div className="pane">
                <div className="row">
                  <button title="선택 객체를 앞 순서로" onClick={() => { const ids = s.sel; commit([...s.ents.filter((e) => !ids.has(e.id)), ...s.ents.filter((e) => ids.has(e.id))]); }}>↑ 앞으로</button>
                  <button title="선택 객체를 뒤 순서로" onClick={() => { const ids = s.sel; commit([...s.ents.filter((e) => ids.has(e.id)), ...s.ents.filter((e) => !ids.has(e.id))]); }}>↓ 뒤로</button>
                  <small className="mut">{s.ents.length}개</small>
                </div>
                <ol className="order">
                  {[...s.ents].reverse().slice(0, 400).map((e) => <li key={e.id} className={s.sel.has(e.id) ? 'on' : ''} onClick={(ev) => { if (!ev.shiftKey) s.sel.clear(); selectWithGroup(e, !(ev.shiftKey && s.sel.has(e.id))); rerender(); redraw(); }} onDoubleClick={() => { const b = G.bbox(e, s.ents); if (b) { const w = Math.max(b.x2 - b.x1, b.y2 - b.y1, 1); fitRect({ x1: b.x1 - w, y1: b.y1 - w, x2: b.x2 + w, y2: b.y2 + w }); } }}><i style={{ background: styleOf(e, s.layers).color }} />{TYPE_K[e.type]}{e.type === 'insert' ? ` ${e.name}` : e.type === 'text' ? ` "${e.text.slice(0, 14)}"` : ''}<small>{e.layer}</small></li>)}
                  {s.ents.length > 400 && <li className="mut">…외 {s.ents.length - 400}개</li>}
                </ol>
              </div>
            )}
            {leftTab === 'legend' && (
              <LegendPanel legend={s.legend} lib={lgLib} busy={lgBusy}
                onSwitch={(n) => { if (!n) { S.current.legend = null; persist(); rerender(); return; } legendSave(loadLegendLib()[n]); say(`프로젝트 범례: ${n}`, 'ok'); }}
                onNew={() => form('새 프로젝트 범례', [{ k: 'n', label: '프로젝트 이름', v: s.name, type: 'text' }], (o) => { const n = String(o.n).trim(); if (!n) return; if (loadLegendLib()[n]) { legendSave(loadLegendLib()[n]); return flash('같은 이름의 범례를 불러왔습니다'); } legendSave(newLegend(n)); })}
                onDelete={() => setDlg({ kind: 'msg', title: '범례 삭제', text: `"${s.legend.name}" 범례를 이 기기에서 지웁니다. 이미 그린 도면의 기호는 그대로 남습니다.`, okLabel: '삭제', ok: () => { const lib = loadLegendLib(); delete lib[S.current.legend.name]; saveLegendLib(lib); setLgLib(lib); S.current.legend = null; persist(); rerender(); } })}
                onRename={() => form('범례 이름 바꾸기', [{ k: 'n', label: '새 이름', v: s.legend.name, type: 'text' }], (o) => { const n = String(o.n).trim(); if (n) legendSave({ ...S.current.legend, name: n }, S.current.legend.name); })}
                onStrict={(v) => legendSave({ ...S.current.legend, strict: v })}
                onEdit={(i, patch) => { const lg = S.current.legend; const items = lg.items.slice(); const old = items[i]; if (patch.name && items.some((x, j) => j !== i && x.name === patch.name)) return flash('같은 이름의 기호가 있습니다'); items[i] = { ...old, ...patch }; if (patch.name) { commit(S.current.ents.map((e) => (e.type === 'insert' && e.name === old.name ? { ...e, name: patch.name } : e))); } legendSave({ ...lg, items }); }}
                onRemove={(i) => { const lg = S.current.legend; legendSave({ ...lg, items: lg.items.filter((_, j) => j !== i) }); }}
                onInsert={insertLegend} onAdd={legendAddKind} onTable={() => startTool('legendtable')} onCheck={legendCheck}
                onExport={() => download(`범례_${s.legend.name.replace(/[\\/:*?"<>|]/g, '_')}.json`, JSON.stringify({ app: 'EUM CAD legend', legend: s.legend }), 'application/json')} />
            )}
            {leftTab === 'layer' && (
              <div className="pane">
                <ul className="layers">
                  {s.layers.map((l, i) => (
                    <li key={l.name + i} className={s.curLayer === l.name ? 'cur' : ''}>
                      <button className="lb" title={l.visible === false ? '켜기' : '끄기'} aria-label={`${l.name} ${l.visible === false ? '켜기' : '끄기'}`} onClick={() => setLayers(s.layers.map((x, j) => (j === i ? { ...x, visible: x.visible === false } : x)))}><Icon d={l.visible === false ? 'M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8M9.9 5.1A10 10 0 0 1 22 12a17 17 0 0 1-3 3.6M6.6 6.6A17 17 0 0 0 2 12s4 7 10 7a9.7 9.7 0 0 0 5.4-1.6' : 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 .01 0'} s={15} /></button>
                      <button className="lb" title="잠그면 선택·수정 안 됨" aria-label={`${l.name} 잠금`} onClick={() => setLayers(s.layers.map((x, j) => (j === i ? { ...x, locked: !x.locked } : x)))}><Icon d={l.locked ? 'M6 11h12v9H6zM8 11V7a4 4 0 0 1 8 0v4' : 'M6 11h12v9H6zM8 11V7a4 4 0 0 1 7.5-2'} s={15} /></button>
                      <ColorPick value={l.color} onChange={(c) => setLayers(s.layers.map((x, j) => (j === i ? { ...x, color: c } : x)))} />
                      <button className="lname" title="클릭: 현재 도면층 · 더블클릭: 이름 바꾸기" onClick={() => { s.curLayer = l.name; rerender(); }} onDoubleClick={() => form('도면층 이름 바꾸기', [{ k: 'n', label: '새 이름', v: l.name, type: 'text' }], (o) => { const n = String(o.n).trim(); if (!n || s.layers.some((x) => x.name === n)) return flash('이름이 비었거나 이미 있습니다'); commit(s.ents.map((e) => (e.layer === l.name ? { ...e, layer: n } : e)), s.layers.map((x, j) => (j === i ? { ...x, name: n } : x))); if (s.curLayer === l.name) s.curLayer = n; })}>{l.name}</button>
                      <select className="lt" value={l.lt || 'solid'} title="선종류" onChange={(e) => setLayers(s.layers.map((x, j) => (j === i ? { ...x, lt: e.target.value } : x)))}>{Object.entries(LT_NAMES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
                      <select className="lw" value={l.lw || 0.25} title="선가중치 mm" onChange={(e) => setLayers(s.layers.map((x, j) => (j === i ? { ...x, lw: +e.target.value } : x)))}>{[0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1].map((v) => <option key={v} value={v}>{v}</option>)}</select>
                      {l.name !== '0' ? <button className="lb" title="도면층 삭제" aria-label={`${l.name} 삭제`} onClick={() => { const left = s.ents.filter((e) => e.layer === l.name).length; if (left) return flash(`객체 ${left}개가 있는 도면층은 지울 수 없습니다`); setLayers(s.layers.filter((_, j) => j !== i)); if (s.curLayer === l.name) s.curLayer = '0'; }}>✕</button> : <span className="lb" />}
                    </li>
                  ))}
                </ul>
                <form className="row" onSubmit={(e) => { e.preventDefault(); const n = e.target.ln.value.trim(); if (!n || s.layers.some((l) => l.name === n)) return flash('이름이 비었거나 이미 있습니다'); setLayers([...s.layers, { name: n, color: ACI9[s.layers.length % 9], lt: 'solid', lw: 0.25, visible: true, locked: false }]); s.curLayer = n; e.target.reset(); }}>
                  <input name="ln" placeholder="새 도면층 이름" /><button>추가</button>
                </form>
              </div>
            )}
          </aside>
        )}

        <main className="stage" ref={wrapRef} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) { fileMode.current = 'open'; onFile(f); } }}>
          <canvas ref={cvRef} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onPointerLeave={onLeave} onContextMenu={(e) => e.preventDefault()} onDoubleClick={onDbl} />
          <div className="vlabel">평면 보기 · 선 표시</div>
          <div className="zbtn">
            <button title="확대" aria-label="확대" onClick={() => zoomCenter(1.4)}>＋</button><button title="축소" aria-label="축소" onClick={() => zoomCenter(1 / 1.4)}>－</button><button title="전체 보기" aria-label="전체 보기" onClick={fitAll}>⤢</button><button title="실행취소" aria-label="실행취소" onClick={undo}>↶</button>
          </div>
          {toast && <div className="toast" role="status">{toast}</div>}
          {(t.stage === 'sel' || (CM[t.id]?.enter && t.pts.length > 0)) && <div className="fab"><button onClick={finish}>{t.stage === 'sel' ? '선택 완료' : '완료'}</button><button onClick={cancel}>취소</button></div>}
          {replay && (
            <div className="replay">
              <b>캐디가 그리는 중</b><span className="mut">{replay.ops[replay.i]?._step || ''} {replay.i}/{replay.ops.length}</span>
              <button onClick={() => { if (replay.playing) { replay.playing = false; clearTimeout(replay.timer); rerender(); } else playReplay(); }}>{replay.playing ? '일시정지' : '재생'}</button>
              <button title="다음 객체 하나" onClick={() => { replay.playing = false; clearTimeout(replay.timer); replayStep(1); }}>한 개씩</button>
              <select value={replay.speed} aria-label="재생 속도" onChange={(e) => { replay.speed = +e.target.value; rerender(); }}>{[0.5, 1, 2, 4, 8, 20].map((v) => <option key={v} value={v}>{v}×</option>)}</select>
              <button className="pri" onClick={() => replayStep(1e9)}>즉시 완성</button>
            </div>
          )}

          {cad.open ? (
            <div className={'caddy' + (cad.big ? ' big' : '')} style={cadStyle}>
              <div className="ch" onPointerDown={dragCad} title="끌어서 옮기기">
                <span className="av" aria-hidden="true"><svg viewBox="0 0 24 24" width="22" height="22"><circle cx="12" cy="12" r="10" fill="#e0f2fe" /><circle cx="9" cy="11" r="1.6" fill="#0b4a6f" /><circle cx="15" cy="11" r="1.6" fill="#0b4a6f" /><path d="M8.5 15.2c2 1.6 5 1.6 7 0" stroke="#0b4a6f" strokeWidth="1.5" fill="none" strokeLinecap="round" /></svg></span>
                <div className="ct"><b>캐디</b><small><i className={aiOn ? 'dot ok' : 'dot'} />{aiOn ? `Claude · ${(AI_MODELS.find((x) => x.id === ai.model) || AI_MODELS[0]).short}` : '규칙 기반 (AI 끄기)'}</small></div>
                <span className="sp" />
                <button className="ib" title="설정 — AI 엔진" aria-label="설정" onClick={() => setCad((v) => ({ ...v, set: !v.set }))}><Icon d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M16 4v4M10 10v4M18 16v4" s={15} /></button>
                <button className="ib" title="창 크게 / 작게" aria-label="창 크기" onClick={() => setCad((v) => ({ ...v, big: !v.big }))}><Icon d={cad.big ? 'M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5' : 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5'} s={15} /></button>
                <button className="ib" title="대화 지우기" aria-label="대화 지우기" onClick={() => setAi((a) => ({ ...a, chat: [] }))}><Icon d={ICON.erase} s={15} /></button>
                <button className="ib" title="닫기" aria-label="닫기" onClick={() => setCad((v) => ({ ...v, open: false }))}><Icon d="M5 12h14" s={15} /></button>
              </div>
              {cad.set && (
                <div className="cset">
                  <label className="fld"><span>AI 엔진</span>
                    <select value={ai.engine} onChange={(e) => setAi((a) => ({ ...a, engine: e.target.value }))}>
                      <option value="claude" disabled={!ai.sample}>Claude (claude.ai 계정){ai.sample ? '' : ' — 이 화면에선 연결 안 됨'}</option>
                      <option value="rule">AI 연결 끄기 (규칙 기반)</option>
                    </select>
                  </label>
                  <label className="fld"><span>AI 모델</span>
                    <select value={ai.model} disabled={!aiOn} onChange={(e) => setAi((a) => ({ ...a, model: e.target.value }))}>
                      {AI_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
                    </select>
                  </label>
                  <label className="fld"><span>생각 깊이</span>
                    <select value={ai.effort} disabled={!aiOn} onChange={(e) => setAi((a) => ({ ...a, effort: e.target.value }))}>
                      <option value="auto">자동</option>
                      <option value="low">낮음 — 빠름</option>
                      <option value="medium">보통</option>
                      <option value="high">높음 — 정확, 느림</option>
                    </select>
                  </label>
                  {ai.applied && <p className="note">마지막 응답 모델: <b>{ai.applied}</b></p>}
                  <p className="note">요청과 도면 정보가 Claude로 전송됩니다. 규칙 기반은 "300x200 사각형 치수", "반지름 50 원" 같은 정해진 형식만 이해합니다.</p>
                </div>
              )}
              <div className="chat" ref={chatRef}>
                <div className="msg assistant">안녕하세요! 저는 AI 제도봇 캐디예요. 그리고 싶은 걸 말로 알려주시면 계획을 세우고, 이 화면에서 중심선 → 외형 → 치수 → 문자 순서로 직접 그려 드릴게요. 단계마다 같은 결과를 내는 CAD 명령도 같이 보여드려서 따라 하며 연습할 수 있어요.</div>
                {ai.chat.map((m, i) => (
                  <div key={i} className={'msg ' + m.role}>
                    {m.imgs && <div className="msgimgs">{m.imgs.map((u) => <img key={u} src={u} alt="첨부 사진" />)}</div>}
                    {m.content}
                    {m.model && <small className="mdl">{m.model}</small>}
                    {m.steps && m.steps.length > 0 && <ol className="steps">{m.steps.map((x, j) => <li key={j}><b>{x.title || `단계 ${j + 1}`}</b> <small>객체 {x.n}개</small>{x.cmd && <code>{x.cmd}</code>}</li>)}</ol>}
                  </div>
                ))}
                {ai.busy && <div className="msg assistant busy">캐디가 계획을 세우는 중…</div>}
              </div>
              <div className="chips">{EXAMPLES.map((x) => <button key={x} className="chip" onClick={() => sendAI(x)} disabled={ai.busy}>{x}</button>)}</div>
              {atts.length > 0 && (
                <div className="atts">
                  <div className="attimgs">{atts.map((a, i) => <span key={a.url} className="att"><img src={a.url} alt={`첨부 사진 ${i + 1}`} /><button type="button" aria-label="첨부 빼기" onClick={() => setAtts((v) => v.filter((_, j) => j !== i))}>✕</button></span>)}</div>
                  <div className="seg" role="radiogroup" aria-label="사진 용도">
                    <button type="button" role="radio" aria-checked={attMode === 'draw'} className={attMode === 'draw' ? 'on' : ''} onClick={() => setAttMode('draw')}>사진 보고 도면 그리기</button>
                    <button type="button" role="radio" aria-checked={attMode === 'legend'} className={attMode === 'legend' ? 'on' : ''} onClick={() => setAttMode('legend')}>범례표로 등록</button>
                  </div>
                </div>
              )}
              <form className="ask" onSubmit={(e) => { e.preventDefault(); sendAI(); }} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); e.stopPropagation(); addAtts([...e.dataTransfer.files]); }}>
                <button type="button" className="clip" title={ai.img ? '사진 첨부 (붙여넣기·끌어놓기도 됨)' : '사진 첨부는 claude.ai에서 AI를 허용하면 쓸 수 있습니다'} aria-label="사진 첨부" onClick={() => attRef.current.click()}><Icon d="M21 11l-8.5 8.5a5 5 0 0 1-7-7L14 4a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4L15.5 7" s={18} /></button>
                <textarea value={aiText} onChange={(e) => setAiText(e.target.value)} onPaste={(e) => { const f = [...e.clipboardData.files].filter((x) => x.type.startsWith('image/')); if (f.length) { e.preventDefault(); addAtts(f); } }} placeholder={atts.length ? (attMode === 'legend' ? '범례표 사진을 범례로 등록합니다 (메모 선택)' : '사진에 대한 설명을 덧붙이세요 — 예: 이 스케치를 1:1로, 벽 두께 200') : '가로 120mm, 세로 80mm 직사각형을 그리고, 가운데 지름 20mm 원과 치수를 넣어줘.'} rows={3} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); sendAI(); } }} />
                <button className="send" disabled={ai.busy || (!aiText.trim() && !atts.length)} aria-label="보내기"><Icon d="M4 12l16-8-6 16-2-6z" s={18} /></button>
                <input ref={attRef} type="file" accept="image/*" multiple hidden onChange={(e) => { addAtts([...e.target.files]); e.target.value = ''; }} />
              </form>
            </div>
          ) : (
            <button className="cadfab" onClick={() => setCad((v) => ({ ...v, open: true }))} title="캐디와 대화">캐디</button>
          )}
        </main>

        {rightOpen && (
          <aside className="right">
            <div className="tabs"><button className="on">특성</button><button className="x" title="패널 닫기" aria-label="패널 닫기" onClick={() => setRightOpen(false)}>✕</button></div>
            <div className="pane">
              {!selEnts.length && (
                <div className="tips">
                  <p className="mut">선택 없음</p>
                  <ul>
                    <li><code>L</code> 선 · <code>C</code> 원 · <code>REC</code> 사각형 · <code>TR</code> 자르기 · <code>O</code> 간격띄우기 · <code>F</code> 모깎기 · <code>DLI</code> 치수</li>
                    <li>좌표: <code>100,50</code> 절대 · <code>@30,0</code> 상대 · <code>@50&lt;45</code> 극좌표 · 숫자만 쓰면 커서 방향 거리</li>
                    <li><code>Enter</code>/<code>Space</code> 확정·직전 명령 반복 · <code>Esc</code> 취소 · 오른쪽 클릭 = Enter</li>
                    <li>휠 확대 · 가운데/오른쪽 끌기 이동 · 왼→오 창 선택, 오→왼 걸침 선택</li>
                    <li><code>F3</code> 객체스냅 · <code>F7</code> 그리드 · <code>F8</code> 직교 · <code>F9</code> 스냅 · <code>F10</code> 극좌표 · <code>Ctrl+Z</code> 실행취소</li>
                    <li>명령줄에 말로 쓰기: <i>가로 100 세로 60 사각형 그리고 가운데에 지름 20 구멍</i></li>
                  </ul>
                </div>
              )}
              {selEnts.length > 1 && <p className="mut">{selEnts.length}개 선택 — {Object.entries(selEnts.reduce((m, e) => ((m[TYPE_K[e.type]] = (m[TYPE_K[e.type]] || 0) + 1), m), {})).map(([k, v]) => `${k} ${v}`).join(', ')}</p>}
              {selEnts.length > 0 && (
                <div className="grid2">
                  <label className="fld"><span>도면층</span><select value={one ? one.layer : ''} onChange={(e) => editSel(() => ({ layer: e.target.value }))}>{!one && <option value="">(여러 개)</option>}{s.layers.map((l) => <option key={l.name}>{l.name}</option>)}</select></label>
                  <label className="fld"><span>색상</span><span className="row"><ColorPick value={(one && one.color) || styleOf(selEnts[0], s.layers).color} onChange={(c) => editSel(() => ({ color: c }))} /><button type="button" className="mini" onClick={() => commit(s.ents.map((e) => (s.sel.has(e.id) ? clean({ ...e, color: undefined }) : e)))}>도면층별</button></span></label>
                  <label className="fld"><span>선종류</span><select value={(one && one.lt) || ''} onChange={(e) => editSel(() => ({ lt: e.target.value || undefined }))}><option value="">도면층별</option>{Object.entries(LT_NAMES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
                  <label className="fld"><span>선가중치</span><select value={(one && one.lw) || ''} onChange={(e) => editSel(() => ({ lw: +e.target.value || undefined }))}><option value="">도면층별</option>{[0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1].map((v) => <option key={v} value={v}>{v} mm</option>)}</select></label>
                </div>
              )}
              {one && <h4>{TYPE_K[one.type]}{one.type === 'dim' ? ` · ${{ horizontal: '수평', vertical: '수직', aligned: '정렬', radius: '반지름', diameter: '지름', angular: '각도' }[one.kind]}${(one.ref || ['a', 'b', 'c', 'p1', 'p2'].some((k) => one[k]?.ref)) ? ' · 연관' : ''}` : ''}{one.gid ? ' · 그룹' : ''}</h4>}
              {one && <Props e={one} ents={s.ents} edit={editSel} blocks={s.blocks} />}
              {selEnts.length > 0 && <div className="row acts"><button onClick={() => startTool('move')}>이동</button><button onClick={() => startTool('copy')}>복사</button><button onClick={() => startTool('rotate')}>회전</button><button onClick={() => startTool('mirror')}>대칭</button><button className="danger" onClick={() => removeIds(selection().map((x) => x.id))}>삭제</button></div>}
            </div>
          </aside>
        )}
      </div>

      <footer className="bottom">
        <div className="log" aria-live="polite">{log.slice(cmdBig ? -40 : -3).map((l, i) => <div key={i} className={l.kind || ''}>{l.t}</div>)}</div>
        <div className="cmdline">
          <span className="lbl">› 명령:</span>
          <span className="pr">{promptText}</span>
          <input ref={cmdRef} value={cmd} onChange={(e) => setCmd(e.target.value)} placeholder="명령 또는 말로 입력 — 예: L · 원 · 가로 100 세로 60 사각형 그리고 가운데에 지름 20 구멍" autoCapitalize="off" autoComplete="off" spellCheck={false} enterKeyHint="go" aria-label="명령줄" />
          <button className="go" onClick={() => { runCmd(cmd); setCmd(''); }} aria-label="실행">↵</button>
        </div>
        <div className="status">
          <span className="xy" ref={coordRef}>—</span>
          <span className="st">모형</span>
          {[['grid', '그리드', 'F7'], ['snapGrid', '스냅', 'F9'], ['ortho', '직교', 'F8'], ['osnap', '객체스냅', 'F3'], ['polar', '극좌표', 'F10'], ['dyn', '동적입력', 'F12'], ['lw', '선가중치', '']].map(([k, n, f]) => <button key={k} className={s.set[k] ? 'on' : ''} onClick={() => tog(k)} onContextMenu={(e) => { e.preventDefault(); setDlg({ kind: 'snaps' }); }} title={(f ? f + ' · ' : '') + '오른쪽 클릭: 설정'}>{n}</button>)}
          <button className={cmdBig ? 'on' : ''} onClick={() => setCmdBig((v) => !v)} title="F2">명령줄</button>
          <button onClick={() => setDlg({ kind: 'snaps' })} title="스냅·그리드 설정">설정</button>
          <span className="spacer" />
          <span className="mut">{selEnts.length ? `${selEnts.length}개 선택` : '선택 없음'}</span>
        </div>
      </footer>

      <input ref={fileRef} type="file" hidden onChange={(e) => { const f = e.target.files[0]; if (f) onFile(f); e.target.value = ''; }} />

      {dlg && (
        <div className="dlgbg" onClick={() => setDlg(null)}>
          <div className={'dlg' + (['insert', 'qto', 'help'].includes(dlg.kind) ? ' wide' : '')} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            {dlg.kind === 'form' && <FormDlg d={dlg} close={() => setDlg(null)} />}
            {dlg.kind === 'msg' && <><h3>{dlg.title}</h3><p>{dlg.text}</p><div className="row end"><button onClick={() => setDlg(null)}>닫기</button>{dlg.ok && <button className="pri" onClick={() => { setDlg(null); dlg.ok(); }}>{dlg.okLabel || '확인'}</button>}</div></>}
            {dlg.kind === 'new' && <><h3>새 도면</h3><p>현재 도면을 비웁니다. 실행취소로 되돌릴 수 있지만, 필요하면 먼저 JSON 원본으로 저장하세요.</p><div className="row end"><button onClick={saveJSON}>JSON 저장</button><button onClick={() => setDlg(null)}>취소</button><button className="pri" onClick={newDoc}>새로 만들기</button></div></>}
            {dlg.kind === 'pdf' && <PdfDlg win={dlg.window} onClose={() => setDlg(null)} onOk={(o) => { setDlg(null); try { const buf = toPDF(s.ents, s.layers, { ...o, title: s.name, window: dlg.window }); download(safeName() + '.pdf', new Blob([buf], { type: 'application/pdf' })); say('PDF 플롯 완료', 'ok'); } catch (err) { say('PDF 오류: ' + err.message, 'warn'); } }} />}
            {dlg.kind === 'insert' && <InsertDlg tab0={dlg.tab} toLegend={dlg.toLegend} legend={s.legend} blocks={s.blocks} close={() => setDlg(null)}
              onLegend={(name, def, sc) => legendAdd([{ name, desc: '', sc, def }], '기호 모음')}
              onPick={(name, def, sc, rot) => { setDlg(null); if (def && !s.blocks[name]) commit(s.ents, null, { ...s.blocks, [name]: def }); else ensureLegendBlocks(); startTool('insert', { name, sc, rot }); }} />}
            {dlg.kind === 'qto' && <QtoDlg rows={SY.quantities(s.ents)} close={() => setDlg(null)} csv={() => download(safeName() + '_물량.csv', SY.qtoCSV(SY.quantities(s.ents)), 'text/csv')} table={() => { setDlg(null); const b = G.extents(s.ents) || { x2: 0, y2: 0 }; addEnts(SY.qtoTable(SY.quantities(s.ents), { x: b.x2 + autoTextH() * 4, y: b.y2 }, autoTextH(), layerFor('문자'))); setTimeout(fitAll, 30); }} />}
            {dlg.kind === 'snaps' && (<><h3>스냅 · 그리드 설정</h3><div className="snaps">{Object.keys(s.set.modes).map((k) => <label key={k} className="fld chk"><input type="checkbox" checked={s.set.modes[k]} onChange={(e) => { s.set.modes[k] = e.target.checked; rerender(); }} /> {SNAPNAME[k]}</label>)}</div>
              <div className="grid2"><NumIn label="그리드·스냅 간격" value={s.set.gridStep} onChange={(v) => { if (v > 0) { s.set.gridStep = v; rerender(); redraw(); } }} /><NumIn label="극좌표 각도 증분 (°)" value={s.set.polarInc} onChange={(v) => { if (v > 0) { s.set.polarInc = v; rerender(); } }} /><NumIn label="문자 높이 (0=자동)" value={s.set.textH} onChange={(v) => { s.set.textH = Math.max(0, v); rerender(); }} /><NumIn label="치수 문자 높이 (0=자동)" value={s.set.dimTh} onChange={(v) => { s.set.dimTh = Math.max(0, v); rerender(); }} /></div>
              <div className="row end"><button className="pri" onClick={() => setDlg(null)}>닫기</button></div></>)}
            {dlg.kind === 'help' && (<><h3>명령 목록</h3><div className="helpgrid">{Object.values(CMD).filter((c) => c.id !== 'select').map((c) => <button key={c.id} onClick={() => { setDlg(null); startTool(c.id); }}><code>{c.key}</code> {c.k}</button>)}</div>
              <p className="note">좌표: <code>100,50</code> 절대 · <code>@100,0</code> 상대 · <code>@200&lt;30</code> 극좌표 · 숫자 = 커서 방향 거리. 명령 중 옵션 문자(C 닫기, U 취소, R 반지름, P 폴리선 등)는 명령줄 앞쪽 안내에 표시됩니다. Ctrl+C/V 복사·붙여넣기, Ctrl+A 전체 선택.</p>
              <div className="row end"><button className="pri" onClick={() => setDlg(null)}>닫기</button></div></>)}
          </div>
        </div>
      )}
    </div>
  );
}

function label(id) { return CMD[id]?.k || VIEW_LABEL[id] || id; }
function tip(id) { const c = CMD[id]; return c ? `${c.k} — ${c.en} (${c.key})` : VIEW_LABEL[id] || id; }
function Icon({ d, s = 20 }) { return <svg viewBox="0 0 24 24" width={s} height={s} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d || 'M4 12h16'} /></svg>; }
function NumIn({ label: lb, value, onChange }) {
  return <label className="fld"><span>{lb}</span><input type="number" step="any" defaultValue={G.fmt(value, 4)} key={G.fmt(value, 4)} onBlur={(e) => { const v = parseFloat(e.target.value); if (isFinite(v) && G.fmt(v, 4) !== G.fmt(value, 4)) onChange(v); }} onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }} /></label>;
}
function ColorPick({ value, onChange }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="cpick">
      <button type="button" className="sw" style={{ background: value }} onClick={() => setOpen(!open)} aria-label="색상 선택" />
      {open && <span className="cpop" onMouseLeave={() => setOpen(false)}>{ACI9.map((c, i) => <button type="button" key={c} title={`색 ${i + 1}`} style={{ background: c }} onClick={() => { onChange(c); setOpen(false); }} />)}<input type="color" value={value} onChange={(e) => { onChange(e.target.value); setOpen(false); }} aria-label="사용자 색" /></span>}
    </span>
  );
}
function FormDlg({ d, close }) {
  const [v, setV] = useState(() => Object.fromEntries(d.fields.map((f) => [f.k, f.v])));
  return (
    <form onSubmit={(e) => { e.preventDefault(); close(); const o = {}; for (const f of d.fields) o[f.k] = ['text', 'select', 'check'].includes(f.type) ? v[f.k] : +v[f.k]; d.ok(o); }}>
      <h3>{d.title}</h3>
      <div className="grid2">
        {d.fields.map((f, i) => f.type === 'check'
          ? <label key={f.k} className="fld chk"><input type="checkbox" checked={!!v[f.k]} onChange={(e) => setV({ ...v, [f.k]: e.target.checked })} /> {f.label}</label>
          : f.type === 'select'
            ? <label key={f.k} className="fld"><span>{f.label}</span><select value={v[f.k]} onChange={(e) => setV({ ...v, [f.k]: e.target.value })}>{f.options.map((o) => <option key={o} value={o.split(' ')[0]}>{o}</option>)}</select></label>
            : <label key={f.k} className="fld"><span>{f.label}</span><input type={f.type === 'text' ? 'text' : 'number'} step="any" value={v[f.k]} onChange={(e) => setV({ ...v, [f.k]: e.target.value })} autoFocus={i === 0} /></label>)}
      </div>
      {d.note && <p className="note">{d.note}</p>}
      <div className="row end"><button type="button" onClick={close}>취소</button><button className="pri">확인</button></div>
    </form>
  );
}
function PdfDlg({ onClose, onOk, win }) {
  const [o, setO] = useState({ paper: 'A3', orient: 'landscape', mono: true, titleBlock: false, scale: 0, lw: true });
  return (<>
    <h3>{win ? '화면 맞춤 플롯' : 'PDF로 플롯'}</h3>
    <div className="grid2">
      <label className="fld"><span>용지</span><select value={o.paper} onChange={(e) => setO({ ...o, paper: e.target.value })}>{['A4', 'A3', 'A2', 'A1', 'A0'].map((p) => <option key={p}>{p}</option>)}</select></label>
      <label className="fld"><span>방향</span><select value={o.orient} onChange={(e) => setO({ ...o, orient: e.target.value })}><option value="landscape">가로</option><option value="portrait">세로</option></select></label>
      <label className="fld"><span>축척 1/N (0 = 용지 맞춤)</span><input type="number" min="0" value={o.scale} onChange={(e) => setO({ ...o, scale: Math.max(0, +e.target.value) })} /></label>
      <label className="fld chk"><input type="checkbox" checked={o.mono} onChange={(e) => setO({ ...o, mono: e.target.checked })} /> 흑백 출력</label>
      <label className="fld chk"><input type="checkbox" checked={o.lw} onChange={(e) => setO({ ...o, lw: e.target.checked })} /> 선가중치 적용</label>
      <label className="fld chk"><input type="checkbox" checked={o.titleBlock} onChange={(e) => setO({ ...o, titleBlock: e.target.checked })} /> 간이 표제란</label>
    </div>
    <p className="note">{win ? '지금 화면에 보이는 범위를 출력합니다.' : '보이는 도면층 전체를 출력합니다.'} 도면틀을 넣었다면 간이 표제란은 끄세요.</p>
    <div className="row end"><button onClick={onClose}>취소</button><button className="pri" onClick={() => onOk({ ...o, lw: o.lw ? undefined : false })}>PDF 만들기</button></div>
  </>);
}
function InsertDlg({ tab0, blocks, close, onPick, onLegend, toLegend, legend }) {
  const lgNames = new Set((legend?.items || []).map((x) => x.name));
  const user = Object.keys(blocks).filter((n) => !n.startsWith('*') && !lgNames.has(n));
  const strict = legend?.strict && !toLegend;
  const [tab, setTab] = useState(toLegend ? 'lib' : legend?.items.length ? 'legend' : tab0 === 'lib' || !user.length ? 'lib' : 'blocks');
  const [added, setAdded] = useState([]);
  const cats = Object.keys(SY.SYMBOLS);
  const [cat, setCat] = useState(cats[0]);
  const [sc, setSc] = useState(10);
  const [rot, setRot] = useState(0);
  const thumb = (def) => <Thumb def={def} size={60} />;
  return (<>
    <h3>{toLegend ? '기호 모음 → 범례에 추가' : '블록 삽입 · 기호 모음'}</h3>
    {toLegend && <p className="note">누르는 기호가 프로젝트 범례에 들어갑니다. 여러 개 골라도 됩니다.{added.length ? ` 추가됨: ${added.join(', ')}` : ''}</p>}
    {strict && <p className="note">"범례 기호만 쓰기"가 켜져 있어 프로젝트 범례 기호만 보입니다.</p>}
    <div className="tabs inline">{[...(legend?.items.length && !toLegend ? [['legend', `프로젝트 범례 (${legend.items.length})`]] : []), ...(strict ? [] : [['lib', '기호 모음'], ...(toLegend ? [] : [['blocks', `도면 블록 (${user.length})`]])])].map(([k, n]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{n}</button>)}</div>
    {tab === 'lib' && !strict && <div className="tabs inline sub">{cats.map((c) => <button key={c} className={cat === c ? 'on' : ''} onClick={() => { setCat(c); setSc(c === '건축' ? 1 : 10); }}>{c}</button>)}</div>}
    <div className="syms">
      {tab === 'legend' && legend.items.map((it) => <button key={it.name} onClick={() => onPick(it.name, null, it.sc || 1, rot)} title={it.desc || ''}>{thumb(it.def)}<span>{it.name}</span></button>)}
      {tab === 'lib' && Object.keys(SY.SYMBOLS[cat]).map((n) => { const def = SY.symbolBlock(cat, n); return <button key={n} className={added.includes(n) ? 'on' : ''} onClick={() => { if (toLegend) { onLegend(n, def, sc); setAdded((v) => [...v, n]); } else onPick(n, def, sc, rot); }}>{thumb(def)}<span>{n}</span></button>; })}
      {tab === 'blocks' && user.map((n) => <button key={n} onClick={() => onPick(n, null, sc, rot)}>{thumb(blocks[n])}<span>{n}</span></button>)}
      {tab === 'blocks' && !user.length && <p className="note">도면에 블록이 없습니다. 객체를 선택하고 "블록 만들기(B)"를 쓰거나 블록이 든 DXF를 열면 여기에 나옵니다.</p>}
    </div>
    <div className="grid2">{tab === 'legend' ? <label className="fld"><span>축척</span><output>범례에 정한 축척</output></label> : <label className="fld"><span>축척</span><input type="number" step="any" value={sc} onChange={(e) => setSc(+e.target.value || 1)} /></label>}<label className="fld"><span>회전 (°)</span><input type="number" step="any" value={rot} onChange={(e) => setRot(+e.target.value || 0)} /></label></div>
    <p className="note">전기·통신·소방 기호는 약 10 단위 크기라 축척 10이면 약 100mm입니다. 건축 기호(문·창문 등)는 실제 mm 크기라 축척 1로 넣으세요. 삽입한 기호 수는 물량 산출에서 이름별로 셉니다.</p>
    <div className="row end"><button onClick={close}>닫기</button></div>
  </>);
}
function QtoDlg({ rows, close, csv, table }) {
  return (<>
    <h3>물량 산출</h3>
    <div className="qtowrap"><table className="qto"><thead><tr><th>도면층</th><th>항목</th><th>개수</th><th>길이</th><th>면적</th></tr></thead>
      <tbody>{rows.map((r, i) => <tr key={i}><td>{r.layer}</td><td>{r.item}</td><td className="n">{r.count}</td><td className="n">{r.length ? G.fmt(r.length, 1) : ''}</td><td className="n">{r.area ? G.fmt(r.area, 1) : ''}</td></tr>)}</tbody></table></div>
    <p className="note">길이·면적은 도면 단위(mm, mm²) 기준입니다. 블록(기호)은 이름별로 개수를 셉니다.</p>
    <div className="row end"><button onClick={close}>닫기</button><button onClick={table}>도면에 표 넣기</button><button className="pri" onClick={csv}>CSV 내려받기</button></div>
  </>);
}
function Props({ e, ents, edit, blocks }) {
  const P = (k, lb, sub) => <NumIn key={k + sub} label={lb} value={e[k][sub]} onChange={(v) => edit((x) => ({ [k]: { ...x[k], [sub]: v } }))} />;
  const deg = (r) => (r * 180) / Math.PI, rad = (d) => (d * Math.PI) / 180;
  const Out = ({ lb, v }) => <label className="fld"><span>{lb}</span><output>{v}</output></label>;
  switch (e.type) {
    case 'line': return <div className="grid2">{P('p1', '시작 X', 'x')}{P('p1', '시작 Y', 'y')}{P('p2', '끝 X', 'x')}{P('p2', '끝 Y', 'y')}
      <NumIn label="길이" value={G.dist(e.p1, e.p2)} onChange={(v) => edit((x) => ({ p2: G.polar(x.p1, v, G.ang(x.p1, x.p2)) }))} /><NumIn label="각도 (°)" value={deg(G.ang(e.p1, e.p2))} onChange={(v) => edit((x) => ({ p2: G.polar(x.p1, G.dist(x.p1, x.p2), rad(v)) }))} /></div>;
    case 'circle': case 'arc': return <div className="grid2">{P('c', '중심 X', 'x')}{P('c', '중심 Y', 'y')}<NumIn label="반지름" value={e.r} onChange={(v) => v > 0 && edit(() => ({ r: v }))} /><NumIn label="지름" value={e.r * 2} onChange={(v) => v > 0 && edit(() => ({ r: v / 2 }))} />
      {e.type === 'arc' && <><NumIn label="시작각 (°)" value={deg(e.a1)} onChange={(v) => edit(() => ({ a1: rad(v) }))} /><NumIn label="끝각 (°)" value={deg(e.a2)} onChange={(v) => edit(() => ({ a2: rad(v) }))} /></>}
      <Out lb={e.type === 'arc' ? '호 길이' : '둘레'} v={G.fmt(G.entLength(e), 3)} />{e.type === 'circle' && <Out lb="면적" v={G.fmt(G.entArea(e), 3)} />}</div>;
    case 'ellipse': return <div className="grid2">{P('c', '중심 X', 'x')}{P('c', '중심 Y', 'y')}<NumIn label="장축 반지름" value={e.rx} onChange={(v) => v > 0 && edit(() => ({ rx: v }))} /><NumIn label="단축 반지름" value={e.ry} onChange={(v) => v > 0 && edit(() => ({ ry: v }))} /><NumIn label="회전 (°)" value={deg(e.rot || 0)} onChange={(v) => edit(() => ({ rot: rad(v) }))} /></div>;
    case 'poly': case 'spline': return <>
      <label className="fld chk"><input type="checkbox" checked={!!e.closed} onChange={(ev) => edit(() => ({ closed: ev.target.checked }))} /> 닫힘</label>
      <div className="grid2"><Out lb="길이" v={G.fmt(G.entLength(e), 3)} />{e.closed && <Out lb="면적" v={G.fmt(G.entArea(e), 3)} />}</div>
      <div className="verts">{e.pts.slice(0, 60).map((p, i) => <div className="grid2" key={i}><NumIn label={`${i + 1} X`} value={p.x} onChange={(v) => edit((x) => ({ pts: x.pts.map((q, j) => (j === i ? { ...q, x: v } : q)) }))} /><NumIn label={`${i + 1} Y`} value={p.y} onChange={(v) => edit((x) => ({ pts: x.pts.map((q, j) => (j === i ? { ...q, y: v } : q)) }))} /></div>)}</div></>;
    case 'text': return <><label className="fld"><span>내용</span><input defaultValue={e.text} key={e.id + e.text} onBlur={(ev) => ev.target.value !== e.text && edit(() => ({ text: ev.target.value }))} /></label>
      <div className="grid2">{P('p', 'X', 'x')}{P('p', 'Y', 'y')}<NumIn label="높이" value={e.h} onChange={(v) => v > 0 && edit(() => ({ h: v }))} /><NumIn label="회전 (°)" value={deg(e.rot || 0)} onChange={(v) => edit(() => ({ rot: rad(v) }))} />
        <label className="fld"><span>정렬</span><select value={e.align || 'left'} onChange={(ev) => edit(() => ({ align: ev.target.value === 'center' ? 'center' : undefined }))}><option value="left">왼쪽</option><option value="center">가운데</option></select></label></div></>;
    case 'dim': return <>
      <p className="mut">측정값: <b>{G.fmtD(G.dimPrims(e, ents).value || 0)}</b>{(e.ref || e.a?.ref) ? ' — 연결된 형상을 고치면 자동 갱신' : ''}</p>
      <label className="fld"><span>문자 대체 (&lt;&gt; = 측정값, 비우면 측정값)</span><input defaultValue={e.text || ''} key={e.id + (e.text || '')} onBlur={(ev) => edit(() => ({ text: ev.target.value || undefined }))} /></label>
      <div className="grid2"><NumIn label="문자 높이" value={e.th} onChange={(v) => v > 0 && edit(() => ({ th: v }))} />{e.off != null && <NumIn label="띄움 거리" value={e.off} onChange={(v) => edit(() => ({ off: v }))} />}{e.kind === 'angular' && <NumIn label="호 반지름" value={e.r || 0} onChange={(v) => edit(() => ({ r: v }))} />}</div></>;
    case 'hatch': return <div className="grid2"><label className="fld"><span>무늬</span><select value={e.pat} onChange={(ev) => edit(() => ({ pat: ev.target.value }))}>{G.HATCHES.map((h) => <option key={h}>{h}</option>)}</select></label><NumIn label="축척" value={e.sc || 1} onChange={(v) => v > 0 && edit(() => ({ sc: v }))} /><NumIn label="각도 (°)" value={e.ang || 0} onChange={(v) => edit(() => ({ ang: v }))} /><Out lb="면적" v={G.fmt(G.entArea(e), 3)} /></div>;
    case 'insert': return <div className="grid2"><Out lb="블록" v={e.name + (blocks[e.name] ? '' : ' (정의 없음)')} /><span />{P('p', 'X', 'x')}{P('p', 'Y', 'y')}<NumIn label="축척 X" value={e.sx || 1} onChange={(v) => v && edit(() => ({ sx: v }))} /><NumIn label="축척 Y" value={e.sy || 1} onChange={(v) => v && edit(() => ({ sy: v }))} /><NumIn label="회전 (°)" value={deg(e.rot || 0)} onChange={(v) => edit(() => ({ rot: rad(v) }))} /></div>;
    case 'leader': return <><label className="fld"><span>문자</span><input defaultValue={e.text} key={e.id + e.text} onBlur={(ev) => edit(() => ({ text: ev.target.value }))} /></label><div className="grid2"><NumIn label="문자 높이" value={e.h} onChange={(v) => v > 0 && edit(() => ({ h: v }))} /></div></>;
    case 'tol': return <div className="grid2">{(e.cells || []).map((c, i) => <label key={i} className="fld"><span>칸 {i + 1}</span><input defaultValue={c} key={e.id + c + i} onBlur={(ev) => edit((x) => ({ cells: x.cells.map((q, j) => (j === i ? ev.target.value : q)) }))} /></label>)}<NumIn label="문자 높이" value={e.h} onChange={(v) => v > 0 && edit(() => ({ h: v }))} /></div>;
    case 'datum': return <div className="grid2"><label className="fld"><span>문자</span><input defaultValue={e.letter} key={e.id + e.letter} onBlur={(ev) => edit(() => ({ letter: ev.target.value || 'A' }))} /></label><NumIn label="문자 높이" value={e.h} onChange={(v) => v > 0 && edit(() => ({ h: v }))} /></div>;
    case 'point': return <div className="grid2">{P('p', 'X', 'x')}{P('p', 'Y', 'y')}<NumIn label="표시 크기" value={e.size || 1} onChange={(v) => v > 0 && edit(() => ({ size: v }))} /></div>;
    default: return null;
  }
}
