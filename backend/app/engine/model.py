"""현장 전체 모델 만들기.

도면 여러 장 → 층별 건물 · 기구(설치점·높이·치수) · 배선 · 회로 · 제어그룹.
2D · 3D · 물량 · 회로 · 질의응답이 모두 이 모델 하나만 사용한다. 단위 mm.
근거가 없는 값은 반드시 basis(근거)와 sure=False 로 구분한다.
"""
from __future__ import annotations

import math
import re
from collections import Counter, defaultdict

import numpy as np
from shapely import affinity
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union
from shapely.prepared import prep

from . import kb
from .arch import Arch, straight_only
from .cad import Text
from .sheets import LEGEND_TYPES, OUT, PLAN_TYPES, TYPES, classify, estimate_scale, floor_name, paper_sheets, split_sheets
from .symbols import Finder, extract_legend, teach
from .wiring import Wiring, panel_schedule

R1 = lambda v: round(float(v), 1)  # noqa: E731
PREFIX = {"switch": "SW", "outlet": "CON", "floor_outlet": "FCON", "system_box": "SYS", "panel": "PNL", "led_panel": "LED", "led_bar": "LB", "downlight": "DL", "surface_light": "CL", "sensor_light": "SL", "pendant": "PD",
          "wall_light": "WL", "emergency_light": "EM", "exit_sign": "EX", "cctv_dome": "CAM", "cctv_bullet": "CAM", "cctv_ptz": "CAM", "data_outlet": "DATA", "tel_outlet": "TEL", "tv_outlet": "TV", "ap": "AP", "speaker_ceiling": "SPK",
          "speaker_wall": "SPK", "speaker_column": "SPK", "terminal": "TB", "rack": "RACK", "card_reader": "CR", "em_bell": "EB", "intercom": "IP", "smoke": "SD", "heat": "HD"}
SURCHARGE = {"전선관": 10, "전선": 10, "케이블": 5, "통신케이블": 5}


# ================================================================ 도면 읽기
def build_sheets(raws, log=lambda *_: None):
    """raws: [(file_id, filename, Raw)] → [Sheet]"""
    out = []
    byfile = defaultdict(list)
    for fid, name, raw in raws:
        byfile[(fid, name)].append(raw)
    for (fid, name), L in byfile.items():
        model = L[0]
        tmp = []
        if model.kind == "dxf":
            tmp = split_sheets(model)
            fr = [s for s in tmp if s.framed]
            extra = []
            for p in L[1:]:
                extra += paper_sheets(p, model)
                if not getattr(p, "viewports", []) and len(p.prims) > 60:
                    extra += [s for s in split_sheets(p) if len(s.prims) > 40]
            if extra and not fr:                       # 모델공간에 테두리가 없으면 배치(출력) 기준으로 도면을 나눈다
                tmp = extra
        else:
            for r in L:
                tmp += split_sheets(r)
        for i, s in enumerate(tmp):
            s.file, s.fid, s.id = name, fid, f"{fid}_{i}"
            classify(s, name)
            estimate_scale(s)
            s.localize()
            tb = [t for t in s.texts if re.search(r"도\s*면\s*명|도면번호|축\s*척|SCALE|DWG\.?\s*NO|DRAWING\s*(NO|TITLE)", t.s, re.I)]
            if s.framed and tb and min(t.x for t in tb) > 0.7 * s.w:
                s.title_box = (min(t.x - t.w for t in tb) - 200, 0, s.w, s.h * 0.45 if max(t.y for t in tb) < 0.45 * s.h else s.h)
            out.append(s)
    return out


def register(base: Arch, oth: Arch):
    """다른 도면을 기준 평면에 맞추는 이동량 (dx, dy, 근거, 일치도)"""
    gb, go = _axes(base.grids), _axes(oth.grids)
    dx = [gb[0][n] - go[0][n] for n in gb[0] if n in go[0]]
    dy = [gb[1][n] - go[1][n] for n in gb[1] if n in go[1]]
    if len(dx) >= 2 and len(dy) >= 2 and np.std(dx) < 60 and np.std(dy) < 60:
        a, b = float(np.median(dx)), float(np.median(dy))
        return a, b, f"축선 {len(dx) + len(dy)}개 일치", _overlap(base, oth, a, b)
    if base.walls.is_empty or oth.walls.is_empty:
        return None
    c = _correlate(base, oth)
    if c is None:
        return None
    return c[0], c[1], "벽체 모양 일치", c[2]


def _axes(grids):
    """축 번호를 가로줄(→x)과 세로줄(→y)로 나눈다"""
    X, Y = {}, {}
    for g in grids:
        row = sum(1 for q in grids if q is not g and abs(q["y"] - g["y"]) < 0.5 * g["r"])
        col = sum(1 for q in grids if q is not g and abs(q["x"] - g["x"]) < 0.5 * g["r"])
        if row >= 1 and row >= col:
            X.setdefault(g["n"], g["x"])
        elif col >= 1:
            Y.setdefault(g["n"], g["y"])
    return X, Y


def _overlap(a, b, dx, dy):
    if a.walls.is_empty or b.walls.is_empty:
        return 0.0
    q = affinity.translate(b.walls, dx, dy)
    return round(a.walls.buffer(40).intersection(q).area / max(1.0, min(a.walls.area, q.area)), 2)


def _correlate(a, b):
    import cv2
    A, B = a.walls.bounds, b.walls.bounds
    W = max(A[2] - A[0], B[2] - B[0]) * 2.1
    H = max(A[3] - A[1], B[3] - B[1]) * 2.1
    s = max(40.0, max(W, H) / 1400)
    n, m = int(H / s) + 2, int(W / s) + 2
    def ras(ar, o):
        im = np.zeros((n, m), np.uint8)
        for g in ar.walls.geoms:
            for ring, v in [(g.exterior, 1)] + [(r, 0) for r in g.interiors]:
                P = np.array(ring.coords)
                cv2.fillPoly(im, [((P - o) / s).astype(np.int32)], v)
        return cv2.GaussianBlur(im.astype(np.float32), (3, 3), 0)
    oa, ob = np.array(A[:2]) - (W * 0.25, H * 0.25), np.array(B[:2]) - (W * 0.25, H * 0.25)
    Fa, Fb = np.fft.rfft2(ras(a, oa)), np.fft.rfft2(ras(b, ob))
    c = np.fft.irfft2(Fa * np.conj(Fb), s=(n, m))
    y, x = np.unravel_index(int(c.argmax()), c.shape)
    y, x = y - n if y > n / 2 else y, x - m if x > m / 2 else x
    dx, dy = x * s + oa[0] - ob[0], y * s + oa[1] - ob[1]
    # 벽 선 위치로 1mm 단위까지 다듬기
    for ax in (0, 1):
        L = []
        for p in a.strips:
            if abs(math.sin(p["th"]) if ax == 1 else math.cos(p["th"])) > 0.02:
                continue
            for q in b.strips:
                if abs(p["th"] - q["th"]) < 0.02 and abs(p["t"] - q["t"]) < 6:
                    va = p["v"] if ax == 1 else -p["v"]
                    vb = q["v"] if ax == 1 else -q["v"]
                    d = va - vb - (dy if ax == 1 else dx)
                    if abs(d) < 1.6 * s:
                        L.append(d)
        if len(L) >= 3:
            h = np.round(np.array(L) / 5)
            k = Counter(h.tolist()).most_common(1)[0][0]
            f = float(np.median([d for d in L if abs(d - k * 5) <= 6]))
            if ax == 1:
                dy += f
            else:
                dx += f
    ov = _overlap(a, b, dx, dy)
    return (dx, dy, ov) if ov > 0.35 else None


# ================================================================ 높이 정보
def lines(s):
    """PDF 는 한 문장이 여러 조각으로 나뉜다. 같은 줄에 이어진 글자를 문장으로 다시 잇는다 → [(문장, 첫 조각)]"""
    k = (id(s.texts), len(s.texts), s.texts[0].x if s.texts else 0)
    if getattr(s, "_lines", (None,))[0] == k:
        return s._lines[1]
    T = sorted((t for t in s.texts if abs(math.sin(t.ang)) < 0.02 and t.h > 0), key=lambda t: (t.y, t.x))
    G = []
    for t in T:
        for g in reversed(G[-40:]):
            q = g[0]
            if abs(q.y - t.y) < 0.3 * q.h and abs(q.h - t.h) < 0.2 * q.h:
                g.append(t)
                break
        else:
            G.append([t])
    out = []
    for g in G:
        g.sort(key=lambda t: t.x)
        c, e = None, 0.0
        for t in g:
            w = t.w or 0
            if c and w and 0 <= (t.x - w / 2) - e < 2.6 * t.h:
                c[0] += " " + t.s.strip()
            else:
                c = [t.s.strip(), t]
                out.append(c)
            e = t.x + w / 2
    s._lines = (k, [(a, b) for a, b in out])
    return s._lines[1]


