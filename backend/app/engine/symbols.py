"""범례 판독과 기호 탐색.

1) 범례표를 격자(행·열)로 나누고, 칸마다 '기호 그림 / 품명 / 규격 / 설치높이 / 비고'를 읽어 현장 전용 기호 사전을 만든다.
2) 평면도에서 같은 기호를 찾는다: 블록 이름 → 도형 모양(회전·대칭·크기 변화 허용, 분해된 블록 포함).
3) 범례에 없지만 블록 이름이나 표준 기호 사전으로 짐작되는 것은 '확인 필요'로만 올린다.
"""
from __future__ import annotations

import json
import math
import re
from collections import defaultdict
from functools import lru_cache
from pathlib import Path

import numpy as np
from scipy.spatial import cKDTree

from . import kb
from .cad import Prim

DATA = Path(__file__).resolve().parents[1] / "data"
HEAD = {
    "symbol": r"^(기호|심벌|심볼|심불|SYMBOLS?|SYM|범례|LEGEND|MARK|기호및표시)$",
    "item": r"^(품명|명칭|품목|기기명|기구명|장비명|내용|내역|설명|NAME|DESCRIPTIONS?|ITEM|DESC|자재명|명칭및규격)$",
    "spec": r"^(규격|사양|형식|SPEC|SPECIFICATION|TYPE|SIZE|정격|배관배선|규격및사양|용량)$",
    "height": r"^(설치높이|취부높이|높이|설치위치|HEIGHT|INSTALLHEIGHT|MOUNTINGHEIGHT|H)$",
    "note": r"^(비고|REMARKS?|NOTES?|특기사항)$",
}
HEAD = {k: re.compile(v, re.I) for k, v in HEAD.items()}


# ================================================================ 모양 비교
def sample(prims, step):
    out = []
    for p in prims:
        P = p.pts
        d = np.diff(P, axis=0)
        L = np.hypot(d[:, 0], d[:, 1])
        for i in range(len(L)):
            if L[i] <= 0:
                continue
            n = max(1, int(L[i] / step))
            t = (np.arange(n) + 0.5) / n
            out.append(P[i] + d[i] * t[:, None])
    return np.vstack(out) if out else np.zeros((0, 2))


def bbox(prims):
    return (min(p.bb[0] for p in prims), min(p.bb[1] for p in prims), max(p.bb[2] for p in prims), max(p.bb[3] for p in prims))


def assemble_rects(prims, max_size):
    """선 4개로 그린 작은 사각형 → 닫힌 사각형으로 묶어 준다(분해된 블록 대비)"""
    H, V = defaultdict(list), defaultdict(list)
    for i, p in enumerate(prims):
        if p.k != "l" or len(p.pts) != 2 or p.size > max_size or p.size <= 0:
            continue
        a, b = p.pts
        e = 0.01 * p.size
        if abs(a[1] - b[1]) <= e:
            H[(round(p.bb[0] / 4), round(p.bb[2] / 4))].append((p.bb[1], p, i))
        elif abs(a[0] - b[0]) <= e:
            V[(round(p.bb[1] / 4), round(p.bb[3] / 4))].append((p.bb[0], p, i))
    out = []
    for (x0, x1), L in H.items():
        L.sort(key=lambda t: t[0])
        for (ya, p, i), (yb, q, j) in zip(L, L[1:]):
            if yb - ya < 5:
                continue
            for dy in (0, -1, 1):
                for dz in (0, -1, 1):
                    W = V.get((round(ya / 4) + dy, round(yb / 4) + dz), [])
                    l = [w for w in W if abs(w[0] - p.bb[0]) < 6]
                    r = [w for w in W if abs(w[0] - p.bb[2]) < 6]
                    if l and r:
                        X0, X1 = p.bb[0], p.bb[2]
                        out.append(Prim("p", np.array([[X0, ya], [X1, ya], [X1, yb], [X0, yb], [X0, ya]]), p.sty, p.inst, p.top))
                        break
                else:
                    continue
                break
    return out


class Template:
    def __init__(self, prims, letters=()):
        self.prims = [p for p in prims if p.k != "x"]
        b = bbox(self.prims)
        self.w, self.h = b[2] - b[0], b[3] - b[1]
        self.size = max(self.w, self.h, 1e-6)
        self.c = ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)
        self.P = sample(self.prims, self.size / 45) - np.array(self.c)
        self.letters = {re.sub(r"\s", "", t).upper() for t in letters if 0 < len(t.strip()) <= 4}
        self.ink = sum(p.length() for p in self.prims) / self.size
        self.anchors = self._anchors()

    def _anchors(self):
        A = []
        pr = self.prims + assemble_rects(self.prims, self.size * 1.05)
        for p in pr:
            k = None
            if p.k == "c":
                k = ("c", p.r * 2, p.r * 2)
            elif p.k in ("p", "f") and len(p.pts) >= 4:
                w, h = p.bb[2] - p.bb[0], p.bb[3] - p.bb[1]
                k = (p.k, max(w, h), min(w, h))
            elif p.k == "a" and p.size > 0.4 * self.size:
                k = ("a", p.r * 2, p.r * 2)
            if k and k[1] > 0.12 * self.size:
                ctr = p.c if p.k in ("c", "a") and p.c else p.center
                A.append((k[1] * (1.2 if p.k == "c" else 1.0), k, (ctr[0] - self.c[0], ctr[1] - self.c[1])))
        if not A:                                    # 선으로만 된 기호: 가장 긴 선
            L = [p for p in self.prims if p.k == "l"]
            if L:
                p = max(L, key=lambda p: p.length())
                A.append((1, ("l", p.length(), 0), (p.center[0] - self.c[0], p.center[1] - self.c[1])))
        A.sort(key=lambda t: -t[0])
        return A[:1]

    @staticmethod
    @lru_cache(maxsize=256)
    def _rot(a, m):
        c, s = math.cos(a), math.sin(a)
        R = np.array([[c, -s], [s, c]])
        return R @ np.array([[-1, 0], [0, 1]]) if m else R

    def score(self, tree, pts, center, k, base=0.0, fine=False):
        """center 에 이 기호가 k배 크기로 놓였다고 볼 때의 일치도 (0~1), 회전, 대칭"""
        best = (0.0, 0.0, False)
        if len(pts) < 5:
            return best
        off = np.array(self.anchors[0][2]) * k
        tol = max(0.045 * self.size * k, 6.0)
        angs = [base + i * math.pi / 2 for i in range(4)]
        if fine:
            angs = [base + i * math.pi / 12 for i in range(24)]
        for m in (False, True):
            for a in angs:
                R = self._rot(round(a, 5), m)
                o = np.array(center) - R @ off                      # 기호 중심
                T = (self.P * k) @ R.T + o
                d, _ = tree.query(T, distance_upper_bound=tol)
                cT = float(np.isfinite(d).mean())
                if cT < 0.6 or cT < best[0] * 0.9:
                    continue
                q = (pts - o) @ R                                  # 후보 점을 기호 좌표로
                ins = (np.abs(q[:, 0]) <= self.w * k / 2 + tol * 0.4) & (np.abs(q[:, 1]) <= self.h * k / 2 + tol * 0.4)
                if ins.sum() < 5:
                    continue
                if not hasattr(self, "_tree"):
                    self._tree = cKDTree(self.P)
                d2, _ = self._tree.query(q[ins] / k, distance_upper_bound=tol / k)
                cC = float(np.isfinite(d2).mean())
                sc = math.sqrt(cT * cC)
                if sc > best[0] + 1e-6:
                    best = (sc, a, m)
                    self._o = (float(o[0]), float(o[1]))
        return best


