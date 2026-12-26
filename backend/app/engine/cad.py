"""CAD(DXF/DWG) 도면을 공통 도형 모델(Raw)로 읽는다.

모든 이후 분석(범례·벽체·기구·회로)은 파일 종류와 관계없이 이 모델만 사용한다.
블록은 중첩까지 모두 펼치되, 어느 블록 인스턴스에서 나온 선인지(inst)를 계속 기억한다.
"""
from __future__ import annotations

import math
import re
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np
from ezdxf import colors as ezcolors
from ezdxf.entities import acis as _acis

from .dwg import ConversionError, _read_dxf_doc, convert_dwg_to_dxf

# 3D 솔리드(ACIS) 데이터는 쓰지 않는다. 변환된 파일의 깨진 ACIS 문자열 때문에 전체 읽기가 실패하지 않게 건너뛴다.
_acis.Body.load_sat_data = lambda self, tags: None

INSUNITS_MM = {1: 25.4, 2: 304.8, 4: 1.0, 5: 10.0, 6: 1000.0, 14: 100.0}


class Prim:
    """도형 하나. k: l=열린 선, p=닫힌 선, a=호, c=원, f=채움, d=치수선"""
    __slots__ = ("k", "pts", "sty", "inst", "top", "c", "r", "bb")

    def __init__(self, k, pts, sty, inst=-1, top=-1, c=None, r=0.0):
        self.k, self.pts, self.sty, self.inst, self.top, self.c, self.r = k, pts, sty, inst, top, c, r
        self.bb = (float(pts[:, 0].min()), float(pts[:, 1].min()), float(pts[:, 0].max()), float(pts[:, 1].max()))

    @property
    def size(self):
        return max(self.bb[2] - self.bb[0], self.bb[3] - self.bb[1])

    @property
    def center(self):
        return (self.bb[0] + self.bb[2]) / 2, (self.bb[1] + self.bb[3]) / 2

    def length(self):
        d = np.diff(self.pts, axis=0)
        return float(np.hypot(d[:, 0], d[:, 1]).sum())


class Text:
    __slots__ = ("s", "x", "y", "h", "ang", "w", "sty", "inst", "top", "tag")

    def __init__(self, s, x, y, h, ang=0.0, w=0.0, sty=0, inst=-1, top=-1, tag=None):
        # (x, y) = 글자 중심
        self.s, self.x, self.y, self.h, self.ang, self.w, self.sty, self.inst, self.top, self.tag = s, x, y, h, ang, w, sty, inst, top, tag

    @property
    def bb(self):
        c, s = abs(math.cos(self.ang)), abs(math.sin(self.ang))
        dx, dy = (self.w * c + self.h * s) / 2, (self.w * s + self.h * c) / 2
        return self.x - dx, self.y - dy, self.x + dx, self.y + dy


class Inst:
    __slots__ = ("name", "x", "y", "rot", "sx", "sy", "attrs", "parent", "top", "sty", "bb", "handle", "n")

    def __init__(self, name, x, y, rot, sx, sy, attrs, parent, top, sty, handle):
        self.name, self.x, self.y, self.rot, self.sx, self.sy = name, x, y, rot, sx, sy
        self.attrs, self.parent, self.top, self.sty, self.handle = attrs, parent, top, sty, handle
        self.bb, self.n = None, 0


_IMG: dict = {}


