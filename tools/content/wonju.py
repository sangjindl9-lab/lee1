"""원주에서 영감을 받은 가상 도시: 건물 배치, 바닥(도로·강·철도·언덕) 메시, 스테이지 10개를 만든다.

좌표는 x 동쪽, y 북쪽(m). 게임(Unity)에서는 y 가 z 가 되고 회전 방향이 반대다.
스테이지를 고치거나 새로 만들 때는 이 파일의 STAGES 를 고치고 실행한 뒤 `dotnet run --project DomainTests` 로 검증한다.

출력
  Assets/Data/Cities/Resources/Cities/wonju.json
  Assets/Data/Levels/Resources/Levels/wonju-XX.json
  Assets/Art/Environment/Resources/Models/wonju_ground.bomesh
"""
import json
import math
import os
import random
import sys

ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "tools", "art"))
import kit                                           # noqa: E402
from kit import Part, rgb                            # noqa: E402

with open(os.path.join(ROOT, "tools", "art", "models.json"), encoding="utf-8") as f:
    MODELS = json.load(f)

rnd = random.Random(1202)
CITY = "wonju"      # 다른 도시 생성기(hanseong.py)가 이 모듈을 가져다 쓰면서 이 값과 아래 도로·강·철도 값을 바꾼다
INST = []           # 건물·시설 배치
PLANT_SITES = []    # 발전소 부지
DISTRICTS = []      # 스테이지 구역(사각형)
LAMPS = []


def place(model, x, y, rot=0, district="", iid=None):
    iid = iid or "%s_%d" % (model, len(INST))
    INST.append({"id": iid, "model": model, "x": round(x, 2), "z": round(y, 2), "rot": -rot, "district": district})
    return iid


def anchor_world(iid, name):
    """배치한 건물의 부착점(인입선이 붙는 곳)의 평면 좌표."""
    inst = next(i for i in INST if i["id"] == iid)
    a = next((a for a in MODELS[inst["model"]]["anchors"] if a["name"] == name), None)
    ax, ay = (a["pos"][0], a["pos"][2]) if a else (0.0, 0.0)
    t = math.radians(-inst["rot"])
    return (inst["x"] + ax * math.cos(t) - ay * math.sin(t), inst["z"] + ax * math.sin(t) + ay * math.cos(t))


# ── 도로망 ─────────────────────────────────────────────────────────────────────
ROADS = [
    # (이름, (x0,y0), (x1,y1), 폭)
    ("avenue", (-262, 0), (340, 0), 14),
    ("south", (-262, -120), (206, -120), 10),
    ("north", (-262, 120), (206, 120), 10),
    ("w1", (-150, -206), (-150, 176), 10),
    ("w2", (-30, -206), (-30, 176), 10),
    ("e1", (90, -206), (90, 176), 10),
    ("river", (200, -206), (200, 176), 10),
]
RIVER_X = (236, 276)
RAIL_Y = (186.0, 193.0)
BOUNDS = (-270, -215, 420, 300)      # x0, y0, x1, y1


def cross_x():
    """남북 도로의 x 좌표(교차로 위치를 구할 때 쓴다)."""
    return sorted(a[0] for (n, a, b, w) in ROADS if a[0] == b[0])


def cross_y():
    return sorted(a[1] for (n, a, b, w) in ROADS if a[1] == b[1])


def avenue_y():
    return next(a[1] for (n, a, b, w) in ROADS if n == "avenue")


