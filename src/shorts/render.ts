/** 쇼츠 풀오토 파이프라인: 대본 → 실사 스톡/타이포 배경 → 음악·내레이션 → 1080×1920 MP4 */
import fs from 'node:fs';
import path from 'node:path';
import type { AppConfig } from '../config.ts';
import type { AppRow, AppSnapshotRow, Store } from '../db.ts';
import { sleep } from '../util.ts';
import { prepareAssets } from './assets.ts';
import { buildAss, sceneOverlay } from './ass.ts';
import { generateBgmWav } from './bgm.ts';
import { ffmpegEnv, probe, resolveMedia, run, type ShortsMedia } from './ffmpeg.ts';
import { generateExternalClip, heroPrompt, providerLabel } from './externalVideo.ts';
import { buildTopicScript, buildShortScript, normalizeScript } from './script.ts';
import { renderBackground, renderScrim, THEMES } from './png.ts';
import { fetchSceneMedia } from './stock.ts';
import { synthesizeNarration } from './tts.ts';
import { isStockProvider, type MediaQuery, type Mood, type ProviderSettings, type Scene, type ShortScript, type VideoProviderId } from './types.ts';

const WIDTH = 1080;
const HEIGHT = 1920;
const FPS = 30;
const XFADE = 0.45;

export interface BuildContext {
  shortId: number;
  app: AppRow | null;
  topic?: string | null;
  snapshot: AppSnapshotRow | null;
  keywords: string[];
  mood: Mood;
  narration: boolean;
  providers: ProviderSettings;
  /** Pexels/Pixabay 키 (auto 모드에서 둘 다 시도) */
  stockKeys?: { pexels: string; pixabay: string };
  /** 이미 만들었거나 사용자가 수정한 대본. 없으면 앱/주제로 새로 씁니다. */
  script?: ShortScript | null;
  /** 예전 호환: OpenAI 키로 대본 보강 */
  aiKey: string | null;
  aiModel: string;
  /** 대본 AI (설정된 경우 렌더 단계에서 대본을 새로 씁니다) */
  scriptProvider?: { id: string; apiKey: string; model: string } | null;
  /** 테스트용 스톡 API 주소 재정의 */
  stockBaseUrls?: { pexels?: string; pixabay?: string };
}

export type StageCallback = (stage: string, progress: number, note?: string) => void;

export interface BuildResult {
  file: string;
  bytes: number;
  duration: number;
  warnings: string[];
  engine: string;
  credits: string[];
  script: ShortScript;
}

function sceneMinDuration(scene: Scene): number {
  if (scene.role === 'hook') return 3.8;
  if (scene.role === 'cta') return 4.2;
  if (scene.role === 'proof') return 4.6;
  return 4.2;
}

function computeDurations(scenes: Scene[], narrationSeconds: (number | null)[]): number[] {
  const durations = scenes.map((scene, i) => {
    const spoken = narrationSeconds[i] ?? 0;
    const base = sceneMinDuration(scene);
    return Math.min(9.5, Math.max(base, spoken + 1.1));
  });
  let total = durations.reduce((a, b) => a + b, 0) - XFADE * (scenes.length - 1);
  const target = scenes.length >= 6 ? 24 : 19;
  if (total < target) {
    const need = target - total;
    for (let i = 0; i < durations.length; i += 1) {
      durations[i] = Math.min(9.5, durations[i] + need / durations.length);
    }
  }
  total = durations.reduce((a, b) => a + b, 0) - XFADE * (scenes.length - 1);
  if (total > 34) {
    const excess = total - 34;
    const perScene = excess / durations.length;
    for (let i = 0; i < durations.length; i += 1) {
      const floor = Math.max(3.2, (narrationSeconds[i] ?? 0) + 0.4);
      durations[i] = Math.max(floor, durations[i] - perScene);
    }
  }
  return durations.map((d) => Math.round(d * 100) / 100);
}

function ffArgs(): string[] {
  return ['-hide_banner', '-loglevel', 'error', '-y'];
}

type Visual = { kind: 'video' | 'photo' | 'png'; file: string };

