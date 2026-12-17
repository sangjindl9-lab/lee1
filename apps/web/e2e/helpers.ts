// E2E 공용 도구: DB 직접 조회(검증용), 테스트 수신함(MailDev) 읽기.
import pg from 'pg';

export const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
export async function q<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
  return (await pool.query(sql, params)).rows as T[];
}
export async function one<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T> {
  const rows = await q<T>(sql, params);
  return rows[0]!;
}

/** 유료 데이터(주문·결제·이용권·작업·결과·AI 호출·파일) 건수 */
export async function paidCounts(): Promise<Record<string, number>> {
  return one(`select
    (select count(*) from orders)::int as orders, (select count(*) from payment_attempts)::int as attempts,
    (select count(*) from entitlements)::int as entitlements, (select count(*) from generation_jobs)::int as jobs,
    (select count(*) from results)::int as results, (select count(*) from ai_calls)::int as ai_calls,
    (select count(*) from file_objects)::int as files`);
}

const MAIL = process.env.MAILDEV_API ?? 'http://127.0.0.1:1080';
type Mail = { id: string; subject: string; text: string; html: string; to: { address: string }[] };

// MailDev 3.x 는 /api/email, 2.x(도커 이미지)는 /email 을 쓴다.
let prefix: string | null = null;
async function mailBase(): Promise<string> {
  if (prefix === null) prefix = (await fetch(`${MAIL}/api/email`)).ok ? '/api/email' : '/email';
  return MAIL + prefix;
}
export async function clearInbox(): Promise<void> {
  await fetch(`${await mailBase()}/all`, { method: 'DELETE' });
}
export async function mailsTo(address: string): Promise<Mail[]> {
  const all = (await (await fetch(await mailBase())).json()) as Mail[];
  return all.filter((m) => m.to.some((t) => t.address.toLowerCase() === address.toLowerCase()));
}
export async function waitForMail(address: string, match: (m: Mail) => boolean, timeoutMs = 30_000): Promise<Mail> {
  const until = Date.now() + timeoutMs;
  for (;;) {
    const hit = (await mailsTo(address)).find(match);
    if (hit) return hit;
    if (Date.now() > until) throw new Error(`메일이 도착하지 않았습니다: ${address}`);
    await new Promise((r) => setTimeout(r, 400));
  }
}
export const otpFrom = (m: Mail): string => /\b(\d{6})\b/.exec(m.subject)![1]!;

/** 반복 실행을 위해 로컬 한도 카운터를 비운다(테스트 환경 전용). */
export async function resetLocalLimits(): Promise<void> {
  await q('delete from free_usage');
  const { createClient } = await import('./redis-lite');
  await createClient(process.env.REDIS_URL!).delPattern('rl:*');
}
