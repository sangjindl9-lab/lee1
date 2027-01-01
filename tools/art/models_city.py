"""도시 환경 모델: 가로 시설물, 나무, 움직이는 차량, 보행자, 열차."""
import math

import props as pr
from kit import E_BEACON, E_LIGHT, Part, rgb

REGISTRY = {}


def model(name, category="Environment", **meta):
    def deco(fn):
        REGISTRY[name] = (fn, category, meta)
        return fn
    return deco


DARK = rgb("#2C333A")
STEEL = rgb("#AEB6BD")
GLASS = rgb("#3B4A59")


@model("street_lamp", label="env.lamp")
def street_lamp(m, lod):
    p = Part()
    pr.street_lamp(p, 0, 0, 0, 6.0, lod)
    m.anchor("glow", (0, -1.25, 0)); m.meta["height"] = 6.2
    return [p]


@model("traffic_light", label="env.signal")
def traffic_light(m, lod):
    """신호등: 전기가 들어와야 켜진다(정전 때는 꺼진다)."""
    p = Part()
    p.cyl(0, 0, 0, 0.3, 0.14, DARK, r1=0.09, seg=6)
    p.cyl(0, 0, 0.3, 5.6, 0.07, DARK, seg=6)
    p.tube((0, 0, 5.4), (0, -4.2, 5.6), 0.05, DARK, 5)
    for hx, hy in ((0.0, -4.2), (0.0, -2.4)):
        p.box(hx - 0.55, hy - 0.16, 5.25, hx + 0.55, hy + 0.16, 5.65, rgb("#20262C"), lod=2)
        for i, c in enumerate((rgb("#FF4538"), rgb("#FFB52E"), rgb("#35D69B"))):
            cx = hx - 0.34 + i * 0.34
            seg = 8 if lod == 0 else 5
            p.flat([(cx + math.cos(2 * math.pi * k / seg) * 0.12, hy - 0.165, 5.45 + math.sin(2 * math.pi * k / seg) * 0.12) for k in range(seg)], c, "white",
                   (0.05 + i * 0.3, E_LIGHT), [(2.2 if i != 1 else 0.25, 0)] * seg)
    if lod == 0:                                                            # 보행 신호
        p.box(-0.14, -0.3, 2.6, 0.14, -0.1, 3.2, rgb("#20262C"), lod=2)
        p.flat([(-0.1, -0.305, 2.68), (0.1, -0.305, 2.68), (0.1, -0.305, 2.88), (-0.1, -0.305, 2.88)], rgb("#35D69B"), "white", (0.7, E_LIGHT), [(1.8, 0)] * 4)
    m.meta["height"] = 5.8
    return [p]


@model("bus_stop", label="env.busstop")
def bus_stop(m, lod):
    p = Part()
    for sx in (-1.8, 1.8):
        p.tube((sx, 0.6, 0), (sx, 0.6, 2.5), 0.05, STEEL, 5, "metal")
    p.box(-2.0, -0.5, 2.5, 2.0, 0.75, 2.6, rgb("#3F5268"), lod=2)
    p.wall((-1.8, 0.62), (1.8, 0.62), 0.3, 2.3, "glass", rgb("#9FB4C8"), lod=2)
    p.wall((1.8, 0.62), (-1.8, 0.62), 0.3, 2.3, "glass", rgb("#9FB4C8"), lod=2)
    if lod < 2:
        pr.bench(p, 0, 0.2, 0, 0)
        p.flat([(-1.7, -0.45, 2.49), (1.7, -0.45, 2.49), (1.7, 0.6, 2.49), (-1.7, 0.6, 2.49)][::-1], pr.WARM, "white", (0.6, E_LIGHT), [(1.0, 0)] * 4)
    m.meta["height"] = 2.7
    return [p]


def _tree(kind):
    def fn(m, lod):
        p = Part("tree%d" % kind)
        pr.tree(p, 0, 0, kind, 1.0, lod)
        m.meta["height"] = 5.0
        return [p]
    return fn


for _k, _n in ((0, "tree_a"), (1, "tree_pine"), (2, "tree_ginkgo")):
    model(_n, label="env.tree")(_tree(_k))


