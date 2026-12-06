// 도면(DWG·DXF) 읽기: 파일 → 기하 모델. 화면(메인 스레드)과 Web Worker 양쪽에서 같은 코드를 쓴다.
// SVG(DOM)를 만들지 않으므로 수만 개 요소도 빠르게 읽고, 내용 영역(bounds)도 좌표에서 바로 계산한다.
import { LibreDwg, Dwg_File_Type } from '@mlightcad/libredwg-web';
import { DxfParser } from '@mlightcad/dxf-json';
import { buildModel, makeSnap } from './cadgeo.js';

let libredwg = null;

function decodeText(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('euc-kr').decode(bytes); }
}

/** DXF 를 dxf-json 데이터베이스 모양으로 읽는다(libredwg 와 같은 모양으로 맞춤). */
function dxfDb(bytes) {
  const parsed = new DxfParser().parseSync(decodeText(bytes));
  // dxf-json 과 libredwg 데이터 모양이 조금 다른 곳(MTEXT 글자 크기 등)을 맞춘다.
  const fix = (ents) => {
    for (const e of ents || []) {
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
    }
  };
  fix(parsed.entities);
  for (const b of Object.values(parsed.blocks || {})) fix(b.entities);
  const blocks = Object.values(parsed.blocks || {})
    .filter((b) => !/^\*(Model|Paper)_Space/i.test(b.name))
    .map((b) => ({ name: b.name, entities: b.entities || [] }));
  return {
    header: parsed.header || {},
    tables: {
      LAYER: { entries: (parsed.tables && parsed.tables.LAYER && parsed.tables.LAYER.entries) || [] },
      BLOCK_RECORD: { entries: [...blocks, { name: '*Model_Space', entities: parsed.entities || [] }] },
    },
    entities: parsed.entities || [],
  };
}

/**
 * 파일 바이트 → 모델.
 * 돌려주는 값은 Worker 로 보내도 되는 순수 데이터(items 의 기하 포함).
 * onProgress(0~1) 는 읽는 단계를 알린다.
 */
export async function parseDrawing(bytes, name, onProgress = () => {}) {
  const t0 = (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const isDxf = /\.dxf$/i.test(name);
  let db;
  if (isDxf) {
    db = dxfDb(bytes);
  } else {
    if (!libredwg) libredwg = await LibreDwg.create('.');
    const ptr = libredwg.dwg_read_data(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), Dwg_File_Type.DWG);
    if (ptr == null) throw new Error('DWG 파일을 읽지 못했습니다.');
    db = libredwg.convert(ptr);
    libredwg.dwg_free(ptr);
  }
  onProgress(0.45);
  const model = buildModel(db);
  onProgress(0.72);
  const bounds = contentBounds(model);
  const layers = (db.tables && db.tables.LAYER && db.tables.LAYER.entries || []).map((l) => ({ name: l.name, colorIndex: l.colorIndex }));
  const units = db.header && (db.header.INSUNITS ?? db.header.$INSUNITS);
  // 외부 참조(xref) 블록: 내용이 다른 DWG 파일에 있어 이 파일만으로는 그릴 수 없다. (블록 플래그 4 = xref)
  const xrefs = (db.tables && db.tables.BLOCK_RECORD && db.tables.BLOCK_RECORD.entries || [])
    .filter((b) => (b.flags & 4) && !(b.entities || []).length).map((b) => b.name);
  const snap = makeSnap(model, { cell: bounds ? Math.max(bounds.width, bounds.height) / 220 : 100 });
  onProgress(0.95);
  return {
    items: model.items.map((it) => ({ type: it.type, layer: it.layer, handle: it.handle, name: it.e && (it.e.name || it.e.blockName), geo: it.geo })),
    layers,
    units,
    xrefs,
    bounds,
    snap: snap.exportData ? snap.exportData() : null,
    stats: {
      parseMs: Math.round((typeof performance !== 'undefined' ? performance.now() : Date.now()) - t0),
      entities: model.items.length,
      segments: model.geo.segs.length,
      texts: model.geo.texts.length,
    },
  };
}

/**
 * 실제로 그려진 요소들로 보기 영역을 정한다(원점 근처의 잔재 한두 개 때문에 도면이 점처럼 작아지는 일을 막는다).
 * 요소 95% 가 모여 있는 묶음을 기준으로 잡는다. 좌표는 도면 좌표(x, y).
 */
export function contentBounds(model) {
  const boxes = [];
  for (const it of model.items) {
    const b = it.geo.bbox;
    if (!b) continue;
    const w = b.x1 - b.x0, h = b.y1 - b.y0;
    if (!isFinite(w) || !isFinite(h) || (w === 0 && h === 0)) continue;
    boxes.push({ x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, cx: (b.x0 + b.x1) / 2, cy: (b.y0 + b.y1) / 2 });
  }
  if (!boxes.length) return null;
  const med = (a) => { const s = [...a].sort((p, q) => p - q); return s[Math.floor(s.length / 2)]; };
  const mx = med(boxes.map((b) => b.cx)), my = med(boxes.map((b) => b.cy));
  boxes.sort((a, b) => Math.hypot(a.cx - mx, a.cy - my) - Math.hypot(b.cx - mx, b.cy - my));
  const keep = boxes.length < 10 ? boxes : boxes.slice(0, Math.ceil(boxes.length * 0.95));
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of keep) {
    if (b.x0 < x0) x0 = b.x0; if (b.y0 < y0) y0 = b.y0;
    if (b.x1 > x1) x1 = b.x1; if (b.y1 > y1) y1 = b.y1;
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}
