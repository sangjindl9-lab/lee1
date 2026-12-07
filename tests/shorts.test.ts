import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { after, before, describe, test } from 'node:test';
import { loadConfig } from '../src/config.ts';
import { DatabaseSync } from 'node:sqlite';
import { Store } from '../src/db.ts';
import { createServer, type CreatedServer } from '../src/server.ts';
import { buildAss, sceneOverlay } from '../src/shorts/ass.ts';
import { generateBgmWav } from '../src/shorts/bgm.ts';
import { findBinary, probe, resolveMedia, run } from '../src/shorts/ffmpeg.ts';
import { extractJson, generateScriptWithAi } from '../src/shorts/llm.ts';
import { renderBackground, THEMES } from '../src/shorts/png.ts';
import { providerSettingsView, resolveProviders, writeProviderKey } from '../src/shorts/providers.ts';
import { buildShortScript, buildTopicScript, normalizeScript } from '../src/shorts/script.ts';
import { fetchSceneMedia, searchPexelsVideos, searchPixabayPhotos, searchStock } from '../src/shorts/stock.ts';
import { buildShort } from '../src/shorts/render.ts';

function tempStore(): { store: Store; dir: string; config: ReturnType<typeof loadConfig> } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eum-shorts-'));
  const config = loadConfig({ dataDir: dir, adminPassword: null, enableScheduler: false });
  return { store: new Store(config), dir, config };
}

