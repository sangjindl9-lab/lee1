"""전력설비 모델. 전선은 게임 실행 중에 부착점(anchor) 사이를 처지게 이어 그린다."""
import math

import props as pr
from kit import E_BEACON, E_LIGHT, Part, rgb

REGISTRY = {}


def model(name, category="PowerSystems", **meta):
    def deco(fn):
        REGISTRY[name] = (fn, category, meta)
        return fn
    return deco


POLE_C = rgb("#B7B4AC")
STEEL = rgb("#9AA3AB")
GALV = rgb("#B9C0C6")
PORCELAIN = rgb("#7A4A36")
INS_W = rgb("#E6E2D8")
TX_GRAY = rgb("#8E979D")
SAFETY = rgb("#F2C230")
GREEN_BOX = rgb("#4F7A5C")
CONCRETE = rgb("#B9BDC0")
GRAVEL = rgb("#A8A49A")


def insulator(p, x, y, z, h=0.32, lod=0, tint=PORCELAIN):
    """핀 애자: 갓이 겹친 모양."""
    if lod == 2:
        return
    if lod == 1:
        p.cyl(x, y, z, z + h, 0.07, tint, seg=5)
        return
    p.cyl(x, y, z, z + h, 0.035, tint, seg=6)
    for i in range(3):
        zz = z + h * (0.25 + i * 0.27)
        p.cyl(x, y, zz, zz + 0.05, 0.10 - i * 0.012, tint, r1=0.045, seg=8, bottom=True)


def pole_body(p, lod, h=12.0, x=0.0, y=0.0):
    seg = 10 if lod == 0 else 6
    p.cyl(x, y, 0, h, 0.19, POLE_C, r1=0.11, seg=seg, band="concrete" if lod == 0 else "white")
    if lod == 0:
        p.cyl(x, y, 0, 0.12, 0.42, CONCRETE, seg=10)                       # 기초
        for i in range(7):                                                  # 발판 볼트
            zz = 2.2 + i * 0.75
            sx = 0.2 if i % 2 else -0.2
            p.tube((x, y, zz), (x + sx, y, zz), 0.012, STEEL, 3, "metal")
        p.flat([(x - 0.09, y - 0.19, 1.6), (x + 0.09, y - 0.19, 1.6), (x + 0.09, y - 0.19, 1.95), (x - 0.09, y - 0.19, 1.95)], SAFETY)   # 전주 번호찰


def crossarm(p, lod, z, length=2.2, x=0.0, y=0.0, along="x"):
    a = (length / 2, 0.045) if along == "x" else (0.045, length / 2)
    p.box(x - a[0], y - a[1], z - 0.045, x + a[0], y + a[1], z + 0.045, GALV, "metal", lod=2)
    if lod == 0:
        p.tube((x - a[0] * 0.55, y, z - 0.04) if along == "x" else (x, y - a[1] * 0.55, z - 0.04), (x, y, z - 0.75), 0.015, GALV, 3, "metal")
        p.tube((x + a[0] * 0.55, y, z - 0.04) if along == "x" else (x, y + a[1] * 0.55, z - 0.04), (x, y, z - 0.75), 0.015, GALV, 3, "metal")


def pole_common(m, p, lod, h=12.0):
    """특고압 3상(위)과 저압 4선(아래)을 받는 표준 배전 전주."""
    pole_body(p, lod, h)
    crossarm(p, lod, h - 0.45)
    for i, dx in enumerate((-0.95, 0.0, 0.95)):
        insulator(p, dx, 0, h - 0.40, 0.34, lod)
        m.anchor("mv%d" % i, (dx, 0, h - 0.40 + 0.36))
    for i in range(4):                                                      # 저압 랙 애자
        zz = h - 3.1 - i * 0.22
        if lod == 0:
            p.cyl(0.24, 0, zz - 0.05, zz + 0.05, 0.055, INS_W, seg=6)
            p.tube((0.12, 0, zz), (0.24, 0, zz), 0.012, GALV, 3, "metal")
        m.anchor("lv%d" % i, (0.27, 0, zz))
    m.anchor("top", (0, 0, h))
    m.meta["height"] = h


@model("pole", label="eq.pole")
def pole(m, lod):
    p = Part()
    pole_common(m, p, lod)
    return [p]


def transformer_can(p, lod, x, y, z, s=1.0, tint=TX_GRAY):
    """주상변압기 본체: 방열핀, 부싱, 명판."""
    seg = 12 if lod == 0 else 7
    r, h = 0.36 * s, 0.95 * s
    p.cyl(x, y, z, z + h, r, tint, seg=seg, band="metal")
    p.cyl(x, y, z + h, z + h + 0.06, r * 1.04, tuple(c * 0.85 for c in tint), seg=seg)
    if lod == 0:
        for i in range(10):                                                 # 방열핀
            a = math.pi * (0.15 + 0.7 * i / 9) + math.pi
            c, sn = math.cos(a), math.sin(a)
            p.flat([(x + c * r, y + sn * r, z + 0.12), (x + c * (r + 0.12), y + sn * (r + 0.12), z + 0.12), (x + c * (r + 0.12), y + sn * (r + 0.12), z + h - 0.12), (x + c * r, y + sn * r, z + h - 0.12)], tuple(cc * 0.9 for cc in tint), "metal")
            p.flat([(x + c * (r + 0.12), y + sn * (r + 0.12), z + 0.12), (x + c * r, y + sn * r, z + 0.12), (x + c * r, y + sn * r, z + h - 0.12), (x + c * (r + 0.12), y + sn * (r + 0.12), z + h - 0.12)], tuple(cc * 0.9 for cc in tint), "metal")
        for dx in (-0.14, 0.14):
            insulator(p, x + dx * s, y, z + h + 0.06, 0.26, 0)
        p.flat([(x - 0.12, y - r - 0.005, z + 0.5 * h), (x + 0.12, y - r - 0.005, z + 0.5 * h), (x + 0.12, y - r - 0.005, z + 0.5 * h + 0.16), (x - 0.12, y - r - 0.005, z + 0.5 * h + 0.16)], SAFETY)
        p.cyl(x + r * 0.6, y - r * 0.8, z + 0.25, z + 0.34, 0.05, INS_W, seg=6)      # 저압 단자


