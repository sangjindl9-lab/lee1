"""PDF · 스캔 · 사진 도면 읽기 → Raw.

벡터 PDF: 선·곡선·글자를 그대로 가져온다(곡선은 원/호로 되돌린다). 글자가 도형으로 바뀐 PDF 는 OCR 로 보충한다.
스캔 PDF·JPG·PNG: 기울기를 바로잡고 선을 다시 추출한 뒤 한글 OCR 로 글자를 읽는다. 원본 이미지는 배경으로 그대로 보여 준다.
"""
from __future__ import annotations

import math
import os
import re
import shutil
from collections import defaultdict
from pathlib import Path

import numpy as np

from . import glyphs
from .arch import fit_circle
from .cad import Prim, Raw, Text
from .pdfium import Page, open_pdf

os.environ.setdefault("OMP_THREAD_LIMIT", "1")
PT = 25.4 / 72
MAX_PX = 9000


def _hex(c):
    return "#%02x%02x%02x" % tuple(int(round(max(0, min(1, v)) * 255)) for v in (c or (0, 0, 0))[:3])


def read_pdf(path: Path, work: Path, progress=None) -> list[Raw]:
    doc = open_pdf(path)
    out, cache = [], {}
    for i in range(len(doc)):
        if progress:
            progress(i, len(doc))
        out.append(_page(Page(doc, i), i, path, work, cache))
    doc.close()
    return out


def _page(pg, i, path, work, cache):
    raw = Raw("pdf")
    raw.page, raw.name = i, f"{i + 1}쪽"
    raw.unit_mm, raw.unit_basis = PT, "PDF 용지"
    dr, img = pg.read()
    n = sum(len(P) - 1 for d in dr for P, _ in d["sub"])
    if n < 60 and img > 0.35:
        return _raster_page(pg, raw, work, path)
    top = 0
    for d in dr:
        lw = round(d["width"], 2)
        stroke, fill = d["stroke"], d["fill"]
        only_fill = stroke is None and fill is not None
        if only_fill and min(fill) > 0.97:
            continue
        sty = raw.style(f"선 {lw:g} {_hex(stroke or fill)}", _hex(stroke or fill), lw * PT, "DASHED" if d["dash"] else "")
        raw.tops.append((f"p{i}-{top}", "PATH"))
        for P, closed in d["sub"]:
            Q = np.array(P, float)
            small = float(np.ptp(Q, axis=0).max()) < 24                      # 작은 기호는 옅은 색으로 칠해도 '칠한 것'
            _emit(raw, Q, sty, top, closed, only_fill or (fill is not None and (max(fill) < 0.6 or small and min(fill) < 0.9)))
        top += 1
    tsty = raw.style("글자", "#000000")
    T, nb, lost = glyphs.repair(pg, pg.texts(), cache)
    for t in T:
        raw.texts.append(Text(t[0], t[1], t[2], t[3], t[4], t[5], tsty))
    if nb:
        raw.warnings.append("글꼴 코드표가 깨진 PDF 라서 글자를 그림으로 읽어 되살렸습니다. 도면 이름과 실명이 맞는지 확인해 주세요." if not lost else "글꼴 코드표가 깨진 PDF 에서 글자 일부를 읽지 못했습니다. 도면 이름과 실명을 확인해 주세요.")
    raw.image = {"x0": 0, "y0": 0, "x1": pg.w, "y1": pg.h, "path": None}
    if not raw.texts and n > 60:                       # 글자가 도형으로 바뀐 PDF
        g = pg.gray(300)
        k = 72 / 300
        for w in ocr(g):
            raw.texts.append(Text(w["s"], (w["x"] + w["w"] / 2) * k, pg.h - (w["y"] + w["h"] / 2) * k, w["h"] * k * 0.95, 0.0, w["w"] * k, tsty))
        raw.warnings.append("글자가 그림으로 바뀐 PDF 라서 문자를 OCR 로 읽었습니다. 숫자·기호는 확인이 필요합니다.")
    return raw