def more(s):
    """스캔 주기·단면도를 다시 읽은 글자 (도면 좌표 mm)"""
    if s.raw.kind != "image" or s.type not in ("단면도", "입면도", "일반사항") or re.search(r"목록", s.title or ""):
        return []
    from .pdf import reread
    k, (ox, oy) = s.mm, s.origin
    return [Text(t.s, (t.x - ox) * k, (t.y - oy) * k, t.h * k, 0.0, t.w * k, 0) for t in reread(s.raw)]


def notes(s):
    return lines(s) + [(t.s.strip(), t) for t in more(s)]


def levels(sheets):
    """단면도·입면도의 층 표시(1FL, FL+3,900 …) → {층: 높이}, 천장고, 근거"""
    lv, src = {}, None
    for s in sheets:
        if s.type not in ("단면도", "입면도"):
            continue
        L = []
        TX = s.texts + more(s)
        for t in TX:
            st = t.s.strip().upper().replace(" ", "")
            m = re.match(r"^▽?(?:지상)?(\d{1,2})(?:FL|F\.L|층|F)(?:LEVEL)?$", st) or re.match(r"^▽?(?:지하|B)(\d)(?:FL|F|층)?$", st)
            f = None
            if m:
                f = int(m[1]) * (-1 if re.match(r"^▽?(지하|B)", st) else 1)
            elif re.match(r"^▽?(RFL|ROOF|옥상|지붕)", st):
                f = 90
            if f is not None:
                L.append((f, t.y, t))
        by = {}
        for f, y, t in L:
            by.setdefault(f, []).append((y, t))
        if len(by) < 2:
            continue
        val = {}
        for f, q in by.items():
            for y, t in q:
                for u in TX:
                    m = re.search(r"([+-±]?)\s*(\d{1,3}(?:,\d{3})|\d{1,5})(?:\s*mm)?$", u.s.strip())
                    if m and abs(u.x - t.x) < 8 * t.h and abs(u.y - t.y) < 3 * t.h and re.search(r"F\.?L|±|\+|-|EL", u.s, re.I) and u is not t:
                        val[f] = float(m[2].replace(",", "")) * (-1 if m[1] == "-" else 1)
        ys = {f: float(np.median([y for y, _ in q])) for f, q in by.items()}
        o = min(ys, key=lambda f: abs(f - 1) if f < 90 else 99)
        z = {f: (y - ys[o]) for f, y in ys.items()}
        if len(val) >= 2 and all(abs((val.get(f, z[f]) - val.get(o, 0)) - z[f]) < 120 for f in z):
            z = {f: val.get(f, z[f]) - val.get(o, 0) for f in z}
            src = f"{s.number or s.title} 층 표시 (도면 길이와 숫자 일치)"
        else:
            src, hit = f"{s.number or s.title} 층 표시 간 거리", 0
            for f in z:                                            # 층 표시 옆에 적힌 숫자가 도면에서 잰 거리와 맞으면 적힌 숫자를 쓴다
                for y, t in by[f]:
                    for u in TX:
                        n = [float(q.replace(",", "")) for q in re.findall(r"\d{1,2},?\d{3}", u.s)]
                        if n and abs(z[f]) > 1000 and abs(u.x - t.x) < 9 * t.h and abs(u.y - t.y) < 3.5 * t.h and abs(n[-1] - abs(z[f])) < max(30, 0.012 * abs(z[f])):
                            z[f], hit = math.copysign(n[-1], z[f]), hit + 1
            if hit:
                src = f"{s.number or s.title} 층 표시 (도면 길이와 숫자 일치)"
        if len(z) > len(lv):
            lv = {f: round(v) for f, v in z.items()}
    ch = Counter()
    where = None
    for s in sheets:
        for st, t in notes(s):
            for m in re.finditer(r"(?:C\.?\s*H\.?|천[장정]고)\s*[:=]?\s*(\d[,.]?\d{3}|\d{4}|\d\.\d{1,3})\s*(m|M|mm)?", st):
                v = kb.to_mm(m[1], m[2])
                if 2000 <= v <= 9000:
                    ch[round(v)] += 1
                    q = (len(re.findall(r"[가-힣]", st)) - 2 * len(re.findall(r"[^\w\s가-힣:.,()±+=]", st)), f"{s.number or s.title} '{st[:30]}'")
                    where = q if where is None or q[0] > where[0] else where
    return lv, src, (ch.most_common(1)[0][0] if ch else None), where and where[1]


NOT_ROOM = re.compile(r"높이|이하|이상|간격|두께|바닥|FL|콘센트|스위치|분전|배관|층고|기준", re.I)


def room_ceilings(sheets, M):
    """방마다 다른 천장고: 주기 '천장고 2,700 (화장실 2,500)' 과 평면도 방 안의 'CH 2,500' 표기"""
    by = {}
    for s in sheets:
        for st, t in notes(s):
            if not re.search(r"C\.?\s*H\.?(?![A-Za-z])|천[장정]고", st):
                continue
            for m in re.finditer(r"([가-힣][가-힣A-Za-z·/ ]{0,11}?)\s*(?:C\.?H\.?)?\s*[:=]?\s*(\d[,.]?\d{3}|\d\.\d{1,3}\s*m)(?!\d)", st):
                n = re.sub(r"\s+", "", m[1])
                v = kb.to_mm(re.sub(r"\s*m$", "", m[2]), "m" if m[2].endswith("m") else None)
                if 2000 <= v <= 9000 and not re.search(r"천[장정]고", n) and not NOT_ROOM.search(n) and len(n) >= 2:
                    by[n] = (float(v), f"{s.number or s.title} '{st[:30]}'")
    S = {s.id: s for s in sheets}
    for fl in M["floors"]:
        for r in fl["rooms"]:
            for n, (v, b) in by.items():
                if r["name"] and n in re.sub(r"\s+", "", r["name"]):
                    r["ceil"], r["ceilBasis"] = v, b
        P = [(prep(Polygon(r["poly"])), r) for r in fl["rooms"] if len(r["poly"]) >= 4]
        for q in fl["sheets"]:
            for st, t in lines(S[q["id"]]):
                m = re.search(r"^\W*(?:C\.?\s*H\.?|천[장정]고)\s*[:=]?\s*(\d[,.]?\d{3}|\d\.\d{1,3})\s*(m|mm)?\W*$", st, re.I)
                v = kb.to_mm(m[1], m[2]) if m else 0
                if 2000 <= v <= 9000:
                    for g, r in P:
                        if g.contains(Point(t.x + q["dx"], t.y + q["dy"])):
                            r["ceil"], r["ceilBasis"] = float(v), f"{S[q['id']].number or S[q['id']].title} 방 안 '{st[:20]}'"
        for r in fl["rooms"]:
            if r.get("ceil") and r["ceil"] >= fl["h"]:
                r.pop("ceil"), r.pop("ceilBasis")


def note_rules(sheets):
    """일반사항·주기 문장에서 기본 배관배선과 설치높이를 읽는다"""
    H, W = {}, []
    for s in sheets:
        for st, t in notes(s):
            if len(st) < 8:
                continue
            w = kb.parse_wiring(st)
            if w and re.search(r"별도|표기\s*없|명기|기본|한다|할\s*것|UNLESS", st):
                k = "통신" if re.search(r"통신|UTP|LAN|데이터", st) else "방송" if re.search(r"스피커|방송", st) else "CCTV" if re.search(r"CCTV|카메라", st) else "전열" if re.search(r"전열|콘센트", st) and not re.search(r"전등", st) else "전등" if re.search(r"전등|조명", st) and not re.search(r"전열", st) else "전기"
                W.append({"for": k, "spec": w, "text": st, "sheet": s.id})
            if re.search(r"높이|바닥|F\.?L", st, re.I):
                for q in re.split(r"[,;/·]|이며|하고", st):
                    c = kb.classify_name(q)
                    h = kb.parse_height(q)
                    if c and h and 100 <= h.get("mm", 0) <= 5000 and c[0] not in H:
                        H[c[0]] = {**h, "from": f"{s.number or s.title} 주기", "text": st[:60]}
    return H, W


