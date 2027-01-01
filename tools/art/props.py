"""건물과 설비가 함께 쓰는 소품(실외기·물탱크·안테나·나무·가로등 등)."""
import math

from kit import E_BEACON, E_LIGHT, E_NONE, rgb

WHITE = rgb("#E9EDF0")
STEEL = rgb("#AEB6BD")
DARK = rgb("#2C333A")
CONCRETE = rgb("#B9BDC0")
LEAF = [rgb("#3F6B3C"), rgb("#4E7D45"), rgb("#2F5A3A"), rgb("#5C8A4A")]
TRUNK = rgb("#5B4636")
WARM = rgb("#FFD9A0")


def ac_unit(p, x, y, z, rot=0.0, lod=0):
    """냉난방 실외기."""
    if lod > 1:
        return
    p.push((x, y, z), rot)
    p.box(-0.42, -0.16, 0.06, 0.42, 0.16, 0.66, WHITE, lod=lod)
    if lod == 0:
        p.cyl(-0.1, -0.165, 0.36, 0.361, 0.0, DARK, seg=8)                      # 자리표시(아래 팬 그릴이 덮는다)
        for i in range(8):                                                       # 팬 그릴
            a = 2 * math.pi * i / 8
            p.flat([(-0.1 + math.cos(a) * 0.05, -0.17, 0.36 + math.sin(a) * 0.05), (-0.1 + math.cos(a + 0.5) * 0.24, -0.17, 0.36 + math.sin(a + 0.5) * 0.24),
                    (-0.1 + math.cos(a + 0.75) * 0.24, -0.17, 0.36 + math.sin(a + 0.75) * 0.24)], DARK)
        p.box(-0.40, -0.14, 0.0, -0.32, 0.14, 0.06, DARK)
        p.box(0.32, -0.14, 0.0, 0.40, 0.14, 0.06, DARK)
    p.pop()


def water_tank(p, x, y, z, color=rgb("#E2B93B"), lod=0):
    """옥상 물탱크(받침대 포함)."""
    if lod > 1:
        return
    seg = 12 if lod == 0 else 8
    if lod == 0:
        for dx in (-0.5, 0.5):
            for dy in (-0.5, 0.5):
                p.box(x + dx - 0.05, y + dy - 0.05, z, x + dx + 0.05, y + dy + 0.05, z + 0.5, STEEL, "metal")
        p.box(x - 0.62, y - 0.62, z + 0.5, x + 0.62, y + 0.62, z + 0.56, STEEL, "metal")
    p.cyl(x, y, z + 0.56, z + 1.7, 0.62, color, seg=seg)
    p.cyl(x, y, z + 1.7, z + 1.92, 0.62, color, r1=0.2, seg=seg)
    if lod == 0:
        p.cyl(x, y, z + 1.92, z + 1.99, 0.2, tuple(c * 0.8 for c in color), seg=8)
        p.tube((x + 0.62, y, z + 0.7), (x + 0.62, y, z + 0.05), 0.04, STEEL, 5, "metal")


def antenna(p, x, y, z, h=2.2, lod=0):
    if lod > 0:
        return
    p.tube((x, y, z), (x, y, z + h), 0.025, STEEL, 4, "metal")
    for i, zz in enumerate((0.55, 0.72, 0.86, 0.96)):
        w = 0.45 - i * 0.07
        p.tube((x - w, y, z + h * zz), (x + w, y, z + h * zz), 0.012, STEEL, 3, "metal")


def dish(p, x, y, z, rot=0.0, lod=0):
    if lod > 0:
        return
    p.push((x, y, z), rot)
    p.tube((0, 0, 0), (0, 0, 0.45), 0.03, STEEL, 4, "metal")
    p.cyl(0, -0.08, 0.38, 0.52, 0.02, WHITE, r1=0.3, seg=10, cap=False)
    p.pop()