async function renderSceneClip(options: {
  media: ShortsMedia;
  workDir: string;
  index: number;
  duration: number;
  visual: Visual;
  scrim: string | null;
  icon: string | null;
  shot: string | null;
  overlay: { icon: { size: number; x: number; y: number } | null; shot: { height: number; x: number; y: number } | null };
}): Promise<string> {
  const { media, workDir, index, duration, visual, scrim, icon, shot, overlay } = options;
  const out = path.join(workDir, `scene-${String(index + 1).padStart(2, '0')}.mp4`);
  const frames = Math.max(1, Math.round(duration * FPS));
  const inputs: string[] = [];
  const filters: string[] = [];

  if (visual.kind === 'video') {
    inputs.push('-stream_loop', '-1', '-i', visual.file);
    filters.push(
      `[0:v]scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=increase,crop=${WIDTH}:${HEIGHT},setsar=1,fps=${FPS},trim=duration=${duration},setpts=PTS-STARTPTS[bg]`,
    );
  } else {
    inputs.push('-loop', '1', '-framerate', String(FPS), '-i', visual.file);
    const zoomEnd = visual.kind === 'photo' ? 1.16 : 1.1;
    filters.push(
      `[0:v]scale=${WIDTH}:${HEIGHT}:force_original_aspect_ratio=increase,crop=${WIDTH}:${HEIGHT},setsar=1,` +
        `zoompan=z='min(1.02+${(zoomEnd - 1.02).toFixed(4)}*on/${Math.max(1, frames)},${zoomEnd})':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=540x960:fps=${FPS},` +
        `scale=${WIDTH}:${HEIGHT}:flags=bicubic,setsar=1[bg]`,
    );
  }

  let last = 'bg';
  let inputIndex = 1;
  if (scrim) {
    inputs.push('-loop', '1', '-i', scrim);
    filters.push(`[${inputIndex}:v]scale=${WIDTH}:${HEIGHT},setsar=1[sc]`);
    filters.push(`[${last}][sc]overlay=0:0:shortest=1[bgs]`);
    last = 'bgs';
    inputIndex += 1;
  }
  if (icon && overlay.icon) {
    inputs.push('-loop', '1', '-i', icon);
    filters.push(`[${inputIndex}:v]scale=${overlay.icon.size}:${overlay.icon.size}[ic]`);
    filters.push(`[${last}][ic]overlay=x=${overlay.icon.x}:y=${overlay.icon.y}:shortest=1[v${inputIndex}]`);
    last = `v${inputIndex}`;
    inputIndex += 1;
  }
  if (shot && overlay.shot) {
    inputs.push('-loop', '1', '-i', shot);
    filters.push(`[${inputIndex}:v]scale=-2:${overlay.shot.height}[sh${inputIndex}]`);
    filters.push(`[${last}][sh${inputIndex}]overlay=x=(W-w)/2:y=${overlay.shot.y}:shortest=1[v${inputIndex}]`);
    last = `v${inputIndex}`;
    inputIndex += 1;
  }

  const result = await run(
    media.ffmpeg!,
    [
      ...ffArgs(),
      ...inputs,
      '-t',
      String(duration),
      '-filter_complex',
      filters.join(';'),
      '-map',
      `[${last}]`,
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      '-r',
      String(FPS),
      '-an',
      out,
    ],
    { timeoutMs: 240_000, env: ffmpegEnv(media) },
  );
  if (result.code !== 0) throw new Error(`씬 ${index + 1} 렌더 실패: ${result.stderr.slice(-500)}`);
  return out;
}