# ── 차량(원점은 차 중심, 앞이 -y) ───────────────────────────────────────────────
def vehicle(p, lod, length, width, body_h, cabin, tint, roof_h=0.55, wheel_r=0.33, kind="car"):
    hl, hw = length / 2, width / 2
    z0 = wheel_r * 0.75
    # 차체: 모서리를 깎은 팔각 단면으로 상자보다 부드럽게
    c = 0.18
    pts_low = [(-hw + c, -hl), (hw - c, -hl), (hw, -hl + c), (hw, hl - c), (hw - c, hl), (-hw + c, hl), (-hw, hl - c), (-hw, -hl + c)]
    n = len(pts_low)
    for i in range(n):
        a, b = pts_low[i], pts_low[(i + 1) % n]
        p.wall(a, b, z0, body_h, "white", tint, lod=2)
    p.flat([(x, y, body_h) for (x, y) in pts_low], tint)
    p.flat([(x, y, z0) for (x, y) in pts_low][::-1], tuple(v * 0.4 for v in tint))
    c0, c1 = cabin
    top = body_h + roof_h
    ins = 0.16
    cab = [(-hw + ins, c0 + 0.45), (hw - ins, c0 + 0.45), (hw - ins, c1 - 0.35), (-hw + ins, c1 - 0.35)]
    base = [(-hw + 0.05, c0), (hw - 0.05, c0), (hw - 0.05, c1), (-hw + 0.05, c1)]
    for i in range(4):                                                       # 기울어진 유리
        j = (i + 1) % 4
        p.quad((base[i][0], base[i][1], body_h), (base[j][0], base[j][1], body_h), (cab[j][0], cab[j][1], top), (cab[i][0], cab[i][1], top), "glass", GLASS)
    p.flat([(x, y, top) for (x, y) in cab], tint)
    if lod < 2:
        seg = 10 if lod == 0 else 6
        wy = hl - wheel_r - 0.45
        for sx in (-1, 1):
            for yy in (-wy, wy):
                p.tube((sx * (hw - 0.22), yy, wheel_r), (sx * (hw + 0.02), yy, wheel_r), wheel_r, DARK, seg)
        for sx in (-hw + 0.38, hw - 0.38):                                   # 전조등·후미등은 차가 스스로 켠다
            p.flat([(sx - 0.2, -hl - 0.01, z0 + 0.22), (sx + 0.2, -hl - 0.01, z0 + 0.22), (sx + 0.2, -hl - 0.01, z0 + 0.38), (sx - 0.2, -hl - 0.01, z0 + 0.38)],
                   rgb("#FFF3D0"), "white", (0.3, E_BEACON), [(2.0, 1.0)] * 4)
            p.flat([(sx + 0.2, hl + 0.01, z0 + 0.24), (sx - 0.2, hl + 0.01, z0 + 0.24), (sx - 0.2, hl + 0.01, z0 + 0.36), (sx + 0.2, hl + 0.01, z0 + 0.36)],
                   rgb("#D8262C"), "white", (0.3, E_BEACON), [(1.0, 1.0)] * 4)


def _car(tint, kind):
    def fn(m, lod):
        p = Part()
        if kind == "sedan":
            vehicle(p, lod, 4.5, 1.85, 0.82, (-1.25, 1.55), tint, 0.52)
        elif kind == "suv":
            vehicle(p, lod, 4.7, 1.95, 0.98, (-1.35, 2.2), tint, 0.62, 0.37)
        elif kind == "taxi":
            vehicle(p, lod, 4.5, 1.85, 0.82, (-1.25, 1.55), tint, 0.52)
            p.box(-0.28, -0.12, 1.34, 0.28, 0.12, 1.5, rgb("#FFE9A8"), lod=2)
            p.flat([(-0.26, -0.125, 1.36), (0.26, -0.125, 1.36), (0.26, -0.125, 1.48), (-0.26, -0.125, 1.48)], rgb("#FFE9A8"), "white", (0.2, E_BEACON), [(1.2, 1.0)] * 4)
        elif kind == "van":
            vehicle(p, lod, 5.2, 2.0, 1.05, (-2.0, 2.45), tint, 0.9, 0.36)
        m.anchor("lightF", (0, -2.6, 0.6)); m.meta["height"] = 1.6; m.meta["length"] = 4.6
        return [p]
    return fn


