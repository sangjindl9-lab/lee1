#!/usr/bin/env node
// 번역 누락 검사: 영어(원문)의 모든 키가 각 언어에 있는지, 자리표시자({name})가 같은지 본다.
// 기본은 보고만 하고, --strict 를 주면 누락이 있을 때 종료 코드 1.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = join(dirname(fileURLToPath(import.meta.url)), '../packages/i18n/messages');
const LOCALES = ['en', 'ko', 'ja', 'zh-CN', 'zh-TW', 'es', 'fr', 'de', 'pt-BR', 'id', 'th', 'vi', 'ar', 'it', 'hi', 'ru'];
const flat = (o, p = '', out = {}) => { for (const [k, v] of Object.entries(o)) typeof v === 'object' ? flat(v, `${p}${k}.`, out) : (out[p + k] = v); return out; };
const vars = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort().join(',');
const en = flat(JSON.parse(readFileSync(join(dir, 'en.json'), 'utf8')));
const keys = Object.keys(en);
let bad = 0;
console.log(`원문 키 ${keys.length}개`);
for (const l of LOCALES.slice(1)) {
  const m = flat(JSON.parse(readFileSync(join(dir, `${l}.json`), 'utf8')));
  const missing = keys.filter((k) => !(k in m));
  const extra = Object.keys(m).filter((k) => !(k in en));
  const varMismatch = keys.filter((k) => k in m && vars(m[k]) !== vars(en[k]));
  if (missing.length || extra.length || varMismatch.length) bad++;
  console.log(`${l.padEnd(6)} 번역 ${String(keys.length - missing.length).padStart(3)}/${keys.length}  누락 ${missing.length}  남는 키 ${extra.length}  자리표시자 불일치 ${varMismatch.length}${varMismatch.length ? ' → ' + varMismatch.slice(0, 3).join(', ') : ''}`);
}
if (bad && process.argv.includes('--strict')) process.exit(1);