# ================================================================ 기구 설치점
class Placer:
    def __init__(self, arch: Arch):
        self.a = arch
        self.faces = []
        for g in arch.walls.geoms:
            for ring in [g.exterior, *g.interiors]:
                P = list(ring.coords)
                ccw = ring.is_ccw
                hole = ring is not g.exterior
                for p, q in zip(P, P[1:]):
                    L = math.dist(p, q)
                    if L < 5:
                        continue
                    t = ((q[0] - p[0]) / L, (q[1] - p[1]) / L)
                    n = (t[1], -t[0])                              # CCW 외곽선의 바깥쪽
                    if ccw == hole:
                        n = (-n[0], -n[1])
                    if hole:
                        n = (-n[0], -n[1]) if not ccw else n
                    m = ((p[0] + q[0]) / 2 + n[0] * 3, (p[1] + q[1]) / 2 + n[1] * 3)
                    if arch.walls.contains(Point(m)):
                        n = (-n[0], -n[1])
                    self.faces.append((p, q, L, t, n))
        self.win = set()
        for o in arch.openings:                                        # 창 아래 벽면에도 콘센트·단자가 붙는다
            L = math.dist(o["p1"], o["p2"])
            if o["kind"] != "window" or L < 240:
                continue
            o = {**o, "t": float(o["t"]), "p1": [float(v) for v in o["p1"]], "p2": [float(v) for v in o["p2"]]}
            t = ((o["p2"][0] - o["p1"][0]) / L, (o["p2"][1] - o["p1"][1]) / L)
            for sg in (1, -1):
                n, h = (-t[1] * sg, t[0] * sg), o["t"] / 2
                self.win.add(len(self.faces))
                self.faces.append(((o["p1"][0] + n[0] * h, o["p1"][1] + n[1] * h), (o["p2"][0] + n[0] * h, o["p2"][1] + n[1] * h), L, t, n))
        self.F = np.array([(f[0][0], f[0][1], f[1][0], f[1][1]) for f in self.faces]) if self.faces else np.zeros((0, 4))
        self.solid = unary_union([arch.walls] + arch.columns) if not arch.walls.is_empty else Polygon()
        self.rooms = [(prep(r["poly"]), r["poly"], i) for i, r in enumerate(arch.rooms)]

    def snap(self, x, y, size, rot=None):
        """벽부 기구: 가장 그럴듯한 벽 마감면 위의 설치점"""
        lim = max(750.0, 1.3 * size)
        best = None
        inside = not self.a.walls.is_empty and self.a.walls.contains(Point(x, y))
        for i in np.nonzero((np.minimum(self.F[:, 0], self.F[:, 2]) - lim < x) & (np.maximum(self.F[:, 0], self.F[:, 2]) + lim > x) & (np.minimum(self.F[:, 1], self.F[:, 3]) - lim < y) & (np.maximum(self.F[:, 1], self.F[:, 3]) + lim > y))[0] if len(self.F) else []:
            p, q, L, t, n = self.faces[i]
            if L < 240:
                continue
            u = (x - p[0]) * t[0] + (y - p[1]) * t[1]
            d = (x - p[0]) * n[0] + (y - p[1]) * n[1]
            if d < (-320 if inside else -5) or d > lim:
                continue
            over = max(0.0, -u, u - L)
            if over > 0.4 * size + 60:
                continue
            c = abs(d) + 1.5 * over
            if rot is not None:                                     # 기호의 방향과 벽 방향이 맞으면 가점
                k = abs(math.cos(rot) * t[0] + math.sin(rot) * t[1])
                c += 0 if k > 0.98 or k < 0.02 else 60
            if best is None or c < best[0]:
                u = min(max(u, 0), L)
                best = (c, (p[0] + t[0] * u, p[1] + t[1] * u), n, abs(d), over, i in self.win)
        return best and {"p": best[1], "n": best[2], "gap": best[3], "win": best[5]}

    def room(self, x, y):
        pt = Point(x, y)
        for pr, poly, i in self.rooms:
            if pr.contains(pt):
                return i
        for pr, poly, i in self.rooms:
            if poly.distance(pt) < 120:
                return i
        return None

    def ray(self, p, d, far=60000):
        if self.solid.is_empty:
            return None
        x = LineString([p, (p[0] + d[0] * far, p[1] + d[1] * far)]).intersection(self.solid)
        if x.is_empty:
            return None
        return Point(p).distance(x)

    def dims_wall(self, P, n):
        """벽부 기구 치수: 좌/우 벽, 문틀"""
        o = (P[0] + n[0] * 45, P[1] + n[1] * 45)
        right = (-n[1], n[0])
        left = (n[1], -n[0])
        out = {}
        for k, d in (("left", left), ("right", right)):
            v = self.ray(o, d)
            if v is not None and v < 40000:
                out[k] = {"mm": R1(v), "to": [R1(P[0] + d[0] * v), R1(P[1] + d[1] * v)]}
        best = None
        for op in self.a.openings:
            if op["kind"] != "door":
                continue
            m = ((op["p1"][0] + op["p2"][0]) / 2, (op["p1"][1] + op["p2"][1]) / 2)
            off = abs((m[0] - P[0]) * n[0] + (m[1] - P[1]) * n[1])
            along = abs(math.cos(op["th"]) * right[0] + math.sin(op["th"]) * right[1])
            if along < 0.97 or off > op["t"] / 2 + 140:
                continue
            for e in (op["p1"], op["p2"]):
                u = (e[0] - P[0]) * right[0] + (e[1] - P[1]) * right[1]
                if best is None or abs(u) < abs(best[0]):
                    best = (u, [R1(P[0] + right[0] * u), R1(P[1] + right[1] * u)], op)
        if best and abs(best[0]) < 6000:
            lim = out.get("right" if best[0] > 0 else "left", {}).get("mm", 1e9)
            if abs(best[0]) <= lim + 30:
                out["door"] = {"mm": R1(abs(best[0])), "to": best[1], "side": "right" if best[0] > 0 else "left", "src": best[2]["src"]}
        return out

    def dims_free(self, P, th=0.0):
        out = {}
        for k, a in (("right", 0), ("up", math.pi / 2), ("left", math.pi), ("down", 1.5 * math.pi)):
            d = (math.cos(a + th), math.sin(a + th))
            v = self.ray(P, d)
            if v is not None and v < 40000:
                out[k] = {"mm": R1(v), "to": [R1(P[0] + d[0] * v), R1(P[1] + d[1] * v)]}
        return out


def status_of(sheet, sty, name=""):
    s = f"{sheet.styles[sty]['layer'] if sty is not None else ''} {name}"
    if re.search(r"철거|DEMO|REMOVE", s, re.I):
        return "철거"
    if re.search(r"기존|기설|EXIST|\bEX[-_]", s, re.I):
        return "기존"
    return "신설"


