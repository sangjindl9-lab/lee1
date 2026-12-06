// 테스트·스토어 화면용 샘플 도면(DXF)을 만든다. node test/make-samples.mjs
// 실제 현장 도면을 흉내 낸 전기·건축 평면도: 벽체(닫힌 폴리선), 방, 조명·콘센트·스위치 블록, 글자, 문 호.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const out = new URL('./samples', import.meta.url).pathname;
mkdirSync(out, { recursive: true });

function dxf({ layers, blocks, entities }) {
  const L = [];
  const g = (code, val) => { L.push(String(code)); L.push(String(val)); };
  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1015');
  g(9, '$INSUNITS'); g(70, 4); // mm
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, layers.length);
  for (const [name, color] of layers) { g(0, 'LAYER'); g(2, name); g(70, 0); g(62, color); g(6, 'CONTINUOUS'); }
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'BLOCKS');
  for (const b of blocks) {
    g(0, 'BLOCK'); g(8, '0'); g(2, b.name); g(70, 0); g(10, 0); g(20, 0); g(30, 0); g(3, b.name); g(1, '');
    for (const e of b.entities) ent(e);
    g(0, 'ENDBLK'); g(8, '0'); g(100, 'AcDbBlockEnd');
  }
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');
  for (const e of entities) ent(e);
  g(0, 'ENDSEC');
  g(0, 'EOF');

  function ent(e) {
    switch (e.t) {
      case 'LINE':
        g(0, 'LINE'); g(8, e.layer || '0'); g(10, e.x1); g(20, e.y1); g(11, e.x2); g(21, e.y2);
        break;
      case 'LWPOLYLINE':
        g(0, 'LWPOLYLINE'); g(8, e.layer || '0'); g(90, e.pts.length); g(70, e.closed ? 1 : 0);
        for (const p of e.pts) { g(10, p[0]); g(20, p[1]); }
        break;
      case 'CIRCLE':
        g(0, 'CIRCLE'); g(8, e.layer || '0'); g(10, e.x); g(20, e.y); g(40, e.r);
        break;
      case 'ARC':
        g(0, 'ARC'); g(8, e.layer || '0'); g(10, e.x); g(20, e.y); g(40, e.r); g(50, e.a0); g(51, e.a1);
        break;
      case 'TEXT': {
        const h = e.h || 300;
        const w = h * String(e.text).length * 0.6;
        g(0, 'TEXT'); g(8, e.layer || '0'); g(10, e.x); g(20, e.y); g(30, 0);
        g(40, h); g(1, e.text);
        g(11, e.x + w); g(21, e.y); g(31, 0);
        break;
      }
      case 'INSERT':
        g(0, 'INSERT'); g(8, e.layer || '0'); g(2, e.name); g(10, e.x); g(20, e.y); g(41, 1); g(42, 1); g(43, 1); g(50, 0);
        break;
    }
  }
  return L.join('\r\n') + '\r\n';
}

const layers = [
  ['A-WALL', 7], ['A-DOOR', 3], ['A-TEXT', 7], ['A-FURN', 8], ['E-LIGHT', 2], ['E-POWER', 5], ['E-SWITCH', 6],
];

const blocks = [
  {
    name: 'LIGHT', entities: [
      { t: 'CIRCLE', layer: '0', x: 0, y: 0, r: 140 },
      { t: 'LINE', layer: '0', x1: -220, y1: 0, x2: 220, y2: 0 },
      { t: 'LINE', layer: '0', x1: 0, y1: -220, x2: 0, y2: 220 },
    ],
  },
  {
    name: 'OUTLET', entities: [
      { t: 'CIRCLE', layer: '0', x: 0, y: 0, r: 90 },
      { t: 'LINE', layer: '0', x1: -60, y1: -60, x2: 60, y2: 60 },
    ],
  },
  {
    name: 'SWITCH', entities: [
      { t: 'LWPOLYLINE', layer: '0', closed: true, pts: [[-110, -110], [110, -110], [110, 110], [-110, 110]] },
      { t: 'LINE', layer: '0', x1: -110, y1: 0, x2: 110, y2: 0 },
    ],
  },
];

const room = (x1, y1, x2, y2) => ({ t: 'LWPOLYLINE', layer: 'A-WALL', closed: true, pts: [[x1, y1], [x2, y1], [x2, y2], [x1, y2]] });
const light = (x, y) => ({ t: 'INSERT', layer: 'E-LIGHT', name: 'LIGHT', x, y });
const outlet = (x, y) => ({ t: 'INSERT', layer: 'E-POWER', name: 'OUTLET', x, y });
const label = (x, y, text, h = 300) => ({ t: 'TEXT', layer: 'A-TEXT', x, y, text, h });

