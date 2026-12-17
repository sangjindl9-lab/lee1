// 이름 한자 사전 검증 + Unihan 뜻풀이 발췌 생성.
// 실행: pnpm verify:hanja  (UNIHAN_DIR 에 unicode-org/unihan-database 를 받아둔 경로를 준다)
// - 음: npm `hanja` 의 한자→한글 표와 대조(두음법칙 허용)
// - 뜻: Unihan kDefinition 에 정의가 있어야 한다
// 하나라도 실패하면 종료 코드 1. 통과하면 data/unihan-definitions.json 을 다시 쓴다.
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { HANJA } from './data/hanja';
import { SURNAMES } from './data/names';
import { readingMatches } from './hangul';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const eum: Record<string, string> = require('hanja/lib/data/hanjaeum.json');

const unihanDir = process.env.UNIHAN_DIR ?? join(here, '../../../../../kdna-vendor/unihan');
const defFile = join(unihanDir, 'kDefinition.txt');
if (!existsSync(defFile)) {
  console.error(`Unihan kDefinition.txt 를 찾을 수 없습니다: ${defFile}\nUNIHAN_DIR 환경변수로 unicode-org/unihan-database 경로를 지정하세요.`);
  process.exit(2);
}
const defs = new Map<string, string>();
for (const line of readFileSync(defFile, 'utf8').split('\n')) {
  const m = /^U\+[0-9A-F]+ (\S+)\tkDefinition\t(.+)$/.exec(line);
  if (m) defs.set(m[1]!, m[2]!);
}

// 성씨로 쓸 때만 달라지는 독음. 음 자료(일반 독음)와 다르므로 예외로 명시한다.
const SURNAME_READINGS: Record<string, string> = { 金: '김', 沈: '심' };

const problems: string[] = [];
const out: Record<string, string> = {};
const seen = new Set<string>();
for (const e of HANJA) {
  const key = `${e.hanja}/${e.reading}`;
  if (seen.has(key)) problems.push(`중복 행: ${key}`);
  seen.add(key);
  const dict = eum[e.hanja];
  if (!dict) problems.push(`음 자료에 없음: ${e.hanja}`);
  else if (!readingMatches(dict, e.reading)) problems.push(`음 불일치: ${e.hanja} 사전=${e.reading} 자료=${dict}`);
  const d = defs.get(e.hanja);
  if (!d) problems.push(`Unihan 정의 없음: ${e.hanja}`);
  else out[e.hanja] = d;
}
for (const s of SURNAMES) {
  const dict = eum[s.hanja];
  if (!dict) problems.push(`성씨 음 자료에 없음: ${s.hanja}`);
  else if (!readingMatches(dict, s.hangul) && SURNAME_READINGS[s.hanja] !== s.hangul) problems.push(`성씨 음 불일치: ${s.hanja} 표=${s.hangul} 자료=${dict}`);
  const d = defs.get(s.hanja);
  if (d) out[s.hanja] = d;
}

if (problems.length) {
  console.error(`사전 검증 실패 ${problems.length}건:\n` + problems.join('\n'));
  process.exit(1);
}
let commit = 'unknown';
try { commit = execSync('git rev-parse HEAD', { cwd: unihanDir, encoding: 'utf8' }).trim(); } catch {}
const payload = {
  source: 'Unicode Unihan Database kDefinition (https://github.com/unicode-org/unihan-database)',
  license: 'Unicode License V3',
  commit,
  surnameReadingExceptions: SURNAME_READINGS,
  definitions: out,
};
writeFileSync(join(here, 'data/unihan-definitions.json'), JSON.stringify(payload, null, 1) + '\n');
console.log(`사전 검증 통과: 한자 ${HANJA.length}행, 성씨 ${SURNAMES.length}개, 정의 ${Object.keys(out).length}개 (Unihan ${commit.slice(0, 8)})`);