# ================================================================ 전체 조립
def analyze(raws, answers=None, log=lambda *a: None):
    """answers: 사용자가 알려 준 내용 {walls:{key:bool}, floors:{sheetId:n}, types:{sheetId:type}, scales:{sheetId:mm배율}, symbols:{key:{type,params}}, heights:{key:mm}, levels:{floor:z}, ceilings:{floor:mm}}"""
    ans = answers or {}
    A = lambda k: ans.get(k) or {}  # noqa: E731
    al = A("aligns")
    log("도면 나누기", 12)
    sheets = build_sheets(raws)
    for s in sheets:
        if s.id in A("floors"):
            v = A("floors")[s.id]
            if v == "x":                                          # 사용자가 뺀 도면
                s.type, s.floors, s.floor, s.off = "제외", [], None, True
                continue
            s.floors = v if isinstance(v, list) else [v]
            s.floor = s.floors[0]
            s.floor_user = True
        if s.id in A("types"):
            t = A("types")[s.id]
            t = t["type"] if isinstance(t, dict) else str(t)
            s.type, s.disc, s.type_score = t, next((q[1] for q in TYPES if q[0] == t), "공통"), 1.0
        if s.id in A("scales"):
            k = A("scales")[s.id]
            f = k / s.mm
            s.raw_scale = f
            s.box = s.box
            for p in s.prims:
                p.pts = p.pts * f
                p.r *= f
                p.c = (p.c[0] * f, p.c[1] * f) if p.c else None
                p.bb = tuple(v * f for v in p.bb)
            for t in s.texts:
                t.x, t.y, t.h, t.w = t.x * f, t.y * f, t.h * f, t.w * f
            for i in s.insts.values():
                i.x, i.y, i.bb = i.x * f, i.y * f, tuple(v * f for v in i.bb)
            s.w, s.h, s.mm = s.w * f, s.h * f, k
            if s.title_box:
                s.title_box = tuple(v * f for v in s.title_box)
            s.scale_basis, s.scale_conf = "사용자가 거리로 확인", 1.0
    log("범례 읽기", 22)
    legend, sched = [], {}
    for s in sheets:
        embedded = s.type in PLAN_TYPES or s.type in ("전기설비평면도", "계통도", "기타")
        if s.type in LEGEND_TYPES or (embedded and any(re.search(r"범\s*례|LEGEND", t.s, re.I) for t in s.texts)):
            try:
                L = extract_legend(s)
            except Exception as ex:
                L = []
                s.raw.warnings.append(f"범례 판독 실패: {type(ex).__name__}")
            for i, e in enumerate(L):
                e["sheet"], e["sheet_raw"] = s.id, s.raw
                e["key"] = f"{s.id}#{i}"
                u = A("symbols").get(e["key"]) or A("symbols").get("name:" + e["name"])
                if u:
                    if u.get("ignore"):
                        e["ignore"] = True
                    e["type"], e["params"], e["user"] = u.get("type") or e["type"], u.get("params") or (e["params"] if u.get("type") in (None, e["type"]) else {}), True
            legend += L
        if s.type in ("분전반결선도", "단선결선도") or re.search(r"결선도|SCHEDULE", s.title or "", re.I):
            sched.update(panel_schedule(s))
    nH, nW = note_rules([s for s in sheets if s.type in LEGEND_TYPES or s.type in ("일반사항", "기타") or s.type in PLAN_TYPES])
    lv, lvsrc, ch, chsrc = levels(sheets)

    for k, v in A("taught").items():                              # 사용자가 도면에서 눌러 가르친 기호 → 범례와 똑같이 쓴다
        sh = next((s for s in sheets if s.id == v.get("sheet")), None)
        e = sh and teach(sh, float(v["x"]), float(v["y"]))
        if e:
            legend.append({"kind": "device", "name": f"사용자가 알려 준 기호 ({kb.disp(v['type'], v.get('params') or {})})", "spec": "", "note": "", "type": v["type"], "params": v.get("params") or {}, "height": None, "wiring": None, "user": True, "sheet": sh.id, "sheet_raw": sh.raw, "key": "taught:" + k, **e})
    plans = [s for s in sheets if s.type in PLAN_TYPES or s.type == "전기설비평면도"]
    if not plans:                                             # 평면도라고 확신할 만한 제목이 없을 때: 벽이 잡히는 도면을 평면으로 본다
        for s in sheets:
            if s.type in ("기타",) and len(s.prims) > 80:
                a = Arch(s, A("walls")).run()
                if len(a.rooms) >= 2 or sum(q["u1"] - q["u0"] for q in a.strips) > 25000:
                    s.type, s.disc, s.arch, s.guess_plan = "평면도", "건축", a, True
                    plans.append(s)
    n = max(1, len(plans))
    for i, s in enumerate(plans):
        log(f"벽·문·기구 찾기 ({s.title or s.file})", 28 + int(40 * i / n))
        out = s.floor == OUT
        s.arch = Arch(s) if out else getattr(s, "arch", None) or Arch(s, A("walls")).run()      # 옥외 도면의 건물 윤곽은 벽으로 세우지 않는다
        dev = [e for e in legend if not e.get("ignore")]
        F = Finder(s, s.arch, dev)
        if s.type in ("구조평면도",):
            s.hits, s.unknown = [], []
        else:
            s.hits = F.run()
            s.unknown = F.unknown
        for u in s.unknown:                                    # 사용자가 알려 준 블록
            a = A("symbols").get("blk:" + u["block"])
            if a and a.get("type"):
                e = {"name": u["block"], "spec": "", "type": a["type"], "params": a.get("params") or {}, "height": None, "key": "blk:" + u["block"], "block": u["block"], "user": True}
                for x, y, z in u["at"]:
                    s.hits.append({"entry": e, "x": x, "y": y, "rot": 0.0, "size": z, "score": 1.0, "basis": "사용자 확인", "handle": None, "bb": None, "inst": -1, "mirror": False, "sure": True, "name": None})
        s.unknown = [u for u in s.unknown if "blk:" + u["block"] not in A("symbols")]
        s.hits = [h for h in s.hits if not (A("symbols").get(h["entry"].get("key") or "") or {}).get("ignore")]
        for h in s.hits:
            u = A("symbols").get(h["entry"].get("key") or "")
            if u and u.get("type"):
                pr = u.get("params") or (h["entry"]["params"] if h["entry"]["type"] == u["type"] else {})      # 같은 종류로 확인만 했으면 옆 글자로 읽은 구수·방수는 그대로 둔다
                h["entry"] = {**h["entry"], "type": u["type"], "params": pr, "user": True}
                h["sure"] = True
    for k, v in A("taught").items():
        s = next((s for s in plans if s.id == v.get("sheet")), None)
        if s is None:
            continue
        x, y, den = float(v["x"]), float(v["y"]), min(max(s.scale_den or 100, 20), 1200)
        if not any(math.dist((h["x"], h["y"]), (x, y)) < max(3 * den, 0.7 * h["size"]) and h["entry"]["type"] == v["type"] for h in s.hits):
            s.hits = [h for h in s.hits if math.dist((h["x"], h["y"]), (x, y)) > 0.6 * h["size"]]
            e = {"name": "사용자가 알려 준 위치", "spec": "", "type": v["type"], "params": v.get("params") or {}, "height": None, "key": "taught:" + k, "block": None, "user": True}
            s.hits.append({"entry": e, "x": x, "y": y, "rot": 0.0, "size": 3.0 * den, "score": 1.0, "basis": "사용자가 알려 준 위치", "handle": None, "bb": None, "inst": -1, "mirror": False, "sure": True, "name": None})
    log("층별로 도면 겹치기", 72)
    if plans and all(s.floor is None for s in plans):
        for s in plans:
            s.floors, s.floor, s.floor_guess = [1], 1, True
    floors = defaultdict(list)
    for s in plans:
        if s.floor is None:
            continue
        for f in s.floors:
            floors[f].append(s)
    M = {"floors": [], "devices": [], "routes": [], "circuits": [], "groups": [], "panels": sched, "assume": [], "questions": []}
    allk = sorted(floors, key=lambda f: f)
    keys = [f for f in allk if f != OUT]
    base1 = None
    z = 0.0
    zmap, hmap = {}, {}
    for i, f in enumerate(keys):
        nx = keys[i + 1] if i + 1 < len(keys) else 90
        if A("levels").get(str(f)) is not None:
            zmap[f] = float(A("levels")[str(f)])
        elif f in lv:
            zmap[f] = float(lv[f])
        else:
            zmap[f] = z
        hh = (lv.get(nx, None) - lv[f]) if f in lv and nx in lv else None
        ceil = A("ceilings").get(str(f)) or ch
        if A("storeys").get(str(f)):
            hmap[f] = (float(A("storeys")[str(f)]), "사용자 입력", True)
        elif hh and hh > 1800:
            hmap[f] = (hh, lvsrc, True)
        else:
            hmap[f] = ((ceil or 2700) + 900, "단면도에서 층 높이를 찾지 못해 천장고 + 900mm 로 가정", False)
        z = zmap[f] + hmap[f][0]
    if OUT in floors:
        zmap[OUT], hmap[OUT] = zmap.get(1, 0.0), (4000.0, "옥외", True)
    for f in allk:
        S = floors[f]
        def rank(s):
            a = s.arch
            return (1.5 if s.type == "평면도" else 0) + sum(r["area"] for r in a.rooms) / 400 + sum(1 for r in a.rooms if r["name"]) / 12 + a.quality.get("closed", 0)
        S = sorted(S, key=rank, reverse=True)
        base = S[0]
        a0 = base.arch
        fl = {"id": f, "name": floor_name(f), "z": zmap[f], "h": hmap[f][0], "hBasis": hmap[f][1], "hSure": hmap[f][2], "base": base.id, "sheets": []}
        ceil = A("ceilings").get(str(f)) or ch
        fl["ceil"] = float(ceil or min(2700, fl["h"] - 500))
        fl["ceilBasis"] = "사용자 입력" if A("ceilings").get(str(f)) else chsrc if ch else "천장고 표기가 없어 2,700mm 로 가정"
        fl["ceilSure"] = bool(ceil)
        if f == OUT:
            fl.update(out=True, ceil=3500.0, ceilBasis="옥외", ceilSure=True)
        if not fl["hSure"]:
            M["assume"].append({"floor": f, "what": "층 높이", "value": fl["h"], "why": fl["hBasis"]})
        if not fl["ceilSure"]:
            M["assume"].append({"floor": f, "what": "천장 높이", "value": fl["ceil"], "why": fl["ceilBasis"]})
        # 층끼리 맞추기
        off = (0.0, 0.0)
        if base1 is None:
            base1 = a0
            ref1 = (base.id, 0.0, 0.0)
            fl["align"] = {"basis": "기준 층", "score": 1.0}
        elif f == OUT:                                             # 층과 겹치지 않고 따로 보여 준다. 가운데만 건물에 맞춘다
            b, c = base1.walls.bounds if not base1.walls.is_empty else None, _extent(base)
            off = ((b[0] + b[2] - c[0] - c[2]) / 2, (b[1] + b[3] - c[1] - c[3]) / 2) if b else (0.0, 0.0)
            fl["align"] = {"basis": "옥외 도면은 건물과 따로 표시", "score": 1.0}
        elif isinstance(al.get(base.id), list):
            off = tuple(float(v) for v in al[base.id][:2])
            fl["align"] = {"basis": "사용자가 같은 모서리를 지정", "score": 1.0}
        else:
            r = register(base1, a0)
            if r:
                off = (r[0], r[1])
                fl["align"] = {"basis": r[2], "score": r[3]}
            else:
                b, c = base1.walls.bounds if not base1.walls.is_empty else (0, 0), a0.walls.bounds if not a0.walls.is_empty else (0, 0)
                off = (b[0] - c[0], b[1] - c[1])
                fl["align"] = {"basis": "맞출 기준을 찾지 못해 왼쪽 아래 모서리로 맞춤", "score": 0.0}
                if base.id not in al:
                    M["questions"].append({"id": f"align:{base.id}", "kind": "align", "floor": f, "text": f"{floor_name(f)}이 아래층과 제대로 겹쳤습니까?", "sheet": base.id, "ref": list(ref1)})
        T = {}
        for s in S:
            if s is base:
                d, info = (0.0, 0.0), {"basis": "기준 도면", "score": 1.0}
            elif f == OUT and not isinstance(al.get(s.id), list):   # 같은 틀에 그린 옥외 도면끼리는 도면 가운데를 맞춘다
                a, b = _extent(base), _extent(s)
                same = abs((a[2] - a[0]) - (b[2] - b[0])) < 0.02 * (a[2] - a[0]) and abs((a[3] - a[1]) - (b[3] - b[1])) < 0.02 * max(1, a[3] - a[1])
                d, info = ((a[0] - b[0], a[1] - b[1]) if same else (0.0, 0.0)), {"basis": "옥외 도면끼리 같은 위치로 둠", "score": 0.6}
            elif isinstance(al.get(s.id), list):
                d, info = (float(al[s.id][0]) - off[0], float(al[s.id][1]) - off[1]), {"basis": "사용자가 같은 모서리를 지정", "score": 1.0}
            else:
                r = register(a0, s.arch)
                d, info = ((r[0], r[1]), {"basis": r[2], "score": r[3]}) if r else ((0.0, 0.0), {"basis": "맞춤 실패", "score": 0.0})
                if not r and s.id not in al:
                    M["questions"].append({"id": f"align:{s.id}", "ref": [base.id, R1(off[0]), R1(off[1])], "kind": "align", "floor": f, "text": f"{kb.jo(chr(39) + (s.title or s.file) + chr(39), '을', '를')} 평면도와 겹치지 못했습니다. 같은 층이 맞습니까?", "sheet": s.id})
            T[s.id] = (d[0] + off[0], d[1] + off[1])
            fl["sheets"].append({"id": s.id, "dx": R1(T[s.id][0]), "dy": R1(T[s.id][1]), **info})
        _arch_out(fl, a0, off)
        if f == OUT:
            x0, y0, x1, y1 = _extent(base)
            fl["outline"] = [_tr([(x0, y0), (x1, y0), (x1, y1), (x0, y1), (x0, y0)], off)]
        pl = Placer(a0)
        fl["_pl"], fl["_off"] = pl, off
        _devices(M, fl, S, T, pl, off, nH, ans, legend)
        _routes(M, fl, S, T, legend, nW, sched)
        M["floors"].append(fl)
    log("회로·치수 정리", 88)
    _finish(M, sheets, legend, ans)
    M["sheets"] = [_sheet_out(s) for s in sheets]
    M["legend"] = [_legend_out(e) for e in legend]
    M["notes"] = {"wiring": nW, "heights": nH}
    _questions(M, sheets, legend, ans)
    M["warnings"] = sorted({w for _, _, r in raws for w in r.warnings})
    for fl in M["floors"]:
        fl.pop("_pl"), fl.pop("_off")
    return M, sheets


