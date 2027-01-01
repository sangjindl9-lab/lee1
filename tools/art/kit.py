"""BLACKOUT 3D 모델 제작 도구(Blender Python).

좌표는 Blender 기준(x 동쪽, y 북쪽, z 위, 1 = 1m)으로 만들고, 내보낼 때 Unity 좌표(x, y 위, z 북쪽)로 바꾼다.
모든 면은 공용 트림 아틀라스(tools/art/atlas.py)의 띠를 쓰고 색은 정점 색으로 입힌다.

정점 자료
  색 RGB  : 색조(선형 색 공간), A: 주변광 차폐(AO)
  UV0     : 아틀라스 좌표
  UV1     : (난수 씨앗, 발광 종류)  0 없음 / 0.25 창문 / 0.5 전등·간판 / 0.75 자체 전원 경고등
  UV2     : 창문 안쪽 좌표(0~1) 또는 (밝기 배율, 0)
"""
import json
import math
import os
import random
import struct
import zlib

import numpy as np

HERE = os.path.dirname(__file__)
with open(os.path.join(HERE, "bands.json"), encoding="utf-8") as _f:
    ATLAS = json.load(_f)
BANDS = ATLAS["bands"]
SIGNS = ATLAS["signs"]
MPW = ATLAS["metersPerWidth"]

E_NONE, E_WINDOW, E_LIGHT, E_BEACON = 0.0, 0.25, 0.5, 0.75


def srgb_to_linear(c):
    return tuple(((v / 12.92) if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in c)


def rgb(hexstr):
    h = hexstr.lstrip("#")
    return tuple(int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4))


def v_add(a, b): return (a[0] + b[0], a[1] + b[1], a[2] + b[2])
def v_sub(a, b): return (a[0] - b[0], a[1] - b[1], a[2] - b[2])
def v_mul(a, s): return (a[0] * s, a[1] * s, a[2] * s)
def v_len(a): return math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2])
def v_cross(a, b): return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def v_norm(a):
    l = v_len(a)
    return (a[0] / l, a[1] / l, a[2] / l) if l > 1e-9 else (0.0, 0.0, 1.0)


