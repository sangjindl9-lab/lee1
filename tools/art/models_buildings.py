"""건축물 모델. 모든 건물은 원점이 부지 중심이고 정면이 남쪽(-y, 도로 쪽)을 본다."""
import math

import props as pr
from kit import BANDS, E_BEACON, E_LIGHT, MPW, Part, rgb

REGISTRY = {}


def model(name, category="Buildings", **meta):
    def deco(fn):
        REGISTRY[name] = (fn, category, meta)
        return fn
    return deco


# 절제된 색상 팔레트
CREAM, IVORY, SAND = rgb("#E6DCC8"), rgb("#EFEBE2"), rgb("#D2C4A8")
GRAY, LIGHT, CHAR = rgb("#C4C8CB"), rgb("#DADDE0"), rgb("#3A424A")
BRICK, BRICK_D, BRICK_Y = rgb("#B4664E"), rgb("#7C5546"), rgb("#CDB48A")
TERRA, SLATE, NAVY = rgb("#A8614B"), rgb("#55616E"), rgb("#3F5268")
ROOF_GREEN, ROOF_GRAY = rgb("#6E9A78"), rgb("#9AA2A8")
WOOD, WOOD_D = rgb("#B08A62"), rgb("#7A5C43")
RED, BLUE, TEAL = rgb("#C23B36"), rgb("#2F5FA8"), rgb("#2E8C8A")
FRAME_W, FRAME_D = rgb("#E9EDF0"), rgb("#39424B")
GLASS, GLASS_D = rgb("#A9BDD0"), rgb("#6F8CA8")
GRASS_T, PAVE_T, ASPH_T = rgb("#7FA062"), rgb("#B4B8BB"), rgb("#C8CCD0")


def windows(length, floors, fh, w, h, sill, bay, margin=0.9, kind="win", first=0, skip=()):
    """층마다 같은 간격으로 창을 낸다. first 층부터, skip 에 든 (층, 칸)은 비운다."""
    n = max(1, int((length - 2 * margin + 1e-6) // bay))
    start = (length - n * bay) / 2 + (bay - w) / 2
    out = []
    for f in range(first, floors):
        for i in range(n):
            if (f, i) in skip:
                continue
            out.append((start + i * bay, f * fh + sill, w, h, kind))
    return out


def gable_roof(p, x0, y0, x1, y1, z, rise, over, band, tint, wall_band, wall_tint, lod=0, thick=0.14):
    """맞배지붕. 용마루는 x 방향."""
    ym = (y0 + y1) / 2
    ex0, ex1 = x0 - over, x1 + over
    ey0, ey1 = y0 - over, y1 + over
    slope = rise / (ym - y0)
    ze = z - over * slope
    zr = z + rise
    p.roof_quad((ex0, ey0, ze), (ex1, ey0, ze), (ex1, ym, zr), (ex0, ym, zr), band, tint)
    p.roof_quad((ex1, ey1, ze), (ex0, ey1, ze), (ex0, ym, zr), (ex1, ym, zr), band, tint)
    edge = tuple(c * 0.75 for c in tint)
    if lod < 2:                                               # 지붕 두께와 처마 밑
        p.flat([(ex0, ey0, ze - thick), (ex1, ey0, ze - thick), (ex1, ey0, ze), (ex0, ey0, ze)], edge)
        p.flat([(ex1, ey1, ze - thick), (ex0, ey1, ze - thick), (ex0, ey1, ze), (ex1, ey1, ze)], edge)
        for ex, sgn in ((ex0, -1), (ex1, 1)):
            a = [(ex, ey0, ze - thick), (ex, ym, zr - thick), (ex, ym, zr), (ex, ey0, ze)]
            b = [(ex, ym, zr - thick), (ex, ey1, ze - thick), (ex, ey1, ze), (ex, ym, zr)]
            p.flat(a if sgn < 0 else a[::-1], edge)
            p.flat(b if sgn < 0 else b[::-1], edge)
        under = tuple(c * 0.9 for c in wall_tint)
        p.flat([(ex0, ey0, ze - thick), (ex0, y0, z - thick), (ex1, y0, z - thick), (ex1, ey0, ze - thick)], under)
        p.flat([(ex1, ey1, ze - thick), (ex1, y1, z - thick), (ex0, y1, z - thick), (ex0, ey1, ze - thick)], under)
        p.tube((ex0, ym, zr + 0.03), (ex1, ym, zr + 0.03), 0.07, edge, 5)       # 용마루
    # 박공벽(삼각형)
    bb = BANDS[wall_band]
    vspan = bb["v1"] - bb["v0"]
    for xx, flip in ((x0, True), (x1, False)):
        pts = [(xx, y0, z), (xx, y1, z), (xx, ym, zr)]
        uvs = [(y0 / MPW, bb["v0"]), (y1 / MPW, bb["v0"]), (ym / MPW, bb["v0"] + vspan * min(1.0, rise / bb["metersH"]))]
        if flip:
            pts, uvs = [pts[1], pts[0], pts[2]], [uvs[1], uvs[0], uvs[2]]
        p.poly(pts, uvs, wall_tint)
    return zr


def hip_roof(p, x0, y0, x1, y1, z, rise, over, band, tint, lod=0, thick=0.14):
    """모임지붕(우진각)."""
    ex0, ex1, ey0, ey1 = x0 - over, x1 + over, y0 - over, y1 + over
    ym = (ey0 + ey1) / 2
    run = ym - ey0
    rx0, rx1 = ex0 + run, ex1 - run
    if rx1 < rx0:
        rx0 = rx1 = (ex0 + ex1) / 2
    zr = z + rise
    p.roof_quad((ex0, ey0, z), (ex1, ey0, z), (rx1, ym, zr), (rx0, ym, zr), band, tint)
    p.roof_quad((ex1, ey1, z), (ex0, ey1, z), (rx0, ym, zr), (rx1, ym, zr), band, tint)
    p.roof_quad((ex1, ey0, z), (ex1, ey1, z), (rx1, ym, zr), (rx1, ym, zr), band, tint)
    p.roof_quad((ex0, ey1, z), (ex0, ey0, z), (rx0, ym, zr), (rx0, ym, zr), band, tint)
    if lod < 2:
        edge = tuple(c * 0.75 for c in tint)
        p.wall((ex0, ey0), (ex1, ey0), z - thick, z, "white", edge, lod=2)
        p.wall((ex1, ey0), (ex1, ey1), z - thick, z, "white", edge, lod=2)
        p.wall((ex1, ey1), (ex0, ey1), z - thick, z, "white", edge, lod=2)
        p.wall((ex0, ey1), (ex0, ey0), z - thick, z, "white", edge, lod=2)
        p.flat([(ex0, ey1, z - thick), (ex1, ey1, z - thick), (ex1, ey0, z - thick), (ex0, ey0, z - thick)], edge)
    return zr


def flat_roof(p, x0, y0, x1, y1, z, tint=ROOF_GREEN, wall_tint=GRAY, parapet=0.7, t=0.22, lod=0, band="roofflat"):
    """평지붕과 난간벽(파라펫)."""
    if lod == 2:
        p.roof_quad((x0, y0, z + parapet), (x1, y0, z + parapet), (x1, y1, z + parapet), (x0, y1, z + parapet), band, tint, 4.0)
        for a, b in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))):
            p.wall(a, b, z, z + parapet, "white", wall_tint, lod=2)
        return z
    p.roof_quad((x0 + t, y0 + t, z + 0.02), (x1 - t, y0 + t, z + 0.02), (x1 - t, y1 - t, z + 0.02), (x0 + t, y1 - t, z + 0.02), band, tint, 4.0)
    top = tuple(min(1.0, c * 1.06) for c in wall_tint)
    zp = z + parapet
    for a, b in (((x0, y0), (x1, y0)), ((x1, y0), (x1, y1)), ((x1, y1), (x0, y1)), ((x0, y1), (x0, y0))):
        p.wall(a, b, z, zp, "white", wall_tint, lod=2)
    for a, b in (((x1 - t, y0 + t), (x0 + t, y0 + t)), ((x1 - t, y1 - t), (x1 - t, y0 + t)), ((x0 + t, y1 - t), (x1 - t, y1 - t)), ((x0 + t, y0 + t), (x0 + t, y1 - t))):
        p.wall(a, b, z, zp, "white", wall_tint, lod=2)
    p.flat([(x0, y0, zp), (x1, y0, zp), (x1 - t, y0 + t, zp), (x0 + t, y0 + t, zp)], top)
    p.flat([(x1, y0, zp), (x1, y1, zp), (x1 - t, y1 - t, zp), (x1 - t, y0 + t, zp)], top)
    p.flat([(x1, y1, zp), (x0, y1, zp), (x0 + t, y1 - t, zp), (x1 - t, y1 - t, zp)], top)
    p.flat([(x0, y1, zp), (x0, y0, zp), (x0 + t, y0 + t, zp), (x0 + t, y1 - t, zp)], top)
    return z


def block(p, lod, x0, y0, x1, y1, z0, floors, fh, band, tint, win=(1.5, 1.4, 0.9), bay=3.2, margin=0.9, front=None, back=None,
          side=True, frame=FRAME_W, glass=GLASS, win_kind="win", depth=0.14, sill=True, front_first=0):
    """네모난 건물 몸통. front/back 에 1층 개구부를 직접 줄 수 있다. 지붕 높이를 돌려준다."""
    z1 = z0 + floors * fh
    w, d = x1 - x0, y1 - y0
    wk = dict(lod=lod, frame=frame, glass=glass, depth=depth, sill=sill)
    f_ops = windows(w, floors, fh, win[0], win[1], win[2], bay, margin, win_kind, first=front_first if front is None else 1)
    if front:
        f_ops = list(front) + f_ops
    p.wall((x0, y0), (x1, y0), z0, z1, band, tint, f_ops, **wk)
    b_ops = windows(w, floors, fh, win[0], win[1], win[2], bay, margin, win_kind, first=0 if back is None else 1)
    if back:
        b_ops = list(back) + b_ops
    p.wall((x1, y1), (x0, y1), z0, z1, band, tint, b_ops, **wk)
    s_ops = windows(d, floors, fh, win[0] * 0.8, win[1], win[2], bay, margin + 0.3, win_kind) if side else []
    p.wall((x1, y0), (x1, y1), z0, z1, band, tint, s_ops, **wk)
    p.wall((x0, y1), (x0, y0), z0, z1, band, tint, s_ops, **wk)
    return z1


def canopy(p, x0, x1, y, z, depth=1.4, tint=CHAR, lod=0, posts=True):
    """출입구 캐노피(남쪽으로 뻗는다)."""
    if lod == 2:
        return
    p.box(x0, y - depth, z, x1, y, z + 0.14, tint, lod=2)
    if posts and lod == 0:
        for xx in (x0 + 0.08, x1 - 0.08):
            p.tube((xx, y - depth + 0.1, 0), (xx, y - depth + 0.1, z), 0.05, pr.STEEL, 5, "metal")


def steps(p, x0, x1, y, n=2, rise=0.16, run=0.3, tint=pr.CONCRETE, lod=0):
    if lod == 2:
        return
    for i in range(n):
        p.box(x0, y - run * (n - i), 0, x1, y, rise * (i + 1), tint, "concrete", lod=2)


