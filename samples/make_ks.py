"""시험 도면 E: 범례가 없고 글자 코드가 깨진 벡터 PDF. 기호는 KS C 0301 과 국내 통용 심벌대로 새로 그린다.

실제 현장에서 올라온 PDF 와 같은 조건을 흉내 낸다.
  - 글꼴 A: 글자 코드표가 엉뚱한 글자(한자·기호)로 이어진다   - 글꼴 B: 글자 코드표가 없다
"""
from __future__ import annotations

import json
import math
import os
import re
import sys
from pathlib import Path

import numpy as np
import make_samples
from make_samples import HERE, Pen, building, devices, plan_bg

K = 72 / 25.4 / 100
FONT = os.environ.get("KOR_TTF", "/tmp/kf/Nanum.ttf")          # 한글 TTF 글꼴(예: 나눔고딕) 경로


def garble_font(src: Path, dst: Path, chars, mode):
    from fontTools.ttLib import TTFont
    f = TTFont(src)
    cm = f.getBestCmap()
    m = {}
    for i, c in enumerate(sorted(chars)):
        o = ord(c)
        m[c] = chr(o + 39) if 32 <= o < 90 else chr(0x4E00 + (i * 97) % 20000)
    new = {ord(m[c]): cm[ord(c)] for c in chars if ord(c) in cm}
    for t in f["cmap"].tables:
        if t.isUnicode():
            t.cmap = dict(new) if t.format != 12 else dict(new)
    for n in f["name"].names:
        if n.nameID in (1, 4, 6):
            n.string = f"Broken{mode}"
    f.save(dst)
    return m


class PdfPen(Pen):
    def __init__(self, cv, st, dx=0.0, dy=0.0):
        self.cv, self.st, self.dx, self.dy, self.sp, self.L = cv, st, dx, dy, cv, st

    def _s(self, k):
        self.cv.setLineWidth({"wall": 0.5, "col": 0.5, "frame": 0.8}.get(k, 0.25))
        g = 0 if k in ("sym", "frame", "title") else 0.45
        self.cv.setStrokeGray(g); self.cv.setFillGray(g)

    def P(self, x, y):
        return (x + self.dx) * K, (y + self.dy) * K

    def line(self, a, b, k):
        self._s(k); self.cv.line(*self.P(*a), *self.P(*b))

    def poly(self, P, k, close=False):
        self._s(k); p = self.cv.beginPath(); p.moveTo(*self.P(*P[0]))
        for q in P[1:]:
            p.lineTo(*self.P(*q))
        if close:
            p.close()
        self.cv.drawPath(p, stroke=1, fill=0)

    def fill(self, P, k):
        self._s(k); p = self.cv.beginPath(); p.moveTo(*self.P(*P[0]))
        for q in P[1:]:
            p.lineTo(*self.P(*q))
        p.close(); self.cv.drawPath(p, stroke=0, fill=1)

    def circle(self, x, y, r, k, f=0):
        self._s(k); self.cv.circle(*self.P(x, y), r * K, stroke=1, fill=f)

    def arc(self, x, y, r, a0, a1, k):
        e = (a1 - a0) % 360
        n = max(8, int(e / 6))
        self.poly([(x + r * math.cos(math.radians(a0 + e * i / n)), y + r * math.sin(math.radians(a0 + e * i / n))) for i in range(n + 1)], k)

    def text(self, s, x, y, h, k, al=None, rot=0):
        fn, m = self.st["B" if k in ("room", "dim") else "A"]
        t = "".join(m.get(c, c) for c in s)
        c = self.cv
        c.saveState(); c.setFillGray(0)
        X, Y = self.P(x, y); c.translate(X, Y); c.rotate(rot); z = h * K / 0.75
        c.setFont(fn, z); w = c.stringWidth(t, fn, z)
        c.drawString(0 if al == "l" else -w / 2, -0.36 * z, t); c.restoreState()


