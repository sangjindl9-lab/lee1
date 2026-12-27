"""분석이 끝난 모델 위에서 기구를 새로 놓거나 옮길 때: 가까운 벽면, 벽까지 거리, 속한 실."""
from __future__ import annotations

import math

from shapely.geometry import LineString, Point, Polygon
from shapely.ops import unary_union

R1 = lambda v: round(float(v), 1)  # noqa: E731


class FloorGeo:
    def __init__(self, fl):
        self.f = fl
        G = [Polygon(g[0], g[1:]) for g in fl["walls"] if len(g[0]) > 3]
        self.wall = unary_union([g if g.is_valid else g.buffer(0) for g in G]) if G else Polygon()
        self.edges = []
        for g in fl["walls"]:
            for r in g:
                for a, b in zip(r, r[1:]):
                    L = math.dist(a, b)
                    if L >= 240:
                        n = ((b[1] - a[1]) / L, -(b[0] - a[0]) / L)
                        m = ((a[0] + b[0]) / 2 + n[0] * 4, (a[1] + b[1]) / 2 + n[1] * 4)
                        if self.wall.contains(Point(m)):
                            n = (-n[0], -n[1])
                        self.edges.append((a, b, L, n))
        for o in fl["openings"]:                                   # 창 아래 벽
            if o["kind"] == "window" and o["w"] > 240:
                a, b = o["p1"], o["p2"]
                L = math.dist(a, b) or 1
                n = ((b[1] - a[1]) / L, -(b[0] - a[0]) / L)
                for s in (1, -1):
                    k = s * o["t"] / 2
                    self.edges.append(([a[0] + n[0] * k, a[1] + n[1] * k], [b[0] + n[0] * k, b[1] + n[1] * k], L, (n[0] * s, n[1] * s)))
        self.rooms = [(r, Polygon(r["poly"], [h for h in r.get("holes") or [] if len(h) > 3])) for r in fl["rooms"] if len(r["poly"]) > 3]

    def snap(self, x, y, lim=2500):
        best = None
        for a, b, L, n in self.edges:
            t = ((b[0] - a[0]) / L, (b[1] - a[1]) / L)
            u = min(max((x - a[0]) * t[0] + (y - a[1]) * t[1], 0), L)
            p = (a[0] + t[0] * u, a[1] + t[1] * u)
            d = math.dist(p, (x, y))
            side = (x - p[0]) * n[0] + (y - p[1]) * n[1]
            c = d + (0 if side >= -5 else 150)                    # 사람이 누른 쪽의 벽면을 우선
            if d <= lim and (best is None or c < best[0] - 1e-6):
                best = (c, p, n, d, (a, b, L))
        return best and {"p": best[1], "n": best[2], "gap": best[3], "edge": best[4]}

    def ray(self, p, d, far=40000):
        if self.wall.is_empty:
            return None
        x = LineString([p, (p[0] + d[0] * far, p[1] + d[1] * far)]).intersection(self.wall)
        return None if x.is_empty else Point(p).distance(x)

    def dims(self, P, n=None):
        out = {}
        if n:
            o = (P[0] + n[0] * 45, P[1] + n[1] * 45)
            K = (("left", (n[1], -n[0])), ("right", (-n[1], n[0])))
        else:
            o = P
            K = (("right", (1, 0)), ("up", (0, 1)), ("left", (-1, 0)), ("down", (0, -1)))
        for k, d in K:
            v = self.ray(o, d)
            if v is not None:
                out[k] = {"mm": R1(v), "to": [R1(P[0] + d[0] * v), R1(P[1] + d[1] * v)]}
        if n:
            best = None
            for q in self.f["openings"]:
                if q["kind"] != "door":
                    continue
                m = ((q["p1"][0] + q["p2"][0]) / 2, (q["p1"][1] + q["p2"][1]) / 2)
                r = K[1][1]
                t = (q["p2"][0] - q["p1"][0], q["p2"][1] - q["p1"][1])
                if abs(t[0] * r[0] + t[1] * r[1]) < 0.97 * math.hypot(*t) or abs((m[0] - P[0]) * n[0] + (m[1] - P[1]) * n[1]) > q["t"] / 2 + 140:
                    continue
                for e in (q["p1"], q["p2"]):
                    u = (e[0] - P[0]) * r[0] + (e[1] - P[1]) * r[1]
                    if best is None or abs(u) < abs(best):
                        best, src = u, q["src"]
            if best is not None and abs(best) < 6000 and abs(best) <= out.get("right" if best > 0 else "left", {}).get("mm", 1e9) + 30:
                r = K[1][1]
                out["door"] = {"mm": R1(abs(best)), "to": [R1(P[0] + r[0] * best), R1(P[1] + r[1] * best)], "side": "right" if best > 0 else "left", "src": src}
        return out

    def room(self, x, y):
        pt = Point(x, y)
        return next((r for r, p in self.rooms if p.contains(pt)), None) or next((r for r, p in self.rooms if p.distance(pt) < 120), None)

    def axis(self, x, y):
        g = {}
        for k, c in (("x", x), ("y", y)):
            if self.f["grid"][k]:
                n, v = min(self.f["grid"][k].items(), key=lambda q: abs(q[1] - c))
                g[k] = {"n": n, "mm": R1(c - v)}
        return g

    def place(self, x, y, mount, lim=2500):
        """→ 위치에 딸린 값 묶음(x, y, n, dims, room, roomName, axis)"""
        s = self.snap(x, y, lim) if mount in ("wall", "floorstand", "door") else None
        if s:
            (x, y), n = s["p"], s["n"]
        else:
            n = None
        r = self.room(x + (n[0] * 60 if n else 0), y + (n[1] * 60 if n else 0))
        return {"x": R1(x), "y": R1(y), "n": [round(n[0], 4), round(n[1], 4)] if n else None, "dims": self.dims((x, y), n), "room": r and r["id"], "roomName": r and r["name"], "axis": self.axis(x, y)}

    def spread(self, room, k, wall):
        """실 안에 k개를 고르게 나눈 자리 (임시 위치)"""
        P = next((p for r, p in self.rooms if r is room or r["id"] == room["id"]), None)
        if P is None:
            return []
        if not wall:
            x0, y0, x1, y1 = P.bounds
            W, H = x1 - x0, y1 - y0
            c = max(1, round(math.sqrt(k * W / max(H, 1))))
            r = math.ceil(k / c)
            out = []
            for j in range(r):
                m = min(c, k - j * c)
                for i in range(m):
                    out.append((x0 + W * (i + 0.5) / m, y0 + H * (j + 0.5) / r))
            q = P.representative_point()
            return [p if P.contains(Point(p)) else (q.x, q.y) for p in out]
        E = []
        for a, b, L, n in self.edges:                             # 문을 피해 실을 향한 벽면
            m = Point((a[0] + b[0]) / 2 + n[0] * 80, (a[1] + b[1]) / 2 + n[1] * 80)
            if L > 700 and P.contains(m):
                E.append((L, a, b))
        E.sort(key=lambda e: -e[0])
        out = []
        cnt = [0] * len(E)
        for _ in range(k):
            if not E:
                break
            i = max(range(len(E)), key=lambda i: E[i][0] / (cnt[i] + 1))
            cnt[i] += 1
        for (L, a, b), c in zip(E, cnt):
            for i in range(c):
                u = (i + 1) / (c + 1)
                out.append((a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u))
        return out