def roof_kit(p, lod, x0, y0, x1, y1, z, tanks=1, acs=2, vents=2, ant=True, bulkhead=True, tank_color=None):
    """평지붕 위 시설물(옥탑·물탱크·실외기·환기구·안테나)."""
    r = p.rng
    if bulkhead and lod < 2:
        bx, by = x1 - 3.4, y1 - 3.4
        p.wall((bx, by), (bx + 2.6, by), z, z + 2.5, "plaster", LIGHT, [(0.7, 0.0, 0.9, 2.0, "door")], lod=lod)
        p.wall((bx + 2.6, by), (bx + 2.6, by + 2.6), z, z + 2.5, "plaster", LIGHT, lod=lod)
        p.wall((bx + 2.6, by + 2.6), (bx, by + 2.6), z, z + 2.5, "plaster", LIGHT, lod=lod)
        p.wall((bx, by + 2.6), (bx, by), z, z + 2.5, "plaster", LIGHT, lod=lod)
        p.box(bx - 0.15, by - 0.15, z + 2.5, bx + 2.75, by + 2.75, z + 2.62, GRAY, lod=2)
        if tanks:
            pr.water_tank(p, bx + 1.3, by + 1.3, z + 2.62, tank_color or rgb("#E2B93B"), lod)
            tanks -= 1
    for i in range(tanks):
        pr.water_tank(p, x0 + 1.6 + i * 1.8, y1 - 1.6, z, tank_color or (rgb("#E2B93B") if r.random() < 0.6 else rgb("#4C78B8")), lod)
    for i in range(acs):
        pr.ac_unit(p, x0 + 1.2 + i * 1.1, y0 + 1.0, z, 0, lod)
    for i in range(vents):
        pr.vent(p, x0 + (x1 - x0) * (0.35 + 0.2 * i), y0 + (y1 - y0) * 0.55, z, lod)
    if ant:
        pr.antenna(p, x0 + 0.8, y1 - 0.8, z, 2.4, lod)


# ══ 주택 ═════════════════════════════════════════════════════════════════════
@model("house_a", lot=(14, 13), demand=5, label="bld.house")
def house_a(m, lod):
    """단독주택: 1층 맞배지붕, 현관 캐노피, 굴뚝, 마당."""
    p = Part()
    pr.lot(p, -7, -6.5, 7, 6.5, "grass", GRASS_T)
    p.quad((-0.9, -6.5, 0.05), (0.9, -6.5, 0.05), (0.9, -2.8, 0.05), (-0.9, -2.8, 0.05), "paver", PAVE_T)
    x0, y0, x1, y1, z1 = -4.5, -2.5, 4.5, 4.0, 2.9
    p.box(x0 - 0.1, y0 - 0.1, 0, x1 + 0.1, y1 + 0.1, 0.3, pr.CONCRETE, "concrete", faces="nsew", lod=2)
    front = [(1.0, 0.75, 1.7, 1.3, "win"), (3.95, 0.02, 1.1, 2.15, "door"), (6.2, 0.75, 1.7, 1.3, "win")]
    p.wall((x0, y0), (x1, y0), 0.3, z1, "plaster", CREAM, front, lod=lod)
    p.wall((x1, y0), (x1, y1), 0.3, z1, "plaster", CREAM, [(2.2, 0.8, 1.4, 1.2, "win")], lod=lod)
    p.wall((x1, y1), (x0, y1), 0.3, z1, "plaster", CREAM, [(1.2, 0.8, 1.4, 1.2, "win"), (5.8, 1.1, 0.8, 0.7, "win")], lod=lod)
    p.wall((x0, y1), (x0, y0), 0.3, z1, "plaster", CREAM, [(2.6, 0.8, 1.4, 1.2, "win")], lod=lod)
    zr = gable_roof(p, x0, y0, x1, y1, z1, 2.1, 0.55, "rooftile", TERRA, "plaster", CREAM, lod)
    pr.chimney(p, 2.6, 2.2, z1 + 0.6, zr + 0.5, lod)
    canopy(p, -1.2, 1.2, y0, 2.45, 1.3, SLATE, lod)
    steps(p, -1.0, 1.0, y0, 2, lod=lod)
    pr.wall_lamp(p, 1.0, y0, 2.1, (0, -1), lod)
    pr.ac_unit(p, x1 + 0.45, 0.5, 0.04, 90, lod)
    pr.downpipe(p, x0 + 0.1, y0 - 0.05, 0.3, z1, lod)
    pr.downpipe(p, x1 - 0.1, y1 + 0.05, 0.3, z1, lod)
    pr.dish(p, x1 - 0.8, y1 - 0.2, z1 + 1.0, 200, lod)
    pr.fence(p, [(-0.9, -6.4), (-6.9, -6.4), (-6.9, 6.4), (6.9, 6.4), (6.9, -6.4), (0.9, -6.4)], 0.9, lod, IVORY, "brick")
    pr.tree(p, -5.2, -4.0, 0, 0.9, lod)
    pr.shrub(p, 4.5, -4.8, 1.0, lod); pr.shrub(p, 5.4, -4.2, 0.8, lod); pr.shrub(p, -2.8, -3.1, 0.7, lod)
    m.anchor("service", (x1, y0 + 0.3, z1 - 0.2)); m.anchor("door", (0, y0 - 1.5, 0)); m.meta["height"] = zr
    return [p]


@model("house_b", lot=(14, 13), demand=6, label="bld.house")
def house_b(m, lod):
    """2층 단독주택: 벽돌 1층, 발코니, 차고, 모임지붕."""
    p = Part()
    pr.lot(p, -7, -6.5, 7, 6.5, "grass", GRASS_T)
    p.quad((1.2, -6.5, 0.05), (5.2, -6.5, 0.05), (5.2, -2.9, 0.05), (1.2, -2.9, 0.05), "paver", PAVE_T)
    x0, y0, x1, y1 = -5.0, -2.9, 5.2, 4.2
    f1, f2 = 3.0, 5.9
    front1 = [(0.9, 0.05, 1.1, 2.2, "door"), (2.6, 0.8, 2.0, 1.3, "win"), (6.4, 0.05, 3.2, 2.3, "gar")]
    p.wall((x0, y0), (x1, y0), 0, f1, "brick", BRICK, front1, lod=lod, frame=FRAME_D)
    p.wall((x1, y0), (x1, y1), 0, f1, "brick", BRICK, [(2.5, 0.9, 1.4, 1.2, "win")], lod=lod, frame=FRAME_D)
    p.wall((x1, y1), (x0, y1), 0, f1, "brick", BRICK, [(1.5, 0.9, 1.5, 1.2, "win"), (6.5, 0.9, 1.5, 1.2, "win")], lod=lod, frame=FRAME_D)
    p.wall((x0, y1), (x0, y0), 0, f1, "brick", BRICK, [(2.5, 0.9, 1.4, 1.2, "win")], lod=lod, frame=FRAME_D)
    # 2층은 조금 들여 쌓고 앞쪽은 발코니
    u0, v0, u1, v1 = x0, y0 + 1.5, x1, y1
    p.wall((u0, v0), (u1, v0), f1, f2, "plaster", IVORY, [(0.8, 0.05, 1.8, 2.1, "shop"), (4.2, 0.8, 1.6, 1.3, "win"), (7.2, 0.8, 1.6, 1.3, "win")], lod=lod, frame=FRAME_D)
    p.wall((u1, v0), (u1, v1), f1, f2, "plaster", IVORY, [(1.6, 0.8, 1.4, 1.3, "win")], lod=lod, frame=FRAME_D)
    p.wall((u1, v1), (u0, v1), f1, f2, "plaster", IVORY, [(1.5, 0.8, 1.5, 1.3, "win"), (6.5, 0.8, 1.5, 1.3, "win")], lod=lod, frame=FRAME_D)
    p.wall((u0, v1), (u0, v0), f1, f2, "plaster", IVORY, [(1.6, 0.8, 1.4, 1.3, "win")], lod=lod, frame=FRAME_D)
    p.box(x0, y0, f1, x1, v0, f1 + 0.12, GRAY, "concrete", faces="snewt", lod=2)
    pr.railing(p, [(x0 + 0.05, v0), (x0 + 0.05, y0 + 0.05), (x1 - 0.05, y0 + 0.05), (x1 - 0.05, v0)], f1 + 0.12, 1.0, lod, CHAR)
    zr = hip_roof(p, u0, v0, u1, v1, f2, 1.7, 0.5, "metalroof", SLATE, lod)
    pr.wall_lamp(p, x0 + 2.3, y0, 2.3, (0, -1), lod)
    pr.ac_unit(p, x0 - 0.45, 1.0, 0.04, 90, lod)
    pr.downpipe(p, x1 - 0.1, y0 - 0.05, 0, f2, lod)
    pr.car(p, 3.2, -4.8, 0, rgb("#3D4B5C"), lod)
    pr.fence(p, [(1.2, -6.4), (-6.9, -6.4), (-6.9, 6.4), (6.9, 6.4), (6.9, -6.4), (5.2, -6.4)], 1.0, lod, GRAY, "concrete")
    pr.tree(p, -5.3, -4.4, 2, 0.85, lod); pr.shrub(p, -3.2, -5.0, 0.9, lod); pr.shrub(p, -1.8, -4.6, 0.7, lod)
    m.anchor("service", (x0, y0 + 0.3, f2 - 0.3)); m.anchor("door", (x0 + 1.5, y0 - 1.5, 0)); m.meta["height"] = zr
    return [p]


@model("country_house", lot=(18, 16), demand=7, label="bld.country")
def country_house(m, lod):
    """전원주택: 목재 외벽, 가파른 금속지붕, 넓은 데크, 침엽수."""
    p = Part()
    pr.lot(p, -9, -8, 9, 8, "grass", rgb("#86A868"))
    x0, y0, x1, y1, z1 = -5.5, -2.0, 4.0, 4.5, 3.0
    front = [(0.8, 0.3, 2.6, 2.2, "shop"), (4.2, 0.05, 1.1, 2.2, "door"), (6.3, 0.8, 2.2, 1.4, "win")]
    p.wall((x0, y0), (x1, y0), 0.35, z1, "siding", WOOD, front, lod=lod, frame=FRAME_D)
    p.wall((x1, y0), (x1, y1), 0.35, z1, "siding", WOOD, [(2.4, 0.8, 1.6, 1.3, "win")], lod=lod, frame=FRAME_D)
    p.wall((x1, y1), (x0, y1), 0.35, z1, "siding", WOOD, [(1.4, 0.8, 1.6, 1.3, "win"), (6.0, 0.8, 1.6, 1.3, "win")], lod=lod, frame=FRAME_D)
    p.wall((x0, y1), (x0, y0), 0.35, z1, "siding", WOOD, [(2.4, 0.8, 1.6, 1.3, "win")], lod=lod, frame=FRAME_D)
    p.box(x0 - 0.1, y0 - 0.1, 0, x1 + 0.1, y1 + 0.1, 0.35, rgb("#8C8F92"), "concrete", faces="nsew", lod=2)
    zr = gable_roof(p, x0, y0, x1, y1, z1, 3.1, 0.7, "metalroof", CHAR, "siding", WOOD, lod)
    # 데크
    p.box(x0 - 0.4, y0 - 3.2, 0.0, x1 + 0.4, y0, 0.32, WOOD_D, "siding", top=WOOD, top_band="siding", lod=2)
    pr.railing(p, [(x0 - 0.35, y0 - 0.05), (x0 - 0.35, y0 - 3.15), (-2.2, y0 - 3.15)], 0.32, 0.95, lod, WOOD_D)
    pr.railing(p, [(0.6, y0 - 3.15), (x1 + 0.35, y0 - 3.15), (x1 + 0.35, y0 - 0.05)], 0.32, 0.95, lod, WOOD_D)
    steps(p, -2.1, 0.5, y0 - 3.2, 2, lod=lod, tint=WOOD_D)
    pr.chimney(p, -3.4, 2.6, z1 + 1.0, zr + 0.7, lod, rgb("#8F8A84"))
    pr.wall_lamp(p, 0.6, y0, 2.4, (0, -1), lod)
    pr.ac_unit(p, x1 + 0.45, 2.0, 0.04, 90, lod)
    p.box(5.6, 2.0, 0.04, 7.8, 4.6, 2.2, WOOD_D, "siding", top=CHAR, lod=lod)      # 창고
    if lod < 2:
        p.wall((5.6, 2.0), (7.8, 2.0), 0.04, 2.2, "siding", WOOD_D, [(0.6, 0.0, 1.0, 1.9, "door")], lod=lod)
    pr.car(p, 6.5, -4.5, 12, rgb("#B9532F"), lod, "suv")
    for (tx, ty, k) in ((-7.4, 5.6, 1), (-6.0, 6.6, 1), (7.6, 6.4, 1), (-7.6, -5.0, 0), (2.5, 6.8, 1)):
        pr.tree(p, tx, ty, k, 1.0, lod)
    pr.shrub(p, -4.0, -6.2, 1.0, lod); pr.shrub(p, 3.0, -6.0, 0.8, lod)
    m.anchor("service", (x1, y0 + 0.3, z1 - 0.2)); m.anchor("door", (-0.8, y0 - 4.5, 0)); m.meta["height"] = zr
    return [p]