class Part:
    """모델의 한 덩어리. 면을 모으기만 하고, 마지막에 배열로 굳힌다."""

    def __init__(self, name="body", pivot=(0, 0, 0)):
        self.name = name
        self.pivot = pivot
        self.pos, self.nrm, self.col, self.uv0, self.uv1, self.uv2 = [], [], [], [], [], []
        self.aop = []     # AO 를 잴 위치(면 안쪽으로 조금 들여서 모서리 그늘이 면 전체로 번지지 않게 한다)
        self.tris = []
        self.rng = random.Random(zlib.crc32(name.encode()))
        self._xf = []     # 변환 스택: (회전(도), 이동)

    # ── 변환 ──────────────────────────────────────────────────────────────
    def push(self, at=(0, 0, 0), rot=0.0):
        self._xf.append((math.radians(rot), at))

    def pop(self):
        self._xf.pop()

    def _apply(self, p, direction=False):
        for ang, at in reversed(self._xf):
            c, s = math.cos(ang), math.sin(ang)
            p = (p[0] * c - p[1] * s, p[0] * s + p[1] * c, p[2])
            if not direction:
                p = (p[0] + at[0], p[1] + at[1], p[2] + at[2])
        return p

    # ── 기본 면 ───────────────────────────────────────────────────────────
    def poly(self, pts, uvs, tint, em=(0.0, E_NONE), uv2=None, normals=None):
        """바깥에서 볼 때 반시계 방향으로 점을 준다."""
        pts = [self._apply(p) for p in pts]
        if normals is None:
            n = v_norm(v_cross(v_sub(pts[1], pts[0]), v_sub(pts[-1], pts[0])))
            normals = [n] * len(pts)
        else:
            normals = [self._apply(n, True) for n in normals]
        lin = srgb_to_linear(tint)
        base = len(self.pos)
        cx = sum(q[0] for q in pts) / len(pts); cy = sum(q[1] for q in pts) / len(pts); cz = sum(q[2] for q in pts) / len(pts)
        for i, p in enumerate(pts):
            dx, dy, dz = cx - p[0], cy - p[1], cz - p[2]
            dl = math.sqrt(dx * dx + dy * dy + dz * dz)
            k = min(0.3, 0.6 / dl) if dl > 1e-6 else 0.0           # 최대 0.6m 까지만 들인다
            self.aop.append((p[0] + dx * k, p[1] + dy * k, p[2] + dz * k))
            self.pos.append(p)
            self.nrm.append(normals[i])
            self.col.append((lin[0], lin[1], lin[2], 1.0))
            self.uv0.append(uvs[i])
            self.uv1.append(em)
            self.uv2.append(uv2[i] if uv2 else (0.0, 0.0))
        for i in range(1, len(pts) - 1):
            self.tris.append((base, base + i, base + i + 1))

    def quad(self, p0, p1, p2, p3, band, tint, uorg=0.0, vorg=0.0, em=(0.0, E_NONE), uv2=None, normals=None):
        """p0→p1 이 가로(띠의 U), p0→p3 이 세로(띠의 V)."""
        b = BANDS[band]
        w, h = v_len(v_sub(p1, p0)), v_len(v_sub(p3, p0))
        u0, u1 = uorg / MPW, (uorg + w) / MPW
        span = b["v1"] - b["v0"]
        t0 = min(1.0, max(0.0, vorg / b["metersH"]))
        t1 = min(1.0, max(0.0, (vorg + h) / b["metersH"]))
        va, vb = b["v0"] + span * t0, b["v0"] + span * t1
        self.poly([p0, p1, p2, p3], [(u0, va), (u1, va), (u1, vb), (u0, vb)], tint, em, uv2, normals)

    def flat(self, pts, tint, band="white", em=(0.0, E_NONE), uv2=None):
        """무늬가 필요 없는 면(단색 띠의 한 점을 쓴다)."""
        b = BANDS[band]
        uv = (0.5, (b["v0"] + b["v1"]) * 0.5)
        self.poly(pts, [uv] * len(pts), tint, em, uv2)

    def surface(self, pts, band, tint, scale=1.0):
        """수평에 가까운 넓은 면(지붕·바닥). 실제 좌표로 무늬를 깐다. 세로 폭이 띠보다 크면 눌려 보이므로 잘게 나눠 쓴다."""
        b = BANDS[band]
        span = b["v1"] - b["v0"]
        ys = [p[1] for p in pts]
        y0 = min(ys)
        uvs = []
        for p in pts:
            t = min(1.0, max(0.0, (p[1] - y0) * scale / b["metersH"]))
            uvs.append((p[0] * scale / MPW, b["v0"] + span * t))
        self.poly(pts, uvs, tint)

    # ── 벽 ────────────────────────────────────────────────────────────────
    def wall(self, a, b, z0, z1, band, tint, openings=(), lod=0, frame=rgb("#E9EDF0"), glass=rgb("#9FB4C8"),
             depth=0.14, uorg=0.0, sill=True):
        """a→b 로 선 수직 벽. 바깥에서 보면 a 가 왼쪽이다.
        openings: (왼쪽 거리, 바닥 높이, 폭, 높이, 종류) — 종류: 'win' 창문, 'door' 문, 'shop' 쇼윈도, 'gar' 차고문, 'hole' 뚫린 곳
        """
        ax, ay = a
        bx, by = b
        length = math.hypot(bx - ax, by - ay)
        if length < 1e-6:
            return
        dx, dy = (bx - ax) / length, (by - ay) / length
        nx, ny = dy, -dx                                   # 바깥 법선 = 방향 × 위
        band_h = BANDS[band]["metersH"]

        def P(u, z, inset=0.0):
            return (ax + dx * u - nx * inset, ay + dy * u - ny * inset, z)

        us = {0.0, length}
        zs = {z0, z1}
        k = 1
        while z0 + k * band_h < z1 - 1e-4:                 # 무늬가 늘어나지 않게 띠 높이마다 자른다
            zs.add(z0 + k * band_h)
            k += 1
        ops = []
        for (ou, oz, ow, oh, kind) in openings:
            u_a, u_b = max(0.0, ou), min(length, ou + ow)
            z_a, z_b = max(z0, z0 + oz), min(z1, z0 + oz + oh)
            if u_b - u_a < 0.05 or z_b - z_a < 0.05:
                continue
            ops.append((u_a, u_b, z_a, z_b, kind))
            us.update((u_a, u_b))
            zs.update((z_a, z_b))
        us, zs = sorted(us), sorted(zs)

        if lod >= 1:
            # 멀리서 볼 모델: 벽을 자르지 않고 통으로 깔고, 창과 문은 벽 앞에 얇게 덧붙인다(면 수 절약).
            zcuts = sorted(z for z in zs if abs((z - z0) % band_h) < 1e-4 or abs((z - z0) % band_h - band_h) < 1e-4 or z in (z0, z1))
            for j in range(len(zcuts) - 1):
                self.quad(P(0.0, zcuts[j]), P(length, zcuts[j]), P(length, zcuts[j + 1]), P(0.0, zcuts[j + 1]), band, tint, uorg, 0.0)
            for (u_a, u_b, z_a, z_b, kind) in ops:
                self._opening(lambda u, z, inset=0.0: P(u, z, inset - 0.06), u_a, u_b, z_a, z_b, kind, lod, tint, frame, glass, depth, sill)
            return

        def covered(uc, zc):
            for (u_a, u_b, z_a, z_b, _k) in ops:
                if u_a - 1e-5 <= uc <= u_b + 1e-5 and z_a - 1e-5 <= zc <= z_b + 1e-5:
                    return True
            return False

        for i in range(len(us) - 1):
            j = 0
            while j < len(zs) - 1:
                uc = (us[i] + us[i + 1]) * 0.5
                if covered(uc, (zs[j] + zs[j + 1]) * 0.5):
                    j += 1
                    continue
                self.quad(P(us[i], zs[j]), P(us[i + 1], zs[j]), P(us[i + 1], zs[j + 1]), P(us[i], zs[j + 1]),
                          band, tint, uorg + us[i], (zs[j] - z0) % band_h)
                j += 1

        for (u_a, u_b, z_a, z_b, kind) in ops:
            self._opening(P, u_a, u_b, z_a, z_b, kind, lod, tint, frame, glass, depth, sill)

    def _opening(self, P, u_a, u_b, z_a, z_b, kind, lod, wall_tint, frame, glass, depth, sill):
        # 씨앗은 창의 위치로 정한다. LOD 가 바뀌어도 같은 창이 같은 씨앗을 가져야 불 켜진 창이 바뀌지 않는다.
        c = self._apply(P((u_a + u_b) * 0.5, (z_a + z_b) * 0.5))
        seed = (math.sin(c[0] * 12.9898 + c[1] * 78.233 + c[2] * 37.719) * 43758.5453) % 1.0
        if kind == "hole":
            return
        d = depth if lod == 0 else 0.03
        reveal = tuple(c * 0.82 for c in wall_tint)
        if lod == 0:                                        # 창 둘레 안쪽 면
            self.flat([P(u_a, z_a), P(u_a, z_a, d), P(u_a, z_b, d), P(u_a, z_b)], reveal)
            self.flat([P(u_b, z_a, d), P(u_b, z_a), P(u_b, z_b), P(u_b, z_b, d)], reveal)
            self.flat([P(u_a, z_b, d), P(u_b, z_b, d), P(u_b, z_b), P(u_a, z_b)], reveal)
            self.flat([P(u_a, z_a), P(u_b, z_a), P(u_b, z_a, d), P(u_a, z_a, d)], reveal)
        if kind in ("door", "gar"):
            tint = rgb("#4A5560") if kind == "door" else rgb("#8E979F")
            band = "white" if kind == "door" else "corrugated"
            self.quad(P(u_a, z_a, d), P(u_b, z_a, d), P(u_b, z_b, d), P(u_a, z_b, d), band, tint, u_a, 0.0)
            if lod == 0 and kind == "door":
                w = u_b - u_a                               # 문 위쪽 작은 유리창과 손잡이
                gz = z_a + (z_b - z_a) * 0.62
                self.quad(P(u_a + w * 0.2, gz, d - 0.01), P(u_b - w * 0.2, gz, d - 0.01), P(u_b - w * 0.2, z_b - 0.15, d - 0.01), P(u_a + w * 0.2, z_b - 0.15, d - 0.01),
                          "glass", glass, 0, 0, (seed, E_WINDOW), [(0, 0), (1, 0), (1, 1), (0, 1)])
                hz = z_a + 1.0
                self.flat([P(u_b - 0.18, hz, d - 0.03), P(u_b - 0.10, hz, d - 0.03), P(u_b - 0.10, hz + 0.12, d - 0.03), P(u_b - 0.18, hz + 0.12, d - 0.03)], rgb("#C9CED3"), "metal")
            return
        # 유리
        self.quad(P(u_a, z_a, d), P(u_b, z_a, d), P(u_b, z_b, d), P(u_a, z_b, d), "glass", glass, 0, 0,
                  (seed, E_WINDOW), [(0, 0), (1, 0), (1, 1), (0, 1)])
        if lod > 0:
            return
        f = 0.05 if kind == "win" else 0.07                 # 창틀
        fi = d - 0.02

        def bar(u0, u1, zz0, zz1):
            self.flat([P(u0, zz0, fi), P(u1, zz0, fi), P(u1, zz1, fi), P(u0, zz1, fi)], frame)

        bar(u_a, u_b, z_a, z_a + f)
        bar(u_a, u_b, z_b - f, z_b)
        bar(u_a, u_a + f, z_a + f, z_b - f)
        bar(u_b - f, u_b, z_a + f, z_b - f)
        w, h = u_b - u_a, z_b - z_a
        if kind == "win":
            if w > 0.9:
                bar(u_a + w * 0.5 - f * 0.4, u_a + w * 0.5 + f * 0.4, z_a + f, z_b - f)
            if h > 1.5:
                bar(u_a + f, u_b - f, z_a + h * 0.62, z_a + h * 0.62 + f * 0.8)
            if sill:                                        # 창대
                s0, s1 = u_a - 0.06, u_b + 0.06
                self.flat([P(s0, z_a - 0.05, -0.07), P(s1, z_a - 0.05, -0.07), P(s1, z_a, -0.07), P(s0, z_a, -0.07)], frame)
                self.flat([P(s0, z_a, -0.07), P(s1, z_a, -0.07), P(s1, z_a), P(s0, z_a)], frame)
                self.flat([P(s1, z_a - 0.05, -0.07), P(s0, z_a - 0.05, -0.07), P(s0, z_a - 0.05), P(s1, z_a - 0.05)], frame)
        else:                                               # 쇼윈도: 세로 살 여러 개
            n = max(1, int(w / 1.4))
            for i in range(1, n):
                uu = u_a + w * i / n
                bar(uu - f * 0.4, uu + f * 0.4, z_a + f, z_b - f)

    # ── 상자·원통 ─────────────────────────────────────────────────────────
    def box(self, x0, y0, z0, x1, y1, z1, tint, band="white", top=None, top_band=None, faces="nsewtb", lod=0):
        """축에 나란한 상자. faces: n 북, s 남, e 동, w 서, t 위, b 아래."""
        top = top or tint
        top_band = top_band or band
        if "s" in faces: self.wall((x0, y0), (x1, y0), z0, z1, band, tint, lod=lod)
        if "e" in faces: self.wall((x1, y0), (x1, y1), z0, z1, band, tint, lod=lod)
        if "n" in faces: self.wall((x1, y1), (x0, y1), z0, z1, band, tint, lod=lod)
        if "w" in faces: self.wall((x0, y1), (x0, y0), z0, z1, band, tint, lod=lod)
        if "t" in faces: self.roof_quad((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1), top_band, top)
        if "b" in faces: self.flat([(x0, y1, z0), (x1, y1, z0), (x1, y0, z0), (x0, y0, z0)], tuple(c * 0.7 for c in tint))

    def roof_quad(self, p0, p1, p2, p3, band, tint, step=None):
        """넓은 경사·수평 면을 띠 높이만큼씩 잘라 무늬가 늘어나지 않게 깐다. p0→p1 이 처마 방향."""
        b = BANDS[band]
        step = step or b["metersH"]
        depth = v_len(v_sub(p3, p0))
        n = max(1, int(math.ceil(depth / step - 1e-6)))
        if band in ("white", "metal", "paint", "glass"):
            n = 1
        for i in range(n):
            t0, t1 = i / n, (i + 1) / n
            a0 = v_add(p0, v_mul(v_sub(p3, p0), t0)); a1 = v_add(p1, v_mul(v_sub(p2, p1), t0))
            b0 = v_add(p0, v_mul(v_sub(p3, p0), t1)); b1 = v_add(p1, v_mul(v_sub(p2, p1), t1))
            self.quad(a0, a1, b1, b0, band, tint, 0.0, 0.0)

    def cyl(self, cx, cy, z0, z1, r0, tint, r1=None, seg=10, band="white", cap=True, em=(0.0, E_NONE), uv2=None, bottom=False):
        """수직 원통·원뿔대. 옆면은 부드러운 법선."""
        r1 = r0 if r1 is None else r1
        b = BANDS[band]
        uvm = (0.5, (b["v0"] + b["v1"]) * 0.5)
        slope = (r0 - r1) / max(1e-6, (z1 - z0))
        for i in range(seg):
            a0, a1 = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg
            c0, s0, c1, s1 = math.cos(a0), math.sin(a0), math.cos(a1), math.sin(a1)
            pts = [(cx + c0 * r0, cy + s0 * r0, z0), (cx + c1 * r0, cy + s1 * r0, z0), (cx + c1 * r1, cy + s1 * r1, z1), (cx + c0 * r1, cy + s0 * r1, z1)]
            n0, n1 = v_norm((c0, s0, slope)), v_norm((c1, s1, slope))
            if band in ("white", "metal", "glass", "paint"):
                uvs = [uvm] * 4
            else:
                arc = 2 * math.pi * r0 / seg
                uvs = [(i * arc / MPW, b["v0"]), ((i + 1) * arc / MPW, b["v0"]), ((i + 1) * arc / MPW, b["v1"]), (i * arc / MPW, b["v1"])]
            self.poly(pts, uvs, tint, em, uv2 and [uv2] * 4, [n0, n1, n1, n0])
        if cap and r1 > 1e-4:
            self.flat([(cx + math.cos(2 * math.pi * i / seg) * r1, cy + math.sin(2 * math.pi * i / seg) * r1, z1) for i in range(seg)], tint, "white" if band not in ("metal",) else band, em, uv2 and [uv2] * seg)
        if bottom:
            self.flat([(cx + math.cos(-2 * math.pi * i / seg) * r0, cy + math.sin(-2 * math.pi * i / seg) * r0, z0) for i in range(seg)], tint, "white", em)

    def tube(self, p0, p1, r, tint, seg=6, band="white", em=(0.0, E_NONE), uv2=None):
        """두 점을 잇는 관(배관·난간·전선 지지물)."""
        axis = v_sub(p1, p0)
        length = v_len(axis)
        if length < 1e-6:
            return
        w = v_norm(axis)
        ref = (0, 0, 1) if abs(w[2]) < 0.9 else (1, 0, 0)
        u = v_norm(v_cross(ref, w))
        v = v_cross(w, u)
        b = BANDS[band]
        uvm = (0.5, (b["v0"] + b["v1"]) * 0.5)
        for i in range(seg):
            a0, a1 = 2 * math.pi * i / seg, 2 * math.pi * (i + 1) / seg
            n0 = v_add(v_mul(u, math.cos(a0)), v_mul(v, math.sin(a0)))
            n1 = v_add(v_mul(u, math.cos(a1)), v_mul(v, math.sin(a1)))
            pts = [v_add(p0, v_mul(n0, r)), v_add(p0, v_mul(n1, r)), v_add(p1, v_mul(n1, r)), v_add(p1, v_mul(n0, r))]
            self.poly(pts, [uvm] * 4, tint, em, uv2 and [uv2] * 4, [n0, n1, n1, n0])

    def ball(self, cx, cy, cz, r, tint, squash=1.0, seg=8, rings=5, band="white", em=(0.0, E_NONE), uv2=None, jitter=0.0):
        """구(나무 잎 덩어리·전구). jitter 를 주면 울퉁불퉁해진다."""
        b = BANDS[band]
        uvm = (0.5, (b["v0"] + b["v1"]) * 0.5)
        rows = []
        for j in range(rings + 1):
            phi = math.pi * j / rings
            row = []
            for i in range(seg):
                th = 2 * math.pi * i / seg
                k = 1.0 + (self.rng.random() - 0.5) * jitter if 0 < j < rings else 1.0
                n = (math.sin(phi) * math.cos(th), math.sin(phi) * math.sin(th), math.cos(phi))
                row.append(((cx + n[0] * r * k, cy + n[1] * r * k, cz + n[2] * r * k * squash), n))
            rows.append(row)
        for j in range(rings):
            for i in range(seg):
                a, bq = rows[j][i], rows[j][(i + 1) % seg]
                c, d = rows[j + 1][(i + 1) % seg], rows[j + 1][i]
                if j == 0:
                    self.poly([a[0], d[0], c[0]], [uvm] * 3, tint, em, uv2 and [uv2] * 3, [a[1], d[1], c[1]])
                elif j == rings - 1:
                    self.poly([a[0], d[0], bq[0]], [uvm] * 3, tint, em, uv2 and [uv2] * 3, [a[1], d[1], bq[1]])
                else:
                    self.poly([a[0], d[0], c[0], bq[0]], [uvm] * 4, tint, em, uv2 and [uv2] * 4, [a[1], d[1], c[1], bq[1]])

    def sign(self, a, b, z0, z1, sign_id, out=0.06, bright=1.0, backing=rgb("#2A3038")):
        """a→b 벽면에 붙는 간판. 전기가 들어오면 스스로 빛난다."""
        ax, ay = a
        bx, by = b
        length = math.hypot(bx - ax, by - ay)
        dx, dy = (bx - ax) / length, (by - ay) / length
        nx, ny = dy, -dx
        s = SIGNS[sign_id]
        p = [(ax + nx * out, ay + ny * out, z0), (bx + nx * out, by + ny * out, z0), (bx + nx * out, by + ny * out, z1), (ax + nx * out, ay + ny * out, z1)]
        self.poly(p, [(s["u0"], s["v0"]), (s["u1"], s["v0"]), (s["u1"], s["v1"]), (s["u0"], s["v1"])], (1, 1, 1), (self.rng.random(), E_LIGHT), [(bright, 0)] * 4)
        # 간판 옆면(두께)
        q = [(ax, ay, z0), (bx, by, z0), (bx, by, z1), (ax, ay, z1)]
        self.flat([q[0], p[0], p[3], q[3]], backing)
        self.flat([p[1], q[1], q[2], p[2]], backing)
        self.flat([p[3], p[2], q[2], q[3]], backing)
        self.flat([q[0], q[1], p[1], p[0]], backing)