def sym(p: PdfPen, d, x, y):
    """KS C 0301·통용 심벌. x, y = 기호 중심, a = 실내 쪽 방향(도)"""
    t, a = d["type"], math.radians(d["a"])
    u, v = (math.cos(a), math.sin(a)), (-math.sin(a), math.cos(a))
    at = lambda i, j: (x + u[0] * i + v[0] * j, y + u[1] * i + v[1] * j)  # noqa: E731
    k = "sym"
    if t == "outlet":
        r = 150
        p.circle(x, y, r, k)
        b = math.acos(0.45)
        p.fill([at(-r * math.cos(q), r * math.sin(q)) for q in np.linspace(-b, b, 14)], k)      # 벽 쪽 칠
        for s in (-1, 1):
            p.circle(*at(35, s * 52), 20, k)
        if d["p"].get("gang", 1) > 1:
            p.text(str(d["p"]["gang"]), *at(95, 215), 130, "etext")
        if d["p"].get("wp"):
            p.text("WP", *at(300, 0), 130, "etext")
    elif t == "switch":
        n = d["p"].get("gang", 1)
        for i in range(n):
            p.circle(*at(0, (i - (n - 1) / 2) * 150), 70, k, 1)
        if d["p"].get("way"):
            p.text(str(d["p"]["way"]), *at(190, 60), 130, "etext")
    elif t in ("led_panel", "led_bar"):
        w, h = d["p"]["size"][1], d["p"]["size"][0]
        if t == "led_bar" and d["y"] not in (6900,):
            w, h = h, w
        p.poly([(x - w / 2, y - h / 2), (x + w / 2, y - h / 2), (x + w / 2, y + h / 2), (x - w / 2, y + h / 2)], k, True)
        p.circle(x, y, 110, k)
    elif t == "downlight":
        p.circle(x, y, 130, k); p.circle(x, y, 60, k)
    elif t == "sensor_light":
        p.circle(x, y, 150, k); p.circle(x + 205, y, 55, k)
    elif t == "pendant":
        p.circle(x, y, 150, k); p.line((x - 150, y), (x + 150, y), k)
    elif t in ("panel", "terminal", "rack"):
        w, h = 600, 260
        q = [at(-h / 2, -w / 2), at(-h / 2, w / 2), at(h / 2, w / 2), at(h / 2, -w / 2)]
        p.poly(q, k, True)
        if t == "panel":
            p.fill([q[0], q[1], q[2]], k)
        elif t == "terminal":
            p.line(at(-h / 2, 0), at(h / 2, 0), k)
        else:
            p.text("RACK", x, y, 130, "etext")
    elif t in ("data_outlet", "tel_outlet"):
        w, h = 260, 170
        q = [at(-h / 2, -w / 2), at(-h / 2, w / 2), at(h / 2, w / 2), at(h / 2, -w / 2)]
        p.poly(q, k, True); p.poly([at(h / 2, -45), at(h / 2 + 70, -45), at(h / 2 + 70, 45), at(h / 2, 45)], k)
        if t == "data_outlet":
            p.line(at(-h / 2, 0), at(h / 2, 0), k)
    elif t == "ap":
        p.circle(x, y, 170, k); p.text("AP", x, y, 130, "etext")
    elif t == "speaker_ceiling":
        p.circle(x, y, 150, k); p.poly([(x + 85 * math.cos(q), y + 85 * math.sin(q)) for q in (math.pi / 2, math.pi * 7 / 6, math.pi * 11 / 6)], k, True)
    elif t == "smoke":
        p.poly([(x - 150, y - 150), (x + 150, y - 150), (x + 150, y + 150), (x - 150, y + 150)], k, True); p.text("S", x, y, 170, "etext")
    elif t == "heat":
        p.arc(x, y - 60, 160, 0, 180, k); p.line((x - 160, y - 60), (x + 160, y - 60), k)
    elif t == "exit_sign":
        p.circle(x, y, 150, k)
        for q in (0.25, 1.25):
            b = np.linspace(q * math.pi, (q + 0.5) * math.pi, 8)
            p.fill([(x, y)] + [(x + 150 * math.cos(z), y + 150 * math.sin(z)) for z in b], k)


