"""건축 배경 인식: 벽 · 기둥 · 문 · 창 · 실 · 계단 · 승강기 · 축선.

레이어 이름만 믿지 않는다. '평행한 두 선이 벽 두께만큼 떨어져 길게 이어지는가'를 선 종류(레이어·색·굵기)별로
점수화해서 벽 선을 스스로 찾고, 문 여닫이 호 · 창 평행선 · 벽 끊김으로 개구부를 판정한다.
단위는 모두 mm.
"""
from __future__ import annotations

import math
import re
from collections import defaultdict

import numpy as np
from shapely import affinity
from shapely.geometry import LineString, MultiPolygon, Point, Polygon, box
from shapely.ops import unary_union
from shapely.prepared import prep
from shapely.strtree import STRtree

POS = re.compile(r"WALL|벽|조적|칸막이|PARTI|\bRC\b|CONC|콘크리트|A-W(?!IN)|MURO|PARED|TABIQ|WAND|MUR(?![A-Z])", re.I)
COL = re.compile(r"COL(?!OR)|기둥|PILAR|S-COL", re.I)
NEG = re.compile(r"DIM|치수|GRID|CEN|축선|중심|TEXT|TXT|문자|DOOR|WIN|창|(?<!창)문|FURN|가구|HATCH|HAT|SANI|위생|STAIR|계단|ELEC|전기|통신|LIGHT|LITE|POWER|COMM|TEL|SYM|LEGEND|범례|DEFPOINTS|TREE|VEG|ARBOL|조경|ROOF|TECHO|CEIL|천[장정]|E-|SW|CON\b|배선|배관|CCTV|FORM|도곽|TITLE|HIDDEN|PROY|EQUIP|FIXT|ESCAL|SPRINK|FIRE|소방", re.I)
TMIN, TMAX = 60.0, 450.0


def _angle_clusters(A, L):
    """선 방향 묶음(1° 단위, 180° 주기)"""
    h = np.zeros(180)
    np.add.at(h, (np.round(np.degrees(A)).astype(int)) % 180, L)
    tot = h.sum() or 1.0
    out = []
    h2 = h.copy()
    while True:
        i = int(h2.argmax())
        w = h2[i] + h2[(i - 1) % 180] + h2[(i + 1) % 180]
        if w < 0.012 * tot or len(out) >= 8:
            break
        out.append(i)
        for j in (-2, -1, 0, 1, 2):
            h2[(i + j) % 180] = 0
    return out


def _sub(iv, used):
    """구간 iv 에서 used 구간들을 뺀 나머지"""
    parts = [iv]
    for a, b in used:
        nx = []
        for p, q in parts:
            if b <= p or a >= q:
                nx.append((p, q))
            else:
                if a > p:
                    nx.append((p, a))
                if b < q:
                    nx.append((b, q))
        parts = nx
    return [p for p in parts if p[1] - p[0] > 1]