def _extent(s):
    """표제란·도곽을 뺀 그림의 범위"""
    tb = s.title_box if s.framed else None
    x1 = s.w * (0.86 if s.framed else 1.01)                       # 표제란은 대개 오른쪽 끝 세로 칸이거나 아래쪽 가로 칸
    L = [p for p in s.prims if p.size < 0.85 * max(s.w, s.h) and p.bb[2] <= x1 and p.bb[3] - p.bb[1] < 0.93 * s.h and not (tb and tb[0] <= p.center[0] <= tb[2] and tb[1] <= p.center[1] <= tb[3])]
    B = np.array([p.bb for p in L] or [(0, 0, s.w, s.h)])
    q = 0.4 if len(B) > 300 else 0
    a, b = np.percentile(B[:, :2], q, axis=0), np.percentile(B[:, 2:], 100 - q, axis=0)
    m = 0.02 * float((b - a).max())
    return float(a[0] - m), float(a[1] - m), float(b[0] + m), float(b[1] + m)


def _tr(P, off):
    return [[R1(x + off[0]), R1(y + off[1])] for x, y in P]


def _arch_out(fl, a, off):
    fl["walls"] = [[_tr(r, off) for r in straight_only(g)] for g in a.walls.geoms]
    fl["strips"] = [{"a": _tr([a._xy(s, s["u0"])], off)[0], "b": _tr([a._xy(s, s["u1"])], off)[0], "t": R1(s["t"])} for s in a.strips]
    fl["columns"] = [_tr(list(c.exterior.coords), off) for c in a.columns]
    fl["openings"] = []
    ub = bool(a.outline)
    for i, o in enumerate(a.openings):
        q = {"id": f"{fl['id']}-o{i}", "kind": o["kind"], "p1": _tr([o["p1"]], off)[0], "p2": _tr([o["p2"]], off)[0], "t": R1(o["t"]), "w": R1(o["w"]), "src": o["src"], "guess": bool(o.get("guess")), "ext": bool(o.get("ext"))}
        if o["kind"] == "door":
            q["double"] = bool(o.get("double"))
            if o.get("hinge"):
                q["hinge"], q["open"] = _tr(o["hinge"], off), _tr(o["open"], off)
        fl["openings"].append(q)
    fl["rooms"] = [{"id": f"{fl['id']}-r{i}", "name": r["name"], "area": round(r["area"], 1), "poly": _tr(list(r["poly"].exterior.coords), off), "holes": [_tr(list(h.coords), off) for h in r["poly"].interiors if Polygon(h).area > 4e5]} for i, r in enumerate(a.rooms)]
    fl["outline"] = [_tr(list(p.exterior.coords), off) for p in (a.outline or [])]
    fl["stairs"] = [{"poly": _tr(s["poly"], off), "n": s["n"], "tread": R1(s["tread"]), "th": s["th"]} for s in a.stairs]
    fl["elevs"] = [{"p": _tr([e["p"]], off)[0], "s": e["s"]} for e in a.elevs]
    X, Y = _axes(a.grids)
    fl["grid"] = {"x": {k: R1(v + off[0]) for k, v in X.items()}, "y": {k: R1(v + off[1]) for k, v in Y.items()}}
    fl["quality"] = {**a.quality, "ok": ub}