# ══ 공동주택 ═════════════════════════════════════════════════════════════════
@model("villa", lot=(18, 16), demand=24, label="bld.villa")
def villa(m, lod, tint=None, floors=3):
    """빌라(다세대): 필로티 주차장 위에 3개 층, 초록 방수 옥상과 노란 물탱크."""
    p = Part()
    pr.lot(p, -9, -8, 9, 8, "paver", PAVE_T)
    tint = tint or BRICK_Y
    x0, y0, x1, y1 = -6.5, -5.0, 6.5, 5.5
    zp, fh = 2.8, 2.8
    # 필로티: 기둥과 계단실
    for cx in (x0 + 0.3, -2.2, 2.2, x1 - 0.3):
        for cy in (y0 + 0.3, y1 - 0.3):
            p.box(cx - 0.3, cy - 0.3, 0, cx + 0.3, cy + 0.3, zp, GRAY, "concrete", faces="nsew", lod=2)
    p.wall((-1.6, 1.5), (1.6, 1.5), 0, zp, "tile", LIGHT, [(1.0, 0.02, 1.2, 2.2, "door")], lod=lod, frame=FRAME_D)
    p.wall((1.6, 1.5), (1.6, y1), 0, zp, "tile", LIGHT, lod=lod)
    p.wall((-1.6, y1), (-1.6, 1.5), 0, zp, "tile", LIGHT, lod=lod)
    p.wall((1.6, y1), (-1.6, y1), 0, zp, "tile", LIGHT, lod=lod)
    p.flat([(x0, y1, zp), (x1, y1, zp), (x1, y0, zp), (x0, y0, zp)], rgb("#9EA4A9"))               # 필로티 천장
    pr.parking_lines(p, x0 + 0.9, y0 + 0.4, 2, 0, 2.5, 4.6)
    pr.parking_lines(p, 2.6, y0 + 0.4, 1, 0, 2.5, 4.6)
    pr.car(p, x0 + 2.2, y0 + 2.7, 180, rgb("#D9DCDF"), lod)
    pr.car(p, 3.9, y0 + 2.7, 180, rgb("#27303A"), lod)
    pr.wall_lamp(p, 0.0, 1.5, 2.45, (0, -1), lod, 1.3)
    skip = {(f, 2) for f in range(floors)}
    f_ops = windows(x1 - x0, floors, fh, 2.0, 1.5, 0.85, 3.1, 0.6, "win", skip=skip)
    f_ops += [((x1 - x0) / 2 - 0.5, f * fh + 0.9, 1.0, 1.3, "win") for f in range(floors)]                     # 계단실 창
    wk = dict(lod=lod, frame=FRAME_W, glass=GLASS)
    p.wall((x0, y0), (x1, y0), zp, zp + floors * fh, "tile", tint, f_ops, **wk)
    p.wall((x1, y1), (x0, y1), zp, zp + floors * fh, "tile", tint, windows(x1 - x0, floors, fh, 1.4, 1.3, 0.95, 3.1, 0.6), **wk)
    s_ops = windows(y1 - y0, floors, fh, 1.2, 1.3, 0.95, 3.4, 1.0)
    p.wall((x1, y0), (x1, y1), zp, zp + floors * fh, "tile", tint, s_ops, **wk)
    p.wall((x0, y1), (x0, y0), zp, zp + floors * fh, "tile", tint, s_ops, **wk)
    z1 = zp + floors * fh
    p.box(x0 - 0.06, y0 - 0.06, zp - 0.2, x1 + 0.06, y1 + 0.06, zp, rgb("#8E959B"), "concrete", faces="nsew", lod=2)   # 띠장
    flat_roof(p, x0, y0, x1, y1, z1, ROOF_GREEN, tint, 0.9, lod=lod)
    roof_kit(p, lod, x0, y0, x1, y1, z1, tanks=1, acs=3, vents=1)
    if lod == 0:                                                                                          # 벽에 매단 실외기와 가스 배관
        for f in range(floors):
            pr.ac_unit(p, x1 + 0.2, y0 + 2.0, zp + f * fh + 0.3, 90, lod)
        pr.downpipe(p, x0 + 0.15, y0 - 0.06, zp, z1, lod)
        pr.downpipe(p, x1 - 0.15, y1 + 0.06, 0, z1, lod)
    pr.fence(p, [(-8.9, -2.0), (-8.9, 7.9), (8.9, 7.9), (8.9, -2.0)], 1.3, lod, GRAY)
    pr.tree(p, -7.8, 6.6, 0, 0.8, lod); pr.shrub(p, 7.6, -6.6, 0.9, lod)
    m.anchor("service", (x0, y0 + 0.4, z1 - 0.4)); m.anchor("door", (0, -6.5, 0)); m.meta["height"] = z1 + 3.0
    return [p]


@model("villa_b", lot=(18, 16), demand=22, label="bld.villa")
def villa_b(m, lod):
    return villa(m, lod, rgb("#C9B8A8"), 3)


@model("apartment", lot=(46, 24), demand=160, label="bld.apartment")
def apartment(m, lod, floors=12, tint=None, accent=None):
    """판상형 아파트: 넓은 발코니 창, 계단실 코어, 옥상 물탱크실."""
    p = Part()
    pr.lot(p, -23, -12, 23, 12, "paver", PAVE_T)
    tint = tint or IVORY
    accent = accent or rgb("#6F8FA8")
    x0, y0, x1, y1, fh = -18.0, -5.5, 18.0, 5.5, 2.75
    z1 = floors * fh
    wk = dict(lod=lod, frame=FRAME_W, glass=GLASS)
    # 남쪽: 세대마다 넓은 발코니 창 2칸 + 코어 창
    f_ops, cores = [], (-9.0, 9.0)
    for f in range(floors):
        zz = f * fh
        for cxm in cores:
            for sgn in (-1, 1):
                base = cxm + sgn * 1.6 - x0
                for k in range(2):
                    u = base + (k * 3.4 if sgn > 0 else -(k * 3.4) - 3.0)
                    f_ops.append((u, zz + 0.45, 3.0, 1.9, "shop" if lod == 0 else "win"))
            if f > 0:
                f_ops.append((cxm - 0.6 - x0, zz + 0.9, 1.2, 1.2, "win"))
    for cxm in cores:
        f_ops.append((cxm - 0.9 - x0, 0.02, 1.8, 2.3, "door"))
    p.wall((x0, y0), (x1, y0), 0, z1, "plaster", tint, f_ops, **wk)
    p.wall((x1, y1), (x0, y1), 0, z1, "plaster", tint, windows(x1 - x0, floors, fh, 1.6, 1.3, 0.95, 3.0, 1.2), **wk)
    p.wall((x1, y0), (x1, y1), 0, z1, "plaster", accent, [], **wk)
    p.wall((x0, y1), (x0, y0), 0, z1, "plaster", accent, [], **wk)
    if lod < 2:                                                   # 층 사이 띠와 코어 돌출부
        for cxm in cores:
            p.box(cxm - 1.3, y0 - 0.35, z1, cxm + 1.3, y0 + 2.0, z1 + 2.9, tint, "plaster", lod=2)
            canopy(p, cxm - 1.5, cxm + 1.5, y0, 2.6, 1.8, accent, lod, posts=False)
        for f in range(1, floors, 3):
            p.box(x0 - 0.04, y0 - 0.05, f * fh - 0.12, x1 + 0.04, y0, f * fh, tuple(c * 0.88 for c in tint), faces="st", lod=2)
    flat_roof(p, x0, y0, x1, y1, z1, ROOF_GRAY, tint, 1.1, lod=lod)
    if lod < 2:
        for cxm in cores:
            p.box(cxm - 3.0, 0.5, z1, cxm + 3.0, 4.6, z1 + 3.2, tint, "plaster", top=ROOF_GRAY, lod=2)     # 옥상 기계실
            pr.water_tank(p, cxm - 1.2, 2.5, z1 + 3.2, rgb("#D8DCE0"), lod)
            pr.water_tank(p, cxm + 1.2, 2.5, z1 + 3.2, rgb("#D8DCE0"), lod)
            pr.antenna(p, cxm, 4.2, z1 + 3.2, 3.0, lod)
        pr.beacon(p, x0 + 0.5, y1 - 0.5, z1 + 1.1, lod, phase=0.0)
        pr.beacon(p, x1 - 0.5, y1 - 0.5, z1 + 1.1, lod, phase=0.5)
    # 단지: 주차장, 나무, 가로등
    p.quad((-22, -11.5, 0.05), (22, -11.5, 0.05), (22, -7.0, 0.05), (-22, -7.0, 0.05), "asphalt", ASPH_T)
    pr.parking_lines(p, -21, -11.4, 16, 0, 2.6, 4.4)
    cols = [rgb("#D9DCDF"), rgb("#27303A"), rgb("#8C2F2B"), rgb("#3D5A80"), rgb("#B9BEC4"), rgb("#1F2429")]
    for i, slot in enumerate((0, 1, 3, 4, 6, 8, 9, 11, 13, 14)):
        pr.car(p, -21 + 1.3 + slot * 2.6, -9.2, 180 if i % 3 else 0, cols[i % len(cols)], lod)
    for tx in (-21, -14, -3, 3, 14, 21):
        pr.tree(p, tx, 9.5, 0 if tx % 2 else 2, 1.0, lod)
    pr.hedge(p, -22.5, 7.6, 22.5, 8.2, 0.7, lod)
    pr.street_lamp(p, -12, -6.6, 0, 5.0, lod); pr.street_lamp(p, 12, -6.6, 0, 5.0, lod)
    m.anchor("service", (x0, y0 + 0.5, 3.2)); m.anchor("door", (-9, -7, 0)); m.meta["height"] = z1 + 6
    return [p]


@model("apartment_b", lot=(46, 24), demand=130, label="bld.apartment")
def apartment_b(m, lod):
    return apartment(m, lod, 9, rgb("#E4DDD0"), rgb("#B07A5A"))