@dataclass
class Raw:
    kind: str                                 # dxf | pdf | image
    prims: list = field(default_factory=list)
    texts: list = field(default_factory=list)
    insts: list = field(default_factory=list)
    tops: list = field(default_factory=list)  # 최상위 객체 [(handle, type)]
    styles: list = field(default_factory=list)  # [{layer,color,lw,lt}]
    dims: list = field(default_factory=list)  # [{value,p1,p2}]
    unit_mm: float | None = None
    unit_basis: str = ""
    warnings: list = field(default_factory=list)
    image: dict | None = None                 # {path,x0,y0,x1,y1} 스캔 배경
    name: str = ""
    page: int = 0
    _sty: dict = field(default_factory=dict)

    # 스캔 그림은 장당 수십 MB라 압축해 두고 쓸 때만 푼다
    def pack(self, **im):
        import cv2
        self.__dict__["_z"] = {k: cv2.imencode(".png", v, [cv2.IMWRITE_PNG_COMPRESSION, 1])[1].tobytes() for k, v in im.items()}

    def __getattr__(self, n):
        z = self.__dict__.get("_z")
        if z is None or n not in z:
            raise AttributeError(n)
        k = (id(z), n)
        if k not in _IMG:
            import cv2
            while len(_IMG) >= 3:
                _IMG.pop(next(iter(_IMG)))
            _IMG[k] = (z, cv2.imdecode(np.frombuffer(z[n], np.uint8), cv2.IMREAD_GRAYSCALE))
        return _IMG[k][1]


    def style(self, layer: str, color: str, lw: float = 0.0, lt: str = "") -> int:
        key = (layer, color, lw, lt)
        i = self._sty.get(key)
        if i is None:
            i = self._sty[key] = len(self.styles)
            self.styles.append({"layer": layer, "color": color, "lw": lw, "lt": lt})
        return i


def text_width(s: str, h: float, wf: float = 1.0) -> float:
    w = 0.0
    for ch in s:
        o = ord(ch)
        w += 1.0 if o > 0x1100 else (0.35 if ch in " .,:;|!'ilI" else 0.72)
    return max(w, 0.4) * h * wf


def arc_pts(cx, cy, r, a0, a1, n=None):
    while a1 <= a0:
        a1 += 2 * math.pi
    n = n or max(4, int((a1 - a0) / (math.pi / 16)))
    t = np.linspace(a0, a1, n + 1)
    return np.column_stack([cx + r * np.cos(t), cy + r * np.sin(t)])