def tx_pole(m, lod, cans=1, s=1.0):
    p = Part()
    pole_common(m, p, lod)
    h = 12.0
    p.box(-0.55, -0.5, h - 4.55, 0.55, -0.16, h - 4.47, GALV, "metal", lod=2)       # 변압기 받침대
    if lod == 0:
        p.tube((-0.5, -0.45, h - 4.5), (0, 0, h - 5.3), 0.02, GALV, 3, "metal"); p.tube((0.5, -0.45, h - 4.5), (0, 0, h - 5.3), 0.02, GALV, 3, "metal")
    for i in range(cans):
        cx = (i - (cans - 1) / 2) * 0.82 * s
        transformer_can(p, lod, cx, -0.48 * s - 0.05, h - 4.47, s)
    if lod < 2:                                                             # 컷아웃 스위치(COS)와 인하선
        crossarm(p, lod, h - 1.7, 1.8)
        for dx in (-0.7, 0.0, 0.7):
            p.tube((dx, -0.05, h - 1.72), (dx, -0.28, h - 2.25), 0.03, INS_W, 5)
            if lod == 0:
                p.tube((dx, 0, h - 0.1), (dx, -0.05, h - 1.72), 0.012, rgb("#20262C"), 3)
                p.tube((dx, -0.28, h - 2.25), ((0 if cans == 1 else dx * 0.8), -0.5, h - 3.3), 0.012, rgb("#20262C"), 3)
    m.anchor("tx", (0, -0.5, h - 4.0))
    m.meta["height"] = h
    return [p]


@model("pole_tx50", label="eq.tx50")
def pole_tx50(m, lod):
    return tx_pole(m, lod, 1, 0.9)


@model("pole_tx100", label="eq.tx100")
def pole_tx100(m, lod):
    return tx_pole(m, lod, 1, 1.15)


@model("pole_tx300", label="eq.tx300")
def pole_tx300(m, lod):
    return tx_pole(m, lod, 3, 1.0)


@model("slot", label="eq.slot", ground=False)
def slot(m, lod):
    """설비를 놓을 수 있는 빈 자리: 기초 콘크리트와 노란 표시."""
    p = Part()
    p.cyl(0, 0, 0, 0.1, 0.7, CONCRETE, seg=14 if lod == 0 else 8)
    p.cyl(0, 0, 0.1, 0.13, 0.5, SAFETY, seg=14 if lod == 0 else 8)
    p.cyl(0, 0, 0.13, 0.15, 0.32, rgb("#2C333A"), seg=10)
    if lod == 0:
        for i in range(4):
            a = math.pi / 4 + i * math.pi / 2
            p.cyl(math.cos(a) * 0.55, math.sin(a) * 0.55, 0.1, 0.28, 0.03, STEEL, seg=5, band="metal")   # 앵커 볼트
    m.anchor("top", (0, 0, 0.2))
    return [p]


@model("pad_tx", label="eq.padtx")
def pad_tx(m, lod):
    """지상변압기: 콘크리트 기초 위 초록 함."""
    p = Part()
    p.box(-1.1, -0.9, 0, 1.1, 0.9, 0.18, CONCRETE, "concrete", lod=2)
    p.box(-0.95, -0.7, 0.18, 0.95, 0.7, 1.55, GREEN_BOX, lod=2)
    p.box(-1.0, -0.75, 1.55, 1.0, 0.75, 1.63, tuple(c * 0.8 for c in GREEN_BOX), lod=2)
    if lod == 0:
        p.flat([(-0.02, -0.705, 0.25), (0.02, -0.705, 0.25), (0.02, -0.705, 1.5), (-0.02, -0.705, 1.5)], rgb("#2F4A38"))
        p.flat([(0.25, -0.706, 1.05), (0.6, -0.706, 1.05), (0.6, -0.706, 1.35), (0.25, -0.706, 1.35)], SAFETY)
        for i in range(6):                                                  # 환기 루버
            zz = 0.35 + i * 0.09
            p.flat([(-0.8, -0.706, zz), (-0.2, -0.706, zz), (-0.2, -0.706, zz + 0.04), (-0.8, -0.706, zz + 0.04)], rgb("#2F4A38"))
    m.anchor("mv0", (0, 0, 1.0)); m.anchor("lv0", (0, 0, 1.0)); m.anchor("top", (0, 0, 1.63)); m.meta["height"] = 1.7
    return [p]