def build_city():
    # 1·2 스테이지: 남서쪽 주택가
    d = "d01"
    place("house_a", -240, -22, 0, d, "h1"); place("house_b", -222, -22, 0, d, "h2"); place("house_a", -204, -22, 0, d, "h3")
    d = "d02"
    place("house_b", -240, -98, 180, d, "g1"); place("house_a", -222, -98, 180, d, "g2"); place("house_a", -204, -98, 180, d, "g3")
    place("house_b", -186, -98, 180, d, "g4"); place("house_a", -168, -98, 180, d, "g5")
    place("house_a", -186, -22, 0, "d01x"); place("house_b", -168, -22, 0, "d01x")
    place("tree_a", -213, -60, 0, ""); place("tree_ginkgo", -195, -58, 0, ""); place("tree_a", -231, -62, 0, ""); place("tree_pine", -176, -60, 0, "")
    # 3 스테이지: 남서쪽 끝 전원주택
    d = "d03"
    place("country_house", -236, -150, 0, d, "c1"); place("country_house", -210, -178, 0, d, "c2"); place("country_house", -176, -152, 0, d, "c3"); place("house_a", -176, -186, 90, d, "c4")
    for (tx, ty) in ((-250, -196), (-224, -134), (-198, -150), (-190, -200), (-160, -172), (-244, -172)):
        place("tree_pine" if rnd.random() < 0.6 else "tree_a", tx, ty, 0, "")
    # 4 스테이지: 빌라촌과 편의점
    d = "d04"
    place("villa", -130, -24, 0, d, "v1"); place("villa_b", -108, -24, 0, d, "v2"); place("villa", -86, -24, 0, d, "v3")
    place("convenience", -62, -22, 0, d, "cvs1"); place("villa_b", -130, -56, 180, d, "v4"); place("villa", -108, -56, 180, d, "v5"); place("house_b", -84, -58, 180, d, "v6")
    # 5 스테이지: 남쪽 마을 전체
    d = "d05"
    for i, (mx, my, mr, mm) in enumerate(((-132, -140, 180, "house_a"), (-112, -140, 180, "house_b"), (-92, -140, 180, "house_a"), (-70, -140, 180, "house_b"),
                                            (-132, -186, 0, "house_b"), (-112, -186, 0, "house_a"), (-92, -186, 0, "house_a"), (-70, -186, 0, "country_house"))):
        place(mm, mx, my, mr, d, "m%d" % (i + 1))
    place("tree_a", -50, -160, 0, ""); place("tree_ginkgo", -50, -176, 0, ""); place("tree_a", -102, -163, 0, "")
    # 6 스테이지: 신축 단지(빌라·아파트)
    d = "d06"
    place("apartment_b", 30, -38, 0, d, "a1"); place("villa", -8, -88, 180, d, "a2"); place("villa_b", 14, -88, 180, d, "a3"); place("villa", 36, -88, 180, d, "a4"); place("shop_row", 66, -90, 180, d, "a5")
    # 7 스테이지: 학교와 상가
    d = "d07"
    place("school", -90, 62, 0, d, "s1"); place("shop_row", -130, 100, 180, d, "s2"); place("convenience", -52, 102, 180, d, "s3")
    # 8 스테이지: 공공기관 거리
    d = "d08"
    place("police", -236, 22, 0, d, "p1"); place("fire_station", -206, 24, 0, d, "p2"); place("shop_row", -176, 20, 0, d, "p3")
    place("villa", -240, 96, 180, d, "p4"); place("villa_b", -218, 96, 180, d, "p5"); place("convenience", -196, 98, 180, d, "p6"); place("house_b", -174, 98, 180, d, "p7")
    place("tree_ginkgo", -228, 58, 0, ""); place("tree_a", -200, 60, 0, ""); place("tree_a", -176, 60, 0, "")
    # 9 스테이지: 종합병원
    d = "d09"
    place("hospital", 30, 32, 0, d, "hos"); place("shop_row", 0, 98, 180, d, "k1"); place("villa", 34, 98, 180, d, "k2"); place("convenience", 62, 100, 180, d, "k3")
    # 10 스테이지: 도심
    d = "d10"
    place("office", 116, 20, 0, d, "o1"); place("hotel", 150, 20, 0, d, "o2"); place("apartment", 170, 68, 0, d, "o3"); place("shop_row", 118, 62, 0, d, "o4")
    place("apartment_tall", 170, 100, 0, "d10x", "o5x"); place("mart", 146, -52, 0, d, "o6"); place("apartment_b", 146, -100, 180, d, "o7"); place("shop_row", 112, 98, 180, d, "o8")
    # 아직 복구하지 못한 곳(다음 업데이트 스테이지): 역, 공단
    place("station", 30, 156, 0, "f01", "station"); place("factory", 146, -166, 0, "f02", "factory"); place("warehouse", 40, -166, 0, "f02", "warehouse")
    place("apartment_tall", -92, 150, 0, "f01"); place("apartment", -210, 150, 0, "f01"); place("office", 120, 150, 0, "f01"); place("hotel", 168, 148, 0, "f01")
    # 전력 기반 시설
    place("substation", 322, 48, 180, "grid", "substation")
    place("tower", 350, 110, 20, "grid"); place("tower", 372, 190, 20, "grid"); place("tower", 394, 270, 20, "grid")
    # 발전소 부지: 처음에는 비어 있고, 플레이어가 경영 화면에서 발전소를 지으면 그 자리에 모델이 놓인다
    PLANT_SITES.extend([
        {"id": "p1", "kind": "field", "x": 312, "z": -58, "rot": 0}, {"id": "p2", "kind": "field", "x": 344, "z": -58, "rot": 0},
        {"id": "p3", "kind": "field", "x": 376, "z": -58, "rot": 0}, {"id": "p4", "kind": "field", "x": 312, "z": -92, "rot": 0},
        {"id": "p5", "kind": "field", "x": 344, "z": -92, "rot": 0}, {"id": "r1", "kind": "river", "x": 256, "z": -160, "rot": 0},
    ])

    DISTRICTS.extend([
        {"id": "d01", "stage": 1, "rect": [-258, -58, -157, -7]},
        {"id": "d02", "stage": 2, "rect": [-258, -113, -157, -58]},
        {"id": "d03", "stage": 3, "rect": [-258, -206, -157, -127]},
        {"id": "d04", "stage": 4, "rect": [-143, -113, -37, -7]},
        {"id": "d05", "stage": 5, "rect": [-143, -206, -37, -127]},
        {"id": "d06", "stage": 6, "rect": [-23, -113, 83, -7]},
        {"id": "d07", "stage": 7, "rect": [-143, 7, -37, 113]},
        {"id": "d08", "stage": 8, "rect": [-258, 7, -157, 113]},
        {"id": "d09", "stage": 9, "rect": [-23, 7, 83, 113]},
        {"id": "d10", "stage": 10, "rect": [97, -113, 193, 113]},
        {"id": "grid", "stage": 0, "rect": [285, -90, 420, 300]},
    ])

    street_furniture()
    place("bus_stop", -96, -9.8, 0, ""); place("bus_stop", 40, 9.8, 180, ""); place("bus_stop", 150, -9.8, 0, "")


def street_furniture():
    # 가로등·신호등·가로수: 도로를 따라 놓는다
    for (name, a, b, w) in ROADS:
        length = math.hypot(b[0] - a[0], b[1] - a[1])
        dx, dy = (b[0] - a[0]) / length, (b[1] - a[1]) / length
        nx, ny = -dy, dx
        n = int(length / 32)
        for i in range(n + 1):
            t = 12 + i * 32
            if t > length - 8:
                break
            side = 1 if i % 2 else -1
            px, py = a[0] + dx * t + nx * side * (w / 2 + 1.4), a[1] + dy * t + ny * side * (w / 2 + 1.4)
            if RIVER_X[0] - 6 < px < RIVER_X[1] + 6 and name != "avenue":
                continue
            if near_crossing(px, py, 12):
                continue
            # 등기구가 도로 쪽을 향하게 돌린다
            if dx == 0:
                rot = 90 if side > 0 else 270
            else:
                rot = 0 if side > 0 else 180
            place("street_lamp", px, py, rot, "")
            LAMPS.append((px, py, rot))
            if name in ("avenue", "north", "south") and i % 2 == 0:
                place("tree_ginkgo" if name == "avenue" else "tree_a", px + dx * 9, py + dy * 9, 0, "")
    av = avenue_y()
    for cx in cross_x():
        for cy in cross_y():
            place("traffic_light", cx + 6.5, cy - 8.8 if cy == av else cy - 6.8, 90, "")
            place("traffic_light", cx - 6.5, cy + 8.8 if cy == av else cy + 6.8, 270, "")


# 모델이 차지하는 땅(반폭, 반깊이). .bomesh 에서 읽어 온다.
_FOOT = {}


def footprint(model):
    if model in _FOOT:
        return _FOOT[model]
    import struct
    import numpy as np
    cat = MODELS[model]["category"]
    path = os.path.join(ROOT, "Assets", "Art", cat, "Resources", "Models", model + ".bomesh")
    with open(path, "rb") as f:
        data = f.read()
    n = struct.unpack("<I", data[4:8])[0]
    head = json.loads(data[8:8 + n].decode("utf-8"))
    base = 8 + n
    hx = hz = 0.5
    for part in head["parts"]:
        lod = next((l for l in part["lods"] if l), None)
        if not lod:
            continue
        pos = np.frombuffer(data, np.float32, lod["verts"] * 3, base + lod["offset"]).reshape(-1, 3)
        hx = max(hx, float(np.abs(pos[:, 0] + part["pivot"][0]).max()))
        hz = max(hz, float(np.abs(pos[:, 2] + part["pivot"][2]).max()))
    _FOOT[model] = (hx, hz)
    return _FOOT[model]