def _emit(raw, P, sty, top, closed, filled):
    d = np.hypot(*(np.diff(P, axis=0).T)) if len(P) > 1 else np.zeros(1)
    P = P[np.concatenate([[True], d > 1e-6])]
    if len(P) < 2:
        return
    gap = math.dist(P[0], P[-1])
    size = max(np.ptp(P[:, 0]), np.ptp(P[:, 1]))
    if closed and gap > 1e-3:
        P = np.vstack([P, P[:1]])
        gap = 0
    isclosed = gap <= 0.01 * size + 1e-3 and len(P) >= 4
    if len(P) >= 8:
        fc = fit_circle(P)
        if fc and size > 0.4:
            c, r = fc
            if isclosed:
                raw.prims.append(Prim("f" if filled else "c", P, sty, -1, top, (float(c[0]), float(c[1])), float(r)))
            else:
                raw.prims.append(Prim("a", P, sty, -1, top, (float(c[0]), float(c[1])), float(r)))
            return
    raw.prims.append(Prim("f" if filled and isclosed else ("p" if isclosed else "l"), P, sty, -1, top))
    if not isclosed and len(P) >= 8:                   # 선과 이어 그린 문 여닫이 호
        for a in range(0, len(P) - 7):
            fc = fit_circle(P[a:])
            if fc and len(P) - a >= 8:
                raw.prims.append(Prim("x", P[a:], sty, -1, top, (float(fc[0][0]), float(fc[0][1])), float(fc[1])))
                break


# ---------------------------------------------------------------- 스캔
def _raster_page(pg, raw, work, path):
    z = min(300, 72 * MAX_PX / max(pg.w, pg.h))
    g = pg.gray(int(z))
    return _raster(g, raw, PT * 72 / int(z), work, f"{path.stem}_{raw.page}")


def read_image(path: Path, work: Path) -> list[Raw]:
    import cv2
    g = cv2.imdecode(np.frombuffer(path.read_bytes(), np.uint8), cv2.IMREAD_GRAYSCALE)
    if g is None:
        raise ValueError("이미지 파일을 열지 못했습니다.")
    m = max(g.shape)
    if m > MAX_PX:
        g = cv2.resize(g, None, fx=MAX_PX / m, fy=MAX_PX / m, interpolation=cv2.INTER_AREA)
    elif m < 2600:
        g = cv2.resize(g, None, fx=2600 / m, fy=2600 / m, interpolation=cv2.INTER_CUBIC)
    raw = Raw("image")
    raw.name = "1쪽"
    return [_raster(g, raw, 420.0 / max(g.shape), work, path.stem)]


def deskew(g):
    """긴 선들의 기울기 중앙값으로 회전 보정"""
    import cv2
    s = 1600 / max(g.shape)
    q = cv2.resize(g, None, fx=s, fy=s, interpolation=cv2.INTER_AREA) if s < 1 else g
    e = cv2.Canny(q, 60, 180)
    L = cv2.HoughLinesP(e, 1, np.pi / 1440, 120, minLineLength=int(max(q.shape) * 0.12), maxLineGap=8)
    if L is None:
        return g, 0.0
    L = L.reshape(-1, 4)
    a = np.degrees(np.arctan2(L[:, 3] - L[:, 1], L[:, 2] - L[:, 0]))
    ln = np.hypot(L[:, 3] - L[:, 1], L[:, 2] - L[:, 0])
    a = (a + 45) % 90 - 45
    m = np.abs(a) < 8
    if not m.any():
        return g, 0.0
    o = np.argsort(a[m])
    cw = np.cumsum(ln[m][o])
    ang = float(a[m][o][np.searchsorted(cw, cw[-1] / 2)])
    if abs(ang) > 0.04:
        h, w = g.shape
        g = cv2.warpAffine(g, cv2.getRotationMatrix2D((w / 2, h / 2), ang, 1), (w, h), flags=cv2.INTER_CUBIC, borderValue=255)
    return g, ang


