"""회로·배선 해석: 배선 찾기 → 접속(교차와 구분) → 회로번호 → 스위치 제어 그룹 → 분전반 결선도 대조"""
from __future__ import annotations

import math
import re
from collections import Counter, defaultdict

import numpy as np

from . import kb
from .symbols import _tables, read_table

LETTER = re.compile(r"^[a-zㄱ-ㅎ가나다라마바사아자차카타파하](?:\s*[,.·/]\s*[a-zㄱ-ㅎ가나다라마바사아자차카타파하])*$")


def _pt_seg(p, a, b):
    ax, ay = b[0] - a[0], b[1] - a[1]
    L = ax * ax + ay * ay
    t = 0 if L == 0 else max(0, min(1, ((p[0] - a[0]) * ax + (p[1] - a[1]) * ay) / L))
    q = (a[0] + ax * t, a[1] + ay * t)
    return math.dist(p, q), t, q


def _pt_line(p, P):
    return min((_pt_seg(p, P[i], P[i + 1])[0] for i in range(len(P) - 1)), default=1e9)


class Wiring:
    def __init__(self, sheet, arch, hits, legend_lines):
        self.s, self.a, self.H = sheet, arch, hits
        self.lines = legend_lines
        self.wires, self.comps = [], []

    def _touch(self, p):
        best = None
        for i, h in enumerate(self.H):
            if h.get("bb"):
                b = h["bb"]
                d = math.hypot(max(b[0] - p[0], 0, p[0] - b[2]), max(b[1] - p[1], 0, p[1] - b[3]))
            else:
                d = max(0.0, math.dist(p, (h["x"], h["y"])) - h["size"] * 0.5)
            tol = min(200.0, max(70.0, 0.32 * h["size"]))
            if d <= tol and (best is None or d < best[0]):
                best = (d, i)
        return best[1] if best else None

    def run(self):
        s = self.s
        wall = self.a.wall_styles if self.a else set()
        small = self.a.small if self.a and hasattr(self.a, "small") else {}
        gx = {round(g["x"]) for g in self.a.grids} if self.a else set()
        gy = {round(g["y"]) for g in self.a.grids} if self.a else set()
        C = []
        for p in s.prims:
            if p.k not in ("l", "a") or p.sty in wall or (p.inst >= 0 and small.get(p.inst)):
                continue
            L = p.length()
            if L < 220 or p.size > 40000:
                continue
            a, b = tuple(p.pts[0]), tuple(p.pts[-1])
            if len(p.pts) == 2 and (abs(a[0] - b[0]) < 2 and any(abs(a[0] - x) < 5 for x in gx) or abs(a[1] - b[1]) < 2 and any(abs(a[1] - y) < 5 for y in gy)):
                continue                                                      # 축선
            C.append((p, a, b, L))
        if not C or not self.H:
            return self
        T = [(self._touch(a), self._touch(b)) for _, a, b, _ in C]
        sty = defaultdict(lambda: [0, 0, 0])
        for (p, a, b, L), (u, v) in zip(C, T):
            q = sty[p.sty]
            q[0] += 1
            q[1] += (u is not None) + (v is not None)
            q[2] += u is not None and v is not None and u != v
        lst = {e["sty"] for e in self.lines if e.get("sheet_raw") is s.raw and e.get("sty") is not None}
        names = {s.styles[k]["layer"] for k in lst}
        good = {k for k, (n, t, both) in sty.items() if (t >= 1.15 * n and both >= 2) or (s.styles[k]["layer"] in names and t >= 0.6 * n) or (kb.LINE_WORDS.search(s.styles[k]["layer"]) and t >= 0.7 * n)}
        acc = set()
        for i, ((p, a, b, L), (u, v)) in enumerate(zip(C, T)):
            if p.sty in good or (u is not None and v is not None and u != v and not self._door(p)):
                acc.add(i)
        # 분기점으로 이어지는 선까지 확장
        for _ in range(4):
            ends = [q for i in acc for q in (C[i][1], C[i][2])]
            E = np.array(ends) if ends else np.zeros((0, 2))
            add = set()
            for i, ((p, a, b, L), (u, v)) in enumerate(zip(C, T)):
                if i in acc or self._door(p):
                    continue
                if u is None and v is None:
                    continue
                q = b if u is not None else a
                if len(E) and np.hypot(E[:, 0] - q[0], E[:, 1] - q[1]).min() < 40 or self._arrow(q):
                    add.add(i)
            if not add:
                break
            acc |= add
        idx = sorted(acc)
        self.wires = [{"pts": C[i][0].pts, "a": C[i][1], "b": C[i][2], "len": C[i][3], "d0": T[i][0], "d1": T[i][1], "sty": C[i][0].sty, "top": C[i][0].top, "lt": s.styles[C[i][0].sty]["lt"]} for i in idx]
        self._connect()
        self._ticks()
        self._labels()
        return self

    def _door(self, p):
        if p.k == "a" and 500 < p.r < 1500 and self.a:
            return any(o["kind"] == "door" and math.dist(p.c, h) < 60 for o in self.a.openings for h in o.get("hinge", []))
        return False

    def _arrow(self, q):
        for p in self.s.prims:
            if p.k in ("f", "p") and 4 <= len(p.pts) <= 5 and 60 < p.size < 420:
                if min(math.dist(q, v) for v in p.pts) < 45:
                    return True
        return False

    def _connect(self):
        W, n = self.wires, len(self.H)
        par = list(range(n + len(W)))
        def find(i):
            while par[i] != i:
                par[i] = par[par[i]]
                i = par[i]
            return i
        def uni(a, b):
            par[find(a)] = find(b)
        for i, w in enumerate(W):
            for d in (w["d0"], w["d1"]):
                if d is not None and self.H[d]["entry"].get("type") not in ("panel", "switchboard", "terminal", "mdf", "idf", "rack", "bc_terminal"):
                    uni(d, n + i)
        self.cross = 0
        for i in range(len(W)):
            for j in range(i + 1, len(W)):
                a, b = W[i], W[j]
                A, B = a["pts"], b["pts"]
                if max(A[:, 0].min(), B[:, 0].min()) > min(A[:, 0].max(), B[:, 0].max()) + 60 or max(A[:, 1].min(), B[:, 1].min()) > min(A[:, 1].max(), B[:, 1].max()) + 60:
                    continue
                hit = False
                for q in (a["a"], a["b"]):
                    if min(math.dist(q, b["a"]), math.dist(q, b["b"])) < 45 or _pt_line(q, B) < 18:
                        hit = True
                for q in (b["a"], b["b"]):
                    if _pt_line(q, A) < 18:
                        hit = True
                if hit:
                    if not (a["d0"] is None and a["d1"] is None and b["d0"] is None and b["d1"] is None):
                        uni(n + i, n + j)
                else:
                    self.cross += 1                                        # 단순 교차: 연결하지 않는다
        g = defaultdict(lambda: {"dev": [], "wires": []})
        for i in range(n):
            g[find(i)]["dev"].append(i)
        for i in range(len(W)):
            g[find(n + i)]["wires"].append(i)
        self.comps = [c for c in g.values() if c["wires"]]

    def _ticks(self):
        T = [p for p in self.s.prims if p.k == "l" and len(p.pts) == 2 and 40 < p.size < 330 and p.inst < 0]
        if not T:
            return
        C = np.array([p.center for p in T])
        for w in self.wires:
            n = 0
            P = w["pts"]
            b = (P[:, 0].min() - 80, P[:, 1].min() - 80, P[:, 0].max() + 80, P[:, 1].max() + 80)
            for i in np.nonzero((C[:, 0] > b[0]) & (C[:, 0] < b[2]) & (C[:, 1] > b[1]) & (C[:, 1] < b[3]))[0]:
                t = T[i]
                c = C[i]
                for k in range(len(P) - 1):
                    d, _, _ = _pt_seg(c, P[k], P[k + 1])
                    if d < 28:
                        u, v = P[k + 1] - P[k], t.pts[1] - t.pts[0]
                        cr = abs(u[0] * v[1] - u[1] * v[0]) / max(1e-9, math.hypot(*u) * math.hypot(*v))
                        if cr > 0.5:
                            n += 1
                        break
            w["ticks"] = n if 1 < n <= 12 else None

    def _labels(self):
        s = self.s
        T = []
        box = [h for h in self.H if h["entry"].get("type") in ("panel", "switchboard", "mcc", "terminal", "idf", "mdf", "rack", "fdf")]
        known = {re.sub(r"\s+", "", t.s.strip()).upper() for t in s.texts if len(t.s) < 12 and any(math.dist((t.x, t.y), (h["x"], h["y"])) < 1.2 * h["size"] + 500 for h in box)}
        for t in s.texts:
            st = re.sub(r"\s+", " ", t.s.strip()).upper()
            m = kb.HOMERUN.match(st)
            if m and (re.fullmatch(r"(TB|IDF|MDF|RACK|FDF)\s*-?\s*[A-Z0-9]{1,3}", st) or st.replace(" ", "") in known):   # 'TB-1'은 회로 1번이 아니라 단자함 이름
                T.append((t, st.replace(" ", ""), []))
                continue
            if m:
                T.append((t, m[1].replace(" ", ""), [q.strip() for q in re.split(r"[,.·~]", m[2])]))
                continue
            m = kb.CIRC.match(st)
            if m and (m[1] or len(st) <= 3):
                T.append((t, None, [f"{m[1]}{m[2]}{m[3] or ''}"]))
                continue
            m = kb.PANEL.match(st)
            if m and len(st) <= 10:
                T.append((t, m[1].replace(" ", ""), []))
        used = set()
        for c in self.comps:
            ends = []
            for i in c["wires"]:
                w = self.wires[i]
                for q, d in ((w["a"], w["d0"]), (w["b"], w["d1"])):
                    pn = d is not None and self.H[d]["entry"].get("type") in ("panel", "switchboard")
                    if d is None or pn:
                        ends.append((q, self._arrow(q), d))
            best = None
            for k, (t, pn, cs) in enumerate(T):
                if k in used:
                    continue
                for q, arr, d in ends:
                    e = max(0.0, math.dist(q, (t.x, t.y)) - t.w / 2)
                    if e < (1300 if arr else 700):
                        v = e - (300 if arr else 0) - (200 if cs else 0)
                        if best is None or v < best[0]:
                            best = (v, k)
            c["panel"], c["circ"], c["label"] = None, [], None
            for i in c["wires"]:
                for d in (self.wires[i]["d0"], self.wires[i]["d1"]):
                    if d is not None and self.H[d]["entry"].get("type") in ("panel", "switchboard"):
                        c["panel_dev"] = d
            if best:
                t, pn, cs = T[best[1]]
                used.add(best[1])
                c["panel"], c["circ"], c["label"] = pn, cs, (t.s.strip(), t.x, t.y)
                c["also"] = [t2.s.strip() for k, (t2, p2, c2) in enumerate(T) if k not in used and (p2, c2) != (pn, cs) and not re.fullmatch(r"[34]|WP|EL|ET?", t2.s.strip().upper()) and any(arr and max(0.0, math.dist(q, (t2.x, t2.y)) - t2.w / 2) < 1000 for q, arr, d in ends)]
            # 배관배선 표기
            sp = None
            for t in s.texts:
                w = kb.parse_wiring(t.s)
                if not w or not (w["wires"] or w["conduit"]):
                    continue
                d = min((_pt_line((t.x, t.y), self.wires[i]["pts"]) for i in c["wires"]), default=1e9)
                if d < 2.2 * t.h + 150 and (sp is None or d < sp[0]):
                    sp = (d, w)
            c["spec"] = sp[1] if sp else None

    def groups(self):
        """스위치·조명 옆 소문자/자음 기호 → 제어 그룹"""
        L = [t for t in self.s.texts if LETTER.match(t.s.strip()) and len(t.s.strip()) <= 9]
        out = {}
        cand = []
        for k, t in enumerate(L):
            for i, h in enumerate(self.H):
                ty = h["entry"].get("type")
                if ty != "switch" and kb.CATALOG.get(ty or "unknown", kb.CATALOG["unknown"])[2] != "조명기구":
                    continue
                d = max(0.0, math.dist((t.x, t.y), (h["x"], h["y"])) - h["size"] / 2)
                if d < 520:
                    cand.append((d, k, i))
        cand.sort()
        ut = set()
        for d, k, i in cand:
            if k in ut or i in out:
                continue
            ut.add(k)
            out[i] = [q for q in re.split(r"[\s,.·/]+", L[k].s.strip()) if q]
        return out


