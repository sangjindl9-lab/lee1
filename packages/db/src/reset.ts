// 로컬·테스트 전용: public 스키마를 비운다. 운영 모드에서는 거부한다.
import './env';
import { sql } from 'drizzle-orm';
import { createDb } from './index';

async function main() {
  if (process.env.APP_MODE === 'production') throw new Error('운영 모드에서는 DB 초기화를 실행할 수 없습니다.');
  const { db, pool } = createDb();
  await db.execute(sql`drop schema if exists public cascade`);
  await db.execute(sql`drop schema if exists drizzle cascade`);
  await db.execute(sql`create schema public`);
  await pool.end();
  console.log('DB 초기화 완료');
}
main().catch((e) => { console.error(e); process.exit(1); });