def inst_rect(inst, pad=0.0):
    hx, hz = footprint(inst["model"])
    if abs(inst["rot"]) % 180 == 90:
        hx, hz = hz, hx
    return (inst["x"] - hx - pad, inst["z"] - hz - pad, inst["x"] + hx + pad, inst["z"] + hz + pad)


def rects_overlap(a, b):
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]


def road_rects(pad):
    out = []
    for (name, a, b, w) in ROADS:
        h = w / 2 + 2.6 + pad
        out.append((min(a[0], b[0]) - (h if a[0] == b[0] else 0), min(a[1], b[1]) - (h if a[1] == b[1] else 0),
                    max(a[0], b[0]) + (h if a[0] == b[0] else 0), max(a[1], b[1]) + (h if a[1] == b[1] else 0)))
    out.append((RIVER_X[0] - 14 - pad, BOUNDS[1], RIVER_X[1] + 14 + pad, BOUNDS[3]))
    out.append((BOUNDS[0], RAIL_Y[0] - 7 - pad, BOUNDS[2], RAIL_Y[1] + 7 + pad))
    return out


ZONES = None        # 다른 도시는 [(사각형, 건물 후보 목록)] 을 넣는다
TREE_AREA = (-262, -210, 228, 180)


def fill_city(stages):
    """스테이지와 상관없는 빈 땅을 건물·주차장·나무로 채운다.
    전선이 지나갈 수 있는 곳(스테이지 노드에서 34m 안쪽)에는 건물을 세우지 않고 나무만 심는다."""
    nodes = [(n["x"], n["z"]) for st in stages for n in st.o["nodes"]]
    taken = [inst_rect(i, 1.5) for i in INST if MODELS[i["model"]]["category"] in ("Buildings", "PowerSystems")]
    roads = road_rects(1.0)
    taken.extend((ps["x"] - 15, ps["z"] - 12, ps["x"] + 15, ps["z"] + 12) for ps in PLANT_SITES)
    district_of = lambda x, y: next((d["id"] for d in DISTRICTS if d["rect"][0] <= x <= d["rect"][2] and d["rect"][1] <= y <= d["rect"][3]), "")

    # 플레이어가 그을 수 있는 모든 전선 후보(같은 스테이지 안에서 65m 이내인 두 노드)
    spans = []
    for st in stages:
        ns = [(n["x"], n["z"]) for n in st.o["nodes"]]
        for i in range(len(ns)):
            for j in range(i + 1, len(ns)):
                if math.hypot(ns[i][0] - ns[j][0], ns[i][1] - ns[j][1]) <= 65.5:
                    spans.append((ns[i], ns[j]))

    def seg_hits(rect, a, b):
        # 선분과 사각형의 교차(Liang–Barsky)
        t0, t1 = 0.0, 1.0
        dx, dy = b[0] - a[0], b[1] - a[1]
        for (pp, q) in ((-dx, a[0] - rect[0]), (dx, rect[2] - a[0]), (-dy, a[1] - rect[1]), (dy, rect[3] - a[1])):
            if pp == 0:
                if q < 0:
                    return False
            else:
                r = q / pp
                if pp < 0:
                    if r > t1:
                        return False
                    t0 = max(t0, r)
                else:
                    if r < t0:
                        return False
                    t1 = min(t1, r)
        return True

    def free(rect, clearance):
        if any(rects_overlap(rect, r) for r in roads) or any(rects_overlap(rect, t) for t in taken):
            return False
        grown = (rect[0] - 2.5, rect[1] - 2.5, rect[2] + 2.5, rect[3] + 2.5)
        if any(grown[0] < nx < grown[2] and grown[1] < ny < grown[3] for (nx, ny) in nodes):
            return False
        return not any(seg_hits(grown, a, b) for (a, b) in spans)

    # (구역 사각형, 그 구역에 어울리는 건물 후보)
    low = ["house_a", "house_b", "house_a", "country_house"]
    mid = ["villa", "villa_b", "house_b", "convenience", "villa"]
    high = ["apartment_b", "villa", "shop_row", "apartment", "villa_b", "office"]
    zones = ZONES or [((-258, -206, -157, 113), low), ((-143, -206, -37, -7), mid), ((-143, 7, -37, 113), mid), ((-23, -206, 83, 113), high), ((97, -206, 193, 113), high),
             ((-258, 127, 193, 178), high), ((207, -206, 228, 178), mid)]
    added = 0
    for (zone, pool) in zones:
        y = zone[1] + 14
        row = 0
        while y < zone[3] - 10:
            x = zone[0] + 14 + (row % 2) * 7
            while x < zone[2] - 10:
                model = pool[rnd.randrange(len(pool))]
                rot = rnd.choice((0, 180, 90, 270)) if model in low else rnd.choice((0, 180))
                inst = {"model": model, "x": x, "z": y, "rot": -rot}
                rect = inst_rect(inst, 2.0)
                if free(rect, 34.0):
                    place(model, x, y, rot, district_of(x, y))
                    taken.append(rect)
                    added += 1
                    x += (rect[2] - rect[0]) + rnd.uniform(3, 9)
                else:
                    x += 6
            y += 24 + rnd.uniform(0, 6)
            row += 1
    # 나무: 남은 풀밭 곳곳에 작은 숲을 만든다
    trees = 0
    x0, y0, x1, y1 = TREE_AREA
    for _ in range(2600):
        if trees >= 330:
            break
        x, y = rnd.uniform(x0, x1), rnd.uniform(y0, y1)
        rect = (x - 2.2, y - 2.2, x + 2.2, y + 2.2)
        if any(rects_overlap(rect, r) for r in roads) or any(rects_overlap(rect, t) for t in taken):
            continue
        if any(math.hypot(x - nx, y - ny) < 6.5 for (nx, ny) in nodes):
            continue
        place(rnd.choice(("tree_a", "tree_a", "tree_ginkgo", "tree_pine")), x, y, rnd.choice((0, 90, 180, 270)), "")
        taken.append((x - 1.2, y - 1.2, x + 1.2, y + 1.2))
        trees += 1
        for _ in range(rnd.randrange(0, 3)):                                 # 두세 그루씩 모아 심는다
            tx, ty = x + rnd.uniform(-7, 7), y + rnd.uniform(-7, 7)
            r2 = (tx - 2.2, ty - 2.2, tx + 2.2, ty + 2.2)
            if any(rects_overlap(r2, r) for r in roads) or any(rects_overlap(r2, t) for t in taken) or any(math.hypot(tx - nx, ty - ny) < 6.5 for (nx, ny) in nodes):
                continue
            place(rnd.choice(("tree_a", "tree_ginkgo", "tree_pine")), tx, ty, 0, "")
            taken.append((tx - 1.2, ty - 1.2, tx + 1.2, ty + 1.2))
            trees += 1
    print("fill: buildings", added, "trees", trees)