BRK = re.compile(r"(MCCB|ELCB|ELB|MCB|RCBO|RCCB|배선용|누전)[^\n]*?(\d)\s*P.*?(\d{2,4})\s*(?:AF)?\s*/\s*(\d{1,4})\s*(?:AT)?|(MCCB|ELCB|ELB|MCB|RCBO)\s*(\d)\s*P\s*(\d{2,4})\s*A?F?", re.I)


def panel_schedule(sheet):
    """분전반 결선도 표 → {패널: {main, feeder, rows:[{circ,breaker,load,wiring}]}}"""
    out = {}
    tables, hm = _tables(sheet)
    names = []
    for t in sheet.texts:
        m = kb.PANEL.search(t.s.upper())
        if m and len(t.s) < 40:
            names.append((m[1].replace(" ", ""), t))
    for tb in tables:
        rows = read_table(sheet, tb, hm)
        res = []
        for r in rows:
            cells = [c["s"].strip() for c in r]
            br = next((c for c in cells if BRK.search(c)), None)
            ci = next((c for c in cells if kb.CIRC.match(c.upper()) and len(c) <= 6), None)
            if not ci or not (br or any(kb.parse_wiring(c) for c in cells)):
                continue
            wi = next((kb.parse_wiring(c) for c in cells if kb.parse_wiring(c) and c != br), None)
            ld = max((c for c in cells if c not in (br, ci) and not kb.parse_wiring(c)), key=len, default="")
            m = kb.CIRC.match(ci.upper())
            res.append({"circ": f"{m[1]}{m[2]}{m[3] or ''}", "breaker": br, "load": ld, "wiring": wi})
        if len(res) < 2:
            continue
        x0, y0, x1, y1 = tb["bb"]
        near = [(abs(t.y - y1) + (0 if x0 - 500 <= t.x <= x1 + 500 else 1e5) + (0 if t.y > y1 - hm else 2000), n) for n, t in names]
        nm = min(near)[1] if near and min(near)[0] < 12 * hm else f"표-{len(out) + 1}"
        above = [t.s for t in sheet.texts if x0 - 500 <= t.x <= x1 + 500 and y1 - hm < t.y < y1 + 10 * hm]
        main = next((q for q in above if BRK.search(q)), None)
        feed = next((kb.parse_wiring(q) for q in above if kb.parse_wiring(q) and not BRK.search(q)), None)
        out[nm] = {"name": nm, "main": main, "feeder": feed, "rows": res, "sheet": sheet.id}
    return out


__all__ = ["Wiring", "panel_schedule", "Counter"]
