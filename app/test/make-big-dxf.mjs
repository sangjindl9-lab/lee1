// 대용량 성능 시험용 DXF(엔티티 10,000개 이상)를 만든다. node test/make-big-dxf.mjs
// 40×30 칸 격자의 건축 평면도: 벽 폴리선, 문 호, 기둥 원, 글자, 블록(조명·콘센트)을 반복해 채운다.
import { mkdirSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const out = new URL('./samples', import.meta.url).pathname;
mkdirSync(out, { recursive: true });

const L = [];
const g = (code, val) => { L.push(String(code)); L.push(String(val)); };

gg();
function gg() {
  g(0, 'SECTION'); g(2, 'HEADER');
  g(9, '$ACADVER'); g(1, 'AC1015');
  g(9, '$INSUNITS'); g(70, 4);
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'TABLES');
  g(0, 'TABLE'); g(2, 'LAYER'); g(70, 6);
  for (const [name, color] of [['A-WALL', 7], ['A-DOOR', 3], ['A-TEXT', 7], ['A-COL', 8], ['E-LIGHT', 2], ['E-POWER', 5]]) {
    g(0, 'LAYER'); g(2, name); g(70, 0); g(62, color); g(6, 'CONTINUOUS');
  }
  g(0, 'ENDTAB');
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'BLOCKS');
  block('LIGHT', [
    ['CIRCLE', 0, 0, 120],
    ['LINE', -180, 0, 180, 0],
    ['LINE', 0, -180, 0, 180],
  ]);
  block('OUTLET', [
    ['CIRCLE', 0, 0, 80],
    ['LINE', -50, -50, 50, 50],
  ]);
  g(0, 'ENDSEC');
  g(0, 'SECTION'); g(2, 'ENTITIES');

  const COLS = Number(process.env.COLS || 40), ROWS = Number(process.env.ROWS || 30), CELL = 4000;
  for (let i = 0; i < COLS; i++) {
    for (let j = 0; j < ROWS; j++) {
      const x = i * CELL, y = j * CELL;
      // 방(닫힌 폴리선)
      g(0, 'LWPOLYLINE'); g(8, 'A-WALL'); g(90, 4); g(70, 1);
      for (const p of [[x, y], [x + CELL, y], [x + CELL, y + CELL], [x, y + CELL]]) { g(10, p[0]); g(20, p[1]); }
      // 문 호 + 문선
      g(0, 'ARC'); g(8, 'A-DOOR'); g(10, x + 300); g(20, y + 300); g(40, 700); g(50, 0); g(51, 90);
      g(0, 'LINE'); g(8, 'A-DOOR'); g(10, x + 300); g(20, y + 300); g(11, x + 1000); g(21, y + 300);
      // 기둥
      g(0, 'CIRCLE'); g(8, 'A-COL'); g(10, x + CELL - 250); g(20, y + 250); g(40, 160);
      // 방 이름
      text(x + 500, y + CELL - 700, `R-${i + 1}-${j + 1}`, 260);
      // 조명·콘센트 블록
      insert('LIGHT', 'E-LIGHT', x + CELL / 2, y + CELL / 2);
      insert('OUTLET', 'E-POWER', x + 600, y + 400);
      insert('OUTLET', 'E-POWER', x + CELL - 600, y + CELL - 500);
      // 가구 폴리선
      g(0, 'LWPOLYLINE'); g(8, 'A-WALL'); g(90, 4); g(70, 1);
      for (const p of [[x + 2200, y + 1600], [x + 3400, y + 1600], [x + 3400, y + 2400], [x + 2200, y + 2400]]) { g(10, p[0]); g(20, p[1]); }
    }
  }
  g(0, 'ENDSEC');
  g(0, 'EOF');

  function block(name, ents) {
    g(0, 'BLOCK'); g(8, '0'); g(2, name); g(70, 0); g(10, 0); g(20, 0); g(30, 0); g(3, name); g(1, '');
    for (const e of ents) {
      if (e[0] === 'CIRCLE') { g(0, 'CIRCLE'); g(8, '0'); g(10, e[1]); g(20, e[2]); g(40, e[3]); }
      else { g(0, 'LINE'); g(8, '0'); g(10, e[1]); g(20, e[2]); g(11, e[3]); g(21, e[4]); }
    }
    g(0, 'ENDBLK'); g(8, '0'); g(100, 'AcDbBlockEnd');
  }
  function text(x, y, s, h) {
    g(0, 'TEXT'); g(8, 'A-TEXT'); g(10, x); g(20, y); g(30, 0); g(40, h); g(1, s);
    g(11, x + h * String(s).length * 0.6); g(21, y); g(31, 0);
  }
  function insert(name, layer, x, y) {
    g(0, 'INSERT'); g(8, layer); g(2, name); g(10, x); g(20, y); g(41, 1); g(42, 1); g(43, 1); g(50, 0);
  }
}

const cols = Number(process.env.COLS || 40), rows = Number(process.env.ROWS || 30);
const file = join(out, process.env.NAME || 'big.dxf');
writeFileSync(file, L.join('\r\n') + '\r\n');
console.log(file.split('/').pop(), '→', (statSync(file).size / 1048576).toFixed(1) + ' MB',
  'entities', cols * rows * 8, `(격자 ${cols}×${rows}, 방·호·기둥·글자·블록·가구)`);
