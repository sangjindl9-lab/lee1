"""도면 분리 · 자동 분류 · 축척 판독.

- 한 CAD 파일에 여러 장이 배치되어 있으면 도면 테두리(A계열 비율)·표제란 단어로 나눈다. 테두리가 없으면 빈 공간을 기준으로 나눈다.
- 도면명/도면번호/공종/종류/층을 표제란·본문 문자로 판정한다.
- 축척은 (치수선 길이 ↔ 치수 숫자) 를 여러 개 비교해 다수결로 정한다. 근거가 부족하면 '가정'으로 남긴다.
"""
from __future__ import annotations

import math
import re
from collections import Counter, defaultdict

import numpy as np

from .cad import Prim, Raw, Text

PAPER = {"A0": (1189, 841), "A1": (841, 594), "A2": (594, 420), "A3": (420, 297), "A4": (297, 210)}
TITLE_WORDS = ["도면명", "도면번호", "공사명", "축척", "축적", "SCALE", "DRAWING", "DWG", "SHEET", "PROJECT", "설계", "제도", "검토", "승인", "DATE", "일자", "DRAWN", "CHECKED", "APPROVED", "TITLE"]

# (종류, 공종, 정규식, 점수)
TYPES = [
    ("도면목록", "공통", r"도면\s*목록|도면\s*리스트|DRAWING\s*LIST|INDEX", 10),
    ("전기범례", "전기", r"전기.{0,6}범\s*례|ELEC.{0,12}LEGEND", 11),
    ("통신범례", "통신", r"(통신|정보통신).{0,6}범\s*례|(COMM|TELE).{0,14}LEGEND", 11),
    ("범례", "공통", r"범\s*례|LEGEND|SYMBOL\s*LIST", 9),
    ("일반사항", "공통", r"일반\s*사항|특기\s*사항|주기\s*사항|GENERAL\s*NOTE", 8),
    ("분전반결선도", "전기", r"(분전반|PANEL|판넬|패널).{0,8}(결선도|회로도|SCHEDULE|일람표|리스트)|MCC.{0,6}결선", 11),
    ("단선결선도", "전기", r"단선\s*결선도|SINGLE\s*LINE|ONE\s*LINE|수변전.{0,8}결선", 11),
    ("CCTV평면도", "통신", r"CCTV.{0,14}(평면|배치|배관|설비|PLAN|LAYOUT)|SECURITY.{0,8}PLAN|영상\s*감시.{0,8}평면|방범.{0,8}평면", 10),
    ("방송평면도", "통신", r"(방송|스피커|전관방송).{0,14}평면|PA\s*(SYSTEM)?.{0,6}PLAN", 10),
    ("출입통제평면도", "통신", r"출입\s*(통제|관리|보안).{0,10}평면|ACCESS\s*CONTROL.{0,6}PLAN", 10),
    ("소방전기평면도", "소방", r"(소방|자동화재|화재탐지|유도등|비상방송).{0,14}평면|FIRE\s*ALARM.{0,8}PLAN", 10),
    ("전등평면도", "전기", r"(전등|조명)\s*(설비)?\s*.{0,6}(평면|배치|배선)|LIGHTING.{0,12}PLAN", 10),
    ("전열평면도", "전기", r"(전열|콘센트)\s*(설비)?\s*.{0,6}(평면|배치|배선)|(RECEPTACLE|OUTLET|POWER\s*OUTLET).{0,12}PLAN", 10),
    ("동력평면도", "전기", r"동력\s*(설비)?\s*.{0,6}(평면|배치)|(MOTOR|POWER).{0,10}PLAN", 9),
    ("간선평면도", "전기", r"(간선|트레이)\s*(설비)?\s*.{0,8}(평면|배치)|(FEEDER|TRAY).{0,10}PLAN", 10),
    ("통신평면도", "통신", r"(통신|전화|LAN|데이터|구내통신|통합배선|TV|AV)\s*(설비)?\s*.{0,8}(평면|배치|배관)|(COMM|TELE|DATA|LAN).{0,14}PLAN", 9),
    ("계통도", "공통", r"계통도|RISER|SYSTEM\s*DIAGRAM|구성도", 9),
    ("옥외배관평면도", "전기", r"옥외.{0,14}(배관|평면|배치)|외부\s*간선|SITE.{0,8}(ELEC|PLAN)", 8),
    ("옥외배관평면도", "공통", r"^\s*((건물|단지|시설물?|전체|대지)\s*)?배\s*치\s*도\s*(\(.*\))?\s*$|단지\s*(계획|배치)\s*도|PLOT\s*PLAN", 8),
    ("천장평면도", "건축", r"천[장정]\s*(평면|배치)도?|REFLECTED\s*CEILING|\bRCP\b", 10),
    ("구조평면도", "구조", r"구조\s*평면|(기둥|보)\s*배치|FRAMING\s*PLAN|STRUCT.{0,10}PLAN", 10),
    ("단면도", "건축", r"단면도|\bSECTION\b", 8),
    ("입면도", "건축", r"입면도|ELEVATION|FACADE", 8),
    ("상세도", "공통", r"상세도|DETAIL", 7),
    ("평면도", "건축", r"평면도|평\s*면|FLOOR\s*PLAN|\bPLAN\b|LEVEL\s*(GROUND|\d)", 6),
]
PLAN_TYPES = {"평면도", "전등평면도", "전열평면도", "동력평면도", "간선평면도", "통신평면도", "CCTV평면도", "방송평면도", "출입통제평면도",
              "소방전기평면도", "천장평면도", "구조평면도", "옥외배관평면도"}