def vent(p, x, y, z, lod=0):
    """옥상 환기구."""
    if lod > 0:
        return
    p.cyl(x, y, z, z + 0.45, 0.13, STEEL, seg=8, band="metal")
    p.cyl(x, y, z + 0.45, z + 0.6, 0.24, STEEL, r1=0.06, seg=8, band="metal")


def downpipe(p, x, y, z0, z1, lod=0):
    """배수관."""
    if lod > 0:
        return
    p.tube((x, y, z0), (x, y, z1), 0.045, STEEL, 5)


def wall_lamp(p, x, y, z, n=(0, -1), lod=0, bright=1.0):
    """외벽등. 전기가 들어오면 켜진다."""
    if lod > 1:
        return
    px, py = x + n[0] * 0.10, y + n[1] * 0.10
    p.box(px - 0.07, py - 0.07, z, px + 0.07, py + 0.07, z + 0.05, DARK)
    p.cyl(px, py, z - 0.16, z, 0.06, WARM, seg=6, em=(0.37, E_LIGHT), uv2=(bright, 0), bottom=True)


def chimney(p, x, y, z0, z1, lod=0, tint=rgb("#9A6A57")):
    if lod > 1:
        return
    p.box(x - 0.3, y - 0.3, z0, x + 0.3, y + 0.3, z1, tint, "brick", lod=lod)
    if lod == 0:
        p.box(x - 0.36, y - 0.36, z1, x + 0.36, y + 0.36, z1 + 0.08, CONCRETE)


def railing(p, pts, z, h=1.0, lod=0, tint=STEEL, closed=False):
    """난간(기둥과 가로대)."""
    if lod > 0:
        return
    n = len(pts)
    for i in range(n if closed else n - 1):
        a, b = pts[i], pts[(i + 1) % n]
        p.tube((a[0], a[1], z + h), (b[0], b[1], z + h), 0.025, tint, 4, "metal")
        p.tube((a[0], a[1], z + h * 0.5), (b[0], b[1], z + h * 0.5), 0.015, tint, 3, "metal")
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        k = max(1, int(length / 1.2))
        for j in range(k + 1):
            t = j / k
            p.tube((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z), (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, z + h), 0.02, tint, 4, "metal")


def tree(p, x, y, kind=0, scale=1.0, lod=0):
    """가로수. kind 0 활엽수, 1 침엽수, 2 은행나무(노란 잎)."""
    r = p.rng
    s = scale * (0.85 + r.random() * 0.3)
    if kind == 1:
        p.cyl(x, y, 0, 1.2 * s, 0.11 * s, TRUNK, r1=0.08 * s, seg=5)
        leaf = rgb("#2C4F38")
        seg = 7 if lod == 0 else 5
        for i in range(3 if lod < 2 else 1):
            z0 = (1.0 + i * 1.25) * s
            p.cyl(x, y, z0, z0 + 2.0 * s, (1.35 - i * 0.33) * s, tuple(c * (0.9 + i * 0.08) for c in leaf), r1=0.0, seg=seg, cap=False, bottom=True)
        return
    leaf = LEAF[r.randrange(len(LEAF))] if kind == 0 else rgb("#C9A227")
    p.cyl(x, y, 0, 2.2 * s, 0.13 * s, TRUNK, r1=0.09 * s, seg=5)
    if lod == 2:
        p.ball(x, y, 3.3 * s, 1.5 * s, leaf, 0.9, 5, 3)
        return
    seg, rings = (7, 5) if lod == 0 else (6, 4)
    p.ball(x, y, 3.2 * s, 1.45 * s, leaf, 0.85, seg, rings, jitter=0.25)
    if lod == 0:
        for i in range(3):
            a = r.random() * 6.28
            p.ball(x + math.cos(a) * 0.8 * s, y + math.sin(a) * 0.8 * s, (2.9 + r.random() * 0.9) * s, (0.8 + r.random() * 0.3) * s,
                   tuple(c * (0.88 + r.random() * 0.2) for c in leaf), 0.85, 6, 4, jitter=0.25)


