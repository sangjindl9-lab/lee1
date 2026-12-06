import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createStorage, readDbFile } from '../server/storage.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'eum-st-'));
const quiet = () => {};

test('처음 실행: 파일·백업이 없으면 새 DB 로 시작', () => {
  const dir = tmp();
  const st = createStorage({ dir, log: quiet });
  const r = st.load();
  assert.equal(r.state, 'missing');
  assert.equal(r.data, undefined);
});

test('원자적 저장 후 다시 읽으면 같은 내용, 임시 파일이 남지 않음', async () => {
  const dir = tmp();
  const db = { users: { a: { id: 'a' } }, talks: [], n: 1 };
  const st = createStorage({ dir, log: quiet }); st.load(); st.start(() => db);
  await st.saveNow();
  const r = readDbFile(path.join(dir, 'db.json'));
  assert.equal(r.state, 'ok'); assert.deepEqual(r.data, db);
  assert.equal(fs.readdirSync(dir).filter((f) => f.endsWith('.tmp')).length, 0);
  assert.ok(st.status().lastSaveAt > 0);
});

test('동시에 여러 번 저장해도 순서대로 처리되고 마지막 내용이 남음', async () => {
  const dir = tmp();
  const db = { users: {}, n: 0 };
  const st = createStorage({ dir, log: quiet }); st.load(); st.start(() => db);
  const ps = [];
  for (let i = 1; i <= 20; i++) { db.n = i; ps.push(st.saveNow()); }
  await Promise.all(ps);
  assert.equal(readDbFile(path.join(dir, 'db.json')).data.n, 20);
  assert.equal(st.status().saves, 20);
});

test('손상된 DB(파싱 오류) → 최근 정상 백업으로 복구하고 손상본은 보관', async () => {
  const dir = tmp();
  const db = { users: { keep: { id: 'keep' } } };
  const st = createStorage({ dir, log: quiet }); st.load(); st.start(() => db);
  await st.saveNow(); const name = await st.backup('test');
  assert.ok(name);
  fs.writeFileSync(path.join(dir, 'db.json'), '{"users": {"broken"'); // 쓰다 만 파일
  const st2 = createStorage({ dir, log: quiet });
  const r = st2.load();
  assert.equal(r.state, 'recovered'); assert.ok(r.data.users.keep);
  assert.ok(fs.readdirSync(dir).some((f) => f.startsWith('db.json.corrupt-')));
});

test('스키마 오류도 손상으로 취급', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'db.json'), JSON.stringify({ users: [] }));
  const st = createStorage({ dir, log: quiet });
  assert.throws(() => st.load(), /시작을 중단/);
});

test('손상 + 백업 없음 → 빈 DB 로 덮어쓰지 않고 시작 중단, 원본 그대로', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'db.json'), 'garbage');
  const st = createStorage({ dir, log: quiet });
  assert.throws(() => st.load(), /ALLOW_EMPTY_DB/);
  assert.equal(fs.readFileSync(path.join(dir, 'db.json'), 'utf8'), 'garbage');
});

test('ALLOW_EMPTY_DB 를 명시하면 빈 DB 허용', () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, 'db.json'), 'garbage');
  const st = createStorage({ dir, log: quiet, allowEmpty: true });
  assert.equal(st.load().state, 'empty-allowed');
});

test('DB 파일만 사라지고 백업이 있으면 백업에서 복구(빈 DB 로 시작하지 않음)', async () => {
  const dir = tmp();
  const db = { users: { x: { id: 'x' } } };
  const st = createStorage({ dir, log: quiet }); st.load(); st.start(() => db);
  await st.saveNow(); await st.backup('t');
  fs.unlinkSync(path.join(dir, 'db.json'));
  const r = createStorage({ dir, log: quiet }).load();
  assert.equal(r.state, 'recovered'); assert.ok(r.data.users.x);
});

test('백업 개수 제한(오래된 것부터 정리) + 백업 파일 검증', async () => {
  const dir = tmp();
  const db = { users: {} };
  const st = createStorage({ dir, log: quiet, keepBackups: 3 }); st.load(); st.start(() => db);
  await st.saveNow();
  const bk = path.join(dir, 'backups');
  for (let i = 0; i < 6; i++) fs.writeFileSync(path.join(bk, `db-2020010${i}-000000.json`), JSON.stringify(db));
  await st.backup('t');
  const list = st.listBackups();
  assert.equal(list.length, 3);
  for (const f of list) assert.equal(readDbFile(path.join(bk, f)).state, 'ok');
});

test('쓰기 실패 시 상태에 오류가 남고 healthy=false', async () => {
  const dir = tmp();
  const st = createStorage({ dir, log: quiet }); st.load();
  const circular = { users: {} }; circular.self = circular;
  st.start(() => circular);
  await assert.rejects(st.saveNow());
  assert.ok(st.status().lastError); assert.equal(st.healthy(), false);
});