def near_crossing(x, y, r):
    for cx in cross_x():
        for cy in cross_y():
            if abs(x - cx) < r and abs(y - cy) < r:
                return True
    return False


# ── 바닥 메시 ───────────────────────────────────────────────────────────────────
ASPHALT, PAVER, GRASS, SOIL = rgb("#C4C8CC"), rgb("#B9BDC0"), rgb("#86A064"), rgb("#9C917C")
WATER, BANK = rgb("#20364C"), rgb("#8E9489")


def tiled(p, x0, y0, x1, y1, z, band, tint, cell=8.0, vary=0.0):
    """넓은 수평면을 칸으로 나눠 무늬가 늘어나지 않게 깐다."""
    xs = [x0 + cell * i for i in range(int(math.ceil((x1 - x0) / cell)))] + [x1]
    ys = [y0 + cell * i for i in range(int(math.ceil((y1 - y0) / cell)))] + [y1]
    step = kit.BANDS[band]["metersH"]
    for i in range(len(xs) - 1):
        for j in range(len(ys) - 1):
            ya = ys[j]
            while ya < ys[j + 1] - 1e-6:
                yb = min(ys[j + 1], ya + step)
                k = 1.0
                if vary:
                    h = math.sin(xs[i] * 12.9898 + ya * 78.233) * 43758.5453
                    k = 1.0 + vary * ((h - math.floor(h)) - 0.5) * 2 + vary * 0.8 * math.sin(xs[i] * 0.021 + ya * 0.017)
                p.quad((xs[i], ya, z), (xs[i + 1], ya, z), (xs[i + 1], yb, z), (xs[i], yb, z), band, tuple(min(1.0, c * k) for c in tint), xs[i] % 64, 0)
                ya = yb


def road(p, a, b, w, z=0.02):
    (x0, y0), (x1, y1) = a, b
    horizontal = y0 == y1
    sw = 2.6
    if horizontal:
        tiled(p, x0, y0 - w / 2, x1, y0 + w / 2, z, "asphalt", ASPHALT, 16.0)
        for s in (-1, 1):                                                   # 인도와 경계석
            ya, yb = (y0 + s * w / 2, y0 + s * (w / 2 + sw)) if s > 0 else (y0 - w / 2 - sw, y0 - w / 2)
            tiled(p, x0, ya, x1, yb, 0.14, "paver", PAVER, 16.0)
            ye = y0 + s * w / 2
            p.wall((x1, ye), (x0, ye), z, 0.14, "white", rgb("#9EA4A9"), lod=2) if s > 0 else p.wall((x0, ye), (x1, ye), z, 0.14, "white", rgb("#9EA4A9"), lod=2)
        x = x0 + 4
        while x < x1 - 4:                                                   # 중앙선
            if not near_crossing(x + 2, y0, 10):
                p.quad((x, y0 - 0.08, z + 0.01), (x + 4, y0 - 0.08, z + 0.01), (x + 4, y0 + 0.08, z + 0.01), (x, y0 + 0.08, z + 0.01), "paint", rgb("#F2C230") if w > 12 else (1, 1, 1), x, 0)
            x += 8
    else:
        tiled(p, x0 - w / 2, y0, x0 + w / 2, y1, z, "asphalt", ASPHALT, 16.0)
        for s in (-1, 1):
            xa, xb = (x0 + s * w / 2, x0 + s * (w / 2 + sw)) if s > 0 else (x0 - w / 2 - sw, x0 - w / 2)
            tiled(p, xa, y0, xb, y1, 0.14, "paver", PAVER, 16.0)
            xe = x0 + s * w / 2
            p.wall((xe, y0), (xe, y1), z, 0.14, "white", rgb("#9EA4A9"), lod=2) if s > 0 else p.wall((xe, y1), (xe, y0), z, 0.14, "white", rgb("#9EA4A9"), lod=2)
        y = y0 + 4
        while y < y1 - 4:
            if not near_crossing(x0, y + 2, 10):
                p.quad((x0 - 0.08, y, z + 0.01), (x0 + 0.08, y, z + 0.01), (x0 + 0.08, y + 4, z + 0.01), (x0 - 0.08, y + 4, z + 0.01), "paint", (1, 1, 1), y, 0)
            y += 8


def crosswalks(p):
    z = 0.035
    av = avenue_y()
    for cx in cross_x():
        for cy in cross_y():
            wv = 10
            wh = 14 if cy == av else 10
            p.quad((cx - wv / 2, cy - wh / 2, z - 0.005), (cx + wv / 2, cy - wh / 2, z - 0.005), (cx + wv / 2, cy + wh / 2, z - 0.005), (cx - wv / 2, cy + wh / 2, z - 0.005), "asphalt", ASPHALT)
            for s in (-1, 1):                                               # 남북 방향 횡단보도
                yy = cy + s * (wh / 2 + 2.0)
                for k in range(int(wv / 1.0)):
                    xx = cx - wv / 2 + 0.25 + k * 1.0
                    p.quad((xx, yy - 1.5, z), (xx + 0.5, yy - 1.5, z), (xx + 0.5, yy + 1.5, z), (xx, yy + 1.5, z), "paint", (1, 1, 1), xx, 0)
                xx2 = cx + s * (wv / 2 + 2.0)
                for k in range(int(wh / 1.0)):
                    yy2 = cy - wh / 2 + 0.25 + k * 1.0
                    p.quad((xx2 - 1.5, yy2, z), (xx2 + 1.5, yy2, z), (xx2 + 1.5, yy2 + 0.5, z), (xx2 - 1.5, yy2 + 0.5, z), "paint", (1, 1, 1), xx2, 0)


def hill(p, cx, cy, r, h, tint, trees=0, seg=12, rings=4):
    """배경 언덕과 그 위의 숲(나무는 원뿔 하나씩)."""
    def pt(i, j):
        t = j / rings
        a = 2 * math.pi * i / seg
        rr = r * (1 - t) * (1 + 0.18 * math.sin(i * 2.3 + j))
        return (cx + math.cos(a) * rr, cy + math.sin(a) * rr, -0.5 + h * (1 - (1 - t) ** 2) * (0.85 + 0.15 * math.cos(i * 1.7)))
    for j in range(rings):
        for i in range(seg):
            a, b, c, d = pt(i, j), pt(i + 1, j), pt(i + 1, j + 1), pt(i, j + 1)
            shade = 0.8 + 0.25 * (j / rings) + 0.08 * math.sin(i * 1.3)
            tc = tuple(min(1.0, v * shade) for v in tint)
            if j == rings - 1:
                p.poly([a, b, c], [(a[0] / 64, 0.27), (b[0] / 64, 0.27), (c[0] / 64, 0.30)], tc)
            else:
                p.poly([a, b, c, d], [(a[0] / 64, 0.27), (b[0] / 64, 0.27), (c[0] / 64, 0.30), (d[0] / 64, 0.30)], tc)
    for _ in range(trees):
        a, t = rnd.random() * 6.283, 0.15 + rnd.random() * 0.75
        rr = r * (1 - t)
        x, y = cx + math.cos(a) * rr, cy + math.sin(a) * rr
        z = -0.5 + h * (1 - (1 - t) ** 2) * 0.88
        s = 0.9 + rnd.random() * 0.8
        g = 0.75 + rnd.random() * 0.4
        p.cyl(x, y, z, z + 5.5 * s, 1.9 * s, (0.16 * g, 0.30 * g, 0.20 * g), r1=0.0, seg=5, cap=False)