SIZE = {"outlet": 300, "switch": 140, "led_panel": 600, "led_bar": 1200, "downlight": 260, "sensor_light": 300, "pendant": 300, "panel": 600, "terminal": 600, "rack": 600, "data_outlet": 260, "tel_outlet": 260, "ap": 340, "speaker_ceiling": 300, "smoke": 300, "heat": 320, "exit_sign": 300}


def make_E(out: Path, font=FONT):
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.pdfgen import canvas
    pages = [(f, sh) for f in (1, 2) for sh in ("건축", "전등", "전열", "통신", "소방")]
    chars = set("0123456789,.-/()ABCDEFGHIJKLMNOPQRSTUVWXYZ :=층지상하평면도설비전등열정보통신소방건축공사관리동신실제시험용척" + "".join(r[0] for f in (1, 2) for r in building(f)["rooms"]))
    st = {}
    for m in ("A", "B"):
        t = Path(f"/tmp/Broken{m}.ttf")
        mp = garble_font(Path(font), t, chars, m)
        pdfmetrics.registerFont(TTFont(f"Broken{m}", str(t)))
        st[m] = (f"Broken{m}", mp)
    cv = canvas.Canvas(str(out), pagesize=(1190.55, 841.89), pageCompression=0)
    truth = []
    for f, sh in pages:
        p = PdfPen(cv, st)
        p.poly([(1000, 1000), (41000, 1000), (41000, 28700), (1000, 28700)], "frame", True)
        p.line((36500, 1000), (36500, 28700), "frame")
        for i in range(4):
            p.line((36500, 1000 + 800 * (i + 1)), (41000, 1000 + 800 * (i + 1)), "frame")
        nm = f"지상{f}층 {sh}설비 평면도" if sh != "건축" else f"지상{f}층 평면도"
        no = {"건축": "A-10", "전등": "E-10", "전열": "E-20", "통신": "T-10", "소방": "F-10"}[sh] + str(f)
        p.text(nm, 18000, 2300, 420, "title"); p.line((12000, 1800), (24000, 1800), "frame")
        p.text("SCALE : 1/100", 28000, 2300, 260, "title")
        p.text(nm, 38750, 3000, 220, "title"); p.text(no, 38750, 2200, 260, "title"); p.text("1/100", 38750, 1400, 220, "title"); p.text("관리동 전기공사", 38750, 3800, 240, "title")
        make_samples.Pen = PdfPen
        plan_bg(p, f, 6000, 7000, sh == "건축")
        make_samples.Pen = Pen
        q = PdfPen(cv, st, 6000, 7000)
        D = [d for d in devices(f) if d["sheet"] == sh]
        if sh == "소방":
            D = [dict(type=t, p={}, x=x, y=y, a=0) for t, x, y in (("smoke", 3300, 2000), ("smoke", 8800, 1600), ("smoke", 13200, 3600), ("smoke", 18200, 3600), ("heat", 2200, 9400), ("heat", 6600, 9400), ("heat", 10700, 9600), ("heat", 20800, 9600), ("smoke", 9000, 7300), ("smoke", 20000, 7300), ("exit_sign", 1200, 6900), ("exit_sign", 24500, 6900), ("exit_sign", 13200, 6900))]
        for i, d in enumerate(D):
            wall = d["type"] in ("switch", "outlet", "data_outlet", "tel_outlet", "panel", "terminal", "rack")
            a = math.radians(d["a"])
            off = {"outlet": 150, "switch": 75, "panel": 130, "terminal": 130, "rack": 130, "data_outlet": 85, "tel_outlet": 85}.get(d["type"], 0) if wall else 0
            cx, cy = d["x"] + math.cos(a) * off, d["y"] + math.sin(a) * off
            sym(q, d, cx, cy)
            truth.append({"id": f"{f}-{sh}-{i}", "type": "data_outlet" if d["type"] == "tel_outlet" else d["type"], "p": d["p"], "x": d["x"], "y": d["y"], "floor": f, "sheet": sh, "cx": cx, "cy": cy, "circ": None, "tag": d.get("tag"), "grp": None, "panel": None, "file": out.name})
        cv.showPage()
    cv.save()
    b = out.read_bytes()                                       # 글꼴 B 는 글자 코드표를 없앤다
    parts = re.split(rb"(?=\nendobj)", b)
    for i, s in enumerate(parts):
        if b"BrokenB" in s and b"/ToUnicode" in s and b"/Type /Font" in s:
            parts[i] = re.sub(rb"/ToUnicode \d+ 0 R", lambda m: b" " * len(m[0]), s)
    out.write_bytes(b"".join(parts))
    json.dump(truth, open(out.parent / "truth_E.json", "w"), ensure_ascii=False)
    return truth