class Arch:
    def __init__(self, sheet, wall_answers: dict | None = None):
        self.s = sheet
        self.answers = wall_answers or {}
        self.styles = sheet.styles
        self.strips, self.columns, self.openings, self.rooms, self.stairs, self.elevs = [], [], [], [], [], []
        self.walls = MultiPolygon()
        self.outline = None
        self.style_info = {}
        self.wall_styles = set()
        self.grids = []
        self.quality = {}

    def key(self, sty):
        st = self.styles[sty]
        return f"{st['layer']}|{st['color']}|{st['lw']:.2f}|{st['lt']}"

    # ------------------------------------------------------------ 준비
    def _small_inst(self):
        out = {}
        I = self.s.insts
        for i in I:
            j, flag = i, False
            while j >= 0 and j in I:
                b = I[j].bb
                if max(b[2] - b[0], b[3] - b[1]) < 2700:
                    flag = True
                    break
                j = I[j].parent
            out[i] = flag
        return out

    def run(self):
        s = self.s
        small = self.small = self._small_inst()
        seg, sty, pid = [], [], []
        for i, p in enumerate(s.prims):
            if p.k not in ("l", "p") or (p.inst >= 0 and small.get(p.inst, False)):
                continue
            if p.k == "p" and p.size < 1700:                      # 작은 닫힌 도형 = 기구·가구·기둥 (벽 선 아님)
                continue
            lt = self.styles[p.sty]["lt"].upper()
            if lt and re.search(r"CENTER|DASHDOT|DIVIDE|PHANTOM|HIDDEN|DASH|DOT|일점|ACAD_ISO0[2-9]|ACAD_ISO1", lt):
                continue
            a, b = p.pts[:-1], p.pts[1:]
            d = np.hypot(b[:, 0] - a[:, 0], b[:, 1] - a[:, 1])
            for j in np.nonzero(d > 70)[0]:
                seg.append((a[j, 0], a[j, 1], b[j, 0], b[j, 1]))
                sty.append(p.sty)
                pid.append(i)
        if len(seg) < 4:
            return self
        S = np.array(seg)
        sty = np.array(sty)
        D = S[:, 2:] - S[:, :2]
        L = np.hypot(D[:, 0], D[:, 1])
        A = np.arctan2(D[:, 1], D[:, 0]) % math.pi
        self.S, self.Ssty, self.SL, self.SA, self.Spid = S, sty, L, A, np.array(pid)
        self.clusters = _angle_clusters(A, L)
        self.lines = []                          # 방향별 합친 선 [u0,u1,v,sty,cluster]
        for ci, deg in enumerate(self.clusters):
            th = math.radians(deg)
            m = np.abs((np.degrees(A) - deg + 90) % 180 - 90) < 1.0
            if not m.any():
                continue
            # 묶음의 정확한 각도 = 길이 가중 평균
            dd = ((np.degrees(A[m]) - deg + 90) % 180 - 90)
            th = math.radians(deg + float((dd * L[m]).sum() / L[m].sum()))
            if abs(th) < math.radians(0.15) or abs(th - math.pi) < math.radians(0.15):
                th = 0.0
            if abs(th - math.pi / 2) < math.radians(0.15):
                th = math.pi / 2
            c, sn = math.cos(th), math.sin(th)
            q = S[m]
            u0 = q[:, 0] * c + q[:, 1] * sn
            u1 = q[:, 2] * c + q[:, 3] * sn
            v = ((-q[:, 0] * sn + q[:, 1] * c) + (-q[:, 2] * sn + q[:, 3] * c)) / 2
            rows = sorted(zip(sty[m].tolist(), np.round(v, 1).tolist(), np.minimum(u0, u1).tolist(), np.maximum(u0, u1).tolist()))
            merged = []
            for stl, vv, a, b in rows:
                if merged and merged[-1][3] == stl and abs(merged[-1][2] - vv) < 2.5 and a <= merged[-1][1] + 6:
                    merged[-1][1] = max(merged[-1][1], b)
                    merged[-1][0] = min(merged[-1][0], a)
                else:
                    merged.append([a, b, vv, stl])
            self.lines.append((th, sorted(merged, key=lambda t: t[2])))
        self._score_styles()
        self._pair_walls()
        self._opening_styles()
        self._filled_walls()
        self._columns()
        self._union()
        self._doors_from_arcs()
        self._gaps()
        self._stairs()
        self._grid()
        self._rooms()
        if s.raw.kind == "image" and self._drop_bands():
            self._doors_from_arcs()
            self._gaps()
            self._rooms()
        return self

    def _drop_bands(self):
        """스캔 도면에서 건물 밖 치수선 두 줄이 벽으로 묶이면, 바깥에 이름 없는 긴 띠 방이 생긴다. 그 바깥 벽을 버린다"""
        if not self.outline:
            return False
        thin = lambda r: not r["name"] and 2 * r["poly"].area / r["poly"].length <= 1150 and r["poly"].length > 14000  # noqa: E731
        good, bad = [r["poly"] for r in self.rooms if not thin(r)], [r["poly"] for r in self.rooms if thin(r)]
        if not good or not bad:
            return False
        core = unary_union([g.buffer(450, join_style=2) for g in good])
        cut = unary_union([b.buffer(700, join_style=2) for b in bad if b.distance(unary_union([o.exterior for o in self.outline])) < 700])
        if cut.is_empty:
            return False
        W = self.walls.difference(cut.difference(core))
        L = [g for g in (W.geoms if hasattr(W, "geoms") else [W]) if g.geom_type == "Polygon" and g.length > 900]
        if not L or sum(g.area for g in L) < 0.6 * self.walls.area:
            return False
        self.walls = MultiPolygon(L)
        k = prep(core)
        self.strips = [t for t in self.strips if k.contains(Point(*self._xy(t, (t["u0"] + t["u1"]) / 2))) or self.walls.distance(Point(*self._xy(t, (t["u0"] + t["u1"]) / 2))) < 1]
        self.columns = [c for c in self.columns if self.walls.distance(c) < 60]
        self.openings, self.rooms, self.outline = [], [], []
        return True

    # ------------------------------------------------------------ 벽 선 종류 찾기
    def _pairs(self, lines, allowed=None, limit=200000):
        """같은 방향 선들에서 벽 두께 간격의 짝 후보 [(t, i, j, u0, u1)]"""
        V = np.array([l[2] for l in lines])
        out = []
        n = len(lines)
        for i in range(n):
            if allowed is not None and lines[i][3] not in allowed:
                continue
            j = int(np.searchsorted(V, V[i] + TMIN - 1))
            while j < n and V[j] - V[i] <= TMAX:
                if allowed is None and lines[j][3] != lines[i][3] or allowed is not None and lines[j][3] not in allowed:
                    j += 1
                    continue
                a, b = max(lines[i][0], lines[j][0]), min(lines[i][1], lines[j][1])
                t = V[j] - V[i]
                if b - a > max(100, 0.55 * t):
                    out.append((t, i, j, a, b))
                    if len(out) > limit:
                        return out
                j += 1
        return out

    def _score_styles(self):
        info = defaultdict(lambda: {"L": 0.0, "P": 0.0, "T": defaultdict(float), "runs": 0.0, "bb": None, "n": 0})
        for (x0, y0, x1, y1), st, l in zip(self.S, self.Ssty, self.SL):
            f = info[int(st)]
            f["L"] += l
            f["n"] += 1
            b = f["bb"]
            f["bb"] = (min(x0, x1), min(y0, y1), max(x0, x1), max(y0, y1)) if b is None else (min(b[0], x0, x1), min(b[1], y0, y1), max(b[2], x0, x1), max(b[3], y0, y1))
        for th, lines in self.lines:
            near = {}
            for t, i, j, a, b in self._pairs(lines):
                for q, side in ((i, 1), (j, -1)):
                    k = (q, side)
                    if k not in near or t < near[k][0]:
                        near[k] = (t, a, b, j if side == 1 else i)
            for (q, side), (t, a, b, o) in near.items():
                st = lines[q][3]
                f = info[st]
                other = near.get((q, -side))
                w = (b - a)
                if other and abs(other[0] - t) < 0.06 * t + 3:
                    f["runs"] += w / 2                       # 같은 간격이 양쪽으로 반복 → 계단/해치/가구
                    continue
                if other and other[0] < t:
                    continue
                f["P"] += w
                f["T"][round(t / 10) * 10] += w
        ext = [f["bb"] for f in info.values() if f["bb"]]
        X = (min(b[0] for b in ext), min(b[1] for b in ext), max(b[2] for b in ext), max(b[3] for b in ext))
        area = max((X[2] - X[0]) * (X[3] - X[1]), 1.0)
        bestP = 1.0
        for st, f in info.items():
            r = min(1.0, f["P"] / max(f["L"], 1))
            tot = sum(f["T"].values()) or 1.0
            peak = sum(sorted(f["T"].values(), reverse=True)[:3]) / tot
            name = self.styles[st]["layer"]
            pr = 0.45 if POS.search(name) and not re.search(r"DOOR|WIN|창|문", name, re.I) else (-0.45 if NEG.search(name) else 0.0)
            if COL.search(name):
                pr = 0.05
            b = f["bb"]
            cover = min(1.0, (b[2] - b[0]) * (b[3] - b[1]) / area * 1.6)
            runs = f["runs"] / max(f["L"], 1)
            sc = 0.55 * r + 0.25 * peak * min(1, r * 2) + 0.2 * cover + pr - 0.8 * runs
            f.update(score=sc, r=r, peak=peak)
            ans = self.answers.get(self.key(st))
            if ans is True:
                f["score"] = 9
            elif ans is False:
                f["score"] = -9
            if f["score"] >= 0.52:
                bestP = max(bestP, f["P"])
        for st, f in info.items():
            if f["score"] > 8 or (f["score"] >= 0.52 and f["P"] >= max(0.06 * bestP, 1500)):
                self.wall_styles.add(st)
        if not self.wall_styles:                                # 확실한 선이 없으면 가장 그럴듯한 하나
            c = [(f["score"], f["P"], st) for st, f in info.items() if f["P"] > 3000 and f["score"] > 0.2]
            if c:
                self.wall_styles.add(max(c)[2])
                self.quality["wall_guess"] = True
        self.style_info = info

    def _pair_walls(self):
        ws = self.wall_styles
        if not ws:
            return
        hist = defaultdict(float)
        for st in ws:
            for t, w in self.style_info[st]["T"].items():
                hist[t] += w
        tot = sum(hist.values()) or 1.0
        self.thick = sorted(hist.items(), key=lambda x: -x[1])[:5]
        common = {t for t, w in hist.items() if w > 0.06 * tot}
        for ci, (th, lines) in enumerate(self.lines):
            cand = self._pairs(lines, ws)
            def pri(c):
                t, i, j, a, b = c
                k = round(t / 10) * 10
                return (0 if (k in common or k - 10 in common or k + 10 in common) else 1, 0 if b - a > 1.5 * t else 1, t)
            cand.sort(key=pri)
            used = defaultdict(list)
            for t, i, j, a, b in cand:
                for p0, p1 in _sub((a, b), used[i] + used[j]):
                    if p1 - p0 < max(90, 0.5 * t):
                        continue
                    used[i].append((p0, p1))
                    used[j].append((p0, p1))
                    # 모서리·T자 접합부 채움: 한쪽 선이 더 길게 뻗은 만큼(최대 650) 늘린다
                    e0, e1 = p0, p1
                    if p0 == a:
                        ext = a - min(lines[i][0], lines[j][0])
                        if 0 < ext <= 650:
                            e0 = a - ext
                    if p1 == b:
                        ext = max(lines[i][1], lines[j][1]) - b
                        if 0 < ext <= 650:
                            e1 = b + ext
                    self.strips.append({"c": ci, "th": th, "u0": e0, "u1": e1, "v": (lines[i][2] + lines[j][2]) / 2, "t": t, "a0": p0, "a1": p1, "sty": lines[i][3]})

    def _opening_styles(self):
        """벽과 벽 사이를 잇기만 하는 짧은 띠가 대부분인 선 종류 = 창·문 테두리(인방)선. 벽에서 뺀다."""
        if len(self.wall_styles) < 2:
            return
        main = max(self.wall_styles, key=lambda st: self.style_info[st]["P"])
        by = defaultdict(list)
        for s in self.strips:
            by[s["sty"]].append(s)
        base = by.get(main, [])
        drop = set()
        for st, L in by.items():
            if st == main or len(L) < 3:
                continue
            ok = 0
            for s in L:
                if not 400 < s["a1"] - s["a0"] < 5200:
                    continue
                ends = [False, False]
                for b in base:
                    if b["c"] == s["c"] and abs(b["v"] - s["v"]) < 70:
                        ends[0] |= abs(b["a1"] - s["a0"]) < 60
                        ends[1] |= abs(b["a0"] - s["a1"]) < 60
                ok += ends[0] or ends[1]
            if ok >= 0.6 * len(L):
                drop.add(st)
        # 본 벽과 거의 겹치기만 하는 선 종류(기초벽·마감선)는 새로 알려 주는 것이 없고 창·문 자리만 막는다
        if base:
            B = unary_union([self._poly(b, 120) for b in base])
            G = B.envelope
            for st, L in by.items():
                if st == main or st in drop:
                    continue
                tot = sum(s["a1"] - s["a0"] for s in L)
                cov = sum(LineString([self._xy(s, s["a0"]), self._xy(s, s["a1"])]).intersection(B).length for s in L)
                if tot > 4000 and cov > 0.6 * tot and G.area > 0:
                    drop.add(st)
        if drop:
            self.wall_styles -= drop
            self.opening_styles = drop
            self.strips = []
            self._pair_walls()

    def _poly(self, st, pad=0.0):
        c, s = math.cos(st["th"]), math.sin(st["th"])
        h = st["t"] / 2 + pad
        P = [(st["u0"] - pad, st["v"] - h), (st["u1"] + pad, st["v"] - h), (st["u1"] + pad, st["v"] + h), (st["u0"] - pad, st["v"] + h)]
        return Polygon([(u * c - v * s, u * s + v * c) for u, v in P])

    def _filled_walls(self):
        """벽을 채움(솔리드 해치)으로 그린 도면"""
        g = defaultdict(list)
        for p in self.s.prims:
            if p.k != "f" or (p.inst >= 0 and self.small.get(p.inst, False)) or len(p.pts) < 4:
                continue
            try:
                q = Polygon(p.pts).buffer(0)
            except Exception:
                continue
            if q.is_empty or q.area < 15000 or q.geom_type != "Polygon":
                continue
            if not q.buffer(-235).is_empty:                        # 벽보다 두꺼운 덩어리(방향 표시 삼각형 등)
                g[p.sty].append((q, 9999))
                continue
            half = q.area / max(q.length, 1)                      # ≈ 두께/2
            g[p.sty].append((q, half * 2))
        self.fills = []
        # 벽 선 종류로 그린 '닫힌 외곽선'이 가늘고 길면 그 모양 그대로 벽이다 (두꺼운 석조벽 포함)
        for p in self.s.prims:
            if p.k == "p" and p.sty in self.wall_styles and len(p.pts) >= 5 and not (p.inst >= 0 and self.small.get(p.inst, False)):
                try:
                    q = Polygon(p.pts).buffer(0)
                except Exception:
                    continue
                if q.geom_type == "Polygon" and q.area > 20000 and 60 <= 2 * q.area / q.length <= 900 and q.buffer(-520).is_empty and q.length > 1000:
                    self.fills.append(q)
                    self._strip_from_rect(q, p.sty)
        for st, L in g.items():
            ok = [(q, t) for q, t in L if 45 <= t <= 460 and q.length / 2 > 1.6 * t]
            name = self.styles[st]["layer"]
            if (sum(q.length for q, _ in ok) > 12000 and len(ok) >= 0.5 * len(L) and not NEG.search(name)) or (POS.search(name) and ok):
                self.fills += [q for q, _ in ok]
                for q, _ in ok:
                    self._strip_from_rect(q, st)

    def _strip_from_rect(self, q, sty):
        """가느다란 사각형 벽 조각 → 띠(개구부 판정에 쓰임)"""
        r = q.minimum_rotated_rectangle
        if r.geom_type != "Polygon" or q.area < 0.96 * r.area:
            return
        P = list(r.exterior.coords)
        e = [(math.dist(P[i], P[i + 1]), i) for i in range(2)]
        L, i = max(e)
        t = min(e)[0]
        if not TMIN <= t <= TMAX or L < 1.1 * t:
            return
        a = math.atan2(P[i + 1][1] - P[i][1], P[i + 1][0] - P[i][0]) % math.pi
        for ci, (th, _) in enumerate(self.lines):
            if abs(math.sin(a - th)) < 0.02:
                c, s = math.cos(th), math.sin(th)
                us = [x * c + y * s for x, y in P]
                vs = [-x * s + y * c for x, y in P]
                v = (min(vs) + max(vs)) / 2
                for o in self.strips:
                    if o["c"] == ci and abs(o["v"] - v) < 30 and o["u0"] - 30 <= min(us) and o["u1"] + 30 >= max(us):
                        return
                self.strips.append({"c": ci, "th": th, "u0": min(us), "u1": max(us), "v": v, "t": t, "a0": min(us), "a1": max(us), "sty": sty})
                return

    # ------------------------------------------------------------ 기둥
    def _columns(self):
        cand = []
        for p in self.s.prims:
            if p.k in ("p", "f") and 4 <= len(p.pts) <= 6:
                q = p.pts
                e = np.hypot(*(np.diff(q, axis=0).T))
                e = e[e > 5]
                if len(e) != 4 or abs(e[0] - e[2]) > 0.03 * e[0] + 3 or abs(e[1] - e[3]) > 0.03 * e[1] + 3:
                    continue
                w, h = sorted((e[0], e[1]))
                if not (200 <= w <= 1600 and h <= 1800 and h / w < 3.2):
                    continue
                d1, d2 = math.dist(q[0], q[2]), math.dist(q[1], q[3])
                if abs(d1 - d2) > 0.03 * d1:
                    continue
                cand.append((p, w, h, Polygon(q[:4])))
            elif p.k in ("c",) and 120 <= p.r <= 700:
                cand.append((p, 2 * p.r, 2 * p.r, Point(p.c).buffer(p.r, 24)))
        groups = defaultdict(list)
        for p, w, h, poly in cand:
            groups[(p.sty, p.k == "c", round(w / 20), round(h / 20))].append((p, poly))
        texts = [(t.x, t.y) for t in self.s.texts]
        TX = np.array(texts) if texts else np.zeros((0, 2))
        for (st, circ, _, _), L in groups.items():
            name = self.styles[st]["layer"]
            named = bool(COL.search(name))
            if NEG.search(name) and not named:
                continue
            if circ and not named:
                continue
            fills = sum(1 for p, _ in L if p.k == "f")
            if named or (len(L) >= 4 and (fills >= 0.5 * len(L) or st in self.wall_styles)):
                for p, poly in L:
                    if circ and len(TX) and (np.hypot(TX[:, 0] - p.c[0], TX[:, 1] - p.c[1]) < p.r * 0.7).any():
                        continue                                        # 글자가 든 원 = 축 번호
                    self.columns.append(poly)
        for i, ins in self.s.insts.items():
            if COL.search(ins.name) and not re.search(r"COLD|COLL", ins.name, re.I):
                b = ins.bb
                w, h = b[2] - b[0], b[3] - b[1]
                if 200 <= min(w, h) and max(w, h) <= 1800:
                    self.columns.append(box(*b))
        # 겹친 후보 정리
        uniq = []
        for q in sorted(self.columns, key=lambda q: -q.area):
            if not any(u.contains(q.centroid) for u in uniq):
                uniq.append(q)
        self.columns = uniq

    def _union(self):
        polys = [self._poly(s, 1.0) for s in self.strips] + getattr(self, "fills", [])
        if not polys:
            return
        U = unary_union(polys)
        U = U.buffer(18, join_style=2).buffer(-18, join_style=2)
        keep = []
        geoms = list(U.geoms) if U.geom_type == "MultiPolygon" else [U]
        cols = unary_union(self.columns) if self.columns else None
        for g in geoms:
            per = g.length / 2
            if per < 900 and not (cols is not None and g.distance(cols) < 60):
                continue
            keep.append(g)
        self.walls = MultiPolygon([g for g in keep if g.geom_type == "Polygon"])
        # 본체와 멀리 떨어진 잡음 제거
        if len(self.walls.geoms) > 1:
            big = max(self.walls.geoms, key=lambda g: g.length)
            X = big.envelope
            cur = unary_union([g for g in self.walls.geoms if g.length > 0.15 * big.length]).envelope.buffer(6000)
            self.walls = MultiPolygon([g for g in self.walls.geoms if g.intersects(cur)])
        self.strips = [s for s in self.strips if self.walls.distance(Point(*self._xy(s, (s["u0"] + s["u1"]) / 2))) < 1]

    @staticmethod
    def _xy(st, u, dv=0.0):
        c, s = math.cos(st["th"]), math.sin(st["th"])
        v = st["v"] + dv
        return (u * c - v * s, u * s + v * c)

    # ------------------------------------------------------------ 문·창
    def _arcs(self):
        out = []
        for i, p in enumerate(self.s.prims):
            if p.k in ("a", "x") and p.c:
                c, r, pts = p.c, p.r, p.pts
            elif p.k == "l" and 6 <= len(p.pts) <= 80 and 500 < p.size < 1700:
                f = fit_circle(p.pts)
                if f is None:
                    continue
                c, r = f
                pts = p.pts
            else:
                continue
            if not 480 <= r <= 1700:
                continue
            a0 = math.atan2(pts[0][1] - c[1], pts[0][0] - c[0])
            a1 = math.atan2(pts[-1][1] - c[1], pts[-1][0] - c[0])
            sw = abs((math.degrees(a1 - a0) + 180) % 360 - 180)
            if 55 <= sw <= 125:
                out.append({"c": (float(c[0]), float(c[1])), "r": float(r), "e": [tuple(map(float, pts[0])), tuple(map(float, pts[-1]))], "i": i})
        return out

    def _host(self, p, q, tol=260):
        """두 점을 잇는 선과 같은 방향이고 가까운 벽 띠"""
        th = math.atan2(q[1] - p[1], q[0] - p[0])
        mid = ((p[0] + q[0]) / 2, (p[1] + q[1]) / 2)
        L = math.dist(p, q)
        best = None
        for s in self.strips:
            if abs(math.sin(s["th"] - th)) > 0.09:
                continue
            c, sn = math.cos(s["th"]), math.sin(s["th"])
            u, v = mid[0] * c + mid[1] * sn, -mid[0] * sn + mid[1] * c
            dv = abs(v - s["v"])
            if dv > s["t"] / 2 + tol:
                continue
            du = max(0.0, s["u0"] - u, u - s["u1"]) - L / 2
            if du > 1500:
                continue
            sc = dv + max(0, du) * 0.3
            if best is None or sc < best[0]:
                best = (sc, s)
        return best[1] if best else None

    def _add_opening(self, kind, p, q, src, host=None, cut=False, **kw):
        host = host or self._host(p, q)
        if host is None:
            return None
        c, sn = math.cos(host["th"]), math.sin(host["th"])
        u = sorted((p[0] * c + p[1] * sn, q[0] * c + q[1] * sn))
        # 벽 끝선에 맞춘다
        for s in self.strips:
            if s["c"] == host["c"] and abs(s["v"] - host["v"]) < 60:
                for e in (s["u0"], s["u1"]):
                    for k in (0, 1):
                        if abs(u[k] - e) < 130 and (k == 0 and e == s["u1"] or k == 1 and e == s["u0"]):
                            u[k] = e
        if u[1] - u[0] < 350:
            return None
        o = {"kind": kind, "p1": self._xy(host, u[0]), "p2": self._xy(host, u[1]), "w": u[1] - u[0], "t": host["t"], "th": host["th"], "src": src, **kw}
        # 이미 같은 자리에 있으면 무시
        m = ((o["p1"][0] + o["p2"][0]) / 2, (o["p1"][1] + o["p2"][1]) / 2)
        for e in self.openings:
            em = ((e["p1"][0] + e["p2"][0]) / 2, (e["p1"][1] + e["p2"][1]) / 2)
            if math.dist(m, em) < 0.45 * (o["w"] + e["w"]) / 2 + 100 and abs(math.sin(e["th"] - o["th"])) < 0.2:
                return None
        o["poly"] = Polygon([self._xy(host, u[0], -host["t"] / 2), self._xy(host, u[1], -host["t"] / 2), self._xy(host, u[1], host["t"] / 2), self._xy(host, u[0], host["t"] / 2)])
        if o["poly"].intersection(self.walls).area > 0.35 * o["poly"].area:
            if not cut:                                                        # 벽 속 → 개구부가 아님
                return None
            W = self.walls.difference(o["poly"].buffer(4, join_style=2))       # 문 위 인방선이 벽으로 읽힌 경우: 여닫이 호가 확실한 근거
            self.walls = MultiPolygon([g for g in (W.geoms if W.geom_type == "MultiPolygon" else [W]) if g.area > 3000])
        self.openings.append(o)
        return o

    def _doors_from_arcs(self):
        if self.walls.is_empty:
            return
        arcs = self._arcs()
        used = set()
        W = prep(self.walls.buffer(170))
        near = lambda p: W.contains(Point(p))  # noqa: E731
        # 양개문: 두 호의 끝이 만난다
        for i, a in enumerate(arcs):
            if i in used:
                continue
            for j in range(i + 1, len(arcs)):
                b = arcs[j]
                if j in used or abs(a["r"] - b["r"]) > 0.6 * max(a["r"], b["r"]):
                    continue
                hit = [(ea, eb) for ea in a["e"] for eb in b["e"] if math.dist(ea, eb) < 170]
                if hit and near(a["c"]) and near(b["c"]) and abs(math.dist(a["c"], b["c"]) - a["r"] - b["r"]) < 300:
                    sa = [e for e in a["e"] if e != hit[0][0]]
                    o = self._add_opening("door", a["c"], b["c"], "문 여닫이 호 2개", cut=True, double=True, hinge=[a["c"], b["c"]], open=[sa[0] if sa else a["c"], [e for e in b["e"] if e != hit[0][1]][0]])
                    if o:
                        used |= {i, j}
                        break
        for i, a in enumerate(arcs):
            if i in used or not near(a["c"]):
                continue
            opts = []
            for k in (0, 1):
                e, o = a["e"][k], a["e"][1 - k]
                h = self._host(a["c"], e)
                if h is None:
                    continue
                c, sn = math.cos(h["th"]), math.sin(h["th"])
                off = abs(-a["c"][0] * sn + a["c"][1] * c - h["v"])
                mid = Point((a["c"][0] + e[0]) / 2, (a["c"][1] + e[1]) / 2)
                opts.append((0 if near(e) else 1, off - 0.1 * self.walls.distance(mid), k, h))
            if not opts:
                continue
            _, _, k, h = min(opts, key=lambda t: t[:2])
            o = self._add_opening("door", a["c"], a["e"][k], "문 여닫이 호", host=h, cut=True, double=False, hinge=[a["c"]], open=[a["e"][1 - k]])
            if o:
                used.add(i)

    def _gaps(self):
        """벽이 끊긴 구간을 창/문/개구부로 판정"""
        if self.walls.is_empty:
            return
        done = [o["poly"].buffer(60) for o in self.openings]
        # 개구부 판정에 쓸 나머지 선
        O = []
        for p in self.s.prims:
            if p.k in ("l", "p") and p.sty not in self.wall_styles or p.k in ("l", "p") and p.inst >= 0 and self.small.get(p.inst):
                a, b = p.pts[:-1], p.pts[1:]
                for j in range(len(a)):
                    O.append((a[j, 0], a[j, 1], b[j, 0], b[j, 1]))
        O = np.array(O) if O else np.zeros((0, 4))
        tree = STRtree(list(self.walls.geoms))
        groups = defaultdict(list)
        for s in self.strips:
            groups[(s["c"], round(s["v"] / 50))].append(s)
        cands = []
        seen = set()
        for (c, k), L in groups.items():
            L = L + [s for s in groups.get((c, k + 1), []) if True]
            ref = L[0]
            L = sorted([s for s in L if abs(s["v"] - ref["v"]) < 60], key=lambda s: s["u0"])
            end = None
            for s in L:
                if end is not None and 420 < s["u0"] - end["u1"] < 9000:
                    key = (c, round(end["u1"]), round(s["u0"]))
                    if key not in seen:
                        seen.add(key)
                        cands.append((end if end["t"] >= s["t"] else s, end["u1"], s["u0"]))
                if end is None or s["u1"] > end["u1"]:
                    end = s
        # 벽 끝 → 직각 벽까지
        for s in self.strips:
            for sg, u in ((1, s["u1"]), (-1, s["u0"])):
                a = self._xy(s, u + sg * 30)
                if self.walls.distance(Point(a)) < 5:
                    continue
                ray = LineString([a, self._xy(s, u + sg * 3200)])
                hit = None
                for gi in tree.query(ray):
                    x = self.walls.geoms[gi].intersection(ray)
                    if not x.is_empty:
                        d = Point(a).distance(x) + 30
                        hit = d if hit is None else min(hit, d)
                if hit and 420 < hit < 3200:
                    cands.append((s, u if sg > 0 else u - hit, u + hit if sg > 0 else u))
        for host, u0, u1 in sorted(cands, key=lambda c: c[2] - c[1]):
            g = u1 - u0
            c, sn = math.cos(host["th"]), math.sin(host["th"])
            mid = self._xy(host, (u0 + u1) / 2)
            if any(d.contains(Point(mid)) for d in done):
                continue
            t = host["t"]
            bandp = Polygon([self._xy(host, u0 + 5, -t / 2), self._xy(host, u1 - 5, -t / 2), self._xy(host, u1 - 5, t / 2), self._xy(host, u0 + 5, t / 2)])
            if bandp.intersection(self.walls).area > 0.2 * bandp.area:
                continue
            kind, src, extra = None, "", {}
            if len(O):
                U = np.column_stack([O[:, 0] * c + O[:, 1] * sn, O[:, 2] * c + O[:, 3] * sn])
                V = np.column_stack([-O[:, 0] * sn + O[:, 1] * c, -O[:, 2] * sn + O[:, 3] * c]) - host["v"]
                lo, hi = U.min(1), U.max(1)
                par = (np.abs(V[:, 0] - V[:, 1]) < 12) & (np.abs(V[:, 0]) < t / 2 + 90)
                cov = np.minimum(hi, u1) - np.maximum(lo, u0)
                vs = defaultdict(float)
                for i in np.nonzero(par & (cov > 60) & (hi - lo < g * 1.35 + 250))[0]:
                    vs[round(V[i, 0] / 12)] += cov[i]
                full = [k for k, w in vs.items() if w > 0.72 * g]
                half = [k for k, w in vs.items() if w > 0.35 * g]
                ln = np.hypot(U[:, 1] - U[:, 0], V[:, 1] - V[:, 0])
                sl = (np.abs(V[:, 0] - V[:, 1]) > 150) & (ln > 0.38 * g) & (ln < 1.2 * g)
                atj = np.zeros(len(O), bool)
                for uu, vv in ((U[:, 0], V[:, 0]), (U[:, 1], V[:, 1])):
                    atj |= ((np.abs(uu - u0) < 130) | (np.abs(uu - u1) < 130)) & (np.abs(vv) < t / 2 + 100)
                inside = (lo > u0 - 150) & (hi < u1 + 150)
                leaf = np.nonzero(sl & atj & inside & (ln > 0.62 * g))[0]
                if not len(leaf):
                    half2 = np.nonzero(sl & atj & inside & (ln > 0.36 * g) & (ln < 0.66 * g))[0]
                    leaf = half2 if len(half2) >= 2 else leaf
                tag = self._tag(mid, 1400)
                if len(leaf) and g < 3200:
                    kind, src = "door", "문짝 선"
                    i = leaf[0]
                    ends = [((U[i, 0], V[i, 0]), (U[i, 1], V[i, 1])), ((U[i, 1], V[i, 1]), (U[i, 0], V[i, 0]))]
                    hg, op = min(ends, key=lambda e: abs(e[0][1]))
                    extra = {"hinge": [self._xy(host, hg[0], hg[1])], "open": [self._xy(host, op[0], op[1])], "double": len(leaf) >= 2 and g > 1300}
                elif tag == "door":
                    kind, src = "door", "문 기호"
                elif len(full) >= 2 or (len(full) >= 1 and len(half) >= 3) or tag == "window":
                    kind, src = "window", f"창 평행선 {len(full)}줄" if full else "창 기호"
                elif len(half) >= 2:
                    kind, src = "window", "미서기 창/문 선"
            if kind is None and g <= 2600:
                kind, src = "opening", "벽 끊김"
            if kind:
                o = self._add_opening(kind, self._xy(host, u0), self._xy(host, u1), src, host=host, **extra)
                if o:
                    done.append(o["poly"].buffer(60))

    def _tag(self, p, r):
        best = None
        for t in self.s.texts:
            d = math.dist(p, (t.x, t.y))
            if d < r and (best is None or d < best[0]):
                st = t.s.strip().upper()
                if re.match(r"^\d*\s*(F?SD|SSD|WD|AD|PD|FD|HD|SHD?|AUTO)\s*[-_.]?\s*\d*$", st) or re.search(r"DOOR", st):
                    best = (d, "door")
                elif re.match(r"^\d*\s*(AW|PW|CW|SW|WW|PVW|ALW)\s*[-_.]?\s*\d+$", st):
                    best = (d, "window")
        return best[1] if best else None

    # ------------------------------------------------------------ 계단·축선
    def _stairs(self):
        for th, lines in self.lines:
            by = defaultdict(list)
            for l in lines:
                L = l[1] - l[0]
                if 700 <= L <= 3600 and l[3] not in self.wall_styles or 700 <= L <= 2200:
                    by[(round(l[0] / 60), round(l[1] / 60))].append(l)
            for L in by.values():
                vs = sorted({round(l[2]) for l in L})
                run = [vs[0]]
                for a, b in zip(vs, vs[1:] + [1e12]):
                    d = b - a
                    if 210 <= d <= 360 and (len(run) < 2 or abs(d - (run[1] - run[0])) < 14):
                        run.append(b)
                        continue
                    if len(run) >= 6:
                        u0, u1 = L[0][0], L[0][1]
                        s = {"th": th, "u0": u0, "u1": u1, "v0": run[0], "v1": run[-1], "n": len(run), "tread": (run[-1] - run[0]) / (len(run) - 1)}
                        c, sn = math.cos(th), math.sin(th)
                        s["poly"] = [(u * c - v * sn, u * sn + v * c) for u, v in ((u0, run[0]), (u1, run[0]), (u1, run[-1]), (u0, run[-1]))]
                        self.stairs.append(s)
                    run = [b]
        T = [(t, t.s.strip().upper()) for t in self.s.texts]
        for t, st in T:
            if re.search(r"ELEV|E/V|\bEV\b|EL[-.]?\d|승강기|엘리베이터|LIFT", st) and len(st) < 20:
                self.elevs.append({"p": (t.x, t.y), "s": t.s.strip()})

    def _grid(self):
        cs = [p for p in self.s.prims if p.k == "c" and 150 <= p.r <= 1500]
        if not cs or not self.s.texts:
            return
        T = np.array([(t.x, t.y) for t in self.s.texts])
        seen = {}
        for p in cs:
            i = int(np.argmin(np.hypot(T[:, 0] - p.c[0], T[:, 1] - p.c[1])))
            t = self.s.texts[i]
            st = t.s.strip().upper()
            if math.dist((t.x, t.y), p.c) < 0.6 * p.r and re.match(r"^(?:[XY]\s*-?\s*\d{1,2}[A-Z']?|[A-Z]\d?|\d{1,2}(?:/\d)?|\\U\+\w+)$", st):
                seen.setdefault(st, []).append((p.c[0], p.c[1], p.r))
        self.grids = [{"n": k, "x": x, "y": y, "r": r} for k, L in seen.items() for x, y, r in L]

    # ------------------------------------------------------------ 실·바닥
    def _rooms(self):
        if self.walls.is_empty:
            return
        solid = [self.walls.buffer(6)] + [o["poly"].buffer(8) for o in self.openings] + self.columns
        U = unary_union(solid)
        best = None
        for pad in (0, 60, 140, 260):                     # 조금씩 벌어진 틈을 메워 가며 닫힌 공간을 찾는다
            B = U if pad == 0 else U.buffer(pad, join_style=2).buffer(-pad, join_style=2)
            env = B.envelope.buffer(500)
            free = env.difference(B)
            parts = list(free.geoms) if free.geom_type == "MultiPolygon" else [free]
            rooms = [g for g in parts if g.area > 0.7e6 and not g.touches(env.boundary) and not g.intersects(env.boundary)]
            area = sum(g.area for g in rooms)
            if best is None or area > 1.12 * best[0]:
                best = (area, rooms, B, pad)
        area, rooms, B, pad = best
        self._B = B
        filled = unary_union([Polygon(g.exterior) for g in (B.geoms if B.geom_type == "MultiPolygon" else [B])] + rooms)
        parts = sorted(filled.geoms if filled.geom_type == "MultiPolygon" else [filled], key=lambda g: -g.area)
        if parts and parts[0].area < 0.35 * filled.envelope.area:      # 외곽이 열린 도면 → 벽을 감싸는 외곽선
            hull = self.walls.buffer(1500, join_style=2).buffer(-1500, join_style=2)
            hp = sorted(hull.geoms if hull.geom_type == "MultiPolygon" else [hull], key=lambda g: -g.area)
            parts = [Polygon(hp[0].exterior)] + parts
            self.quality["outline_open"] = True
        self.outline = [Polygon(p.exterior).simplify(5) for p in parts if p.area > max(2e6, 0.04 * parts[0].area)]
        ext = unary_union([p.exterior for p in self.outline]).buffer(350) if self.outline else None
        for o in self.openings:
            o["ext"] = bool(ext is not None and ext.contains(o["poly"].centroid))
            if o["ext"] and o["kind"] == "opening" and o["w"] <= 2600:       # 바깥벽이 끊겼는데 문 표시가 없으면 창으로 본다(추정)
                o["kind"], o["src"], o["guess"] = "window", "바깥벽 끊김(창 추정)", True
        names = [t for t in self.s.texts if 2 <= len(t.s.strip()) <= 24]
        for g in sorted(rooms, key=lambda g: -g.area):
            pg = prep(g)
            lab = [t for t in names if pg.contains(Point(t.x, t.y))]
            nm = room_name(lab)
            self.rooms.append({"poly": g.simplify(4), "area": g.area / 1e6, "name": (fix_room(nm[0]) if self.s.raw.kind == "image" else nm[0]) if nm else None, "at": nm[1] if nm else None})
        self.quality.update(rooms=len(rooms), pad=pad, closed=round(area / max(sum(p.area for p in self.outline), 1.0), 2) if self.outline else 0)