HILLS = ((470, 210, 150, 95, 70), (520, 40, 170, 120, 80), (440, -150, 130, 70, 50), (330, 330, 130, 80, 60), (120, 370, 170, 75, 70),
         (-120, 390, 180, 90, 70), (-330, 300, 150, 70, 50), (-400, 60, 150, 85, 60), (-390, -170, 140, 60, 40), (-150, -330, 170, 70, 60), (140, -340, 170, 65, 60), (600, 300, 200, 150, 60))


def clear_hills():
    """배경 산이 건물·전력 설비·발전소 부지·도로 시설을 덮지 않게 한다. 가장자리가 18%까지 들쭉날쭉하므로 그만큼 여유를 둔다."""
    pts = [(i["x"], i["z"]) for i in INST] + [(s["x"], s["z"]) for s in PLANT_SITES]
    out = []
    for (cx, cy, r, h, trees) in HILLS:
        nearest = min(math.hypot(x - cx, y - cy) for (x, y) in pts)
        rr = min(r, (nearest - 26) / 1.18)
        if rr < 55:
            continue
        out.append((cx, cy, rr, h * rr / r, int(trees * rr / r)))
    return out


def build_ground(name="wonju_ground"):
    p = Part("ground")
    av = avenue_y()
    x0, y0, x1, y1 = BOUNDS
    # 바탕: 시가지는 풀밭, 강 건너는 들판
    tiled(p, x0, y0, RIVER_X[0] - 8, y1 - 90, 0.0, "grass", GRASS, 16.0, 0.07)
    tiled(p, RIVER_X[1] + 8, y0, x1, y1, 0.0, "grass", rgb("#7E9A60"), 16.0, 0.07)
    tiled(p, x0, y1 - 90, RIVER_X[0] - 8, y1, 0.0, "grass", rgb("#7E9A60"), 16.0, 0.07)
    # 강: 둑 비탈과 수면
    zw = -2.2
    for (xa, xb, flip) in ((RIVER_X[0] - 8, RIVER_X[0], False), (RIVER_X[1], RIVER_X[1] + 8, True)):
        y = y0
        while y < y1:
            yy = min(y1, y + 16)
            if not flip:
                p.quad((xa, yy, 0), (xa, y, 0), (xb, y, zw), (xb, yy, zw), "paver", BANK, y, 0)
            else:
                p.quad((xb, y, 0), (xb, yy, 0), (xa, yy, zw), (xa, y, zw), "paver", BANK, y, 0)
            y = yy
    water = Part("water")
    y = y0
    while y < y1:
        yy = min(y1, y + 24)
        water.poly([(RIVER_X[0], y, zw + 0.5), (RIVER_X[1], y, zw + 0.5), (RIVER_X[1], yy, zw + 0.5), (RIVER_X[0], yy, zw + 0.5)], [(0.1, 0.165), (0.5, 0.165), (0.5, 0.17), (0.1, 0.17)], WATER)
        y = yy
    # 도로
    for (road_name, a, b, w) in ROADS:
        if road_name == "avenue":
            road(p, a, (RIVER_X[0] - 8, av), w)
            road(p, (RIVER_X[1] + 8, av), b, w)
        else:
            road(p, a, b, w)
    crosswalks(p)
    # 다리
    bx0, bx1 = RIVER_X[0] - 8, RIVER_X[1] + 8
    p.box(bx0, av - 9.8, -0.9, bx1, av + 9.8, 0.02, rgb("#B9BDC0"), "concrete", top=ASPHALT, top_band="asphalt", faces="nstb", lod=2)
    for yy in (av - 9.8, av + 9.2):
        p.box(bx0, yy, 0.02, bx1, yy + 0.6, 1.1, rgb("#C9CCCF"), "concrete", lod=2)
    for px in (RIVER_X[0] + 6, (RIVER_X[0] + RIVER_X[1]) / 2, RIVER_X[1] - 6):
        p.box(px - 1.2, av - 7.5, zw, px + 1.2, av + 7.5, -0.9, rgb("#A9AEB3"), "concrete", faces="nsew", lod=2)
    # 철도: 노반, 침목, 레일
    ry0, ry1 = RAIL_Y[0] - 3.2, RAIL_Y[1] + 3.2
    tiled(p, x0, ry0, x1, ry1, 0.25, "paver", SOIL, 32.0)
    p.wall((x0, ry0), (x1, ry0), 0, 0.25, "white", SOIL, lod=2)
    for ry in RAIL_Y:
        for s in (-0.72, 0.72):
            p.box(x0, ry + s - 0.04, 0.25, x1, ry + s + 0.04, 0.42, rgb("#8F979D"), "metal", faces="nst", lod=2)
        x = x0
        while x < x1:
            p.quad((x, ry - 1.2, 0.27), (x + 0.26, ry - 1.2, 0.27), (x + 0.26, ry + 1.2, 0.27), (x, ry + 1.2, 0.27), "white", rgb("#5C5048"))
            x += 1.6
    p.box(RIVER_X[0] - 8, ry0, -0.9, RIVER_X[1] + 8, ry1, 0.24, rgb("#7F868C"), "metal", faces="nsb", lod=2)       # 철교
    # 배경 산(치악산 쪽)과 언덕
    hills = Part("hills")
    for (cx, cy, r, h, trees) in clear_hills():
        hill(hills, cx, cy, r, h, rgb("#5E7A52"), trees)
    tiled(hills, x0 - 500, y0 - 500, x1 + 500, y0, -0.45, "grass", rgb("#6F8C58"), 250.0)
    tiled(hills, x0 - 500, y1, x1 + 500, y1 + 500, -0.45, "grass", rgb("#6F8C58"), 250.0)
    tiled(hills, x0 - 500, y0, x0, y1, -0.45, "grass", rgb("#6F8C58"), 250.0)
    tiled(hills, x1, y0, x1 + 500, y1, -0.45, "grass", rgb("#6F8C58"), 250.0)
    kit.bake_ao([p, water, hills], ground=False, rays=8, reach=2.5, strength=0.5)
    m = kit.Model(name, "Environment")
    m.add_lod([p, water, hills])
    m.meta["waterLevel"] = zw + 0.5
    path = os.path.join(ROOT, "Assets", "Art", "Environment", "Resources", "Models", name + ".bomesh")
    kit.write_bomesh(m, path)
    print("ground tris", kit.stats(m), "bytes", os.path.getsize(path))
    return m