@model("apartment_tall", lot=(34, 34), demand=320, label="bld.highrise")
def apartment_tall(m, lod):
    """고층 아파트(탑상형 22층): 모서리 발코니, 옥상 장식 구조물과 항공 장애등."""
    p = Part()
    pr.lot(p, -17, -17, 17, 17, "paver", PAVE_T)
    floors, fh = 22, 2.8
    z1 = floors * fh
    x0, y0, x1, y1 = -10.0, -10.0, 10.0, 10.0
    tint, accent = rgb("#E9E6DF"), rgb("#55708A")
    wk = dict(lod=lod, frame=FRAME_D, glass=GLASS_D)
    for (a, b, main) in (((x0, y0), (x1, y0), True), ((x1, y0), (x1, y1), False), ((x1, y1), (x0, y1), True), ((x0, y1), (x0, y0), False)):
        ops = []
        for f in range(floors):
            zz = f * fh
            if f == 0 and main and a[1] == y0:
                ops.append((8.8, 0.02, 2.4, 2.4, "door"))
                continue
            if main:
                ops += [(1.0, zz + 0.45, 3.4, 1.9, "shop" if lod == 0 else "win"), (5.4, zz + 0.9, 1.5, 1.3, "win"), (8.6, zz + 0.9, 2.8, 1.3, "win"),
                        (13.1, zz + 0.9, 1.5, 1.3, "win"), (15.6, zz + 0.45, 3.4, 1.9, "shop" if lod == 0 else "win")]
            else:
                ops += [(1.2, zz + 0.9, 1.6, 1.3, "win"), (5.0, zz + 0.9, 1.6, 1.3, "win"), (13.4, zz + 0.9, 1.6, 1.3, "win"), (17.2, zz + 0.9, 1.6, 1.3, "win")]
        p.wall(a, b, 0, z1, "plaster", tint if main else accent, ops, **wk)
    if lod < 2:
        for cx, cy in ((x0, y0), (x1, y0), (x1, y1), (x0, y1)):                       # 모서리 세로 띠
            p.box(cx - 0.35, cy - 0.35, 0, cx + 0.35, cy + 0.35, z1 + 2.2, accent, "plaster", lod=2)
    flat_roof(p, x0, y0, x1, y1, z1, ROOF_GRAY, tint, 1.2, lod=lod)
    p.box(-5, -5, z1, 5, 5, z1 + 4.2, tint, "plaster", top=ROOF_GRAY, lod=2)
    if lod < 2:
        for sx in (-1, 1):                                                               # 옥상 장식 프레임
            p.box(sx * 7.5 - 0.25, -8, z1 + 1.2, sx * 7.5 + 0.25, 8, z1 + 5.2, accent, lod=2)
        p.box(-7.75, -0.3, z1 + 4.7, 7.75, 0.3, z1 + 5.2, accent, lod=2)
        pr.antenna(p, 0, 0, z1 + 4.2, 4.5, lod)
        for i, (bx, by) in enumerate(((x0 + 0.4, y0 + 0.4), (x1 - 0.4, y0 + 0.4), (x1 - 0.4, y1 - 0.4), (x0 + 0.4, y1 - 0.4))):
            pr.beacon(p, bx, by, z1 + 2.2, lod, phase=i * 0.25)
        canopy(p, -2.0, 2.0, y0, 2.8, 2.4, accent, lod)
    for (tx, ty, k) in ((-14, -14, 0), (14, -14, 2), (-14, 14, 0), (14, 14, 0), (-14, 0, 2), (14, 0, 0)):
        pr.tree(p, tx, ty, k, 1.1, lod)
    pr.street_lamp(p, -6, -12.5, 0, 5.0, lod); pr.street_lamp(p, 6, -12.5, 0, 5.0, lod)
    pr.bench(p, -4, -14, 0, lod); pr.bench(p, 4, -14, 0, lod)
    m.anchor("service", (x0, y0 + 0.5, 3.4)); m.anchor("door", (0, -12, 0)); m.meta["height"] = z1 + 6
    return [p]


# ══ 상업·업무 ════════════════════════════════════════════════════════════════
@model("convenience", lot=(14, 12), demand=12, label="bld.cvs")
def convenience(m, lod):
    """편의점: 통유리 정면, 밝은 간판, 파라솔 테이블."""
    p = Part()
    pr.lot(p, -7, -6, 7, 6, "paver", PAVE_T)
    x0, y0, x1, y1, z1 = -5.0, -2.5, 5.0, 4.5, 3.6
    front = [(0.5, 0.25, 4.6, 2.35, "shop"), (5.5, 0.02, 1.6, 2.5, "door"), (7.5, 0.25, 2.0, 2.35, "shop")]
    p.wall((x0, y0), (x1, y0), 0, z1, "plaster", IVORY, front, lod=lod, frame=FRAME_D, glass=rgb("#C9D8E4"))
    p.wall((x1, y0), (x1, y1), 0, z1, "plaster", IVORY, [(0.6, 0.25, 2.6, 2.35, "shop")], lod=lod, frame=FRAME_D, glass=rgb("#C9D8E4"))
    p.wall((x1, y1), (x0, y1), 0, z1, "plaster", IVORY, [(7.6, 0.02, 1.0, 2.1, "door")], lod=lod)
    p.wall((x0, y1), (x0, y0), 0, z1, "plaster", IVORY, lod=lod)
    p.sign((x0 + 0.2, y0), (x1 - 0.2, y0), 2.75, 3.5, "cvs", 0.1, 1.5)
    p.sign((x1, y0 + 0.3), (x1, y0 + 4.3), 2.75, 3.5, "cvs", 0.1, 1.5)
    flat_roof(p, x0, y0, x1, y1, z1, ROOF_GRAY, IVORY, 0.5, lod=lod)
    roof_kit(p, lod, x0, y0, x1, y1, z1, tanks=0, acs=3, vents=2, ant=False, bulkhead=False)
    if lod == 0:                                                   # 파라솔 테이블, 아이스크림 냉동고
        p.cyl(-3.6, -4.4, 0, 0.72, 0.5, rgb("#D8DCE0"), seg=10)
        p.tube((-3.6, -4.4, 0.7), (-3.6, -4.4, 2.3), 0.03, pr.STEEL, 4, "metal")
        p.cyl(-3.6, -4.4, 2.1, 2.45, 1.3, rgb("#2E8C5A"), r1=0.05, seg=8, cap=False, bottom=True)
        p.box(2.6, -3.3, 0.04, 4.4, -2.6, 0.95, rgb("#E9EDF0"), top=rgb("#9FC4E0"))
    pr.parking_lines(p, -6.6, -5.9, 2, 0, 2.5, 3.0)
    pr.car(p, 5.4, -4.5, 90, rgb("#C8CDD2"), lod)
    m.anchor("service", (x0, y1 - 0.4, z1 - 0.2)); m.anchor("door", (1.3, -4, 0)); m.meta["height"] = z1 + 1
    return [p]


@model("shop_row", lot=(24, 14), demand=45, label="bld.shops")
def shop_row(m, lod):
    """상가 건물(3층): 층마다 가게 간판이 빼곡한 한국식 근린상가."""
    p = Part()
    pr.lot(p, -12, -7, 12, 7, "paver", PAVE_T)
    x0, y0, x1, y1, fh = -10.0, -3.5, 10.0, 5.0, 3.5
    z1 = fh * 3
    gl = rgb("#C3D2DE")
    front = []
    for i in range(4):
        u = 0.5 + i * 4.9
        front += [(u, 0.25, 2.9, 2.4, "shop"), (u + 3.1, 0.02, 1.2, 2.5, "door")]
    for f in (1, 2):
        for i in range(4):
            front.append((0.6 + i * 4.9, f * fh + 0.7, 3.9, 1.9, "shop"))
    p.wall((x0, y0), (x1, y0), 0, z1, "tile", rgb("#D5D0C6"), front, lod=lod, frame=FRAME_D, glass=gl)
    p.wall((x1, y0), (x1, y1), 0, z1, "tile", rgb("#D5D0C6"), windows(y1 - y0, 3, fh, 1.6, 1.6, 0.9, 3.6, 1.0), lod=lod, frame=FRAME_D)
    p.wall((x1, y1), (x0, y1), 0, z1, "tile", rgb("#C4BFB6"), windows(x1 - x0, 3, fh, 1.4, 1.3, 1.0, 3.3, 1.0), lod=lod)
    p.wall((x0, y1), (x0, y0), 0, z1, "tile", rgb("#D5D0C6"), windows(y1 - y0, 3, fh, 1.6, 1.6, 0.9, 3.6, 1.0), lod=lod, frame=FRAME_D)
    signs = [["cafe", "pharmacy", "bakery", "bank"], ["chicken", "pc", "cafe", "pharmacy"], ["pc", "bank", "chicken", "bakery"]]
    for f in range(3):
        for i in range(4):
            u = x0 + 0.5 + i * 4.9
            p.sign((u, y0), (u + 4.1, y0), f * fh + 2.72, f * fh + 3.42, signs[f][i], 0.12, 1.3)
    if lod < 2:                                                   # 세로 돌출 간판
        for i, sid in enumerate(("pharmacy", "pc")):
            sx = x1 if i == 0 else x0
            p.box(sx - 0.1, y0 - 1.0, 3.8, sx + 0.1, y0 - 0.1, 8.6, rgb("#2A3038"), lod=2)
            p.sign((sx - 0.11, y0 - 0.1), (sx - 0.11, y0 - 1.0), 6.9, 7.35, sid, 0.02, 1.2)
            p.sign((sx + 0.11, y0 - 1.0), (sx + 0.11, y0 - 0.1), 6.9, 7.35, sid, 0.02, 1.2)
    flat_roof(p, x0, y0, x1, y1, z1, ROOF_GREEN, rgb("#D5D0C6"), 0.9, lod=lod)
    roof_kit(p, lod, x0, y0, x1, y1, z1, tanks=2, acs=5, vents=3)
    pr.street_lamp(p, -11, -6.3, 0, 5.5, lod); pr.tree(p, 11, -6.0, 2, 0.8, lod)
    m.anchor("service", (x1, y1 - 0.5, z1 - 0.3)); m.anchor("door", (0, -5.5, 0)); m.meta["height"] = z1 + 3
    return [p]