ROOM_KO = re.compile(r"(실|홀|복도|계단|로비|화장실|창고|주방|식당|현관|발코니|테라스|욕실|거실|침실|방|EPS|TPS|PS|PIT|MDF|IDF|샤워|탈의|라운지|대기|세면|전실|린넨|숙직|휴게|통로|차고|주차|옥상|다용도|드레스|안방|서고|관|매장|코너|데스크)\s*\d*[A-Z]?$")
ROOM_EN = re.compile(r"ROOM|BED|BATH|KITCHEN|HALL|LOBBY|OFFICE|TOILET|TOIL|W\.?I\.?C|CLO|ENTRY|DINING|GARAGE|UTIL|PANTRY|DECK|PORCH|CORRIDOR|STOR|LIVING|STAIR|ELEC|MECH|SERVER|LOUNGE|WASH|FOYER|CLOSET|LAUNDRY|STUDY|MEETING|CONFERENCE", re.I)
ROOM_NOT = re.compile(r"\d\s*[Xx×]\s*\d|㎡|M2|m²|CH\s*[:=]|FL|LED|HFIX|SQ|SCALE|참조|C\)|\d+C\b|MIN\.|ACCESS|DOOR|콘센트|스위치|LP-|TYPE|W\b.*H\b", re.I)


