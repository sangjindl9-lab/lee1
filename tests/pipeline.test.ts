import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { Store, rewriteAdClaims } from '../src/db.ts';
import {
  computeNextPipelineRun,
  computeNextRankRun,
  isIntervalDue,
  isRunDue,
  previousSlot,
} from '../src/scheduler.ts';
import { detectRankSignals, processPromoEvents, recordRankSignals, republishMissedEvents } from '../src/pipeline.ts';
import { hubPublish } from '../src/seohub.ts';
import { kstTimeToUtc } from '../src/util.ts';
import type { RankCheckOutcome } from '../src/service.ts';

let store: Store;
let tempDir: string;

function freshStore(): Store {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eum-promo-pipeline-'));
  const config = loadConfig({ dataDir: dir, seedDemoData: false, enableScheduler: false, adminPassword: null });
  return new Store(config);
}

function seedApp(s: Store, packageId = 'kr.eumsoft.test', term = '테스트 키워드') {
  const app = s.upsertApp(packageId, '이음 테스트', null);
  s.saveAppSnapshot(app.id, {
    title: '이음 테스트 - 문서 도구',
    developer: '이음소프트웨어',
    genre: '생산성',
    score: 4.2,
    ratings: 12,
    reviews: 3,
    installs: '100+',
    min_installs: 100,
    max_installs: 500,
    updated_ts: 1765000000000,
    version: '1.0.0',
    summary: '테스트용 문서 도구입니다.',
    description: '테스트용 문서 도구입니다.\n• 문서 열기\n• 문서 저장',
    icon: null,
    price_text: '무료',
    extra_json: null,
  });
  const keyword = s.addKeyword(app.id, term);
  return { app, keyword };
}

/** 어제·오늘 두 번의 순위 스냅샷을 직접 넣습니다. */
function insertRank(s: Store, appId: number, keywordId: number, date: string, rank: number | null) {
  s.db
    .prepare(
      `INSERT INTO rank_snapshots (app_id, keyword_id, captured_at, captured_date, rank, scanned, status, error, competitors_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL)`,
    )
    .run(appId, keywordId, `${date}T01:00:00.000Z`, date, rank, 30, rank ? 'ranked' : 'outside');
}

before(() => {
  store = freshStore();
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eum-promo-pipeline-api-'));
});

after(() => {
  store.close();
  fs.rmSync(fs.mkdtempSync(path.join(os.tmpdir(), 'now-')), { recursive: true, force: true });
  void tempDir;
});