for _n, _c, _kd in (("car_white", "#E4E7EA", "sedan"), ("car_black", "#23282E", "sedan"), ("car_blue", "#35567F", "sedan"), ("car_red", "#9C2F2B", "suv"),
                    ("car_gray", "#8F979D", "suv"), ("taxi", "#E8A317", "taxi"), ("van_white", "#E9EDF0", "van")):
    model(_n, "Vehicles", label="env.car")(_car(rgb(_c), _kd))


@model("bus", "Vehicles", label="env.bus")
def bus(m, lod):
    p = Part()
    tint = rgb("#2F7FBF")
    L, W = 11.0, 2.5
    p.box(-W / 2, -L / 2, 0.42, W / 2, L / 2, 1.25, tint, lod=2)
    p.box(-W / 2, -L / 2, 1.25, W / 2, L / 2, 2.55, rgb("#E9EDF0"), faces="", lod=2)
    p.wall((-W / 2, -L / 2), (W / 2, -L / 2), 1.25, 2.6, "glass", GLASS, lod=2)
    p.wall((W / 2, L / 2), (-W / 2, L / 2), 1.25, 2.6, "white", tint, lod=2)
    for (a, b) in (((W / 2, -L / 2), (W / 2, L / 2)), ((-W / 2, L / 2), (-W / 2, -L / 2))):
        # 실내등이 켜진 창(자체 전원)
        p.wall(a, b, 1.25, 2.6, "white", rgb("#E9EDF0"), lod=2)
        if lod < 2:
            dy = 1 if b[1] > a[1] else -1
            for i in range(6):
                y0 = a[1] + dy * (0.8 + i * 1.6)
                nx = 0.02 if a[0] > 0 else -0.02
                q = [(a[0] + nx, y0, 1.45), (a[0] + nx, y0 + dy * 1.3, 1.45), (a[0] + nx, y0 + dy * 1.3, 2.35), (a[0] + nx, y0, 2.35)]
                p.poly(q, [(0.5, 0.79)] * 4, rgb("#FFE9C0"), (0.13 * i, E_BEACON), [(0.8, 1.0)] * 4)
    p.flat([(-W / 2, -L / 2, 2.6), (W / 2, -L / 2, 2.6), (W / 2, L / 2, 2.6), (-W / 2, L / 2, 2.6)], rgb("#D0D5DA"))
    if lod < 2:
        for yy in (-3.4, 3.2):
            for sx in (-1, 1):
                p.tube((sx * (W / 2 - 0.25), yy, 0.48), (sx * (W / 2 + 0.02), yy, 0.48), 0.48, DARK, 8)
        for sx in (-0.8, 0.8):
            p.flat([(sx - 0.22, -L / 2 - 0.01, 0.6), (sx + 0.22, -L / 2 - 0.01, 0.6), (sx + 0.22, -L / 2 - 0.01, 0.8), (sx - 0.22, -L / 2 - 0.01, 0.8)], rgb("#FFF3D0"), "white", (0.3, E_BEACON), [(2.0, 1.0)] * 4)
            p.flat([(sx + 0.22, L / 2 + 0.01, 0.6), (sx - 0.22, L / 2 + 0.01, 0.6), (sx - 0.22, L / 2 + 0.01, 0.78), (sx + 0.22, L / 2 + 0.01, 0.78)], rgb("#D8262C"), "white", (0.3, E_BEACON), [(1.0, 1.0)] * 4)
    m.meta["height"] = 2.7; m.meta["length"] = 11.0
    return [p]