@model("generator", label="eq.generator")
def generator(m, lod):
    """비상발전기(디젤): 방음 함체, 배기관, 연료탱크, 가동 표시등."""
    p = Part()
    p.box(-2.4, -1.3, 0, 2.4, 1.3, 0.2, CONCRETE, "concrete", lod=2)
    body = rgb("#D7B34A")
    p.box(-2.1, -1.0, 0.2, 2.1, 1.0, 2.3, body, "corrugated", top=tuple(c * 0.85 for c in body), lod=2)
    if lod < 2:
        for sx in (-1, 1):                                                  # 흡기 루버
            for i in range(7):
                zz = 0.55 + i * 0.2
                p.flat([(sx * 1.2 - 0.6, -1.005, zz), (sx * 1.2 + 0.6, -1.005, zz), (sx * 1.2 + 0.6, -1.005, zz + 0.1), (sx * 1.2 - 0.6, -1.005, zz + 0.1)], rgb("#3A3F45"))
        p.flat([(-0.3, -1.006, 0.9), (0.3, -1.006, 0.9), (0.3, -1.006, 1.7), (-0.3, -1.006, 1.7)], rgb("#2C333A"))             # 제어반
        p.flat([(-0.2, -1.008, 1.35), (0.2, -1.008, 1.35), (0.2, -1.008, 1.6), (-0.2, -1.008, 1.6)], rgb("#35D69B"), "white", (0.2, E_BEACON), [(1.2, 0)] * 4)
        p.cyl(1.5, 0.4, 2.3, 3.3, 0.13, STEEL, seg=8, band="metal")        # 배기관
        p.cyl(1.5, 0.4, 3.3, 3.42, 0.19, STEEL, r1=0.13, seg=8, band="metal")
        p.cyl(-3.3, 0, 0.5, 1.5, 0.55, rgb("#C23B36"), seg=10)             # 연료탱크
        p.box(-3.8, -0.5, 0, -2.8, 0.5, 0.5, STEEL, "metal", lod=2)
        pr.beacon(p, -1.8, 0.8, 2.3, lod, rgb("#FFB52E"), 0.3)
    m.anchor("lv0", (2.1, 0, 1.6)); m.anchor("top", (0, 0, 2.4)); m.anchor("smoke", (1.5, 0.4, 3.45)); m.meta["height"] = 3.4
    return [p]


@model("switchgear", label="eq.switch")
def switchgear(m, lod):
    """개폐기·배전반 함."""
    p = Part()
    p.box(-0.9, -0.55, 0, 0.9, 0.55, 0.14, CONCRETE, "concrete", lod=2)
    p.box(-0.8, -0.45, 0.14, 0.8, 0.45, 1.9, rgb("#C9CED3"), lod=2)
    p.box(-0.85, -0.5, 1.9, 0.85, 0.5, 1.98, rgb("#9AA3AB"), lod=2)
    if lod < 2:
        p.flat([(-0.01, -0.455, 0.2), (0.01, -0.455, 0.2), (0.01, -0.455, 1.85), (-0.01, -0.455, 1.85)], rgb("#6F7880"))
        p.flat([(-0.55, -0.456, 1.45), (-0.25, -0.456, 1.45), (-0.25, -0.456, 1.7), (-0.55, -0.456, 1.7)], SAFETY)
        for i, c in enumerate((rgb("#35D69B"), rgb("#FF5353"))):
            p.flat([(0.25 + i * 0.2, -0.457, 1.5), (0.35 + i * 0.2, -0.457, 1.5), (0.35 + i * 0.2, -0.457, 1.6), (0.25 + i * 0.2, -0.457, 1.6)], c, "white", (0.1 + i * 0.5, E_LIGHT), [(1.5, 0)] * 4)
    m.anchor("top", (0, 0, 2.0)); m.meta["height"] = 2.0
    return [p]


@model("ess", label="eq.ess")
def ess(m, lod):
    """ESS 저장장치: 컨테이너형 배터리와 공조기, 상태 표시등."""
    p = Part()
    p.box(-6.4, -1.6, 0, 6.4, 1.6, 0.3, CONCRETE, "concrete", lod=2)
    p.box(-6.1, -1.22, 0.3, 6.1, 1.22, 2.9, rgb("#E9EDF0"), "corrugated", top=rgb("#D0D5DA"), lod=2)
    p.box(-6.12, -1.24, 0.3, 6.12, -1.22, 0.75, rgb("#28D7FF"), faces="s", lod=2)
    if lod < 2:
        for i in range(6):
            x = -5.2 + i * 2.0
            p.flat([(x, -1.235, 0.85), (x + 1.6, -1.235, 0.85), (x + 1.6, -1.235, 2.7), (x, -1.235, 2.7)], rgb("#D5DADF"))
            p.flat([(x + 0.1, -1.24, 2.45), (x + 0.3, -1.24, 2.45), (x + 0.3, -1.24, 2.55), (x + 0.1, -1.24, 2.55)], rgb("#35D69B"), "white", (i / 6.0, E_LIGHT), [(2.0, 0)] * 4)
        for sx in (-4.5, 0, 4.5):
            pr.ac_unit(p, sx, 0.4, 2.9, 0, lod)
    m.anchor("mv0", (6.1, 0, 2.2)); m.anchor("lv0", (6.1, 0, 2.2)); m.anchor("top", (0, 0, 3.0)); m.meta["height"] = 3.6
    return [p]