ROOM_LIST = "복도 계단실 화장실 화장실(남) 화장실(여) 전기실 통신실 기계실 방재실 회의실 대회의실 소회의실 사무실 소장실 교육장 휴게실 탕비실 문서고 창고 로비 EPS TPS 서버실 숙직실 당직실 경비실 관리실 상담실 강의실 교실 식당 주방 샤워실 탈의실 세탁실 보일러실 발전기실 펌프실 공조실 물품고 자료실 접견실 대기실 응접실 거실 안방 침실 욕실 현관 발코니 다용도실 드레스룸 주차장 전실 홀 승강기홀 임원실 대표이사실 연구실 실험실 작업실 정비실 수위실".split()


def fix_room(n):
    """스캔에서 읽은 방 이름의 띄어쓰기와 한 글자 오독을 흔한 방 이름으로 바로잡는다"""
    k = re.sub(r"\s+", "", n)
    m = re.match(r"^(.*?)([-#]?\d{1,2})?$", k)
    a, b = m[1], m[2] or ""
    if a in ("화장실남", "화장실여"):
        return f"화장실({a[-1]})"
    a = "EPS" if a == "GPS" else a
    if a in ROOM_LIST or len(a) < 2:
        return a + (("-" + b.lstrip("-#")) if b else "")
    c = [q for q in ROOM_LIST if len(q) == len(a) and sum(x != y for x, y in zip(q, a)) == 1 and (len(a) > 2 or q == "복도")]
    return (c[0] if len(c) == 1 else a) + (("-" + b.lstrip("-#")) if b else "")