describe('쇼츠 대본 생성', () => {
  test('이음뷰어: 5씬 · 훅/문제/해결/근거/CTA 구조', () => {
    const { store, dir } = tempStore();
    const app = store.getAppByPackage('kr.eumsoft.viewer')!;
    const script = buildShortScript({
      app,
      snapshot: store.latestAppSnapshot(app.id),
      keywords: store.listKeywords(app.id, true).map((k) => k.term),
      mood: 'bright',
      seed: 'kr.eumsoft.viewer-test',
    });
    assert.equal(script.scenes.length, 5);
    assert.deepEqual(
      script.scenes.map((s) => s.role),
      ['hook', 'problem', 'solution', 'proof', 'cta'],
    );
    assert.equal(script.appName, '이음뷰어');
    assert.match(script.scenes[0].headline, /도면|DWG/);
    assert.ok(script.scenes[2].bullets.length >= 3);
    assert.ok(script.scenes[3].stats.length === 3);
    assert.ok([...script.title].length <= 100);
    assert.match(script.title, /#Shorts/);
    assert.ok(script.hashtags.includes('#Shorts'));
    assert.match(script.description, /play\.google\.com/);
    assert.ok(script.scenes.every((scene) => scene.narration.length >= 5));
    assert.ok(script.scenes.every((scene) => scene.media.en.length >= 3), '씬마다 스톡 검색어가 있어야 합니다.');
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('앱마다 이름·키워드가 대본에 반영된다', () => {
    const { store, dir } = tempStore();
    for (const [pkg, expected] of [
      ['kr.eumsoft.zip', '이음ZIP'],
      ['kr.eumsoft.docs', '이음과 문서'],
    ] as const) {
      const app = store.getAppByPackage(pkg)!;
      const script = buildShortScript({
        app,
        snapshot: null,
        keywords: store.listKeywords(app.id, true).map((k) => k.term),
        mood: 'focus',
        seed: pkg,
      });
      assert.equal(script.appName, expected);
      assert.ok(script.title.includes(expected));
      assert.match(script.hashtags.join(' '), /#Shorts/);
    }
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('자유 주제 대본 (키 없이)', () => {
  test('주제 → 6씬 · 훅/문제/핵심/정리/CTA + 영문·한글 검색어', () => {
    const script = buildTopicScript({ topic: '중고차 구매 체크리스트', mood: 'bright', seed: 'topic-test' });
    assert.equal(script.scenes.length, 6);
    assert.deepEqual(
      script.scenes.map((s) => s.role),
      ['hook', 'problem', 'solution', 'insight', 'proof', 'cta'],
    );
    assert.equal(script.topic, '중고차 구매 체크리스트');
    assert.match(script.scenes[0].headline, /중고차/);
    assert.ok(script.scenes.every((scene) => scene.narration.length >= 6), '모든 씬에 내레이션이 있어야 합니다.');
    assert.ok(script.scenes.every((scene) => /[a-z]/.test(scene.media.en)), '영문 검색어가 있어야 합니다.');
    assert.ok(script.scenes.every((scene) => scene.media.ko.length >= 2));
    assert.match(script.title, /#Shorts/);
    assert.ok(script.hashtags.length >= 2);
    assert.ok(script.description.length > 10);
    // 주제 군집에 맞는 실사 검색어가 잡히는지 (중고차 → car)
    assert.match(script.scenes.map((s) => s.media.en).join(' '), /car|vehicle|driving/i);
  });

  test('씬 수 5·7 조절과 주제가 길어도 대본이 깨지지 않는다', () => {
    const five = buildTopicScript({ topic: '가을에 가기 좋은 국내 여행지 세 곳을 정리해 봅니다', mood: 'focus', sceneCount: 5 });
    const seven = buildTopicScript({ topic: '홈카페 라떼', mood: 'impact', sceneCount: 7 });
    assert.equal(five.scenes.length, 5);
    assert.equal(seven.scenes.length, 7);
    assert.deepEqual(
      seven.scenes.map((s) => s.role),
      ['hook', 'problem', 'solution', 'insight', 'insight', 'proof', 'cta'],
    );
    assert.ok([...five.scenes[0].headline].length <= 40);
    assert.ok(seven.scenes.every((scene, i) => scene.index === i + 1));
    assert.match(seven.scenes.map((s) => s.media.en).join(' '), /coffee|cafe|latte|barista/i);
  });

  test('AI 응답 정규화: 역할·검색어·길이를 안전하게 다듬는다', () => {
    const raw = {
      title: '중고차 살 때 꼭 보세요',
      description: '설명',
      hashtags: ['중고차', '#자동차'],
      scenes: [
        { role: 'hook', kicker: '중고차', headline: '중고차, 이거 모르면 손해', narration: '중고차 살 때 이건 꼭 보세요.', media: { en: 'used car inspection', ko: '중고차 점검' } },
        { role: 'body', headline: '첫 번째는 타이어입니다', narration: '', media: {} },
        { role: 'solution', headline: '두 번째는 서류', bullets: ['등록증', '보험'], narration: '서류도 꼭 보세요.' },
        { role: 'cta', headline: '저장해 두세요', badge: '저장', narration: '저장해 두세요.' },
      ],
    };
    const script = normalizeScript(raw, { mood: 'bright', topic: '중고차', sceneCount: 4 }, 'openai');
    assert.ok(script);
    assert.equal(script!.generator, 'openai');
    assert.equal(script!.scenes[0].role, 'hook');
    assert.equal(script!.scenes[script!.scenes.length - 1].role, 'cta');
    assert.equal(script!.scenes[1].media.en.startsWith('used car') || script!.scenes[1].media.en.length > 3, true);
    assert.ok(script!.scenes[1].narration.length > 0, '비어 있는 내레이션은 대체 문장으로 채웁니다.');
    assert.ok(script!.hashtags.includes('#Shorts'));
    assert.ok(script!.hashtags.includes('#중고차'));
    assert.equal(normalizeScript({ scenes: [] }, { mood: 'bright' }, 'openai'), null);
    assert.equal(normalizeScript(null, { mood: 'bright' }, 'openai'), null);
  });
});

describe('쇼츠 자산 생성', () => {
  test('프로시저럴 BGM: RIFF/WAVE 44.1kHz 스테레오, 무음 아님', () => {
    for (const mood of ['bright', 'focus', 'impact'] as const) {
      const bgm = generateBgmWav(mood, 6, 'test');
      assert.equal(bgm.buffer.subarray(0, 4).toString('ascii'), 'RIFF');
      assert.equal(bgm.buffer.subarray(8, 12).toString('ascii'), 'WAVE');
      assert.equal(bgm.sampleRate, 44_100);
      assert.equal(bgm.buffer.readUInt32LE(24), 44_100);
      assert.equal(bgm.buffer.readUInt16LE(22), 2);
      assert.equal(bgm.buffer.length, 44 + Math.round(6 * 44_100) * 4);
      assert.ok(bgm.rms > 0.02, `${mood} BGM RMS 너무 낮음: ${bgm.rms}`);
      assert.ok(bgm.peak <= 1);
    }
  });

  test('씬 배경 PNG: 540×960 RGBA PNG', () => {
    const png = renderBackground(THEMES.bright, 0, 7);
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.equal(png.readUInt32BE(16), 540);
    assert.equal(png.readUInt32BE(20), 960);
    assert.ok(png.length > 10_000);
  });

  test('ASS 자막: 6개 씬 텍스트 + 오버레이 좌표', () => {
    const script = buildTopicScript({ topic: '가을 국내 여행지', mood: 'bright', seed: 'ass' });
    const timeline = script.scenes.map((_, i) => ({ index: i + 1, start: i * 4, duration: 4 }));
    const { content, overlays } = buildAss({
      script,
      theme: THEMES.bright,
      timeline,
      hasIcon: true,
      hasShot: true,
      fontFamily: 'Noto Sans CJK KR',
    });
    assert.match(content, /\[V4\+ Styles\]/);
    assert.match(content, /PlayResX: 1080/);
    assert.match(content, /PlayResY: 1920/);
    const dialogues = content.split('\n').filter((line) => line.startsWith('Dialogue:'));
    assert.ok(dialogues.length >= 15, `Dialogue 이벤트가 ${dialogues.length}개뿐입니다.`);
    assert.ok(dialogues.some((line) => line.includes('여행')));
    assert.ok(dialogues.some((line) => line.includes('저장')));
    assert.equal(overlays.length, 6);
    assert.equal(overlays[0].icon, null, '훅 씬은 전체 화면 타이포로 그립니다.');
    assert.ok(overlays[4].shot || overlays[4].icon === null);
    assert.equal(sceneOverlay('problem', true, true).icon, null);
    assert.ok(sceneOverlay('cta', true, true).icon);
  });
});

describe('DB 마이그레이션', () => {
  test('예전 shorts 테이블(app_id NOT NULL)을 주제 모드로 자동 마이그레이션한다', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eum-migrate-'));
    const dbFile = path.join(dir, 'eum-promo.db');
    const legacy = new DatabaseSync(dbFile);
    legacy.exec(`
      CREATE TABLE apps (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        package_id TEXT NOT NULL UNIQUE,
        label TEXT,
        store_url TEXT NOT NULL,
        notes TEXT,
        active INTEGER NOT NULL DEFAULT 1,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE shorts (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        app_id INTEGER NOT NULL REFERENCES apps(id) ON DELETE CASCADE,
        status TEXT NOT NULL DEFAULT 'queued',
        stage TEXT NOT NULL DEFAULT 'script',
        progress INTEGER NOT NULL DEFAULT 0,
        engine TEXT NOT NULL DEFAULT 'builtin',
        video_provider TEXT NOT NULL DEFAULT 'builtin',
        tts_provider TEXT NOT NULL DEFAULT 'builtin',
        mood TEXT NOT NULL DEFAULT 'bright',
        title TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        hashtags TEXT NOT NULL DEFAULT '',
        script_json TEXT NOT NULL DEFAULT '{}',
        file_path TEXT,
        file_bytes INTEGER,
        duration_sec REAL,
        width INTEGER,
        height INTEGER,
        fps INTEGER,
        warnings_json TEXT NOT NULL DEFAULT '[]',
        error TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        finished_at TEXT
      );
      CREATE INDEX idx_shorts_created ON shorts (created_at DESC);
      INSERT INTO apps (package_id, label, store_url, created_at, updated_at) VALUES ('kr.eumsoft.viewer', '이음뷰어', 'https://play.google.com/store/apps/details?id=kr.eumsoft.viewer', '2026-01-01', '2026-01-01');
      INSERT INTO shorts (app_id, status, stage, progress, engine, video_provider, tts_provider, mood, title, created_at, updated_at) VALUES (1, 'done', 'done', 100, '내장', 'builtin', 'builtin', 'bright', '기존 영상', '2026-01-01', '2026-01-01');
    `);
    legacy.close();

    const config = loadConfig({ dataDir: dir, adminPassword: null, enableScheduler: false, seedDemoData: false });
    const store = new Store(config);
    const rows = store.listShorts(10);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].title, '기존 영상');
    assert.equal(rows[0].app_id, 1);
    assert.equal(rows[0].topic, null);
    const created = store.createShort({ appId: null, topic: '가을 여행지', mood: 'bright', engine: '내장', videoProvider: 'auto', ttsProvider: 'builtin' });
    assert.equal(created.app_id, null);
    assert.equal(created.topic, '가을 여행지');
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('쇼츠 프로바이더 설정', () => {
  test('기본값: 내장 대본 + 스톡 자동 + 무료 TTS (키 없이 동작)', () => {
    const { store, dir, config } = tempStore();
    const resolved = resolveProviders(store, config);
    assert.equal(resolved.script.id, 'template');
    assert.equal(resolved.script.ready, true);
    assert.equal(resolved.video.id, 'auto');
    assert.equal(resolved.video.ready, true);
    assert.equal(resolved.video.kind, 'stock');
    assert.equal(resolved.tts.id, 'builtin');
    assert.equal(resolved.tts.ready, true);
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('프로바이더별 키 저장·마스킹·전환 (Higgsfield / ElevenLabs / Pexels)', () => {
    const { store, dir, config } = tempStore();
    store.setSetting('shorts_video_provider', 'higgsfield');
    store.setSetting('shorts_video_api_key', 'key-id:secret-value-123456');
    store.setSetting('shorts_tts_provider', 'elevenlabs');
    store.setSetting('shorts_tts_api_key', 'xi-secret-key-abcdef');
    writeProviderKey(store, 'video', 'pexels', 'pexels-secret-987654');
    writeProviderKey(store, 'script', 'anthropic', 'sk-ant-secret-000111');

    const resolved = resolveProviders(store, config);
    assert.equal(resolved.video.id, 'higgsfield');
    assert.equal(resolved.video.ready, true);
    assert.equal(resolved.tts.id, 'elevenlabs');
    assert.equal(resolved.tts.ready, true);
    assert.equal(resolved.script.id, 'template');

    store.setSetting('shorts_video_provider', 'pexels');
    store.setSetting('shorts_script_provider', 'anthropic');
    const again = resolveProviders(store, config);
    assert.equal(again.video.id, 'pexels');
    assert.equal(again.video.apiKey, 'pexels-secret-987654', '프로바이더를 바꾸면 그 프로바이더의 키를 씁니다.');
    assert.equal(again.script.id, 'anthropic');
    assert.equal(again.script.apiKey, 'sk-ant-secret-000111');
    assert.equal(again.script.ready, true);

    const view = providerSettingsView(store, config) as Record<string, any>;
    assert.equal(view.shorts_video_key_set, true);
    assert.match(String(view.shorts_video_api_key), /••••/);
    assert.ok(!String(view.shorts_video_api_key).includes('987654'));
    assert.equal((view.resolved as any).video.id, 'pexels');
    assert.deepEqual(Object.keys(view.keyStates.video).length >= 10, true);
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });
});

describe('대본 AI 어댑터 (로컬 스텁)', () => {
  const sampleScript = {
    title: '중고차, 이 세 가지만 보세요',
    description: '중고차 구매 전 체크리스트',
    hashtags: ['중고차', '자동차'],
    scenes: [
      { role: 'hook', kicker: '중고차', headline: '중고차,\n이거 모르면 손해', sub: '3분 정리', narration: '중고차 살 때 이건 꼭 보세요.', media: { en: 'used car lot', ko: '중고차 매장' } },
      { role: 'problem', headline: '가격만 보고\n덜컥 사면', narration: '가격만 보고 사면 후회합니다.', media: { en: 'car keys hand', ko: '차 키' } },
      { role: 'solution', headline: '타이어부터\n확인하세요', bullets: ['타이어 마모', '주행거리', '사고 이력'], narration: '타이어와 사고 이력을 보세요.', media: { en: 'tire check garage', ko: '타이어 점검' } },
      { role: 'cta', headline: '저장해 두세요', badge: '저장', narration: '저장해 두세요.', media: { en: 'notebook checklist', ko: '체크리스트' } },
    ],
  };

  test('Anthropic · OpenAI · Gemini 응답을 모두 JSON 으로 읽는다', async () => {
    const server = http.createServer((req, res) => {
      const url = req.url ?? '';
      if (url === '/v1/messages') {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ content: [{ type: 'text', text: JSON.stringify(sampleScript) }] }));
        return;
      }
      if (url === '/v1/chat/completions') {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ choices: [{ message: { content: '```json\n' + JSON.stringify(sampleScript) + '\n```' } }] }));
        return;
      }
      if (url.startsWith('/v1beta/models/')) {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(sampleScript) }] } }] }));
        return;
      }
      res.statusCode = 404;
      res.end('{}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const port = (server.address() as { port: number }).port;
    const base = `http://127.0.0.1:${port}`;
    try {
      for (const provider of ['anthropic', 'openai', 'gemini'] as const) {
        const outcome = await generateScriptWithAi(
          { topic: '중고차', appName: null, category: null, keywords: [], mood: 'bright', sceneCount: 5 },
          {
            provider,
            apiKey: 'test-key-1234',
            model: provider === 'gemini' ? 'gemini-2.0-flash' : provider === 'openai' ? 'gpt-4o-mini' : 'claude-sonnet-4-5',
            timeoutMs: 8000,
            baseUrls: { anthropic: base, openai: base, gemini: base },
          },
        );
        assert.equal(outcome.ok, true, `${provider} 실패: ${outcome.error ?? ''}`);
        const script = normalizeScript(outcome.raw, { mood: 'bright', topic: '중고차', sceneCount: 5 }, provider);
        assert.ok(script);
        assert.equal(script!.generator, provider);
        assert.equal(script!.scenes[0].role, 'hook');
        assert.match(script!.scenes.map((s) => s.media.en).join(' '), /car|tire/i);
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  test('키가 없거나 오류면 실패를 돌려주고 예외를 던지지 않는다', async () => {
    const noKey = await generateScriptWithAi(
      { topic: 'x', appName: null, category: null, keywords: [], mood: 'bright', sceneCount: 5 },
      { provider: 'openai', apiKey: '', model: 'gpt-4o-mini' },
    );
    assert.equal(noKey.ok, false);
    assert.match(String(noKey.error), /키/);
    const template = await generateScriptWithAi(
      { topic: 'x', appName: null, category: null, keywords: [], mood: 'bright', sceneCount: 5 },
      { provider: 'template', apiKey: '', model: '' },
    );
    assert.equal(template.ok, false);
    assert.deepEqual(extractJson('설명\n```json\n{"a":1}\n```'), { a: 1 });
    assert.deepEqual(extractJson('prefix {"a":1} suffix'), { a: 1 });
  });
});

const ffmpegAvailable = Boolean(findBinary('ffmpeg') && findBinary('ffprobe'));

describe('무료 스톡 어댑터 (로컬 스텁)', { skip: ffmpegAvailable ? false : 'ffmpeg 없음' }, () => {
  let server: Server;
  let base = '';
  let dir = '';
  let clipBytes = 0;

  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eum-stock-'));
    const media = await resolveMedia({}, dir);
    const clip = path.join(dir, 'clip.mp4');
    const madeClip = await run(media.ffmpeg!, [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'lavfi',
      '-i',
      'color=c=0x1b2a4a:s=540x960:d=3',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      clip,
    ], { timeoutMs: 60_000 });
    assert.equal(madeClip.code, 0, madeClip.stderr.slice(-300));
    clipBytes = fs.statSync(clip).size;
    const photo = path.join(dir, 'photo.jpg');
    const madePhoto = await run(media.ffmpeg!, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x2b6a4a:s=1080x1920', '-frames:v', '1', photo], {
      timeoutMs: 30_000,
    });
    assert.equal(madePhoto.code, 0, madePhoto.stderr.slice(-300));

    server = http.createServer((req, res) => {
      const url = req.url ?? '';
      if (url.startsWith('/videos/search')) {
        if (!req.headers.authorization) {
          res.statusCode = 401;
          res.end('{"error":"no key"}');
          return;
        }
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            videos: [
              {
                id: 101,
                width: 1080,
                height: 1920,
                duration: 8,
                url: 'https://www.pexels.com/video/101',
                user: { name: '테스터' },
                video_files: [{ link: `${base}/media/clip.mp4`, width: 1080, height: 1920, file_type: 'video/mp4' }],
              },
            ],
          }),
        );
        return;
      }
      if (url.startsWith('/v1/search')) {
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            photos: [{ id: 202, width: 1080, height: 1920, photographer: '포토', url: 'https://pexels.com/p/202', src: { portrait: `${base}/media/photo.jpg` } }],
          }),
        );
        return;
      }
      if (url.startsWith('/videos/')) {
        res.setHeader('Content-Type', 'application/json');
        res.end('{"hits":[]}');
        return;
      }
      if (url.startsWith('/?')) {
        res.setHeader('Content-Type', 'application/json');
        res.end(
          JSON.stringify({
            hits: [{ id: 303, largeImageURL: `${base}/media/photo.jpg`, imageWidth: 1080, imageHeight: 1920, user: '픽사', pageURL: 'https://pixabay.com/p/303' }],
          }),
        );
        return;
      }
      if (url === '/media/clip.mp4') {
        res.setHeader('Content-Type', 'video/mp4');
        res.end(fs.readFileSync(path.join(dir, 'clip.mp4')));
        return;
      }
      if (url === '/media/photo.jpg') {
        res.setHeader('Content-Type', 'image/jpeg');
        res.end(fs.readFileSync(path.join(dir, 'photo.jpg')));
        return;
      }
      res.statusCode = 404;
      res.end('{}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  });

  after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('Pexels 영상·Pixabay 사진 검색 결과를 읽는다', async () => {
    const videos = await searchPexelsVideos('used car', 'key-123', { baseUrl: base });
    assert.equal(videos.length, 1);
    assert.equal(videos[0].provider, 'pexels');
    assert.equal(videos[0].kind, 'video');
    assert.equal(videos[0].width, 1080);
    assert.match(videos[0].url, /\/media\/clip\.mp4$/);

    await assert.rejects(() => searchPexelsVideos('used car', '', { baseUrl: base }));
    const photos = await searchPixabayPhotos('checklist', 'key-123', { baseUrl: base });
    assert.equal(photos.length, 1);
    assert.equal(photos[0].kind, 'photo');
    assert.equal(photos[0].provider, 'pixabay');
  });

  test('auto 모드: Pexels 키가 없으면 Pixabay 로 넘어간다', async () => {
    const found = await searchStock({
      provider: 'auto',
      keys: { pexels: '', pixabay: 'pix-key' },
      query: { en: 'checklist', ko: '체크리스트' },
      baseUrls: { pexels: base, pixabay: base },
    });
    assert.equal(found.items.length, 1);
    assert.equal(found.items[0].provider, 'pixabay');
  });

  test('fetchSceneMedia: 세로 영상을 내려받아 캐시한다', async () => {
    const cache = path.join(dir, 'stock-cache');
    const first = await fetchSceneMedia({
      provider: 'pexels',
      keys: { pexels: 'key-123', pixabay: '' },
      query: { en: 'used car', ko: '중고차' },
      cacheDir: cache,
      sceneIndex: 0,
      baseUrls: { pexels: base },
    });
    assert.equal(first.ok, true, first.warning ?? '');
    assert.equal(first.kind, 'video');
    assert.ok(first.file && fs.statSync(first.file).size === clipBytes);
    assert.equal(first.provider, 'pexels');
    const second = await fetchSceneMedia({
      provider: 'pexels',
      keys: { pexels: 'key-123', pixabay: '' },
      query: { en: 'used car', ko: '중고차' },
      cacheDir: cache,
      sceneIndex: 0,
      baseUrls: { pexels: base },
    });
    assert.equal(second.file, first.file, '같은 결과는 캐시에서 재사용합니다.');
  });
});

describe('쇼츠 API', () => {
  let harness: { base: string; server: Server; created: CreatedServer; tempDir: string; appId: number };

  before(async () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eum-promo-shorts-'));
    const created = createServer({ dataDir: tempDir, seedDemoData: true, enableScheduler: false, adminPassword: null });
    const server = created.app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address() as { port: number };
    const app = created.store.getAppByPackage('kr.eumsoft.viewer')!;
    harness = { base: `http://127.0.0.1:${address.port}`, server, created, tempDir, appId: app.id };
  });

  after(async () => {
    await new Promise<void>((resolve) => harness.server.close(() => resolve()));
    await harness.created.close();
    fs.rmSync(harness.tempDir, { recursive: true, force: true });
  });

  const call = async (pathname: string, init: { method?: string; body?: unknown } = {}) => {
    const res = await fetch(`${harness.base}${pathname}`, {
      method: init.method ?? 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { status: res.status, data: data as any };
  };

  test('GET /api/shorts/providers — 대본·영상·TTS 카탈로그', async () => {
    const res = await call('/api/shorts/providers');
    assert.equal(res.status, 200);
    assert.ok(res.data.scriptProviders.some((p: any) => p.id === 'anthropic'));
    assert.ok(res.data.videoProviders.some((p: any) => p.id === 'pexels'));
    assert.ok(res.data.videoProviders.some((p: any) => p.id === 'fal'));
    assert.ok(res.data.videoProviders.some((p: any) => p.id === 'replicate'));
    assert.ok(res.data.ttsProviders.some((p: any) => p.id === 'google'));
    assert.ok(res.data.moods.some((m: any) => m.id === 'impact'));
    assert.equal(res.data.providers.resolved.video.id, 'auto');
    assert.equal(res.data.sceneCount, 6);
  });

  test('GET /api/shorts — 빈 목록', async () => {
    const res = await call('/api/shorts');
    assert.equal(res.status, 200);
    assert.deepEqual(res.data.shorts, []);
  });

  test('POST /api/shorts — 잘못된 앱/주제/분위기/프로바이더는 거부', async () => {
    const noTopic = await call('/api/shorts', { method: 'POST', body: {} });
    assert.equal(noTopic.status, 400);
    const missing = await call('/api/shorts', { method: 'POST', body: { appId: 9999 } });
    assert.equal(missing.status, 404);
    const badMood = await call('/api/shorts', { method: 'POST', body: { topic: '테스트', mood: 'loud' } });
    assert.equal(badMood.status, 400);
    const badProvider = await call('/api/shorts', {
      method: 'POST',
      body: { topic: '테스트', videoProvider: 'sora' },
    });
    assert.equal(badProvider.status, 400);
    const badScript = await call('/api/shorts', { method: 'POST', body: { topic: '테스트', script: { scenes: [] } } });
    assert.equal(badScript.status, 400);
  });

  test('POST /api/shorts/script — 주제만으로 6씬 대본', async () => {
    const res = await call('/api/shorts/script', { method: 'POST', body: { topic: '중고차 구매 체크리스트', sceneCount: 6 } });
    assert.equal(res.status, 200);
    assert.equal(res.data.script.topic, '중고차 구매 체크리스트');
    assert.equal(res.data.script.scenes.length, 6);
    assert.equal(res.data.provider, 'template');
    assert.ok(res.data.script.scenes.every((s: any) => s.media?.en));
    const app = await call('/api/shorts/script', { method: 'POST', body: { appId: harness.appId } });
    assert.equal(app.status, 200);
    assert.equal(app.data.script.appName, '이음뷰어');
    const missing = await call('/api/shorts/script', { method: 'POST', body: {} });
    assert.equal(missing.status, 400);
  });

  test('POST /api/shorts/script — 키 없는 AI 는 경고 후 내장 엔진', async () => {
    const res = await call('/api/shorts/script', {
      method: 'POST',
      body: { topic: '홈카페 라떼', scriptProvider: 'anthropic', sceneCount: 5 },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.provider, 'template');
    assert.equal(res.data.script.scenes.length, 5);
    assert.ok(res.data.warnings.length >= 1);
    assert.match(res.data.warnings.join(' '), /anthropic|키/i);
  });

  test('PUT /api/shorts/providers — 선택·키 저장(masking)·검증', async () => {
    const saved = await call('/api/shorts/providers', {
      method: 'PUT',
      body: {
        scriptProvider: 'openai',
        scriptModel: 'gpt-4o-mini',
        scriptKey: 'sk-test-secret-123456',
        videoProvider: 'pexels',
        videoKey: 'pexels-secret-abcdef',
        ttsProvider: 'elevenlabs',
        ttsKey: 'xi-secret-123456',
        ttsVoice: '21m00Tcm4TlvDq8ikWAM',
        sceneCount: 7,
      },
    });
    assert.equal(saved.status, 200);
    const view = await call('/api/settings');
    assert.equal(view.data.settings.shorts_script_provider, 'openai');
    assert.equal(view.data.settings.shorts_script_key_set, true);
    assert.match(view.data.settings.shorts_script_api_key, /••••/);
    assert.equal(view.data.settings.shorts_video_provider, 'pexels');
    assert.equal(view.data.settings.shorts_video_key_set, true);
    assert.equal(view.data.settings.shorts_tts_provider, 'elevenlabs');
    assert.equal(view.data.settings.shorts_scene_count, '7');

    const invalid = await call('/api/shorts/providers', { method: 'PUT', body: { videoProvider: 'sora' } });
    assert.equal(invalid.status, 400);
    const cleared = await call('/api/shorts/providers', {
      method: 'PUT',
      body: { videoProvider: 'pexels', clearKey: { kind: 'video', provider: 'pexels' } },
    });
    assert.equal(cleared.status, 200);
    const afterClear = await call('/api/settings');
    assert.equal(afterClear.data.settings.shorts_video_key_set, false);
  });

  test('POST /api/shorts/providers/test — 키가 없으면 실패를 알려준다', async () => {
    const noKey = await call('/api/shorts/providers/test', { method: 'POST', body: { kind: 'video', provider: 'pixabay' } });
    assert.equal(noKey.status, 200);
    assert.equal(noKey.data.ok, false);
    assert.match(noKey.data.detail, /키/);
    const builtin = await call('/api/shorts/providers/test', { method: 'POST', body: { kind: 'video', provider: 'builtin' } });
    assert.equal(builtin.data.ok, true);
    const bad = await call('/api/shorts/providers/test', { method: 'POST', body: { kind: 'nope' } });
    assert.equal(bad.status, 400);
  });

  test('DELETE /api/shorts/:id — 없는 항목은 404', async () => {
    const res = await call('/api/shorts/12345', { method: 'DELETE' });
    assert.equal(res.status, 404);
  });

  test('POST /api/shorts — 주제+수정한 대본으로 실제 MP4 생성', { timeout: 300_000 }, async () => {
    const scriptRes = await call('/api/shorts/script', { method: 'POST', body: { topic: '중고차 구매 체크리스트', sceneCount: 5 } });
    const script = scriptRes.data.script;
    script.scenes[0].headline = '중고차,\n이거 모르면 손해';
    script.scenes[0].narration = '중고차 살 때 이건 꼭 보세요.';
    const created = await call('/api/shorts', {
      method: 'POST',
      body: { topic: '중고차 구매 체크리스트', script, mood: 'bright', narration: false, videoProvider: 'builtin' },
    });
    assert.equal(created.status, 202);
    assert.equal(created.data.short.topic, '중고차 구매 체크리스트');
    const id = created.data.short.id;
    let last: any = null;
    const deadline = Date.now() + 240_000;
    while (Date.now() < deadline) {
      const detail = await call(`/api/shorts/${id}`);
      last = detail.data.short;
      if (last.status === 'done' || last.status === 'failed') break;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    assert.equal(last?.status, 'done', `생성 실패: ${last?.error ?? '시간 초과'}`);
    assert.equal(last.script.scenes.length, 5);
    assert.equal(last.script.topic, '중고차 구매 체크리스트');
    assert.equal(last.width, 1080);
    assert.equal(last.height, 1920);
    const video = await fetch(`${harness.base}${last.videoUrl}`);
    assert.equal(video.status, 200);
    const bytes = Buffer.from(await video.arrayBuffer());
    assert.ok(bytes.length > 200_000, `MP4 이 너무 작습니다: ${bytes.length}`);
    const poster = await fetch(`${harness.base}${last.posterUrl}`);
    assert.equal(poster.status, 200);
    assert.match(String(poster.headers.get('content-type')), /image\/jpeg/);
  });
});

describe('쇼츠 실제 렌더 (ffmpeg 필요)', { skip: ffmpegAvailable ? false : 'ffmpeg 없음' }, () => {
  test('앱 홍보 1080×1920 · 30fps · H.264/AAC MP4 생성', { timeout: 300_000 }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eum-shorts-render-'));
    const config = loadConfig({ dataDir: dir, adminPassword: null, enableScheduler: false, shortsDir: path.join(dir, 'shorts') });
    const store = new Store(config);
    const app = store.getAppByPackage('kr.eumsoft.viewer')!;
    const providers = resolveProviders(store, config);
    const result = await buildShort(
      store,
      config,
      {
        shortId: 1,
        app,
        topic: null,
        snapshot: store.latestAppSnapshot(app.id),
        keywords: store.listKeywords(app.id, true).map((k) => k.term),
        mood: 'bright',
        narration: false,
        providers: {
          videoProvider: 'builtin',
          videoApiKey: '',
          videoEndpoint: '',
          videoModel: '',
          ttsProvider: 'builtin',
          ttsApiKey: '',
          ttsVoice: '',
        },
        aiKey: null,
        aiModel: 'gpt-4o-mini',
      },
      () => undefined,
    );
    assert.ok(fs.existsSync(result.file));
    assert.ok(result.bytes > 300_000, `파일이 너무 작습니다: ${result.bytes}`);
    const media = await resolveMedia({}, dir);
    const info = await probe(media, result.file);
    assert.equal(info.width, 1080);
    assert.equal(info.height, 1920);
    assert.equal(info.codec, 'h264');
    assert.equal(info.audioCodec, 'aac');
    assert.ok(info.durationSec && info.durationSec >= 12 && info.durationSec <= 40, `길이 ${info.durationSec}`);
    assert.ok(Math.abs((info.fps ?? 0) - 30) < 0.5);
    assert.equal(providers.video.id, 'auto');
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  test('스톡 영상 배경으로 렌더 (로컬 스텁 영상 주입)', { timeout: 300_000 }, async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eum-shorts-stock-render-'));
    const config = loadConfig({ dataDir: dir, adminPassword: null, enableScheduler: false, shortsDir: path.join(dir, 'shorts') });
    const store = new Store(config);
    const clip = path.join(dir, 'clip.mp4');
    const media = await resolveMedia({}, dir);
    await run(media.ffmpeg!, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x1b2a4a:s=540x960:d=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clip], { timeoutMs: 60_000 });
    const server = http.createServer((req, res) => {
      if ((req.url ?? '').startsWith('/videos/search')) {
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ videos: [{ id: 7, width: 1080, height: 1920, duration: 12, user: { name: '스톡' }, video_files: [{ link: `http://127.0.0.1:${(server.address() as { port: number }).port}/clip.mp4`, width: 1080, height: 1920, file_type: 'video/mp4' }] }] }));
        return;
      }
      if ((req.url ?? '') === '/clip.mp4') {
        res.setHeader('Content-Type', 'video/mp4');
        res.end(fs.readFileSync(clip));
        return;
      }
      res.statusCode = 404;
      res.end('{}');
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    try {
      const result = await buildShort(
        store,
        config,
        {
          shortId: 2,
          app: null,
          topic: '가을 국내 여행지 세 곳',
          snapshot: null,
          keywords: [],
          mood: 'focus',
          narration: false,
          providers: {
            videoProvider: 'pexels',
            videoApiKey: 'pexels-key',
            videoEndpoint: '',
            videoModel: '',
            ttsProvider: 'builtin',
            ttsApiKey: '',
            ttsVoice: '',
          },
          stockKeys: { pexels: 'pexels-key', pixabay: '' },
          stockBaseUrls: { pexels: base },
          aiKey: null,
          aiModel: 'gpt-4o-mini',
        },
        () => undefined,
      );
      assert.ok(fs.existsSync(result.file));
      assert.ok(result.credits.length > 0, '스톡 출처가 기록되어야 합니다.');
      assert.doesNotMatch(result.warnings.join(' '), /스톡 검색 결과를 받지 못해/);
      const info = await probe(media, result.file);
      assert.equal(info.width, 1080);
      assert.equal(info.height, 1920);
      assert.ok(info.durationSec && info.durationSec >= 12);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
      store.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