@model("office", lot=(30, 26), demand=140, label="bld.office")
def office(m, lod, floors=8):
    """오피스 빌딩: 층마다 이어진 띠창, 로비, 옥상 설비와 간판."""
    p = Part()
    pr.lot(p, -15, -13, 15, 13, "paver", rgb("#C2C6C9"))
    x0, y0, x1, y1, fh = -11.0, -8.0, 11.0, 8.0, 3.6
    z1 = 4.6 + (floors - 1) * fh
    gl = rgb("#7F9DB8")
    wk = dict(lod=lod, frame=FRAME_D, glass=gl, depth=0.1, sill=False)
    for (a, b, is_front) in (((x0, y0), (x1, y0), True), ((x1, y0), (x1, y1), False), ((x1, y1), (x0, y1), False), ((x0, y1), (x0, y0), False)):
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        ops = []
        n = int((length - 1.0) / 2.6)
        st = (length - n * 2.6) / 2
        for f in range(1, floors):
            zz = 4.6 + (f - 1) * fh
            for i in range(n):
                ops.append((st + i * 2.6 + 0.1, zz + 0.9, 2.4, 2.1, "win"))
        if is_front:
            ops += [(1.2, 0.3, 6.6, 3.4, "shop"), (8.6, 0.02, 4.8, 3.7, "shop"), (14.2, 0.3, 6.6, 3.4, "shop")]
        else:
            for i in range(n):
                ops.append((st + i * 2.6 + 0.1, 1.0, 2.4, 2.6, "win"))
        p.wall(a, b, 0, z1, "concrete", rgb("#D3D7DA"), ops, **wk)
    canopy(p, -3.4, 3.4, y0, 3.9, 2.6, CHAR, lod)
    flat_roof(p, x0, y0, x1, y1, z1, ROOF_GRAY, rgb("#D3D7DA"), 1.2, lod=lod)
    p.box(-6, -3, z1, 6, 5, z1 + 3.2, rgb("#B9BEC3"), "corrugated", top=ROOF_GRAY, lod=2)           # 기계실
    if lod < 2:
        for i in range(4):
            pr.ac_unit(p, -9 + i * 1.2, -6.5, z1, 0, lod)
        p.cyl(7.5, 4.5, z1, z1 + 2.2, 1.1, rgb("#C9CED3"), seg=12, band="metal")                     # 냉각탑
        p.cyl(7.5, 4.5, z1 + 2.2, z1 + 2.5, 1.25, rgb("#9AA2A8"), r1=0.9, seg=12)
        pr.antenna(p, -5.5, 4.5, z1 + 3.2, 4.0, lod)
        pr.beacon(p, 5.8, 4.8, z1 + 3.2, lod)
    p.sign((-5.5, -3.0), (5.5, -3.0), z1 + 1.0, z1 + 2.9, "office", 0.1, 1.6)
    for tx in (-13, -8, 8, 13):
        pr.tree(p, tx, -11, 2 if abs(tx) == 13 else 0, 0.9, lod)
    pr.bench(p, -5, -11.5, 0, lod); pr.bench(p, 5, -11.5, 0, lod)
    pr.street_lamp(p, 0, -12.3, 0, 5.5, lod)
    m.anchor("service", (x1, y1 - 0.6, 4.2)); m.anchor("door", (0, -10.5, 0)); m.meta["height"] = z1 + 4
    return [p]


@model("hotel", lot=(26, 24), demand=120, label="bld.hotel")
def hotel(m, lod):
    """호텔(11층): 좁은 세로 창, 옥상 대형 간판."""
    p = Part()
    pr.lot(p, -13, -12, 13, 12, "paver", rgb("#C2C6C9"))
    x0, y0, x1, y1, fh, floors = -8.5, -6.5, 8.5, 6.5, 3.1, 11
    z1 = 4.4 + (floors - 1) * fh
    tint = rgb("#8A7968")
    wk = dict(lod=lod, frame=FRAME_D, glass=rgb("#C7B38F"), depth=0.16)
    for (a, b, is_front) in (((x0, y0), (x1, y0), True), ((x1, y0), (x1, y1), False), ((x1, y1), (x0, y1), False), ((x0, y1), (x0, y0), False)):
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        ops = []
        n = int((length - 1.2) / 2.1)
        st = (length - n * 2.1) / 2
        for f in range(1, floors):
            zz = 4.4 + (f - 1) * fh
            for i in range(n):
                ops.append((st + i * 2.1 + 0.45, zz + 0.6, 1.2, 2.0, "win"))
        if is_front:
            ops += [(1.0, 0.3, 4.6, 3.2, "shop"), (6.3, 0.02, 4.4, 3.5, "shop"), (11.4, 0.3, 4.6, 3.2, "shop")]
        p.wall(a, b, 0, z1, "brick", tint, ops, **wk)
    canopy(p, -3.6, 3.6, y0, 3.7, 3.4, rgb("#2B2A2E"), lod)
    flat_roof(p, x0, y0, x1, y1, z1, ROOF_GRAY, tint, 1.0, lod=lod)
    p.box(-4, -2, z1, 4, 4, z1 + 2.8, rgb("#6F6356"), "brick", top=ROOF_GRAY, lod=2)
    if lod < 2:
        for sx in (-6.5, 6.5):
            p.tube((sx, -5.9, z1 + 1.0), (sx, -5.9, z1 + 4.3), 0.08, pr.DARK, 5)
        pr.beacon(p, 0, 3.5, z1 + 2.8, lod)
    p.sign((-7.0, -5.9), (7.0, -5.9), z1 + 1.5, z1 + 4.3, "hotel", 0.1, 2.0)
    pr.car(p, -9.5, -9.5, 90, rgb("#1F2429"), lod); pr.car(p, 6.5, -9.8, 84, rgb("#E9EDF0"), lod)
    pr.tree(p, -11.5, 10, 0, 1.0, lod); pr.tree(p, 11.5, 10, 0, 1.0, lod)
    pr.street_lamp(p, -10.5, -11.3, 0, 5.5, lod); pr.street_lamp(p, 10.5, -11.3, 0, 5.5, lod)
    m.anchor("service", (x1, y1 - 0.6, 4.0)); m.anchor("door", (0, -10, 0)); m.meta["height"] = z1 + 5
    return [p]


@model("mart", lot=(56, 44), demand=220, label="bld.mart")
def mart(m, lod):
    """대형마트: 넓은 매장 건물, 큰 간판, 주차장과 카트 보관소."""
    p = Part()
    pr.lot(p, -28, -22, 28, 22, "asphalt", ASPH_T)
    x0, y0, x1, y1, z1 = -22.0, -4.0, 22.0, 19.0, 9.0
    tint = rgb("#E2E4E6")
    front = [(16.0, 0.02, 12.0, 3.6, "shop")] + [(2.0 + i * 3.5, 0.5, 3.0, 2.6, "shop") for i in range(4)] + [(30.0 + i * 3.5, 0.5, 3.0, 2.6, "shop") for i in range(4)]
    p.wall((x0, y0), (x1, y0), 0, z1, "concrete", tint, front, lod=lod, frame=FRAME_D, glass=rgb("#BFD0DD"))
    p.wall((x1, y0), (x1, y1), 0, z1, "corrugated", tint, [(16.0, 0.02, 3.6, 3.8, "gar"), (8.0, 0.02, 3.6, 3.8, "gar")], lod=lod)
    p.wall((x1, y1), (x0, y1), 0, z1, "corrugated", tint, lod=lod)
    p.wall((x0, y1), (x0, y0), 0, z1, "corrugated", tint, lod=lod)
    p.box(x0 - 0.1, y0 - 0.12, 6.4, x1 + 0.1, y0, 7.0, RED, faces="st", lod=2)                     # 붉은 띠
    p.box(-8.5, y0 - 3.5, 4.2, 8.5, y0, 4.6, RED, lod=2)                                           # 입구 캐노피
    if lod == 0:
        for xx in (-8.0, -2.7, 2.7, 8.0):
            p.cyl(xx, y0 - 3.2, 0, 4.2, 0.16, pr.STEEL, seg=8, band="metal")
    p.sign((-9.0, y0), (9.0, y0), 5.0, 8.6, "mart", 0.25, 1.8)
    flat_roof(p, x0, y0, x1, y1, z1, ROOF_GRAY, tint, 0.9, lod=lod)
    if lod < 2:
        for i in range(6):
            p.box(-18 + i * 6.4, 6, z1, -15 + i * 6.4, 8.2, z1 + 1.3, rgb("#B9BEC3"), "corrugated", lod=2)   # 옥상 공조기
        for i in range(4):
            pr.vent(p, -15 + i * 10, 14, z1, lod)
    # 주차장
    for row, yy in enumerate((-20.5, -13.5)):
        pr.parking_lines(p, -26, yy, 20, 0, 2.6, 4.6)
    cols = [rgb("#D9DCDF"), rgb("#27303A"), rgb("#8C2F2B"), rgb("#3D5A80"), rgb("#B9BEC4"), rgb("#1F2429"), rgb("#6B7F5E")]
    for i, (slot, row) in enumerate(((0, 0), (2, 0), (3, 0), (6, 0), (9, 0), (10, 0), (14, 0), (17, 0), (1, 1), (4, 1), (5, 1), (8, 1), (12, 1), (13, 1), (18, 1))):
        pr.car(p, -26 + 1.3 + slot * 2.6, (-18.2 if row == 0 else -11.2), 0 if i % 2 else 180, cols[i % len(cols)], lod, "suv" if i % 4 == 0 else "sedan")
    if lod == 0:                                                   # 카트 보관소
        p.box(12, -8.2, 0.05, 16, -6.2, 0.12, pr.STEEL, "metal")
        for xx in (12, 16):
            p.tube((xx, -8.2, 0), (xx, -8.2, 2.2), 0.04, pr.STEEL, 4, "metal"); p.tube((xx, -6.2, 0), (xx, -6.2, 2.2), 0.04, pr.STEEL, 4, "metal")
        p.box(11.9, -8.3, 2.2, 16.1, -6.1, 2.28, rgb("#7FA8C9"))
    for lx in (-20, -7, 7, 20):
        pr.street_lamp(p, lx, -16.0, 0, 7.0, lod)
    for tx in (-27, 27):
        for ty in (-8, 2, 12):
            pr.tree(p, tx, ty, 0, 0.9, lod)
    m.anchor("service", (x1, y1 - 1.0, 5.0)); m.anchor("door", (0, -9, 0)); m.meta["height"] = z1 + 2
    return [p]