def room_name(texts):
    best = None
    for t in texts:
        s = re.sub(r"\s+", " ", t.s.strip())
        k = re.sub(r"\((남|여|남자|여자|[^)]{1,6})\)$|[-#.]?\d{1,3}$", "", s.replace(" ", ""))
        if ROOM_NOT.search(s) or not re.search(r"[가-힣A-Za-z]", s):
            continue
        sc = 0
        if ROOM_KO.search(k) and len(k) <= 14:
            sc = 3
        elif ROOM_EN.search(s):
            sc = 2.5
        elif re.fullmatch(r"[가-힣]{2,8}\d?", k):
            sc = 1
        if sc:
            sc += min(1.0, t.h / 400)
            if best is None or sc > best[0]:
                best = (sc, s, (t.x, t.y), t)
    if not best:
        return None
    # 두 줄로 나뉜 이름 (MASTER / BEDROOM)
    t0 = best[3]
    parts = [t0]
    for t in texts:
        if t is not t0 and abs(t.h - t0.h) < 0.1 * t0.h and abs(t.x - t0.x) < 2.5 * t0.h and 0.8 * t0.h < abs(t.y - t0.y) < 2.4 * t0.h and re.fullmatch(r"[A-Za-z가-힣 .]+", t.s.strip()) and not ROOM_NOT.search(t.s):
            parts.append(t)
    parts.sort(key=lambda t: -t.y)
    return " ".join(p.s.strip() for p in parts[:3]), best[2]


def fit_circle(P):
    P = np.asarray(P, float)
    c0 = P.mean(0)
    Q = P - c0
    A = np.column_stack([2 * Q, np.ones(len(Q))])
    b = (Q ** 2).sum(1)
    try:
        x, *_ = np.linalg.lstsq(A, b, rcond=None)
    except Exception:
        return None
    r2 = x[2] + x[0] ** 2 + x[1] ** 2
    if r2 <= 0:
        return None
    r = math.sqrt(r2)
    e = np.abs(np.hypot(Q[:, 0] - x[0], Q[:, 1] - x[1]) - r)
    if e.max() > 0.02 * r + 2:
        return None
    return (x[0] + c0[0], x[1] + c0[1]), r


def straight_only(poly: Polygon):
    return [list(poly.exterior.coords)] + [list(r.coords) for r in poly.interiors]


__all__ = ["Arch", "fit_circle", "straight_only", "affinity"]
