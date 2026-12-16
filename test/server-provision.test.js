'use strict';
/* 고객 서버 자동 개설 — 가짜 Railway API 로 전체 흐름 시험 */
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const http = require('http');
const { createPool, migrate } = require('../lib/db');
const { buildApp } = require('../server');
const R = require('../lib/railway');

const DB = process.env.TEST_DATABASE_URL ?? 'postgresql://postgres:devpass@127.0.0.1:5432/portal_test2';
const PW = 'test-admin-password-1';
let pool, server, base, rail, railUrl, ghs, ghUrl, s3s, cookie = '';
const issues = []; // 가짜 GitHub 이슈 저장
const calls = [];
let failOnce = null; // 이 mutation 이름이 처음 불릴 때 오류
let deployStatus = 'SUCCESS';
let onRailway = null; // 가짜 Railway 가 불릴 때마다 (이름)
let srcSha = 'aaa1111'; // 우리 ERP(개발 서버)의 최신 배포 커밋
const { privateKey } = crypto.generateKeyPairSync('ed25519');

function fakeRailway(req, res) {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const { query, variables } = JSON.parse(raw);
    const name = (query.match(/\{\s*(\w+)/) ?? [])[1];
    calls.push({ name, variables, auth: req.headers.authorization });
    if (onRailway) onRailway(name);
    res.setHeader('content-type', 'application/json');
    if (failOnce && name === failOnce) {
      failOnce = null;
      return res.end(JSON.stringify({ errors: [{ message: '일시적 오류' }] }));
    }
    const data = {
      workspace: { workspace: { id: variables.w, name: 'ws' } },
      projectCreate: { projectCreate: { id: 'proj-1', environments: { edges: [{ node: { id: 'env-1', name: 'production' } }] } } },
      serviceCreate: { serviceCreate: { id: variables.input?.name === 'Postgres' ? 'svc-pg' : 'svc-app' } },
      serviceInstanceUpdate: { serviceInstanceUpdate: true },
      volumeCreate: { volumeCreate: { id: 'vol-' + variables.input?.serviceId } },
      serviceDomainCreate: { serviceDomainCreate: { id: 'dom-1', domain: 'erp-hn-0440-production.up.railway.app' } },
      variableCollectionUpsert: { variableCollectionUpsert: true },
      serviceConnect: { serviceConnect: { id: 'svc-app' } },
      deployments: { deployments: { edges: [{ node: { id: 'dep-1', status: deployStatus, createdAt: new Date().toISOString(), meta: { commitHash: srcSha, commitMessage: `수정 ${srcSha}\n\n본문` } } }] } },
      serviceInstanceDeployV2: { serviceInstanceDeployV2: 'dep-2' },
      serviceInstanceRedeploy: { serviceInstanceRedeploy: true },
      bucketCreate: { bucketCreate: { id: 'bkt-' + variables.input?.name, name: variables.input?.name } },
      environmentPatchCommit: { environmentPatchCommit: 'commit-1' },
      bucketS3Credentials: { bucketS3Credentials: [{ accessKeyId: 'ak-' + variables.b, secretAccessKey: 'sk-' + variables.b, endpoint: 'https://storage.railway.app', bucketName: variables.b + '-x', region: 'auto', urlStyle: 'path' }] },
    }[name];
    res.end(JSON.stringify(data ? { data } : { errors: [{ message: 'unknown ' + name }] }));
  });
}

// 가짜 S3 (경로 방식 /버킷/키) — 접근 키마다 쓸 수 있는 버킷이 정해져 있다
const objects = new Map(); // 'bucket/key' -> Buffer
const keyBucket = (ak) => (ak === 'ak-test' ? 'eum-files-test' : ak === 'bk-shared' ? 'shared-backup' : ak.startsWith('ak-bkt-') ? ak.slice(3) + '-x' : null);
const s3Calls = [];
function fakeS3(req, res) {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const u = new URL(req.url, 'http://x');
    const [, bucket, ...rest] = u.pathname.split('/');
    const key = decodeURIComponent(rest.join('/'));
    const ak = ((req.headers.authorization ?? '').match(/Credential=([^/]+)\//) ?? [])[1] ?? '';
    s3Calls.push({ method: req.method, bucket, key, ak });
    if (keyBucket(ak) !== bucket) { res.statusCode = 403; return res.end('<Error><Code>AccessDenied</Code></Error>'); }
    if (req.method === 'GET' && !key) {
      const prefix = u.searchParams.get('prefix') ?? '';
      const list = [...objects.keys()].filter((k) => k.startsWith(`${bucket}/${prefix}`)).map((k) => k.slice(bucket.length + 1));
      res.setHeader('content-type', 'application/xml');
      return res.end(`<?xml version="1.0" encoding="UTF-8"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>${bucket}</Name><Prefix>${prefix}</Prefix><KeyCount>${list.length}</KeyCount><MaxKeys>1000</MaxKeys><IsTruncated>false</IsTruncated>${list.map((k) => `<Contents><Key>${k}</Key><LastModified>2026-11-01T00:00:00.000Z</LastModified><Size>${objects.get(`${bucket}/${k}`).length}</Size></Contents>`).join('')}</ListBucketResult>`);
    }
    if (req.method === 'GET') {
      const b = objects.get(`${bucket}/${key}`);
      if (!b) { res.statusCode = 404; return res.end('<Error><Code>NoSuchKey</Code></Error>'); }
      res.setHeader('content-length', b.length);
      return res.end(b);
    }
    if (req.method === 'PUT') { objects.set(`${bucket}/${key}`, Buffer.concat(chunks)); return res.end(); }
    res.statusCode = 400; res.end();
  });
}