LEGEND_TYPES = {"전기범례", "통신범례", "범례", "일반사항"}


class Sheet:
    """분석 단위인 도면 한 장. 좌표는 도면 왼쪽 아래를 0으로 하는 실제 mm."""

    def __init__(self, raw: Raw, box, prims, texts, insts):
        self.raw, self.box = raw, box
        self.prims: list[Prim] = prims
        self.texts: list[Text] = texts
        self.insts: dict[int, object] = insts
        self.styles = raw.styles
        self.mm = raw.unit_mm or 1.0
        self.scale_basis, self.scale_conf = "", 0.0
        self.title = self.number = None
        self.type, self.disc, self.floor = "기타", "공통", None
        self.type_score = 0
        self.scale_den = None
        self.paper = None
        self.framed = False
        self.title_box = None

    def localize(self):
        """원본 좌표 → 도면 로컬 mm"""
        x0, y0 = self.box[0], self.box[1]
        k = self.mm
        off = np.array([x0, y0])
        P = []
        for p in self.prims:
            q = Prim(p.k, (p.pts - off) * k, p.sty, p.inst, p.top, ((p.c[0] - x0) * k, (p.c[1] - y0) * k) if p.c else None, p.r * k)
            P.append(q)
        T = [Text(t.s, (t.x - x0) * k, (t.y - y0) * k, t.h * k, t.ang, t.w * k, t.sty, t.inst, t.top, t.tag) for t in self.texts]
        I = {}
        for i, s in self.insts.items():
            from .cad import Inst
            n = Inst(s.name, (s.x - x0) * k, (s.y - y0) * k, s.rot, s.sx, s.sy, s.attrs, s.parent, s.top, s.sty, s.handle)
            b = s.bb
            n.bb = ((b[0] - x0) * k, (b[1] - y0) * k, (b[2] - x0) * k, (b[3] - y0) * k)
            n.n = s.n
            I[i] = n
        self.prims, self.texts, self.insts = P, T, I
        self.w, self.h = (self.box[2] - x0) * k, (self.box[3] - y0) * k
        self.origin = (x0, y0)
        return self


# ---------------------------------------------------------------- 분리
def _rects(prims):
    """축에 나란한 큰 사각형 후보: 닫힌 폴리라인 + 선 4개로 그린 테두리"""
    out = []
    for p in prims:
        if p.k in ("p",) and 4 <= len(p.pts) <= 6:
            w, h = p.bb[2] - p.bb[0], p.bb[3] - p.bb[1]
            if w <= 0 or h <= 0:
                continue
            a = 0.0
            q = p.pts
            a = abs(float(np.dot(q[:-1, 0], q[1:, 1]) - np.dot(q[1:, 0], q[:-1, 1]))) / 2
            if a > 0.97 * w * h:
                out.append(p.bb)
    H, V = [], []
    for p in prims:
        if p.k not in ("l", "p"):
            continue
        d = np.diff(p.pts, axis=0)
        for i in range(len(d)):
            L = math.hypot(d[i, 0], d[i, 1])
            if L <= 0:
                continue
            a, b = p.pts[i], p.pts[i + 1]
            if abs(d[i, 1]) < 1e-3 * L:
                H.append((min(a[0], b[0]), max(a[0], b[0]), (a[1] + b[1]) / 2))
            elif abs(d[i, 0]) < 1e-3 * L:
                V.append((min(a[1], b[1]), max(a[1], b[1]), (a[0] + b[0]) / 2))
    H.sort(key=lambda s: s[0] - s[1])
    H = H[:400]
    V.sort(key=lambda s: s[0] - s[1])
    V = V[:600]
    groups = defaultdict(list)
    for a, b, y in H:
        g = max((b - a) * 0.002, 1e-9)
        groups[(round(a / g / 2), round((b - a) / g / 2))].append((a, b, y))
    for g in groups.values():
        ys = sorted({s[2] for s in g})
        if len(ys) < 2:
            continue
        a, b = g[0][0], g[0][1]
        w = b - a
        for i in range(len(ys)):
            for j in range(i + 1, len(ys)):
                h = ys[j] - ys[i]
                if not 1.2 < w / max(h, 1e-9) < 1.75 and not 1.2 < h / max(w, 1e-9) < 1.75:
                    continue
                tol = 0.004 * w
                l = any(abs(v[2] - a) < tol and v[0] <= ys[i] + tol and v[1] >= ys[j] - tol for v in V)
                r = any(abs(v[2] - b) < tol and v[0] <= ys[i] + tol and v[1] >= ys[j] - tol for v in V)
                if l and r:
                    out.append((a, ys[i], b, ys[j]))
    return out


