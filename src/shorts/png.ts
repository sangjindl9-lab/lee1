/** 순수 Node PNG 생성기 — 외부 라이브러리 없이 그라데이션 배경·스크림·폴백 아이콘을 그립니다. */
import zlib from 'node:zlib';
import type { Mood } from './types.ts';

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([length, typeBuf, data, crc]);
}

export function encodePng(width: number, height: number, rgba: Uint8Array): Buffer {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    raw[y * (stride + 1)] = 0;
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 6 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

export interface Theme {
  top: [number, number, number];
  bottom: [number, number, number];
  accents: [number, number, number][];
  accentHex: string;
  textHex: string;
  mutedHex: string;
}

export const THEMES: Record<Mood, Theme> = {
  bright: {
    top: [10, 14, 32],
    bottom: [20, 34, 74],
    accents: [
      [56, 189, 248],
      [139, 92, 246],
      [59, 130, 246],
    ],
    accentHex: '&H00F8BD38',
    textHex: '&H00FFFFFF',
    mutedHex: '&H00D9DEEB',
  },
  focus: {
    top: [8, 14, 26],
    bottom: [16, 36, 50],
    accents: [
      [45, 212, 191],
      [56, 189, 248],
      [99, 102, 241],
    ],
    accentHex: '&H00BFD42D',
    textHex: '&H00FFFFFF',
    mutedHex: '&H00C9D4DE',
  },
  impact: {
    top: [24, 8, 18],
    bottom: [54, 12, 38],
    accents: [
      [251, 146, 60],
      [244, 63, 94],
      [168, 85, 247],
    ],
    accentHex: '&H003C92FB',
    textHex: '&H00FFFFFF',
    mutedHex: '&H00F0D6DE',
  },
};

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const smooth = (t: number): number => t * t * (3 - 2 * t);
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x + 374761393, 668265263) ^ Math.imul(y + 1274126177, 2246822519) ^ seed;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * 씬 배경 — 다크 그라데이션 + 부드러운 액센트 광원 + 얇은 그리드 + 텍스트 패널 + 하단 스크림.
 * 1080×1920 출력을 위해 540×960 으로 그린 뒤 ffmpeg에서 확대합니다.
 */
export type PanelPreset = 'hero' | 'text' | 'tall' | 'short' | 'center' | 'none';

const PANELS: Record<PanelPreset, { x0: number; y0: number; x1: number; y1: number; radius: number } | null> = {
  hero: { x0: 26, y0: 108, x1: 514, y1: 470, radius: 26 },
  text: { x0: 26, y0: 108, x1: 514, y1: 500, radius: 26 },
  tall: { x0: 26, y0: 108, x1: 514, y1: 560, radius: 26 },
  short: { x0: 26, y0: 100, x1: 514, y1: 330, radius: 26 },
  center: { x0: 40, y0: 300, x1: 500, y1: 640, radius: 28 },
  none: null,
};

