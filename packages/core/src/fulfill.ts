// 생성 작업 파이프라인: 계산 → 해설 → 검증 → PDF → 저장 → 메일.
// 단계마다 결과를 저장한다. 다시 실행하면 끝난 단계는 건너뛴다(메일만 실패하면 메일만, PDF 만 실패하면 PDF 만).
import { and, db, eq, inArray, isNull, lt, or, sql, t, isUniqueViolation } from '@kdna/db';
import { ENGINE_VERSION, generateNames, type KNameInputRaw, type KNameResult } from '@kdna/engines/kname';
import { computeService, type ServiceCode, type ServiceFacts } from '@kdna/engines/services';
import { translate } from '@kdna/i18n';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z, ZodError } from 'zod';
import { narrator, PROMPT_VERSION, type Narration } from './ai';
import { issueResultAccessToken, signInternal } from './auth';
import { env } from './env';
import { storage } from './infra';
import { sendEmail } from './mail';
import { audit, ACTIVE_ORDER_STATUSES } from './orders';
import { processPhotoService, PHOTO_SERVICES, purgeUploads } from './photo';
import { renderPdf } from './pdf';
import { Report, buildReport } from './reports';

export const KNAME_STEPS = ['compute', 'narrate', 'validate', 'pdf', 'store', 'email'] as const;
export type StepName = (typeof KNAME_STEPS)[number];

const Syllable = z.object({ hangul: z.string().length(1), hanja: z.string().min(1).max(2), themes: z.array(z.string()), definition: z.string().min(1) });
export const KNameReport = z.object({
  schemaVersion: z.literal('kname-report/1'),
  locale: z.string(),
  originalName: z.string().min(1),
  birthDate: z.string().nullable(),
  intro: z.string().min(20).max(1200),
  howToUse: z.string().min(20).max(900),
  names: z.array(z.object({
    rank: z.number().int().min(1).max(10),
    fullHangul: z.string().min(2).max(4),
    fullHanja: z.string().min(2).max(4),
    romanized: z.string().min(3),
    givenHangul: z.string(),
    givenRr: z.string(),
    surname: z.object({ hangul: z.string(), hanja: z.string(), common: z.string(), rr: z.string(), definition: z.string().nullable() }),
    syllables: z.array(Syllable).min(1).max(2),
    matchedThemes: z.array(z.string()),
    soundEcho: z.enum(['strong', 'light']).nullable(),
    reason: z.string().min(20).max(900),
  })).length(10),
  generatedBy: z.object({ provider: z.string(), model: z.string(), isTestDouble: z.boolean() }),
});
export type KNameReport = z.infer<typeof KNameReport>;

/** 해설 문장에 엔진이 만들지 않은 한국 이름이 들어가 있지 않은지 대조한다. */
function assertNarrationMatchesFacts(result: KNameResult, narration: Narration): void {
  const allowed = new Set(result.candidates.flatMap((c) => [c.fullHangul, c.given.hangul, c.surname.hangul, ...c.given.syllables.map((s) => s.hangul)]));
  narration.reasons.forEach((reason, i) => {
    const c = result.candidates[i]!;
    if (!reason.includes(c.given.hangul) && !reason.includes(c.fullHangul) && !c.given.syllables.every((s) => reason.includes(s.hanja))) {
      throw new FinalError(`해설 ${i + 1}번이 해당 이름(${c.fullHangul})을 다루지 않습니다.`);
    }
    for (const other of result.candidates) {
      if (other !== c && reason.includes(other.fullHangul) && !allowed.has(other.fullHangul)) throw new FinalError('해설에 알 수 없는 이름이 있습니다.');
    }
  });
}

export class FinalError extends Error { override name = 'FinalError'; }

type JobRow = typeof t.generationJobs.$inferSelect;
type Scratch = { names?: KNameResult; narration?: Narration; narratedBy?: KNameReport['generatedBy']; facts?: ServiceFacts; report?: Report; resultId?: string; pdfPath?: string; pdfFileId?: string };

async function saveStep(jobId: string, steps: Record<string, string>, scratch: Scratch): Promise<void> {
  await db().update(t.generationJobs).set({ steps: steps as JobRow['steps'], scratch: scratch as Record<string, unknown>, heartbeatAt: new Date() }).where(eq(t.generationJobs.id, jobId));
}

export type RunOutcome = 'succeeded' | 'canceled' | 'skipped';