def make_F(out: Path, font=FONT):
    """1층 전열 평면도 + 층이 없는 옥외통신 배치도(1/450) + 범례에 없는 낯선 기호 4개"""
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.pdfgen import canvas
    global K
    pdfmetrics.registerFont(TTFont("Nanum", font))
    st = {"A": ("Nanum", {}), "B": ("Nanum", {})}
    cv = canvas.Canvas(str(out), pagesize=(1190.55, 841.89))
    odd = []
    for k in (100, 450):
        K = 72 / 25.4 / k
        z = k / 100
        p = PdfPen(cv, st)
        F = lambda P: [(x * z, y * z) for x, y in P]  # noqa: E731,B023
        p.poly(F([(1000, 1000), (41000, 1000), (41000, 28700), (1000, 28700)]), "frame", True)
        p.line(*F([(36500, 1000), (36500, 28700)]), "frame")
        for i in range(4):
            p.line(*F([(36500, 1000 + 800 * (i + 1)), (41000, 1000 + 800 * (i + 1))]), "frame")
        nm, no = ("1층 전열설비 평면도", "E-201") if k == 100 else ("옥외통신 배치도", "T-002")
        for t, x, y, h in ((nm, 18000, 2300, 420), (nm, 38750, 3000, 220), (no, 38750, 2200, 260), (f"1/{k}", 38750, 1400, 220)):
            p.text(t, x * z, y * z, h * z, "title")
        if k == 100:
            make_samples.Pen = PdfPen
            plan_bg(p, 1, 6000, 7000, True)
            make_samples.Pen = Pen
            q = PdfPen(cv, st, 6000, 7000)
            for d in devices(1):
                if d["sheet"] == "전열":
                    a, off = math.radians(d["a"]), 150 if d["type"] == "outlet" else 130
                    sym(q, d, d["x"] + math.cos(a) * off, d["y"] + math.sin(a) * off)
            for x, y in ((3300, 2000), (8800, 1600), (18200, 1600), (23700, 1600)):      # 오각형 안에 십자: 어느 규격에도 없는 기호
                P = [(x + 190 * math.cos(math.radians(90 + 72 * i)), y + 190 * math.sin(math.radians(90 + 72 * i))) for i in range(5)]
                q.poly(P, "sym", True); q.line((x - 90, y), (x + 90, y), "sym"); q.line((x, y - 90), (x, y + 90), "sym")
                odd.append((x + 6000, y + 7000))
        else:
            for a, b, w, h in ((40000, 60000, 26400, 13800), (90000, 50000, 18000, 30000)):
                p.poly([(a, b), (a + w, b), (a + w, b + h), (a, b + h)], "wall", True)
            p.poly([(15000, 30000), (140000, 30000), (140000, 110000), (15000, 110000)], "wall", True)
            M = [(30000, 45000), (75000, 45000), (120000, 45000), (120000, 95000)]
            for x, y in M:
                for r in (900, 600):
                    p.poly([(x - r, y - r), (x + r, y - r), (x + r, y + r), (x - r, y + r)], "sym", True)
                p.line((x - 600, y - 600), (x + 600, y + 600), "sym"); p.line((x - 600, y + 600), (x + 600, y - 600), "sym")
            for a, b in zip(M, M[1:]):
                p.line(a, b, "sym")
        cv.showPage()
    cv.save()
    K = 72 / 25.4 / 100
    json.dump(odd, open(out.parent / "truth_F.json", "w"))


if __name__ == "__main__":
    o = HERE / "out"
    o.mkdir(exist_ok=True)
    make_F(o / "F_옥외배치도_낯선기호.pdf")
    print(len(make_E(o / "E_관리동_범례없음_글자깨짐.pdf")))
