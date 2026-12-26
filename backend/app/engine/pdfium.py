"""PDFium(BSD·Apache 라이선스)으로 PDF 한 쪽의 선·글자·그림을 꺼낸다. 좌표는 화면에 보이는 방향, 왼쪽 아래 원점, 단위 pt."""
from __future__ import annotations

import ctypes as C
import math

import numpy as np
import pypdfium2 as pdfium
import pypdfium2.raw as R

T8 = np.linspace(0, 1, 9)[1:]


class Page:
    def __init__(self, doc, i):
        self.p = doc[i]
        self.w, self.h = self.p.get_size()
        self.rot = (self.p.get_rotation() // 90) % 4
        self.l, self.b, r, t = self.p.get_cropbox()
        self.w0, self.h0 = r - self.l, t - self.b

    def at(self, x, y):
        x, y = x - self.l, y - self.b
        return ((x, y), (y, self.w0 - x), (self.w0 - x, self.h0 - y), (self.h0 - y, x))[self.rot]

    def gray(self, dpi):
        a = self.p.render(scale=dpi / 72, grayscale=True).to_numpy()
        return (a[:, :, 0] if a.ndim == 3 else a).copy()

    def _walk(self, n, get, M, depth=0):
        m = R.FS_MATRIX()
        for i in range(n):
            o = get(i)
            if not o:
                continue
            k = R.FPDFPageObj_GetType(o)
            R.FPDFPageObj_GetMatrix(o, m)
            q = np.array([[m.a, m.c, m.e], [m.b, m.d, m.f], [0, 0, 1.0]])
            if k == R.FPDF_PAGEOBJ_FORM and depth < 12:
                yield from self._walk(R.FPDFFormObj_CountObjects(o), lambda j, o=o: R.FPDFFormObj_GetObject(o, j), M @ q, depth + 1)
            else:
                yield k, o, M @ q

    def objects(self):
        p = self.p.raw
        return self._walk(R.FPDFPage_CountObjects(p), lambda i: R.FPDFPage_GetObject(p, i), np.eye(3))

    def read(self):
        """→ (경로 목록, 가장 큰 그림 넓이 비율). 경로 = {sub:[(점들, 닫힘)], stroke, fill, width, dash}"""
        out, img = [], 0.0
        x, y = C.c_float(), C.c_float()
        r, g, b, a = (C.c_uint() for _ in range(4))
        w, fm, st = C.c_float(), C.c_int(), C.c_int()
        for k, o, M in self.objects():
            if k == R.FPDF_PAGEOBJ_IMAGE:
                img = max(img, abs(M[0, 0] * M[1, 1] - M[0, 1] * M[1, 0]) / max(1.0, self.w0 * self.h0))
                continue
            if k != R.FPDF_PAGEOBJ_PATH:
                continue
            R.FPDFPath_GetDrawMode(o, fm, st)
            if not fm.value and not st.value:
                continue                                                  # 잘라내기 전용 경로
            subs, cur, bez = [], [], []
            for i in range(R.FPDFPath_CountSegments(o)):
                s = R.FPDFPath_GetPathSegment(o, i)
                R.FPDFPathSegment_GetPoint(s, x, y)
                t = R.FPDFPathSegment_GetType(s)
                q = (x.value, y.value)
                if t == R.FPDF_SEGMENT_MOVETO:
                    if len(cur) > 1:
                        subs.append((cur, False))
                    cur, bez = [q], []
                elif t == R.FPDF_SEGMENT_BEZIERTO:
                    bez.append(q)
                    if len(bez) == 3:
                        P = [cur[-1] if cur else bez[0], *bez]
                        for u in T8:
                            v = 1 - u
                            c0, c1, c2, c3 = v * v * v, 3 * v * v * u, 3 * v * u * u, u * u * u
                            cur.append((c0 * P[0][0] + c1 * P[1][0] + c2 * P[2][0] + c3 * P[3][0], c0 * P[0][1] + c1 * P[1][1] + c2 * P[2][1] + c3 * P[3][1]))
                        bez = []
                else:
                    cur.append(q)
                if R.FPDFPathSegment_GetClose(s) and len(cur) > 1:
                    subs.append((cur, True))
                    cur = [cur[0]]
            if len(cur) > 1:
                subs.append((cur, False))
            if not subs:
                continue
            d = {"stroke": None, "fill": None, "width": 0.0, "dash": False}
            if st.value and R.FPDFPageObj_GetStrokeColor(o, r, g, b, a):
                d["stroke"] = (r.value / 255, g.value / 255, b.value / 255)
                R.FPDFPageObj_GetStrokeWidth(o, w)
                d["width"] = w.value * math.sqrt(abs(M[0, 0] * M[1, 1] - M[0, 1] * M[1, 0]))
                d["dash"] = R.FPDFPageObj_GetDashCount(o) > 0
            if fm.value and R.FPDFPageObj_GetFillColor(o, r, g, b, a):
                d["fill"] = (r.value / 255, g.value / 255, b.value / 255)
            if d["stroke"] is None and d["fill"] is None:
                d["stroke"] = (0, 0, 0)
            m = M
            d["sub"] = [([self.at(m[0, 0] * u + m[0, 1] * v + m[0, 2], m[1, 0] * u + m[1, 1] * v + m[1, 2]) for u, v in P], c) for P, c in subs]
            out.append(d)
        return out, img

    def texts(self):
        """글자를 줄 단위로 묶는다 → [(문자열, 중심x, 중심y, 높이, 각도, 폭)]"""
        tp = self.p.get_textpage()
        n = R.FPDFText_CountChars(tp.raw)
        x, y, m = C.c_double(), C.c_double(), R.FS_MATRIX()
        bl, br, bb, bt = (C.c_double() for _ in range(4))
        L, cur = [], None
        d90 = -math.pi / 2 * self.rot
        for i in range(n):
            ch = chr(R.FPDFText_GetUnicode(tp.raw, i))
            if ch in "\r\n\x00\ufffe":
                cur = None
                continue
            if not R.FPDFText_GetCharOrigin(tp.raw, i, x, y):
                continue
            R.FPDFText_GetMatrix(tp.raw, i, m)
            sz = R.FPDFText_GetFontSize(tp.raw, i) * math.hypot(m.c, m.d)
            ang = math.atan2(m.b, m.a) + d90
            R.FPDFText_GetCharBox(tp.raw, i, bl, br, bb, bt)
            p = self.at(x.value, y.value)
            e = [self.at(u, v) for u in (bl.value, br.value) for v in (bb.value, bt.value)]
            gen = ch.isspace()
            if gen and (sz < 0.1 or cur is None):
                if cur:
                    cur["s"] += " "
                continue
            ux, uy = math.cos(ang), math.sin(ang)
            if cur:
                a = (p[0] - cur["o"][0]) * cur["u"][0] + (p[1] - cur["o"][1]) * cur["u"][1]
                c = abs(-(p[0] - cur["o"][0]) * cur["u"][1] + (p[1] - cur["o"][1]) * cur["u"][0])
                if abs(math.sin(ang - cur["a"])) > 0.05 or abs(sz - cur["z"]) > 0.35 * cur["z"] or c > 0.3 * cur["z"] or a < cur["e"] - 0.6 * cur["z"] or a > cur["e"] + 1.6 * cur["z"]:
                    cur = None
            if cur is None:
                if gen:
                    continue
                cur = {"s": "", "o": p, "u": (ux, uy), "a": ang, "z": sz, "b": None, "e": 0.0}
                L.append(cur)
            cur["s"] += ch
            if not gen:
                t = [(q[0] - cur["o"][0]) * cur["u"][0] + (q[1] - cur["o"][1]) * cur["u"][1] for q in e]
                cur["b"] = min(t) if cur["b"] is None else min(cur["b"], min(t))
                cur["e"] = max(cur["e"], max(t))
        out = []
        for q in L:
            s = q["s"].strip()
            if not s or q["b"] is None:
                continue
            w = q["e"] - q["b"]
            c = (q["b"] + q["e"]) / 2
            v = 0.36 * q["z"]
            a = math.atan2(math.sin(q["a"]), math.cos(q["a"]))
            out.append((s, q["o"][0] + q["u"][0] * c - q["u"][1] * v, q["o"][1] + q["u"][1] * c + q["u"][0] * v, q["z"] * 0.8, a, w))
        tp.close()
        return out


def open_pdf(path):
    return pdfium.PdfDocument(str(path))