class Model:
    """부품(Part) 여러 개와 부착점(anchor)으로 이뤄진 모델. LOD 별로 따로 만든다."""

    def __init__(self, name, category):
        self.name = name
        self.category = category
        self.lods = []          # [ {part이름: Part} ]
        self.anchors = []       # {"name", "pos"}
        self.meta = {}

    def add_lod(self, parts):
        self.lods.append({p.name: p for p in parts})

    def anchor(self, name, pos):
        if any(a["name"] == name for a in self.anchors):                        # LOD 마다 다시 불려도 한 번만 남긴다
            return
        self.anchors.append({"name": name, "pos": [pos[0], pos[2], pos[1]]})   # Unity 좌표로 저장


# ── 주변광 차폐(AO) ────────────────────────────────────────────────────────────
def _hemisphere(n, count, rnd):
    t = v_norm(v_cross(n, (0.0, 0.0, 1.0) if abs(n[2]) < 0.9 else (1.0, 0.0, 0.0)))
    b = v_cross(n, t)
    dirs = []
    for _ in range(count):
        u1, u2 = rnd.random(), rnd.random()
        r, th = math.sqrt(u1), 2 * math.pi * u2
        x, y, z = r * math.cos(th), r * math.sin(th), math.sqrt(max(0.0, 1 - u1))
        dirs.append((t[0] * x + b[0] * y + n[0] * z, t[1] * x + b[1] * y + n[1] * z, t[2] * x + b[2] * y + n[2] * z))
    return dirs