const ghFiles = new Map(); // path -> base64
const ghComments = {}; // number -> [{ body }]
let ghBranch = false;
function fakeGithub(req, res) {
  let raw = '';
  req.on('data', (c) => (raw += c));
  req.on('end', () => {
    const send = (code, obj) => { res.statusCode = code; res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(obj)); };
    if (req.headers.authorization !== 'Bearer gh-secret') return send(401, { message: 'Bad credentials' });
    const u = new URL(req.url, 'http://x');
    const p = u.pathname.replace(/^\/repos\/sangjindl9-lab\/sspower/, '');
    if (p === u.pathname) return send(404, { message: 'Not Found' });
    if (p === '') return send(200, { full_name: 'sangjindl9-lab/sspower' });
    if (p === '/git/ref/heads/requests') return ghBranch ? send(200, { object: { sha: 'b' } }) : send(404, { message: 'Not Found' });
    if (p === '/git/ref/heads/ss-erp') return send(200, { object: { sha: 'a' } });
    if (p === '/git/refs' && req.method === 'POST') { ghBranch = true; return send(201, {}); }
    let m;
    if ((m = p.match(/^\/contents\/(.+)$/))) {
      const path = decodeURIComponent(m[1]);
      if (req.method === 'PUT') { const b = JSON.parse(raw); assert.equal(b.branch, 'requests'); ghFiles.set(path, b.content); return send(201, {}); }
      if (!ghFiles.has(path)) return send(404, { message: 'Not Found' });
      res.statusCode = 200; return res.end(Buffer.from(ghFiles.get(path), 'base64'));
    }
    if (p === '/issues' && req.method === 'POST') {
      const b = JSON.parse(raw);
      const i = { number: issues.length + 1, state: 'open', html_url: `https://github.com/sangjindl9-lab/sspower/issues/${issues.length + 1}`, ...b };
      issues.push(i);
      return send(201, i);
    }
    if ((m = p.match(/^\/issues\/(\d+)\/comments$/))) {
      const n = Number(m[1]);
      ghComments[n] ??= [];
      if (req.method === 'POST') { const c = { id: Date.now(), body: JSON.parse(raw).body, user: { login: 'sangjindl9' }, created_at: new Date().toISOString() }; ghComments[n].push(c); return send(201, c); }
      return send(200, ghComments[n]);
    }
    if ((m = p.match(/^\/issues\/(\d+)$/))) {
      const i = issues[Number(m[1]) - 1];
      if (req.method === 'PATCH') Object.assign(i, JSON.parse(raw));
      return send(200, i);
    }
    send(404, { message: 'Not Found' });
  });
}

async function call(path, { method = 'GET', json } = {}) {
  const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', 'x-portal': '1', cookie }, body: json ? JSON.stringify(json) : undefined });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  return { status: res.status, body: await res.json().catch(() => null) };
}

before(async () => {
  rail = http.createServer(fakeRailway);
  await new Promise((r) => rail.listen(0, '127.0.0.1', r));
  railUrl = `http://127.0.0.1:${rail.address().port}/graphql/v2`;
  ghs = http.createServer(fakeGithub);
  await new Promise((r) => ghs.listen(0, '127.0.0.1', r));
  ghUrl = `http://127.0.0.1:${ghs.address().port}`;
  s3s = http.createServer(fakeS3);
  await new Promise((r) => s3s.listen(0, '127.0.0.1', r));
  // 공용 외부 백업 저장소 (예전 고객이 같이 쓰던 키)
  Object.assign(process.env, { BACKUP_S3_BUCKET: 'shared-backup', BACKUP_S3_ENDPOINT: 'https://backup.example', BACKUP_S3_ACCESS_KEY_ID: 'bk-shared', BACKUP_S3_SECRET_ACCESS_KEY: 'bk-shared-secret' });
  pool = createPool(DB);
  await pool.query('drop schema public cascade; create schema public;');
  await migrate(pool);
  const app = buildApp({ pool, privateKey, adminPassword: PW, sessionSecret: 'y'.repeat(40), railwayEndpoint: railUrl, railwaySleep: () => new Promise((r) => setTimeout(r, 5)), railwayWaitMs: 2000, githubEndpoint: ghUrl, githubTokenEnv: '', publicUrl: 'https://license.example',
    storagePlace: { projectId: 'license-proj', environmentId: 'license-env' }, s3Options: { endpoint: `http://127.0.0.1:${s3s.address().port}`, forcePathStyle: true } });
  server = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  server.app = app;
  base = `http://127.0.0.1:${server.address().port}`;
  await call('/api/admin/login', { method: 'POST', json: { password: PW } });
});
after(async () => {
  server.close();
  rail.close();
  ghs.close();
  s3s.close();
  await pool.end();
});