export function renderBackground(
  theme: Theme,
  sceneIndex: number,
  seed: number,
  dim = 0,
  preset: PanelPreset = 'text',
): Buffer {
  const width = 540;
  const height = 960;
  const rgba = new Uint8Array(width * height * 4);
  const accentA = theme.accents[sceneIndex % theme.accents.length];
  const accentB = theme.accents[(sceneIndex + 1) % theme.accents.length];
  const glowA = {
    x: 0.16 + 0.5 * ((sceneIndex * 0.37) % 1),
    y: sceneIndex % 2 === 0 ? 0.16 : 0.72,
    r: 0.62,
  };
  const glowB = {
    x: 0.86 - 0.4 * ((sceneIndex * 0.29) % 1),
    y: sceneIndex % 2 === 0 ? 0.78 : 0.24,
    r: 0.55,
  };
  const panel = PANELS[preset];

  for (let y = 0; y < height; y += 1) {
    const ty = y / (height - 1);
    const base = smooth(ty);
    const bottomMix = clamp01((ty - 0.56) / 0.44);
    for (let x = 0; x < width; x += 1) {
      const tx = x / (width - 1);
      let r = lerp(theme.top[0], theme.bottom[0], base);
      let g = lerp(theme.top[1], theme.bottom[1], base);
      let b = lerp(theme.top[2], theme.bottom[2], base);

      const da = Math.hypot(tx - glowA.x, ty - glowA.y) / glowA.r;
      if (da < 1) {
        const k = Math.pow(1 - da, 2.4) * 0.75;
        r += accentA[0] * k * 0.34;
        g += accentA[1] * k * 0.34;
        b += accentA[2] * k * 0.34;
      }
      const db = Math.hypot(tx - glowB.x, ty - glowB.y) / glowB.r;
      if (db < 1) {
        const k = Math.pow(1 - db, 2.6) * 0.6;
        r += accentB[0] * k * 0.22;
        g += accentB[1] * k * 0.22;
        b += accentB[2] * k * 0.22;
      }

      // 얇은 그리드 — 배경에 깊이만 더하고 글자는 방해하지 않게
      const gridY = y > 110 && y < 700 && y % 54 < 1;
      const gridX = x % 54 < 1 && y > 110 && y < 700;
      if (gridY || gridX) {
        const k = 0.028;
        r += 255 * k;
        g += 255 * k;
        b += 255 * k;
      }

      // 텍스트 뒤 소프트 패널 (둥근 사각형, 테두리 살짝)
      if (panel) {
        const cx = Math.max(panel.x0 + panel.radius - x, 0, x - (panel.x1 - panel.radius));
        const cy = Math.max(panel.y0 + panel.radius - y, 0, y - (panel.y1 - panel.radius));
        const panelDist = Math.hypot(cx, cy) - panel.radius;
        if (panelDist < 1.6) {
          const inside = clamp01(-panelDist / 1.6);
          const edge = clamp01(1 - Math.abs(panelDist) / 1.1) * 0.5;
          const fill = inside * 0.26;
          r = lerp(r, 8, fill);
          g = lerp(g, 12, fill);
          b = lerp(b, 24, fill);
          if (edge > 0) {
            r = lerp(r, accentA[0], edge * 0.22);
            g = lerp(g, accentA[1], edge * 0.22);
            b = lerp(b, accentA[2], edge * 0.22);
          }
        }
      }

      const scrim = bottomMix * bottomMix * 0.72 + dim * 0.28;
      r *= 1 - scrim;
      g *= 1 - scrim;
      b *= 1 - scrim;

      const vignette = Math.hypot(tx - 0.5, ty - 0.5) * 1.2;
      const vk = clamp01((vignette - 0.48) / 0.62) * 0.3;
      r *= 1 - vk;
      g *= 1 - vk;
      b *= 1 - vk;

      const grain = (hash2(x, y, seed) - 0.5) * 3.2;

      const idx = (y * width + x) * 4;
      rgba[idx] = Math.max(0, Math.min(255, Math.round(r + grain)));
      rgba[idx + 1] = Math.max(0, Math.min(255, Math.round(g + grain)));
      rgba[idx + 2] = Math.max(0, Math.min(255, Math.round(b + grain)));
      rgba[idx + 3] = 255;
    }
  }
  return encodePng(width, height, rgba);
}

/** 실사 스톡 위에 덮는 반투명 스크림 (위·아래 어둡게, 가운데는 살짝만) */
export function renderScrim(width = 540, height = 960): Buffer {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    const ty = y / (height - 1);
    const top = clamp01((0.3 - ty) / 0.3) ** 1.6 * 0.5;
    const bottom = clamp01((ty - 0.5) / 0.5) ** 1.35 * 0.86;
    const alpha = Math.max(top, bottom, 0.1);
    for (let x = 0; x < width; x += 1) {
      const idx = (y * width + x) * 4;
      rgba[idx] = 4;
      rgba[idx + 1] = 6;
      rgba[idx + 2] = 14;
      rgba[idx + 3] = Math.round(alpha * 255);
    }
  }
  return encodePng(width, height, rgba);
}

/** 스토어 아이콘을 못 받았을 때 쓰는 폴백 아이콘 — 둥근 사각형 + 재생 마크 */
export function renderFallbackIcon(theme: Theme, seed = 1): Buffer {
  const size = 512;
  const rgba = new Uint8Array(size * size * 4);
  const accent = theme.accents[seed % theme.accents.length];
  const accent2 = theme.accents[(seed + 2) % theme.accents.length];
  const radius = 112;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const idx = (y * size + x) * 4;
      const cx = Math.max(radius - x, 0, x - (size - 1 - radius));
      const cy = Math.max(radius - y, 0, y - (size - 1 - radius));
      const dist = Math.hypot(cx, cy);
      const alpha = dist <= radius ? 255 : 0;
      const t = (x / size) * 0.6 + (y / size) * 0.4;
      let r = lerp(accent[0], accent2[0], t);
      let g = lerp(accent[1], accent2[1], t);
      let b = lerp(accent[2], accent2[2], t);
      // 재생 삼각형
      const px = x - size * 0.46;
      const py = y - size * 0.5;
      const inTriangle = px > 0 && px < size * 0.26 && Math.abs(py) < (size * 0.26 - px) * 0.92;
      if (inTriangle) {
        r = lerp(r, 255, 0.95);
        g = lerp(g, 255, 0.95);
        b = lerp(b, 255, 0.95);
      }
      rgba[idx] = Math.round(r);
      rgba[idx + 1] = Math.round(g);
      rgba[idx + 2] = Math.round(b);
      rgba[idx + 3] = alpha;
    }
  }
  return encodePng(size, size, rgba);
}