def big_transformer(p, lod, x, y):
    """변전소 주변압기: 본체, 방열기, 콘서베이터, 부싱."""
    tint = rgb("#7F8A92")
    p.box(x - 2.6, y - 1.9, 0, x + 2.6, y + 1.9, 0.35, CONCRETE, "concrete", lod=2)
    p.box(x - 1.9, y - 1.1, 0.35, x + 1.9, y + 1.1, 3.3, tint, lod=2)
    if lod < 2:
        for sy in (-1, 1):                                                  # 방열기
            for i in range(9 if lod == 0 else 3):
                xx = x - 1.6 + i * (0.4 if lod == 0 else 1.5)
                p.box(xx, y + sy * 1.15 - 0.03, 0.7, xx + (0.28 if lod == 0 else 1.2), y + sy * 1.75, 3.0, tuple(c * 0.92 for c in tint), "metal", lod=2)
        p.push((x, y, 0), 0)
        p.tube((-1.5, 0, 4.2), (1.5, 0, 4.2), 0.42, tint, 8)                # 콘서베이터
        p.tube((-1.0, 0, 3.3), (-1.0, 0, 3.8), 0.08, tint, 5)
        p.pop()
        for i in range(3):
            insulator(p, x - 1.0 + i * 1.0, y - 0.6, 3.3, 1.1, min(lod, 1), rgb("#8A5A44"))
            insulator(p, x - 1.0 + i * 1.0, y + 0.6, 3.3, 0.7, min(lod, 1), rgb("#8A5A44"))