# ══ 공공시설 ═════════════════════════════════════════════════════════════════
@model("hospital", lot=(50, 40), demand=260, label="bld.hospital", priority=3)
def hospital(m, lod):
    """종합병원: 저층부 위 6층 병동, 초록 십자 표지, 옥상 헬기장, 비상발전기."""
    p = Part()
    pr.lot(p, -25, -20, 25, 20, "paver", rgb("#C6CACD"))
    tint = rgb("#EEF0F1")
    gl = rgb("#9FC0D6")
    wk = dict(lod=lod, frame=FRAME_W, glass=gl)
    # 저층부(2층)
    a0, b0, a1, b1 = -20.0, -8.0, 20.0, 12.0
    front = [(15.5, 0.02, 9.0, 3.6, "shop")] + [(2.0 + i * 3.3, 0.8, 2.6, 2.2, "win") for i in range(4)] + [(26.0 + i * 3.3, 0.8, 2.6, 2.2, "win") for i in range(4)]
    front += windows(a1 - a0, 2, 4.2, 2.6, 2.0, 0.9, 3.3, 1.0, first=1)
    p.wall((a0, b0), (a1, b0), 0, 8.4, "tile", tint, front, **wk)
    p.wall((a1, b0), (a1, b1), 0, 8.4, "tile", tint, windows(b1 - b0, 2, 4.2, 2.4, 2.0, 0.9, 3.3, 1.2), **wk)
    p.wall((a1, b1), (a0, b1), 0, 8.4, "tile", tint, windows(a1 - a0, 2, 4.2, 2.4, 2.0, 0.9, 3.3, 1.2), **wk)
    p.wall((a0, b1), (a0, b0), 0, 8.4, "tile", tint, windows(b1 - b0, 2, 4.2, 2.4, 2.0, 0.9, 3.3, 1.2) + [(14.0, 0.02, 4.0, 3.4, "gar")], **wk)
    flat_roof(p, a0, b0, a1, b1, 8.4, ROOF_GREEN, tint, 0.9, lod=lod)
    # 병동(6층)
    x0, y0, x1, y1, fh = -14.0, -2.0, 14.0, 10.0, 3.6
    z0, z1 = 8.4, 8.4 + 6 * fh
    p.wall((x0, y0), (x1, y0), z0, z1, "tile", tint, windows(x1 - x0, 6, fh, 2.2, 1.8, 0.9, 2.9, 0.8), **wk)
    p.wall((x1, y0), (x1, y1), z0, z1, "tile", rgb("#CFE0EA"), windows(y1 - y0, 6, fh, 1.8, 1.8, 0.9, 3.0, 1.2), **wk)
    p.wall((x1, y1), (x0, y1), z0, z1, "tile", tint, windows(x1 - x0, 6, fh, 2.2, 1.8, 0.9, 2.9, 0.8), **wk)
    p.wall((x0, y1), (x0, y0), z0, z1, "tile", rgb("#CFE0EA"), windows(y1 - y0, 6, fh, 1.8, 1.8, 0.9, 3.0, 1.2), **wk)
    flat_roof(p, x0, y0, x1, y1, z1, ROOF_GRAY, tint, 1.1, lod=lod)
    # 헬기장
    p.cyl(5.5, 4.0, z1, z1 + 1.5, 5.2, rgb("#8F979D"), seg=20 if lod == 0 else 12, band="concrete")
    if lod < 2:
        for (ax, ay, bx, by) in ((-1.4, -1.8, -0.9, 1.8), (0.9, -1.8, 1.4, 1.8), (-0.9, -0.25, 0.9, 0.25)):
            p.flat([(5.5 + ax, 4.0 + ay, z1 + 1.52), (5.5 + bx, 4.0 + ay, z1 + 1.52), (5.5 + bx, 4.0 + by, z1 + 1.52), (5.5 + ax, 4.0 + by, z1 + 1.52)], (1, 1, 1), "paint")
        for i in range(8):
            a = i * math.pi / 4
            pr.beacon(p, 5.5 + math.cos(a) * 5.0, 4.0 + math.sin(a) * 5.0, z1 + 1.5, lod, rgb("#FFD24A"), i / 8)
        p.box(-12, 3, z1, -5, 8.5, z1 + 3.0, rgb("#D9DDE0"), "plaster", top=ROOF_GRAY, lod=2)
        pr.water_tank(p, -10, 5.5, z1 + 3.0, rgb("#D8DCE0"), lod); pr.water_tank(p, -7.5, 5.5, z1 + 3.0, rgb("#D8DCE0"), lod)
    # 초록 십자와 간판
    green = rgb("#2FD08A")
    cz = z1 - 3.2
    for (ax, bx, az, bz) in ((-1.4, 1.4, -0.45, 0.45), (-0.45, 0.45, -1.4, 1.4)):
        p.flat([(ax - 10.5, y0 - 0.08, cz + az), (bx - 10.5, y0 - 0.08, cz + az), (bx - 10.5, y0 - 0.08, cz + bz), (ax - 10.5, y0 - 0.08, cz + bz)], green, "white", (0.3, E_LIGHT), [(2.2, 0)] * 4)
    p.sign((-6.0, y0), (8.0, y0), z1 - 4.4, z1 - 2.0, "hospital", 0.12, 1.5)
    p.sign((-4.5, b0), (4.5, b0), 4.4, 6.0, "hospital", 0.12, 1.4)
    # 응급실 캐노피(자체 비상등)
    p.box(-4.8, b0 - 5.0, 3.9, 4.8, b0, 4.3, RED, lod=2)
    if lod == 0:
        for xx in (-4.4, 4.4):
            p.cyl(xx, b0 - 4.6, 0, 3.9, 0.14, pr.STEEL, seg=8, band="metal")
    pr.beacon(p, -4.4, b0 - 4.9, 4.3, lod, rgb("#FF3B30"), 0.0); pr.beacon(p, 4.4, b0 - 4.9, 4.3, lod, rgb("#FF3B30"), 0.5)
    # 비상발전기실(건물 서쪽)
    p.box(-24, 3, 0.04, -20.6, 8, 2.6, rgb("#5F7F6A"), "corrugated", top=CHAR, lod=2)
    if lod < 2:
        p.cyl(-22.3, 4.2, 2.6, 4.2, 0.16, pr.STEEL, seg=6, band="metal")
        pr.beacon(p, -22.3, 7.0, 2.6, lod, rgb("#FFB52E"), 0.2)
    pr.parking_lines(p, -24, -19.5, 18, 0, 2.6, 4.6)
    for i, slot in enumerate((0, 1, 4, 5, 7, 10, 11, 14, 16)):
        pr.car(p, -24 + 1.3 + slot * 2.6, -17.2, 180 if i % 2 else 0, [rgb("#D9DCDF"), rgb("#27303A"), rgb("#3D5A80")][i % 3], lod)
    p.box(16.5, -12.5, 0.04, 18.7, -7.2, 2.5, (1, 1, 1), lod=2)                                    # 구급차
    p.box(16.5, -12.5, 1.1, 18.7, -7.2, 1.35, RED, faces="nsew", lod=2)
    pr.beacon(p, 17.6, -9.0, 2.5, lod, rgb("#FF3B30"), 0.3)
    for tx in (-23, -12, 12, 23):
        pr.tree(p, tx, 17.5, 0, 1.0, lod)
    for lx in (-14, 0, 14):
        pr.street_lamp(p, lx, -14.5, 0, 6.5, lod)
    m.anchor("service", (a0, b1 - 1.0, 5.0)); m.anchor("door", (0, -14, 0)); m.anchor("generator", (-22.3, 5.5, 0)); m.meta["height"] = z1 + 4
    return [p]


@model("fire_station", lot=(30, 24), demand=35, label="bld.fire", priority=3)
def fire_station(m, lod):
    """소방서: 붉은 차고문 3개, 훈련탑."""
    p = Part()
    pr.lot(p, -15, -12, 15, 12, "concrete", rgb("#C9CCCF"))
    x0, y0, x1, y1 = -11.0, -3.0, 9.0, 8.0
    tint = rgb("#D8D3C9")
    front = [(0.8 + i * 4.6, 0.02, 4.0, 4.0, "gar") for i in range(3)] + [(15.0, 0.02, 1.3, 2.3, "door"), (17.0, 0.9, 2.0, 1.4, "win")]
    front += windows(x1 - x0, 2, 4.6, 2.0, 1.5, 1.0, 3.3, 1.0, first=1)
    p.wall((x0, y0), (x1, y0), 0, 8.6, "brick", tint, front, lod=lod, frame=FRAME_D)
    p.wall((x1, y0), (x1, y1), 0, 8.6, "brick", tint, windows(y1 - y0, 2, 4.6, 1.8, 1.5, 1.0, 3.2, 1.2), lod=lod, frame=FRAME_D)
    p.wall((x1, y1), (x0, y1), 0, 8.6, "brick", tint, windows(x1 - x0, 2, 4.6, 1.8, 1.5, 1.0, 3.3, 1.2), lod=lod, frame=FRAME_D)
    p.wall((x0, y1), (x0, y0), 0, 8.6, "brick", tint, windows(y1 - y0, 2, 4.6, 1.8, 1.5, 1.0, 3.2, 1.2), lod=lod, frame=FRAME_D)
    if lod < 2:                                                   # 차고문을 붉게 덧칠
        for i in range(3):
            u = x0 + 0.8 + i * 4.6
            p.quad((u, y0 + 0.13, 0.02), (u + 4.0, y0 + 0.13, 0.02), (u + 4.0, y0 + 0.13, 4.02), (u, y0 + 0.13, 4.02), "corrugated", RED)
    p.box(x0 - 0.05, y0 - 0.1, 4.3, x1 + 0.05, y0, 4.7, RED, faces="st", lod=2)
    p.sign((x0 + 1.0, y0), (x0 + 9.0, y0), 6.9, 8.2, "fire", 0.1, 1.5)
    flat_roof(p, x0, y0, x1, y1, 8.6, ROOF_GRAY, tint, 0.8, lod=lod)
    roof_kit(p, lod, x0, y0, x1, y1, 8.6, tanks=1, acs=2, vents=1, bulkhead=False)
    # 훈련탑
    tx0, ty0, tx1, ty1 = 9.6, 2.0, 13.6, 6.0
    ops = [(1.2, f * 3.4 + 1.0, 1.6, 1.5, "hole" if f % 2 else "win") for f in range(4)]
    p.wall((tx0, ty0), (tx1, ty0), 0, 14.5, "concrete", rgb("#C9C2B6"), ops, lod=lod)
    p.wall((tx1, ty0), (tx1, ty1), 0, 14.5, "concrete", rgb("#C9C2B6"), lod=lod)
    p.wall((tx1, ty1), (tx0, ty1), 0, 14.5, "concrete", rgb("#C9C2B6"), lod=lod)
    p.wall((tx0, ty1), (tx0, ty0), 0, 14.5, "concrete", rgb("#C9C2B6"), lod=lod)
    p.box(tx0 - 0.2, ty0 - 0.2, 14.5, tx1 + 0.2, ty1 + 0.2, 14.8, RED, lod=2)
    pr.beacon(p, 11.6, 4.0, 14.8, lod, rgb("#FF3B30"))
    # 소방차
    p.box(-9.6, -10.5, 0.5, -7.2, -4.0, 2.9, RED, lod=2)
    p.box(-9.6, -10.5, 0.5, -7.2, -8.6, 2.5, RED, lod=2)
    if lod < 2:
        p.wall((-9.5, -10.52), (-7.3, -10.52), 1.5, 2.3, "glass", rgb("#3B4A59"), lod=2)
        p.box(-9.2, -8.0, 2.9, -7.6, -4.4, 3.1, pr.STEEL, "metal", lod=2)
        for wy in (-9.6, -5.2):
            for sx in (-9.6, -7.2):
                p.tube((sx - 0.1, wy, 0.5), (sx + 0.1, wy, 0.5), 0.5, pr.DARK, 8)
        pr.beacon(p, -8.4, -9.8, 2.5, lod, rgb("#FF3B30"), 0.1)
    pr.street_lamp(p, 13.5, -10.5, 0, 6.0, lod)
    m.anchor("service", (x0, y1 - 0.6, 7.6)); m.anchor("door", (5.0, -5, 0)); m.meta["height"] = 15
    return [p]


@model("police", lot=(24, 20), demand=25, label="bld.police", priority=3)
def police(m, lod):
    """경찰서(지구대): 푸른 띠, 정면 간판, 순찰차."""
    p = Part()
    pr.lot(p, -12, -10, 12, 10, "paver", PAVE_T)
    x0, y0, x1, y1, fh = -8.0, -3.0, 8.0, 6.0, 3.6
    tint = rgb("#E4E6E8")
    front = [(6.6, 0.02, 2.8, 2.7, "shop")] + [(1.0, 0.9, 2.0, 1.5, "win"), (3.6, 0.9, 2.0, 1.5, "win"), (10.4, 0.9, 2.0, 1.5, "win"), (13.0, 0.9, 2.0, 1.5, "win")]
    front += windows(x1 - x0, 2, fh, 2.0, 1.5, 0.9, 2.6, 0.8, first=1)
    z1 = block(p, lod, x0, y0, x1, y1, 0, 2, fh, "tile", tint, (1.8, 1.5, 0.9), 2.8, front=front, frame=FRAME_D)
    p.box(x0 - 0.05, y0 - 0.1, 3.1, x1 + 0.05, y0, 3.5, BLUE, faces="st", lod=2)
    p.sign((-4.5, y0), (4.5, y0), 5.6, 6.9, "police", 0.1, 1.5)
    canopy(p, -2.0, 2.0, y0, 2.9, 1.8, BLUE, lod)
    flat_roof(p, x0, y0, x1, y1, z1, ROOF_GREEN, tint, 0.8, lod=lod)
    roof_kit(p, lod, x0, y0, x1, y1, z1, tanks=1, acs=2, vents=1)
    pr.beacon(p, -2.0, y0 - 1.7, 3.05, lod, rgb("#3B82FF"), 0.0); pr.beacon(p, 2.0, y0 - 1.7, 3.05, lod, rgb("#FF3B30"), 0.5)
    pr.car(p, -9.0, -6.5, 90, (1, 1, 1), lod, "sedan", True)
    pr.car(p, 7.0, -6.8, 90, rgb("#2F5FA8"), lod, "suv")
    if lod < 2:                                                   # 국기 게양대
        p.tube((10.2, -8.0, 0), (10.2, -8.0, 8.5), 0.05, pr.STEEL, 5, "metal")
        p.flat([(10.25, -8.0, 7.3), (11.9, -8.0, 7.3), (11.9, -8.0, 8.4), (10.25, -8.0, 8.4)], (1, 1, 1))
        p.flat([(11.9, -8.0, 7.3), (10.25, -8.0, 7.3), (10.25, -8.0, 8.4), (11.9, -8.0, 8.4)], (1, 1, 1))
    pr.tree(p, -10.5, 8.0, 0, 0.9, lod); pr.tree(p, 10.5, 8.0, 0, 0.9, lod)
    pr.street_lamp(p, -10.5, -9.3, 0, 5.5, lod)
    m.anchor("service", (x1, y1 - 0.5, 6.4)); m.anchor("door", (0, -5, 0)); m.meta["height"] = z1 + 3
    return [p]