async function buildScript(ctx: BuildContext, warnings: string[]): Promise<ShortScript> {
  if (ctx.script && Array.isArray(ctx.script.scenes) && ctx.script.scenes.length > 0) {
    const normalized = normalizeScript(
      ctx.script,
      {
        mood: ctx.mood,
        topic: ctx.topic ?? ctx.script.topic ?? null,
        appName: ctx.app?.label ?? ctx.script.appName ?? null,
        packageId: ctx.app?.package_id ?? '',
        brand: ctx.script.brand ?? null,
        sceneCount: ctx.script.scenes.length,
      },
      ctx.script.generator === 'template' ? 'template' : ctx.script.generator,
    );
    if (normalized) {
      normalized.title = ctx.script.title || normalized.title;
      normalized.description = ctx.script.description || normalized.description;
      normalized.hashtags = ctx.script.hashtags?.length ? ctx.script.hashtags : normalized.hashtags;
      return normalized;
    }
  }
  if (ctx.app) {
    const script = buildShortScript({
      app: ctx.app,
      snapshot: ctx.snapshot,
      keywords: ctx.keywords,
      mood: ctx.mood,
      seed: `${ctx.app.package_id}-${ctx.shortId}`,
    });
    warnings.push(...script.warnings);
    return script;
  }
  return buildTopicScript({
    topic: (ctx.topic ?? '').trim() || '오늘의 이야기',
    mood: ctx.mood,
    sceneCount: 6,
    keywords: ctx.keywords,
    seed: `topic-${ctx.shortId}`,
  });
}

