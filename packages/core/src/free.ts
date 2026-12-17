// 무료 체험 횟수 제한(서버 집행). 주체는 IP 의 HMAC 이며 원문 IP 는 저장하지 않는다.
import { db, sql, t } from '@kdna/db';
import { hashToken } from './auth';

export const FREE_LIMITS: Record<string, number> = { kname_preview: 12, svc_preview: 20 };

/** 오늘 사용량을 1 올리고, 한도 안이면 true. */
export async function consumeFree(feature: string, ip: string | null): Promise<{ allowed: boolean; remaining: number }> {
  const limit = FREE_LIMITS[feature] ?? 5;
  const subject = hashToken(`free:${ip ?? 'unknown'}`).slice(0, 32);
  const day = new Date().toISOString().slice(0, 10);
  const [row] = await db().insert(t.freeUsage).values({ subject, feature, day, count: 1 })
    .onConflictDoUpdate({ target: [t.freeUsage.subject, t.freeUsage.feature, t.freeUsage.day], set: { count: sql`${t.freeUsage.count} + 1` } })
    .returning({ count: t.freeUsage.count });
  return { allowed: row!.count <= limit, remaining: Math.max(0, limit - row!.count) };
}
