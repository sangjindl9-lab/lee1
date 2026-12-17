#!/usr/bin/env node
// 번역 반영: packages/i18n/tr/<locale>.tsv ("원문 줄 번호<TAB>번역") → messages/<locale>.json
// 줄 번호는 en.json 을 펼친 순서다. 자리표시자({name} 등)가 원문과 다르면 실패한다. 적지 않은 줄은 영어로 남는다.
import { readFileSync, writeFileSync } from 'node:fs';
const locale = process.argv[2];
const dir = new URL('../packages/i18n/', import.meta.url).pathname;
const en = JSON.parse(readFileSync(`${dir}messages/en.json`, 'utf8'));
const flat = [];
const walk = (o, p) => { for (const k in o) typeof o[k] === 'object' ? walk(o[k], [...p, k]) : flat.push([[...p, k], o[k]]); };
walk(en, []);
const ph = (s) => (s.match(/\{[a-zA-Z0-9]+\}/g) ?? []).sort().join(',');
const out = {}; let n = 0; const bad = [];
for (const line of readFileSync(`${dir}tr/${locale}.tsv`, 'utf8').split('\n')) {
  if (!line.trim()) continue;
  const i = line.indexOf('\t'); const no = Number(line.slice(0, i)); const text = line.slice(i + 1);
  const row = flat[no - 1];
  if (!row || !text) { bad.push(`${no}: 줄 번호 오류`); continue; }
  if (ph(row[1]) !== ph(text)) { bad.push(`${no} ${row[0].join('.')}: 자리표시자 ${ph(row[1])} ≠ ${ph(text)}`); continue; }
  let o = out; row[0].slice(0, -1).forEach((k) => { o = o[k] ??= {}; }); o[row[0].at(-1)] = text; n++;
}
if (bad.length) { console.error(bad.join('\n')); process.exit(1); }
writeFileSync(`${dir}messages/${locale}.json`, JSON.stringify(out, null, 2) + '\n');
console.log(`${locale}: ${n}/${flat.length} 반영`);