def _train(kind):
    def fn(m, lod):
        p = Part()
        white, blue = rgb("#EEF1F3"), rgb("#2F5FA8")
        L, W = 20.0, 2.9
        nose = 3.2 if kind == "loco" else 0.0
        p.box(-W / 2, -L / 2 + nose, 0.55, W / 2, L / 2, 3.4, white, lod=2)
        p.box(-W / 2 - 0.01, -L / 2 + nose, 0.9, W / 2 + 0.01, L / 2, 1.35, blue, faces="ew", lod=2)
        if kind == "loco":                                                   # 유선형 앞머리
            for sx in (-1, 1):
                p.flat([(sx * W / 2, -L / 2 + nose, 0.55), (sx * 0.5, -L / 2, 0.9), (sx * 0.5, -L / 2, 2.2), (sx * W / 2, -L / 2 + nose, 3.4)][::sx], white)
            p.flat([(-0.5, -L / 2, 0.9), (0.5, -L / 2, 0.9), (0.5, -L / 2, 2.2), (-0.5, -L / 2, 2.2)], white)
            p.flat([(-0.5, -L / 2, 2.2), (0.5, -L / 2, 2.2), (W / 2, -L / 2 + nose, 3.4), (-W / 2, -L / 2 + nose, 3.4)], GLASS, "glass")
            p.flat([(-W / 2, -L / 2 + nose, 0.55), (W / 2, -L / 2 + nose, 0.55), (0.5, -L / 2, 0.9), (-0.5, -L / 2, 0.9)], blue)
            for sx in (-0.3, 0.3):
                p.flat([(sx - 0.12, -L / 2 - 0.01, 1.1), (sx + 0.12, -L / 2 - 0.01, 1.1), (sx + 0.12, -L / 2 - 0.01, 1.3), (sx - 0.12, -L / 2 - 0.01, 1.3)], rgb("#FFF3D0"), "white", (0.3, E_BEACON), [(2.5, 1.0)] * 4)
        if lod < 2:
            for sx in (-1, 1):                                               # 객실 창(자체 전원)
                for i in range(7):
                    y0 = -L / 2 + nose + 1.0 + i * ((L - nose - 2.0) / 7)
                    x = sx * (W / 2 + 0.02)
                    q = [(x, y0, 1.7), (x, y0 + 1.7, 1.7), (x, y0 + 1.7, 2.7), (x, y0, 2.7)]
                    p.poly(q if sx > 0 else q[::-1], [(0.5, 0.79)] * 4, rgb("#FFE9C0"), (0.11 * i, E_BEACON), [(0.8, 1.0)] * 4)
            for yy in (-L / 2 + nose + 2.5, L / 2 - 2.5):
                p.box(-1.0, yy - 1.4, 0.1, 1.0, yy + 1.4, 0.55, DARK, lod=2)
        m.meta["height"] = 3.6; m.meta["length"] = L
        return [p]
    return fn


model("train_loco", "Vehicles", label="env.train")(_train("loco"))
model("train_car", "Vehicles", label="env.train")(_train("car"))


def _person(shirt, pants, skin=rgb("#E8C4A0"), hair=rgb("#2B2320")):
    def fn(m, lod):
        p = Part()
        seg = 7 if lod == 0 else 5
        for sx in (-0.09, 0.09):
            p.cyl(sx, 0, 0, 0.82, 0.075, pants, r1=0.085, seg=seg)
        p.cyl(0, 0, 0.8, 1.38, 0.19, shirt, r1=0.16, seg=seg)
        if lod < 2:
            for sx in (-0.24, 0.24):
                p.tube((sx, 0, 1.33), (sx * 1.1, 0, 0.82), 0.055, shirt, 5)
            p.ball(0, 0, 1.56, 0.13, skin, 1.1, 7, 5)
            p.ball(0, 0.015, 1.62, 0.125, hair, 0.8, 7, 4)
        else:
            p.ball(0, 0, 1.56, 0.13, skin, 1.1, 5, 3)
        m.meta["height"] = 1.75
        return [p]
    return fn


for _n, _s, _pt in (("person_a", "#C8553D", "#2F3B4C"), ("person_b", "#3E6FA8", "#3A3A3A"), ("person_c", "#E6D7B0", "#5C4A3A"), ("worker", "#F2C230", "#2F4A6B")):
    model(_n, "Characters", label="env.person", ground=False)(_person(rgb(_s), rgb(_pt)))