def _height(h, e, nH, fl, near, ans):
    """설치높이: 도면의 개별 표기 > 범례 > 주기 > 통상값(가정)"""
    t = e["type"] or "unknown"
    cat = kb.CATALOG.get(t, kb.CATALOG["unknown"])
    mount = e["params"].get("mount") or cat[3]
    u = (ans.get("heights") or {}).get(e.get("key") or "")
    if u is not None:
        return float(u), "중심", "사용자 입력", True, mount
    if near:
        return float(near["mm"]), near.get("ref") or "중심", f"도면 표기 '{near['text']}'", True, mount
    L = e.get("height")
    if L:
        if L.get("ceiling"):
            return None, "천장면", f"범례 '{L['text']}'", True, "ceiling" if mount in ("ceiling", "wall") else mount
        if L.get("mm") or mount in ("floor", "floorstand"):
            return float(L["mm"]), L.get("ref") or "중심", f"범례 '{L['text']}'", True, mount
    if t in nH and nH[t].get("mm"):
        return float(nH[t]["mm"]), nH[t].get("ref") or "중심", f"{nH[t]['from']} '{nH[t]['text'][:30]}'", True, mount
    if mount == "ceiling":
        return None, "천장면", "천장 기구", True, mount
    return float(cat[4] or 0), "중심", "도면에 높이 표기가 없어 통상값으로 가정", False, mount


def _devices(M, fl, S, T, pl, off, nH, ans, legend=()):
    out = []
    for s in S:
        d = T[s.id]
        gx = [(t, kb.parse_height(t.s)) for t in s.texts if re.search(r"^(?:H|FL|F\.L)?\s*[=:+]\s*\d|^H\s*\d", t.s.strip(), re.I)]
        gx = [(t, p) for t, p in gx if p and p.get("mm") is not None and 50 <= p["mm"] <= 9000]
        s.dev_of_hit = {}
        tags = [t for t in s.texts if re.match(r"^[A-Z]{1,5}\d?\s*-\s*[A-Z0-9]{1,4}(?:-[A-Z0-9]{1,3})?$", t.s.strip().upper())]
        wp = [t for t in s.texts if t.s.strip().upper() in ("WP", "3", "4", "EL", "E", "ET")]
        for hi, h in enumerate(s.hits):
            e = h["entry"]
            ty = e["type"] or "unknown"
            pr = dict(e["params"])
            for t in wp:
                if math.dist((t.x, t.y), (h["x"], h["y"])) < 0.6 * h["size"] + 260:
                    k = t.s.strip().upper()
                    if ty == "outlet" and k == "WP":
                        pr["wp"] = True
                    elif ty == "outlet" and k == "EL":
                        pr["el"] = True
                    elif ty == "outlet" and k in ("E", "ET"):
                        pr["ground"] = True
                    elif ty == "switch" and k in ("3", "4") and pr.get("gang", 1) == 1:
                        pr["way"] = int(k)
            # 모양은 같고 옆 글자(WP, 3 등)로만 구분되는 기호는 그 조건에 맞는 범례 줄의 높이·규격을 쓴다
            if pr != e["params"]:
                mk = [k for k in ("wp", "el", "way") if pr.get(k)]
                alt = next((q for q in legend if q["kind"] == "device" and q["type"] == ty and q["params"].get("gang", 1) == pr.get("gang", 1) and all(q["params"].get(k) == pr[k] for k in mk)), None) if mk else None
                if alt:
                    e = alt
            near = min(((math.dist((t.x, t.y), (h["x"], h["y"])), p) for t, p in gx), key=lambda q: q[0], default=None)
            near = near[1] if near and near[0] < 0.7 * h["size"] + 450 else None
            z, ref, zb, zs, mount = _height(h, {**e, "params": pr}, nH, fl, near, ans)
            X, Y = h["x"] + d[0], h["y"] + d[1]
            lx, ly = X - off[0], Y - off[1]                      # 기준 도면 좌표
            tag = min(((math.dist((t.x, t.y), (h["x"], h["y"])), t.s.strip()) for t in tags if ty in ("panel", "switchboard", "terminal", "rack", "mdf", "idf", "bc_terminal", "mcc")), default=None)
            dv = {"type": ty, "p": pr, "name": kb.disp(ty, pr), "legend": e["name"], "spec": e.get("spec") or "", "key": e.get("key"), "floor": fl["id"], "sx": R1(X), "sy": R1(Y), "size": R1(h["size"]), "rot": round(h["rot"], 4),
                  "mount": mount, "zref": ref, "zBasis": zb, "zSure": zs, "score": h["score"], "basis": h["basis"], "sure": bool(h["sure"] and e["type"]), "sheets": [{"id": s.id, "x": R1(h["x"]), "y": R1(h["y"]), "h": h["handle"]}],
                  "disc": kb.CATALOG.get(ty, kb.CATALOG["unknown"])[1] if ty != "unknown" else s.disc, "group": kb.CATALOG.get(ty, kb.CATALOG["unknown"])[2], "unit": kb.CATALOG.get(ty, kb.CATALOG["unknown"])[5],
                  **({"alt": e["alt"]} if e.get("alt") else {}), "status": status_of(s, s.insts[h["inst"]].sty if h["inst"] in s.insts else None, e["name"]), "tag": tag[1] if tag and tag[0] < 1400 + h["size"] else None}
            if z is not None:
                dv["z"] = z
            # 같은 기구가 여러 도면에 나오면(분전반 등) 하나로 합친다
            dup = next((o for o in out if o["type"] == ty and o["sheets"][0]["id"] != s.id and math.dist((o["sx"], o["sy"]), (X, Y)) < max(300, 0.6 * h["size"])), None)
            if dup:
                dup["sheets"] += dv["sheets"]
                dup["tag"] = dup["tag"] or dv["tag"]
                s.dev_of_hit[hi] = dup
                continue
            if mount == "wall" or mount == "floorstand":
                sn = pl.snap(lx, ly, h["size"], h["rot"])
                if sn:
                    P, nrm = sn["p"], sn["n"]
                    dv.update(x=R1(P[0] + off[0]), y=R1(P[1] + off[1]), n=[round(nrm[0], 4), round(nrm[1], 4)], gap=R1(sn["gap"]), posBasis=f"기호에서 {sn['gap'] / 10:.0f}cm 떨어진 {'창 아래 벽면' if sn['win'] else '벽 마감면'}", posSure=sn["gap"] < 1.1 * h["size"] + 120, **({"win": True} if sn["win"] else {}))
                    dv["dims"] = pl.dims_wall(P, nrm)
                    rp = (P[0] + nrm[0] * 60, P[1] + nrm[1] * 60)
                else:
                    dv.update(x=R1(X), y=R1(Y), n=None, posBasis="가까운 벽을 찾지 못해 기호 중심 사용" if fl["id"] != OUT else "옥외 도면의 기호 중심", posSure=fl["id"] == OUT)
                    dv["dims"] = pl.dims_free((lx, ly))
                    rp = (lx, ly)
            else:
                dv.update(x=R1(X), y=R1(Y), n=None, posBasis="기호 중심", posSure=True)
                dv["dims"] = pl.dims_free((lx, ly))
                rp = (lx, ly)
            r = pl.room(*rp)
            dv["room"] = f"{fl['id']}-r{r}" if r is not None else None
            dv["roomName"] = fl["rooms"][r]["name"] if r is not None else ("실외" if pl.a.outline and not any(o.contains(Point(rp)) for o in pl.a.outline) else None)
            dv["dims"] = {k: {**v, "to": [R1(v["to"][0] + off[0]), R1(v["to"][1] + off[1])]} for k, v in dv["dims"].items()}
            g = {}
            for ax, c in (("x", dv["x"]), ("y", dv["y"])):
                if fl["grid"][ax]:
                    n0, v0 = min(fl["grid"][ax].items(), key=lambda q: abs(q[1] - c))
                    g[ax] = {"n": n0, "mm": R1(c - v0)}
            dv["axis"] = g
            s.dev_of_hit[hi] = dv
            out.append(dv)
    # 번호 매기기 (실 순서 → 위치)
    cnt = Counter()
    used = {o["tag"] for o in out if o["tag"]}
    for o in sorted(out, key=lambda o: (o["type"], -(round(o["y"] / 1500)), o["x"])):
        pf = PREFIX.get(o["type"], "D")
        if o["tag"]:
            o["no"], o["noAuto"] = o["tag"], False
        else:
            while True:
                cnt[pf] += 1
                no = f"{pf}-{'B' + str(-fl['id']) if fl['id'] < 0 else fl['id']}{cnt[pf]:02d}"
                if no not in used:
                    break
            o["no"], o["noAuto"] = no, True
        o["id"] = f"d{fl['id']}_{len(M['devices'])}"
        M["devices"].append(o)