def _raster(g, raw, mm_per_px, work, stem):
    import cv2
    raw.kind = "image"
    g, ang = deskew(g)
    h, w = g.shape
    raw.unit_mm, raw.unit_basis = mm_per_px, "스캔 이미지"
    work.mkdir(parents=True, exist_ok=True)
    safe = re.sub(r"[^\w가-힣-]", "_", stem)[:60]
    fp = work / f"{safe}.webp"
    cv2.imencode(".webp", g, [cv2.IMWRITE_WEBP_QUALITY, 82])[1].tofile(str(fp))
    raw.image = {"path": str(fp), "x0": 0, "y0": 0, "x1": w, "y1": h}
    raw.warnings.append("스캔 도면입니다. 선과 글자를 이미지에서 다시 읽었으므로 위치·치수는 확인이 필요합니다." + (f" (기울기 {ang:.2f}° 보정)" if abs(ang) > 0.04 else ""))
    blur = cv2.GaussianBlur(g, (3, 3), 0)
    ink = cv2.adaptiveThreshold(blur, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY_INV, 41, 14)
    n, lab, st, _ = cv2.connectedComponentsWithStats(ink, connectivity=8)
    small = np.nonzero(st[:, 4] < 9)[0]
    ink[np.isin(lab, small)] = 0
    ml = max(60, int(0.02 * max(h, w)))
    lines = cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((1, ml), np.uint8)) | cv2.morphologyEx(ink, cv2.MORPH_OPEN, np.ones((ml, 1), np.uint8))
    clean = g.copy()
    clean[cv2.dilate(lines, np.ones((3, 3), np.uint8)) > 0] = 255
    up = 2.0 if max(h, w) < 5200 else 1.4
    big = cv2.resize(cv2.GaussianBlur(clean, (3, 3), 0), None, fx=up, fy=up, interpolation=cv2.INTER_CUBIC)
    words = [{**q, "x": int(q["x"] / up), "y": int(q["y"] / up), "w": int(q["w"] / up), "h": int(q["h"] / up)} for q in ocr(big, True)]
    # 표제란(오른쪽 아래)은 도면을 구분하는 열쇠라 줄 단위로 한 번 더 읽는다
    ty, tx = int(h * 0.62), int(w * 0.74)
    have = {re.sub(r"\s", "", q["s"]) for q in words}
    for u, psm in ((2, 6), (3, 11)):
        z = cv2.resize(clean[ty:h, tx:w], None, fx=u, fy=u, interpolation=cv2.INTER_CUBIC)
        for q in ocr(z, True, psm):
            st = re.sub(r"(?<=[가-힣]) (?=[가-힣])", "", q["s"])
            st = re.sub(r"^\S{0,3}\s?(?:도면명|면명|도면 명)\s*", "", st).strip()
            if re.sub(r"\s", "", st) not in have and re.search(r"평면|범례|결선|계통|단면|일반사항|목록|CCTV|[Cc]{2}[TtRr][Vv]|^[1-9]\s*층|^[A-Z]{1,2}\s*-\s*\d{3}$", st, re.I):
                have.add(re.sub(r"\s", "", st))
                words.append({"s": st, "x": tx + int(q["x"] / u), "y": ty + int(q["y"] / u), "w": int(q["w"] / u), "h": int(q["h"] / u)})
    tsty = raw.style("글자", "#000000")
    for q in words:
        raw.texts.append(Text(q["s"], q["x"] + q["w"] / 2, h - (q["y"] + q["h"] / 2), q["h"] * 0.95, 0.0, q["w"], tsty))
    sty = raw.style("스캔 선", "#101010")
    sfine = raw.style("스캔 도형", "#101010")
    # 1) 긴 가로·세로 선
    min_len = max(24, int(0.006 * max(h, w)))
    used = np.zeros_like(ink)
    top = 0
    for horiz in (True, False):
        ker = cv2.getStructuringElement(cv2.MORPH_RECT, (min_len, 1) if horiz else (1, min_len))
        m = cv2.morphologyEx(ink, cv2.MORPH_OPEN, ker)
        k2, _, s2, c2 = cv2.connectedComponentsWithStats(m, connectivity=8)
        segs = []
        for x, y, ww, hh, area in s2[1:]:
            L, t = (ww, hh) if horiz else (hh, ww)
            if t > 0.45 * L or t > 60:
                continue
            fillr = area / max(1, ww * hh)
            if t > 9 and fillr > 0.8:                  # 채운 벽: 양쪽 외곽선 두 개로
                e = [(x, y), (x + ww, y), (x, y + hh), (x + ww, y + hh)]
                segs += [(e[0], e[1]), (e[2], e[3])] if horiz else [(e[0], e[2]), (e[1], e[3])]
            else:
                segs.append(((x, y + hh / 2), (x + ww, y + hh / 2)) if horiz else ((x + ww / 2, y), (x + ww / 2, y + hh)))
        for a, b in segs:
            raw.tops.append((f"s{top}", "SCAN"))
            raw.prims.append(Prim("l", np.array([[a[0], h - a[1]], [b[0], h - b[1]]], float), sty, -1, top))
            top += 1
        used |= cv2.dilate(m, np.ones((3, 3), np.uint8))
    # 2) 남은 것(기호·호·사선): 가늘게 만든 뒤 외곽 추적
    rest = cv2.bitwise_and(ink, cv2.bitwise_not(used))
    for q in words:
        rest[max(0, q["y"] - 1):q["y"] + q["h"] + 1, max(0, q["x"] - 1):q["x"] + q["w"] + 1] = 0
    cs, _ = cv2.findContours(rest, cv2.RETR_LIST, cv2.CHAIN_APPROX_NONE)
    for c in cs:
        c = c.reshape(-1, 2).astype(float)
        if len(c) < 14:
            continue
        size = max(np.ptp(c[:, 0]), np.ptp(c[:, 1]))
        P = np.column_stack([c[:, 0], h - c[:, 1]])
        raw.tops.append((f"s{top}", "SCAN"))
        fc = fit_circle(P[:: max(1, len(P) // 60)])
        if fc and size > 8:
            raw.prims.append(Prim("c", np.vstack([P, P[:1]]), sfine, -1, top, (float(fc[0][0]), float(fc[0][1])), float(fc[1])))
        else:
            q = cv2.approxPolyDP(c.astype(np.float32).reshape(-1, 1, 2), 1.1, True).reshape(-1, 2)
            q = np.vstack([q, q[:1]])
            raw.prims.append(Prim("p", np.column_stack([q[:, 0], h - q[:, 1]]), sfine, -1, top))
        top += 1
    raw.pack(ink=ink, gray=g, clean=clean)              # 기호 이미지 대조·칸 단위 재판독용
    return raw


FIX = [(r"^([1-9])\s*[28S참충총증]\s*(?=(전등|전열|통신|방송|소방|간선|동력|CCTV|기구)\S*\s*(설비)?\s*(평면|배관))", r"\1층 "), (r"^([1-9])\s*[8S참]\s*(?=[가-힣 ]{2,}평면도)", r"\1층 "), (r"^([1-9])\s*[8S]\s*(?=평면도)", r"\1층 "), (r"(\d)\s*[충총증]\b", r"\1층"), (r"(\d)\s*[충총](?=\s*(전|통|평|C|천|방|소|간|구))", r"\1층"), (r"[범법]\s*[례레려]\b", "범례"), (r"평면[도토]", "평면도"), (r"콘[센샌]트", "콘센트"), (r"스위[치지]", "스위치"), (r"분[전진]반", "분전반"), (r"[xX×]\s*(?=\d)", "x"), (r"메입", "매입"), (r"(\d)[,.]\s+(\d{3})\b", r"\1,\2"), (r"(스위치|콘센트|인출구|수구)\s*([1-6])\s*[-+*0-9’'\"]{0,2}(?=\s*[(（]|\s*$)", r"\1 \2구")]


def fix_ko(s):
    """OCR 한글 사이 벌어진 공백 정리 + 도면에서 자주 틀리는 글자 교정"""
    s = re.sub(r"(?<=[가-힣]) (?=[가-힣](?:\s|$|[가-힣]\s))", "", s)
    if re.fullmatch(r"(?:[가-힣]\s+)+[가-힣]", s):
        s = re.sub(r"\s+", "", s)
    for a, b in FIX:
        s = re.sub(a, b, s)
    return s


def ocr(g, scan=False, psm=11) -> list[dict]:
    """한글+영문 OCR → 줄 단위 [{s,x,y,w,h}] (px)"""
    if not shutil.which("tesseract"):
        return []
    import pytesseract
    out = []
    try:
        d = pytesseract.image_to_data(g, lang="kor+eng", config=f"--psm {psm}", output_type=pytesseract.Output.DICT)
    except Exception:
        return []
    W = []
    for i, s in enumerate(d["text"]):
        s = (s or "").strip()
        if s and float(d["conf"][i]) >= 35 and d["height"][i] < 0.05 * g.shape[0] and re.search(r"[0-9A-Za-z가-힣]", s):
            W.append({"s": s, "x": d["left"][i], "y": d["top"][i], "w": d["width"][i], "h": d["height"][i], "k": (d["block_num"][i], d["par_num"][i], d["line_num"][i])})
    by = defaultdict(list)
    for q in W:
        by[q["k"]].append(q)
    for L in by.values():
        L.sort(key=lambda q: q["x"])
        cur = [L[0]]
        for q in L[1:]:
            p = cur[-1]
            if q["x"] - p["x"] - p["w"] < 1.3 * max(p["h"], q["h"]):
                cur.append(q)
            else:
                out.append(cur)
                cur = [q]
        out.append(cur)
    res = []
    for L in out:
        x0, y0 = min(q["x"] for q in L), min(q["y"] for q in L)
        x1, y1 = max(q["x"] + q["w"] for q in L), max(q["y"] + q["h"] for q in L)
        s = L[0]["s"]
        for a, b in zip(L, L[1:]):
            gap = b["x"] - a["x"] - a["w"]
            s += ("" if gap < 0.35 * a["h"] and not (a["s"][-1].isascii() and b["s"][0].isascii()) else " ") + b["s"]
        res.append({"s": fix_ko(s) if scan else s, "x": x0, "y": y0, "w": x1 - x0, "h": y1 - y0})
    return res


NOTE_FIX = [(r"(PVC|CD|ST|GP|HI)\s*(16|22|28|36|42|54)\s*[0OC6eG]{1,2}\)", r"\1 \2C)"), (r"[친전]장고", "천장고"), (r"\b[cC][uUhH][sS]?\s*[:;]", "CH :"), (r"HF[IT1l][xX×]", "HFIX"), (r"(\d)[.,]\s?5\s?[sS][qQ]", r"\1.5sq"), (r"(\d)[.,]\s+(\d{3})\b", r"\1,\2")]


def reread(raw):
    """스캔한 주기·단면도는 크기와 읽는 방식을 바꿔 여러 번, 줄째로 읽는다 → [Text] (px). 높이·배선 규칙을 찾는 데만 쓴다"""
    if raw.__dict__.get("alt") is not None:
        return raw.alt
    raw.alt = []
    if not shutil.which("tesseract"):
        return raw.alt
    import cv2
    import pytesseract
    try:
        img = {"clean": raw.clean, "gray": raw.gray}
    except AttributeError:
        return raw.alt
    h = raw.gray.shape[0]
    have = set()
    for nm, f, psm in (("gray", 1.0, 6), ("clean", 0.7, 12), ("clean", 0.7, 6), ("clean", 1.0, 6), ("gray", 2.2, 6), ("gray", 1.6, 4)):
        z = img[nm]
        if f != 1.0:
            z = cv2.GaussianBlur(cv2.resize(z, None, fx=f, fy=f, interpolation=cv2.INTER_AREA if f < 1 else cv2.INTER_CUBIC), (3, 3), 0)
        try:
            d = pytesseract.image_to_data(z, lang="kor+eng", config=f"--psm {psm}", output_type=pytesseract.Output.DICT)
        except Exception:
            continue
        by = defaultdict(list)
        for i, w in enumerate(d["text"]):
            if (w or "").strip() and d["height"][i] < 0.04 * z.shape[0]:
                by[(d["block_num"][i], d["par_num"][i], d["line_num"][i])].append((d["left"][i], d["top"][i], d["width"][i], d["height"][i], w.strip()))
        for L in by.values():
            L.sort()
            hh = float(np.median([q[3] for q in L]))
            G = [[L[0]]]
            for q in L[1:]:
                p = G[-1][-1]
                if q[0] - p[0] - p[2] > 4.5 * hh:
                    G.append([])
                G[-1].append(q)
            for g in G:
                t = " ".join(q[4] for q in g)
                for a, b in NOTE_FIX:
                    t = re.sub(a, b, t)
                t = fix_ko(t)
                x0, x1, y0, y1 = min(q[0] for q in g), max(q[0] + q[2] for q in g), min(q[1] for q in g), max(q[1] + q[3] for q in g)
                k = (re.sub(r"\s", "", t), round(y0 / f / 30))
                if k in have or len(k[0]) < 2:
                    continue
                have.add(k)
                raw.alt.append(Text(t, (x0 + x1) / 2 / f, h - (y0 + y1) / 2 / f, hh * 0.95 / f, 0.0, (x1 - x0) / f, 0))
    return raw.alt


def ocr_cell(clean, x0, y0, x1, y1) -> str:
    """표 한 칸만 크게 확대해 다시 읽는다 (좌표: 원본 px, y 위쪽 +)"""
    import cv2
    import pytesseract
    h = clean.shape[0]
    a, b, c, d = int(x0) + 3, int(h - y1) + 3, int(x1) - 3, int(h - y0) - 3
    if c - a < 8 or d - b < 8:
        return ""
    q = clean[max(0, b):d, max(0, a):c]
    if (q < 140).sum() < 12:
        return ""
    q = cv2.resize(q, None, fx=3, fy=3, interpolation=cv2.INTER_CUBIC)
    q = cv2.copyMakeBorder(q, 24, 24, 24, 24, cv2.BORDER_CONSTANT, value=255)
    try:
        t = pytesseract.image_to_string(q, lang="kor+eng", config="--psm 6")
    except Exception:
        return ""
    return fix_ko(re.sub(r"\s+", " ", t).strip())