def split_sheets(raw: Raw) -> list[Sheet]:
    P = [p for p in raw.prims if p.k != "x"]
    if not P and not raw.texts:
        return []
    C = np.array([p.center for p in P]) if P else np.zeros((0, 2))
    TT = np.array([(t.x, t.y) for t in raw.texts]) if raw.texts else np.zeros((0, 2))
    if raw.kind != "dxf":
        b = raw.image and (raw.image["x0"], raw.image["y0"], raw.image["x1"], raw.image["y1"]) or (min(p.bb[0] for p in P), min(p.bb[1] for p in P), max(p.bb[2] for p in P), max(p.bb[3] for p in P))
        s = _make(raw, b)
        s.framed = True
        return [s]
    frames = []
    for b in {tuple(round(v, 3) for v in r) for r in _rects(P)}:
        w, h = b[2] - b[0], b[3] - b[1]
        if h <= 0 or not (1.22 < w / h < 1.75 or 1.22 < h / w < 1.6):
            continue
        n = int(((C[:, 0] > b[0]) & (C[:, 0] < b[2]) & (C[:, 1] > b[1]) & (C[:, 1] < b[3])).sum())
        ti = (TT[:, 0] > b[0]) & (TT[:, 0] < b[2]) & (TT[:, 1] > b[1]) & (TT[:, 1] < b[3]) if len(TT) else np.zeros(0, bool)
        if n < 5 or ti.sum() < 3 or (n < 12 and ti.sum() < 6):
            continue
        m = 0.12 * max(w, h)
        ring = int(((C[:, 0] > b[0] - m) & (C[:, 0] < b[2] + m) & (C[:, 1] > b[1] - m) & (C[:, 1] < b[3] + m)).sum()) - n
        words = " ".join(raw.texts[i].s for i in np.nonzero(ti)[0]).upper()
        kw = sum(1 for k in TITLE_WORDS if k in words)
        frames.append({"b": b, "n": n, "ring": ring, "kw": kw, "a": w * h, "w": w})
    frames.sort(key=lambda f: -f["a"])
    keep = []
    for f in frames:
        b = f["b"]
        inside = [k for k in keep if k["b"][0] - 1e-6 <= b[0] and k["b"][1] - 1e-6 <= b[1] and k["b"][2] + 1e-6 >= b[2] and k["b"][3] + 1e-6 >= b[3]]
        if inside:
            continue
        # 여러 장을 한꺼번에 감싼 사각형은 버린다
        kids = [g for g in frames if g is not f and g["kw"] >= 2 and g["a"] < 0.45 * f["a"] and b[0] <= g["b"][0] and b[1] <= g["b"][1] and b[2] >= g["b"][2] and b[3] >= g["b"][3]]
        if len(kids) >= 2:
            continue
        if f["kw"] >= 2 or f["ring"] <= 0.02 * f["n"]:
            keep.append(f)
    if keep:
        big = max(f["a"] for f in keep)
        same = Counter(round(math.log(f["w"]), 1) for f in keep)
        keep = [f for f in keep if f["kw"] >= 2 or f["a"] > 0.2 * big or same[round(math.log(f["w"]), 1)] >= 2]
    sheets = []
    used = np.zeros(len(P), bool)
    for f in keep:
        b = f["b"]
        m = 0.004 * (b[2] - b[0])
        s = _make(raw, (b[0] - m, b[1] - m, b[2] + m, b[3] + m))
        s.framed = True
        used |= (C[:, 0] > b[0] - m) & (C[:, 0] < b[2] + m) & (C[:, 1] > b[1] - m) & (C[:, 1] < b[3] + m)
        sheets.append(s)
    rest = np.nonzero(~used)[0]
    if len(rest) >= max(40, 0.0 if not keep else 0.15 * len(P)):
        for box in _clusters([P[i] for i in rest]):
            s = _make(raw, box)
            if len(s.prims) >= 25:
                sheets.append(s)
    if not sheets:
        xs = np.array([p.bb for p in P])
        sheets = [_make(raw, (xs[:, 0].min(), xs[:, 1].min(), xs[:, 2].max(), xs[:, 3].max()))]
    sheets.sort(key=lambda s: (-round(s.box[3] / max(s.box[3] - s.box[1], 1e-9)), s.box[0]))
    return sheets