def _default_spec(disc, typ, sty, s, legend, nW, types=()):
    """배관배선 기본 규격: 범례의 같은 선 > 일반사항 문장"""
    for e in legend:
        if e["kind"] == "line" and e.get("wiring") and e.get("sty") is not None and e["sheet_raw"].styles[e["sty"]]["layer"] == s.styles[sty]["layer"] and (e["sheet_raw"] is s.raw or s.raw.kind == "dxf") and s.raw.kind != "pdf":
            return e["wiring"], f"범례 '{e['name']}'"
    k = "방송" if any(t.startswith("speaker") for t in types) else {"전등평면도": "전등", "전열평면도": "전열", "CCTV평면도": "CCTV"}.get(typ, disc)
    for want in (k, disc):
        for w in nW:
            if w["for"] == want:
                return w["spec"], f"일반사항 '{w['text'][:36]}'"
    L = [e for e in legend if e["kind"] == "line" and e.get("wiring")]
    own = [e for e in L if (kb.CATALOG and (("통신" if any(kb.COMM_KIND.search(w["kind"]) for w in e["wiring"]["wires"]) else "전기") == disc))]
    if own:
        return own[0]["wiring"], f"범례 '{own[0]['name']}'"
    return None, None


def _routes(M, fl, S, T, legend, nW, sched):
    lines = [e for e in legend if e["kind"] == "line"]
    for s in S:
        if s.type in ("평면도", "구조평면도", "천장평면도") and s.disc in ("건축", "구조") or not s.hits:
            continue
        w = Wiring(s, s.arch, s.hits, lines).run()
        s.wiring = w
        d = T[s.id]
        grp = w.groups()
        lvl_floor = s.type == "전열평면도" or fl["id"] == OUT
        for c in w.comps:
            devs = [s.dev_of_hit[i] for i in c["dev"]]
            types = [x["type"] for x in devs]
            spec, sb = (c["spec"], "도면 표기") if c.get("spec") else _default_spec(s.disc, s.type, w.wires[c["wires"][0]]["sty"], s, legend, nW, types)
            legline = next((e for e in lines if e.get("sty") is not None and e["sheet_raw"] is s.raw and e["sty"] == w.wires[c["wires"][0]]["sty"]), None)
            rk = legline.get("route") if legline else None
            level = "floor" if rk == "floor" else "ceiling" if rk in ("ceiling", "exposed") else "floor" if lvl_floor else "ceiling"
            lb = f"범례 '{legline['name']}'" if rk else ("옥외 배관은 땅속으로 가정" if fl["id"] == OUT else "전열 배관은 바닥 매입으로 가정" if lvl_floor else "천장 배관으로 가정")
            pn = c["panel"]
            if pn is None and "panel_dev" in c:
                pd = s.dev_of_hit[c["panel_dev"]]
                pn = pd["tag"] or pd["no"]
            if pn is None:                                       # 이 층에 분전반이 하나뿐이고 결선도에 같은 회로번호가 있을 때만
                P = [x for x in M["devices"] if x["floor"] == fl["id"] and x["type"] in ("panel", "terminal", "idf", "mdf")]
                P = [x for x in P if x["tag"]] or P
                if len({x["tag"] for x in P}) == 1 and P[0]["tag"] in sched and c["circ"] and any(r["circ"] == c["circ"][0] for r in sched[P[0]["tag"]]["rows"]):
                    pn = P[0]["tag"]
            cid = f"c{fl['id']}_{len(M['circuits'])}"
            row = None
            if pn in sched and c["circ"]:
                row = next((r for r in sched[pn]["rows"] if r["circ"] == c["circ"][0]), None)
                if row and row.get("wiring") and sb != "도면 표기":
                    spec, sb = row["wiring"], f"분전반 결선도 {pn} {row['circ']}"
            circ = {"id": cid, "floor": fl["id"], "sheet": s.id, "disc": s.disc, "panel": pn, "circ": ", ".join(c["circ"]) or None, "label": c["label"][0] if c["label"] else None, "devices": [x["id"] for x in devs],
                    "spec": spec, "specBasis": sb, "also": c.get("also") or [], "breaker": row["breaker"] if row else None, "load": row["load"] if row else None, "level": level, "levelBasis": lb}
            circ["name"] = " ".join(q for q in (pn, circ["circ"]) if q) or f"회로번호 없음 ({fl['name']})"
            M["circuits"].append(circ)
            for x in devs:
                x.setdefault("circuits", []).append(cid)
            for wi in c["wires"]:
                q = w.wires[wi]
                ends = [s.dev_of_hit[i] if i is not None else None for i in (q["d0"], q["d1"])]
                P = q["pts"]
                M["routes"].append({"id": f"r{len(M['routes'])}", "circ": cid, "floor": fl["id"], "sheet": s.id, "pts": [[R1(x + d[0]), R1(y + d[1])] for x, y in P], "from": ends[0] and ends[0]["id"], "to": ends[1] and ends[1]["id"],
                                    "len2d": R1(q["len"]), "ticks": q.get("ticks"), "kind": "추정", "h": s.raw.tops[q["top"]][0] if 0 <= q["top"] < len(s.raw.tops) else None, "open": ends[0] is None or ends[1] is None})
        # 스위치 ↔ 조명 제어 그룹
        L = {}
        for i, letters in grp.items():
            dv = s.dev_of_hit[i]
            dv["ctl"] = letters
            for a in letters:
                L.setdefault(a, []).append(dv)
        for a, D in L.items():
            sw = [x for x in D if x["type"] == "switch"]
            lt = [x for x in D if x["type"] != "switch"]
            if sw and lt:
                M["groups"].append({"id": f"g{fl['id']}_{len(M['groups'])}", "name": a, "floor": fl["id"], "switches": [{"id": x["id"], "gang": x["ctl"].index(a) if len(x["ctl"]) > 1 else 0} for x in sw], "lights": [x["id"] for x in lt], "basis": f"도면의 같은 기호 '{a}'", "sure": True, "sheet": s.id})
        have = {q["id"] for g in M["groups"] for q in g["switches"]}
        lit = {q for g in M["groups"] for q in g["lights"]}
        for c in w.comps:
            devs = [s.dev_of_hit[i] for i in c["dev"]]
            for x in devs:
                if x["type"] == "switch" and x["id"] not in have:
                    lt = [y for y in devs if y["group"] == "조명기구" and y["room"] == x["room"] and x["room"] and y["id"] not in lit]
                    if lt:
                        M["groups"].append({"id": f"g{fl['id']}_{len(M['groups'])}", "name": x["no"], "floor": fl["id"], "switches": [{"id": x["id"], "gang": 0}], "lights": [y["id"] for y in lt], "basis": "같은 배선·같은 실(제어 기호 없음)", "sure": False, "sheet": s.id})


def _finish(M, sheets, legend, ans):
    D = {d["id"]: d for d in M["devices"]}
    F = {f["id"]: f for f in M["floors"]}
    room_ceilings(sheets, M)
    RC = {r["id"]: r for f in M["floors"] for r in f["rooms"] if r.get("ceil") and not (ans.get("ceilings") or {}).get(str(f["id"]))}
    for d in M["devices"]:
        fl = F[d["floor"]]
        if d["mount"] == "ceiling" and "z" not in d:
            r = RC.get(d.get("room"))
            d["z"] = r["ceil"] if r else fl["ceil"]
            if r:
                d["zBasis"] = f"{r['name'] or '방'} 천장고 {r['ceilBasis']}"
            elif fl["ceilSure"]:
                d["zBasis"] = f"천장고 {fl['ceilBasis']}"
            else:
                d["zSure"], d["zBasis"] = False, fl["ceilBasis"]
        d.setdefault("z", 0.0)
    for r in M["routes"]:
        c = next(q for q in M["circuits"] if q["id"] == r["circ"])
        fl = F[r["floor"]]
        zr = fl["ceil"] + 150 if c["level"] == "ceiling" else -50.0
        r["z"] = zr
        v = 0.0
        for e in (r["from"], r["to"]):
            if e and D[e]["mount"] in ("wall", "floorstand"):
                v += abs(zr - D[e]["z"])
        r["lenV"] = R1(v)
    for c in M["circuits"]:
        R = [r for r in M["routes"] if r["circ"] == c["id"]]
        c["len2d"], c["lenV"] = R1(sum(r["len2d"] for r in R)), R1(sum(r["lenV"] for r in R))
        # 회로 전원 인출(홈런): 화살표만 있고 분전반까지 선이 없으면 추정 거리로 따로 표시
        hr = [r for r in R if r["open"]]
        pn = [d for d in M["devices"] if d["type"] in ("panel", "terminal", "switchboard", "mdf", "idf", "rack") and c["panel"] and d["tag"] == c["panel"]]
        if hr and pn:
            p = min(pn, key=lambda d: d["floor"] != c["floor"])
            q = hr[0]["pts"][-1] if hr[0]["to"] is None else hr[0]["pts"][0]
            fl = F[c["floor"]]
            zr = hr[0]["z"]
            L = abs(q[0] - p["x"]) + abs(q[1] - p["y"])
            V = abs(zr - p["z"]) + (abs(F[p["floor"]]["z"] - fl["z"]) if p["floor"] != c["floor"] else 0)
            c["home"] = {"panel": p["id"], "len2d": R1(L), "lenV": R1(V), "pts": [[R1(q[0]), R1(q[1])], [R1(p["x"]), R1(q[1])], [R1(p["x"]), R1(p["y"])]], "z": zr}
            c["panelDev"] = p["id"]
        elif pn:
            c["panelDev"] = pn[0]["id"]