describe('09:00 자동 순위 점검이 실제로 실행되는지 판정', () => {
  test('예정 시각이 지났고 실행 기록이 없으면 실행 대상', () => {
    const s = freshStore();
    const from = new Date('2026-12-07T01:00:00Z'); // KST 10:00
    assert.equal(isRunDue(s, 'rank_check', '09:00', from), true);
    s.close();
  });

  test('예정 시각 전이면 실행하지 않는다', () => {
    const s = freshStore();
    const from = new Date('2026-12-06T23:00:00Z'); // KST 12-07 08:00
    assert.equal(isRunDue(s, 'rank_check', '09:00', from), false);
    s.close();
  });

  test('오늘 이미 실행했으면 다시 실행하지 않는다 (중복 방지)', () => {
    const s = freshStore();
    s.db
      .prepare("INSERT INTO job_runs (kind, started_at, status) VALUES ('rank_check', ?, 'success')")
      .run('2026-12-07T00:00:10.000Z'); // KST 12-07 09:00:10
    const from = new Date('2026-12-07T03:00:00Z'); // KST 12:00
    assert.equal(isRunDue(s, 'rank_check', '09:00', from), false);
    // 다음 날이 되면 다시 실행 대상
    assert.equal(isRunDue(s, 'rank_check', '09:00', new Date('2026-12-08T00:30:00Z')), true);
    s.close();
  });

  test('어제 실행했으면 오늘은 다시 실행한다', () => {
    const s = freshStore();
    s.db
      .prepare("INSERT INTO job_runs (kind, started_at, status) VALUES ('rank_check', ?, 'success')")
      .run(new Date('2026-12-06T00:00:05Z').toISOString());
    assert.equal(isRunDue(s, 'rank_check', '09:00', new Date('2026-12-07T00:00:05Z')), true);
    s.close();
  });

  test('수동 점검(rank_check_manual)은 예정 점검을 막지 않는다', () => {
    const s = freshStore();
    const job = s.startJob('rank_check_manual', {});
    s.finishJob(job, 'success', 'ok');
    assert.equal(isRunDue(s, 'rank_check', '09:00', new Date('2026-12-07T03:00:00Z')), true);
    s.close();
  });

  test('computeNextRankRun 은 실행할 때가 됐으면 지금을 돌려준다', () => {
    const s = freshStore();
    s.setSetting('rank_schedule_enabled', 'true');
    s.setSetting('rank_schedule_time', '09:00');
    const from = new Date('2026-12-07T01:00:00Z');
    assert.equal(computeNextRankRun(s, from)?.toISOString(), from.toISOString());
    s.close();
  });

  test('주간 주기는 해당 요일에만 실행한다', () => {
    const s = freshStore();
    // 2026-12-07 은 월요일(KST). 수요일에는 주간(월) 작업을 실행하지 않는다.
    const wed = new Date('2026-12-09T03:00:00Z'); // KST 수 12:00
    assert.equal(isRunDue(s, 'content_generation', '10:00', wed, 1), false);
    const mon = new Date('2026-12-07T03:00:00Z'); // KST 월 12:00
    assert.equal(isRunDue(s, 'content_generation', '10:00', mon, 1), true);
    const monEarly = new Date('2026-12-07T00:00:00Z'); // KST 월 09:00
    assert.equal(isRunDue(s, 'content_generation', '10:00', monEarly, 1), false);
    s.close();
    assert.equal(previousSlot('10:00', mon, 1).toISOString(), '2026-12-07T01:00:00.000Z');
  });
});

describe('자동 감지 주기', () => {
  test('마지막 실행이 없거나 주기가 지나면 실행', () => {
    const s = freshStore();
    assert.equal(isIntervalDue(s, 'auto_pipeline', 6, new Date()), true);
    const job = s.startJob('auto_pipeline', {});
    s.finishJob(job, 'success', 'ok');
    assert.equal(isIntervalDue(s, 'auto_pipeline', 6, new Date()), false);
    assert.equal(isIntervalDue(s, 'auto_pipeline', 6, new Date(Date.now() + 7 * 3_600_000)), true);
    s.close();
  });

  test('파이프라인이 꺼져 있으면 다음 실행 시각이 없다', () => {
    const s = freshStore();
    s.setSetting('auto_pipeline_enabled', 'false');
    assert.equal(computeNextPipelineRun(s), null);
    s.setSetting('auto_pipeline_enabled', 'true');
    assert.ok(computeNextPipelineRun(s));
    s.close();
  });
});

