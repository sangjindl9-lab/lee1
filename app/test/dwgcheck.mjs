import { readFileSync } from 'node:fs';
import { parseDrawing } from '../src/cadparse.js';
const f = process.argv[2];
try {
  const r = await parseDrawing(new Uint8Array(readFileSync(f)), f.split('/').pop(), (p) => process.stdout.write(' ' + Math.round(p * 100) + '%'));
  console.log('\nok', r.stats, 'bounds', r.bounds);
} catch (e) {
  console.log('\nFAILED', e.message);
  console.log(e.stack);
}
