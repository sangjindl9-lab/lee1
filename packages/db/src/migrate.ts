// 마이그레이션 단일 실행. Postgres advisory lock 으로 web·worker 가 동시에 떠도 한 번만 적용된다.
import './env';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { sql } from 'drizzle-orm';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb } from './index';

const LOCK_KEY = 739_112_001;

async function main() {
  const { db, pool } = createDb();
  const client = await pool.connect();
  try {
    await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
    await migrate(db, { migrationsFolder: join(dirname(fileURLToPath(import.meta.url)), '../migrations') });
    const r = await db.execute(sql`select count(*)::int as n from information_schema.tables where table_schema = 'public'`);
    console.log(`마이그레이션 완료. public 테이블 ${(r.rows[0] as { n: number }).n}개`);
  } finally {
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]);
    client.release();
    await pool.end();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