describe('순위 변동 신호', () => {
  test('급락·30위권 이탈·신규 기회를 구분한다', () => {
    const s = freshStore();
    const a = seedApp(s, 'kr.eumsoft.sig1', '도면 뷰어');
    insertRank(s, a.app.id, a.keyword.id, '2026-12-05', 8);
    insertRank(s, a.app.id, a.keyword.id, '2026-12-06', 12); // 4계단 하락
    const b = seedApp(s, 'kr.eumsoft.sig2', '압축 풀기');
    insertRank(s, b.app.id, b.keyword.id, '2026-12-05', 21);
    insertRank(s, b.app.id, b.keyword.id, '2026-12-06', null); // 30위권 이탈
    const c = seedApp(s, 'kr.eumsoft.sig3', '한글 뷰어');
    insertRank(s, c.app.id, c.keyword.id, '2026-12-05', null);
    insertRank(s, c.app.id, c.keyword.id, '2026-12-06', 14); // 신규 진입
    const d = seedApp(s, 'kr.eumsoft.sig4', '안정 키워드');
    insertRank(s, d.app.id, d.keyword.id, '2026-12-05', 5);
    insertRank(s, d.app.id, d.keyword.id, '2026-12-06', 6); // 1계단 — 신호 없음

    const outcomes: RankCheckOutcome[] = [
      { appId: a.app.id, packageId: a.app.package_id, checkedAt: '', items: [{ keywordId: a.keyword.id, term: '도면 뷰어', rank: 12, status: 'ranked', scanned: 30, competitors: [] }], errors: [] },
      { appId: b.app.id, packageId: b.app.package_id, checkedAt: '', items: [{ keywordId: b.keyword.id, term: '압축 풀기', rank: null, status: 'outside', scanned: 30, competitors: [] }], errors: [] },
      { appId: c.app.id, packageId: c.app.package_id, checkedAt: '', items: [{ keywordId: c.keyword.id, term: '한글 뷰어', rank: 14, status: 'ranked', scanned: 30, competitors: [] }], errors: [] },
      { appId: d.app.id, packageId: d.app.package_id, checkedAt: '', items: [{ keywordId: d.keyword.id, term: '안정 키워드', rank: 6, status: 'ranked', scanned: 30, competitors: [] }], errors: [] },
    ];
    const signals = detectRankSignals(s, outcomes);
    const kinds = signals.map((sig) => `${sig.keyword}:${sig.kind}`).sort();
    assert.deepEqual(kinds, ['도면 뷰어:rank_drop', '압축 풀기:rank_out', '한글 뷰어:rank_opportunity']);

    const created = recordRankSignals(s, signals);
    assert.equal(created.length, 3);
    // 같은 날 다시 돌려도 중복 생성되지 않는다
    assert.equal(recordRankSignals(s, signals).length, 0);
    s.close();
  });
});

describe('홍보 이벤트 처리', () => {
  test('허브가 꺼져 있어도 초안을 만들고 이벤트를 완료로 표시한다', async () => {
    const s = freshStore();
    s.setSetting('hub_api_token', '');
    const a = seedApp(s, 'kr.eumsoft.asset', '문서 작성');
    const event = s.insertPromoEvent({
      appId: a.app.id,
      kind: 'app_update',
      keyword: '문서 작성',
      signature: 'app_update:kr.eumsoft.asset:1.0.1',
      title: '이음 테스트 업데이트 v1.0.1',
      detail: { version: '1.0.1' },
    });
    assert.ok(event);
    const result = await processPromoEvents(s, s.config);
    assert.equal(result.processed, 1);
    assert.equal(result.drafts, 1);
    assert.equal(result.shorts, 1, '신규·업데이트는 쇼츠 대본도 만든다');
    const after = s.getPromoEvent(event!.id)!;
    assert.equal(after.status, 'done');
    assert.equal(after.hub_status, 'off');
    assert.ok(after.draft_id);
    assert.ok(after.short_id);
    const short = s.getShort(after.short_id!);
    assert.equal(short?.status, 'script');
    assert.ok(JSON.parse(short!.script_json).scenes.length >= 5);
    s.close();
  });

  test('순위 급락은 ASO 개선안을 함께 만든다', async () => {
    const s = freshStore();
    const a = seedApp(s, 'kr.eumsoft.aso', '도면 뷰어');
    const event = s.insertPromoEvent({
      appId: a.app.id,
      kind: 'rank_drop',
      keyword: '도면 뷰어',
      signature: 'rank_drop:kr.eumsoft.aso:1',
      title: "이음 테스트 · '도면 뷰어' 8위 → 12위",
      detail: {},
    });
    await processPromoEvents(s, s.config);
    const after = s.getPromoEvent(event!.id)!;
    assert.ok(after.aso_plan_id);
    const plan = s.latestAsoPlan(a.app.id);
    assert.ok(plan);
    assert.ok(Array.from(plan!.title).length <= 30);
    assert.ok(Array.from(plan!.summary).length <= 80);
    s.close();
  });

  test('연동을 나중에 켰을 때 밀린 이벤트를 다시 발행 대상으로 잡는다', async () => {
    const s = freshStore();
    const a = seedApp(s, 'kr.eumsoft.missed', '문서 작성');
    const event = s.insertPromoEvent({
      appId: a.app.id,
      kind: 'app_update',
      keyword: '문서 작성',
      signature: 'app_update:kr.eumsoft.missed:1.0.2',
      title: '밀린 발행 테스트',
      detail: {},
    });
    await processPromoEvents(s, s.config); // 허브 꺼짐 → hub_status off
    assert.equal(s.getPromoEvent(event!.id)!.hub_status, 'off');
    assert.equal(s.countPromoEventsNeedingPublish(), 1);
    assert.equal(s.promoEventsNeedingPublish(5).length, 1);
    // 허브가 꺼져 있으면 재발행 함수는 아무 것도 하지 않는다
    const result = await republishMissedEvents(s, { limit: 3 });
    assert.equal(result.attempted, 0);
    s.close();
  });

  test('허브 토큰이 없으면 발행을 시도하지 않는다', async () => {
    const s = freshStore();
    s.setSetting('hub_api_token', '');
    const result = await hubPublish(s, { appName: '이음 테스트', storeUrl: 'https://play.google.com/store/apps/details?id=kr.eumsoft.test', keyword: '테스트' });
    assert.equal(result.ok, false);
    assert.equal(result.reason, 'disabled');
    s.close();
  });
});

