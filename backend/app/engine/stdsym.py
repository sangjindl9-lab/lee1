"""범례가 없어도 알아보는 국내 통용 표준 기호.

근거: KS C 0301(옥내배선용 그림 기호), 소방시설 도시기호(소방 고시 별표), 국내 설계도서에서 널리 쓰는 전기·통신 심벌표.
도면마다 크기·방향이 달라도 뜻을 정하는 특징(어느 쪽이 칠해졌는지, 접속구 점이 몇 개인지, 대각선이 있는지, 안에 쓴 글자)만 본다.
  sure=True  그 기호로만 쓰이는 모양        sure=False  다른 뜻으로도 쓰일 수 있어 사용자에게 그림으로 한 번 확인할 모양
"""
from __future__ import annotations

import math
import re
from collections import defaultdict

import cv2
import numpy as np
from scipy.spatial import cKDTree

from . import kb

N, RR = 128, 48                      # 살펴보는 칸 크기, 그 안에서 기호 반지름
NAMES = {
    "outlet-wall": "콘센트 (벽붙이, 벽 쪽 칠)", "outlet-dots": "콘센트 (원 안 점)", "outlet-half": "콘센트 (반 칠)", "outlet-ceil": "콘센트 (천장)", "switch": "점멸기 (채운 원)", "downlight": "매입등 (이중원)", "light": "전등 (원)",
    "light-wall": "벽붙이등 (벽 쪽 칠)", "pendant": "펜던트 (원 안 가로선)", "sensor": "센서등", "bracket": "벽부등 (받침)", "exit": "피난구유도등", "exit2": "통로유도등 (화살표)", "fl": "형광등 (사각형+원)", "panel": "분전반 (대각 반 칠)", "ctrl": "제어반 (나비꼴)",
    "swbd": "배전반 (X)", "pb": "풀박스 (X)", "half-box": "단자함 (반 칠)", "speaker": "천장 스피커 (원 안 삼각형)", "tel": "통신 인출구 (꼭지)", "terminal": "단자함 (가운데 선)", "smoke": "연기감지기 (S)", "heat": "열감지기 (반원)", "mh": "맨홀·수공 (겹사각형 안 X)",
}
# 기호 안에 쓴 글자
CIRC = {"M": "motor", "CL": "surface_light", "CH": "pendant", "DL": "downlight", "D/L": "downlight", "J": "jbox", "TV": "tv_outlet", "S": "smoke", "SP": "speaker_ceiling", "SPK": "speaker_ceiling", "AP": "ap", "WH": "meter", "WHM": "meter", "F": "fan", "FAN": "fan", "EF": "fan", "EXIT": "exit_sign", "IP": "intercom", "CAM": "cctv_dome", "RC": "aircon", "E": "ground"}
RECT = [(r"TB|T\.B|CTB|TTB", "terminal"), (r"IDF", "idf"), (r"MDF", "mdf"), (r"FDF|OFD", "fdf"), (r"HUB|SW-?HUB|L2|L3", "net_switch"), (r"RACK|RK", "rack"), (r"STB|SPB|SPTB|ST\.B", "bc_terminal"), (r"TVB|TV", "tv_box"), (r"AMP|PA", "amp"), (r"AP|WAP", "ap"), (r"WP|W/P", "intercom"), (r"LB|LOBBY", "intercom"), (r"IP|INT", "intercom"),
        (r"CR|C/R|RF", "card_reader"), (r"ACU", "access_ctrl"), (r"N?VR|DVR", "nvr"), (r"WHM?|KWH", "meter"), (r"PB|P/B", "pullbox"), (r"JB|J/B|J", "jbox"), (r"MCC", "mcc"), (r"LV|HV|SWGR", "switchboard"), (r"[LPEC]?-?PN?L?-?\d{0,2}[A-Z]?|L-\d+[A-Z]?|LP-?[0-9A-Z]+|PP-?[0-9A-Z]+|EP-?\d+", "panel"), (r"S", "smoke"), (r"RC|AC|EHP|GHP", "aircon"), (r"FAN|EF|F", "fan"), (r"MON|LCD|LED", "monitor")]
RECT = [(re.compile(rf"^(?:{r})$"), t) for r, t in RECT]
MARK = re.compile(r"^(?:(\d)\s*구|([2-6]))?\s*,?\s*((?:WP|ET|EL|EX|LK|TL?|H|E|[123]\dA|[23]P)*)\s*(?:X?([2-6]))?$")


def _cross(a, b):
    return float(a[0] * b[1] - a[1] * b[0])


def _area(P):
    return abs(float(np.dot(P[:-1, 0], P[1:, 1]) - np.dot(P[1:, 0], P[:-1, 1]))) / 2