def bake_ao(parts, ground=True, rays=20, reach=3.0, strength=0.85):
    """정점마다 반구 방향으로 광선을 쏘아 가려진 비율을 정점 색 알파에 적는다. 바닥 면도 가리는 물체로 넣는다."""
    import bpy  # noqa: F401  (mathutils 는 bpy 를 먼저 불러야 쓸 수 있다)
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree
    verts, polys = [], []
    for p in parts:
        base = len(verts)
        verts.extend(p.pos)
        polys.extend((a + base, b + base, c + base) for (a, b, c) in p.tris)
    if not verts:
        return
    if ground:
        base = len(verts)
        verts.extend([(-200, -200, 0), (200, -200, 0), (200, 200, 0), (-200, 200, 0)])
        polys.extend([(base, base + 1, base + 2), (base, base + 2, base + 3)])
    tree = BVHTree.FromPolygons([Vector(v) for v in verts], polys, epsilon=0.0)
    rnd = random.Random(7)
    cache = {}
    for p in parts:
        for i, pos in enumerate(p.aop):
            n = p.nrm[i]
            key = (round(pos[0], 3), round(pos[1], 3), round(pos[2], 3), round(n[0], 2), round(n[1], 2), round(n[2], 2))
            ao = cache.get(key)
            if ao is None:
                origin = Vector((pos[0] + n[0] * 0.03, pos[1] + n[1] * 0.03, pos[2] + n[2] * 0.03))
                hit = 0.0
                for d in _hemisphere(n, rays, rnd):
                    res = tree.ray_cast(origin, Vector(d), reach)
                    if res[0] is not None:
                        hit += 1.0 - (res[3] / reach) * 0.6          # 가까이 가릴수록 어둡다
                ao = 1.0 - strength * (hit / rays)
                cache[key] = ao
            c = p.col[i]
            p.col[i] = (c[0], c[1], c[2], max(0.0, min(1.0, ao)))