export async function buildShort(
  store: Store,
  config: AppConfig,
  ctx: BuildContext,
  onStage: StageCallback,
): Promise<BuildResult> {
  const warnings: string[] = [];
  const credits = new Set<string>();
  const shortsDir = config.shortsDir;
  const workDir = path.join(shortsDir, 'work', String(ctx.shortId));
  const assetDir = path.join(shortsDir, 'assets');
  const stockDir = path.join(shortsDir, 'stock');
  fs.mkdirSync(workDir, { recursive: true });
  fs.mkdirSync(assetDir, { recursive: true });
  fs.mkdirSync(stockDir, { recursive: true });
  fs.mkdirSync(path.join(shortsDir, 'videos'), { recursive: true });

  const media = await resolveMedia({ ffmpegPath: config.ffmpegPath, ffprobePath: config.ffprobePath, font: config.shortsFont }, workDir);
  if (!media.available) throw new Error(`영상 엔진을 사용할 수 없습니다: ${media.detail}`);

  const theme = THEMES[ctx.mood] ?? THEMES.bright;

  // 1) 대본
  onStage('script', 6, ctx.topic ? '주제로 대본을 쓰는 중' : '대본을 쓰는 중');
  let script = await buildScript(ctx, warnings);
  onStage('script', 16, `${script.scenes.length}개 씬 대본 완료`);

  // 2) 앱 자산 (앱 홍보 모드에서만)
  onStage('visuals', 20, '비주얼을 준비하는 중');
  const assets = ctx.app
    ? await prepareAssets({
        packageId: ctx.app.package_id,
        hl: config.locale.hl,
        gl: config.locale.gl,
        theme,
        seed: ctx.shortId,
        assetDir,
        iconHint: ctx.snapshot?.icon ?? null,
        media,
      })
    : { icon: null, shots: [] as string[], source: 'fallback' as const, warning: null };
  if (assets.warning) warnings.push(assets.warning);

  // 3) 씬 비주얼: 스톡 실사 영상/사진 → 없으면 타이포 배경
  const stockKeys = ctx.stockKeys ?? { pexels: '', pixabay: '' };
  const stockProvider = ctx.providers.videoProvider;
  const useStock = isStockProvider(stockProvider) && Boolean(stockKeys.pexels || stockKeys.pixabay);
  const usedStock = new Set<string>();
  const visuals: Visual[] = [];
  let stockCount = 0;
  let stockWarning: string | null = null;

  for (let i = 0; i < script.scenes.length; i += 1) {
    const scene = script.scenes[i];
    let visual: Visual | null = null;
    if (useStock) {
      try {
        const found = await fetchSceneMedia({
          provider: stockProvider as 'auto' | 'pexels' | 'pixabay',
          keys: stockKeys,
          query: scene.media,
          cacheDir: stockDir,
          sceneIndex: i,
          avoidIds: usedStock,
          baseUrls: ctx.stockBaseUrls,
        });
        if (found.ok && found.file) {
          visual = { kind: found.kind === 'video' ? 'video' : 'photo', file: found.file };
          stockCount += 1;
          if (found.credit && found.provider) credits.add(`${found.provider} · ${found.credit}`);
        } else if (found.warning) {
          stockWarning = found.warning;
        }
      } catch (err) {
        stockWarning = err instanceof Error ? err.message : String(err);
      }
      onStage('visuals', 22 + Math.round(((i + 1) / script.scenes.length) * 12), `씬 ${i + 1} 스톡 검색`);
    }
    if (!visual) {
      const preset =
        scene.role === 'hook'
          ? ('hero' as const)
          : scene.role === 'proof'
            ? ('short' as const)
            : scene.role === 'cta'
              ? ('center' as const)
              : scene.role === 'problem'
                ? ('text' as const)
                : ('tall' as const);
      const png = renderBackground(theme, i, ctx.shortId * 31 + i * 7, scene.role === 'cta' ? 0.35 : 0, preset);
      const file = path.join(workDir, `bg-${i + 1}.png`);
      if (!fs.existsSync(file)) fs.writeFileSync(file, png);
      visual = { kind: 'png', file };
    }
    visuals.push(visual);
  }
  if (stockCount > 0) {
    onStage('visuals', 34, `실사 스톡 ${stockCount}/${script.scenes.length}씬 적용`);
  } else if (isStockProvider(stockProvider)) {
    warnings.push(
      stockKeys.pexels || stockKeys.pixabay
        ? `스톡 검색 결과를 받지 못해 타이포 모션으로 만들었습니다.${stockWarning ? ` (${stockWarning})` : ''}`
        : 'Pexels·Pixabay 키가 없어 세련된 타이포 모션으로 만들었습니다. 설정에서 키를 넣으면 실사 영상으로 바뀝니다.',
    );
    onStage('visuals', 34, '타이포 모션 배경 생성 완료');
  } else {
    onStage('visuals', 34, '타이포 모션 배경 생성 완료');
  }

  const scrimFile = path.join(workDir, 'scrim.png');
  fs.writeFileSync(scrimFile, renderScrim(540, 960));

  // 4) 생성형 AI 영상 (설정된 경우 훅 장면에만, 실패하면 스톡/타이포로 폴백)
  let heroVideo: string | null = null;
  let engine = stockCount > 0 ? `무료 스톡 · ${ctx.providers.videoProvider}` : '내장 타이포 모션';
  if (ctx.providers.videoProvider !== 'builtin' && !isStockProvider(ctx.providers.videoProvider)) {
    const label = providerLabel(ctx.providers.videoProvider);
    onStage('visuals', 38, `${label}로 훅 장면 영상을 만드는 중`);
    const clipPath = path.join(workDir, 'hero.mp4');
    const clip = await generateExternalClip({
      provider: ctx.providers.videoProvider,
      apiKey: ctx.providers.videoApiKey,
      endpoint: ctx.providers.videoEndpoint,
      model: ctx.providers.videoModel,
      prompt: heroPrompt(script.appName, script.keywords[0] ?? ctx.app?.notes ?? script.topic ?? 'short video', ctx.mood),
      outFile: clipPath,
      pollTimeoutMs: 210_000,
    });
    if (clip.ok && clip.file) {
      heroVideo = clip.file;
      engine = `${label} 연결됨`;
      onStage('visuals', 44, `${label} 영상 도착`);
    } else {
      warnings.push(`${label} 사용 실패 → 스톡/타이포로 대체: ${clip.warning ?? '알 수 없는 오류'}`);
      onStage('visuals', 40, `${label} 실패 — 계속 진행`);
    }
  } else if (ctx.providers.videoProvider === 'builtin') {
    onStage('visuals', 40, '내장 타이포 엔진 사용');
  }

  // 5) 내레이션
  const narrationFiles: (string | null)[] = [];
  const narrationSeconds: (number | null)[] = [];
  let narrationEngine = '내레이션 없음';
  if (ctx.narration) {
    onStage('audio', 48, '한국어 내레이션을 만드는 중');
    for (let i = 0; i < script.scenes.length; i += 1) {
      const scene = script.scenes[i];
      const out = path.join(workDir, `voice-${i + 1}.mp3`);
      const result = await synthesizeNarration({
        text: scene.narration,
        provider: ctx.providers.ttsProvider,
        apiKey: ctx.providers.ttsApiKey,
        voice: ctx.providers.ttsVoice,
        outFile: out,
        media,
      });
      if (result.ok) {
        narrationFiles.push(result.file);
        narrationSeconds.push(result.seconds);
        narrationEngine = result.engine;
      } else {
        narrationFiles.push(null);
        narrationSeconds.push(null);
        if (result.warning) warnings.push(`씬 ${i + 1} 내레이션: ${result.warning}`);
      }
      if (i === 0 && !result.ok && ctx.providers.ttsProvider !== 'builtin') break;
    }
    const voiced = narrationFiles.filter(Boolean).length;
    if (voiced > 0 && voiced < script.scenes.length) {
      warnings.push(`내레이션 ${voiced}/${script.scenes.length}씬만 성공해 음성 일관성을 위해 자막+BGM으로 통일했습니다.`);
      narrationFiles.fill(null);
      narrationSeconds.fill(null);
    }
    if (narrationFiles.every((f) => !f)) {
      warnings.push('내레이션 없이 자막+BGM으로 생성했습니다.');
      narrationEngine = '내레이션 없음 (자막+BGM)';
    }
  }

  const durations = computeDurations(script.scenes, narrationSeconds);
  const total =
    Math.round((durations.reduce((a, b) => a + b, 0) - XFADE * (durations.length - 1)) * 100) / 100;

  // 6) BGM
  onStage('audio', 56, `BGM 생성 (${ctx.mood})`);
  const bgm = generateBgmWav(ctx.mood, total + 0.5, `${script.packageId || script.topic || 'topic'}-${ctx.shortId}`);
  const bgmFile = path.join(workDir, 'bgm.wav');
  fs.writeFileSync(bgmFile, bgm.buffer);
  if (bgm.rms < 0.02) warnings.push('BGM 신호가 약합니다. 볼륨을 확인하세요.');

  // 7) 씬 렌더 + 자막 + 오디오
  onStage('render', 62, '씬별 모션을 렌더링하는 중');
  const timeline = durations.map((duration, i) => ({
    index: i + 1,
    start: durations.slice(0, i).reduce((a, b) => a + b, 0) - XFADE * i,
    duration,
  }));

  const hasIcon = Boolean(assets.icon);
  const hasShot = assets.shots.length > 0;
  const { content: assContent, overlays } = buildAss({
    script,
    theme,
    timeline,
    hasIcon,
    hasShot,
    fontFamily: media.fontFamily,
  });
  const assFile = path.join(workDir, 'short.ass');
  fs.writeFileSync(assFile, assContent, 'utf8');

  const sceneFiles: string[] = [];
  for (let i = 0; i < script.scenes.length; i += 1) {
    const overlay = overlays[i] ?? sceneOverlay(script.scenes[i].role, hasIcon, hasShot);
    const visual = i === 0 && heroVideo ? ({ kind: 'video', file: heroVideo } as Visual) : visuals[i] ?? visuals[0];
    const file = await renderSceneClip({
      media,
      workDir,
      index: i,
      duration: durations[i],
      visual,
      scrim: visual.kind === 'png' ? null : scrimFile,
      icon: assets.icon,
      shot: script.scenes[i].role === 'hook' ? (assets.shots[1] ?? assets.shots[0] ?? null) : (assets.shots[0] ?? null),
      overlay,
    });
    sceneFiles.push(file);
    onStage('render', 62 + Math.round(((i + 1) * 18) / script.scenes.length), `씬 ${i + 1}/${script.scenes.length} 완료`);
  }

  onStage('render', 84, '크로스페이드 · 자막 · 오디오 믹싱');
  const inputs: string[] = [];
  for (const file of sceneFiles) inputs.push('-i', file);
  inputs.push('-i', bgmFile);
  const voiceInputs: { file: string; start: number }[] = [];
  timeline.forEach((slot, i) => {
    const file = narrationFiles[i];
    if (file) voiceInputs.push({ file, start: slot.start + 0.35 });
  });
  for (const voice of voiceInputs) inputs.push('-i', voice.file);

  const filters: string[] = [];
  let lastVideo = '0:v';
  let offset = durations[0] - XFADE;
  for (let i = 1; i < sceneFiles.length; i += 1) {
    const outLabel = `x${i}`;
    filters.push(`[${lastVideo}][${i}:v]xfade=transition=fade:duration=${XFADE}:offset=${Math.max(0, offset).toFixed(3)}[${outLabel}]`);
    lastVideo = outLabel;
    offset += durations[i] - XFADE;
  }
  filters.push(`[${lastVideo}]ass=filename='${assFile}'[vtxt]`);
  filters.push(`[vtxt]fade=t=in:st=0:d=0.3,fade=t=out:st=${Math.max(0, total - 0.45).toFixed(2)}:d=0.45[vout]`);

  const bgmIndex = sceneFiles.length;
  filters.push(
    `[${bgmIndex}:a]aformat=sample_rates=44100:channel_layouts=stereo,volume=${voiceInputs.length ? 0.36 : 0.62},atrim=0:${total.toFixed(2)},asetpts=N/SR/TB[bgm]`,
  );
  const mixLabels = ['[bgm]'];
  voiceInputs.forEach((voice, idx) => {
    const inputIdx = bgmIndex + 1 + idx;
    const ms = Math.round(voice.start * 1000);
    filters.push(`[${inputIdx}:a]aformat=sample_rates=44100:channel_layouts=stereo,adelay=${ms}|${ms},volume=1.0[vc${idx}]`);
    mixLabels.push(`[vc${idx}]`);
  });
  if (voiceInputs.length > 0) {
    filters.push(
      `${mixLabels.join('')}amix=inputs=${mixLabels.length}:normalize=0:duration=first,aformat=sample_rates=44100:channel_layouts=stereo,alimiter=limit=0.92,afade=t=out:st=${Math.max(0, total - 1.3).toFixed(2)}:d=1.3[aout]`,
    );
  } else {
    filters.push(`[bgm]alimiter=limit=0.92,afade=t=out:st=${Math.max(0, total - 1.3).toFixed(2)}:d=1.3[aout]`);
  }

  const slug = script.appName.replace(/[^0-9A-Za-z가-힣]+/g, '') || (script.topic ?? 'short').replace(/[^0-9A-Za-z가-힣]+/g, '') || 'short';
  const finalFile = path.join(shortsDir, 'videos', `${ctx.shortId}-${slug}.mp4`);
  const encode = await run(
    media.ffmpeg!,
    [
      ...ffArgs(),
      ...inputs,
      '-filter_complex',
      filters.join(';'),
      '-map',
      '[vout]',
      '-map',
      '[aout]',
      '-t',
      total.toFixed(2),
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '19',
      '-pix_fmt',
      'yuv420p',
      '-r',
      String(FPS),
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-ar',
      '44100',
      '-movflags',
      '+faststart',
      finalFile,
    ],
    { timeoutMs: 300_000, env: ffmpegEnv(media) },
  );
  if (encode.code !== 0) throw new Error(`최종 인코딩 실패: ${encode.stderr.slice(-600)}`);

  const info = await probe(media, finalFile);
  if (!info.durationSec || info.durationSec < 8) throw new Error('생성된 영상 길이가 비정상입니다.');
  if (info.width !== WIDTH || info.height !== HEIGHT) {
    warnings.push(`해상도가 ${info.width}×${info.height}로 확인되었습니다.`);
  }
  if (info.codec !== 'h264') warnings.push(`비디오 코덱이 ${info.codec}입니다.`);
  const bytes = fs.statSync(finalFile).size;

  onStage('render', 96, '영상 검증');
  fs.writeFileSync(
    path.join(workDir, 'result.json'),
    JSON.stringify({ script, warnings, durations, narrationEngine, engine, credits: [...credits], info, bytes }, null, 2),
    'utf8',
  );
  await sleep(50);
  try {
    fs.rmSync(workDir, { recursive: true, force: true });
  } catch {
    // 정리는 실패해도 무시
  }

  return {
    file: finalFile,
    bytes,
    duration: info.durationSec,
    warnings,
    engine,
    credits: [...credits],
    script: { ...script, warnings },
  };
}

export type { MediaQuery, VideoProviderId };