def _clusters(P):
    """테두리가 없는 도면: 넓은 빈 공간으로 나눈다. 축선·치수선처럼 길게 지나가는 선은 이어 붙이는 데 쓰지 않는다."""
    import cv2
    B = np.array([p.bb for p in P])
    lo, hi = np.percentile(B[:, :2], 1, axis=0), np.percentile(B[:, 2:], 99, axis=0)
    span = max(hi - lo) if max(hi - lo) > 0 else 1.0
    N = 500
    s = N / (span * 1.1)
    org = lo - 0.05 * span
    im = np.zeros((N + 2, N + 2), np.uint8)
    for p, b in zip(P, B):
        if b[0] < org[0] or b[1] < org[1] or b[2] > hi[0] + 0.05 * span or b[3] > hi[1] + 0.05 * span:
            continue
        if p.k in ("l", "d") and len(p.pts) <= 2 and p.size > 0.22 * span:
            continue
        x0, y0, x1, y1 = (int((b[0] - org[0]) * s), int((b[1] - org[1]) * s), int((b[2] - org[0]) * s), int((b[3] - org[1]) * s))
        cv2.rectangle(im, (x0, y0), (x1, y1), 255, 1)
    im = cv2.morphologyEx(im, cv2.MORPH_CLOSE, np.ones((9, 9), np.uint8))
    n, lab, st, _ = cv2.connectedComponentsWithStats(im, connectivity=8)
    boxes = [[org[0] + x / s, org[1] + y / s, org[0] + (x + w) / s, org[1] + (y + h) / s] for x, y, w, h, a in st[1:]]
    ctr = np.array([p.center for p in P])
    def count(b):
        return int(((ctr[:, 0] >= b[0]) & (ctr[:, 0] <= b[2]) & (ctr[:, 1] >= b[1]) & (ctr[:, 1] <= b[3])).sum())
    def merge(bs, ov):
        ch = True
        while ch:
            ch = False
            for i in range(len(bs)):
                for j in range(i + 1, len(bs)):
                    a, b = bs[i], bs[j]
                    ix = min(a[2], b[2]) - max(a[0], b[0])
                    iy = min(a[3], b[3]) - max(a[1], b[1])
                    sm = min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1]))
                    if ix > 0 and iy > 0 and ix * iy > ov * sm:
                        bs[i] = [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]
                        bs.pop(j)
                        ch = True
                        break
                if ch:
                    break
        return bs
    boxes = merge(boxes, 0.15)
    info = [(count(b), b) for b in boxes]
    top = max((c for c, _ in info), default=0)
    main = [b for c, b in info if c >= max(25, 0.04 * top) and (b[2] - b[0]) * (b[3] - b[1]) > 0.004 * span * span]
    if not main:
        return [(lo[0], lo[1], hi[0], hi[1])]
    # 작은 조각(제목·축번호·치수)은 가장 가까운 본체에 붙인다
    out = [list(b) for b in main]
    for c, b in info:
        if b in main:
            continue
        cx, cy = (b[0] + b[2]) / 2, (b[1] + b[3]) / 2
        d = [math.hypot(max(m[0] - cx, 0, cx - m[2]), max(m[1] - cy, 0, cy - m[3])) for m in main]
        i = int(np.argmin(d))
        if d[i] < 0.10 * span:
            o = out[i]
            nb = [min(o[0], b[0]), min(o[1], b[1]), max(o[2], b[2]), max(o[3], b[3])]
            if not any(k != i and min(nb[2], m[2]) > max(nb[0], m[0]) and min(nb[3], m[3]) > max(nb[1], m[1]) for k, m in enumerate(main)):
                out[i] = nb
    return [tuple(b) for b in out]


def _make(raw: Raw, box) -> Sheet:
    x0, y0, x1, y1 = box
    prims = []
    for p in raw.prims:
        cx, cy = p.center
        if x0 <= cx <= x1 and y0 <= cy <= y1:
            prims.append(p)
    texts = [t for t in raw.texts if x0 <= t.x <= x1 and y0 <= t.y <= y1]
    insts = {i: s for i, s in enumerate(raw.insts) if s.n and x0 <= (s.bb[0] + s.bb[2]) / 2 <= x1 and y0 <= (s.bb[1] + s.bb[3]) / 2 <= y1}
    return Sheet(raw, box, prims, texts, insts)