const planA = dxf({
  layers, blocks,
  entities: [
    room(0, 0, 12000, 8000),
    room(0, 0, 6000, 4000),
    room(6000, 4000, 12000, 8000),
    room(6000, 0, 12000, 4000),
    room(0, 4000, 3000, 8000),
    { t: 'LINE', layer: 'A-WALL', x1: 6000, y1: 0, x2: 6000, y2: 8000 },
    { t: 'LINE', layer: 'A-WALL', x1: 6000, y1: 4000, x2: 12000, y2: 4000 },
    { t: 'LINE', layer: 'A-WALL', x1: 0, y1: 4000, x2: 3000, y2: 4000 },
    { t: 'LINE', layer: 'A-WALL', x1: 3000, y1: 4000, x2: 3000, y2: 8000 },
    { t: 'ARC', layer: 'A-DOOR', x: 6000, y: 1200, r: 900, a0: 0, a1: 90 },
    { t: 'ARC', layer: 'A-DOOR', x: 3000, y: 5000, r: 800, a0: 90, a1: 180 },
    { t: 'CIRCLE', layer: 'A-FURN', x: 9000, y: 6000, r: 700 },
    { t: 'LWPOLYLINE', layer: 'A-FURN', closed: true, pts: [[8200, 5200], [9800, 5200], [9800, 6000], [8200, 6000]] },
    label(1400, 6200, '거실'),
    label(7400, 6200, '안방'),
    label(7400, 1800, '주방'),
    label(900, 5200, '욕실', 260),
    label(1200, 2600, '현관', 260),
    label(9200, 7600, 'A-101', 420),
    label(7800, 3400, '분전반', 240),
    light(2000, 6200), light(4000, 6200), light(7400, 6200), light(9800, 6200),
    light(7400, 1800), light(2000, 1800), light(9800, 3000),
    outlet(1000, 500), outlet(5000, 500), outlet(8000, 500), outlet(11500, 500),
    { t: 'INSERT', layer: 'E-SWITCH', name: 'SWITCH', x: 6000, y: 3000 },
  ],
});

const planB = dxf({
  layers, blocks,
  entities: [
    room(0, 0, 12000, 8000),
    room(0, 0, 6000, 4000),
    room(6000, 4000, 12000, 8000),
    room(6000, 0, 12000, 4000),
    room(0, 4000, 3000, 8000),
    { t: 'LINE', layer: 'A-WALL', x1: 6000, y1: 0, x2: 6000, y2: 8000 },
    { t: 'LINE', layer: 'A-WALL', x1: 6000, y1: 4000, x2: 12000, y2: 4000 },
    { t: 'LINE', layer: 'A-WALL', x1: 0, y1: 4000, x2: 3000, y2: 4000 },
    { t: 'LINE', layer: 'A-WALL', x1: 3000, y1: 4000, x2: 3000, y2: 8000 },
    // 개정: 안방 쪽에 벽을 하나 더 세우고 문 위치를 옮겼다
    { t: 'LINE', layer: 'A-WALL', x1: 9000, y1: 4000, x2: 9000, y2: 8000 },
    { t: 'ARC', layer: 'A-DOOR', x: 6300, y: 1200, r: 900, a0: 0, a1: 90 },
    { t: 'ARC', layer: 'A-DOOR', x: 3000, y: 5000, r: 800, a0: 90, a1: 180 },
    { t: 'CIRCLE', layer: 'A-FURN', x: 9000, y: 6000, r: 700 },
    { t: 'LWPOLYLINE', layer: 'A-FURN', closed: true, pts: [[8200, 5200], [9800, 5200], [9800, 6000], [8200, 6000]] },
    label(1400, 6200, '거실'),
    label(7400, 6200, '침실'),      // 이름 변경
    label(7400, 1800, '주방'),
    label(900, 5200, '욕실', 260),
    label(1200, 2600, '현관', 260),
    label(9200, 7600, 'A-101', 420),
    label(7800, 3400, '분전반', 240),
    label(10200, 4500, '수납', 240), // 새 방 이름
    light(2000, 6200), light(4000, 6200), light(7400, 6200), light(9800, 6200),
    light(7400, 1800), light(2200, 1800), light(9800, 3000), light(10500, 5000), // 위치 변경 + 하나 추가
    outlet(1000, 500), outlet(5000, 500), outlet(11500, 500), // 하나 삭제
    { t: 'INSERT', layer: 'E-SWITCH', name: 'SWITCH', x: 6000, y: 3000 },
  ],
});

const textDxf = dxf({
  layers, blocks,
  entities: [
    label(0, 3000, '분전반 #1'),
    label(0, 2500, '콘센트 12개'),
    label(0, 2000, '전등 8개'),
    label(0, 1500, '배관 매립'),
    label(0, 1000, '거실'),
    label(4000, 3000, '안방'),
    label(4000, 2500, '주방'),
    label(4000, 2000, '욕실'),
    label(4000, 1500, '현관'),
    label(4000, 1000, '도면번호'),
    label(4000, 500, 'A-101'),
    { t: 'LINE', layer: 'A-WALL', x1: 0, y1: 3500, x2: 6000, y2: 3500 },
  ],
});

writeFileSync(join(out, 'plan-a.dxf'), planA);
writeFileSync(join(out, 'plan-b.dxf'), planB);
writeFileSync(join(out, 'text.dxf'), textDxf);
console.log('samples →', out, ['plan-a.dxf', 'plan-b.dxf', 'text.dxf'].join(', '));