test('임시 비밀번호는 ERP 비밀번호 정책(10자+, 3종+, 같은 문자 4연속 금지)을 지킨다', () => {
  for (let i = 0; i < 200; i++) {
    const p = R.tempPassword();
    assert.ok(p.length >= 10);
    assert.ok([/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((r) => r.test(p)).length >= 3);
    assert.ok(!/(.)\1\1\1/.test(p));
  }
});

let id;
test('개설 중 실패해도 만든 ID 는 바로 저장되고, 다시 시도하면 이미 만든 것을 다시 만들지 않는다', async () => {
  const made = [];
  let failNext = 'serviceInstanceUpdate';
  const gql = async (query, variables) => {
    const name = (query.match(/\{\s*(\w+)/) ?? [])[1];
    made.push({ name, svc: variables.input?.name });
    if (name === failNext) { failNext = null; throw new Error('Railway: 일시적 오류'); }
    return {
      projectCreate: { projectCreate: { id: 'p1', environments: { edges: [{ node: { id: 'e1', name: 'production' } }] } } },
      serviceCreate: { serviceCreate: { id: variables.input?.name === 'Postgres' ? 'pg1' : 'app1' } },
      serviceInstanceUpdate: { serviceInstanceUpdate: true },
      serviceDomainCreate: { serviceDomainCreate: { id: 'd1', domain: 'x.up.railway.app' } },
      variableCollectionUpsert: { variableCollectionUpsert: true },
      volumeCreate: { volumeCreate: { id: 'v-' + variables.input?.serviceId } },
      serviceConnect: { serviceConnect: { id: 'app1' } },
      deployments: { deployments: { edges: [{ node: { id: 'dep', status: 'SUCCESS' } }] } },
    }[name];
  };
  let saved = null; // DB 에 남은 값처럼 — 매번 복사해 둔다
  const opts = { gql, region: 'r', repo: 'o/r', branch: 'b', dockerfilePath: 'D', licenseServerUrl: 'u', sleep: async () => {}, onSave: (d) => { saved = JSON.parse(JSON.stringify(d)); } };
  const job = { data: {}, input: { projectName: 'erp-x', companyName: 'x', bizRegNo: '2148839612', companyCode: 'X', adminId: 'admin' }, secrets: { dbPassword: 'p', encryptionKey: 'k', adminPassword: 'a' } };
  await assert.rejects(R.provision(job, opts), /일시적 오류/);
  assert.equal(saved.projectId, 'p1');
  assert.equal(saved.pgServiceId, 'pg1', '데이터베이스를 만든 직후 실패해도 ID 가 저장된다');
  assert.equal(saved.pgConfigured, undefined);
  // 저장된 값으로 다시 시도 (서버가 다시 시작된 것처럼)
  await R.provision({ ...job, data: saved }, opts);
  const count = (n, svc) => made.filter((x) => x.name === n && (svc === undefined || x.svc === svc)).length;
  assert.equal(count('projectCreate'), 1);
  assert.equal(count('serviceCreate', 'Postgres'), 1, 'Postgres 를 두 번 만들지 않는다');
  assert.equal(count('serviceCreate', 'ieum-erp'), 1);
  assert.equal(count('serviceDomainCreate'), 1);
  assert.equal(saved.pgConfigured, true);
  assert.equal(saved.connected, true);
});

test('Railway 연결 전에는 서버를 개설할 수 없고, 연결 확인 후 토큰은 암호화 저장된다', async () => {
  id = (await call('/api/admin/customers', { method: 'POST', json: { name: '㈜한누리통신', bizRegNo: '214-88-39612', deployment: 'HOSTED' } })).body.id;
  await call(`/api/admin/customers/${id}/licenses`, { method: 'POST', json: { kind: 'NEW', maxUsers: 12 } });
  assert.equal((await call(`/api/admin/customers/${id}/server`, { method: 'POST', json: { adminId: 'admin', companyCode: 'HN' } })).status, 400);
  const ok = await call('/api/admin/railway', { method: 'PUT', json: { token: 'rw-secret-token', workspaceId: 'aa4da206-c537-4674-8bed-aac1be15cb20' } });
  assert.equal(ok.status, 200);
  const stored = (await pool.query(`select value from portal_setting where key = 'railway_token'`)).rows[0].value;
  assert.ok(!stored.includes('rw-secret-token'), '토큰은 평문으로 저장하지 않는다');
  assert.equal((await call('/api/admin/railway')).body.connected, true);
  assert.equal((await call('/api/admin/files-storage', { method: 'PUT', json: { endpoint: 'http://x', bucket: 'b', accessKeyId: 'a', secretAccessKey: 's' } })).status, 400);
  assert.equal((await call('/api/admin/files-storage', { method: 'PUT', json: { endpoint: 'https://t3.storageapi.dev', bucket: 'eum-files-test', accessKeyId: 'ak-test', secretAccessKey: 'sk-test' } })).status, 200);
  assert.ok(!(await pool.query(`select value from portal_setting where key = 'files_s3'`)).rows[0].value.includes('sk-test'));
  assert.deepEqual((await call('/api/admin/files-storage')).body, { connected: true, endpoint: 'https://t3.storageapi.dev', bucket: 'eum-files-test', source: 'db' });
});

test('잘못된 입력은 거부된다', async () => {
  assert.equal((await call(`/api/admin/customers/${id}/server`, { method: 'POST', json: { adminId: 'ad', companyCode: 'HN' } })).status, 400);
  assert.equal((await call(`/api/admin/customers/${id}/server`, { method: 'POST', json: { adminId: 'admin', companyCode: '한글' } })).status, 400);
});

test('서버 개설: 실패하면 그 단계부터 다시 이어서, 끝나면 납품서에 접속 정보가 나온다', async () => {
  failOnce = 'volumeCreate';
  const r = await call(`/api/admin/customers/${id}/server`, { method: 'POST', json: { adminId: 'Admin', companyCode: 'hn' } });
  assert.equal(r.status, 202);
  assert.equal(r.body.url, 'https://erp-hn-0440-production.up.railway.app', '저장공간 단계 전에 접속 주소가 먼저 정해져 응답에 나온다');
  await server.app.locals.idle();
  let c = (await call('/api/admin/customers/' + id)).body;
  assert.equal(c.server.status, 'FAILED');
  assert.equal(c.server.step, 'postgresVolume');
  assert.match(c.server.error, /일시적 오류/);
  assert.equal((await call(`/api/admin/customers/${id}/delivery`)).status, 400, '끝나기 전에는 납품서 없음');
  const before = calls.filter((x) => x.name === 'projectCreate').length;

  assert.equal((await call(`/api/admin/customers/${id}/server/retry`, { method: 'POST' })).status, 202);
  await server.app.locals.idle();
  c = (await call('/api/admin/customers/' + id)).body;
  assert.equal(c.server.status, 'DONE');
  assert.equal(c.server.url, 'https://erp-hn-0440-production.up.railway.app');
  assert.equal(c.serverUrl, c.server.url);
  assert.equal(calls.filter((x) => x.name === 'projectCreate').length, before, '이미 만든 프로젝트는 다시 만들지 않는다');
  assert.ok(calls.every((x) => x.auth === 'Bearer rw-secret-token'));

  // ERP 에 넘긴 설정 확인
  const app = calls.find((x) => x.name === 'serviceCreate' && x.variables.input.name === 'ieum-erp').variables.input.variables;
  assert.equal(app.INIT_COMPANY_NAME, '㈜한누리통신');
  assert.equal(app.INIT_COMPANY_BIZNO, '2148839612');
  assert.equal(app.INIT_COMPANY_CODE, 'HN');
  assert.equal(app.INIT_ADMIN_ID, 'admin');
  assert.equal(app.LICENSE_SERVER_URL, 'https://license.example');
  assert.equal(app.LICENSE_ACTIVATION_CODE, c.activationCode);
  assert.equal(app.DATABASE_URL, '${{Postgres.DATABASE_URL}}');
  assert.match(app.APP_ENCRYPTION_KEY, /^[0-9a-f]{64}$/);
  assert.equal(app.DEMO_DATA, undefined, '예시 데이터 없이 시작');
  // 새 고객 서버는 고객 전용 버킷(첨부: 싱가포르, 백업: 암스테르담)과 그 버킷 키만 받는다 — 공용 키는 넣지 않는다
  const bc = calls.filter((x) => x.name === 'bucketCreate').map((x) => x.variables.input);
  assert.deepEqual(bc, [{ projectId: 'license-proj', name: 'files-2148839612' }, { projectId: 'license-proj', name: 'backup-2148839612' }]);
  const patches = calls.filter((x) => x.name === 'environmentPatchCommit').map((x) => [x.variables.e, x.variables.patch]);
  assert.deepEqual(patches, [['license-env', { buckets: { 'bkt-files-2148839612': { region: 'sin', isCreated: true } } }], ['license-env', { buckets: { 'bkt-backup-2148839612': { region: 'ams', isCreated: true } } }]]);
  assert.equal(app.S3_BUCKET, 'bkt-files-2148839612-x');
  assert.equal(app.S3_ACCESS_KEY_ID, 'ak-bkt-files-2148839612');
  assert.equal(app.S3_FORCE_PATH_STYLE, 'true');
  assert.equal(app.S3_PREFIX, 'customers/2148839612/');
  assert.equal(app.BACKUP_S3_BUCKET, 'bkt-backup-2148839612-x');
  assert.equal(app.BACKUP_S3_ACCESS_KEY_ID, 'ak-bkt-backup-2148839612');
  assert.ok(!JSON.stringify(app).includes('sk-test') && !JSON.stringify(app).includes('bk-shared'), '공용 키는 고객 서버에 넣지 않는다');
  assert.equal(c.server.storage, 'dedicated');
  const jobRow = (await pool.query('select data::text from server_job where customer_id = $1', [id])).rows[0].data;
  assert.ok(!jobRow.includes('sk-bkt-'), '고객 버킷 비밀 키는 발급 사이트 DB 에 남기지 않는다');
  const upd = calls.filter((x) => x.name === 'serviceInstanceUpdate').map((x) => x.variables.input);
  assert.deepEqual(upd.slice(0, 2).map((x) => x.region), ['asia-southeast1-eqsg3a', 'asia-southeast1-eqsg3a']);
  assert.deepEqual(upd[2], { watchPatterns: ['.eum-release-only'] }, '개설 뒤에는 push 자동 배포를 끄고 버전 배포로만');
  const conn = calls.find((x) => x.name === 'serviceConnect');
  assert.deepEqual(conn.variables.input, { repo: 'sangjindl9-lab/sspower', branch: 'ss-erp' });
  const web = calls.find((x) => x.name === 'variableCollectionUpsert').variables.input.variables;
  assert.equal(web.WEB_ORIGIN, 'https://erp-hn-0440-production.up.railway.app');

  const d = (await call(`/api/admin/customers/${id}/delivery`)).body;
  assert.equal(d.adminId, 'admin');
  assert.equal(d.url, 'https://erp-hn-0440-production.up.railway.app');
  assert.equal(d.tempPassword, app.INIT_ADMIN_PASSWORD);
  assert.equal(d.license.maxUsers, 12);
  // 비밀값은 DB에 평문으로 남지 않는다
  const row = (await pool.query('select secrets from server_job where customer_id = $1', [id])).rows[0];
  assert.ok(!row.secrets.includes(d.tempPassword));
  // 두 번 개설할 수 없다
  assert.equal((await call(`/api/admin/customers/${id}/server`, { method: 'POST', json: { adminId: 'admin', companyCode: 'HN' } })).status, 400);
  // 새 도메인으로 바꾸면 고객 화면·납품서의 접속 주소도 바뀐다
  const cur = (await call(`/api/admin/customers/${id}`)).body;
  const up = await call(`/api/admin/customers/${id}`, { method: 'PUT', json: { name: cur.name, bizRegNo: cur.bizRegNo ?? cur.biz_reg_no, ceoName: cur.ceoName, contactName: cur.contactName, phone: cur.phone, email: cur.email, deployment: cur.deployment, serverUrl: 'https://hn.ieumerp.kr', memo: cur.memo } });
  assert.equal(up.status, 200, JSON.stringify(up.body));
  assert.equal((await call(`/api/admin/customers/${id}`)).body.server.url, 'https://hn.ieumerp.kr');
  assert.equal((await call(`/api/admin/customers/${id}/delivery`)).body.url, 'https://hn.ieumerp.kr');
});

test('설치형 고객은 서버 개설 대상이 아니다', async () => {
  const oid = (await call('/api/admin/customers', { method: 'POST', json: { name: '설치형', bizRegNo: '120-81-47521', deployment: 'ONPREM' } })).body.id;
  await call(`/api/admin/customers/${oid}/licenses`, { method: 'POST', json: { kind: 'NEW', maxUsers: 5 } });
  assert.equal((await call(`/api/admin/customers/${oid}/server`, { method: 'POST', json: { adminId: 'admin', companyCode: 'OP' } })).status, 400);
});

test('배포가 실패하면 한 번 자동으로 다시 배포하고, 그래도 실패하면 실패로 표시', async () => {
  const xid = (await call('/api/admin/customers', { method: 'POST', json: { name: '배포실패', bizRegNo: '101-81-17536', deployment: 'HOSTED' } })).body.id;
  await call(`/api/admin/customers/${xid}/licenses`, { method: 'POST', json: { kind: 'NEW', maxUsers: 5 } });
  deployStatus = 'FAILED';
  const n = calls.filter((x) => x.name === 'serviceInstanceRedeploy').length;
  await call(`/api/admin/customers/${xid}/server`, { method: 'POST', json: { adminId: 'admin', companyCode: 'XF' } });
  await server.app.locals.idle();
  const c = (await call('/api/admin/customers/' + xid)).body;
  assert.equal(c.server.status, 'FAILED');
  assert.equal(calls.filter((x) => x.name === 'serviceInstanceRedeploy').length, n + 1);
  deployStatus = 'SUCCESS';
});

test('수정 요청 → GitHub 이슈(첨부는 requests 브랜치), 이슈가 닫히면 완료, 재배포가 성공하면 반영', async () => {
  assert.equal((await call(`/api/admin/customers/${id}/requests`, { method: 'POST', json: { want: '발주서에 현장소장 확인 칸' } })).status, 400, 'GitHub 연결 전');
  assert.equal((await call('/api/admin/github', { method: 'PUT', json: { token: 'wrong' } })).status, 400);
  assert.equal((await call('/api/admin/github', { method: 'PUT', json: { token: 'gh-secret' } })).status, 200);
  assert.ok(!(await pool.query(`select value from portal_setting where key = 'github_token'`)).rows[0].value.includes('gh-secret'));

  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const xlsx = Buffer.from('PK fake excel form');
  // 형식·크기 검사
  assert.equal((await call(`/api/admin/customers/${id}/requests`, { method: 'POST', json: { want: '양식대로 출력', files: [{ name: 'virus.exe', data: 'AAAA' }] } })).status, 400);
  assert.equal((await call(`/api/admin/customers/${id}/requests`, { method: 'POST', json: { want: '양식대로 출력', files: [{ name: 'big.pdf', data: Buffer.alloc(10 * 1024 * 1024 + 1).toString('base64') }] } })).status, 400);

  const r = await call(`/api/admin/customers/${id}/requests`, { method: 'POST', json: {
    title: '발주서 결재란 변경', type: '출력 양식', priority: '급함', dueOn: '2026-11-06', screen: '발주 › 발주서 출력', now: '서명란 1칸',
    want: '1. 현장소장 확인 칸 추가\n2. 500만원 이상만 대표이사 결재', criteria: '- 600만원: 소장→대표\n- 300만원: 소장만', deploy: '고객 서버까지',
    files: [{ name: '삼우전선_발주서.xlsx', data: xlsx.toString('base64') }, { name: 'image.png', data: png.toString('base64') }, { name: 'image.png', data: png.toString('base64') }],
  } });
  assert.equal(r.status, 201);
  assert.equal(r.body.issueNumber, 1);
  assert.equal(r.body.status, 'REQUESTED');
  assert.equal(r.body.fileCount, 3);
  const issue = issues[0];
  assert.equal(issue.title, '[고객 맞춤 — ㈜한누리통신][급함] 발주서 결재란 변경');
  assert.deepEqual(issue.labels, ['고객맞춤', '출력 양식', '고객:㈜한누리통신', '급함']);
  assert.match(issue.body, /\| 출력 양식 \| 급함 \| 2026-11-06 \| 고객 서버까지 \|/);
  assert.match(issue.body, /### 완료 기준[\s\S]*600만원/);
  assert.match(issue.body, /삼우전선_발주서\.xlsx/);
  assert.match(issue.body, /git fetch origin requests/);
  assert.equal(ghFiles.size, 3, '같은 이름은 (2) 붙여 따로 저장');
  assert.ok([...ghFiles.keys()].every((k) => k.startsWith('requests/')));

  // 상세: 이슈 본문·첨부·댓글, 첨부 내려받기
  const d = (await call(`/api/admin/requests/${r.body.id}`)).body;
  assert.equal(d.files.length, 3);
  assert.equal(d.type, '출력 양식');
  assert.equal(d.dueOn, '2026-11-06');
  const xf = d.files.find((f) => f.name === '삼우전선_발주서.xlsx');
  const dl = await fetch(`${base}/api/admin/requests/${r.body.id}/file?path=${encodeURIComponent(xf.path)}`, { headers: { cookie } });
  assert.equal(dl.status, 200);
  assert.deepEqual(Buffer.from(await dl.arrayBuffer()), xlsx);
  assert.match(dl.headers.get('content-disposition'), /attachment/);
  assert.equal((await fetch(`${base}/api/admin/requests/${r.body.id}/file?path=requests/other.pdf`, { headers: { cookie } })).status, 404, '요청에 없는 경로는 못 받음');

  // Claude가 질문 댓글 → 사이트에서 답변 + 추가 첨부
  ghComments[1] = [{ id: 1, body: '현장소장 이름은 현장 담당자 중 누구로?', user: { login: 'claude' }, created_at: new Date().toISOString() }];
  assert.equal((await call(`/api/admin/requests/${r.body.id}`)).body.comments[0].author, 'claude');
  assert.equal((await call(`/api/admin/requests/${r.body.id}/comments`, { method: 'POST', json: { text: '현장 대리인으로', files: [{ name: '현장목록.pdf', data: png.toString('base64') }] } })).status, 201);
  assert.match(ghComments[1][1].body, /현장 대리인으로[\s\S]*현장목록\.pdf/);
  assert.equal((await call(`/api/admin/requests/${r.body.id}`)).body.files.length, 4);

  const g = await call('/api/admin/requests', { method: 'POST', json: { want: '작업일보에 날씨 자동 입력' } });
  assert.equal(g.body.kind, 'GLOBAL');
  assert.equal(issues[1].labels[0], '전체업데이트');

  // 이슈가 닫히면 대장에서 완료로
  issues[0].state = 'closed'; issues[0].closed_at = new Date().toISOString();
  issues[1].state = 'closed'; issues[1].closed_at = new Date().toISOString();
  let list = (await call(`/api/admin/requests?customerId=${id}`)).body.rows;
  assert.equal(list.length, 1);
  assert.equal(list[0].status, 'DONE');

  // 전체 재배포 → 성공하면 고객 건 + 전체 건 모두 반영
  const calls0 = calls.length;
  const ro = await call('/api/admin/rollouts', { method: 'POST' });
  assert.equal(ro.status, 202);
  assert.equal((await call('/api/admin/rollouts', { method: 'POST' })).status, 400, '동시에 두 번은 안 됨');
  await server.app.locals.idleRollout();
  assert.ok(calls.slice(calls0).some((x) => x.name === 'serviceInstanceRedeploy'));
  const rs = (await call('/api/admin/rollouts')).body.rows[0];
  assert.ok(rs.finishedAt);
  assert.deepEqual(rs.results.map((x) => x.status), ['SUCCESS']);
  list = (await call('/api/admin/requests')).body.rows;
  assert.deepEqual(list.map((x) => x.status), ['DEPLOYED', 'DEPLOYED']);
  assert.ok(list.every((x) => x.rolloutId === rs.id));

  // 반영 뒤 "다시 작업 요청" → 이슈 다시 열리고 요청 상태로
  assert.equal((await call(`/api/admin/requests/${r.body.id}/comments`, { method: 'POST', json: { text: '결재란 글꼴이 양식과 다름', reopen: true } })).status, 201);
  assert.equal(issues[0].state, 'open');
  assert.equal((await call(`/api/admin/requests/${r.body.id}`)).body.status, 'REQUESTED');

  // 고객 한 곳만 재배포 — 우리 ERP에 새 코드가 배포 중이면 예전 코드를 내보내지 않고 멈춘다
  deployStatus = 'BUILDING';
  const busy = await call(`/api/admin/customers/${id}/redeploy`, { method: 'POST' });
  deployStatus = 'SUCCESS';
  assert.equal(busy.status, 400);
  assert.match(busy.body.message, /배포되는 중/);
  assert.equal((await call(`/api/admin/customers/${id}/redeploy`, { method: 'POST' })).status, 202);
});

test('업데이트: 수정 전부 완료 → 새 버전, 버전 배포(자동 배포 잠금 + 그 커밋), 이전 버전으로 되돌리기', async () => {
  let u = (await call('/api/admin/updates')).body;
  assert.deepEqual(u.changes.map((c) => c.message), ['수정 aaa1111']);
  assert.equal(u.releases.length, 0);
  assert.equal((await call('/api/admin/updates/draft', { method: 'PUT', json: { notes: ['작업일보 날씨 자동 입력', ' ', '출력 속도 개선'] } })).status, 200);
  const r1 = await call('/api/admin/updates/release', { method: 'POST', json: { level: 'patch' } });
  assert.equal(r1.status, 201);
  assert.equal(r1.body.version, '1.0.0');
  assert.equal((await call('/api/admin/updates/release', { method: 'POST', json: {} })).status, 400, '바뀐 코드가 없으면 버전을 만들지 않음');

  srcSha = 'bbb2222';
  deployStatus = 'BUILDING';
  assert.equal((await call('/api/admin/updates/release', { method: 'POST', json: {} })).status, 400, '우리 ERP 배포가 끝나기 전에는 안 됨');
  deployStatus = 'SUCCESS';
  const r2 = await call('/api/admin/updates/release', { method: 'POST', json: { level: 'minor' } });
  assert.equal(r2.body.version, '1.1.0');
  u = (await call('/api/admin/updates')).body;
  assert.deepEqual(u.releases.map((r) => [r.version, r.commitSha]), [['1.1.0', 'bbb2222'], ['1.0.0', 'aaa1111']]);
  assert.deepEqual(u.releases[1].notes, ['작업일보 날씨 자동 입력', '출력 속도 개선']);
  assert.deepEqual(u.draft.notes, [], '새 버전을 만들면 다음 업데이트 내용은 비어서 시작');

  // 최신 버전 배포
  const c0 = calls.length;
  assert.equal((await call('/api/admin/updates/deploy', { method: 'POST', json: { version: '1.1.0' } })).status, 202);
  await server.app.locals.idleRollout();
  const mine = calls.slice(c0);
  assert.deepEqual(mine.find((x) => x.name === 'serviceInstanceUpdate').variables.input, { watchPatterns: ['.eum-release-only'] });
  const vars = mine.find((x) => x.name === 'variableCollectionUpsert').variables.input.variables;
  assert.equal(vars.APP_VERSION, '1.1.0');
  assert.equal(vars.S3_PREFIX, 'customers/2148839612/', '배포할 때도 파일 저장소 설정을 받는다');
  assert.equal(vars.S3_ACCESS_KEY_ID, 'ak-bkt-files-2148839612', '전용 버킷 고객은 배포할 때도 자기 키만');
  assert.equal(mine.find((x) => x.name === 'serviceInstanceDeployV2').variables.c, 'bbb2222');
  u = (await call('/api/admin/updates')).body;
  assert.equal(u.customers.find((c) => c.id === id).version, '1.1.0');
  assert.deepEqual(u.rollouts[0].results.map((x) => x.status), ['SUCCESS']);

  // 이 고객만 이전 버전으로 되돌리기
  const c1 = calls.length;
  assert.equal((await call('/api/admin/updates/deploy', { method: 'POST', json: { version: '1.0.0', customerIds: [id] } })).status, 202);
  await server.app.locals.idleRollout();
  assert.equal(calls.slice(c1).find((x) => x.name === 'serviceInstanceDeployV2').variables.c, 'aaa1111');
  assert.equal((await call('/api/admin/updates')).body.customers.find((c) => c.id === id).version, '1.0.0');
  assert.equal((await call('/api/admin/updates/deploy', { method: 'POST', json: { version: '9.9.9' } })).status, 404);
});

test('예전(공용 키) 고객: 누를 때만 저장소 키 분리 — 전용 버킷 생성, 그 고객 폴더만 복사, 그 고객 서버 설정만 변경', async () => {
  const BIZ = '1058100003';
  const lid = (await call('/api/admin/customers', { method: 'POST', json: { name: '예전고객', bizRegNo: BIZ, deployment: 'HOSTED' } })).body.id;
  await call(`/api/admin/customers/${lid}/licenses`, { method: 'POST', json: { kind: 'NEW', maxUsers: 5 } });
  // 이 기능 전에 공용 키로 개설된 서버 (버킷 ID 없음)
  await pool.query(`insert into server_job(customer_id, status, step, input, data, secrets) values ($1,'DONE','done',$2,$3,'x')`,
    [lid, { companyName: '예전고객', bizRegNo: BIZ, companyCode: 'OL', adminId: 'admin', projectName: 'erp-ol-0003' }, { projectId: 'proj-old', environmentId: 'env-old', appServiceId: 'svc-old', domain: 'old.up.railway.app' }]);
  objects.set(`eum-files-test/customers/${BIZ}/photo/a.jpg`, Buffer.from('사진A'));
  objects.set(`shared-backup/customers/${BIZ}/db/20261101.dump`, Buffer.from('덤프'));
  objects.set('eum-files-test/customers/9999999999/b.jpg', Buffer.from('다른 고객'));

  let sk = (await call('/api/admin/storage-keys')).body;
  assert.equal(sk.rows.find((r) => r.id === lid).storage, 'shared', '공용 키를 쓰는 고객으로 보인다');
  assert.equal(sk.rows.find((r) => r.id === id).storage, 'dedicated');
  assert.equal((await call('/api/admin/customers/' + lid)).body.server.storage, 'shared');

  // 분리 전 배포는 지금처럼 공용 키 (예전 고객이 그대로 작동)
  let c0 = calls.length;
  assert.equal((await call('/api/admin/updates/deploy', { method: 'POST', json: { version: '1.1.0', customerIds: [lid] } })).status, 202);
  await server.app.locals.idleRollout();
  let vars = calls.slice(c0).find((x) => x.name === 'variableCollectionUpsert').variables.input.variables;
  assert.equal(vars.S3_ACCESS_KEY_ID, 'ak-test');
  assert.equal(vars.BACKUP_S3_ACCESS_KEY_ID, 'bk-shared');
  assert.equal(calls.slice(c0).filter((x) => x.name === 'bucketCreate').length, 0, '배포만으로는 버킷을 만들지 않는다');

  // 재시작하는 사이 공용 버킷에 올라온 파일도 옮겨진다
  onRailway = (name) => { if (name === 'serviceInstanceRedeploy') { objects.set(`eum-files-test/customers/${BIZ}/photo/late.jpg`, Buffer.from('늦게')); onRailway = null; } };
  c0 = calls.length;
  assert.equal((await call(`/api/admin/customers/${lid}/storage-split`, { method: 'POST' })).status, 202);
  await server.app.locals.idleSplit();
  const mine = calls.slice(c0);
  assert.deepEqual(mine.filter((x) => x.name === 'bucketCreate').map((x) => x.variables.input.name), [`files-${BIZ}`, `backup-${BIZ}`]);
  const up = mine.find((x) => x.name === 'variableCollectionUpsert').variables.input;
  assert.equal(up.serviceId, 'svc-old', '그 고객 서버의 설정만 바꾼다');
  assert.equal(up.variables.S3_ACCESS_KEY_ID, `ak-bkt-files-${BIZ}`);
  assert.equal(up.variables.BACKUP_S3_ACCESS_KEY_ID, `ak-bkt-backup-${BIZ}`);
  assert.equal(up.variables.S3_PREFIX, `customers/${BIZ}/`);
  assert.ok(mine.some((x) => x.name === 'serviceInstanceRedeploy' && x.variables.s === 'svc-old'));
  assert.equal(String(objects.get(`bkt-files-${BIZ}-x/customers/${BIZ}/photo/a.jpg`)), '사진A');
  assert.equal(String(objects.get(`bkt-files-${BIZ}-x/customers/${BIZ}/photo/late.jpg`)), '늦게');
  assert.equal(String(objects.get(`bkt-backup-${BIZ}-x/customers/${BIZ}/db/20261101.dump`)), '덤프');
  assert.ok(![...objects.keys()].some((k) => k.startsWith(`bkt-files-${BIZ}-x/customers/9999999999`)), '다른 고객 폴더는 복사하지 않는다');
  assert.ok(objects.has(`eum-files-test/customers/${BIZ}/photo/a.jpg`), '공용 버킷 원본은 지우지 않는다');
  let srv = (await call('/api/admin/customers/' + lid)).body.server;
  assert.equal(srv.storage, 'dedicated');
  assert.equal(srv.storageSplit.status, 'DONE');
  assert.equal(srv.storageSplit.copied, 3);
  assert.equal((await call(`/api/admin/customers/${lid}/storage-split`, { method: 'POST' })).status, 400, '이미 분리됨');
  assert.ok((await pool.query(`select 1 from audit_log where action = 'STORAGE_SPLIT_DONE'`)).rowCount > 0);

  // 분리 뒤 배포는 그 고객 키만
  c0 = calls.length;
  await call('/api/admin/updates/deploy', { method: 'POST', json: { version: '1.1.0', customerIds: [lid] } });
  await server.app.locals.idleRollout();
  vars = calls.slice(c0).find((x) => x.name === 'variableCollectionUpsert').variables.input.variables;
  assert.equal(vars.S3_ACCESS_KEY_ID, `ak-bkt-files-${BIZ}`);
  sk = (await call('/api/admin/storage-keys')).body;
  assert.equal(sk.rows.find((r) => r.id === lid).storage, 'dedicated');
});

test('저장소 키 분리가 실패하면 공용 키를 그대로 쓰고, 다시 누르면 만든 버킷은 다시 만들지 않는다', async () => {
  const BIZ = '1058100018';
  const fid = (await call('/api/admin/customers', { method: 'POST', json: { name: '분리실패', bizRegNo: BIZ, deployment: 'HOSTED' } })).body.id;
  await pool.query(`insert into server_job(customer_id, status, step, input, data, secrets) values ($1,'DONE','done',$2,$3,'x')`,
    [fid, { companyName: '분리실패', bizRegNo: BIZ, companyCode: 'FA', adminId: 'admin' }, { projectId: 'proj-f', environmentId: 'env-f', appServiceId: 'svc-f' }]);
  failOnce = 'bucketS3Credentials';
  await call(`/api/admin/customers/${fid}/storage-split`, { method: 'POST' });
  await server.app.locals.idleSplit();
  let srv = (await call('/api/admin/customers/' + fid)).body.server;
  assert.equal(srv.storageSplit.status, 'FAILED');
  assert.equal(srv.storage, 'shared', '실패하면 아직 공용 — 배포 때도 공용 키');
  const c0 = calls.length;
  assert.equal((await call(`/api/admin/customers/${fid}/storage-split`, { method: 'POST' })).status, 202);
  await server.app.locals.idleSplit();
  assert.equal(calls.slice(c0).filter((x) => x.name === 'bucketCreate').length, 0);
  assert.equal((await call('/api/admin/customers/' + fid)).body.server.storage, 'dedicated');
});

test('설치형 고객에게는 어떤 저장소 키도 주지 않는다', async () => {
  const BIZ = '1058100022';
  const oid = (await call('/api/admin/customers', { method: 'POST', json: { name: '설치형2', bizRegNo: BIZ, deployment: 'ONPREM' } })).body.id;
  // 호스팅으로 개설했다가 설치형으로 바꾼 경우
  await pool.query(`insert into server_job(customer_id, status, step, input, data, secrets) values ($1,'DONE','done',$2,$3,'x')`,
    [oid, { companyName: '설치형2', bizRegNo: BIZ, companyCode: 'OP', adminId: 'admin' }, { projectId: 'proj-o', environmentId: 'env-o', appServiceId: 'svc-o' }]);
  assert.equal((await call(`/api/admin/customers/${oid}/storage-split`, { method: 'POST' })).status, 400);
  assert.ok(!(await call('/api/admin/storage-keys')).body.rows.some((r) => r.id === oid));
  const c0 = calls.length;
  await call('/api/admin/updates/deploy', { method: 'POST', json: { version: '1.1.0', customerIds: [oid] } });
  await server.app.locals.idleRollout();
  const vars = calls.slice(c0).find((x) => x.name === 'variableCollectionUpsert').variables.input.variables;
  assert.deepEqual(Object.keys(vars).filter((k) => /S3_/.test(k)), [], '공용 키도 전용 키도 넣지 않는다');
});