def paper_sheets(paper: Raw, model: Raw) -> list[Sheet]:
    """배치공간: 가장 큰 뷰포트가 보여 주는 모델 영역 + 배치공간의 표제란 문자로 도면을 만든다."""
    vps = getattr(paper, "viewports", [])
    if not vps:
        return []
    v = max(vps, key=lambda v: v["w"] * v["h"])
    k = v["k"]
    box = (v["mx"] - v["w"] / 2 / k, v["my"] - v["h"] / 2 / k, v["mx"] + v["w"] / 2 / k, v["my"] + v["h"] / 2 / k)
    s = _make(model, box)
    if len(s.prims) < 25:
        return []
    s.framed = True
    s.paper_texts = [t.s for t in paper.texts]  # type: ignore[attr-defined]
    s.layout_name = paper.name  # type: ignore[attr-defined]
    s.layout_k = k  # type: ignore[attr-defined]
    return [s]


# ---------------------------------------------------------------- 문자 정리·분류
FLOOR_PAT = [
    (re.compile(r"지하\s*(\d+)\s*층"), lambda m: -int(m[1])),
    (re.compile(r"\bB\s*(\d)\s*F?\b", re.I), lambda m: -int(m[1])),
    (re.compile(r"(?:지상\s*)?(\d{1,2})\s*층"), lambda m: int(m[1])),
    (re.compile(r"\b(\d{1,2})\s*F(?:L|LOOR)?\b", re.I), lambda m: int(m[1])),
    (re.compile(r"\b(\d{1,2})(?:ST|ND|RD|TH)\s*FL", re.I), lambda m: int(m[1])),
    (re.compile(r"LEVEL\s*GROUND|GROUND\s*FL|\bGF\b", re.I), lambda m: 1),
    (re.compile(r"옥탑|PENT\s*HOUSE|\bPH\b", re.I), lambda m: 91),
    (re.compile(r"옥상|지붕|ROOF", re.I), lambda m: 90),
    (re.compile(r"옥외", re.I), lambda m: OUT),
    (re.compile(r"기준층|TYPICAL", re.I), lambda m: 2),
]
DNO = re.compile(r"^[A-Z]{1,3}\s*[-_.]?\s*[A-Z]{0,2}\s*[-_.]?\s*\d{1,4}(?:\s*[-_.]\s*\d{1,4})?[A-Z]?$")
SCALE = re.compile(r"1\s*[/:：]\s*(\d{2,4})\b")


def floor_of(s: str):
    for rx, f in FLOOR_PAT:
        m = rx.search(s)
        if m:
            return f(m)
    return None


def floors_of(s: str) -> list[int]:
    """'1,2층' / '3~5층' 처럼 여러 층을 함께 나타낸 도면명"""
    m = re.search(r"(\d{1,2})\s*[~∼-]\s*(\d{1,2})\s*층", s)
    if m and 0 < int(m[2]) - int(m[1]) < 40:
        return list(range(int(m[1]), int(m[2]) + 1))
    m = re.search(r"((?:\d{1,2}\s*[,·]\s*)+\d{1,2})\s*층", s)
    if m:
        return [int(v) for v in re.findall(r"\d{1,2}", m[1])]
    f = floor_of(s)
    return [f] if f is not None else []


OUT = 99                                                  # 옥외(대지) 도면: 층이 없다
OUT_RX = re.compile(r"옥외|외부\s*(통신|전기|전력|배관|간선|조명)|(?:^|\s|건물|단지|시설물?|전체|대지)배치도|단지\s*(계획|평면|배치)|부지\s*(계획|평면)|지중\s*(관로|배관|전선)|가로등|보안등|외등|인입\s*(관로|배관|평면)|조경|SITE\s*(PLAN|LAYOUT)|PLOT\s*PLAN", re.I)
OUT_NOT = re.compile(r"(장비|기기|랙|기구|천[장정]|좌석|가구)\s*배치|상세|계통|결선|범례|단면|입면|일람|목록", re.I)


def is_outdoor(title):
    t = re.sub(r"(?<=[가-힣]) (?=[가-힣])", "", title or "")
    return bool(OUT_RX.search(t)) and not OUT_NOT.search(t)


def floor_name(f) -> str:
    if f is None:
        return "층 미확인"
    if f == OUT:
        return "옥외"
    if f == 90:
        return "옥상"
    if f == 91:
        return "옥탑"
    return f"지하{-f}층" if f < 0 else f"{f}층"


