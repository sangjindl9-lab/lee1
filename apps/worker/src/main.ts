// 워커: outbox 중계, 생성 작업 처리, 결제 대조, 하트비트.
// 죽었다 다시 떠도 안전하다: outbox 는 DB 에 남고, 큐 작업은 jobId 로 멱등이며, 단계 결과는 DB 에 저장돼 있다.
import {
  FULFILL_QUEUE, FinalError, autoRefundFailedJob, enqueueFulfill, env, purgeExpiredUploads, markJobFinalFailure, reconcilePayments, redis, relayOutbox, runFulfillJob,
} from '@kdna/core';
import { closeBrowser } from '@kdna/core/pdf';
import { and, closeDb, db, inArray, lt, or, isNull, t } from '@kdna/db';
import { UnrecoverableError, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';

const e = env(); // 운영 모드에 테스트 대역이 있으면 여기서 종료된다.
const log = (msg: string, extra?: unknown) => console.log(JSON.stringify({ at: new Date().toISOString(), msg, ...(extra ? { extra } : {}) }));

const worker = new Worker(FULFILL_QUEUE, async (job: Job<{ jobId: string }>) => {
  try {
    const outcome = await runFulfillJob(job.data.jobId);
    log('fulfill', { jobId: job.data.jobId, outcome });
    return outcome;
  } catch (err) {
    // 다시 해도 소용없는 오류(스키마 검증 실패 등)는 재시도하지 않는다.
    if (err instanceof FinalError) {
      await markJobFinalFailure(job.data.jobId, err.message);
      await autoRefundFailedJob(job.data.jobId).catch((e) => log('auto_refund_error', { error: (e as Error).message }));
      throw new UnrecoverableError(err.message);
    }
    throw err;
  }
}, { connection: new Redis(e.REDIS_URL, { maxRetriesPerRequest: null }), concurrency: 2, lockDuration: 120_000 });

worker.on('failed', (job, err) => {
  log('fulfill_failed', { jobId: job?.data.jobId, attempt: job?.attemptsMade, error: err.message });
  // 정해진 횟수를 다 쓰면 최종 실패로 닫는다(무한 재시도 금지).
  // 최종 실패는 한 번만 기록되고, 그 구성품 금액은 자동 환불된다(작업당 한 번).
  if (job && job.attemptsMade >= (job.opts.attempts ?? 1)) void markJobFinalFailure(job.data.jobId, err.message).then(() => autoRefundFailedJob(job.data.jobId)).catch(() => undefined);
});

let stopping = false;
async function loop(name: string, everyMs: number, fn: () => Promise<unknown>) {
  while (!stopping) {
    try { await fn(); } catch (err) { log(`${name}_error`, { error: (err as Error).message }); }
    await new Promise((r) => setTimeout(r, everyMs));
  }
}

// outbox → 큐/메일
void loop('outbox', 1000, () => relayOutbox());
// 결제 대조: 응답 유실·리다이렉트 누락·웹훅 누락 복구
void loop('reconcile', 15_000, () => reconcilePayments(20_000));
// 큐에서 사라졌거나 워커가 죽어 멈춘 작업을 다시 넣는다.
void loop('requeue', 30_000, async () => {
  const stale = new Date(Date.now() - 5 * 60_000);
  const stuck = await db().select({ id: t.generationJobs.id }).from(t.generationJobs).where(or(
    and(inArray(t.generationJobs.status, ['QUEUED', 'FAILED_RETRYABLE']), lt(t.generationJobs.updatedAt, new Date(Date.now() - 10 * 60_000))),
    and(inArray(t.generationJobs.status, ['RUNNING']), or(isNull(t.generationJobs.heartbeatAt), lt(t.generationJobs.heartbeatAt, stale))),
  )).limit(50);
  for (const j of stuck) await enqueueFulfill(j.id);
  if (stuck.length) log('requeued', { count: stuck.length });
});
// 결제 뒤 제출하지 않고 기한이 지난 사진을 지운다.
void loop('purge_uploads', 10 * 60_000, async () => { const n = await purgeExpiredUploads(); if (n) log('uploads_purged', { count: n }); });
// 하트비트: /api/ready 와 관리자 화면이 읽는다.
void loop('heartbeat', 5000, () => redis().set('kdna:worker:heartbeat', String(Date.now()), 'EX', 30));

async function shutdown() {
  if (stopping) return;
  stopping = true;
  log('shutdown');
  await worker.close();
  await closeBrowser();
  await closeDb();
  process.exit(0);
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
log('worker_started', { mode: e.APP_MODE, providers: e.providers, ai: e.AI_TEXT_PROVIDER });