# ================================================================ 범례표
def _tables(sheet):
    """맞닿은 가로·세로선 묶음 → 표 [{ys, vlines, bb}]"""
    hs = sorted(t.h for t in sheet.texts) or [200.0]
    hm = hs[len(hs) // 2]
    H, V = [], []
    for p in sheet.prims:
        if p.k not in ("l", "p") or p.inst >= 0 and sheet.insts.get(p.inst) and max(sheet.insts[p.inst].bb[2] - sheet.insts[p.inst].bb[0], 1) < 12 * hm:
            continue
        for a, b in zip(p.pts[:-1], p.pts[1:]):
            dx, dy = abs(a[0] - b[0]), abs(a[1] - b[1])
            if dx > 5 * hm and dy < 0.004 * dx:
                H.append([min(a[0], b[0]), max(a[0], b[0]), (a[1] + b[1]) / 2])
            elif dy > 1.2 * hm and dx < 0.01 * dy:
                V.append([min(a[1], b[1]), max(a[1], b[1]), (a[0] + b[0]) / 2])
    def merge(L):
        L.sort(key=lambda s: (round(s[2] / (0.15 * hm)), s[0]))
        out = []
        for s in L:
            if out and abs(out[-1][2] - s[2]) < 0.15 * hm and s[0] <= out[-1][1] + 0.3 * hm:
                out[-1][1] = max(out[-1][1], s[1])
            else:
                out.append(list(s))
        return out
    H, V = merge(H), merge(V)
    if len(H) < 3 or len(V) < 2 or len(H) > 4000:
        return [], hm
    n = len(H) + len(V)
    par = list(range(n))
    def find(i):
        while par[i] != i:
            par[i] = par[par[i]]
            i = par[i]
        return i
    va = np.array(V)
    tol = 0.35 * hm
    W, Hh = sheet.w, sheet.h
    for i, (a, b, y) in enumerate(H):
        if b - a > 0.93 * W:                              # 도면 테두리
            continue
        hit = np.nonzero((va[:, 2] >= a - tol) & (va[:, 2] <= b + tol) & (va[:, 0] <= y + tol) & (va[:, 1] >= y - tol) & (va[:, 1] - va[:, 0] < 0.93 * Hh))[0]
        for j in hit:
            par[find(len(H) + int(j))] = find(i)
    g = defaultdict(lambda: ([], []))
    for i in range(n):
        (g[find(i)][0] if i < len(H) else g[find(i)][1]).append(H[i] if i < len(H) else V[i - len(H)])
    T = []
    for hl, vl in g.values():
        if len(hl) >= 3 and len(vl) >= 2:
            x0, x1 = min(h[0] for h in hl), max(h[1] for h in hl)
            T.append({"h": hl, "v": vl, "bb": (x0, min(h[2] for h in hl), x1, max(h[2] for h in hl))})
    return T, hm


def read_table(sheet, tb, hm):
    """표 → 행 목록 [[cell]] ; cell={x0,x1,y0,y1,texts,ink}"""
    x0, y0, x1, y1 = tb["bb"]
    W = x1 - x0
    ys = []
    for a, b, y in sorted(tb["h"], key=lambda h: h[2]):
        if b - a > 0.12 * W and (not ys or y - ys[-1] > 0.5 * hm):
            ys.append(y)
    T = [t for t in sheet.texts if x0 <= t.x <= x1 and y0 <= t.y <= y1]
    I = []
    for p in sheet.prims:
        if p.k == "x":
            continue
        cx, cy = p.center
        if x0 < cx < x1 and y0 < cy < y1:
            I.append(p)
    IC = np.array([p.center for p in I]) if I else np.zeros((0, 2))
    rows = []
    for a, b in zip(ys, ys[1:]):
        if b - a > 60 * hm:
            continue
        m = (a + b) / 2
        xs = sorted({round(v[2], 1) for v in tb["v"] if v[0] <= m <= v[1]})
        xs = [x for i, x in enumerate(xs) if i == 0 or x - xs[i - 1] > 0.6 * hm]
        cells = []
        for u, v in zip(xs, xs[1:]):
            ct = [t for t in T if u < t.x < v and a < t.y < b]
            ink = []
            if len(I):
                for i in np.nonzero((IC[:, 0] > u) & (IC[:, 0] < v) & (IC[:, 1] > a) & (IC[:, 1] < b))[0]:
                    p = I[i]
                    w, h = p.bb[2] - p.bb[0], p.bb[3] - p.bb[1]
                    if w > (v - u) * 0.985 or h > (b - a) * 0.985:
                        continue
                    if min(abs(p.bb[0] - u), abs(p.bb[2] - v)) < 0.02 * hm and h < 1e-6 or (h < 1e-6 and min(abs(p.bb[1] - a), abs(p.bb[1] - b)) < 0.05 * hm):
                        continue
                    ink.append(p)
            cells.append({"x0": u, "x1": v, "y0": a, "y1": b, "texts": ct, "ink": ink, "s": cell_text(ct)})
        if cells:
            rows.append(cells)
    rows.reverse()                                        # 위 → 아래
    return rows


def cell_text(ct):
    if not ct:
        return ""
    L = sorted(ct, key=lambda t: -t.y)
    lines, cur = [], [L[0]]
    for t in L[1:]:
        if abs(t.y - cur[-1].y) < 0.6 * t.h:
            cur.append(t)
        else:
            lines.append(cur)
            cur = [t]
    lines.append(cur)
    return " ".join(" ".join(t.s.strip() for t in sorted(l, key=lambda t: t.x)) for l in lines)


def _rescan(sheet, rows):
    """스캔 도면: 표의 글자 칸을 확대해서 다시 읽는다"""
    from .pdf import ocr_cell
    cl = getattr(sheet.raw, "clean", None)
    if cl is None:
        return
    n = 0
    for r in rows:
        for c in r:
            if len(c["ink"]) > 14 and not c["s"] or n > 260:
                continue
            ox, oy = sheet.origin
            k = sheet.mm
            t = ocr_cell(cl, c["x0"] / k + ox, c["y0"] / k + oy, c["x1"] / k + ox, c["y1"] / k + oy)
            n += 1
            if t and re.search(r"[가-힣A-Za-z0-9]{2}", t):
                c["s"] = t


def extract_legend(sheet):
    """→ [entry]. entry: {name,spec,note,height,type,params,kind,tmpl,block,letters,sty,wiring,cell}"""
    out = []
    tables, hm = _tables(sheet)
    regions = []
    for tb in tables:
        rows = read_table(sheet, tb, hm)
        if sheet.raw.kind == "image" and len(rows) >= 4:
            _rescan(sheet, rows)
        heads, hrow = None, -1
        for i, r in enumerate(rows[:6]):
            m = []
            for c in r:
                n = re.sub(r"[\s()（）.:]|mm|MM", "", c["s"])
                m.append(next((k for k, rx in HEAD.items() if rx.match(n)), None))
            if sum(1 for k in m if k) >= 2 and ("symbol" in m or "item" in m):
                if "symbol" not in m and "item" in m:              # 머리글 일부를 못 읽은 경우: 품명 왼쪽 칸 = 기호
                    j = m.index("item")
                    q = j - 1 if j > 0 and m[j - 1] is None else (j + 1 if j + 1 < len(m) and m[j + 1] is None else None)
                    if q is not None:
                        m[q] = "symbol"
                if "spec" not in m and None in m[m.index("item") if "item" in m else 0:]:
                    j = m.index(None, m.index("item") if "item" in m else 0)
                    m[j] = "spec"
                heads, hrow = [(k, (c["x0"] + c["x1"]) / 2, c["x0"], c["x1"]) for k, c in zip(m, r)], i
                break
        found = []
        for r in rows[hrow + 1:]:
            if len(r) < 2:
                continue
            groups = []
            if heads:
                cur = {}
                for c in r:
                    cx = (c["x0"] + c["x1"]) / 2
                    k = next((h[0] for h in heads if h[2] - 1 <= cx <= h[3] + 1), None)
                    if k in ("symbol", "item") and k in cur:
                        groups.append(cur)
                        cur = {}
                    cur.setdefault(k or "extra", c)
                groups.append(cur)
            else:
                # 머리글이 없는 범례: 그림 칸 + 이름 칸
                cur = {}
                for c in r:
                    long = len(re.sub(r"[^가-힣A-Za-z]", "", c["s"])) >= 2
                    if c["ink"] and len(c["s"]) <= 5 and "symbol" not in cur:
                        cur["symbol"] = c
                    elif long and "item" not in cur:
                        cur["item"] = c
                    elif c["ink"] and len(c["s"]) <= 5 and "item" in cur:
                        groups.append(cur)
                        cur = {"symbol": c}
                    elif c["s"]:
                        cur.setdefault("height" if kb.parse_height(c["s"]) and len(c["s"]) < 14 else "spec", c)
                groups.append(cur)
            for g in groups:
                e = _entry(sheet, g, hm)
                if e:
                    found.append(e)
        dev = [e for e in found if e["type"] or e["kind"] == "line"]
        if heads and "symbol" in [h[0] for h in heads] and found or len(dev) >= 3 and len(dev) >= 0.5 * len(found):
            out += found
            regions.append(tb["bb"])
    if not out:
        f, reg = _legend_free(sheet, hm)
        out, regions = f, reg
    sheet.legend_regions = regions
    return out


def _entry(sheet, g, hm):
    sy, it = g.get("symbol"), g.get("item")
    if not it or not it["s"].strip():
        if sy and g.get("spec") and g["spec"]["s"]:
            it = g["spec"]
        else:
            return None
    name = it["s"].strip()
    if len(re.sub(r"[^가-힣A-Za-z]", "", name)) < 2:
        return None
    if sy is None or not (sy["ink"] or sy["s"]):
        return None
    get = lambda k: (g.get(k) or {}).get("s", "").strip()  # noqa: E731
    spec, note, height = get("spec") if g.get("spec") is not it else "", get("note"), get("height")
    return build_entry(sheet, name, spec, note, height, sy["ink"], [t for t in sy["texts"]], (sy["x0"], sy["y0"], sy["x1"], sy["y1"]))


def build_entry(sheet, name, spec, note, height, ink, letters, cell):
    e = {"name": name, "spec": spec, "note": note, "cell": cell, "letters": [t.s.strip() for t in letters], "type": None, "params": {}, "kind": "device",
         "tmpl": None, "block": None, "sty": None, "wiring": None, "height": None, "prims": []}
    ins = {}
    for p in ink:
        i = p.inst
        while i >= 0 and i in sheet.insts:
            ins[i] = ins.get(i, 0) + 1
            i = sheet.insts[i].parent
    if ins:
        top = max(ins, key=lambda i: (ins[i], -i))
        e["block"] = sheet.insts[top].name
        extra = [t for t in sheet.texts if t.inst in ins and t.s.strip() not in e["letters"]]
        e["letters"] += [t.s.strip() for t in extra if len(t.s.strip()) <= 4]
    if ink:
        b = bbox(ink)
        w, h = b[2] - b[0], b[3] - b[1]
        straight = all(p.k in ("l", "d") for p in ink)
        if straight and h < 0.12 * max(w, 1e-6) and w > 0.35 * (cell[2] - cell[0]) and not e["block"]:
            e["kind"] = "line"
            e["sty"] = ink[0].sty
            e["dash"] = len(ink)
        else:
            e["prims"] = ink
            e["tmpl"] = Template(ink, e["letters"])
    if sheet.raw.kind == "image" and e["prims"]:            # 스캔: 기호 그림을 이미지로도 보관
        b = bbox(e["prims"])
        H = sheet.raw.gray.shape[0]
        k, (ox, oy) = sheet.mm, sheet.origin
        m = 2
        a = (int(b[0] / k + ox) - m, int(H - (b[3] / k + oy)) - m, int(b[2] / k + ox) + m, int(H - (b[1] / k + oy)) + m)
        img = sheet.raw.gray[max(0, a[1]):a[3], max(0, a[0]):a[2]]
        if min(img.shape) >= 8:
            e["img"], e["img_mm"] = sheet.raw.ink[max(0, a[1]):a[3], max(0, a[0]):a[2]].copy(), k
    full = f"{name} {spec}"
    if e["kind"] == "line" or (kb.LINE_WORDS.search(name) and kb.classify_name(name) is None):
        e["kind"] = "line"
        e["wiring"] = kb.parse_wiring(spec) or kb.parse_wiring(name) or kb.parse_wiring(note)
        e["route"] = route_kind(full + " " + note)
    else:
        c = kb.classify_name(name) or kb.classify_name(full)
        if c:
            e["type"] = c[0]
            e["params"] = {**kb.params_of(c[0], full), **c[1]}
    for k, s in (("높이칸", height), ("비고", note), ("품명", name), ("규격", spec)):
        if not s:
            continue
        ph = kb.parse_height(s)
        if ph and (k == "높이칸" or "ceiling" in ph and k == "비고" or re.search(r"H\s*[:=]|높이|FL\s*\+|바닥에서", s, re.I) and ph.get("mm", 0) >= 100):
            if e["type"] and e["type"].startswith("led") and "mm" in ph and k != "높이칸":
                continue
            e["height"] = {**ph, "from": k}
            break
    return e


def route_kind(s):
    if re.search(r"바닥|FLOOR|SLAB|슬라브|슬래브", s, re.I):
        return "floor"
    if re.search(r"지중|옥외|매설|UNDER\s*GROUND", s, re.I):
        return "ground"
    if re.search(r"노출|EXPOSED", s, re.I):
        return "exposed"
    if re.search(r"천[장정]|은폐|CEILING|CONCEALED", s, re.I):
        return "ceiling"
    return None


def _legend_free(sheet, hm):
    """격자가 없는 범례: 이름 글자들이 왼쪽 정렬로 줄지어 있고 그 왼쪽에 기호가 있는 형태"""
    titles = [t for t in sheet.texts if re.search(r"범\s*례|LEGEND|SYMBOL", t.s, re.I) and len(t.s) < 30]
    if not titles and not sheet.type.endswith("범례"):
        return [], []
    T = [t for t in sheet.texts if len(t.s.strip()) >= 2 and re.search(r"[가-힣A-Za-z]{2}", t.s) and kb.classify_name(t.s)]
    by = defaultdict(list)
    for t in T:
        by[round((t.x - t.w / 2) / (1.2 * hm))].append(t)
    best = max(by.values(), key=len, default=[])
    if len(best) < 3:
        return [], []
    out = []
    small = [p for p in sheet.prims if p.k not in ("x", "d") and p.size < 14 * hm]
    C = np.array([p.center for p in small]) if small else np.zeros((0, 2))
    ysort = sorted(t.y for t in best)
    gap = np.median(np.diff(ysort)) if len(ysort) > 1 else 4 * hm
    for t in best:
        l = t.x - t.w / 2
        m = (C[:, 0] < l - 0.2 * hm) & (C[:, 0] > l - 16 * hm) & (np.abs(C[:, 1] - t.y) < 0.48 * gap) if len(C) else np.zeros(0, bool)
        ink = [small[i] for i in np.nonzero(m)[0]]
        if not ink:
            continue
        lt = [u for u in sheet.texts if u is not t and l - 16 * hm < u.x < l and abs(u.y - t.y) < 0.48 * gap and len(u.s) <= 4]
        right = [u for u in sheet.texts if u is not t and u.x > t.x and abs(u.y - t.y) < 0.5 * hm and u.x - t.x < 60 * hm]
        spec = " ".join(u.s for u in sorted(right, key=lambda u: u.x)[:3])
        out.append(build_entry(sheet, t.s.strip(), spec, "", "", ink, lt, (l - 16 * hm, t.y - gap / 2, l, t.y + gap / 2)))
    if len(out) < 3:
        return [], []
    bb = (min(e["cell"][0] for e in out), min(e["cell"][1] for e in out), max(t.x + t.w for t in best) + 10 * hm, max(e["cell"][3] for e in out))
    return out, [bb]


# ================================================================ 평면도 기호 탐색
@lru_cache(maxsize=1)
def library():
    """사용자 제공 심볼 도면·TTA 표준에서 뽑은 기호 (이름·모양·블록 코드)"""
    out = []
    for f in ("symbol_library.json", "symbol_library_learned.json"):
        d = json.load(open(DATA / f, encoding="utf-8"))
        for e in d["symbols"] if isinstance(d, dict) else d:
            c = kb.classify_name(e["name"])
            if not c or not e.get("thumb"):
                continue
            pr = []
            for q in e["thumb"]:
                P = np.array([(x, 100 - y) for x, y in q["p"]], float)
                if len(P) < 2:
                    continue
                if q["t"] == "c":
                    ctr = (P[:, 0].min() + P[:, 0].max()) / 2, (P[:, 1].min() + P[:, 1].max()) / 2
                    pr.append(Prim("c", P, 0, c=ctr, r=(P[:, 0].max() - P[:, 0].min()) / 2))
                else:
                    pr.append(Prim("f" if q["t"] == "f" else ("p" if math.dist(P[0], P[-1]) < 1 and len(P) > 3 else "l"), P, 0))
            if pr:
                out.append({"name": e["name"], "code": re.sub(r"[\s_\-]", "", e.get("code") or "").upper(), "type": c[0], "params": c[1], "disc": e["discipline"], "tmpl": Template(pr, e.get("letters") or [])})
    return out


def teach(s, x, y):
    """사용자가 누른 자리의 기호를 떼어 견본으로 만든다 → {tmpl, block, cell, prims} 또는 None"""
    den = (s.mm / (25.4 / 72) if s.raw.kind == "pdf" else None) or s.scale_den or 100
    den = min(max(den, 20), 1200)
    big = 13 * den
    near = [i for i, q in s.insts.items() if q.bb and q.bb[0] - den <= x <= q.bb[2] + den and q.bb[1] - den <= y <= q.bb[3] + den and max(q.bb[2] - q.bb[0], q.bb[3] - q.bb[1]) <= big]
    block = None
    if near:
        i = max(near, key=lambda i: (s.insts[i].bb[2] - s.insts[i].bb[0]) * (s.insts[i].bb[3] - s.insts[i].bb[1]))
        L = [p for p in s.prims if p.k not in ("x", "d", "h") and p.inst in near]
        block = s.insts[i].name if not s.insts[i].name.startswith("*") else None
    else:
        C = [p for p in s.prims if p.k not in ("x", "d", "h") and 0 < p.size <= big and p.bb[0] - 9 * den <= x <= p.bb[2] + 9 * den and p.bb[1] - 9 * den <= y <= p.bb[3] + 9 * den]
        closed = [p for p in C if p.k in ("c", "p", "f")]
        hold = [p for p in closed if p.bb[0] <= x <= p.bb[2] and p.bb[1] <= y <= p.bb[3]]
        if hold:
            a = max(hold, key=lambda p: p.size)
        else:
            d = lambda p: max(p.bb[0] - x, x - p.bb[2], p.bb[1] - y, y - p.bb[3], 0.0)  # noqa: E731
            a = min(closed or C, key=d, default=None)
            if a is None or d(a) > 3.5 * den:
                return None
        b = list(a.bb)
        L = [a]
        for _ in range(3):                                        # 맞닿은 작은 도형까지 한 기호로
            m = 0.12 * max(b[2] - b[0], b[3] - b[1])
            for p in C:
                if p not in L and p.bb[0] >= b[0] - m - 0.6 * (b[2] - b[0]) and p.bb[2] <= b[2] + m + 0.6 * (b[2] - b[0]) and p.bb[1] >= b[1] - m - 0.6 * (b[3] - b[1]) and p.bb[3] <= b[3] + m + 0.6 * (b[3] - b[1]) \
                        and p.bb[0] <= b[2] + 0.2 * m and p.bb[2] >= b[0] - 0.2 * m and p.bb[1] <= b[3] + 0.2 * m and p.bb[3] >= b[1] - 0.2 * m and (p.k in ("c", "p", "f", "a") or b[0] - m <= p.bb[0] and p.bb[2] <= b[2] + m and b[1] - m <= p.bb[1] and p.bb[3] <= b[3] + m):
                    L.append(p)
            q = bbox(L)
            if q == tuple(b):
                break
            b = list(q)
    if not L:
        return None
    b = bbox(L)
    T = {re.sub(r"\s", "", t.s).upper() for t in s.texts if b[0] <= t.x <= b[2] and b[1] <= t.y <= b[3] and t.h < b[3] - b[1]}
    t = Template(L, T)
    if t.size < 0.6 * den or not t.anchors and not block:
        return None
    return {"tmpl": t, "block": block, "cell": tuple(b), "prims": L}


class Finder:
    """평면도 한 장에서 기구 기호 찾기"""

    def __init__(self, sheet, arch, legend, corrections=None):
        self.s, self.a, self.legend = sheet, arch, [e for e in legend if e["kind"] == "device" and (e["tmpl"] or e["block"])]
        self.corr = corrections or {}
        # 전기 도면에는 전기 범례, 통신 도면에는 통신 범례를 우선 쓴다(둘 다 있을 때)
        if sheet.raw.kind == "image":
            own = [e for e in self.legend if kb.CATALOG.get(e["type"] or "unknown", kb.CATALOG["unknown"])[1] in (sheet.disc, "공통")]
            if len(own) >= 3 and sheet.disc in ("전기", "통신"):
                self.legend = own
        self.hits, self.unknown = [], []

    def _skip_region(self, x, y):
        s = self.s
        for b in getattr(s, "legend_regions", []):
            if b[0] <= x <= b[2] and b[1] <= y <= b[3]:
                return True
        if s.framed and s.title_box and s.title_box[0] <= x <= s.title_box[2] and s.title_box[1] <= y <= s.title_box[3]:
            return True
        return False

    def run(self):
        s = self.s
        used_inst = set()
        smax = max([e["tmpl"].size for e in self.legend if e["tmpl"]] + [900.0]) * 1.6
        smax = min(max(smax, 1500.0), 4000.0)
        by_block = {}
        for e in self.legend:
            if e["block"] and not e["block"].startswith("*"):
                by_block.setdefault(e["block"].upper(), e)
        # ---- 1) 블록 이름
        for i, ins in s.insts.items():
            if ins.parent >= 0 and ins.parent in used_inst:
                used_inst.add(i)
                continue
            e = by_block.get(ins.name.upper())
            if not e:
                continue
            used_inst.add(i)
            b = ins.bb
            c = ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)
            if not self._skip_region(*c):
                self._hit(e, c, ins.rot, max(b[2] - b[0], b[3] - b[1]), 0.99, "범례 블록 일치", ins.handle, b, inst=i, mirror=ins.sy < 0)
        # 자식 블록까지 표시
        for i, ins in s.insts.items():
            j = ins.parent
            while j >= 0:
                if j in used_inst:
                    used_inst.add(i)
                    break
                j = s.insts[j].parent if j in s.insts else -1
        # ---- 2) 모양 비교
        wall = self.a.wall_styles if self.a else set()
        gridc = [(g["x"], g["y"], g["r"]) for g in (self.a.grids if self.a else [])]
        Z = max(smax, 14 * min(s.scale_den or 100, 1200))          # 1/450 같은 도면은 기호도 그만큼 크다
        P0 = [p for p in s.prims if p.k not in ("x", "d", "h") and p.size <= Z and p.inst not in used_inst and not (p.sty in wall and p.k == "l")]
        P0 = [p for p in P0 if not any(math.dist(p.center, g[:2]) < 30 and abs(p.size - 2 * g[2]) < 20 for g in gridc)]
        P = [p for p in P0 if p.size <= smax]
        T = [e for e in self.legend if e["tmpl"] and e["tmpl"].anchors]
        if T and P and s.raw.kind != "image":
            self._shape_search(T, P)
        if s.raw.kind == "image":
            self.unwall = []
            self._image_search()
            self._drop_false_walls()
        # ---- 3) 이름으로 알 수 있는 블록 / 표준 기호
        self._fallback(used_inst, smax)
        # ---- 4) 범례에 없는 국내 표준 기호(KS C 0301 등)
        if s.raw.kind != "image":
            self._standard(P0)
        self._nms()
        return self.hits

    def _standard(self, P):
        from .stdsym import Std
        n = sum(1 for h in self.hits if not h["entry"].get("nolegend") and not str(h["entry"].get("key")).startswith("taught:"))
        H, U = Std(self.s, self.a, self.hits, P, self._skip_region, n >= 3).run()
        if n < 3:
            H, U = self._by_library(H, U)
        self.hits += H
        keep = []
        for u in self.unknown:                               # 이름 모를 블록이 표준 기호 모양이면 묻지 않는다
            ok = sum(1 for x, y, z in u["at"] if any(math.dist((x, y), (h["x"], h["y"])) < 0.5 * max(z, h["size"]) for h in H))
            if ok < 0.6 * len(u["at"]):
                keep.append(u)
        self.unknown = keep + U

    def _by_library(self, H, U):
        """뜻이 갈리는 기호는 갖고 있는 전기·통신 기호 사전(국내 설계도서 심벌 334종)과 모양을 견준다"""
        s = self.s
        G = defaultdict(list)
        for h in H:
            if not h["sure"]:
                G[h["entry"]["key"], round(h["size"] / (0.4 * (s.scale_den or 100)))].append(h)
        fit = lambda t: s.disc not in ("전기", "통신", "소방") or kb.CATALOG.get(t or "unknown", kb.CATALOG["unknown"])[1] in (s.disc, "공통", "소방")  # noqa: E731

        def look(x, y):
            t = teach(s, x, y)
            return [q for q in self._suggest(t["prims"], 12) if q["type"] and fit(q["type"])] if t else []

        def best(P):
            """같은 기호 두 곳을 떼어 보아 뜻이 같을 때만 믿는다(배선이 붙은 자리는 모양이 달라진다)"""
            R = [r for r in (look(x, y) for x, y in P[:4]) if r]
            R.sort(key=lambda r: -r[0]["score"])
            return R[0] if R else []
        for (k, _), L in G.items():
            e0 = L[0]["entry"]
            if k[4:] not in ("pendant", "light", "swbd", "terminal", "half-box", "tel", "pb", "bracket", "ctrl") or len(L) < 3:
                continue                                          # 규격 기호로 볼 근거가 충분한 것은 그대로 둔다
            r = best([(h["x"], h["y"]) for h in L])
            if r and r[0]["score"] >= 0.88:
                if r[0]["type"] != e0["type"]:
                    for h in L:
                        h["entry"] = {**h["entry"], "type": r[0]["type"], "params": dict(r[0]["params"]), "key": f"{k}~{r[0]['type']}{r[0]['params'].get('gang', '')}", "name": "기호 사전 " + r[0]["name"], "alt": [{"type": e0["type"], "params": e0["params"], "name": kb.disp(e0["type"], e0["params"])}]}
                        h["basis"] = "기호 사전과 모양이 비슷함 (확인 필요)"
        V = []
        for u in U:
            r = best([(x, y) for x, y, _ in u["at"]])
            if r and r[0]["score"] >= 0.86 and u["n"] >= 2:
                for x, y, z in u["at"]:
                    e = {"name": "기호 사전 " + r[0]["name"], "spec": "", "type": r[0]["type"], "params": dict(r[0]["params"]), "height": None, "key": "std:" + u["block"], "block": None, "nolegend": True, "alt": r[1:3]}
                    H.append({"entry": e, "x": x, "y": y, "rot": 0.0, "size": z, "score": 0.6, "basis": "기호 사전과 모양이 비슷함 (확인 필요)", "handle": None, "bb": None, "inst": -1, "mirror": False, "sure": False, "name": None, "std": True, "col": None})
            else:
                V.append({**u, "suggest": (u["suggest"] or []) + [q for q in r if q["type"] not in [w["type"] for w in u["suggest"] or []]][:3]})
        return H, V

    def _hit(self, e, c, rot, size, score, basis, handle=None, bb=None, inst=-1, mirror=False, sure=True, name=None):
        self.hits.append({"entry": e, "x": c[0], "y": c[1], "rot": rot, "size": size, "score": score, "basis": basis, "handle": handle, "bb": bb, "inst": inst, "mirror": mirror, "sure": sure, "name": name})

    def _shape_search(self, T, P):
        s = self.s
        rects = assemble_rects(P, max(e["tmpl"].size for e in T) * 1.3)
        A = P + rects
        idx = defaultdict(list)
        for p in A:
            if p.k == "c":
                idx["c"].append((2 * p.r, 2 * p.r, p.c, 0.0, p))
            elif p.k in ("p", "f") and len(p.pts) >= 4:
                q = p.pts
                d = np.diff(q, axis=0)
                L = np.hypot(d[:, 0], d[:, 1])
                i = int(L.argmax())
                ang = math.atan2(d[i, 1], d[i, 0]) if len(q) <= 6 else 0.0
                c, sn = math.cos(ang), math.sin(ang)
                u, v = q[:, 0] * c + q[:, 1] * sn, -q[:, 0] * sn + q[:, 1] * c
                w, h = float(np.ptp(u)), float(np.ptp(v))
                uc, vc = (u.max() + u.min()) / 2, (v.max() + v.min()) / 2
                idx[p.k].append((max(w, h), min(w, h), (uc * c - vc * sn, uc * sn + vc * c), ang % (math.pi / 2), p))
            elif p.k == "a" and p.c:
                idx["a"].append((2 * p.r, 2 * p.r, p.c, 0.0, p))
            elif p.k == "l" and len(p.pts) == 2:
                idx["l"].append((p.length(), 0.0, p.center, math.atan2(p.pts[1][1] - p.pts[0][1], p.pts[1][0] - p.pts[0][0]) % (math.pi / 2), p))
        C = np.array([p.center for p in P])
        ctree = cKDTree(C)
        Tx = np.array([(t.x, t.y) for t in s.texts]) if s.texts else np.zeros((0, 2))
        cache = {}
        kbase = 1.0
        ls = getattr(self, "legend_scale", None)
        ks = [1.0] + ([ls] if ls and abs(ls - 1) > 0.05 else [])
        cand = []
        for e in T:
            t = e["tmpl"]
            _, (k0, a1, a2), off = t.anchors[0]
            pool = idx.get(k0, [])
            for d1, d2, c, ang, p in pool:
                for k in ks:
                    if abs(d1 - a1 * k) > 0.09 * a1 * k + 4 or abs(d2 - a2 * k) > 0.12 * a1 * k + 4:
                        continue
                    key = (round(c[0], 1), round(c[1], 1), round(t.size * k, 0))
                    if key not in cache:
                        R = 0.8 * t.size * k + 30
                        near = [P[i] for i in ctree.query_ball_point(c, R + 0.75 * t.size * k)]
                        near = [q for q in near if q.size <= 1.35 * t.size * k]
                        pts = sample(near, t.size * k / 45) if near else np.zeros((0, 2))
                        if len(pts):
                            pts = pts[np.hypot(pts[:, 0] - c[0], pts[:, 1] - c[1]) < R]
                        cache[key] = (cKDTree(pts) if len(pts) >= 5 else None, pts)
                    tree, pts = cache[key]
                    if tree is None:
                        continue
                    sc, rot, mir = t.score(tree, pts, c, k, ang)
                    if sc < 0.72 and t.ink > 4 and k0 in ("c", "l", "a"):
                        sc, rot, mir = t.score(tree, pts, c, k, ang, True)
                    if sc < 0.74:
                        continue
                    o = t._o
                    if self._skip_region(*o):
                        continue
                    # 글자 단서
                    if len(Tx):
                        nt = {re.sub(r"\s", "", s.texts[i].s).upper() for i in np.nonzero(np.hypot(Tx[:, 0] - o[0], Tx[:, 1] - o[1]) < 0.9 * t.size * k + 180)[0]}
                    else:
                        nt = set()
                    if t.letters:
                        sc = min(1.0, sc * 1.05) if t.letters & nt else sc * 0.86
                    cand.append((sc, e, o, rot, t.size * k, p, mir))
        from shapely.geometry import Point
        from shapely.ops import unary_union
        from shapely.prepared import prep
        solid = None
        if self.a is not None and not self.a.walls.is_empty:
            solid = prep(unary_union([self.a.walls] + [q["poly"].buffer(30) for q in self.a.openings if q["kind"] == "window"]))
        for sc, e, o, rot, size, p, mir in cand:
            if solid is not None and kb.CATALOG.get(e["type"] or "unknown", kb.CATALOG["unknown"])[3] == "ceiling" and solid.contains(Point(o)):
                continue                                          # 벽·창 속에 천장 기구가 있을 수 없다
            if sc >= 0.76:
                self._hit(e, o, rot, size, round(sc, 3), "범례 모양 일치", s.raw.tops[p.top][0] if p.top >= 0 and p.top < len(s.raw.tops) else None, None, mirror=mir, sure=sc >= 0.86 or str(e.get("key")).startswith("taught:"))

    def _drop_false_walls(self):
        from shapely.geometry import MultiPolygon, Point
        if not self.unwall or self.a is None or self.a.walls.is_empty:
            return
        L = [g for g in self.a.walls.geoms if not any(q.contains(g.centroid) and g.intersection(q).area > 0.8 * g.area for q in self.unwall)]
        if L and len(L) < len(self.a.walls.geoms):
            self.a.walls = MultiPolygon(L)
            self.a.strips = [t for t in self.a.strips if self.a.walls.distance(Point(*self.a._xy(t, (t["u0"] + t["u1"]) / 2))) < 1]

    def _image_search(self):
        """스캔 도면: 범례에서 오려 낸 기호 그림을 평면도 이미지에서 찾는다 (4방향 회전 + 대칭)"""
        import cv2
        from shapely.geometry import Point, box
        from shapely.prepared import prep
        s = self.s
        g = getattr(s.raw, "gray", None)
        if g is None:
            return
        H = g.shape[0]
        ink = (s.raw.ink > 0).astype(np.uint8)
        kr = np.ones((5, 5), np.uint8)
        k, (ox, oy) = s.mm, s.origin
        for t in s.raw.texts:                                      # 읽어 낸 글자는 기호가 아니다
            if len(t.s) >= 2 and re.search(r"[가-힣]|\d,\d{3}|[A-Z]{2}", t.s):
                b = t.bb
                ink[max(0, int(H - b[3]) - 2):int(H - b[1]) + 2, max(0, int(b[0]) - 2):int(b[2]) + 2] = 0
        X0, Y0 = 0, 0
        if self.a is not None and self.a.outline:                 # 건물 주변만 살핀다
            bx = [o.bounds for o in self.a.outline]
            m = 2600 / k
            X0 = max(0, int(min(b[0] for b in bx) / k + ox - m)); X1 = int(max(b[2] for b in bx) / k + ox + m)
            Y0 = max(0, int(H - max(b[3] for b in bx) / k - oy - m)); Y1 = int(H - min(b[1] for b in bx) / k - oy + m)
            ink = np.ascontiguousarray(ink[Y0:Y1, X0:X1])
        F1 = ink.astype(np.float32)
        F2 = cv2.dilate(ink, kr).astype(np.float32)               # 2픽셀 어긋남 허용
        FB = cv2.GaussianBlur(ink.astype(np.float32), (5, 5), 1.0)
        solid = prep(self.a.walls.buffer(-20)) if self.a is not None and not self.a.walls.is_empty else None
        if self.a is not None and self.a.outline:
            from shapely.ops import unary_union
            area = prep(unary_union(self.a.outline).buffer(2500))
        else:
            area = None
        for e in self.legend:
            im = e.get("img")
            if im is None:
                continue
            f = e["img_mm"] / k * getattr(self, "legend_scale", 1.0)
            t0 = (im > 0).astype(np.uint8)
            if abs(f - 1) > 0.02:
                t0 = (cv2.resize(t0 * 255, None, fx=f, fy=f, interpolation=cv2.INTER_AREA) > 90).astype(np.uint8)
            if min(t0.shape) < 8 or t0.sum() < 30:
                continue
            seen, sym = [], []
            for m in (0, 1):
                for r in range(4):
                    t = np.ascontiguousarray(np.rot90(np.fliplr(t0) if m else t0, r))
                    dt = cv2.dilate(t, kr)
                    if any(q.shape == t.shape and (t & q).sum() > 0.985 * t.sum() for q in sym):
                        continue
                    sym.append(dt)
                    n = float(t.sum())
                    cT = cv2.matchTemplate(F2, t.astype(np.float32), cv2.TM_CCORR) / n          # 기호 선이 도면에 있는 비율
                    if cT.max() < 0.94:
                        continue
                    hit = cv2.matchTemplate(F1, dt.astype(np.float32), cv2.TM_CCORR)
                    tot = cv2.matchTemplate(F1, np.ones(t.shape, np.float32), cv2.TM_CCORR)
                    cC = hit / np.maximum(tot, 1)                                               # 그 자리에 다른 선이 적은 비율
                    dense = max(t.shape) <= 34
                    R = np.where(cT > (0.985 if dense else 0.94), np.sqrt(np.clip(cT, 0, 1) * np.clip(cC, 0, 1)), 0).astype(np.float32)
                    tb = cv2.GaussianBlur(cv2.copyMakeBorder(t.astype(np.float32), 4, 4, 4, 4, cv2.BORDER_CONSTANT), (5, 5), 1.0)
                    if FB.shape[0] <= tb.shape[0] or FB.shape[1] <= tb.shape[1]:
                        continue
                    nc = np.full_like(R, -1)
                    q = cv2.matchTemplate(FB, tb, cv2.TM_CCOEFF_NORMED)
                    nc[4:4 + q.shape[0], 4:4 + q.shape[1]] = q[:nc.shape[0] - 4, :nc.shape[1] - 4]
                    full = cT >= 0.985                                                          # 기호 선이 하나도 빠지지 않았으면 배선·벽선이 겹쳐 있어도 인정
                    R[~((full & (nc >= (0.60 if dense else 0.42))) | ((nc >= 0.55) & (cT >= 0.95)))] = 0   # 주변 여백까지 닮았는지
                    if dense:
                        R = 0.6 * R + 0.4 * np.clip(nc, 0, 1) * (R > 0)
                    th = np.where(full, 0.74, 0.82) if not dense else 0.76
                    Q = np.where((R >= th) & (R > 0), R + 0.6 * nc, 0).astype(np.float32)          # 비슷한 자리 여럿 중 주변까지 가장 잘 맞는 한 점
                    pk = cv2.dilate(Q, np.ones((11, 11), np.uint8))
                    for y, x in zip(*np.nonzero((Q > 0) & (Q == pk))):
                        cx, cy = X0 + x + t.shape[1] / 2, Y0 + y + t.shape[0] / 2
                        seen.append((float(R[y, x]), (cx - ox) * k, (H - cy - oy) * k, r * math.pi / 2, bool(m), (float(cT[y, x]), float(cC[y, x]), float(nc[y, x]))))
            if len(seen) > 24 and float(np.median([q[5][2] for q in seen])) < 0.5:       # 너무 단순해 아무 데나 맞는 그림(잘못 오려진 범례)
                seen = [q for q in seen if q[5][2] >= 0.62]
            for sc, X, Y, rot, mir, mt in seen:
                pt = Point(X, Y)
                if self._skip_region(X, Y) or area is not None and not area.contains(pt):
                    continue
                inw = solid is not None and solid.contains(pt)
                if inw and not (mt[0] >= 0.985 and mt[1] >= 0.86 and mt[2] >= 0.72):
                    continue
                self._hit(e, (X, Y), rot, max(t0.shape) * k, round(sc, 3), "스캔 이미지 기호 대조", None, None, mirror=mir, sure=sc >= 0.86 or str(e.get("key")).startswith("taught:"))
                self.hits[-1]["m"] = (*mt, int(t0.sum()))
                if inw:                                               # 조명 테두리를 벽으로 잘못 읽은 자리
                    w2, h2 = (t0.shape[1], t0.shape[0]) if abs(math.sin(rot)) < 0.5 else (t0.shape[0], t0.shape[1])
                    self.unwall.append(box(X - w2 * k / 2 - 60, Y - h2 * k / 2 - 60, X + w2 * k / 2 + 60, Y + h2 * k / 2 + 60))


    def _fallback(self, used, smax):
        s = self.s
        lib = {e["code"]: e for e in library() if e["code"]}
        groups = defaultdict(list)
        for i, ins in s.insts.items():
            if i in used or ins.name.startswith("*") and ins.name[1:2] in ("D", "T"):
                continue
            b = ins.bb
            size = max(b[2] - b[0], b[3] - b[1])
            if not 60 <= size <= smax or any(h["inst"] == ins.parent and ins.parent >= 0 for h in self.hits):
                continue
            c = ((b[0] + b[2]) / 2, (b[1] + b[3]) / 2)
            if self._skip_region(*c) or any(math.dist(c, (h["x"], h["y"])) < 0.35 * max(h["size"], size) for h in self.hits):
                continue
            groups[ins.name].append((i, ins, c, size))
        for name, L in groups.items():
            if re.search(r"DOOR|WIN|문|창|GRID|축|TITLE|도곽|FURN|CHAIR|DESK|TABLE|SINK|TOILET|세면|변기|HATCH|TREE|ARROW|NORTH|방위|화살|LEVEL|_DOT|_OPEN|ARCHTICK|OBLIQUE|XREF|COLUMN|기둥|SECTION|CAR\b", name, re.I):
                continue
            code = re.sub(r"[\s_\-]", "", name).upper()
            m = lib.get(code)
            c = (m["type"], m["params"]) if m else kb.classify_name(re.sub(r"[_\-$]", " ", name), block=True)
            if c:
                e = {"name": m["name"] if m else name, "spec": "", "type": c[0], "params": c[1], "height": None, "key": f"blk:{name}", "block": name, "nolegend": True}
                for i, ins, ct, size in L:
                    self._hit(e, ct, ins.rot, size, 0.7, "블록 이름으로 추정(범례에 없음)", ins.handle, ins.bb, inst=i, sure=False)
            elif self.s.disc in ("전기", "통신", "소방") and len(L) >= 1:
                # 표준 기호 사전과 모양 비교 → 후보만 제시
                self.unknown.append({"block": name, "n": len(L), "at": [(round(c[0]), round(c[1]), round(z)) for _, _, c, z in L[:200]], "suggest": self._suggest([p for p in s.prims if p.inst == L[0][0] and p.k != "x"])})

    def _suggest(self, prims, top=3):
        if not prims:
            return []
        t = Template(prims)
        if not t.anchors:
            return []
        out = []
        pts = t.P
        tree = cKDTree(pts)
        for e in library():
            q = e["tmpl"]
            if abs(q.w / q.size - t.w / t.size) + abs(q.h / q.size - t.h / t.size) > 0.25 and abs(q.h / q.size - t.w / t.size) + abs(q.w / q.size - t.h / t.size) > 0.25:
                continue
            sv = q.anchors
            q.anchors = [(1, ("x", 0, 0), (0.0, 0.0))]
            sc, _, _ = q.score(tree, pts, (0.0, 0.0), t.size / q.size)
            q.anchors = sv
            if sc > 0.7:
                out.append((sc, e["type"], e["params"], e["name"]))
        out.sort(key=lambda x: -x[0])
        seen, res = set(), []
        for sc, ty, p, nm in out:
            k = (ty, p.get("gang"))
            if k not in seen:
                seen.add(k)
                res.append({"type": ty, "params": p, "name": kb.disp(ty, p), "score": round(sc, 2)})
        return res[:top]

    def _nms(self):
        """같은 자리에 겹친 후보 중 가장 잘 맞는 것 하나만"""
        def rank(h):
            t = h["entry"].get("tmpl")
            d = kb.CATALOG.get(h["entry"].get("type") or "unknown", kb.CATALOG["unknown"])[1]
            same = 0.12 if d == self.s.disc or d == "공통" else 0.0      # 같은 모양이 전기·통신 범례에 다른 뜻으로 있을 때
            im = h.get("m")                                            # 스캔: 더 많은 선을 설명하는 기호가 우선(반쪽만 오려진 범례가 이기지 않게)
            more = 0.14 * math.log2(max(1.0, im[3] / 60)) + 0.25 * im[2] - (0 if h["entry"].get("type") else 0.12) if im else 0.0
            return h["score"] + (0.02 * min(t.ink, 12) if t else 0) + (0.2 if h["inst"] >= 0 else 0) + same + more
        L = sorted(self.hits, key=rank, reverse=True)
        keep = []
        for h in L:
            ok = True
            for g in keep:
                d = math.dist((h["x"], h["y"]), (g["x"], g["y"]))
                if d < 0.42 * max(h["size"], g["size"]) or d < 0.75 * min(h["size"], g["size"]):
                    ok = False
                    break
            if ok:
                keep.append(h)
        self.hits = keep