def merge_letters(texts: list[Text]) -> list[Text]:
    """'범   례'처럼 한 글자씩 떨어진 제목을 한 줄로 합친다."""
    out, used = [], set()
    singles = sorted([t for t in texts if len(t.s.strip()) <= 2], key=lambda t: (round(t.y / max(t.h, 1e-9)), t.x))
    for i, t in enumerate(singles):
        if id(t) in used or not re.search(r"[가-힣A-Z]", t.s):
            continue
        run = [t]
        for u in singles[i + 1:]:
            if abs(u.y - t.y) > 0.3 * t.h or abs(u.h - t.h) > 0.15 * t.h:
                continue
            if 0 < u.x - run[-1].x < 8 * t.h:
                run.append(u)
        if len(run) >= 3 and re.search(r"[가-힣]", "".join(r.s for r in run)):
            for r in run:
                used.add(id(r))
            x0, x1 = run[0].x - run[0].w / 2, run[-1].x + run[-1].w / 2
            out.append(Text("".join(r.s.strip() for r in run), (x0 + x1) / 2, t.y, t.h, 0.0, x1 - x0, t.sty))
    return out


def classify(s: Sheet, filename: str = ""):
    x0, y0, x1, y1 = s.box
    W, H = x1 - x0, y1 - y0
    texts = s.texts + merge_letters(s.texts)
    hmax = max((t.h for t in texts), default=1.0)
    hs = sorted(t.h for t in texts) or [1.0]
    hmed = hs[len(hs) // 2]
    cand = []                                   # (점수, 문자)
    label = [t for t in texts if re.search(r"도\s*면\s*명|DRAWING\s*(TITLE|NAME)|^TITLE|DWG\.?\s*TITLE", t.s, re.I)]
    lab_no = [t for t in texts if re.search(r"도\s*면\s*번\s*호|(DRAWING|DWG|SHEET)\.?\s*(NO|NUMBER)", t.s, re.I)]
    for t in texts:
        st = re.sub(r"\s+", " ", t.s.strip())
        if len(st) < 2:
            continue
        rx, ry = (t.x - x0) / W, (t.y - y0) / H
        score = 2.5 * t.h / hmax + (1.0 if t.h > 1.6 * hmed else 0)
        in_tb = (rx > 0.72 and ry < 0.45) or ry < 0.14 or rx > 0.86
        if in_tb:
            score += 1.2
        for L in label:
            if abs(t.x - L.x) < 0.14 * W and -0.10 * H < t.y - L.y < 0.03 * H and t is not L:
                score += 2.5
        cand.append((score, st, t))
    for st in getattr(s, "paper_texts", []):
        cand.append((3.0, st, None))
    best = None
    if s.raw.kind == "image":                         # OCR 은 한글 사이 공백이 제멋대로라 붙여서 비교
        cand = [(a, re.sub(r"(?<=[가-힣]) (?=[가-힣])", "", b), t) for a, b, t in cand]
    for score, st, t in cand:
        if len(st) > 60 or re.search(r"참조|참고|SEE|REFER|별도|KEY\s*PLAN", st, re.I):
            continue
        for typ, disc, rx, w in TYPES:
            if re.search(rx, st, re.I):
                v = score + w * 0.22
                if best is None or v > best[0]:
                    best = (v, typ, disc, st, t)
                break
    fn = re.sub(r"\.[A-Za-z]{3,4}$", "", filename)
    if best is None or best[0] < 2.4:
        for typ, disc, rx, w in TYPES:
            if re.search(rx, fn, re.I):
                best = (2.4, typ, disc, fn, None)
                break
    if best:
        s.type, s.disc, s.title, s.type_score = best[1], best[2], best[3], round(min(1.0, best[0] / 6), 2)
    # 층: 도면명 > 표제란 큰 글씨 > 파일명
    fl = floors_of(s.title or "")
    if not fl:
        for score, st, t in sorted(cand, key=lambda c: -c[0])[:12]:
            fl = floors_of(st) if len(st) < 40 and score > 2.0 else []
            if fl and fl[0] >= 90 and not re.search(r"평면|PLAN|층", st, re.I):
                fl = []
            if fl:
                break
    if not fl:
        fl = floors_of(fn)
    if is_outdoor(s.title) and not floors_of(s.title or ""):
        fl = [OUT]
        if s.type in ("기타", "평면도"):
            s.type, s.disc = "옥외배관평면도", s.disc if s.disc in ("전기", "통신") else "공통"
    s.floors = fl
    s.floor = fl[0] if fl else None
    if s.raw.kind == "image" and (best is None or s.type == "기타") and s.floors and any(re.search(r"C\s?C\s?T\s?V|ccrv|[Cc]{2}[Tt7]V", t.s) for t in texts):   # 스캔에서 'CCTV'만 읽힌 표제
        s.type, s.disc, s.title, s.type_score = "CCTV평면도", "통신", f"{floor_name(s.floors[0])} CCTV설비 평면도", 0.5
    # 도면번호
    nos = []
    for t in texts:
        st = t.s.strip().upper()
        if DNO.match(st) and re.search(r"\d", st) and len(st) <= 14:
            rx, ry = (t.x - x0) / W, (t.y - y0) / H
            v = rx - ry + (0.6 if "-" in st else 0)
            for L in lab_no:
                d = math.hypot(t.x - L.x, t.y - L.y) / W
                if d < 0.12:
                    v += 3 - 10 * d
            if (rx > 0.6 and ry < 0.4 and "-" in st) or v > 2:
                nos.append((v, re.sub(r"\s", "", st)))
    if nos:
        s.number = max(nos)[1]
    # 표제란 축척
    dens = []
    alltx = [(t.s, (t.x - x0) / W, (t.y - y0) / H) for t in texts] + [(st, 0.9, 0.1) for st in getattr(s, "paper_texts", [])]
    for st, rx, ry in alltx:
        for m in SCALE.finditer(st):
            d = int(m[1])
            pm = re.search(r"A([0-4])\s*[:=]?\s*$", st[:m.start()].strip().upper())
            near = pm or rx > 0.6 and ry < 0.45 or ry < 0.12 or re.search(r"축\s*척|SCALE", st, re.I)
            if d in (10, 15, 20, 25, 30, 40, 50, 60, 75, 80, 100, 120, 125, 150, 200, 250, 300, 400, 500, 600, 800, 1000, 1200, 1500, 2000) or near and d % 5 == 0 and 10 <= d <= 6000:      # A3 로 줄여 뽑은 1/225, 1/450 등
                dens.append((d, f"A{pm[1]}" if pm else None, rx > 0.6 and ry < 0.45 or ry < 0.12))
    s.scale_texts = dens
    # 공종 보정: 평면도인데 문자로 공종을 알 수 있을 때
    if s.type == "기타":
        joined = " ".join(t.s for t in texts).upper()
        if re.search(r"콘센트|스위치|분전반|조명|LED", joined) and s.floor is not None:
            s.type, s.disc, s.type_score = "전기설비평면도", "전기", 0.3
    return s


# ---------------------------------------------------------------- 축척
FT = re.compile(r"^(?:(\d+)\s*'\s*-?\s*)?(?:(\d+)(?:\s+(\d+)/(\d+))?\s*\")?$")
NUM = re.compile(r"^[±+]?\d{1,3}(?:,\d{3})+$|^\d{3,6}$|^\d{1,3}\.\d{1,3}\s*m$", re.I)


def dim_value_mm(st: str):
    st = st.strip().replace("㎜", "").replace("mm", "")
    if NUM.match(st):
        if st.lower().endswith("m"):
            return float(st[:-1]) * 1000
        v = float(st.replace(",", "").lstrip("±+"))
        return v if v >= 100 else None
    m = FT.match(st)
    if m and ("'" in st or '"' in st):
        ft, inch = int(m[1] or 0), int(m[2] or 0) + (int(m[3]) / int(m[4]) if m[3] else 0)
        v = ft * 304.8 + inch * 25.4
        return v if v > 100 else None
    return None


def estimate_scale(s: Sheet):
    """s.mm (도면단위 1 = 몇 mm) 을 정한다."""
    raw = s.raw
    x0, y0, x1, y1 = s.box
    votes = []
    for d in raw.dims:                       # CAD 치수 객체
        if x0 <= d["p1"][0] <= x1 and y0 <= d["p1"][1] <= y1 and d["value"] > 0:
            tx = d["text"] if d["text"] and "<>" not in d["text"] else d.get("shown", "")
            v = dim_value_mm(re.sub(r"\\[A-Za-z][^;]*;|[{}]", "", tx)) if tx else None
            if v:
                votes += [v / d["value"]] * 3
    # 치수선(평행한 선분) ↔ 숫자
    nums = []
    for t in s.texts:
        v = dim_value_mm(t.s)
        if v:
            nums.append((t, v))
    if nums:
        S = []
        for p in s.prims:
            if p.k in ("l", "d") and len(p.pts) == 2:
                S.append((*p.pts[0], *p.pts[1]))
        if S:
            S = np.array(S)
            mid = (S[:, :2] + S[:, 2:]) / 2
            dv = S[:, 2:] - S[:, :2]
            L = np.hypot(dv[:, 0], dv[:, 1])
            ang = np.arctan2(dv[:, 1], dv[:, 0])
            for t, v in nums[:1200]:
                par = np.abs(np.sin(ang - t.ang)) < 0.03
                ca, sa = math.cos(t.ang), math.sin(t.ang)
                dx, dy = mid[:, 0] - t.x, mid[:, 1] - t.y
                along = np.abs(dx * ca + dy * sa)
                perp = np.abs(-dx * sa + dy * ca)
                ok = par & (perp < 1.7 * t.h) & (along < 0.12 * L + 0.6 * t.h) & (L > 1.2 * t.h)
                for l in set(np.round(L[ok], 6).tolist()) if ok.any() else []:
                    votes.append(v / l)
    if len(votes) >= 3:
        lv = np.log(np.array(votes))
        lv = np.sort(lv)
        best, cnt = None, 0
        j = 0
        for i in range(len(lv)):              # 폭 0.6% 창에서 최다 득표
            while lv[i] - lv[j] > 0.006:
                j += 1
            if i - j + 1 > cnt:
                cnt, best = i - j + 1, float(np.median(lv[j:i + 1]))
        if cnt >= 3 and cnt >= 0.12 * len(votes):
            mm = math.exp(best)
            if 0.985 < mm < 1.015:
                mm = 1.0
            s.mm, s.scale_basis, s.scale_conf = mm, f"도면 치수 {cnt}개와 선 길이가 일치", min(0.99, 0.75 + 0.02 * cnt)
            _paper(s)
            return s
    _paper(s)
    if raw.kind == "dxf":
        if raw.unit_mm:
            s.mm, s.scale_basis, s.scale_conf = raw.unit_mm, "CAD 파일 단위 설정", 0.7
            w = max(x1 - x0, y1 - y0) * s.mm
            if w < 1500 and not s.scale_texts:                # 건물이 1.5m 보다 작다 → 단위 설정이 잘못됨
                s.scale_conf = 0.2
        else:
            s.mm, s.scale_basis, s.scale_conf = 1.0, "단위 표시 없음 → 1단위=1mm 로 가정", 0.35
        # 종이 크기로 그린 도면(테두리 폭이 841 등)이면 표제란 축척을 곱한다
        w = (x1 - x0) * s.mm
        for nm, (pw, ph) in PAPER.items():
            if s.framed and abs(w - pw) < 0.03 * pw or s.framed and abs(w - ph) < 0.03 * ph:
                d = _pick_den(s, nm)
                if d:
                    s.mm, s.scale_basis, s.scale_conf, s.paper = s.mm * d, f"표제란 축척 1/{d} ({nm} 용지)", 0.75, nm
                break
    else:
        unit = raw.unit_mm or 25.4 / 72
        d = _pick_den(s, s.paper)
        if d:
            s.mm, s.scale_basis, s.scale_conf = unit * d, f"표제란 축척 1/{d}" + (f" ({s.paper} 용지)" if s.paper else ""), 0.7
        else:
            s.mm, s.scale_basis, s.scale_conf = unit * 100, "축척을 찾지 못해 1/100 로 가정", 0.15
    _paper(s)
    return s


def _pick_den(s, paper):
    T = getattr(s, "scale_texts", [])
    if not T:
        return None
    for d, p, tb in T:
        if p and p == paper:
            return d
    tb = [d for d, p, b in T if b] or [d for d, p, b in T]
    return Counter(tb).most_common(1)[0][0]


def _paper(s):
    raw = s.raw
    if raw.kind == "dxf":
        w = (s.box[2] - s.box[0]) * s.mm
        dens = [d for d, _, _ in getattr(s, "scale_texts", [])]
        for nm, (pw, ph) in PAPER.items():
            for d in dens:
                if abs(w - pw * d) < 0.05 * pw * d:
                    s.paper, s.scale_den = nm, d
                    return
        for d in (100, 50, 200, 60, 150, 300, 30, 250, 400, 500, 80, 120, 600):
            for nm in ("A1", "A3"):
                if s.framed and abs(w - PAPER[nm][0] * d) < 0.02 * PAPER[nm][0] * d:
                    s.paper, s.scale_den = nm, d
                    return
    else:
        u = raw.unit_mm or 25.4 / 72
        w, h = (s.box[2] - s.box[0]) * u, (s.box[3] - s.box[1]) * u
        w, h = max(w, h), min(w, h)
        for nm, (pw, ph) in PAPER.items():
            if abs(w - pw) < 0.03 * pw and abs(h - ph) < 0.04 * ph:
                s.paper = nm
        s.scale_den = round(s.mm / u) if s.mm else None