# ── 스테이지 ───────────────────────────────────────────────────────────────────
WIRE = {"lv": (12, 40, "lv"), "lvh": (24, 40, "lv"), "mv": (30, 65, "mv")}     # 단가/m, 최대 경간, 전압
EQUIP = {"pole": 150, "tx50": 600, "tx100": 1000, "tx300": 2400, "gen100": 1500}


class Stage:
    def __init__(self, index, district, budget, reward, income, time_limit=0):
        self.o = {"id": "%s-%02d" % (CITY, index), "city": CITY, "index": index, "district": district, "budget": budget, "timeLimit": time_limit,
                  "reward": {"money": reward, "xp": 30 + index * 10, "incomePerHour": income}, "nodes": [], "lines": [], "wires": [], "equips": [],
                  "stock": {}, "blocked": [], "hints": [], "solutions": [], "stars": {}}
        self.pos = {}

    def node(self, nid, kind, xy, **kw):
        n = {"id": nid, "kind": kind, "x": round(xy[0], 2), "z": round(xy[1], 2)}
        n.update(kw)
        self.o["nodes"].append(n)
        self.pos[nid] = xy
        return nid

    def load(self, iid, demand=None, required=True, priority=0, level="lv", nid=None):
        model = next(i for i in INST if i["id"] == iid)["model"]
        meta = MODELS[model]["meta"]
        return self.node(nid or iid, "load", anchor_world(iid, "service"), demand=demand or meta.get("demand", 5), required=required,
                         priority=priority or meta.get("priority", 0), level=level, building=iid)

    def line(self, lid, a, b, wire, state="ok", switch="none"):
        self.o["lines"].append({"id": lid, "a": a, "b": b, "wire": wire, "state": state, "switch": switch})

    def dist(self, a, b):
        return math.hypot(self.pos[a][0] - self.pos[b][0], self.pos[a][1] - self.pos[b][1])

    def cost(self, ops):
        total = 0
        for op in ops:
            if op["op"] == "line":
                d = self.dist(op["a"], op["b"])
                assert d <= WIRE[op["wire"]][1] + 0.01, "%s: %s-%s 경간 %.1fm 초과" % (self.o["id"], op["a"], op["b"], d)
                total += math.ceil(WIRE[op["wire"]][0] * d)
            elif op["op"] == "equip":
                total += EQUIP[op["equip"]]
            elif op["op"] == "repair":
                l = next(x for x in self.o["lines"] if x["id"] == op["line"])
                total += 180 + math.ceil(6 * self.dist(l["a"], l["b"]))
        return total

    def solution(self, *ops):
        ops = list(ops)
        self.o["solutions"].append(ops)
        return self.cost(ops)

    def stars(self, saving, *bonus):
        self.o["stars"] = {"saving": saving, "bonus": list(bonus)}


def L(a, b, wire="lv"): return {"op": "line", "a": a, "b": b, "wire": wire}
def E(slot, equip): return {"op": "equip", "slot": slot, "equip": equip}
def SW(line): return {"op": "switch", "line": line}
def RP(line): return {"op": "repair", "line": line}