describe('부정확한 광고 문구 정리', () => {
  test('“광고 없는” 문구를 중립 표현으로 바꾼다', () => {
    assert.equal(rewriteAdClaims('광고·권한 없는 압축 풀기 앱.'), '권한 부담 없는 압축 풀기 앱.');
    assert.equal(rewriteAdClaims('· 광고 없이 무료'), '· 무료로 사용');
    assert.equal(rewriteAdClaims('- 광고·회원가입 없는 앱을 찾는 분'), '- 회원가입 없이 바로 쓰는 앱을 찾는 분');
  });

  test('배너 광고가 있는 앱의 기존 ASO 개편안·초안을 고친다', () => {
    const s = freshStore();
    const a = seedApp(s, 'kr.eumsoft.zip', '압축 풀기');
    const plan = s.saveAsoPlan({
      appId: a.app.id,
      title: '이음ZIP - 압축 풀기 ZIP·RAR·7Z 해제',
      summary: '광고·권한 없는 압축 풀기 앱. ZIP·RAR·7Z 해제.',
      descriptionHead: '광고와 불필요한 권한 요청이 없고 파일은 기기 안에서만 처리합니다.',
      keywords: ['압축 풀기'],
      rationale: '"광고·권한 없음"을 차별점으로 배치.',
    });
    const draft = s.saveDraft({
      appId: a.app.id,
      channel: 'community',
      title: '직접 만든 앱',
      bodyMd: '- 광고·회원가입 없는 앱을 찾는 분\n- 광고 없이 무료',
      bodyHtml: '<p>- 광고·회원가입 없는 앱을 찾는 분</p>',
      hashtags: '',
      ctaUrl: '',
      keywords: ['압축 풀기'],
      generator: 'template',
    });
    const cleaned = s.cleanInaccurateAdClaims(['kr.eumsoft.zip'], true);
    assert.equal(cleaned.plans, 1);
    assert.equal(cleaned.drafts, 1);
    const freshPlan = s.db.prepare('SELECT * FROM aso_plans WHERE id = ?').get(plan.id) as { summary: string; rationale: string };
    assert.ok(!freshPlan.summary.includes('광고'), freshPlan.summary);
    assert.ok(!freshPlan.rationale.includes('광고'),
      freshPlan.rationale);
    const freshDraft = s.getDraft(draft.id)!;
    assert.ok(!freshDraft.body_md.includes('광고'), freshDraft.body_md);
    assert.ok(freshDraft.body_html.includes('회원가입 없이'));
    // 두 번째 호출은 이미 처리됨으로 표시되어 아무 것도 바꾸지 않는다
    const again = s.cleanInaccurateAdClaims(['kr.eumsoft.zip']);
    assert.deepEqual(again, { plans: 0, drafts: 0 });
    s.close();
  });
});