def shrub(p, x, y, s=1.0, lod=0):
    if lod > 1:
        return
    p.ball(x, y, 0.32 * s, 0.5 * s, LEAF[p.rng.randrange(len(LEAF))], 0.75, 6, 3, jitter=0.3)


def hedge(p, x0, y0, x1, y1, h=0.8, lod=0):
    if lod > 1:
        return
    p.box(min(x0, x1), min(y0, y1), 0.02, max(x0, x1), max(y0, y1), h, LEAF[2], "grass", lod=lod)


def street_lamp(p, x, y, rot=0.0, h=6.0, lod=0):
    """가로등. 등기구가 길 쪽(회전 0 이면 남쪽)으로 뻗는다."""
    p.push((x, y, 0), rot)
    p.cyl(0, 0, 0, 0.35, 0.12, DARK, r1=0.08, seg=6)
    p.cyl(0, 0, 0.35, h, 0.06, DARK, r1=0.045, seg=6)
    if lod < 2:
        p.tube((0, 0, h - 0.05), (0, -1.1, h + 0.12), 0.04, DARK, 5)
    p.box(-0.16, -1.55, h + 0.06, 0.16, -0.95, h + 0.17, DARK)
    p.flat([(-0.13, -0.98, h + 0.055), (0.13, -0.98, h + 0.055), (0.13, -1.52, h + 0.055), (-0.13, -1.52, h + 0.055)], WARM, "white", (0.11, E_LIGHT), [(1.6, 0)] * 4)
    p.pop()


def beacon(p, x, y, z, lod=0, color=rgb("#FF4040"), phase=0.0):
    """항공 장애등처럼 스스로 깜빡이는 빨간 등(정전과 무관)."""
    if lod > 1:
        return
    p.cyl(x, y, z, z + 0.16, 0.07, color, seg=6, em=(phase, E_BEACON), uv2=(1.0, 0))


def bench(p, x, y, rot=0.0, lod=0):
    if lod > 0:
        return
    p.push((x, y, 0), rot)
    p.box(-0.8, -0.22, 0.38, 0.8, 0.22, 0.45, rgb("#8A6B4A"), "siding")
    p.box(-0.8, 0.18, 0.45, 0.8, 0.24, 0.85, rgb("#8A6B4A"), "siding")
    p.box(-0.7, -0.18, 0, -0.62, 0.18, 0.38, DARK)
    p.box(0.62, -0.18, 0, 0.7, 0.18, 0.38, DARK)
    p.pop()


def car(p, x, y, rot=0.0, color=rgb("#C8CDD2"), lod=0, kind="sedan", lights=False):
    """주차된 자동차(건물 부지 장식용). 움직이는 차량은 models_vehicles 에서 따로 만든다."""
    p.push((x, y, 0), rot)
    L, W = (4.4, 1.8) if kind == "sedan" else (4.7, 1.9)
    hb = 0.75 if kind == "sedan" else 0.95
    p.box(-W / 2, -L / 2, 0.28, W / 2, L / 2, hb, color, lod=lod)
    c0, c1 = (-L / 2 + 1.0, L / 2 - 0.9) if kind == "sedan" else (-L / 2 + 0.9, L / 2 - 0.5)
    glass = rgb("#3B4A59")
    top = hb + (0.55 if kind == "sedan" else 0.62)
    p.wall((-W / 2 + 0.12, c0), (W / 2 - 0.12, c0), hb, top, "glass", glass, lod=2)
    p.wall((W / 2 - 0.12, c0), (W / 2 - 0.12, c1), hb, top, "glass", glass, lod=2)
    p.wall((W / 2 - 0.12, c1), (-W / 2 + 0.12, c1), hb, top, "glass", glass, lod=2)
    p.wall((-W / 2 + 0.12, c1), (-W / 2 + 0.12, c0), hb, top, "glass", glass, lod=2)
    p.flat([(-W / 2 + 0.12, c0, top), (W / 2 - 0.12, c0, top), (W / 2 - 0.12, c1, top), (-W / 2 + 0.12, c1, top)], color)
    if lod < 2:
        for sx in (-1, 1):
            for wy in (-L / 2 + 0.85, L / 2 - 0.85):
                p.push((sx * (W / 2 - 0.05), wy, 0.32), 0)
                p.tube((-0.11, 0, 0), (0.11, 0, 0), 0.32, DARK, 8)
                p.pop()
        em = (0.5, E_BEACON) if lights else (0.0, E_NONE)
        for sx in (-0.6, 0.6):
            p.flat([(sx - 0.18, -L / 2 - 0.01, 0.5), (sx + 0.18, -L / 2 - 0.01, 0.5), (sx + 0.18, -L / 2 - 0.01, 0.64), (sx - 0.18, -L / 2 - 0.01, 0.64)], rgb("#FFF3D0"), "white", em, [(1.2, 0)] * 4)
            p.flat([(sx + 0.18, L / 2 + 0.01, 0.5), (sx - 0.18, L / 2 + 0.01, 0.5), (sx - 0.18, L / 2 + 0.01, 0.62), (sx + 0.18, L / 2 + 0.01, 0.62)], rgb("#C0282C"), "white", em, [(0.6, 0)] * 4)
    p.pop()


