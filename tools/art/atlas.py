"""BLACKOUT 공용 트림 아틀라스 생성.

건물·도로·소품이 모두 이 한 장(가로로 반복되는 띠 모음)을 쓴다. 벽·지붕 띠는 밝은 무채색으로 그려 두고
모델의 정점 색으로 색을 입힌다. 그래서 재질 하나, 드로콜 하나로 다양한 건물을 그릴 수 있다.

출력:
  Assets/Art/Textures/BO_Atlas.png      색(sRGB)
  Assets/Art/Textures/BO_AtlasMask.png  R=금속성, A=매끄러움
  tools/art/bands.json                  띠 위치(UV)와 실제 크기(m)
"""
import json
import os
import sys

import cv2
import numpy as np
from PIL import Image, ImageDraw, ImageFont

W = 2048
H = 2048
PAD = 16
ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, "Assets", "Art", "Textures")
FONT_KR = os.path.join(ROOT, "Assets", "Localization", "Fonts", "Resources", "Fonts", "NotoSansKR-Medium.ttf")
FONT_EN = os.path.join(ROOT, "Assets", "UI", "Fonts", "Resources", "Fonts", "BarlowCondensed-Bold.ttf")

rng = np.random.default_rng(20270102)


def noise(h, w, scale, octaves=4):
    """가로로 이음매 없이 반복되는 프랙탈 잡음(0~1)."""
    total = np.zeros((h, w), np.float32)
    amp, norm = 1.0, 0.0
    for o in range(octaves):
        s = max(1.0, scale / (2 ** o))
        gw, gh = max(2, int(round(w / s))), max(2, int(round(h / s)) + 1)
        grid = rng.random((gh, gw)).astype(np.float32)
        grid = np.concatenate([grid, grid[:, :1]], axis=1)          # 가로 반복
        layer = cv2.resize(grid, (w + int(round(w / gw)), h), interpolation=cv2.INTER_CUBIC)[:, :w]
        total += layer * amp
        norm += amp
        amp *= 0.5
    total /= norm
    return np.clip(total, 0, 1)


def blur_wrap(img, k):
    # OpenCV 는 가우시안 블러에 반복 경계를 지원하지 않아, 좌우를 이어 붙인 뒤 가운데만 잘라 낸다
    pad = int(k * 4) + 1
    wide = np.concatenate([img[:, -pad:], img, img[:, :pad]], axis=1)
    return cv2.GaussianBlur(wide, (0, 0), k)[:, pad:-pad]


def band_plaster(h):
    n = noise(h, W, 48) * 0.10 + noise(h, W, 6, 2) * 0.05
    g = 0.86 + n - 0.075
    streak = blur_wrap(rng.random((1, W)).astype(np.float32), 6)            # 빗물 자국
    grad = np.linspace(0, 1, h, dtype=np.float32)[:, None]
    g -= (streak - 0.5) * 0.10 * grad * 0.6
    g -= (grad ** 3) * 0.06                                                  # 아래쪽 때
    return g, 0.0, 0.18