@model("school", lot=(64, 50), demand=90, label="bld.school", priority=2)
def school(m, lod):
    """초등학교: 긴 3층 교사, 중앙 현관과 시계, 운동장."""
    p = Part()
    pr.lot(p, -32, -25, 32, 25, "paver", rgb("#D8CDB4"))                                           # 흙 운동장 색
    x0, y0, x1, y1, fh = -24.0, 9.0, 24.0, 19.0, 3.7
    tint = rgb("#EDE6D6")
    z1 = 3 * fh
    wk = dict(lod=lod, frame=FRAME_W, glass=GLASS)
    f_ops = [(22.0, 0.02, 4.0, 2.9, "shop")]
    for f in range(3):
        for i in range(13):
            u = 1.2 + i * 3.55
            if f == 0 and 20.5 < u + 1.4 < 27.5:
                continue
            f_ops.append((u, f * fh + 0.95, 2.8, 1.8, "win"))
    p.wall((x0, y0), (x1, y0), 0, z1, "plaster", tint, f_ops, **wk)
    p.wall((x1, y0), (x1, y1), 0, z1, "plaster", rgb("#D9B26A"), windows(y1 - y0, 3, fh, 1.6, 1.6, 1.0, 3.0, 1.2), **wk)
    p.wall((x1, y1), (x0, y1), 0, z1, "plaster", tint, windows(x1 - x0, 3, fh, 1.8, 1.5, 1.0, 3.55, 1.2), **wk)
    p.wall((x0, y1), (x0, y0), 0, z1, "plaster", rgb("#D9B26A"), windows(y1 - y0, 3, fh, 1.6, 1.6, 1.0, 3.0, 1.2), **wk)
    # 중앙 현관 탑
    p.box(-3.2, y0 - 1.2, 0, 3.2, y0, z1 + 2.6, rgb("#D9B26A"), "plaster", faces="sewt", lod=2)
    if lod < 2:
        p.wall((-3.2, y0 - 1.2), (3.2, y0 - 1.2), 0, z1 + 2.6, "plaster", rgb("#D9B26A"), [(1.2, 0.02, 4.0, 2.9, "shop"), (1.7, 5.0, 3.0, 1.8, "win"), (1.7, 8.6, 3.0, 1.8, "win")], lod=lod, frame=FRAME_W)
        seg = 14                                                   # 시계
        cz = z1 + 1.3
        p.flat([(math.cos(-2 * math.pi * i / seg) * 0.8, y0 - 1.26, cz + math.sin(-2 * math.pi * i / seg) * 0.8) for i in range(seg)][::-1], (1, 1, 1), "white", (0.2, E_LIGHT), [(0.7, 0)] * seg)
        p.flat([(-0.04, y0 - 1.28, cz), (0.04, y0 - 1.28, cz), (0.04, y0 - 1.28, cz + 0.6), (-0.04, y0 - 1.28, cz + 0.6)], pr.DARK)
        p.flat([(0, y0 - 1.28, cz - 0.04), (0.45, y0 - 1.28, cz - 0.04), (0.45, y0 - 1.28, cz + 0.04), (0, y0 - 1.28, cz + 0.04)], pr.DARK)
    p.sign((-9.5, y0), (-4.0, y0), z1 - 1.5, z1 - 0.35, "school", 0.1, 1.2)
    flat_roof(p, x0, y0, x1, y1, z1, ROOF_GREEN, tint, 0.9, lod=lod)
    roof_kit(p, lod, x0, y0, x1, y1, z1, tanks=2, acs=4, vents=3)
    # 운동장: 트랙과 골대
    if lod < 2:
        seg = 20
        for (r, tintc) in ((13.5, rgb("#B5563F")), (10.8, rgb("#D8CDB4"))):
            pts = []
            for i in range(seg):
                a = -math.pi / 2 + math.pi * i / (seg - 1)
                pts.append((9.0 + math.cos(a) * r, -9.0 + math.sin(a) * r, 0.06 if r > 12 else 0.07))
            for i in range(seg):
                a = math.pi / 2 + math.pi * i / (seg - 1)
                pts.append((-9.0 + math.cos(a) * r, -9.0 + math.sin(a) * r, 0.06 if r > 12 else 0.07))
            p.flat(pts, tintc)
        for gx, sgn in ((-17.5, 1), (17.5, -1)):
            for gy in (-11.5, -6.5):
                p.tube((gx, gy, 0), (gx, gy, 2.2), 0.05, (1, 1, 1), 5)
            p.tube((gx, -11.5, 2.2), (gx, -6.5, 2.2), 0.05, (1, 1, 1), 5)
        p.tube((-29.5, 5.0, 0), (-29.5, 5.0, 9.0), 0.06, pr.STEEL, 5, "metal")
        p.flat([(-29.45, 5.0, 7.7), (-27.6, 5.0, 7.7), (-27.6, 5.0, 8.9), (-29.45, 5.0, 8.9)], (1, 1, 1))
        p.flat([(-27.6, 5.0, 7.7), (-29.45, 5.0, 7.7), (-29.45, 5.0, 8.9), (-27.6, 5.0, 8.9)], (1, 1, 1))
    pr.fence(p, [(-4, -24.8), (-31.8, -24.8), (-31.8, 24.8), (31.8, 24.8), (31.8, -24.8), (4, -24.8)], 1.1, lod, rgb("#CFC8B8"), "brick")
    for tx in (-30, -22, -14, 14, 22, 30):
        pr.tree(p, tx, 22.5, 0 if tx % 4 else 2, 1.0, lod)
    for tx in (-30, 30):
        for ty in (-20, -8, 2):
            pr.tree(p, tx, ty, 0, 0.95, lod)
    pr.street_lamp(p, -6, 7.5, 0, 5.5, lod); pr.street_lamp(p, 6, 7.5, 0, 5.5, lod)
    m.anchor("service", (x1, y1 - 0.8, z1 - 0.6)); m.anchor("door", (0, 6, 0)); m.meta["height"] = z1 + 4
    return [p]


# ══ 산업·물류·교통 ═══════════════════════════════════════════════════════════
@model("factory", lot=(60, 46), demand=420, label="bld.factory", level="mv")
def factory(m, lod):
    """공장: 톱날지붕 생산동, 벽돌 사무동, 굴뚝과 저장탱크."""
    p = Part()
    pr.lot(p, -30, -23, 30, 23, "concrete", rgb("#BFC3C6"))
    x0, y0, x1, y1, z1 = -24.0, -4.0, 12.0, 18.0, 8.0
    tint = rgb("#C7CDD2")
    ops_f = [(3.0 + i * 8.0, 0.02, 4.6, 5.0, "gar") for i in range(4)] + [(0.6 + i * 8.0, 1.2, 1.8, 1.4, "win") for i in range(4)]
    p.wall((x0, y0), (x1, y0), 0, z1, "corrugated", tint, ops_f, lod=lod, frame=FRAME_D)
    p.wall((x1, y0), (x1, y1), 0, z1, "corrugated", tint, windows(y1 - y0, 1, 8, 2.4, 1.4, 5.2, 3.6, 1.0), lod=lod, frame=FRAME_D)
    p.wall((x1, y1), (x0, y1), 0, z1, "corrugated", tint, windows(x1 - x0, 1, 8, 2.4, 1.4, 5.2, 4.0, 1.0), lod=lod, frame=FRAME_D)
    p.wall((x0, y1), (x0, y0), 0, z1, "corrugated", tint, windows(y1 - y0, 1, 8, 2.4, 1.4, 5.2, 3.6, 1.0), lod=lod, frame=FRAME_D)
    p.box(x0 - 0.05, y0 - 0.08, 0, x1 + 0.05, y0, 1.0, rgb("#3F5268"), faces="st", lod=2)
    # 톱날지붕: 북쪽으로 난 채광창이 밤에 빛난다
    n = 4
    span = (y1 - y0) / n
    for i in range(n):
        ya, yb = y0 + i * span, y0 + (i + 1) * span
        p.roof_quad((x0, ya, z1), (x1, ya, z1), (x1, yb, z1 + 2.6), (x0, yb, z1 + 2.6), "metalroof", rgb("#8F9AA3"))
        p.wall((x1, yb), (x0, yb), z1, z1 + 2.6, "corrugated", tint, [(1.0 + k * 4.4, 0.4, 3.6, 1.8, "win") for k in range(8)], lod=min(lod, 1) if lod else 0, frame=FRAME_D, glass=rgb("#CFE0EA"), sill=False)
        for xx, flip in ((x0, True), (x1, False)):
            pts = [(xx, ya, z1), (xx, yb, z1), (xx, yb, z1 + 2.6)]
            p.flat(pts[::-1] if flip else pts, tint, "white")
    # 사무동(벽돌 2층)
    ox0, oy0, ox1, oy1 = 13.0, -4.0, 25.0, 6.0
    oz = block(p, lod, ox0, oy0, ox1, oy1, 0, 2, 3.6, "brick", rgb("#A9705A"), (1.8, 1.5, 0.9), 3.0,
               front=[(4.8, 0.02, 2.2, 2.6, "shop"), (1.0, 0.9, 2.0, 1.5, "win"), (8.6, 0.9, 2.0, 1.5, "win")], frame=FRAME_D)
    flat_roof(p, ox0, oy0, ox1, oy1, oz, ROOF_GRAY, rgb("#A9705A"), 0.8, lod=lod)
    roof_kit(p, lod, ox0, oy0, ox1, oy1, oz, tanks=1, acs=3, vents=1, bulkhead=False)
    p.sign((14.0, oy0), (24.0, oy0), 5.6, 6.9, "factory", 0.1, 1.2)
    # 굴뚝과 저장탱크
    seg = 14 if lod == 0 else 8
    p.cyl(19.0, 14.0, 0, 26.0, 1.5, rgb("#D9D5CE"), r1=1.0, seg=seg, band="concrete")
    p.cyl(19.0, 14.0, 21.0, 23.0, 1.16, RED, r1=1.08, seg=seg)
    if lod < 2:
        p.cyl(19.0, 14.0, 26.0, 26.2, 1.08, pr.DARK, seg=seg)
        pr.beacon(p, 19.0, 14.0, 26.2, lod, rgb("#FF3B30"), 0.0); pr.beacon(p, 20.45, 14.0, 13.0, lod, rgb("#FF3B30"), 0.5)
    for i, tx in enumerate((-27.0, -27.0)):
        ty = 2.0 + i * 7.5
        p.cyl(tx + 0.3, ty, 0.2, 7.5, 2.6, rgb("#E2E5E8"), seg=seg, band="metal")
        p.cyl(tx + 0.3, ty, 7.5, 8.3, 2.6, rgb("#D0D4D8"), r1=0.4, seg=seg)
        if lod == 0:
            pr.railing(p, [(tx + 0.3 + math.cos(a * math.pi / 4) * 2.55, ty + math.sin(a * math.pi / 4) * 2.55) for a in range(8)], 7.5, 0.9, lod, pr.STEEL, True)
    if lod < 2:                                                   # 배관 다리
        p.tube((-24.0, 6.0, 5.5), (-26.7, 6.0, 5.5), 0.22, rgb("#C9A227"), 6)
        p.tube((12.0, 12.0, 4.0), (17.6, 14.0, 4.0), 0.3, pr.STEEL, 6, "metal")
    # 마당: 화물차, 팔레트, 가로등
    p.box(-14, -18, 0.6, -11.4, -8, 3.6, rgb("#E9EDF0"), lod=2)
    p.box(-14, -20.4, 0.6, -11.4, -18.2, 2.8, rgb("#2F5FA8"), lod=2)
    if lod < 2:
        for wy in (-19.4, -16.0, -9.5):
            for sx in (-14.0, -11.4):
                p.tube((sx - 0.1, wy, 0.5), (sx + 0.1, wy, 0.5), 0.5, pr.DARK, 8)
        for i in range(5):
            p.box(0 + i * 1.5, -12, 0.04, 1.2 + i * 1.5, -10.8, 0.9 + (i % 2) * 0.5, rgb("#B08A62"), "siding", lod=2)
    pr.fence(p, [(-8, -22.8), (-29.8, -22.8), (-29.8, 22.8), (29.8, 22.8), (29.8, -22.8), (2, -22.8)], 1.8, lod, rgb("#AEB4B9"))
    for lx in (-20, 0, 20):
        pr.street_lamp(p, lx, -20.0, 0, 8.0, lod)
    m.anchor("service", (ox1, oy1 - 1.0, 6.0)); m.anchor("door", (-3, -22, 0)); m.meta["height"] = 26
    return [p]