def lot(p, x0, y0, x1, y1, band="paver", tint=rgb("#B4B8BB"), z=0.04):
    """건물 부지 바닥(도시 바닥보다 살짝 높다)."""
    step = 4.0
    y = y0
    while y < y1 - 1e-6:
        yy = min(y1, y + step)
        p.quad((x0, y, z), (x1, y, z), (x1, yy, z), (x0, yy, z), band, tint, x0 % 64, 0)
        y = yy
    p.wall((x0, y0), (x1, y0), 0, z, "white", tint, lod=2)
    p.wall((x1, y0), (x1, y1), 0, z, "white", tint, lod=2)
    p.wall((x1, y1), (x0, y1), 0, z, "white", tint, lod=2)
    p.wall((x0, y1), (x0, y0), 0, z, "white", tint, lod=2)


def parking_lines(p, x0, y0, count, rot=0.0, w=2.5, d=5.0, z=0.05):
    """주차 구획선."""
    p.push((x0, y0, 0), rot)
    t = 0.08
    for i in range(count + 1):
        xx = i * w
        p.quad((xx - t, 0, z), (xx + t, 0, z), (xx + t, d, z), (xx - t, d, z), "paint", (1, 1, 1), xx, 0)
    p.pop()


def fence(p, pts, h=1.2, lod=0, tint=rgb("#C9CCCF"), band="concrete", closed=False, t=0.16):
    """담장."""
    if lod > 1:
        return
    n = len(pts)
    for i in range(n if closed else n - 1):
        a, b = pts[i], pts[(i + 1) % n]
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        dx, dy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
        nx, ny = dy * t / 2, -dx * t / 2
        p.wall((a[0] + nx, a[1] + ny), (b[0] + nx, b[1] + ny), 0, h, band, tint, lod=2)
        p.wall((b[0] - nx, b[1] - ny), (a[0] - nx, a[1] - ny), 0, h, band, tint, lod=2)
        p.flat([(a[0] + nx, a[1] + ny, h), (b[0] + nx, b[1] + ny, h), (b[0] - nx, b[1] - ny, h), (a[0] - nx, a[1] - ny, h)], tuple(c * 1.05 for c in tint))
        p.flat([(a[0] - nx, a[1] - ny, 0), (a[0] - nx, a[1] - ny, h), (a[0] + nx, a[1] + ny, h), (a[0] + nx, a[1] + ny, 0)], tint)
        p.flat([(b[0] + nx, b[1] + ny, 0), (b[0] + nx, b[1] + ny, h), (b[0] - nx, b[1] - ny, h), (b[0] - nx, b[1] - ny, 0)], tint)