# ── 내보내기 ───────────────────────────────────────────────────────────────────
LOD_SCREEN = [0.32, 0.12, 0.0]      # LOD 전환 기준(화면 높이 비율)


def write_bomesh(model, path):
    """Unity 가 읽는 자체 메시 형식(.bomesh). 좌표를 Unity 기준으로 바꾸고 면 방향을 뒤집는다."""
    names = []
    for lod in model.lods:
        for n in lod:
            if n not in names:
                names.append(n)
    header = {
        "name": model.name, "category": model.category, "anchors": model.anchors, "meta": model.meta,
        "lodScreen": LOD_SCREEN[:len(model.lods)], "parts": [],
    }
    blobs = []
    for n in names:
        first = next(lod[n] for lod in model.lods if n in lod)
        part_info = {"name": n, "pivot": [first.pivot[0], first.pivot[2], first.pivot[1]], "lods": []}
        for li, lod in enumerate(model.lods):
            p = lod.get(n)
            if p is None or not p.tris:
                part_info["lods"].append(None)
                continue
            px, py, pz = p.pivot
            pos = np.array([(x - px, z - pz, y - py) for (x, y, z) in p.pos], np.float32)
            nrm = np.array([(x, z, y) for (x, y, z) in p.nrm], np.float32)
            col = (np.clip(np.array(p.col, np.float32), 0, 1) * 255 + 0.5).astype(np.uint8)
            uv0 = np.array(p.uv0, np.float32)
            uv1 = np.array(p.uv1, np.float32)
            uv2 = np.array(p.uv2, np.float32)
            idx = np.array([(a, c, b) for (a, b, c) in p.tris], np.uint32)
            blob = b"".join(a.tobytes() for a in (pos, nrm, col, uv0, uv1, uv2, idx))
            part_info["lods"].append({"verts": int(len(pos)), "indices": int(idx.size), "offset": sum(len(b) for b in blobs), "bytes": len(blob)})
            blobs.append(blob)
        header["parts"].append(part_info)
    head = json.dumps(header, ensure_ascii=False).encode("utf-8")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "wb") as f:
        f.write(b"BOM1")
        f.write(struct.pack("<I", len(head)))
        f.write(head)
        for b in blobs:
            f.write(b)
    return header


