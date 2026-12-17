#!/usr/bin/env node
// 도커 없이 로컬 서비스(Postgres·Redis·S3 호환 저장소·테스트 메일함)를 띄운다.
// 도커를 쓸 수 있으면 `docker compose up -d` 가 같은 포트로 동일한 구성을 제공한다.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync, openSync } from 'node:fs';
import { createConnection } from 'node:net';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const local = join(root, '.local');
const PG_PORT = 54329;
const REDIS_PORT = 63799;
const S3_PORT = 49000;
const SMTP_PORT = 1025;
const MAIL_UI_PORT = 1080;
const isRoot = process.getuid?.() === 0;

mkdirSync(join(local, 'run'), { recursive: true });
mkdirSync(join(local, 'logs'), { recursive: true });

function portOpen(port) {
  return new Promise((resolve) => {
    const s = createConnection({ port, host: '127.0.0.1' });
    s.once('connect', () => { s.destroy(); resolve(true); });
    s.once('error', () => resolve(false));
    s.setTimeout(800, () => { s.destroy(); resolve(false); });
  });
}
async function waitPort(port, name, ms = 20000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (await portOpen(port)) return;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`${name} 가 ${port} 포트에서 응답하지 않습니다. .local/logs 를 확인하세요.`);
}
function findBin(name, extraDirs = []) {
  for (const dir of [...extraDirs, ...(process.env.PATH ?? '').split(':')]) {
    const p = join(dir, name);
    if (existsSync(p)) return p;
  }
  return null;
}
function daemon(name, cmd, args, opts = {}) {
  const log = openSync(join(local, 'logs', `${name}.log`), 'a');
  const child = spawn(cmd, args, { detached: true, stdio: ['ignore', log, log], cwd: root, ...opts });
  writeFileSync(join(local, 'run', `${name}.pid`), String(child.pid));
  child.unref();
}
function asPostgres(cmd, args) {
  return isRoot ? ['runuser', ['-u', 'postgres', '--', cmd, ...args]] : [cmd, args];
}

async function up() {
  // PostgreSQL
  if (!(await portOpen(PG_PORT))) {
    const pgBinDirs = ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin', '/opt/homebrew/bin', '/usr/local/bin'];
    const initdb = findBin('initdb', pgBinDirs);
    const pgctl = findBin('pg_ctl', pgBinDirs);
    if (!initdb || !pgctl) throw new Error('PostgreSQL 서버가 설치되어 있지 않습니다. docker compose 를 사용하세요.');
    // 루트로 실행 중이면 postgres 사용자가 접근할 수 있는 경로가 필요하다.
    const dataDir = isRoot ? '/var/lib/postgresql/kdna-local' : join(local, 'pg');
    if (!existsSync(join(dataDir, 'PG_VERSION'))) {
      if (isRoot) {
        spawnSync('mkdir', ['-p', dataDir]);
        spawnSync('chown', ['postgres:postgres', dataDir]);
      } else mkdirSync(dataDir, { recursive: true });
      const [c, a] = asPostgres(initdb, ['-D', dataDir, '-U', 'kdna', '--auth=trust', '-E', 'UTF8', '--locale=C.UTF-8']);
      const r = spawnSync(c, a, { encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`initdb 실패: ${r.stderr}`);
    }
    const [c, a] = asPostgres(pgctl, ['-D', dataDir, '-o', `-p ${PG_PORT} -c listen_addresses=127.0.0.1 -c unix_socket_directories=/tmp`, '-l', isRoot ? '/tmp/kdna-pg.log' : join(local, 'logs', 'pg.log'), 'start']);
    const r = spawnSync(c, a, { encoding: 'utf8' });
    if (r.status !== 0) throw new Error(`pg_ctl start 실패: ${r.stderr || r.stdout}`);
    writeFileSync(join(local, 'run', 'pg.datadir'), dataDir);
    await waitPort(PG_PORT, 'PostgreSQL');
    const createdb = findBin('createdb', pgBinDirs);
    spawnSync(createdb, ['-h', '127.0.0.1', '-p', String(PG_PORT), '-U', 'kdna', 'kdna']);
    spawnSync(createdb, ['-h', '127.0.0.1', '-p', String(PG_PORT), '-U', 'kdna', 'kdna_test']);
  }
  // Redis
  if (!(await portOpen(REDIS_PORT))) {
    const redis = findBin('redis-server');
    if (!redis) throw new Error('redis-server 가 없습니다. docker compose 를 사용하세요.');
    mkdirSync(join(local, 'redis'), { recursive: true });
    daemon('redis', redis, ['--port', String(REDIS_PORT), '--bind', '127.0.0.1', '--dir', join(local, 'redis'), '--appendonly', 'yes', '--maxmemory-policy', 'noeviction']);
    await waitPort(REDIS_PORT, 'Redis');
  }
  // S3 호환 저장소 (s3rver, 개발 전용)
  if (!(await portOpen(S3_PORT))) {
    mkdirSync(join(local, 's3'), { recursive: true });
    daemon('s3', process.execPath, [join(root, 'node_modules/s3rver/bin/s3rver.js'), '--directory', join(local, 's3'), '--address', '127.0.0.1', '--port', String(S3_PORT), '--silent', '--configure-bucket', 'kdna-private']);
    await waitPort(S3_PORT, 'S3');
  }
  // 테스트 메일함 (MailDev)
  if (!(await portOpen(SMTP_PORT))) {
    daemon('mail', process.execPath, [join(root, 'node_modules/maildev/dist/bin/maildev.js'), '--smtp', String(SMTP_PORT), '--web', String(MAIL_UI_PORT), '--ip', '127.0.0.1', '--web-ip', '127.0.0.1', '--silent']);
    await waitPort(SMTP_PORT, 'MailDev');
  }
  await status();
}

async function down() {
  for (const name of ['redis', 's3', 'mail']) {
    const f = join(local, 'run', `${name}.pid`);
    if (existsSync(f)) {
      try { process.kill(Number(readFileSync(f, 'utf8'))); } catch {}
      rmSync(f);
    }
  }
  const dd = join(local, 'run', 'pg.datadir');
  if (existsSync(dd)) {
    const pgctl = findBin('pg_ctl', ['/usr/lib/postgresql/17/bin', '/usr/lib/postgresql/16/bin']);
    const [c, a] = asPostgres(pgctl, ['-D', readFileSync(dd, 'utf8'), 'stop', '-m', 'fast']);
    spawnSync(c, a);
  }
  await status();
}

async function status() {
  const rows = [['PostgreSQL', PG_PORT], ['Redis', REDIS_PORT], ['S3', S3_PORT], ['SMTP', SMTP_PORT], ['메일함 화면', MAIL_UI_PORT]];
  for (const [name, port] of rows) console.log(`${(await portOpen(port)) ? '실행 중' : '중지됨 '}  ${name}  127.0.0.1:${port}`);
}

const cmd = process.argv[2] ?? 'status';
({ up, down, status })[cmd]?.().catch((e) => { console.error(e.message); process.exit(1); }) ?? console.error('사용법: local-services.mjs up|down|status');