class Std:
    def __init__(self, sheet, arch, hits, prims, skip, legend_on):
        self.s, self.a, self.hits, self.skip, self.legend_on = sheet, arch, hits, skip, legend_on
        pt = 25.4 / 72
        den = (sheet.mm / pt if sheet.raw.kind == "pdf" else None) or sheet.scale_den or 100
        self.den = min(max(den, 20), 1200)
        self.P = [p for p in prims if p.size <= 16 * self.den]
        self.C = np.array([p.center for p in self.P]) if self.P else np.zeros((0, 2))
        self.tree = cKDTree(self.C) if len(self.C) else None
        self.T = [t for t in sheet.texts if t.s.strip()]
        self.tt = cKDTree(np.array([(t.x, t.y) for t in self.T])) if self.T else None
        self.sub = {"전등평면도": "L", "천장평면도": "L", "전열평면도": "P", "동력평면도": "P", "간선평면도": "P", "통신평면도": "T", "CCTV평면도": "T", "방송평면도": "T", "출입통제평면도": "T", "소방전기평면도": "F"}.get(sheet.type, {"통신": "T", "소방": "F"}.get(sheet.disc, "E" if sheet.disc == "전기" else ""))
        t = sheet.title or ""
        if self.sub in ("E", ""):
            self.sub = "L" if re.search(r"전등|조명", t) and not re.search(r"전열|콘센트", t) else "P" if re.search(r"전열|콘센트|동력|간선", t) and not re.search(r"전등|조명", t) else self.sub
        w = arch.walls if arch is not None and not arch.walls.is_empty else None
        self.wall = w
        self.box = w.bounds if w is not None else None
        self.out, self.unk, self.now = [], defaultdict(list), None
        self.col = lambda p: str(sheet.styles[p.sty]["color"])
        self.wcol = {str(sheet.styles[k]["color"]) for k in (arch.wall_styles if arch is not None else ())}

    # ------------------------------------------------------------ 도우미
    def inside(self, x, y, m=3000):
        b = self.box
        return b is None or b[0] - m <= x <= b[2] + m and b[1] - m <= y <= b[3] + m

    def wdist(self, x, y):
        from shapely.geometry import Point
        return self.wall.distance(Point(x, y)) if self.wall is not None else 1e9

    def near(self, x, y, r, size):
        return [self.P[i] for i in self.tree.query_ball_point((x, y), r) if self.P[i].size <= size] if self.tree is not None else []

    def texts(self, x, y, r):
        return [self.T[i] for i in self.tt.query_ball_point((x, y), r)] if self.tt is not None else []

    def taken(self, x, y, size):
        return any(math.dist((x, y), (h["x"], h["y"])) < 0.5 * max(size, h["size"]) for h in self.hits)

    # 다른 물건(가구·위생기구)도 같은 모양일 수 있는 것
    PLAIN = ("light", "downlight", "sensor", "fl", "fl2", "pendant", "bracket", "outlet-ceil", "pb", "speaker", "tel", "terminal", "half-box", "swbd")

    def add(self, code, ty, p, x, y, size, rot=0.0, sure=True, name=None, handle=None):
        if self.legend_on:
            sure = False
        nm = name or NAMES.get(code) or kb.disp(ty, p)
        self.out.append({"entry": {"name": nm, "spec": "", "type": ty, "params": p, "height": None, "key": "std:" + code, "block": None, "nolegend": True}, "x": x, "y": y, "rot": rot, "size": size, "score": 0.83 if sure else 0.62, "basis": "국내 표준 기호" + ("" if sure else " (모양이 비슷한 기호가 있어 확인 필요)"),
                         "handle": handle, "bb": None, "inst": -1, "mirror": False, "sure": sure, "name": None, "std": True, "col": self.now})

    def patch(self, prims, x, y, k, ang=0.0):
        """기호 안쪽 도형을 칸에 그려 '칠한 부분'만 남긴다"""
        c, s = math.cos(-ang), math.sin(-ang)
        g = np.zeros((N, N), np.uint8)
        for p in prims:
            q = p.pts - (x, y)
            u = np.column_stack([q[:, 0] * c - q[:, 1] * s, q[:, 0] * s + q[:, 1] * c]) * k
            I = np.round(np.column_stack([N / 2 + u[:, 0], N / 2 - u[:, 1]]) * 16).astype(np.int32)
            if p.k in ("f", "h"):
                cv2.fillPoly(g, [I], 255, shift=4)
            else:
                cv2.polylines(g, [I], False, 255, 1, shift=4)
        return cv2.morphologyEx(g, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))

    # ------------------------------------------------------------ 원
    def circles(self):
        d0, lo, hi = self.den, 0.35 * self.den, 4.6 * self.den
        A = [(p.c[0], p.c[1], p.r, p) for p in self.P if p.k in ("c", "f") and p.c and lo * 0.5 <= p.r <= hi]
        G = defaultdict(list)                                     # 호 몇 개로 나눠 그린 원
        for p in self.P:
            if p.k == "a" and p.c and lo <= p.r <= hi:
                G[round(p.c[0] / (0.12 * d0)), round(p.c[1] / (0.12 * d0)), round(p.r / (0.12 * d0))].append(p)
        for L in G.values():
            tot = sum(p.length() for p in L)
            if tot > 0.86 * 2 * math.pi * L[0].r:
                A.append((L[0].c[0], L[0].c[1], L[0].r, L[0]))
        A.sort(key=lambda t: -t[2])
        gr = [(g["x"], g["y"], g["r"]) for g in (self.a.grids if self.a else [])]
        used, solid = [], []
        for x, y, r, p in A:
            if self.skip(x, y) or not self.inside(x, y) or any(math.dist((x, y), g[:2]) < 0.5 * g[2] for g in gr):
                continue
            if any(math.dist((x, y), u[:2]) < 0.98 * u[2] for u in used):
                continue                                          # 다른 기호 안쪽 원
            used.append((x, y, r))
            if p.k == "f" and r <= 1.9 * d0:
                solid.append((x, y, r, p))
                continue
            if r < lo or self.taken(x, y, 2 * r):
                continue
            self.circle(x, y, r, p)
        self.switches(solid)

    def circle(self, x, y, r, me):
        d0 = self.den
        self.now = self.col(me)
        L = [p for p in self.near(x, y, 1.1 * r, 2.3 * r) if p is not me and float(np.hypot(p.pts[:, 0] - x, p.pts[:, 1] - y).max()) <= 1.09 * r]
        rim = [p for p in L if p.k in ("c", "a") and p.c and math.dist(p.c, (x, y)) < 0.08 * r and p.r > 0.92 * r]
        L = [p for p in L if p not in rim]
        g = self.patch(L + ([me] if me.k == "f" else []), x, y, RR / r)
        yy, xx = np.mgrid[:N, :N]
        disc = np.hypot(xx - N / 2, yy - N / 2) <= RR * 1.02
        g[~disc] = 0
        n, _, st, ce = cv2.connectedComponentsWithStats(g, connectivity=8)
        A = disc.sum()
        big, dots = [], []
        for i in range(1, n):
            f = st[i, 4] / A
            u, v = (ce[i][0] - N / 2) / RR, (N / 2 - ce[i][1]) / RR
            e = max(st[i, 2], st[i, 3]) / RR
            if f >= 0.075:
                big.append((f, u, v))
            elif 0.002 < f and e < 0.55:
                dots.append((u, v))
        inner = [p for p in L if p.k in ("c", "f") and p.c]
        for p in inner:
            if 0.05 < p.r / r < 0.27:
                q = ((p.c[0] - x) / r, (p.c[1] - y) / r)
                if all(math.dist(q, w) > 0.16 for w in dots):
                    dots.append(q)
        ring = [p for p in inner if p.k == "c" and math.dist(p.c, (x, y)) < 0.12 * r and 0.28 <= p.r / r <= 0.9]
        S = [p for p in L if p.k == "l" and len(p.pts) == 2]
        ang = lambda p: math.atan2(p.pts[1][1] - p.pts[0][1], p.pts[1][0] - p.pts[0][0]) % math.pi  # noqa: E731
        dia = [ang(p) for p in S if p.length() > 1.7 * r and abs(_cross(p.pts[1] - p.pts[0], np.array((x, y)) - p.pts[0])) / p.length() < 0.16 * r]
        dia = [a for i, a in enumerate(dia) if all(min(abs(a - b), math.pi - abs(a - b)) > 0.2 for b in dia[:i])]
        slot = [p for p in S if 0.22 * r < p.length() < 0.95 * r]
        if not dots and len(slot) == 2 and min(abs(ang(slot[0]) - ang(slot[1])), math.pi - abs(ang(slot[0]) - ang(slot[1]))) < 0.12 and 0.12 * r < math.dist(slot[0].center, slot[1].center) < r and abs(slot[0].length() - slot[1].length()) < 0.2 * r:
            dots = [((p.center[0] - x) / r, (p.center[1] - y) / r) for p in slot]       # 접속구를 짧은 두 줄로 그린 것
        tri = [p for p in L if p.k in ("p", "f") and len(p.pts) == 4 and 0.1 < _area(p.pts) / (math.pi * r * r) < 0.7]
        tx = "".join(t.s.strip() for t in sorted((t for t in self.texts(x, y, 0.8 * r) if t.h < 1.9 * r and t.w < 2.1 * r), key=lambda t: t.x)).upper().replace(" ", "")
        size, D = 2 * r, 2 * r / d0
        wd = self.wdist(x, y)
        wall = wd < 1.6 * r + 0.6 * d0
        h = self.handle(me)

        def rot_of(u, v):
            return (math.atan2(v, u) + math.pi / 2) % (2 * math.pi)

        if tx:                                                    # 글자가 든 원
            if tx in CIRC and not (tx in ("E", "S", "F") and self.sub not in {"E": "PE", "S": "F", "F": "PE"}[tx]):
                self.add("c-" + tx, CIRC[tx], {}, x, y, size, sure=len(tx) > 1 or tx in ("M", "J", "S"), name=f"원 안 {tx}", handle=h)
            elif not re.fullmatch(r"[A-Z]{0,2}'?\d{0,3}'?|\d+", tx):
                self.unknown(f"원 {tx}", x, y, size)
            return
        if len(big) == 2 and 0.12 < big[0][0] < 0.36 and 0.12 < big[1][0] < 0.36 and big[0][1] * big[1][1] + big[0][2] * big[1][2] < -0.1:
            return self.add("exit", "exit_sign", {}, x, y, size, sure=True, handle=h)
        if len(big) == 1 and 0.08 <= big[0][0] <= 0.72 and math.hypot(big[0][1], big[0][2]) > 0.2:
            f, u, v = big[0]
            away = [q for q in dots if q[0] * u + q[1] * v < 0.12 * math.hypot(u, v)]
            back = (math.atan2(v, u))
            if len(away) in (1, 2, 3, 4) or self.sub == "P" or (self.sub != "L" and f < 0.42 and wall):
                p = {"gang": 1}
                m = self.marks(x, y, r, p)
                if len(away) >= 3:
                    p["ground"] = True
                return self.add("outlet-wall" if away else "outlet-half", "outlet", p, x, y, size, rot_of(math.cos(back), math.sin(back)), sure=len(away) >= 2 or (len(away) == 1 and self.sub == "P") or m, handle=h)
            if self.sub == "L":
                return self.add("light-wall", "wall_light", {}, x, y, size, rot_of(math.cos(back), math.sin(back)), sure=False, handle=h)
            return self.unknown("원 반 칠", x, y, size, [("outlet", {"gang": 1}), ("wall_light", {})])
        if len(dots) in (2, 3) and not big and not dia and self.sub != "T":
            c = (sum(q[0] for q in dots) / len(dots), sum(q[1] for q in dots) / len(dots))
            if math.hypot(*c) < 0.5:
                p = {"gang": 1}
                self.marks(x, y, r, p)
                if len(dots) == 3:
                    p["ground"] = True
                if not wall and self.wall is not None and wd > 4 * r:
                    p["mount"] = "ceiling"
                    return self.add("outlet-ceil", "outlet", p, x, y, size, sure=False, handle=h)
                return self.add("outlet-dots", "outlet", p, x, y, size, sure=self.sub == "P" or len(dots) == 2, handle=h)
        if tri and self.sub in ("T", "F", "E", ""):
            return self.add("speaker", "speaker_ceiling", {}, x, y, size, sure=self.sub == "T", handle=h)
        if ring and not dia and not big and not dots:
            if self.sub == "L" or (self.sub in ("E", "") and self.s.disc == "전기"):
                return self.add("downlight", "downlight", {}, x, y, size, sure=self.sub == "L", handle=h)
            if self.sub in ("T", "F"):
                return self.unknown("이중원", x, y, size, [("tv_outlet", {}), ("cctv_dome", {}), ("speaker_ceiling", {})])
            return
        if len(dia) == 1 and not big and not dots and not ring and self.sub == "L" and not self.pierced(x, y, r):
            return self.add("pendant", "pendant", {}, x, y, size, sure=False, handle=h)
        if len(dia) == 2 and not big and self.sub in ("L", "F", "E"):
            return self.unknown("원 X", x, y, size, [("exit_sign", {}), ("surface_light", {}), ("emergency_light", {})])
        if not L and not big:                                     # 빈 원
            tail = [p for p in self.near(x, y, 2.1 * r, 1.0 * r) if p.k in ("c", "f") and p.c and 0.2 < p.r / r < 0.55 and 0.9 * r < math.dist(p.c, (x, y)) - p.r * 0.2 < 1.7 * r]
            if len(tail) == 1 and self.sub in ("L", "E", ""):
                return self.add("sensor", "sensor_light", {}, x, y, size, sure=self.sub == "L", handle=h)
            if self.sub == "L" and 1.4 <= D <= 7:
                q = [p for p in self.near(x, y, 1.9 * r, 2.4 * r) if p.k == "l" and p is not me and len(p.pts) == 2 and p.length() > 0.8 * r and abs(math.dist(p.center, (x, y)) - 1.15 * r) < 0.3 * r]
                if q and wall:
                    return self.add("bracket", "wall_light", {}, x, y, size, sure=False, handle=h)
                self.plain.append((x, y, r, h, self.now))
            return
        if L and 1.2 <= D <= 7:
            self.unknown(f"원 칠{len(big)} 점{min(len(dots), 4)} 선{len(dia)} {len(L) // 3}", x, y, size)

    def pierced(self, x, y, r):
        """원을 뚫고 지나가는 긴 선이 있으면 단면·제목 표시"""
        for i in range(0, 1):
            for p in self.s.prims:
                if p.k == "l" and len(p.pts) == 2 and p.size > 2.6 * r and p.bb[0] - 1 <= x <= p.bb[2] + 1 and p.bb[1] - 1 <= y <= p.bb[3] + 1:
                    if abs(_cross(p.pts[1] - p.pts[0], np.array((x, y)) - p.pts[0])) / max(p.length(), 1) < 0.15 * r:
                        return True
        return False

    def handle(self, p):
        T = self.s.raw.tops
        return T[p.top][0] if 0 <= p.top < len(T) else None

    def marks(self, x, y, r, p):
        """기호 옆 방기: 2(구수), E·ET(접지), WP(방수), EL(누전차단), 20A 등"""
        best = None
        for t in self.texts(x, y, 2.6 * r + 1.2 * self.den):
            s = t.s.strip().upper().replace(" ", "")
            if len(s) > 7 or t.h > 1.7 * r:
                continue
            m = MARK.match(s)
            if m and s:
                d = math.dist((t.x, t.y), (x, y))
                if best is None or d < best[0]:
                    best = (d, m, t)
        if not best:
            return False
        _, m, t = best
        # 더 가까운 다른 원이 있으면 그 기호의 글자다
        if any(q.k == "c" and q.c and abs(q.r - r) < 0.1 * r and math.dist(q.c, (x, y)) > 0.5 * r and math.dist(q.c, (t.x, t.y)) < math.dist((x, y), (t.x, t.y)) - 0.1 * r for q in self.near(t.x, t.y, 3.2 * r, 2.3 * r)):
            return False
        g = m[1] or m[2] or m[4]
        if g:
            p["gang"] = int(g)
        k = m[3] or ""
        if "WP" in k:
            p["wp"] = True
        if re.search(r"E(?![LX])", k):
            p["ground"] = True
        if "EL" in k:
            p["el"] = True
        if re.search(r"[23]\dA", k):
            p["dedicated"] = True
        return True

    # ------------------------------------------------------------ 점멸기
    def switches(self, S):
        if self.sub in ("P", "T", "F") or not S:
            return
        d0 = self.den
        S = [q for q in S if 0.28 * d0 <= q[2] <= 1.7 * d0 and not self.taken(q[0], q[1], 2 * q[2])]
        W = [p for p in self.s.prims if p.k == "l" and len(p.pts) >= 2]
        if W:                                                     # 배선이 뚫고 지나가는 점은 접속점
            a, b = np.array([p.pts[0] for p in W]), np.array([p.pts[-1] for p in W])
            L = np.maximum(np.hypot(*(b - a).T), 1e-6)
            G = defaultdict(list)
            for q in S:
                c = np.array(q[:2])
                t = ((c - a) * (b - a)).sum(axis=1) / L
                h = np.abs((b - a)[:, 0] * (c - a)[:, 1] - (b - a)[:, 1] * (c - a)[:, 0]) / L
                G[round(q[2] / (0.08 * d0))].append((q, bool(((h < 0.3 * q[2]) & (t > 2 * q[2]) & (t < L - 2 * q[2])).any())))
            S = [q for g in G.values() if sum(w for _, w in g) < 0.5 * len(g) for q, w in g if not w]
        near = [(x, y, r, p, self.wdist(x, y)) for x, y, r, p in S]
        ok = [q for q in near if q[4] < 2.2 * q[2] + 0.5 * d0 and q[4] > 0.05 * q[2]]
        seen = set()
        for i, q in enumerate(ok):
            if i in seen:
                continue
            G, seen = [i], seen | {i}
            for j in G:                                           # 나란히 붙은 점은 한 판
                for k, w in enumerate(ok):
                    if k not in seen and abs(w[2] - q[2]) < 0.15 * q[2] and math.dist(w[:2], ok[j][:2]) < 3.1 * q[2]:
                        G.append(k)
                        seen.add(k)
            x, y, r = float(np.mean([ok[k][0] for k in G])), float(np.mean([ok[k][1] for k in G])), q[2]
            p, mk = {"gang": len(G)}, False
            for t in self.texts(x, y, 3.4 * r + 1.3 * d0):
                s = t.s.strip().upper()
                if s in ("3", "4"):
                    p["way"], mk = int(s), True
                elif s in ("WP", "T", "D", "A", "P", "R", "S", "2P"):
                    mk = True
            if len(G) > 6:
                continue
            self.now = self.col(q[3])
            self.add("switch", "switch", p, x, y, max(2 * r, 2 * r + 2.1 * r * (len(G) - 1)), sure=self.sub == "L" and (mk or len(ok) >= 2), handle=self.handle(q[3]))

    # ------------------------------------------------------------ 사각형
    def rects(self, extra):
        d0 = self.den
        done = []
        cols = list(self.a.columns) if self.a else []
        for p in sorted([p for p in self.P if p.k in ("p", "f") and 5 <= len(p.pts) <= 6] + extra, key=lambda p: -p.size):
            q = p.pts[:-1] if math.dist(p.pts[0], p.pts[-1]) < 1e-3 * p.size + 1e-6 else p.pts
            if len(q) != 4:
                continue
            e = [q[(i + 1) % 4] - q[i] for i in range(4)]
            l = [float(np.hypot(*v)) for v in e]
            if min(l) < 0.5 * d0 or max(l) > 15 * d0 or abs(l[0] - l[2]) > 0.05 * max(l) or abs(l[1] - l[3]) > 0.05 * max(l) or abs(float(np.dot(e[0], e[1]))) > 0.05 * l[0] * l[1]:
                continue
            i = 0 if l[0] >= l[1] else 1
            W, H = max(l[0], l[1]), min(l[0], l[1])
            ang = math.atan2(e[i][1], e[i][0]) % math.pi
            x, y = float(q[:, 0].mean()), float(q[:, 1].mean())
            if W < 1.3 * d0 or self.skip(x, y) or not self.inside(x, y) or any(math.dist((x, y), w[:2]) < 0.45 * w[2] for w in done) or self.taken(x, y, W):
                continue
            if any(c.centroid.distance(_pt(x, y)) < 0.3 * W for c in cols):
                continue
            if self.rect(p, x, y, W, H, ang):
                done.append((x, y, W))

    def rect(self, me, x, y, W, H, ang):
        self.now = self.col(me)
        c, s = math.cos(-ang), math.sin(-ang)
        loc = lambda P: np.column_stack([((P[:, 0] - x) * c - (P[:, 1] - y) * s) / (W / 2), ((P[:, 0] - x) * s + (P[:, 1] - y) * c) / (H / 2)])  # noqa: E731
        L, O = [], []
        for p in self.near(x, y, 0.62 * math.hypot(W, H) + 0.6 * H, 1.15 * math.hypot(W, H)):
            if p is me:
                continue
            q = np.abs(loc(p.pts)).max(axis=0)
            if q[0] <= 1.04 and q[1] <= 1.06:
                if not (p.k in ("p",) and len(p.pts) == 5 and _area(p.pts) > 0.93 * W * H) and not (p.k == "l" and len(p.pts) == 2 and np.abs(loc(p.pts).mean(axis=0)).max() > 0.95):
                    L.append((p, loc(p.pts)))
            elif q[1] <= 2.6 and q[0] < 0.75:
                O.append((p, loc(p.pts)))
        k, asp0 = 2 * RR / W, W / H
        g = self.patch([p for p, _ in L] + ([me] if me.k == "f" else []), x, y, k, ang)
        hh = H / 2 * k
        m = np.zeros_like(g)
        m[int(N / 2 - hh):int(N / 2 + hh) + 1, N // 2 - RR:N // 2 + RR + 1] = 1
        g = g * m
        n, _, st, ce = cv2.connectedComponentsWithStats(g, connectivity=4)
        A = max(1, int(m.sum()))
        big = [(st[i, 4] / A, (ce[i][0] - N / 2) / RR, (N / 2 - ce[i][1]) / hh) for i in range(1, n) if st[i, 4] / A > 0.07]
        dg, mid = [], []
        for p, q in L:
            for a, b in zip(q, q[1:]) if p.k in ("l", "p", "f") and len(q) <= 6 else []:
                if abs(a[0] - b[0]) > 1.75 and abs(a[1] - b[1]) > 1.75:
                    dg.append((b[0] - a[0]) * (b[1] - a[1]) > 0)
                elif abs(a[0] - b[0]) < 0.08 and abs(a[1] - b[1]) > 1.7 and abs(a[0]) < 0.75:
                    mid.append(float(a[0]))
        dg = set(dg)
        nest = [q for p, q in L if p.k == "p" and len(p.pts) == 5 and 0.25 < _area(p.pts) / (W * H) < 0.9 and abs(float((q[:, 0].max() + q[:, 0].min()) / 2)) < 0.1 and abs(float((q[:, 1].max() + q[:, 1].min()) / 2)) < 0.1]
        if nest and asp0 < 1.5 and not big and sum(1 for p, q in L if p.k == "l" and len(q) == 2 and abs(q[0][0] - q[1][0]) > 0.8 and abs(q[0][1] - q[1][1]) > 0.8) >= 2:
            self.add("mh", "manhole", {}, x, y, W, ang, sure=self.s.floor == 99, handle=self.handle(me))
            return True
        cir = [p for p, _ in L if p.k in ("c", "f") and p.c and math.dist(p.c, (x, y)) < 0.15 * H and 0.3 <= p.r / (H / 2) <= 1.06]
        tx = "".join(t.s.strip() for t in sorted((t for t in self.texts(x, y, 0.5 * W) if t.h < 1.05 * H and t.w < 1.08 * (W if abs(math.cos(t.ang - ang)) > 0.7 else H) and abs(loc(np.array([[t.x, t.y]]))[0][1]) < 0.8 and abs(loc(np.array([[t.x, t.y]]))[0][0]) < 0.8), key=lambda t: t.x)).upper().replace(" ", "")
        asp, wp, h = W / H, W / self.den, self.handle(me)
        wall = self.wdist(x, y) < 0.8 * H + 0.8 * self.den
        elec = self.sub in ("L", "P", "E", "")
        if len(big) == 1 and 0.3 < big[0][0] < 0.66 and abs(big[0][1]) > 0.18 and abs(big[0][2]) > 0.18 and wp <= 14:
            self.add("panel", "panel", {}, x, y, W, ang, sure=True, handle=h)
            return True
        if len(big) == 2 and all(0.14 < b[0] < 0.36 for b in big) and big[0][1] * big[1][1] + big[0][2] * big[1][2] < -0.15 and wp <= 14 and abs(big[0][0] - big[1][0]) < 0.08:
            self.add("ctrl", "mcc", {}, x, y, W, ang, sure=False, handle=h)
            return True
        if tx:
            t = next((t for rx, t in RECT if rx.match(tx)), None)
            if t == "smoke" and (asp > 1.3 or self.sub not in ("F", "")):
                t = None
            if t in ("fan",) and tx == "F" and self.sub not in ("P", "E"):
                t = None
            if t and wp <= 13:
                self.add("smoke" if t == "smoke" else "r-" + tx[:8], t, {}, x, y, W, ang, sure=t == "smoke" or len(tx) >= 3 or tx in ("AP", "TB", "CR", "PB"), name=f"사각형 안 {tx}" if t != "smoke" else None, handle=h)
                return True
            if self.sub and 1.8 <= wp <= 9 and re.fullmatch(r"[A-Z0-9/.\-]{1,6}", tx) and not re.fullmatch(r"\d+", tx):
                self.unknown(f"사각형 {tx}", x, y, W)
            return False
        if cir and len(cir) == 1 and not big and not dg and (self.sub in ("L", "E")):
            real = [int(5 * round(v / 5)) for v in (H, W)]
            std = lambda v: min((300, 600, 1200, 1500, 150, 200, 320, 640, 1280), key=lambda s: abs(s - v))  # noqa: E731
            size = [std(H), std(W)] if all(abs(std(v) - v) < 0.12 * v for v in real) else None
            ty = "led_bar" if asp >= 1.8 else "led_panel"
            self.add("fl" if asp >= 1.8 else "fl2", ty, {"size": size} if size else {}, x, y, W, ang, sure=self.sub == "L", name=NAMES["fl"], handle=h)
            return True
        if len(dg) == 2 and not big and wp <= 9:
            if asp >= 1.6 and wall and elec:
                self.add("swbd", "switchboard", {}, x, y, W, ang, sure=False, handle=h)
                return True
            if asp < 1.35 and wp <= 4.5 and self.sub:
                self.add("pb", "pullbox", {}, x, y, W, ang, sure=False, handle=h)
                return True
            return False
        if len(big) == 1 and 0.25 < big[0][0] < 0.62 and abs(big[0][1]) < 0.12 and abs(big[0][2]) > 0.3 and self.sub in ("T", "F") and wp <= 12:
            self.add("half-box", "terminal", {}, x, y, W, ang, sure=False, handle=h)
            return True
        # 통신 인출구: 사각형 한쪽에 꼭지
        bump = False
        for p, q in O:
            if p.k in ("l", "p") and len(q) >= 3:
                v = q[:, 1]
                if (np.abs(np.abs(v) - 1) < 0.25).any() and 1.15 < np.abs(v).max() < 2.5 and float(np.ptp(q[:, 0])) < 1.2 and abs(float(q[:, 0].mean())) < 0.4:
                    bump = True
        if bump and self.sub in ("T", "E", "") and not big and not dg and wp <= 7:
            self.add("tel", "data_outlet", {"gang": 1 + len(set(round(v, 1) for v in mid))}, x, y, W, ang, sure=self.sub == "T", handle=h)
            return True
        if len(mid) == 1 and abs(mid[0]) < 0.2 and asp >= 1.6 and wall and self.sub == "T" and not big and not dg and wp <= 13:
            self.add("terminal", "terminal", {}, x, y, W, ang, sure=False, handle=h)
            return True
        if L and self.sub and 1.8 <= wp <= 8 and me.sty not in (self.a.wall_styles if self.a else ()):
            self.unknown(f"사각형 {round(asp, 1)} 칠{len(big)} 선{len(dg)}{len(mid)} {len(L) // 3}", x, y, W)
        return False

    # ------------------------------------------------------------ 반원(열감지기)
    def halves(self):
        d0 = self.den
        for p in self.P:
            if p.k != "a" or not p.c or not 0.6 * d0 <= p.r <= 4 * d0:
                continue
            f = p.length() / p.r
            if not 2.85 < f < 3.45:
                continue
            x, y = p.c
            a, b = p.pts[0], p.pts[-1]
            if self.skip(x, y) or not self.inside(x, y):
                continue
            self.now = self.col(p)
            if any(q.k == "l" and len(q.pts) == 2 and abs(q.length() - 2 * p.r) < 0.12 * p.r and math.dist(q.center, ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)) < 0.15 * p.r for q in self.near(x, y, 0.5 * p.r, 2.3 * p.r)):
                m = p.pts[len(p.pts) // 2]
                cx, cy = (x + m[0]) / 2, (y + m[1]) / 2
                if self.taken(cx, cy, 2 * p.r):
                    continue
                if self.sub == "F":
                    self.add("heat", "heat", {}, cx, cy, 2 * p.r, sure=True, handle=self.handle(p))
                elif self.sub:
                    self.unknown("반원", cx, cy, 2 * p.r, [("heat", {}), ("wall_light", {})])

    def triangles(self):
        if self.sub != "T":
            return
        for p in self.P:
            if p.k in ("p", "f") and len(p.pts) == 4 and 1.4 * self.den <= p.size <= 5 * self.den and _area(p.pts) > 0.35 * p.size ** 2 * 0.8:
                x, y = p.center
                if not self.skip(x, y) and self.inside(x, y) and not self.taken(x, y, p.size) and not any(math.dist((x, y), (h["x"], h["y"])) < 0.7 * h["size"] for h in self.out) and self.wdist(x, y) < 1.5 * p.size:
                    self.unknown("삼각형 " + ("칠" if p.k == "f" else "빈"), x, y, p.size, [("data_outlet", {"gang": 1}), ("tel_outlet", {"gang": 1})])

    def unknown(self, k, x, y, size, sg=()):
        if not self.legend_on:
            self.unk[f"{k} {round(size / self.den * 2) / 2:g}"].append((x, y, size, sg))

    def run(self):
        if self.tree is None:
            return [], []
        from .symbols import assemble_rects
        self.plain = []
        self.circles()
        extra = assemble_rects([p for p in self.P if not (self.a and p.sty in self.a.wall_styles)], 15 * self.den)
        self.rects(extra)
        self.halves()
        self.triangles()
        # 빈 원: 전등 도면에서 같은 크기로 되풀이될 때만
        R = defaultdict(list)
        for q in self.plain:
            R[round(q[2] / (0.1 * self.den)), q[4]].append(q)
        for L in R.values():
            if len(L) >= 2:
                for x, y, r, h, self.now in L:
                    self.add("light", "surface_light", {}, x, y, 2 * r, sure=False, handle=h)
        # 배경(건축)과 전기 기호는 대개 색이 다르다. 벽과 같은 색으로 그린 흔한 모양은 가구·위생기구로 본다
        plain = lambda h: h["entry"]["key"][4:] in self.PLAIN  # noqa: E731
        strong = {h["col"] for h in self.out if not plain(h)} or {h["col"] for h in self.out if h["col"] not in self.wcol}
        if strong and not strong & self.wcol:
            self.out = [h for h in self.out if not (plain(h) and h["col"] in self.wcol)]
        elif self.wcol:
            for h in self.out:
                if plain(h) and h["sure"]:
                    h.update(sure=False, score=0.62, basis="국내 표준 기호 (모양이 비슷한 기호가 있어 확인 필요)")
        U = []
        for k, L in sorted(self.unk.items(), key=lambda t: -len(t[1])):
            if len(L) >= (1 if L[0][3] else 3) and len(L) <= 400:
                U.append({"block": "모양 " + k, "n": len(L), "at": [(round(x), round(y), round(z)) for x, y, z, _ in L[:200]], "suggest": [{"type": t, "params": p, "name": kb.disp(t, p), "score": 0.5} for t, p in L[0][3]]})
        return self.out, U[:8]


def _pt(x, y):
    from shapely.geometry import Point
    return Point(x, y)