def stats(model):
    out = []
    for lod in model.lods:
        out.append(sum(len(p.tris) for p in lod.values()))
    return out


# ── Blender 오브젝트(원본 .blend 저장과 미리보기 렌더용) ───────────────────────
def to_blender(model, lod=0, location=(0, 0, 0), rot=0.0, collection=None):
    import bpy
    objs = []
    for part in model.lods[min(lod, len(model.lods) - 1)].values():
        if not part.tris:
            continue
        mesh = bpy.data.meshes.new(model.name + "_" + part.name + "_LOD%d" % lod)
        mesh.from_pydata([tuple(p) for p in part.pos], [], [tuple(t) for t in part.tris])
        mesh.update()
        n = len(part.pos)
        loops = [v for t in part.tris for v in t]
        uvl = mesh.uv_layers.new(name="UVMap")
        uv1 = mesh.uv_layers.new(name="UV1")
        uv2 = mesh.uv_layers.new(name="UV2")
        uvl.data.foreach_set("uv", [c for v in loops for c in part.uv0[v]])
        uv1.data.foreach_set("uv", [c for v in loops for c in part.uv1[v]])
        uv2.data.foreach_set("uv", [c for v in loops for c in part.uv2[v]])
        col = mesh.color_attributes.new(name="Col", type="FLOAT_COLOR", domain="POINT")
        col.data.foreach_set("color", [c for v in range(n) for c in part.col[v]])
        mesh.normals_split_custom_set_from_vertices([tuple(x) for x in part.nrm])
        obj = bpy.data.objects.new(model.name + "_" + part.name, mesh)
        obj.location = location
        obj.rotation_euler = (0, 0, math.radians(rot))
        (collection or bpy.context.scene.collection).objects.link(obj)
        objs.append(obj)
    return objs