def build_stages():
    out = []

    # 1. 첫 복구 — 주택 3채에 저압선을 잇는다(끌어서 연결하기 배우기)
    s = Stage(1, "d01", 1200, 600, 60)
    s.node("src", "source", (-214, 9), cap=300, level="mv")
    s.node("tx", "transformer", (-214, -10), equip="tx50", cap=50)
    s.line("f1", "src", "tx", "mv")
    for h in ("h1", "h2", "h3"):
        s.load(h)
    s.o["wires"] = ["lv"]
    best = s.solution(L("tx", "h1"), L("tx", "h2"), L("tx", "h3"))
    s.stars({"type": "budget", "max": best + 40}, {"type": "maxUtil", "max": 0.5})
    s.o["hints"] = ["hint.drag", "hint.test"]
    out.append(s)

    # 2. 골목길 — 변압기에서 먼 집은 기존 전주를 거쳐야 한다
    s = Stage(2, "d02", 2500, 800, 80)
    s.node("src", "source", (-150, -68), cap=300, level="mv")
    s.node("tx", "transformer", (-162, -82), equip="tx50", cap=50)
    s.line("f1", "src", "tx", "mv")
    s.node("pa", "pole", (-195, -84)); s.node("pb", "pole", (-229, -84))
    for h in ("g1", "g2", "g3", "g4", "g5"):
        s.load(h)
    s.o["wires"] = ["lv"]
    best = s.solution(L("tx", "pa"), L("pa", "pb"), L("tx", "g5"), L("pa", "g4"), L("pa", "g3"), L("pb", "g2"), L("pb", "g1"))
    s.solution(L("tx", "pa"), L("pa", "pb"), L("tx", "g5"), L("tx", "g4"), L("pa", "g3"), L("pa", "g2"), L("pb", "g1"))
    s.stars({"type": "budget", "max": best + 60}, {"type": "maxUtil", "max": 0.8})
    s.o["hints"] = ["hint.span", "hint.pole"]
    out.append(s)

    # 3. 전주 세우기 — 외딴 전원주택까지는 빈 자리에 전주를 세워 잇는다
    s = Stage(3, "d03", 2600, 1000, 100)
    s.node("src", "source", (-150, -150), cap=300, level="mv")
    s.node("tx", "transformer", (-163, -166), equip="tx50", cap=50)
    s.line("f1", "src", "tx", "mv")
    s.node("s1", "slot", (-192, -168)); s.node("s2", "slot", (-222, -160)); s.node("s3", "slot", (-206, -196)); s.node("s4", "slot", (-246, -180))
    for h in ("c1", "c2", "c3", "c4"):
        s.load(h)
    s.o["wires"] = ["lv"]; s.o["equips"] = ["pole"]
    best = s.solution(E("s1", "pole"), E("s2", "pole"), L("tx", "s1"), L("s1", "s2"), L("tx", "c3"), L("tx", "c4"), L("s1", "c2"), L("s2", "c1"))
    s.solution(E("s1", "pole"), E("s3", "pole"), E("s2", "pole"), L("tx", "s1"), L("s1", "s3"), L("s1", "s2"), L("tx", "c3"), L("tx", "c4"), L("s3", "c2"), L("s2", "c1"))
    s.stars({"type": "budget", "max": best + 80}, {"type": "maxUtil", "max": 0.8})
    s.o["hints"] = ["hint.slot"]
    out.append(s)

    # 4. 변압기 용량 — 변압기 두 대에 부하를 나눠야 한다
    s = Stage(4, "d04", 3200, 1300, 140)
    s.node("src", "source", (-150, -40), cap=400, level="mv")
    s.node("txa", "transformer", (-140, -40), equip="tx50", cap=50); s.node("txb", "transformer", (-74, -40), equip="tx100", cap=100)
    s.node("pm", "pole", (-108, -40))
    s.line("f1", "src", "txa", "mv"); s.line("f2", "txa", "pm", "mv"); s.line("f3", "pm", "txb", "mv")
    for h in ("v1", "v2", "v3", "v4", "v5"):
        s.load(h)
    s.load("cvs1"); s.load("v6")
    s.o["wires"] = ["lv", "lvh"]
    best = s.solution(L("txa", "v1"), L("txa", "v4"), L("txb", "pm", "lvh"), L("pm", "v2"), L("pm", "v5"), L("txb", "v3"), L("txb", "cvs1"), L("txb", "v6"))
    s.stars({"type": "budget", "max": best + 100}, {"type": "maxUtil", "max": 1.0})
    s.o["hints"] = ["hint.capacity"]
    out.append(s)

    # 5. 마을 전체 연결 — 전선이 모자라다. 가장 짧게 잇는 길을 찾는다
    s = Stage(5, "d05", 4800, 1600, 170)
    s.node("src", "source", (-150, -163), cap=400, level="mv")
    s.node("tx", "transformer", (-140, -163), equip="tx100", cap=100)
    s.line("f1", "src", "tx", "mv")
    s.node("p1", "pole", (-122, -163)); s.node("p2", "pole", (-101, -163)); s.node("p3", "pole", (-80, -163)); s.node("p4", "pole", (-58, -163))
    for i in range(1, 9):
        s.load("m%d" % i)
    s.o["wires"] = ["lv", "lvh"]
    ops = [L("tx", "p1", "lvh"), L("p1", "p2", "lvh"), L("p2", "p3"), L("p3", "p4"), L("p1", "m1"), L("p1", "m5"), L("p2", "m2"), L("p2", "m6"), L("p3", "m3"), L("p3", "m7"), L("p4", "m4"), L("p4", "m8")]
    best = s.solution(*ops)
    wire_len = sum(s.dist(o["a"], o["b"]) for o in ops)
    s.o["stock"] = {"lv": round(wire_len - sum(s.dist(o["a"], o["b"]) for o in ops[:2]) + 14), "lvh": round(sum(s.dist(o["a"], o["b"]) for o in ops[:2]) + 6)}
    s.stars({"type": "budget", "max": best + 60}, {"type": "wire", "max": round(wire_len + 6)})
    s.o["hints"] = ["hint.wire"]
    out.append(s)

    # 6. 특고압 인출 — 간선에서 특고압선을 끌어와 변압기를 새로 세운다. 아파트는 특고압을 직접 받는다
    s = Stage(6, "d06", 9000, 2400, 260)
    s.node("src", "source", (-30, -62), cap=600, level="mv")
    s.node("q1", "slot", (-18, -62)); s.node("q2", "slot", (14, -64)); s.node("q3", "slot", (50, -64)); s.node("q4", "slot", (30, -12))
    s.load("a1", level="mv"); s.load("a2"); s.load("a3"); s.load("a4"); s.load("a5")
    s.o["wires"] = ["lv", "lvh", "mv"]; s.o["equips"] = ["pole", "tx50", "tx100"]
    best = s.solution(E("q1", "pole"), E("q2", "tx100"), E("q3", "tx50"), L("src", "q1", "mv"), L("q1", "q2", "mv"), L("q2", "q3", "mv"), L("q1", "a1", "mv"),
                      L("q2", "a2"), L("q2", "a3"), L("q2", "a4"), L("q3", "a5"))
    s.stars({"type": "budget", "max": best + 200}, {"type": "maxUtil", "max": 0.95})
    s.o["hints"] = ["hint.mv", "hint.transformer"]
    out.append(s)

    # 7. 고장 구간 분리 — 끊어진 선로를 개폐기로 떼어내고 예비 선로로 돌려 보낸다
    s = Stage(7, "d07", 2500, 2600, 280)
    s.node("srcA", "source", (-150, 40), cap=500, level="mv"); s.node("srcB", "source", (-30, 84), cap=500, level="mv")
    s.node("k1", "pole", (-140, 40)); s.node("k2", "pole", (-140, 84)); s.node("k3", "pole", (-96, 88)); s.node("k4", "pole", (-52, 84))
    s.node("txs", "transformer", (-140, 96), equip="tx100", cap=100); s.node("txc", "transformer", (-52, 96), equip="tx50", cap=50)
    s.line("f1", "srcA", "k1", "mv"); s.line("bad", "k1", "k2", "mv", "fault", "closed"); s.line("f3", "k2", "k3", "mv", "ok", "closed"); s.line("f4", "k3", "k4", "mv")
    s.line("tie", "srcB", "k4", "mv", "ok", "open"); s.line("f5", "k2", "txs", "mv"); s.line("f6", "k4", "txc", "mv")
    s.load("s1", level="mv"); s.load("s2"); s.load("s3")
    s.line("sv1", "k3", "s1", "mv"); s.line("sv2", "txs", "s2", "lvh"); s.line("sv3", "txc", "s3", "lv")
    s.o["wires"] = ["mv", "lv"]
    s.solution(SW("bad"), SW("tie"))
    s.solution(RP("bad"))
    s.stars({"type": "budget", "max": 0}, {"type": "noRepair", "max": 0})
    s.o["hints"] = ["hint.fault", "hint.switch"]
    out.append(s)

    # 8. 공공기관 거리 — 경찰서·소방서·상가가 먼저다. 나머지 집까지 살리려면 변압기 크기를 잘 골라야 한다
    s = Stage(8, "d08", 0, 3000, 320)
    s.node("src", "source", (-150, 60), cap=500, level="mv")
    s.node("r1", "slot", (-166, 62)); s.node("r2", "slot", (-200, 64)); s.node("r3", "slot", (-224, 64)); s.node("r4", "slot", (-246, 62))
    s.load("p1"); s.load("p2"); s.load("p3"); s.load("p4", required=False); s.load("p5", required=False); s.load("p6", required=False); s.load("p7", required=False)
    s.o["wires"] = ["lv", "lvh", "mv"]; s.o["equips"] = ["pole", "tx50", "tx100"]
    full = s.solution(E("r1", "tx100"), E("r2", "tx50"), E("r3", "tx100"), L("src", "r1", "mv"), L("r1", "r2", "mv"), L("r2", "r3", "mv"),
                      L("r1", "p3"), L("r1", "p7"), L("r2", "p6"), L("r2", "p5"), L("r3", "p2"), L("r3", "p1"), L("r3", "p4"))
    s.solution(E("r1", "tx50"), E("r2", "pole"), E("r3", "tx100"), L("src", "r1", "mv"), L("r1", "r2", "mv"), L("r2", "r3", "mv"), L("r1", "p3"), L("r3", "p2"), L("r3", "p1"))
    s.o["budget"] = full + 400
    s.stars({"type": "budget", "max": full + 150}, {"type": "optional", "max": 0})
    s.o["hints"] = ["hint.priority", "hint.optional"]
    out.append(s)

    # 9. 병원 비상전력 — 간선 용량이 모자라다. 비상발전기로 주변 상가를 떼어 맡기고 제한 시간 안에 복구한다
    s = Stage(9, "d09", 0, 3600, 400, 180)
    s.node("src", "source", (-30, 60), cap=300, level="mv")
    s.node("j1", "pole", (-16, 60)); s.node("j2", "pole", (-16, 84)); s.node("jt", "transformer", (8, 84), equip="tx100", cap=100)
    s.line("f1", "src", "j1", "mv"); s.line("f2", "j1", "j2", "mv"); s.line("f3", "j2", "jt", "mv")
    s.node("g1", "slot", (50, 86)); s.node("g2", "slot", (24, 88))
    s.load("hos", level="mv"); s.load("k1"); s.load("k2"); s.load("k3", required=False)
    s.o["wires"] = ["lv", "lvh", "mv"]; s.o["equips"] = ["gen100", "pole"]
    best = s.solution(L("j1", "hos", "mv"), E("g2", "gen100"), E("g1", "pole"), L("g2", "k1"), L("g2", "k2"), L("g2", "g1"), L("g1", "k3"))
    s.solution(L("j1", "hos", "mv"), E("g1", "gen100"), E("g2", "pole"), L("g1", "g2", "lvh"), L("g2", "jt", "lvh"), L("jt", "k1"), L("g1", "k2"), L("g1", "k3"))
    s.o["budget"] = best + 900
    s.stars({"type": "budget", "max": best + 150}, {"type": "optional", "max": 0}, {"type": "time", "max": 120})
    s.o["hints"] = ["hint.shortage", "hint.generator", "hint.time"]
    out.append(s)

    # 10. 도심 분배 — 간선 두 개의 용량 안에서 큰 건물을 나눠 맡긴다. 가까운 전주가 늘 정답은 아니다
    s = Stage(10, "d10", 0, 5000, 600)
    s.node("fa", "source", (90, 44), cap=480, level="mv"); s.node("fb", "source", (200, -30), cap=520, level="mv")
    s.node("n1", "pole", (104, 44)); s.node("n2", "pole", (140, 44)); s.node("n3", "pole", (176, 44)); s.node("n4", "pole", (104, 84))
    s.node("n5", "pole", (186, -30)); s.node("n6", "pole", (186, -76)); s.node("n7", "pole", (140, -16))
    s.node("tn", "transformer", (140, 84), equip="tx100", cap=100)
    s.line("a1", "fa", "n1", "mv"); s.line("a2", "n1", "n2", "mv"); s.line("a3", "n2", "n3", "mv"); s.line("a4", "n1", "n4", "mv"); s.line("a5", "n4", "tn", "mv")
    s.line("b1", "fb", "n5", "mv"); s.line("b2", "n5", "n6", "mv"); s.line("b3", "n5", "n7", "mv")
    s.load("o1", level="mv"); s.load("o2", level="mv"); s.load("o3", level="mv"); s.load("o6", level="mv"); s.load("o7", level="mv")
    s.load("o4"); s.load("o8")
    s.o["wires"] = ["lv", "lvh", "mv"]
    best = s.solution(L("n1", "o1", "mv"), L("n7", "o2", "mv"), L("n2", "o3", "mv"), L("n5", "o6", "mv"), L("n6", "o7", "mv"), L("tn", "o4"), L("tn", "o8"))
    s.solution(L("n7", "o1", "mv"), L("n3", "o2", "mv"), L("n3", "o3", "mv"), L("n7", "o6", "mv"), L("n6", "o7", "mv"), L("tn", "o4"), L("tn", "o8"))
    s.o["budget"] = best + 1500
    s.stars({"type": "budget", "max": best + 200}, {"type": "maxUtil", "max": 0.9})
    s.o["hints"] = ["hint.feeder"]
    out.append(s)

    return write_stages(out)