@model("warehouse", lot=(56, 40), demand=150, label="bld.logistics", level="mv")
def warehouse(m, lod):
    """물류센터: 하역장 문이 늘어선 대형 창고와 화물차."""
    p = Part()
    pr.lot(p, -28, -20, 28, 20, "asphalt", ASPH_T)
    x0, y0, x1, y1, z1 = -24.0, -2.0, 24.0, 17.0, 11.0
    tint = rgb("#D6DADD")
    docks = [(2.0 + i * 5.6, 1.2, 3.4, 3.6, "gar") for i in range(8)]
    p.wall((x0, y0), (x1, y0), 0, z1, "corrugated", tint, docks, lod=lod)
    p.wall((x1, y0), (x1, y1), 0, z1, "corrugated", tint, [(2.0, 0.02, 1.2, 2.3, "door")] + windows(y1 - y0, 1, 11, 2.6, 1.2, 7.6, 4.0, 1.0), lod=lod, frame=FRAME_D)
    p.wall((x1, y1), (x0, y1), 0, z1, "corrugated", tint, lod=lod)
    p.wall((x0, y1), (x0, y0), 0, z1, "corrugated", tint, windows(y1 - y0, 1, 11, 2.6, 1.2, 7.6, 4.0, 1.0), lod=lod, frame=FRAME_D)
    p.box(x0 - 0.05, y0 - 0.1, 8.6, x1 + 0.05, y0, 9.6, rgb("#F08A24"), faces="st", lod=2)
    p.box(x0, y0 - 2.4, 0, x1, y0, 1.2, rgb("#A9AEB3"), "concrete", faces="sewt", lod=2)            # 하역 플랫폼
    p.box(x0, y0 - 3.2, 5.2, x1, y0, 5.45, rgb("#8F979D"), "metal", lod=2)                         # 하역장 지붕
    p.roof_quad((x0, y0, z1), (x1, y0, z1), (x1, (y0 + y1) / 2, z1 + 1.4), (x0, (y0 + y1) / 2, z1 + 1.4), "metalroof", rgb("#AEB6BD"))
    p.roof_quad((x1, y1, z1), (x0, y1, z1), (x0, (y0 + y1) / 2, z1 + 1.4), (x1, (y0 + y1) / 2, z1 + 1.4), "metalroof", rgb("#AEB6BD"))
    for xx, flip in ((x0, True), (x1, False)):
        pts = [(xx, y0, z1), (xx, y1, z1), (xx, (y0 + y1) / 2, z1 + 1.4)]
        p.flat(pts[::-1] if flip else pts, tint)
    if lod < 2:
        for i in range(6):
            pr.vent(p, -20 + i * 8, (y0 + y1) / 2, z1 + 1.4, lod)
        for i in range(8):                                           # 하역문 위 번호등
            pr.wall_lamp(p, x0 + 3.7 + i * 5.6, y0, 5.0, (0, -1), lod, 0.9)
    cols = [rgb("#E9EDF0"), rgb("#2F5FA8"), rgb("#C23B36"), rgb("#F0B429")]
    for i, slot in enumerate((0, 2, 3, 6)):                          # 하역 중인 화물차
        tx = x0 + 3.7 + slot * 5.6
        p.box(tx - 1.25, -14.5, 1.1, tx + 1.25, -4.8, 4.0, (0.92, 0.93, 0.94), lod=2)
        p.box(tx - 1.2, -17.2, 0.6, tx + 1.2, -14.7, 3.1, cols[i % 4], lod=2)
        if lod < 2:
            p.wall((tx - 1.1, -17.22), (tx + 1.1, -17.22), 1.8, 2.8, "glass", rgb("#3B4A59"), lod=2)
            for wy in (-16.2, -12.5, -6.5):
                for sx in (tx - 1.25, tx + 1.25):
                    p.tube((sx - 0.12, wy, 0.5), (sx + 0.12, wy, 0.5), 0.5, pr.DARK, 8)
    for lx in (-22, -7, 7, 22):
        pr.street_lamp(p, lx, -18.5, 0, 8.0, lod)
    m.anchor("service", (x1, y1 - 1.0, 7.0)); m.anchor("door", (0, -19, 0)); m.meta["height"] = z1 + 2
    return [p]


@model("station", lot=(70, 40), demand=110, label="bld.station", priority=2)
def station(m, lod):
    """철도역: 유리 정면의 역사, 북쪽 승강장 지붕."""
    p = Part()
    pr.lot(p, -35, -20, 35, 10, "paver", rgb("#C6CACD"))
    x0, y0, x1, y1, z1 = -22.0, -4.0, 22.0, 8.0, 9.5
    tint = rgb("#E6E8EA")
    gl = rgb("#A9C6DA")
    front = [(2.0 + i * 5.0, 0.3, 4.4, 7.6, "shop") for i in range(8)]
    p.wall((x0, y0), (x1, y0), 0, z1, "concrete", tint, front, lod=lod, frame=FRAME_D, glass=gl, depth=0.2)
    p.wall((x1, y0), (x1, y1), 0, z1, "concrete", tint, [(2.0, 0.3, 8.0, 7.6, "shop")], lod=lod, frame=FRAME_D, glass=gl)
    p.wall((x1, y1), (x0, y1), 0, z1, "concrete", tint, [(4.0 + i * 9.0, 0.02, 3.0, 3.0, "shop") for i in range(4)], lod=lod, frame=FRAME_D, glass=gl)
    p.wall((x0, y1), (x0, y0), 0, z1, "concrete", tint, [(2.0, 0.3, 8.0, 7.6, "shop")], lod=lod, frame=FRAME_D, glass=gl)
    # 크게 내민 지붕
    p.box(x0 - 3.0, y0 - 5.0, z1, x1 + 3.0, y1 + 1.0, z1 + 0.7, rgb("#3F5268"), "metal", top=rgb("#8F9AA3"), top_band="metalroof", lod=2)
    if lod < 2:
        for i in range(5):
            cx = x0 - 1.0 + i * 11.5
            p.cyl(cx, y0 - 4.2, 0, z1, 0.3, rgb("#D0D4D8"), seg=8, band="metal")
    p.sign((-8.0, y0 - 5.0), (8.0, y0 - 5.0), z1 + 0.9, z1 + 3.6, "station", 0.0, 1.8)
    if lod < 2:
        p.box(-8.2, y0 - 5.0, z1 + 0.7, 8.2, y0 - 4.7, z1 + 3.7, rgb("#24344A"), lod=2)
        # 시계탑
        p.box(26.0, -2.0, 0, 29.0, 1.0, 17.0, tint, "concrete", lod=2)
        for (a, b) in (((26.0, -2.02), (29.0, -2.02)),):
            seg = 14
            p.flat([(27.5 + math.cos(2 * math.pi * i / seg) * 1.1, -2.04, 15.0 + math.sin(2 * math.pi * i / seg) * 1.1) for i in range(seg)], (1, 1, 1), "white", (0.4, E_LIGHT), [(0.8, 0)] * seg)
            p.flat([(27.45, -2.06, 15.0), (27.55, -2.06, 15.0), (27.55, -2.06, 15.85), (27.45, -2.06, 15.85)], pr.DARK)
            p.flat([(27.5, -2.06, 14.95), (28.15, -2.06, 14.95), (28.15, -2.06, 15.05), (27.5, -2.06, 15.05)], pr.DARK)
        pr.beacon(p, 27.5, -0.5, 17.0, lod)
    # 승강장(북쪽)과 지붕
    for py in (12.5, 19.5):
        p.box(-34, py - 2.0, 0, 34, py + 2.0, 1.1, rgb("#B9BDC0"), "concrete", top=rgb("#C9CCCF"), top_band="paver", lod=2)
        p.quad((-34, py - 1.9, 1.12), (34, py - 1.9, 1.12), (34, py - 1.6, 1.12), (-34, py - 1.6, 1.12), "paint", rgb("#F2C230"))
        p.box(-30, py - 1.7, 4.6, 30, py + 1.7, 4.8, rgb("#55616E"), "metal", top=rgb("#8F9AA3"), top_band="metalroof", lod=2)
        if lod < 2:
            for i in range(9):
                cx = -28 + i * 7.0
                p.cyl(cx, py, 1.1, 4.6, 0.12, rgb("#55616E"), seg=6, band="metal")
                p.flat([(cx - 1.2, py - 0.25, 4.58), (cx + 1.2, py - 0.25, 4.58), (cx + 1.2, py + 0.25, 4.58), (cx - 1.2, py + 0.25, 4.58)][::-1], pr.WARM, "white", (0.1 * i, E_LIGHT), [(1.5, 0)] * 4)
    # 역 광장
    for tx in (-30, -22, 22, 30):
        pr.tree(p, tx, -15, 2, 1.0, lod)
    for lx in (-26, -13, 0, 13, 26):
        pr.street_lamp(p, lx, -17.5, 0, 6.5, lod)
    pr.bench(p, -10, -12, 0, lod); pr.bench(p, 10, -12, 0, lod); pr.bench(p, -4, -12, 0, lod); pr.bench(p, 4, -12, 0, lod)
    for i in range(3):                                               # 택시
        pr.car(p, -18 + i * 5.2, -18.2, 90, rgb("#E8A317"), lod, "sedan", i == 0)
    m.anchor("service", (x0, y1 - 1.0, 7.0)); m.anchor("door", (0, -12, 0)); m.meta["height"] = 17
    return [p]
