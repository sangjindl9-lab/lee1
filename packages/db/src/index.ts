import './env';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import pg from 'pg';
import * as schema from './schema';

export * as t from './schema';
export { schema };
export * from 'drizzle-orm';

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type DbOrTx = Db | Tx;

const g = globalThis as unknown as { __kdnaDb?: Db; __kdnaPool?: pg.Pool };

export function createDb(url = process.env.DATABASE_URL): { db: Db; pool: pg.Pool } {
  if (!url) throw new Error('DATABASE_URL 이 설정되지 않았습니다.');
  const pool = new pg.Pool({ connectionString: url, max: 10 });
  return { db: drizzle(pool, { schema, casing: 'snake_case' }), pool };
}

/** 프로세스당 하나만 만든다(Next 개발 서버의 핫 리로드 포함). */
export function db(): Db {
  if (!g.__kdnaDb) {
    const c = createDb();
    g.__kdnaDb = c.db;
    g.__kdnaPool = c.pool;
  }
  return g.__kdnaDb;
}

export async function closeDb(): Promise<void> {
  await g.__kdnaPool?.end();
  g.__kdnaDb = undefined;
  g.__kdnaPool = undefined;
}

/** UNIQUE 제약 위반 여부(멱등 처리에서 "이미 처리됨" 판정에 쓴다). */
export function isUniqueViolation(e: unknown): boolean {
  const code = (e as { code?: string; cause?: { code?: string } })?.code ?? (e as { cause?: { code?: string } })?.cause?.code;
  return code === '23505';
}