def _sheet_out(s):
    a = getattr(s, "arch", None)
    return {"id": s.id, "file": s.file, "fid": s.fid, "page": s.raw.page, "title": s.title or (f"{s.file} {s.raw.name}" if s.raw.kind != "dxf" else s.file), "number": s.number, "type": s.type, "disc": s.disc, "floors": getattr(s, "floors", []), "floorGuess": getattr(s, "floor_guess", False),
            "typeScore": s.type_score, "mm": s.mm, "scale": s.scale_den, "paper": s.paper, "scaleBasis": s.scale_basis, "scaleConf": round(s.scale_conf, 2), "w": R1(s.w), "h": R1(s.h), "kind": s.raw.kind, "n": len(s.prims),
            "rooms": len(a.rooms) if a else None, "hits": len(getattr(s, "hits", [])), "cross": getattr(getattr(s, "wiring", None), "cross", None),
            "unknown": [{"block": u["block"], "n": u["n"], "at": u["at"][:40], "suggest": u["suggest"]} for u in getattr(s, "unknown", [])]}


def _legend_out(e):
    return {"key": e["key"], "sheet": e["sheet"], "kind": e["kind"], "name": e["name"], "spec": e["spec"], "note": e["note"], "type": e["type"], "params": e["params"], "height": {k: v for k, v in e["height"].items()} if e["height"] else None, "block": e["block"],
            "cell": [R1(v) for v in e["cell"]], "wiring": e["wiring"], "route": e.get("route"), "user": bool(e.get("user")), "ignore": bool(e.get("ignore")),
            "shape": [[p.k, [[R1(x), R1(y)] for x, y in (p.pts if len(p.pts) < 40 else p.pts[::2])]] for p in e.get("prims", [])[:160]]}


def _questions(M, sheets, legend, ans):
    """불확실한 것만 골라 그림과 함께 짧게 묻는다"""
    Q = M["questions"]
    cnt = Counter(d["key"] for d in M["devices"])
    done = ans.get("symbols") or {}
    for e in legend:
        if e["kind"] != "device" or e.get("ignore") or e["key"].startswith("taught:") or e["key"] in done or "name:" + e["name"] in done:
            continue
        L = [d for d in M["devices"] if d["key"] == e["key"]]
        if e["type"] is None and (L or True):
            Q.append({"id": "sym:" + e["key"], "kind": "symbol", "key": e["key"], "sheet": e["sheet"], "cell": [R1(v) for v in e["cell"]], "text": kb.jo(chr(39) + e['name'] + chr(39), '은', '는') + " 어떤 기구입니까?", "count": len(L), "suggest": []})
        elif L and sum(1 for d in L if not d["sure"]) > 0.4 * len(L):
            Q.append({"id": "sym:" + e["key"], "kind": "symbol", "key": e["key"], "sheet": e["sheet"], "cell": [R1(v) for v in e["cell"]], "text": f"이 기호는 {kb.jo(kb.disp(e['type'], e['params']), '이', '가')} 맞습니까?", "count": len(L), "suggest": [{"type": e["type"], "params": e["params"], "name": kb.disp(e["type"], e["params"])}]})
    seen = set()
    for d in M["devices"]:
        k = d["key"] or ""
        if k.startswith(("blk:", "std:")) and k not in seen and k not in done and not (k.startswith("std:") and d["sure"]):
            seen.add(k)
            sh = d["sheets"][0]
            Q.append({"id": "sym:" + k, "kind": "symbol", "key": k, "sheet": sh["id"], "cell": [sh["x"] - d["size"], sh["y"] - d["size"], sh["x"] + d["size"], sh["y"] + d["size"]], "text": f"이 기호는 {kb.jo(d['name'], '이', '가')} 맞습니까?", "count": cnt[k], "suggest": [{"type": d["type"], "params": d["p"], "name": d["name"]}] + [{k2: a[k2] for k2 in ("type", "params", "name")} for a in d.get("alt") or [] if a["type"] != d["type"]]})
    U = {}
    for s in sheets:
        for u in getattr(s, "unknown", []):
            q = U.setdefault(u["block"], {"n": 0, "s": s.id, "at": u["at"][0], "sg": u["suggest"]})
            q["n"] += u["n"]
    for b, q in sorted(U.items(), key=lambda t: -t[1]["n"])[:20]:
        x, y, z = q["at"]
        Q.append({"id": "sym:blk:" + b, "kind": "symbol", "key": "blk:" + b, "sheet": q["s"], "cell": [x - z, y - z, x + z, y + z], "text": "범례에 없는 기호입니다. 어떤 기구입니까?", "count": q["n"], "suggest": q["sg"]})
    for s in sheets:
        a = getattr(s, "arch", None)
        if a is not None and any(f["base"] == s.id for f in M["floors"]):
            cand = sorted(((f["score"], f["P"], st) for st, f in a.style_info.items() if 0.3 < f["score"] < 5 and f["P"] > 4000), reverse=True)
            un = a.quality.get("wall_guess") or a.quality.get("outline_open") or not a.rooms
            for sc, P, st in cand[:3]:
                k = a.key(st)
                if k in (ans.get("walls") or {}):
                    continue
                if un:
                    Q.append({"id": f"wall:{s.id}:{k}", "kind": "wall", "sheet": s.id, "key": k, "sty": st, "text": "파란색으로 표시된 선이 벽이 맞습니까?", "now": st in a.wall_styles})
        if s.type == "기타" and s.id not in (ans.get("types") or {}) and len(s.prims) > 150 and (s.raw.kind == "image" or not s.title):
            Q.append({"id": "type:" + s.id, "kind": "type", "sheet": s.id, "text": "이 도면은 무엇입니까? 도면 이름을 읽지 못했습니다"})
        if s.type in PLAN_TYPES and s.floor is None:
            Q.append({"id": "floor:" + s.id, "kind": "floor", "sheet": s.id, "text": f"{kb.jo(chr(39) + (s.title or s.file) + chr(39), '은', '는')} 몇 층 도면입니까?"})
        elif getattr(s, "floor_guess", False) and sum(1 for q in sheets if getattr(q, "floor_guess", False)) > 1:
            Q.append({"id": "floor:" + s.id, "kind": "floor", "sheet": s.id, "text": f"{kb.jo(chr(39) + (s.title or s.file) + chr(39), '은', '는')} 몇 층 도면입니까? (층 표시를 찾지 못해 1층으로 두었습니다)"})
        if s.type in PLAN_TYPES and s.scale_conf < 0.5 and s.id not in (ans.get("scales") or {}):
            Q.append({"id": "scale:" + s.id, "kind": "scale", "sheet": s.id, "text": f"'{s.title or s.file}'의 축척을 확인하지 못했습니다. 길이를 아는 두 점을 찍어 주세요."})
    order = {"type": -1, "scale": 0, "floor": 1, "wall": 2, "symbol": 3, "align": 4}
    Q.sort(key=lambda q: (order[q["kind"]], -q.get("count", 0)))
    # 한 번에 묻는 것은 결과를 크게 바꾸는 것부터 몇 개만. 나머지는 '더 확인하기'로 남긴다
    n = 0
    for q in Q:
        big = q["kind"] in ("scale", "floor", "type") or q["kind"] == "wall" or q["kind"] == "align" or q.get("count", 0) >= 3
        n += 1
        if n > 8 or (not big and n > 5):
            q["more"] = True