def write_stages(out):
    d = os.path.join(ROOT, "Assets", "Data", "Levels", "Resources", "Levels")
    os.makedirs(d, exist_ok=True)
    for s in out:
        s.o["lines"] = [l for l in s.o["lines"] if l]
        with open(os.path.join(d, s.o["id"] + ".json"), "w", encoding="utf-8") as f:
            json.dump(s.o, f, ensure_ascii=False, indent=1)
        print(s.o["id"], "budget", s.o["budget"], "solutions", [s.cost(x) for x in s.o["solutions"]], "stars", s.o["stars"]["saving"])
    return out


def main():
    build_city()
    stages = build_stages()
    fill_city(stages)
    build_ground()
    city = {
        "id": "wonju", "name": "city.wonju", "country": "kr", "bounds": list(BOUNDS), "instances": INST, "districts": DISTRICTS,
        "roads": [{"name": n, "a": list(a), "b": list(b), "width": w} for (n, a, b, w) in ROADS],
        "rail": {"z": list(RAIL_Y), "x0": BOUNDS[0], "x1": BOUNDS[2]},
        "stages": [s.o["id"] for s in stages],
        "camera": {"x": -60, "z": -10, "distance": 520, "yaw": 38, "pitch": 40},
        "ground": "wonju_ground",
        "plantSites": PLANT_SITES,
    }
    d = os.path.join(ROOT, "Assets", "Data", "Cities", "Resources", "Cities")
    os.makedirs(d, exist_ok=True)
    with open(os.path.join(d, "wonju.json"), "w", encoding="utf-8") as f:
        json.dump(city, f, ensure_ascii=False, separators=(",", ":"))
    print("city instances", len(INST), "districts", len(DISTRICTS))


if __name__ == "__main__":
    main()
