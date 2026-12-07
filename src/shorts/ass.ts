/** ASS 자막(타이포그래피) 빌더 — 씬별 텍스트 레이아웃을 영상에 직접 굽습니다. */
import type { ShortScript } from './types.ts';
import type { Theme } from './png.ts';

export interface TimelineItem {
  index: number;
  start: number;
  duration: number;
}

export interface SceneOverlay {
  icon: { size: number; x: number; y: number } | null;
  shot: { height: number; x: number; y: number } | null;
}

const W = 1080;

function assColor(rgb: [number, number, number], alpha = 0): string {
  const hex = (n: number): string => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();
  return `&H${hex(alpha)}${hex(rgb[2])}${hex(rgb[1])}${hex(rgb[0])}`;
}

function timecode(seconds: number): string {
  const total = Math.max(0, seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = Math.floor(total % 60);
  const cs = Math.round((total - Math.floor(total)) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(Math.min(99, cs)).padStart(2, '0')}`;
}

function assEscape(text: string): string {
  return text
    .replace(/\{/g, '(')
    .replace(/\}/g, ')')
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    .join('\\N');
}

function wrap(text: string, maxChars: number): string {
  const out: string[] = [];
  for (const rawLine of text.split('\n')) {
    const words = rawLine.split(' ').filter(Boolean);
    let line = '';
    for (const word of words) {
      const candidate = line ? `${line} ${word}` : word;
      if ([...candidate].length > maxChars && line) {
        out.push(line);
        line = word;
      } else {
        line = candidate;
      }
    }
    out.push(line);
  }
  return out.join('\n');
}

/** 씬 역할별 아이콘·스크린샷 위치 (ffmpeg overlay 와 ASS 좌표를 맞춥니다) */
export function sceneOverlay(role: string, hasIcon: boolean, hasShot: boolean): SceneOverlay {
  const icon = (size: number, x: number, y: number): SceneOverlay['icon'] => (hasIcon ? { size, x, y } : null);
  switch (role) {
    case 'hook':
      return { icon: null, shot: null };
    case 'solution':
      return { icon: icon(150, 84, 1500), shot: null };
    case 'insight':
      return { icon: null, shot: null };
    case 'proof':
      return { icon: null, shot: hasShot ? { height: 820, x: 0, y: 760 } : null };
    case 'cta':
      return { icon: icon(280, 400, 400), shot: null };
    default:
      return { icon: null, shot: null };
  }
}

export interface AssOptions {
  script: ShortScript;
  theme: Theme;
  timeline: TimelineItem[];
  hasIcon: boolean;
  hasShot: boolean;
  fontFamily: string;
}

const ROLE_KICKER: Record<string, string> = {
  hook: '한눈에 보기',
  problem: '이런 적 있죠',
  solution: '핵심 1',
  insight: '핵심 2',
  proof: '정리',
  cta: '저장해 두세요',
};

export function buildAss(options: AssOptions): { content: string; overlays: SceneOverlay[] } {
  const { script, theme, timeline, hasIcon, hasShot, fontFamily } = options;
  const accent = theme.accents[0];
  const accent2 = theme.accents[1] ?? theme.accents[0];
  const accentAss = assColor(accent);
  const accent2Ass = assColor(accent2);
  const white = '&H00FFFFFF';
  const soft = assColor([214, 220, 234]);
  const dim = assColor([156, 168, 190]);
  const appMode = Boolean(script.packageId);

  const style = (
    name: string,
    size: number,
    color: string,
    bold: boolean,
    outline: number,
    shadow: number,
    alignment: number,
    spacing = 0,
    borderStyle = 1,
  ): string =>
    `Style: ${name},${fontFamily},${size},${color},&H000000FF,&H00101014,&H8C000000,${bold ? -1 : 0},0,0,0,100,100,${spacing},0,${borderStyle},${outline},${shadow},${alignment},80,80,70,1`;

  const styles = [
    style('Kicker', 38, accentAss, true, 2, 1, 7, 4),
    style('Headline', 100, white, true, 8, 3, 7, -1),
    style('HeadlineS', 84, white, true, 7, 3, 7, -1),
    style('HeadlineM', 74, white, true, 6, 3, 7, -1),
    style('Cta', 88, white, true, 7, 3, 5, -1),
    style('CtaSub', 40, soft, false, 3, 2, 5, 0),
    style('Sub', 44, soft, false, 3, 2, 7, 0),
    style('Bullet', 48, white, false, 3, 2, 7, 0),
    style('StatValue', 82, accentAss, true, 4, 3, 7, -1),
    style('StatLabel', 32, soft, false, 2, 1, 7, 1),
    style('Brand', 46, white, true, 3, 2, 5, 0),
    style('Badge', 32, white, true, 24, 0, 7, 3, 3),
    style('Small', 28, dim, false, 2, 0, 7, 1),
    style('Credit', 22, dim, false, 1, 0, 1, 0),
  ];

  const events: string[] = [];
  const overlays: SceneOverlay[] = [];

  timeline.forEach((slot, i) => {
    const scene = script.scenes[i];
    if (!scene) return;
    const overlay = sceneOverlay(scene.role, hasIcon, hasShot);
    overlays.push(overlay);
    const start = slot.start + 0.22;
    const end = slot.start + slot.duration - 0.16;
    const fade = `\\fad(260,220)`;
    const push = (styleName: string, text: string, pos: string, extra = ''): void => {
      if (!text.trim()) return;
      events.push(`Dialogue: 0,${timecode(start)},${timecode(end)},${styleName},,0,0,0,,{\\an7\\pos(${pos})${fade}${extra}}${assEscape(text)}`);
    };
    const kicker = (scene.kicker || ROLE_KICKER[scene.role] || '').trim();
    const accentBar = (colorAss: string): void => {
      events.push(
        `Dialogue: 0,${timecode(start)},${timecode(end)},Kicker,,0,0,0,,{\\an7\\pos(84,306)\\p1\\c${colorAss}${fade}}m 0 0 l 110 0 l 110 8 l 0 8`,
      );
    };
    const bottomBadge = (fallback: string): string => scene.badge || fallback;

    switch (scene.role) {
      case 'hook': {
        push('Kicker', kicker.toUpperCase(), `84,252`);
        accentBar(accentAss);
        const hookText = wrap(scene.headline, 10);
        const hookLines = hookText.split('\n').length;
        push('Headline', hookText, `76,388`, `\\move(76,408,76,388,0,420)`);
        push('Sub', wrap(scene.sub, 22), `84,${388 + hookLines * 118 + 54}`);
        events.push(
          `Dialogue: 0,${timecode(start + 0.25)},${timecode(end)},Badge,,0,0,0,,{\\an7\\pos(84,1600)\\bord24\\3c${accent2Ass}${fade}}${assEscape(bottomBadge(appMode ? '15초 요약' : '30초 정리'))}`,
        );
        push('Small', script.footer || (appMode ? 'EUM SOFTWORKS · SHORTS' : '#Shorts'), `84,1730`);
        break;
      }
      case 'problem': {
        push('Kicker', kicker.toUpperCase(), `84,252`);
        accentBar(assColor([240, 96, 96]));
        const problemText = wrap(scene.headline, 12);
        const problemLines = problemText.split('\n').length;
        push('HeadlineS', problemText, `76,420`, `\\move(76,440,76,420,0,420)`);
        push('Sub', wrap(scene.sub, 24), `84,${420 + problemLines * 100 + 52}`);
        if (scene.bullets.length > 0) {
          let y = 420 + problemLines * 100 + 120;
          for (const bullet of scene.bullets.slice(0, 3)) {
            push('Bullet', `·  ${wrap(bullet, 18)}`, `84,${y}`);
            y += 92;
          }
        }
        events.push(
          `Dialogue: 0,${timecode(start + 0.25)},${timecode(end)},Badge,,0,0,0,,{\\an7\\pos(84,1600)\\bord24\\3c&H00404040&${fade}}${assEscape(bottomBadge('BEFORE'))}`,
        );
        push('Small', script.footer || '', `84,1730`);
        break;
      }
      case 'solution':
      case 'insight': {
        push('Kicker', kicker.toUpperCase(), `84,252`);
        accentBar(accentAss);
        const headText = wrap(scene.headline, 12);
        const headLines = headText.split('\n').length;
        push('HeadlineS', headText, `76,400`, `\\move(76,420,76,400,0,420)`);
        let y = 400 + headLines * 100 + 66;
        if (scene.sub) {
          push('Sub', wrap(scene.sub, 24), `84,${y - 8}`);
          y += 78;
        }
        for (const bullet of scene.bullets.slice(0, 3)) {
          events.push(
            `Dialogue: 0,${timecode(start + 0.32)},${timecode(end)},Bullet,,0,0,0,,{\\an7\\pos(84,${y})${fade}}${assEscape('✓  ' + wrap(bullet, 18))}`,
          );
          y += 92;
        }
        if (overlay.icon) {
          push('Brand', script.appName, `${overlay.icon.x + overlay.icon.size + 30},${overlay.icon.y + 20}`);
          push('Small', '무료 · 설치 1분', `${overlay.icon.x + overlay.icon.size + 30},${overlay.icon.y + 78}`);
        }
        if (scene.badge) {
          events.push(
            `Dialogue: 0,${timecode(start + 0.3)},${timecode(end)},Badge,,0,0,0,,{\\an7\\pos(84,1600)\\bord24\\3c${accentAss}${fade}}${assEscape(scene.badge)}`,
          );
        }
        push('Small', script.footer || '', `84,1730`);
        break;
      }
      case 'proof': {
        push('Kicker', kicker.toUpperCase(), `84,252`);
        accentBar(accentAss);
        push('HeadlineM', wrap(scene.headline, 14), `76,390`);
        if (scene.stats.length > 0) {
          const columns = Math.max(1, Math.min(3, scene.stats.length));
          const colWidth = W / columns;
          scene.stats.slice(0, 3).forEach((stat, idx) => {
            const cx = colWidth * idx + colWidth / 2;
            events.push(
              `Dialogue: 0,${timecode(start + 0.3 + idx * 0.12)},${timecode(end)},StatValue,,0,0,0,,{\\an5\\pos(${Math.round(cx)},1560)${fade}}${assEscape(stat.value)}`,
            );
            events.push(
              `Dialogue: 0,${timecode(start + 0.3 + idx * 0.12)},${timecode(end)},StatLabel,,0,0,0,,{\\an5\\pos(${Math.round(cx)},1630)${fade}}${assEscape(stat.label)}`,
            );
          });
        } else if (scene.bullets.length > 0) {
          let y = 560;
          for (const bullet of scene.bullets.slice(0, 3)) {
            events.push(
              `Dialogue: 0,${timecode(start + 0.3)},${timecode(end)},Bullet,,0,0,0,,{\\an7\\pos(120,${y})${fade}}${assEscape('•  ' + wrap(bullet, 20))}`,
            );
            y += 110;
          }
        }
        if (scene.sub) push('Sub', wrap(scene.sub, 24), `84,${1480}`);
        push('Small', script.footer || '', `84,1730`);
        break;
      }
      case 'cta': {
        const iconBottom = overlay.icon ? overlay.icon.y + overlay.icon.size : 760;
        const brandLine = script.brand || (appMode ? script.appName : '');
        if (brandLine) {
          events.push(
            `Dialogue: 0,${timecode(start)},${timecode(end)},Brand,,0,0,0,,{\\an5\\pos(540,${iconBottom + 60})${fade}}${assEscape(brandLine)}`,
          );
        }
        const ctaText = wrap(scene.headline, 11);
        const ctaLines = ctaText.split('\n').length;
        const ctaTop = (brandLine ? iconBottom + 170 : 820) + (scene.kicker ? 30 : 0);
        if (scene.kicker) {
          events.push(
            `Dialogue: 0,${timecode(start)},${timecode(end)},Kicker,,0,0,0,,{\\an5\\pos(540,${ctaTop - 100})${fade}}${assEscape(scene.kicker)}`,
          );
        }
        events.push(
          `Dialogue: 0,${timecode(start + 0.15)},${timecode(end)},Cta,,0,0,0,,{\\an5\\pos(540,${ctaTop})${fade}}${assEscape(ctaText)}`,
        );
        const pillY = ctaTop + (ctaLines * 100) / 2 + 96;
        events.push(
          `Dialogue: 0,${timecode(start + 0.3)},${timecode(end)},Badge,,0,0,0,,{\\an5\\pos(540,${pillY})\\bord24\\3c${accentAss}${fade}}${assEscape(bottomBadge(appMode ? 'PLAY STORE' : '저장 · 팔로우'))}`,
        );
        if (scene.sub) {
          events.push(
            `Dialogue: 0,${timecode(start + 0.35)},${timecode(end)},CtaSub,,0,0,0,,{\\an5\\pos(540,${pillY + 74})${fade}}${assEscape(wrap(scene.sub, 24))}`,
          );
        }
        push('Small', script.footer || '', `84,1800`);
        break;
      }
      default:
        break;
    }
  });

  const content = `[Script Info]
; 이음 쇼츠 스튜디오
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: 1920
WrapStyle: 2
ScaledBorderAndShadow: yes
YCbCr Matrix: TV.709

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${styles.join('\n')}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${events.join('\n')}
`;
  return { content, overlays };
}