@model("substation", label="eq.substation", lot=(44, 34), aoReach=4.0)
def substation(m, lod):
    """변전소: 철구 구조물, 주변압기 2대, 차단기, 모선, 제어동, 울타리."""
    p = Part()
    pr.lot(p, -22, -17, 22, 17, "concrete", GRAVEL)
    seg = 8 if lod == 0 else 5
    # 인입 철구(문형)
    for gx in (-14.0, 0.0):
        for sy in (-9.0, 9.0):
            p.box(gx - 0.25, sy - 0.25, 0, gx + 0.25, sy + 0.25, 11.0, GALV, "metal", lod=2)
        p.box(gx - 0.3, -9.4, 10.4, gx + 0.3, 9.4, 11.0, GALV, "metal", lod=2)
        if lod < 2:
            for i in range(3):
                yy = -5.0 + i * 5.0
                for k in range(4):
                    p.cyl(gx, yy, 9.1 + k * 0.3, 9.3 + k * 0.3, 0.14, PORCELAIN, r1=0.06, seg=6, bottom=True)
                m.anchor("in%d_%d" % (0 if gx < -1 else 1, i), (gx, yy, 9.0))
    if lod < 2:                                                             # 모선(알루미늄 관)
        for i in range(3):
            yy = -5.0 + i * 5.0
            p.tube((-14.0, yy, 9.0), (0.0, yy, 9.0), 0.06, rgb("#C9CED3"), 5, "metal")
            p.tube((-7.0, yy, 9.0), (-7.0, yy, 5.2), 0.03, rgb("#30363C"), 3)
    big_transformer(p, lod, -7.0, -5.0)
    big_transformer(p, lod, -7.0, 6.0)
    # 차단기·단로기 열
    if lod < 2:
        for i in range(6):
            bx, by = 5.0 + (i % 3) * 3.0, -8.0 + (i // 3) * 6.0
            p.box(bx - 0.5, by - 0.5, 0, bx + 0.5, by + 0.5, 0.25, CONCRETE, "concrete", lod=2)
            p.box(bx - 0.35, by - 0.3, 0.25, bx + 0.35, by + 0.3, 1.5, rgb("#AEB6BD"), lod=2)
            for dy in (-0.18, 0.18):
                insulator(p, bx, by + dy, 1.5, 1.5, min(lod, 1), rgb("#8A5A44"))
        for i in range(3):
            p.tube((5.0 + i * 3.0, -8.0, 3.0), (5.0 + i * 3.0, -2.0, 3.0), 0.04, rgb("#C9CED3"), 4, "metal")
    # 배전 인출 철구: 도시로 나가는 특고압 선로가 시작되는 곳
    for i, yy in enumerate((-12.0, 0.0, 12.0)):
        p.cyl(18.0, yy, 0, 12.0, 0.2, POLE_C, r1=0.12, seg=seg, band="white")
        if lod < 2:
            crossarm(p, lod, 11.5, 2.2, 18.0, yy, "y")
            for k, dy in enumerate((-0.95, 0.0, 0.95)):
                insulator(p, 18.0, yy + dy, 11.55, 0.34, lod)
        m.anchor("feeder%d" % i, (18.0, yy, 11.9))
    # 제어동
    cx0, cy0, cx1, cy1 = 6.0, 6.5, 15.0, 13.5
    p.wall((cx0, cy0), (cx1, cy0), 0, 3.6, "brick", rgb("#C9B8A0"), [(0.8, 0.02, 1.1, 2.2, "door"), (3.0, 1.0, 1.6, 1.3, "win"), (6.0, 1.0, 1.6, 1.3, "win")], lod=lod, frame=rgb("#39424B"))
    p.wall((cx1, cy0), (cx1, cy1), 0, 3.6, "brick", rgb("#C9B8A0"), [(2.5, 1.0, 1.6, 1.3, "win")], lod=lod, frame=rgb("#39424B"))
    p.wall((cx1, cy1), (cx0, cy1), 0, 3.6, "brick", rgb("#C9B8A0"), lod=lod)
    p.wall((cx0, cy1), (cx0, cy0), 0, 3.6, "brick", rgb("#C9B8A0"), [(2.5, 1.0, 1.6, 1.3, "win")], lod=lod, frame=rgb("#39424B"))
    p.box(cx0 - 0.3, cy0 - 0.3, 3.6, cx1 + 0.3, cy1 + 0.3, 3.85, rgb("#6F7880"), top=rgb("#9AA2A8"), top_band="roofflat", lod=2)
    pr.wall_lamp(p, 6.3, cy0, 2.8, (0, -1), lod, 1.4)
    pr.ac_unit(p, cx1 + 0.45, 9.0, 0.04, 90, lod)
    # 조명탑·피뢰침
    for (lx, ly) in ((-20.0, -15.0), (-20.0, 15.0), (20.0, 15.0)):
        p.cyl(lx, ly, 0, 14.0, 0.16, GALV, r1=0.08, seg=seg, band="metal")
        if lod < 2:
            p.box(lx - 0.5, ly - 0.15, 13.4, lx + 0.5, ly + 0.15, 13.7, rgb("#2C333A"), lod=2)
            p.flat([(lx - 0.45, ly - 0.16, 13.42), (lx + 0.45, ly - 0.16, 13.42), (lx + 0.45, ly - 0.16, 13.68), (lx - 0.45, ly - 0.16, 13.68)], rgb("#FFF3D0"), "white", (0.3, E_LIGHT), [(2.0, 0)] * 4)
            pr.beacon(p, lx, ly, 14.0, lod)
    # 울타리와 경고판
    pts = [(-21.5, -16.5), (21.5, -16.5), (21.5, 16.5), (-21.5, 16.5)]
    if lod < 2:
        for i in range(4):
            a, b = pts[i], pts[(i + 1) % 4]
            n = int(math.hypot(b[0] - a[0], b[1] - a[1]) / 3.0)
            for k in range(n + 1):
                t = k / n
                p.tube((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 0), (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 2.4), 0.04, GALV, 4, "metal")
            for zz in (0.3, 1.3, 2.3):
                p.tube((a[0], a[1], zz), (b[0], b[1], zz), 0.02, GALV, 3, "metal")
        p.flat([(-1.0, -16.55, 1.0), (1.0, -16.55, 1.0), (1.0, -16.55, 2.0), (-1.0, -16.55, 2.0)], SAFETY)
    m.meta["height"] = 14
    return [p]


@model("tower", label="eq.tower", aoReach=2.0)
def tower(m, lod):
    """송전철탑: 격자 구조, 완금 3단, 현수 애자."""
    p = Part()
    h, base, top = 34.0, 3.6, 0.7
    seg = 4 if lod == 0 else 3
    levels = 9 if lod == 0 else (5 if lod == 1 else 3)

    def corner(t, i):
        w = base + (top - base) * t
        sx, sy = ((-1, -1), (1, -1), (1, 1), (-1, 1))[i]
        return (sx * w, sy * w, h * t)

    r = 0.09 if lod < 2 else 0.14
    for i in range(4):
        p.tube(corner(0, i), corner(0.82, i), r, GALV, seg, "metal")
        p.tube(corner(0.82, i), (corner(0.82, i)[0] * 0.5, corner(0.82, i)[1] * 0.5, h), r * 0.8, GALV, seg, "metal")
    for k in range(levels):
        t0, t1 = 0.82 * k / levels, 0.82 * (k + 1) / levels
        for i in range(4):
            j = (i + 1) % 4
            p.tube(corner(t1, i), corner(t1, j), r * 0.6, GALV, 3, "metal")
            if lod < 2:
                p.tube(corner(t0, i), corner(t1, j), r * 0.5, GALV, 3, "metal")
                p.tube(corner(t0, j), corner(t1, i), r * 0.5, GALV, 3, "metal")
    for a, zz in enumerate((h * 0.66, h * 0.78, h * 0.9)):                 # 완금
        span = 6.5 - a * 0.9
        for sx in (-1, 1):
            p.tube((0, -0.4, zz + 0.9), (sx * span, 0, zz), r * 0.7, GALV, 3, "metal")
            p.tube((0, 0.4, zz + 0.9), (sx * span, 0, zz), r * 0.7, GALV, 3, "metal")
            p.tube((0, 0, zz - 0.2), (sx * span, 0, zz), r * 0.7, GALV, 3, "metal")
            if lod < 2:
                for q in range(5):                                          # 현수 애자련
                    p.cyl(sx * span, 0, zz - 0.35 - q * 0.32, zz - 0.15 - q * 0.32, 0.16, INS_W, r1=0.05, seg=6, bottom=True)
            m.anchor("hv%d" % (a * 2 + (0 if sx < 0 else 1)), (sx * span, 0, zz - 1.8))
    for i in range(4):
        c = corner(0, i)
        p.box(c[0] - 0.5, c[1] - 0.5, 0, c[0] + 0.5, c[1] + 0.5, 0.4, CONCRETE, "concrete", lod=2)
    pr.beacon(p, 0, 0, h, lod)
    m.anchor("top", (0, 0, h)); m.meta["height"] = h
    return [p]


@model("solar", label="eq.solar", lot=(20, 14))
def solar(m, lod):
    """태양광 패널 어레이(3열)."""
    p = Part()
    pr.lot(p, -10, -7, 10, 7, "grass", rgb("#8FA66A"))
    blue, frame = rgb("#27476E"), rgb("#C9CED3")
    for row in range(3):
        y = -4.4 + row * 4.2
        z0, z1, dy = 0.7, 2.1, 2.4
        p.poly([(-8.5, y, z0), (8.5, y, z0), (8.5, y + dy, z1), (-8.5, y + dy, z1)], [(0.5, 0.51)] * 4, blue)
        p.flat([(8.5, y, z0 - 0.05), (-8.5, y, z0 - 0.05), (-8.5, y + dy, z1 - 0.05), (8.5, y + dy, z1 - 0.05)], rgb("#9AA3AB"))
        if lod < 2:
            n = 12 if lod == 0 else 4
            for i in range(n + 1):                                          # 패널 사이 프레임
                x = -8.5 + 17.0 * i / n
                p.flat([(x - 0.03, y, z0 + 0.01), (x + 0.03, y, z0 + 0.01), (x + 0.03, y + dy, z1 + 0.01), (x - 0.03, y + dy, z1 + 0.01)], frame, "metal")
            for t in (0.0, 0.5, 1.0):
                p.flat([(-8.5, y + dy * t - 0.03 * (t > 0.5), z0 + (z1 - z0) * t + 0.01), (8.5, y + dy * t - 0.03 * (t > 0.5), z0 + (z1 - z0) * t + 0.01),
                        (8.5, y + dy * t + 0.04, z0 + (z1 - z0) * t + 0.035), (-8.5, y + dy * t + 0.04, z0 + (z1 - z0) * t + 0.035)], frame, "metal")
            for i in range(5):
                x = -7.5 + i * 3.75
                p.tube((x, y + 0.3, 0), (x, y + 0.3, z0 + 0.15), 0.04, GALV, 4, "metal")
                p.tube((x, y + dy - 0.3, 0), (x, y + dy - 0.3, z1 - 0.2), 0.04, GALV, 4, "metal")
    p.box(8.8, -6.4, 0, 9.8, -5.4, 1.5, rgb("#D5DADF"), lod=2)             # 인버터 함
    m.anchor("lv0", (9.3, -5.9, 1.5)); m.anchor("mv0", (9.3, -5.9, 1.5)); m.anchor("top", (0, 0, 2.2)); m.meta["height"] = 2.4
    return [p]


@model("wind", label="eq.wind", aoReach=2.0)
def wind(m, lod):
    """풍력발전기: 탑과 나셀은 몸통, 날개는 따로 돌릴 수 있게 분리."""
    p = Part()
    seg = 12 if lod == 0 else 7
    white = rgb("#EEF1F3")
    h = 42.0
    p.cyl(0, 0, 0, 0.5, 2.6, CONCRETE, seg=seg, band="concrete" if lod == 0 else "white")
    p.cyl(0, 0, 0.5, h, 1.5, white, r1=0.9, seg=seg)
    p.push((0, 0, h), 0)
    p.tube((0, 1.8, 0.6), (0, -2.6, 0.6), 1.05, white, 8)
    p.pop()
    pr.beacon(p, 0, 1.2, h + 1.65, lod)
    rotor = Part("rotor", (0, -2.7, h + 0.6))
    rotor.tube((0, -2.6, h + 0.6), (0, -3.4, h + 0.6), 0.7, white, 8)
    for i in range(3):
        a = math.radians(90 + i * 120)
        c, s = math.cos(a), math.sin(a)
        n = 6 if lod == 0 else 3
        for k in range(n):
            t0, t1 = k / n, (k + 1) / n
            r0, r1 = 0.8 + 18.5 * t0, 0.8 + 18.5 * t1
            w0, w1 = 1.1 * (1 - t0 * 0.8), 1.1 * (1 - t1 * 0.8)

            def pt(r, w, side, depth):
                # 날개 폭은 회전면 안에서, 두께는 앞뒤(y)로
                return (c * r - s * w * side, -3.0 + depth, h + 0.6 + s * r + c * w * side)
            rotor.flat([pt(r0, w0, -0.5, -0.1), pt(r0, w0, 0.5, -0.1), pt(r1, w1, 0.5, -0.1), pt(r1, w1, -0.5, -0.1)], white)
            rotor.flat([pt(r0, w0, 0.5, 0.08), pt(r0, w0, -0.5, 0.08), pt(r1, w1, -0.5, 0.08), pt(r1, w1, 0.5, 0.08)], white)
    m.anchor("mv0", (0, 0, 2.0)); m.anchor("top", (0, 0, h)); m.meta["height"] = 62
    return [p, rotor]


@model("plant_site", label="eq.site", lot=(26, 20), ground=False)
def plant_site(m, lod):
    """발전소를 지을 수 있는 빈 부지: 자갈 바닥, 모서리 말뚝과 띠, 안내판."""
    p = Part()
    pr.lot(p, -13, -10, 13, 10, "paver", GRAVEL, z=0.05)
    if lod < 2:
        for (x, y) in ((-12.4, -9.4), (12.4, -9.4), (12.4, 9.4), (-12.4, 9.4), (0, -9.4), (0, 9.4)):
            p.cyl(x, y, 0.05, 1.1, 0.09, SAFETY, seg=6)
            p.cyl(x, y, 0.75, 0.95, 0.1, rgb("#2A3038"), seg=6)
        for (a, b) in (((-12.4, -9.4), (12.4, -9.4)), ((12.4, -9.4), (12.4, 9.4)), ((12.4, 9.4), (-12.4, 9.4)), ((-12.4, 9.4), (-12.4, -9.4))):
            p.tube((a[0], a[1], 0.9), (b[0], b[1], 0.9), 0.03, SAFETY, 4)
        p.tube((-9.5, -9.9, 0), (-9.5, -9.9, 2.4), 0.06, STEEL, 5, "metal")    # 안내판
        p.tube((-6.5, -9.9, 0), (-6.5, -9.9, 2.4), 0.06, STEEL, 5, "metal")
        p.box(-9.8, -10.0, 1.3, -6.2, -9.86, 2.5, rgb("#E9EDF0"), lod=2)
        p.flat([(-9.6, -10.01, 1.45), (-6.4, -10.01, 1.45), (-6.4, -10.01, 1.75), (-9.6, -10.01, 1.75)], rgb("#28D7FF"), "white", (0.3, E_LIGHT), [(1.0, 1)] * 4)
    m.anchor("top", (0, 0, 2.6)); m.meta["height"] = 2.6
    return [p]


@model("thermal", label="eq.thermal", lot=(26, 20), aoReach=4.0)
def thermal(m, lod):
    """가스 화력발전소: 터빈 건물, 배열회수 보일러, 굴뚝 2기, 연료 탱크, 냉각 설비, 변압기."""
    p = Part()
    pr.lot(p, -13, -10, 13, 10, "paver", rgb("#A9AEB3"), z=0.05)
    hall, trim = rgb("#C9D1D8"), rgb("#3E6E9A")
    p.box(-11, -3.5, 0.05, 1.5, 6.5, 8.0, hall, "corrugated", top=rgb("#AEB6BD"), lod=2)       # 터빈 건물
    p.box(-11.02, -3.52, 6.8, 1.52, 6.52, 7.3, trim, faces="nsew", lod=2)
    p.box(1.5, -1.5, 0.05, 7.0, 5.5, 11.0, rgb("#B4BCC3"), "corrugated", top=rgb("#9CA5AC"), lod=2)   # 보일러
    for i, sx in enumerate((3.0, 5.6)):                                          # 굴뚝
        p.cyl(sx, 2.0, 11.0, 22.0, 0.95, rgb("#D9DDE0"), r1=0.8, seg=12 if lod == 0 else 8, band="concrete")
        p.cyl(sx, 2.0, 19.2, 20.4, 0.86, rgb("#C23B36"), r1=0.84, seg=12 if lod == 0 else 8, cap=False)
        p.cyl(sx, 2.0, 16.6, 17.8, 0.9, rgb("#C23B36"), r1=0.88, seg=12 if lod == 0 else 8, cap=False)
        if lod < 2:
            pr.beacon(p, sx, 2.0, 22.0, lod, rgb("#FF4040"), 0.3 * i)
    p.cyl(9.8, 6.0, 0.05, 5.5, 2.4, rgb("#E4E7EA"), seg=14 if lod == 0 else 8, band="metal")             # 연료 탱크
    p.cyl(9.8, 0.2, 0.05, 4.2, 2.0, rgb("#E4E7EA"), seg=14 if lod == 0 else 8, band="metal")
    if lod < 2:
        for tz in (1.6, 3.4):
            p.cyl(9.8, 6.0, tz, tz + 0.12, 2.43, rgb("#9AA3AB"), seg=14, cap=False, band="metal")
        p.tube((7.0, 3.0, 2.0), (9.8, 3.0, 2.0), 0.18, rgb("#D8B23A"), 6, "metal")                       # 배관
        p.tube((9.8, 3.0, 2.0), (9.8, 3.8, 2.0), 0.18, rgb("#D8B23A"), 6, "metal")
        p.tube((-11, -5.0, 1.2), (1.0, -5.0, 1.2), 0.22, rgb("#D8B23A"), 6, "metal")
        for i in range(4):                                                       # 냉각 팬
            cx = -9.2 + i * 2.8
            p.box(cx - 1.1, -8.6, 0.05, cx + 1.1, -6.4, 2.2, rgb("#AEB6BD"), "metal", lod=2)
            p.cyl(cx, -7.5, 2.2, 2.5, 0.85, rgb("#5A636B"), seg=10)
        for i in range(5):                                                       # 건물 창과 출입문
            x = -9.6 + i * 2.2
            p.flat([(x, -3.53, 4.4), (x + 1.4, -3.53, 4.4), (x + 1.4, -3.53, 5.6), (x, -3.53, 5.6)], rgb("#9FB4C8"), "white", (i / 5.0, E_LIGHT), [(0.9, 1)] * 4)
        p.flat([(-5.5, -3.53, 0.1), (-2.5, -3.53, 0.1), (-2.5, -3.53, 3.4), (-5.5, -3.53, 3.4)], rgb("#5B6670"), "corrugated")
        pr.fence(p, [(-13, -10), (13, -10), (13, 10), (-13, 10)], 1.6, lod, rgb("#AEB6BD"), "metal", True, 0.08)
    big_transformer(p, lod, 9.6, -6.2)
    m.anchor("mv0", (9.6, -6.2, 4.4)); m.anchor("top", (0, 0, 8.2)); m.anchor("smoke", (3.0, 2.0, 22.2)); m.meta["height"] = 22.0
    return [p]


@model("hydro", label="eq.hydro", aoReach=4.0)
def hydro(m, lod):
    """소수력발전소: 강을 가로지르는 보(둑)와 수문 4개, 관리교, 한쪽 끝의 발전실. 길이 방향이 x 축이다."""
    p = Part()
    conc, dark = rgb("#BFC4C8"), rgb("#8E979D")
    half = 21.0
    p.box(-half, -2.2, -3.2, half, 2.2, 0.6, conc, "concrete", top=rgb("#A9AEB3"), lod=2)       # 보 본체
    piers = [-half + 8.4 * i for i in range(6)]
    for x in piers:                                                              # 수문 기둥
        p.box(x - 0.7, -2.8, -3.2, x + 0.7, 2.8, 4.2, conc, "concrete", lod=2)
    for i in range(5):                                                           # 수문(강철)
        x0, x1 = piers[i] + 0.7, piers[i + 1] - 0.7
        p.box(x0, -0.25, 0.6, x1, 0.25, 2.6, rgb("#3E6E9A"), "metal", lod=2)
        if lod < 2:
            p.box(x0, -0.32, 1.4, x1, 0.32, 1.6, rgb("#2E5578"), "metal", faces="nsew", lod=2)
    p.box(-half, -1.4, 4.2, half, 1.4, 4.6, rgb("#A9AEB3"), "concrete", lod=2)                   # 관리교
    if lod < 2:
        pr.railing(p, [(-half, -1.35), (half, -1.35)], 4.6, 1.0, lod)
        pr.railing(p, [(-half, 1.35), (half, 1.35)], 4.6, 1.0, lod)
        for i, x in enumerate(piers[1:-1]):
            p.box(x - 0.5, -0.5, 4.6, x + 0.5, 0.5, 6.0, dark, "metal", lod=2)                     # 권양기
            pr.beacon(p, x, 0, 6.0, lod, rgb("#FFB52E"), 0.2 * i)
    # 발전실(동쪽 둑 위)
    p.box(half, -5.0, 0.0, half + 9.0, 5.0, 6.0, rgb("#D9DDE0"), "concrete", top=rgb("#3E6E9A"), top_band="metal", lod=2)
    if lod < 2:
        for i in range(3):
            y = -3.6 + i * 2.6
            p.flat([(half - 0.02, y, 2.6), (half - 0.02, y + 1.6, 2.6), (half - 0.02, y + 1.6, 4.4), (half - 0.02, y, 4.4)], rgb("#9FB4C8"), "white", (i / 3.0, E_LIGHT), [(0.9, 1)] * 4)
        p.flat([(half + 3.0, -5.02, 0.1), (half + 5.2, -5.02, 0.1), (half + 5.2, -5.02, 3.0), (half + 3.0, -5.02, 3.0)], rgb("#5B6670"), "corrugated")
    big_transformer(p, lod, half + 4.5, 8.2)
    m.anchor("mv0", (half + 4.5, 8.2, 4.4)); m.anchor("top", (0, 0, 6.2)); m.meta["height"] = 6.2
    return [p]


@model("bucket_truck", "Vehicles", label="eq.bucket")
def bucket_truck(m, lod):
    """고소작업차: 붐대와 작업 바구니, 황색 경광등."""
    p = Part()
    cab, body = rgb("#F2C230"), rgb("#E9EDF0")
    p.box(-1.1, -3.4, 0.55, 1.1, -1.5, 2.35, cab, lod=2)
    p.box(-1.15, -1.5, 0.55, 1.15, 3.4, 1.25, body, lod=2)
    if lod < 2:
        p.wall((-1.0, -3.42), (1.0, -3.42), 1.45, 2.2, "glass", rgb("#3B4A59"), lod=2)
        p.wall((1.12, -3.2), (1.12, -2.0), 1.45, 2.2, "glass", rgb("#3B4A59"), lod=2)
        p.wall((-1.12, -2.0), (-1.12, -3.2), 1.45, 2.2, "glass", rgb("#3B4A59"), lod=2)
        for wy in (-2.5, 1.2, 2.5):
            for sx in (-1.15, 1.15):
                p.tube((sx - 0.12, wy, 0.48), (sx + 0.12, wy, 0.48), 0.48, rgb("#2C333A"), 8)
        for sx in (-0.7, 0.7):
            p.flat([(sx - 0.2, -3.43, 0.8), (sx + 0.2, -3.43, 0.8), (sx + 0.2, -3.43, 1.0), (sx - 0.2, -3.43, 1.0)], rgb("#FFF3D0"), "white", (0.4, E_BEACON), [(1.5, 0)] * 4)
        pr.beacon(p, 0, -2.4, 2.35, lod, rgb("#FFB52E"), 0.0)
        for (ox, oy) in ((-1.5, -0.6), (1.5, -0.6), (-1.5, 2.8), (1.5, 2.8)):           # 아웃트리거
            p.tube((ox * 0.75, oy, 0.7), (ox, oy, 0.7), 0.07, rgb("#2C333A"), 4)
            p.tube((ox, oy, 0.7), (ox, oy, 0.05), 0.06, STEEL, 4, "metal")
    p.cyl(0, 1.6, 1.25, 1.75, 0.45, cab, seg=8)
    boom = Part("boom", (0, 1.6, 1.75))
    boom.tube((0, 1.6, 1.75), (0, -1.4, 6.2), 0.16, body, 6)
    boom.tube((0, -1.4, 6.2), (0, -3.0, 9.4), 0.12, body, 6)
    boom.box(-0.55, -3.65, 9.1, 0.55, -2.75, 9.2, cab, lod=2)
    for (a, b) in (((-0.55, -3.65), (0.55, -3.65)), ((0.55, -3.65), (0.55, -2.75)), ((0.55, -2.75), (-0.55, -2.75)), ((-0.55, -2.75), (-0.55, -3.65))):
        boom.wall(a, b, 9.2, 10.2, "white", cab, lod=2)
        boom.wall(b, a, 9.2, 10.2, "white", tuple(c * 0.8 for c in cab), lod=2)
    m.anchor("bucket", (0, -3.2, 9.6)); m.meta["height"] = 10.5
    return [p, boom]