def bulge_arc(p0, p1, b):
    chord = math.dist(p0, p1)
    th = 4 * math.atan(b)
    r = chord / (2 * abs(math.sin(th / 2)))
    mx, my = (p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2
    d = math.sqrt(max(r * r - (chord / 2) ** 2, 0.0)) * (1 if abs(th) <= math.pi else -1)
    ux, uy = (p1[0] - p0[0]) / chord, (p1[1] - p0[1]) / chord
    sg = 1 if b > 0 else -1
    cx, cy = mx - sg * d * uy, my + sg * d * ux
    a0 = math.atan2(p0[1] - cy, p0[0] - cx)
    n = max(4, int(abs(th) / (math.pi / 16)))
    t = a0 + th * np.linspace(0, 1, n + 1)
    pts = np.column_stack([cx + r * np.cos(t), cy + r * np.sin(t)])
    pts[0], pts[-1] = p0, p1
    return pts, (cx, cy), r


def _rgb(aci: int) -> str:
    try:
        r, g, b = ezcolors.aci2rgb(aci)
    except Exception:
        r, g, b = 255, 255, 255
    return "#%02x%02x%02x" % (r, g, b)


class _Block:
    """블록 정의를 한 번만 펼쳐 둔 것 (블록 좌표)."""
    __slots__ = ("prims", "texts", "insts", "xref")

    def __init__(self):
        self.prims, self.texts, self.insts, self.xref = [], [], [], False


_MT = re.compile(r"\{\\[^;]*;|\\[ACcFfHQTWp][^;]*;|\\[LlOoKk]|[{}]")


class DxfReader:
    def __init__(self, path: Path, refs: dict | None = None, work: Path | None = None):
        self.doc, warn = _read_dxf_doc(path)
        self.warnings = list(warn)
        self.embedded: list[str] = []
        if refs:
            self._bind(refs, work or path.parent)
        self.layers = {}
        for L in self.doc.layers:
            try:
                col = "#%02x%02x%02x" % tuple(L.rgb) if L.rgb else _rgb(abs(L.color))
                self.layers[L.dxf.name] = (col, L.is_off() or L.is_frozen(), max(0, L.dxf.get("lineweight", -3)) / 100.0, L.dxf.get("linetype", ""))
            except Exception:
                self.layers[L.dxf.name] = ("#ffffff", False, 0.0, "")
        self.blocks: dict[str, _Block] = {}
        self.unsupported: dict[str, int] = {}
        self.missing_xref: set[str] = set()

    def _bind(self, refs, work, depth=0):
        """외부 참조(XREF): 함께 올린 파일을 찾아 블록 안에 합친다(참조의 참조는 3단계까지)"""
        from ezdxf import xref as X
        done = 0
        for blk in list(self.doc.blocks):
            rec = blk.block
            if rec is None or not rec.dxf.get("flags", 0) & 4:
                continue
            stem = re.split(r"[\\/]", rec.dxf.get("xref_path", "") or blk.name)[-1].rsplit(".", 1)[0].lower()
            src = refs.get(stem) or refs.get(blk.name.lower())
            if src is None:
                continue
            try:
                q = convert_dwg_to_dxf(src, work / f"x{len(self.embedded)}")[0] if src.suffix.lower() == ".dwg" else src
                sd = _read_dxf_doc(q)[0]
                L = X.Loader(sd, self.doc, conflict_policy=X.ConflictPolicy.XREF_PREFIX)
                L.load_modelspace(blk)
                L.execute(xref_prefix=blk.name)
                rec.dxf.flags = rec.dxf.get("flags", 0) & ~(4 | 8)
                o = sd.header.get("$INSBASE")
                if o:
                    rec.dxf.base_point = (o[0], o[1], 0)
                self.embedded.append(stem)
                done += 1
            except Exception as ex:
                self.warnings.append(f"참조 도면 '{stem}' 을(를) 합치지 못했습니다: {type(ex).__name__}")
        if done and depth < 3:
            self._bind(refs, work, depth + 1)

    # -- 스타일 (레이어 0 / BYBLOCK 은 부모를 따른다) --
    def _sty(self, e):
        layer = e.dxf.layer
        info = self.layers.get(layer, ("#ffffff", False, 0.0, ""))
        rgb = e.dxf.get("true_color")
        aci = e.dxf.get("color", 256)
        if rgb is not None:
            col = "#%06x" % (rgb & 0xFFFFFF)
        elif aci == 256:
            col = info[0] if layer != "0" else "^L"
        elif aci == 0:
            col = "^B"
        else:
            col = _rgb(abs(aci))
        lw = e.dxf.get("lineweight", -1)
        lt = e.dxf.get("linetype", "BYLAYER")
        if lt.upper() == "BYLAYER":
            lt = info[3]
        return (layer, col, lw / 100.0 if lw >= 0 else info[2], "" if lt.upper() in ("CONTINUOUS", "BYLAYER", "BYBLOCK") else lt)

    @staticmethod
    def _inherit(sty, parent):
        layer, col, lw, lt = sty
        if layer == "0" and parent[0] not in ("0", None):
            layer = parent[0]
        if col == "^B":
            col = parent[1]
        elif col == "^L":
            col = parent[4] if len(parent) > 4 else parent[1]
        return layer, col, lw or parent[2], lt or parent[3]

    def _hidden(self, layer):
        return self.layers.get(layer, ("", False))[1]

    def block(self, name, depth=0) -> _Block:
        b = self.blocks.get(name)
        if b is not None:
            return b
        b = _Block()
        self.blocks[name] = b
        try:
            blk = self.doc.blocks[name]
        except Exception:
            return b
        rec = blk.block
        if rec is not None and (rec.dxf.get("flags", 0) & 4) and len(blk) == 0:
            b.xref = True
            self.missing_xref.add(name)
            return b
        if depth > 10:
            return b
        for e in blk:
            self.entity(e, b.prims, b.texts, b.insts, depth + 1, -1, attdef=False)
        base = blk.base_point
        if base.x or base.y:
            off = np.array([base.x, base.y])
            b.prims = [(k, p - off, s, i, (c[0] - base.x, c[1] - base.y) if c else None, r) for k, p, s, i, c, r in b.prims]
            b.texts = [(s, x - base.x, y - base.y, *rest) for s, x, y, *rest in b.texts]
            b.insts = [(n, x - base.x, y - base.y, *rest) for n, x, y, *rest in b.insts]
        return b

    # prims: (k, pts, sty, inst, c, r)   texts: (s,x,y,h,ang,w,sty,inst,tag)   insts: (name,x,y,rot,sx,sy,attrs,parent,sty,handle)
    def entity(self, e, prims, texts, insts, depth, inst, attdef=False):
        t = e.dxftype()
        d = e.dxf
        if d.get("invisible", 0) or self._hidden(d.layer) or d.get("paperspace", 0) and depth > 0:
            return
        sty = self._sty(e)
        try:
            ext = d.get("extrusion") if d.is_supported("extrusion") else None
            flip = -1.0 if ext is not None and ext.z < -0.5 else 1.0
            if t == "LINE":
                a, b = d.start, d.end
                if abs(a.x - b.x) + abs(a.y - b.y) > 1e-9:
                    prims.append(("l", np.array([[a.x, a.y], [b.x, b.y]]), sty, inst, None, 0.0))
            elif t == "LWPOLYLINE":
                pts = [(p[0] * flip, p[1], p[2] * flip) for p in e.get_points("xyb")]
                self._poly(pts, bool(e.closed), sty, inst, prims, d.get("const_width", 0) or 0)
            elif t == "POLYLINE":
                if e.is_2d_polyline or e.is_3d_polyline:
                    pts = [(v.dxf.location.x * flip, v.dxf.location.y, v.dxf.get("bulge", 0) * flip) for v in e.vertices]
                    self._poly(pts, bool(e.is_closed), sty, inst, prims, d.get("default_start_width", 0) or 0)
            elif t == "CIRCLE":
                c = (d.center.x * flip, d.center.y)
                prims.append(("c", arc_pts(c[0], c[1], d.radius, 0, 2 * math.pi, 32), sty, inst, c, float(d.radius)))
            elif t == "ARC":
                c = (d.center.x * flip, d.center.y)
                a0, a1 = math.radians(d.start_angle), math.radians(d.end_angle)
                if flip < 0:
                    a0, a1 = math.pi - a1, math.pi - a0
                prims.append(("a", arc_pts(c[0], c[1], d.radius, a0, a1), sty, inst, c, float(d.radius)))
            elif t in ("ELLIPSE", "SPLINE"):
                pts = np.array([(p.x, p.y) for p in e.flattening(max(1e-3, 0.02 * (d.major_axis.magnitude if t == "ELLIPSE" else 50)), 8)])
                if len(pts) >= 2:
                    closed = math.dist(pts[0], pts[-1]) < 1e-6
                    prims.append(("p" if closed else "l", pts, sty, inst, None, 0.0))
            elif t in ("SOLID", "TRACE", "3DFACE"):
                v = [(p.x * flip, p.y) for p in (d.vtx0, d.vtx1, d.vtx3, d.vtx2)] if t != "3DFACE" else [(p.x, p.y) for p in (d.vtx0, d.vtx1, d.vtx2, d.vtx3)]
                v.append(v[0])
                prims.append(("f", np.array(v), sty, inst, None, 0.0))
            elif t in ("HATCH", "MPOLYGON"):
                solid = t == "HATCH" and d.get("solid_fill", 0)
                for path in e.paths:
                    pts = self._hatch_path(path, flip)
                    if pts is not None and len(pts) >= 3:
                        prims.append(("f" if solid else "h", pts, sty, inst, None, 0.0))
            elif t in ("TEXT", "ATTRIB") or (t == "ATTDEF" and attdef):
                if t == "ATTRIB" and (e.is_invisible or not d.text.strip()):
                    return
                self._text(e, sty, inst, texts, flip, d.get("tag") if t == "ATTRIB" else None)
            elif t == "MTEXT":
                self._mtext(e, sty, inst, texts)
            elif t == "INSERT":
                self._insert(e, sty, prims, texts, insts, depth, inst)
            elif t == "DIMENSION" or t.endswith("DIMENSION"):
                self._dimension(e, sty, prims, texts, inst)
            elif t in ("LEADER",):
                v = np.array([(p[0], p[1]) for p in e.vertices])
                if len(v) >= 2:
                    prims.append(("d", v, sty, inst, None, 0.0))
            elif t in ("MULTILEADER", "MLEADER", "ACAD_TABLE", "MLINE"):
                for ve in e.virtual_entities():
                    self.entity(ve, prims, texts, insts, depth + 1, inst)
            elif t == "WIPEOUT" or t in ("VIEWPORT", "POINT", "XLINE", "RAY", "ATTDEF", "OLE2FRAME", "SEQEND", "ACAD_PROXY_ENTITY", "IMAGE"):
                if t in ("OLE2FRAME", "IMAGE", "ACAD_PROXY_ENTITY"):
                    self.unsupported[t] = self.unsupported.get(t, 0) + 1
            else:
                self.unsupported[t] = self.unsupported.get(t, 0) + 1
        except Exception:
            self.unsupported[t + "(오류)"] = self.unsupported.get(t + "(오류)", 0) + 1

    def _poly(self, pts, closed, sty, inst, prims, width=0.0):
        if len(pts) < 2:
            return
        xy = [(p[0], p[1]) for p in pts]
        n = len(pts)
        # 굵은 점(도넛): 2점 닫힌 폴리라인 + 폭 → 채운 원
        if n == 2 and closed and abs(pts[0][2]) > 0.9 and abs(pts[1][2]) > 0.9:
            c = ((xy[0][0] + xy[1][0]) / 2, (xy[0][1] + xy[1][1]) / 2)
            r = math.dist(xy[0], xy[1]) / 2 + width / 2
            prims.append(("f" if width > 0.5 * r else "c", arc_pts(c[0], c[1], r, 0, 2 * math.pi, 24), sty, inst, c, r))
            return
        out, arcs = [], []
        rng = range(n if closed else n - 1)
        for i in rng:
            p0, p1 = xy[i], xy[(i + 1) % n]
            b = pts[i][2]
            if abs(b) > 1e-6 and math.dist(p0, p1) > 1e-9:
                ap, c, r = bulge_arc(p0, p1, b)
                arcs.append((ap, c, r))
                out.extend(ap.tolist() if not out else ap[1:].tolist())
            else:
                if not out:
                    out.append(p0)
                out.append(p1)
        arr = np.array(out, float)
        if len(arr) < 2:
            return
        if not closed and len(arr) > 3 and math.dist(arr[0], arr[-1]) < 1e-6 * max(1.0, float(np.abs(arr).max())):
            closed = True
        if len(rng) == 1 and arcs:                       # 호 하나짜리 폴리라인
            prims.append(("a", arcs[0][0], sty, inst, arcs[0][1], arcs[0][2]))
            return
        prims.append(("p" if closed else "l", arr, sty, inst, None, 0.0))
        for ap, c, r in arcs:                            # 문 여닫이 분석용으로 호 정보도 남긴다(화면 표시는 'x' 제외)
            prims.append(("x", ap, sty, inst, c, r))

    @staticmethod
    def _hatch_path(path, flip):
        out = []
        if hasattr(path, "vertices"):
            v = [(p[0] * flip, p[1], p[2] if len(p) > 2 else 0) for p in path.vertices]
            for i in range(len(v)):
                p0, p1 = v[i], v[(i + 1) % len(v)]
                out.append(p0[:2])
                if abs(p0[2]) > 1e-6 and math.dist(p0[:2], p1[:2]) > 1e-9:
                    out.extend(bulge_arc(p0[:2], p1[:2], p0[2] * flip)[0][1:-1].tolist())
        else:
            for ed in path.edges:
                n = type(ed).__name__
                if n == "LineEdge":
                    out.append((ed.start[0] * flip, ed.start[1]))
                    out.append((ed.end[0] * flip, ed.end[1]))
                elif n == "ArcEdge":
                    a0, a1 = math.radians(ed.start_angle), math.radians(ed.end_angle)
                    pp = arc_pts(ed.center[0], ed.center[1], ed.radius, a0, a1)
                    if not ed.ccw:
                        pp = pp[::-1]
                    pp[:, 0] *= flip
                    out.extend(pp.tolist())
        if len(out) < 3:
            return None
        out.append(out[0])
        return np.array(out, float)

    def _text(self, e, sty, inst, texts, flip, tag):
        d = e.dxf
        s = (e.plain_text() if hasattr(e, "plain_text") else d.text).strip()
        if not s:
            return
        h = float(d.height)
        wf = float(d.get("width", 1.0) or 1.0)
        w = text_width(s, h, wf)
        ang = math.radians(d.get("rotation", 0.0))
        ha, va = d.get("halign", 0), d.get("valign", 0)
        p = d.insert
        if (ha or va) and d.hasattr("align_point"):
            p = d.align_point
            if ha in (3, 5) and d.hasattr("insert"):       # aligned / fit
                q = d.insert
                w = max(math.dist((p.x, p.y), (q.x, q.y)), 1e-6)
                ang = math.atan2(p.y - q.y, p.x - q.x)
                p = d.insert
                ha = 0
        dx = {0: w / 2, 1: 0.0, 2: -w / 2, 4: 0.0}.get(ha, w / 2)
        dy = {0: h / 2, 1: h / 2, 2: 0.0, 3: -h / 2}.get(va, h / 2)
        if ha == 4:
            dy = 0.0
        x = p.x * flip + dx * math.cos(ang) - dy * math.sin(ang)
        y = p.y + dx * math.sin(ang) + dy * math.cos(ang)
        texts.append((s, x, y, h, ang, w, sty, inst, tag))

    def _mtext(self, e, sty, inst, texts):
        d = e.dxf
        raw = e.plain_text(split=False)
        lines = [x.strip() for x in raw.replace("\r", "").split("\n")]
        if not any(lines):
            return
        h = float(d.char_height)
        lh = h * 1.66 * float(d.get("line_spacing_factor", 1.0) or 1.0)
        ang = math.radians(e.get_rotation() if hasattr(e, "get_rotation") else d.get("rotation", 0.0))
        ap = d.get("attachment_point", 1)
        col, row = (ap - 1) % 3, (ap - 1) // 3
        total = lh * (len(lines) - 1) + h
        y0 = {0: 0.0, 1: total / 2, 2: total}[row]
        for i, s in enumerate(lines):
            if not s:
                continue
            w = text_width(s, h)
            dx = {0: w / 2, 1: 0.0, 2: -w / 2}[col]
            dy = y0 - h / 2 - i * lh
            texts.append((s, d.insert.x + dx * math.cos(ang) - dy * math.sin(ang), d.insert.y + dx * math.sin(ang) + dy * math.cos(ang), h, ang, w, sty, inst, None))

    def _insert(self, e, sty, prims, texts, insts, depth, parent):
        d = e.dxf
        name = d.name
        if d.get("row_count", 1) * d.get("column_count", 1) > 1 and (d.get("row_spacing", 0) or d.get("column_spacing", 0)):
            for sub in e.multi_insert():
                self._insert(sub, sty, prims, texts, insts, depth, parent)
            return
        b = self.block(name, depth)
        m = e.matrix44()
        ux = m.transform_direction((1, 0, 0))
        uy = m.transform_direction((0, 1, 0))
        o = m.transform((0, 0, 0))
        A = np.array([[ux.x, uy.x], [ux.y, uy.y]])
        T = np.array([o.x, o.y])
        sx, sy = math.hypot(ux.x, ux.y), math.hypot(uy.x, uy.y)
        det = A[0, 0] * A[1, 1] - A[0, 1] * A[1, 0]
        rot = math.atan2(ux.y, ux.x)
        attrs = {}
        idx = len(insts)
        linfo = self.layers.get(d.layer, ("#ffffff", False, 0.0, ""))
        par = (*sty, linfo[0])
        insts.append((name, T[0], T[1], rot, sx, sy if det > 0 else -sy, attrs, parent, sty, d.get("handle")))
        off = len(insts)
        for n2, x, y, r2, sx2, sy2, at2, p2, s2, h2 in b.insts:
            q = A @ (x, y) + T
            dirv = A @ (math.cos(r2), math.sin(r2))
            insts.append((n2, q[0], q[1], math.atan2(dirv[1], dirv[0]), sx2 * sx, sy2 * sy * (1 if det > 0 else -1), at2, idx if p2 < 0 else off + p2, self._inherit(s2, par), h2))
        scale = math.sqrt(abs(det)) if det else 1.0
        uniform = abs(sx - sy) < 1e-3 * max(sx, sy, 1e-9)
        cache = {}
        for k, pts, s2, i2, c, r in b.prims:
            ns = cache.get(s2)
            if ns is None:
                ns = cache[s2] = self._inherit(s2, par)
                hid = self._hidden(s2[0])
                cache[("h", s2)] = hid
            if cache[("h", s2)]:
                continue
            np2 = pts @ A.T + T
            if c is not None and uniform:
                cc = A @ c + T
                prims.append((k, np2, ns, idx if i2 < 0 else off + i2, (float(cc[0]), float(cc[1])), r * scale))
            else:
                k2 = {"c": "p", "a": "l", "x": "x"}.get(k, k) if c is not None else k
                if k2 != "x":
                    prims.append((k2, np2, ns, idx if i2 < 0 else off + i2, None, 0.0))
        for s, x, y, h, ang, w, s2, i2, tag in b.texts:
            q = A @ (x, y) + T
            dv = A @ (math.cos(ang), math.sin(ang))
            uv = A @ (-math.sin(ang), math.cos(ang))
            a2 = math.atan2(dv[1], dv[0])
            texts.append((s, q[0], q[1], h * math.hypot(*uv), a2, w * math.hypot(*dv), self._inherit(s2, par), idx if i2 < 0 else off + i2, tag))
        for a in e.attribs:
            if a.dxf.text.strip():
                attrs[a.dxf.tag] = a.dxf.text.strip()
            if not a.is_invisible:
                self._text(a, self._inherit(self._sty(a), par), idx, texts, 1.0, a.dxf.tag)

    def _dimension(self, e, sty, prims, texts, inst):
        name = e.dxf.get("geometry")
        b = self.block(name) if name else None
        if b:
            for k, pts, s2, i2, c, r in b.prims:
                prims.append(("d", pts, self._inherit(s2, (*sty, sty[1])), inst, None, 0.0))
            for s, x, y, h, ang, w, s2, i2, tag in b.texts:
                texts.append((s, x, y, h, ang, w, self._inherit(s2, (*sty, sty[1])), inst, "DIM"))
        try:
            val = float(e.get_measurement())
            p1, p2 = e.dxf.get("defpoint2"), e.dxf.get("defpoint3")
            if isinstance(val, float) and p1 is not None and p2 is not None and (e.dxf.dimtype & 15) in (0, 1):
                self.dims.append({"value": val, "text": e.dxf.get("text", ""), "shown": " ".join(t[0] for t in b.texts) if b else "", "p1": (p1.x, p1.y), "p2": (p2.x, p2.y)})
        except Exception:
            pass

    def read(self, layout) -> Raw:
        raw = Raw("dxf")
        self.dims = raw.dims
        prims, texts, insts, tops = [], [], [], []
        ptop, ttop, itop = [], [], []
        for e in layout:
            n0, n1, n2 = len(prims), len(texts), len(insts)
            self.entity(e, prims, texts, insts, 0, -1)
            if len(prims) > n0 or len(texts) > n1 or len(insts) > n2:
                ti = len(tops)
                tops.append((e.dxf.get("handle") or f"n{ti}", e.dxftype()))
                ptop += [ti] * (len(prims) - n0)
                ttop += [ti] * (len(texts) - n1)
                itop += [ti] * (len(insts) - n2)
        fix = lambda s: (s[0], s[1] if not s[1].startswith("^") else self.layers.get(s[0], ("#ffffff",))[0], s[2], s[3])  # noqa: E731
        raw.tops = tops
        for (n, x, y, rot, sx, sy, at, par, s, h), ti in zip(insts, itop):
            raw.insts.append(Inst(n, float(x), float(y), rot, sx, sy, at, par, ti, raw.style(*fix(s)), h or tops[ti][0]))
        for (k, pts, s, i, c, r), ti in zip(prims, ptop):
            if not np.isfinite(pts).all():
                continue
            raw.prims.append(Prim(k, pts, raw.style(*fix(s)), i, ti, c, r))
        for (s, x, y, h, ang, w, st, i, tag), ti in zip(texts, ttop):
            raw.texts.append(Text(s, float(x), float(y), float(h), ang, float(w), raw.style(*fix(st)), i, ti, tag))
        finish_inst_bbox(raw)
        code = int(self.doc.header.get("$INSUNITS", 0) or 0)
        if code in INSUNITS_MM:
            raw.unit_mm, raw.unit_basis = INSUNITS_MM[code], "CAD 파일 단위 설정"
        return raw


def finish_inst_bbox(raw: Raw):
    boxes = {}
    for p in raw.prims:
        i = p.inst
        while i >= 0:
            b = boxes.get(i)
            if b is None:
                boxes[i] = list(p.bb)
            else:
                b[0], b[1], b[2], b[3] = min(b[0], p.bb[0]), min(b[1], p.bb[1]), max(b[2], p.bb[2]), max(b[3], p.bb[3])
            raw.insts[i].n += 1
            i = raw.insts[i].parent
    for i, ins in enumerate(raw.insts):
        ins.bb = tuple(boxes[i]) if i in boxes else (ins.x, ins.y, ins.x, ins.y)


def read_cad(path: Path, work: Path, refs: dict | None = None) -> list[Raw]:
    """DWG/DXF → [모델공간 Raw, 배치공간 Raw...]"""
    warnings = []
    if path.suffix.lower() == ".dwg":
        path, warnings = convert_dwg_to_dxf(path, work)
    try:
        rd = DxfReader(path, refs, work)
    except ConversionError:
        raise
    except Exception as ex:
        raise ConversionError(f"CAD 파일을 읽지 못했습니다: {type(ex).__name__}: {str(ex)[:200]}")
    doc = rd.doc
    model = rd.read(doc.modelspace())
    model.name = "Model"
    model.warnings = warnings + rd.warnings
    out = [model]
    for L in doc.layouts:
        if L.name == "Model" or len(L) < 3:
            continue
        vps = []
        for v in L:
            if v.dxftype() == "VIEWPORT" and v.dxf.get("id", 0) != 1 and v.dxf.get("status", 1) != 0:
                try:
                    w, h, vh = float(v.dxf.width), float(v.dxf.height), float(v.dxf.view_height)
                    if w > 0 and h > 0 and vh > 0:
                        k = h / vh
                        vps.append({"cx": v.dxf.center.x, "cy": v.dxf.center.y, "w": w, "h": h, "k": k,
                                    "mx": v.dxf.view_center_point.x, "my": v.dxf.view_center_point.y})
                except Exception:
                    pass
        paper = rd.read(L)
        paper.name = L.name
        paper.viewports = vps  # type: ignore[attr-defined]
        if vps or len(paper.prims) >= 50:
            out.append(paper)
    if rd.missing_xref:
        model.warnings.append("외부 참조(XREF) 도면이 빠져 있습니다: " + ", ".join(sorted(rd.missing_xref)[:8]) + " — 해당 파일도 함께 올리면 자동으로 합칩니다.")
    model.xrefs = sorted(rd.missing_xref)  # type: ignore[attr-defined]
    model.embedded = sorted(set(rd.embedded))  # type: ignore[attr-defined]
    if rd.embedded:
        model.warnings.append("참조 도면을 합쳤습니다: " + ", ".join(sorted(set(rd.embedded))[:8]))
    if rd.unsupported:
        model.warnings.append("읽지 못한 CAD 객체: " + ", ".join(f"{k} {v}개" for k, v in sorted(rd.unsupported.items(), key=lambda t: -t[1])[:6]))
    return out
