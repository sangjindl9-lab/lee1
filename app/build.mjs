// 화면 코드(src/)를 www/ 로 묶는다. node build.mjs
import { build } from 'esbuild';
import { cpSync, copyFileSync, existsSync, mkdirSync } from 'node:fs';

mkdirSync('www/cmaps', { recursive: true });
mkdirSync('www/standard_fonts', { recursive: true });

await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  format: 'esm',
  outfile: 'www/app.js',
  platform: 'browser',
  minify: false,
  target: 'es2020',
  external: ['module', 'fs', 'path', 'crypto', 'url', 'worker_threads'],
  sourcemap: false,
  logLevel: 'info',
});
// 도면 읽기 전용 Worker (DWG/DXF 해석을 화면 밖에서)
await build({
  entryPoints: ['src/cadworker.js'],
  bundle: true,
  format: 'esm',
  outfile: 'www/cad.worker.js',
  platform: 'browser',
  minify: true,
  target: 'es2020',
  external: ['module', 'fs', 'path', 'crypto', 'url', 'worker_threads'],
  sourcemap: false,
  logLevel: 'info',
});
await build({
  entryPoints: ['node_modules/pdfjs-dist/build/pdf.worker.mjs'],
  bundle: true,
  format: 'esm',
  outfile: 'www/pdf.worker.js',
  minify: true,
  logLevel: 'info',
});
copyFileSync('node_modules/@mlightcad/libredwg-web/wasm/libredwg-web.wasm', 'www/libredwg-web.wasm');
// 기존 PDF 글자를 실제로 바꾸는 PDFium(WASM) — 글자 고치기에서만 불러온다
copyFileSync('node_modules/@embedpdf/pdfium/dist/pdfium.wasm', 'www/pdfium.wasm');
// STEP·IGES·BREP 을 삼각형으로 바꾸는 OpenCascade(WASM)
const occt = 'node_modules/occt-import-js/dist/occt-import-js.wasm';
if (existsSync(occt)) copyFileSync(occt, 'www/occt-import-js.wasm');
cpSync('node_modules/pdfjs-dist/cmaps', 'www/cmaps', { recursive: true });
cpSync('node_modules/pdfjs-dist/standard_fonts', 'www/standard_fonts', { recursive: true });