/**
 * 생성 작업 1건을 끝까지 진행한다. 실패하면 예외를 던지고(큐가 백오프로 재시도), 상태는 FAILED_RETRYABLE 로 남긴다.
 * hooks 는 시험에서 특정 단계를 실패시키는 데 쓴다.
 */
export async function runFulfillJob(jobId: string, hooks?: { before?: (step: StepName) => Promise<void> | void }): Promise<RunOutcome> {
  // 선점: 다른 워커가 돌리는 중(하트비트가 살아 있음)이면 건너뛴다.
  const stale = new Date(Date.now() - 5 * 60_000);
  const [job] = await db().update(t.generationJobs)
    .set({ status: 'RUNNING', startedAt: sql`coalesce(${t.generationJobs.startedAt}, now())`, heartbeatAt: new Date(), attempts: sql`${t.generationJobs.attempts} + 1` })
    .where(and(eq(t.generationJobs.id, jobId), or(
      inArray(t.generationJobs.status, ['QUEUED', 'FAILED_RETRYABLE']),
      and(eq(t.generationJobs.status, 'RUNNING'), or(isNull(t.generationJobs.heartbeatAt), lt(t.generationJobs.heartbeatAt, stale))),
    ))).returning();
  if (!job) return 'skipped';

  const [ent] = await db().select().from(t.entitlements).where(eq(t.entitlements.id, job.entitlementId));
  const [order] = await db().select().from(t.orders).where(eq(t.orders.id, ent!.orderId));
  // 미결제·환불된 주문은 유료 작업을 실행하지 않는다.
  const stillEntitled = async () => {
    const [e] = await db().select({ s: t.entitlements.status }).from(t.entitlements).where(eq(t.entitlements.id, ent!.id));
    const [o] = await db().select({ s: t.orders.status }).from(t.orders).where(eq(t.orders.id, order!.id));
    return ACTIVE_ORDER_STATUSES.includes(o!.s) && e!.s !== 'REVOKED';
  };
  if (!(await stillEntitled())) {
    await db().update(t.generationJobs).set({ status: 'CANCELED', finishedAt: new Date() }).where(eq(t.generationJobs.id, job.id));
    return 'canceled';
  }
  const code = job.serviceCode as ServiceCode;
  const isName = code === 'kname';
  const asOf = (order!.paidAt ?? order!.createdAt).toISOString().slice(0, 10); // "오늘"을 결제일로 고정해 다시 돌려도 같은 결과가 나오게 한다
  await db().update(t.entitlements).set({ status: 'IN_PROGRESS' }).where(and(eq(t.entitlements.id, ent!.id), inArray(t.entitlements.status, ['READY', 'FAILED'])));

  const steps: Record<string, string> = { ...Object.fromEntries(KNAME_STEPS.map((s) => [s, 'pending'])), ...job.steps };
  const scratch = job.scratch as Scratch;
  let current: StepName = 'compute';
  try {
    for (const step of KNAME_STEPS) {
      current = step;
      if (steps[step] === 'done') continue;
      steps[step] = 'running';
      await saveStep(job.id, steps, scratch);
      await hooks?.before?.(step);

      if (step === 'compute') {
        if (isName) scratch.names = generateNames(ent!.input as KNameInputRaw, 10);
        else if (PHOTO_SERVICES.includes(code)) scratch.report = await processPhotoService(code, ent!.id, ent!.input as Record<string, unknown>, order!.locale);
        else scratch.facts = computeService(code, ent!.input as Record<string, unknown>, asOf);
        const version = isName ? ENGINE_VERSION : scratch.facts ? engineVersionOf(scratch.facts) : `${code}-1.0.0`;
        await db().update(t.generationJobs).set({ engineVersion: version, promptVersion: PROMPT_VERSION }).where(eq(t.generationJobs.id, job.id));
      } else if (step === 'narrate' && !isName) {
        // 표·수치는 엔진의 사실 그대로 두고 문장 틀로 보고서를 짠다. 운영에서는 해설 문단만 언어 모델이 주문 언어로 다시 쓴다.
        const n = narrator();
        const requestKey = `${job.id}:narrate`;
        const by = { provider: n.provider, model: n.model, isTestDouble: n.isTestDouble };
        const draft = scratch.report ?? buildReport(code, ent!.tier, scratch.facts!, order!.locale, 'full', by);
        const [prev] = await db().select().from(t.aiCalls).where(eq(t.aiCalls.requestKey, requestKey));
        if (!(prev?.status === 'succeeded' && scratch.report && scratch.narratedBy)) {
          const callId = prev?.id ?? (await db().insert(t.aiCalls).values({ jobId: job.id, step, provider: n.provider, model: n.model, requestKey, status: 'started' }).returning({ id: t.aiCalls.id }))[0]!.id;
          try {
            const out = await n.rewriteReport({ locale: order!.locale, report: { ...draft, generatedBy: by }, requestKey });
            scratch.report = out.report; scratch.narratedBy = by;
            await db().update(t.aiCalls).set({ status: 'succeeded', finishedAt: new Date(), inputTokens: out.usage.inputTokens, outputTokens: out.usage.outputTokens, costCents: out.usage.costCents, costIsEstimate: out.usage.costIsEstimate }).where(eq(t.aiCalls.id, callId));
            await db().update(t.generationJobs).set({ actualCostCents: sql`${t.generationJobs.actualCostCents} + ${out.usage.costCents}` }).where(eq(t.generationJobs.id, job.id));
          } catch (e) {
            await db().update(t.aiCalls).set({ status: 'failed', finishedAt: new Date(), error: (e as Error).message.slice(0, 300) }).where(eq(t.aiCalls.id, callId));
            throw e;
          }
        }
      } else if (step === 'validate' && !isName) {
        const parsed = Report.safeParse(scratch.report);
        if (!parsed.success) throw new FinalError('결과 스키마 검증 실패: ' + parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')} ${i.message}`).join('; '));
        if (parsed.data.locale !== order!.locale) throw new FinalError('결과 언어가 주문 언어와 다릅니다.');
        const inputHash = createHash('sha256').update(JSON.stringify(ent!.input)).digest('hex');
        const [res] = await db().insert(t.results).values({
          entitlementId: ent!.id, serviceCode: code, locale: order!.locale, schemaVersion: parsed.data.schemaVersion,
          engineVersion: job.engineVersion ?? `${code}-1.0.0`, promptVersion: PROMPT_VERSION, inputHash, data: parsed.data, isTestDouble: parsed.data.generatedBy.isTestDouble,
        }).onConflictDoUpdate({ target: t.results.entitlementId, set: { data: parsed.data } }).returning({ id: t.results.id });
        scratch.resultId = res!.id;
        await db().update(t.fileObjects).set({ resultId: res!.id }).where(and(isNull(t.fileObjects.resultId), sql`${t.fileObjects.objectKey} like ${`outputs/${ent!.id}/%`}`));
      } else if (step === 'narrate') {
        const n = narrator();
        const requestKey = `${job.id}:narrate`;
        // 요청 키 UNIQUE: 이미 성공한 호출이 있으면 다시 부르지 않는다(이중 과금 방지).
        let callId: string | null = null;
        try {
          const [c] = await db().insert(t.aiCalls).values({ jobId: job.id, step, provider: n.provider, model: n.model, requestKey, status: 'started' }).returning({ id: t.aiCalls.id });
          callId = c!.id;
        } catch (e) {
          if (!isUniqueViolation(e)) throw e;
          const [prev] = await db().select().from(t.aiCalls).where(eq(t.aiCalls.requestKey, requestKey));
          if (prev!.status === 'succeeded' && scratch.narration) { steps[step] = 'done'; continue; }
          callId = prev!.id;
        }
        try {
          const out = await n.narrateKname({ locale: order!.locale, result: scratch.names!, requestKey });
          scratch.narration = out.narration;
          scratch.narratedBy = { provider: n.provider, model: n.model, isTestDouble: n.isTestDouble };
          await db().update(t.aiCalls).set({ status: 'succeeded', finishedAt: new Date(), inputTokens: out.usage.inputTokens, outputTokens: out.usage.outputTokens, costCents: out.usage.costCents, costIsEstimate: out.usage.costIsEstimate }).where(eq(t.aiCalls.id, callId));
          await db().update(t.generationJobs).set({ actualCostCents: sql`${t.generationJobs.actualCostCents} + ${out.usage.costCents}` }).where(eq(t.generationJobs.id, job.id));
        } catch (e) {
          await db().update(t.aiCalls).set({ status: 'failed', finishedAt: new Date(), error: (e as Error).message.slice(0, 300) }).where(eq(t.aiCalls.id, callId));
          throw e;
        }
      } else if (step === 'validate') {
        const r = scratch.names!;
        assertNarrationMatchesFacts(r, scratch.narration!);
        const parsed = KNameReport.safeParse({
          schemaVersion: 'kname-report/1', locale: order!.locale, originalName: r.input.originalName, birthDate: r.input.birthDate,
          intro: scratch.narration!.intro, howToUse: scratch.narration!.howToUse,
          names: r.candidates.map((c, i) => ({
            rank: c.rank, fullHangul: c.fullHangul, fullHanja: c.fullHanja, romanized: c.romanized, givenHangul: c.given.hangul, givenRr: c.given.rr,
            surname: { hangul: c.surname.hangul, hanja: c.surname.hanja, common: c.surname.common, rr: c.surname.rr, definition: c.surname.definition },
            syllables: c.given.syllables, matchedThemes: c.matchedThemes, soundEcho: c.soundEcho, reason: scratch.narration!.reasons[i],
          })),
          generatedBy: scratch.narratedBy,
        });
        if (!parsed.success) throw new FinalError('결과 스키마 검증 실패: ' + parsed.error.issues.slice(0, 3).map((i) => `${i.path.join('.')} ${i.message}`).join('; '));
        const inputHash = createHash('sha256').update(JSON.stringify(ent!.input)).digest('hex');
        const [res] = await db().insert(t.results).values({
          entitlementId: ent!.id, serviceCode: 'kname', locale: order!.locale, schemaVersion: parsed.data.schemaVersion,
          engineVersion: r.engineVersion, promptVersion: PROMPT_VERSION, inputHash, data: parsed.data, isTestDouble: parsed.data.generatedBy.isTestDouble,
        }).onConflictDoUpdate({ target: t.results.entitlementId, set: { data: parsed.data } }).returning({ id: t.results.id });
        scratch.resultId = res!.id;
      } else if (step === 'pdf') {
        scratch.pdfPath = await renderResultPdf(job.id, scratch.resultId!, order!.locale, isName ? 'kname' : 'report');
      } else if (step === 'store') {
        let buf: Buffer;
        try { buf = await readFile(scratch.pdfPath!); } catch { buf = await readFile(await renderResultPdf(job.id, scratch.resultId!, order!.locale, isName ? 'kname' : 'report')); }
        const key = `results/${scratch.resultId}/korea-dna-${code}-report.pdf`;
        const put = await storage.put(key, buf, 'application/pdf');
        const [f] = await db().insert(t.fileObjects).values({ resultId: scratch.resultId!, kind: 'pdf', bucket: storage.bucket(), objectKey: key, mime: 'application/pdf', bytes: put.bytes, sha256: put.sha256, expiresAt: order!.retainUntil })
          .onConflictDoUpdate({ target: [t.fileObjects.bucket, t.fileObjects.objectKey], set: { bytes: put.bytes, sha256: put.sha256, deletedAt: null } }).returning({ id: t.fileObjects.id });
        scratch.pdfFileId = f!.id;
        await rm(scratch.pdfPath!, { force: true });
        // 결과 이미지와 PDF 가 저장되었으므로 올린 사진을 지운다.
        if (PHOTO_SERVICES.includes(code)) await purgeUploads(ent!.id);
      } else if (step === 'email') {
        // 환불과 경합할 수 있으므로 전달 직전에 접근권을 다시 확인한다.
        if (!(await stillEntitled())) {
          await db().update(t.generationJobs).set({ status: 'CANCELED', finishedAt: new Date(), steps: steps as JobRow['steps'] }).where(eq(t.generationJobs.id, job.id));
          return 'canceled';
        }
        await db().update(t.entitlements).set({ status: 'FULFILLED' }).where(eq(t.entitlements.id, ent!.id));
        const link = await issueResultAccessToken(order!.id, order!.email);
        await sendEmail({
          orderId: order!.id, to: order!.email, template: isName ? 'result_ready' : 'result_ready_generic', locale: order!.locale, dedupeKey: `result_ready:${ent!.id}`,
          vars: { orderNo: order!.publicNo, name: isName ? scratch.names!.candidates[0]!.fullHangul : '', service: translate(order!.locale, `services.${code === 'kpalm' ? 'kface' : code}.name`), link: `${env().APP_URL}/api/access/${link.token}`, expires: link.expiresAt.toISOString().slice(0, 10) },
        });
      }
      steps[step] = 'done';
      await saveStep(job.id, steps, scratch);
    }
    await db().update(t.generationJobs).set({ status: 'SUCCEEDED', finishedAt: new Date(), lastError: null }).where(eq(t.generationJobs.id, job.id));
    return 'succeeded';
  } catch (e) {
    steps[current] = 'failed';
    await db().update(t.generationJobs).set({ status: 'FAILED_RETRYABLE', lastError: `${current}: ${(e as Error).message}`.slice(0, 500), steps: steps as JobRow['steps'], scratch: scratch as Record<string, unknown> })
      .where(eq(t.generationJobs.id, job.id));
    // 입력·스키마 오류는 다시 해도 같으므로 재시도하지 않는다.
    if (e instanceof ZodError) throw new FinalError(`${current}: ${e.issues.slice(0, 3).map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`);
    throw e;
  }
}

function engineVersionOf(f: ServiceFacts): string {
  return f.code === 'ksaju' ? f.chart.engineVersion : f.code === 'kdream' ? f.dream.engineVersion : f.code === 'khistory' ? f.history.engineVersion : f.code === 'ktravel' ? f.travel.engineVersion : 'klove-1.0.0';
}

async function renderResultPdf(jobId: string, resultId: string, locale: string, view: 'kname' | 'report'): Promise<string> {
  const dir = join(tmpdir(), 'kdna-pdf');
  await mkdir(dir, { recursive: true });
  const url = `${env().APP_URL}/${locale}/print/${view}/${resultId}?sig=${encodeURIComponent(signInternal(`print:${resultId}`))}`;
  const pdf = await renderPdf(url);
  const path = join(dir, `${jobId}.pdf`);
  await writeFile(path, pdf);
  return path;
}

/** 재시도가 모두 끝난 작업: 최종 실패로 닫고 관리자 알림용 기록을 남긴다. 한 번만 실행된다. */
export async function markJobFinalFailure(jobId: string, error: string): Promise<void> {
  const changed = await db().update(t.generationJobs).set({ status: 'FAILED_FINAL', finishedAt: new Date(), lastError: error.slice(0, 500) })
    .where(and(eq(t.generationJobs.id, jobId), inArray(t.generationJobs.status, ['FAILED_RETRYABLE', 'RUNNING', 'QUEUED']))).returning();
  if (changed.length === 0) return;
  await db().update(t.entitlements).set({ status: 'FAILED' }).where(and(eq(t.entitlements.id, changed[0]!.entitlementId), inArray(t.entitlements.status, ['READY', 'IN_PROGRESS'])));
  await audit('system', 'job.failed_final', jobId, { error });
  await db().insert(t.outboxEvents).values({ topic: 'admin.alert', dedupeKey: `alert:job:${jobId}`, payload: { kind: 'job_failed_final', jobId, error } }).onConflictDoNothing();
}

/** 메일만 다시 보낸다(생성·PDF 는 건드리지 않는다). */
export async function resendResultEmail(entitlementId: string, n: number): Promise<void> {
  const [ent] = await db().select().from(t.entitlements).where(eq(t.entitlements.id, entitlementId));
  const [order] = await db().select().from(t.orders).where(eq(t.orders.id, ent!.orderId));
  if (!ACTIVE_ORDER_STATUSES.includes(order!.status) || ent!.status !== 'FULFILLED') throw new Error('재발송할 수 없는 상태입니다.');
  const [res] = await db().select().from(t.results).where(eq(t.results.entitlementId, entitlementId));
  const link = await issueResultAccessToken(order!.id, order!.email);
  const isName = ent!.serviceCode === 'kname';
  await sendEmail({
    orderId: order!.id, to: order!.email, template: isName ? 'result_ready' : 'result_ready_generic', locale: order!.locale, dedupeKey: `result_ready:${entitlementId}:resend:${n}`,
    vars: { orderNo: order!.publicNo, name: isName ? (res!.data as KNameReport).names[0]!.fullHangul : '', service: translate(order!.locale, `services.${ent!.serviceCode === 'kpalm' ? 'kface' : ent!.serviceCode}.name`), link: `${env().APP_URL}/api/access/${link.token}`, expires: link.expiresAt.toISOString().slice(0, 10) },
  });
}