def band_concrete(h):
    g = 0.78 + (noise(h, W, 64) - 0.5) * 0.14 + (noise(h, W, 4, 2) - 0.5) * 0.06
    for x in range(0, W, 48):                                                # 1.5m 마다 수직 줄눈
        g[:, x:x + 1] -= 0.16
    g[h // 2:h // 2 + 1, :] -= 0.12                                          # 수평 줄눈
    for x in range(12, W, 24):                                               # 거푸집 구멍
        for y in (h // 4, 3 * h // 4):
            cv2.circle(g, (x, y), 1, float(g[y, x] - 0.14), -1)
    return g, 0.0, 0.22


def band_brick(h):
    g = np.full((h, W), 0.55, np.float32)                                    # 줄눈
    bh, bw = 8, 24                                                           # 벽돌 한 장(픽셀)
    for row in range(0, h, bh):
        off = (row // bh % 2) * (bw // 2)
        for col in range(-bw, W + bw, bw):
            x0 = col + off + 1
            v = 0.80 + rng.random() * 0.16 - 0.08
            cv2.rectangle(g, (x0, row + 1), (x0 + bw - 2, row + bh - 2), float(v), -1)
    g += (noise(h, W, 3, 2) - 0.5) * 0.06
    return g, 0.0, 0.12


def band_tile(h):
    g = np.full((h, W), 0.66, np.float32)
    t = 6                                                                    # 작은 타일
    for row in range(0, h, t):
        for col in range(0, W, t):
            v = 0.86 + rng.random() * 0.08 - 0.04
            g[row + 1:row + t, col + 1:col + t] = v
    return g, 0.0, 0.45


def band_siding(h):
    g = np.full((h, W), 0.86, np.float32)
    step = 12
    for row in range(0, h, step):
        ramp = np.linspace(0.0, 0.10, step, dtype=np.float32)[:, None]
        g[row:row + step, :] -= ramp[: max(0, min(step, h - row))]
        g[row:row + 1, :] -= 0.22
    g += (noise(h, W, 80, 3) - 0.5) * 0.06
    return g, 0.0, 0.25


def band_corrugated(h):
    x = np.arange(W, dtype=np.float32)
    rib = 0.80 + 0.12 * np.sin(x * (2 * np.pi / 8.0))
    g = np.repeat(rib[None, :], h, axis=0)
    g += (noise(h, W, 40) - 0.5) * 0.08
    return g, 0.55, 0.5


def band_glass(h):
    grad = np.linspace(0.30, 0.16, h, dtype=np.float32)[:, None]
    g = np.repeat(grad, W, axis=1) + (noise(h, W, 90, 2) - 0.5) * 0.05
    return g, 0.0, 0.92


def band_rooftile(h):
    g = np.full((h, W), 0.5, np.float32)
    th, tw = 16, 12
    for row in range(0, h, th):
        off = (row // th % 2) * (tw // 2)
        for col in range(-tw, W + tw, tw):
            v = 0.78 + rng.random() * 0.14 - 0.07
            x0 = col + off
            for dy in range(th):
                shade = v - 0.20 * (dy / th)                                 # 기와 한 장의 그늘
                g[row + dy:row + dy + 1, max(0, x0 + 1):max(0, min(W, x0 + tw - 1))] = shade
    return g, 0.0, 0.3


def band_metalroof(h):
    g = 0.82 + (noise(h, W, 50) - 0.5) * 0.06
    for x in range(0, W, 16):                                                # 돌출 이음(0.5m)
        g[:, x:x + 1] -= 0.18
        g[:, x + 1:x + 2] += 0.06
    return g, 0.6, 0.55


def band_roofflat(h):
    g = 0.80 + (noise(h, W, 70) - 0.5) * 0.16 + (noise(h, W, 5, 2) - 0.5) * 0.05
    puddle = noise(h, W, 110, 2)
    g -= np.clip(puddle - 0.62, 0, 1) * 0.5                                  # 물 고인 자국
    return g, 0.0, 0.35


def band_asphalt(h):
    g = 0.30 + (noise(h, W, 90) - 0.5) * 0.07 + (rng.random((h, W)).astype(np.float32) - 0.5) * 0.06
    crack = noise(h, W, 30, 3)
    g -= (np.abs(crack - 0.5) < 0.006) * 0.10                                # 갈라진 금
    return g, 0.0, 0.28


def band_paver(h):
    g = np.full((h, W), 0.55, np.float32)
    p = 8
    for row in range(0, h, p):
        off = (row // p % 2) * (p // 2)
        for col in range(-p, W + p, p):
            v = 0.74 + rng.random() * 0.10 - 0.05
            cv2.rectangle(g, (col + off + 1, row + 1), (col + off + p - 1, row + p - 1), float(v), -1)
    return g, 0.0, 0.2


def band_grass(h):
    g = 0.70 + (noise(h, W, 60) - 0.5) * 0.30 + (noise(h, W, 3, 2) - 0.5) * 0.18
    return g, 0.0, 0.08


def band_flat(value, metal, smooth):
    def make(h):
        return np.full((h, W), value, np.float32), metal, smooth
    return make


def band_paint(h):
    g = 0.93 - np.clip(noise(h, W, 20, 3) - 0.55, 0, 1) * 0.9                # 닳은 도로 페인트
    return g, 0.0, 0.3


# (이름, 높이px, 세로 실제 크기 m, 그리는 함수, 기본 색조)
BANDS = [
    ("plaster", 96, 3.0, band_plaster),
    ("concrete", 96, 3.0, band_concrete),
    ("brick", 96, 3.0, band_brick),
    ("tile", 96, 3.0, band_tile),
    ("siding", 96, 3.0, band_siding),
    ("corrugated", 96, 3.0, band_corrugated),
    ("rooftile", 128, 4.0, band_rooftile),
    ("metalroof", 128, 4.0, band_metalroof),
    ("roofflat", 128, 4.0, band_roofflat),
    ("asphalt", 128, 4.0, band_asphalt),
    ("paver", 128, 4.0, band_paver),
    ("grass", 128, 4.0, band_grass),
    ("glass", 48, 1.5, band_glass),
    ("white", 24, 0.75, band_flat(1.0, 0.0, 0.3)),
    ("metal", 24, 0.75, band_flat(1.0, 1.0, 0.6)),
    ("paint", 24, 0.75, band_paint),
]
METERS_PER_WIDTH = 64.0   # 아틀라스 가로 전체가 나타내는 실제 길이(m). 32px/m

SIGNS = [
    # (id, 글자, 배경색, 글자색, 글꼴)
    ("cvs", "24 편의점", (18, 92, 60), (255, 255, 255), "kr"),
    ("mart", "마트 MART", (196, 40, 44), (255, 236, 160), "kr"),
    ("pharmacy", "약국", (255, 255, 255), (30, 150, 90), "kr"),
    ("hospital", "종합병원", (255, 255, 255), (40, 120, 200), "kr"),
    ("cafe", "CAFE", (60, 40, 30), (255, 220, 170), "en"),
    ("chicken", "치킨 호프", (250, 200, 40), (120, 30, 20), "kr"),
    ("fire", "119 소방서", (200, 36, 36), (255, 255, 255), "kr"),
    ("police", "경찰 POLICE", (24, 60, 140), (255, 255, 255), "kr"),
    ("school", "초등학교", (240, 240, 232), (50, 70, 110), "kr"),
    ("station", "원주역", (24, 40, 70), (255, 255, 255), "kr"),
    ("hotel", "HOTEL", (30, 30, 40), (255, 190, 80), "en"),
    ("office", "BLACKOUT POWER", (8, 20, 33), (40, 215, 255), "en"),
    ("bank", "은행", (20, 80, 150), (255, 255, 255), "kr"),
    ("bakery", "빵집", (250, 236, 210), (150, 80, 40), "kr"),
    ("pc", "PC 방", (30, 20, 60), (120, 255, 200), "kr"),
    ("factory", "원주공업", (230, 232, 236), (40, 60, 90), "kr"),
]
SIGN_H = 256          # 간판 영역 높이(2줄)
SIGN_COLS = 8


def draw_sign(text, bg, fg, font_key, w, h):
    img = Image.new("RGB", (w, h), bg)
    d = ImageDraw.Draw(img)
    path = FONT_KR if font_key == "kr" else FONT_EN
    size = h
    while size > 10:
        font = ImageFont.truetype(path, size)
        box = d.textbbox((0, 0), text, font=font)
        if box[2] - box[0] <= w * 0.86 and box[3] - box[1] <= h * 0.62:
            break
        size -= 2
    box = d.textbbox((0, 0), text, font=font)
    d.text(((w - (box[2] - box[0])) / 2 - box[0], (h - (box[3] - box[1])) / 2 - box[1]), text, font=font, fill=fg)
    d.rectangle((2, 2, w - 3, h - 3), outline=tuple(int(c * 0.7) for c in fg), width=2)
    return np.asarray(img, np.float32) / 255.0


def main():
    color = np.zeros((H, W, 3), np.float32)
    mask = np.zeros((H, W, 4), np.float32)
    mask[..., 1] = 1.0
    meta = {"width": W, "height": H, "metersPerWidth": METERS_PER_WIDTH, "bands": {}, "signs": {}}

    y = PAD // 2
    for name, h, meters, fn in BANDS:
        g, metal, smooth = fn(h)
        g = np.clip(g, 0, 1)
        y0 = y + PAD // 2
        rows = slice(y0, y0 + h)
        color[rows] = g[..., None]
        mask[rows, :, 0] = metal
        mask[rows, :, 3] = smooth
        # 밉맵에서 옆 띠 색이 번지지 않게 위아래 여백을 가장자리 줄로 채운다
        color[y0 - PAD // 2:y0] = color[y0]
        color[y0 + h:y0 + h + PAD // 2] = color[y0 + h - 1]
        mask[y0 - PAD // 2:y0] = mask[y0]
        mask[y0 + h:y0 + h + PAD // 2] = mask[y0 + h - 1]
        meta["bands"][name] = {"v0": 1.0 - (y0 + h) / H, "v1": 1.0 - y0 / H, "metersH": meters}
        y = y0 + h + PAD // 2

    sign_y = H - SIGN_H
    assert y <= sign_y, "띠가 간판 영역을 침범: %d > %d" % (y, sign_y)
    sw, sh = W // SIGN_COLS, SIGN_H // 2
    for i, (sid, text, bg, fg, font_key) in enumerate(SIGNS):
        cx, cy = (i % SIGN_COLS) * sw, sign_y + (i // SIGN_COLS) * sh
        color[cy:cy + sh, cx:cx + sw] = draw_sign(text, bg, fg, font_key, sw, sh)
        mask[cy:cy + sh, cx:cx + sw, 3] = 0.5
        inset = 1.5
        meta["signs"][sid] = {
            "u0": (cx + inset) / W, "u1": (cx + sw - inset) / W,
            "v0": 1.0 - (cy + sh - inset) / H, "v1": 1.0 - (cy + inset) / H,
            "aspect": sw / sh,
        }

    os.makedirs(OUT, exist_ok=True)
    Image.fromarray((np.clip(color, 0, 1) * 255 + 0.5).astype(np.uint8), "RGB").save(os.path.join(OUT, "BO_Atlas.png"))
    Image.fromarray((np.clip(mask, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA").save(os.path.join(OUT, "BO_AtlasMask.png"))
    with open(os.path.join(os.path.dirname(__file__), "bands.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=1)
    print("atlas ok: bands", len(BANDS), "signs", len(SIGNS), "used rows", y, "of", sign_y)


if __name__ == "__main__":
    sys.exit(main())
