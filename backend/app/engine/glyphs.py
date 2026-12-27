"""글자 코드표가 깨진 PDF 의 글자를 되살린다.

CAD 에서 뽑은 PDF 는 글꼴 코드표가 빠지거나 틀려서 '지상1층' 이 '準栥X瀚' 처럼 나오는 일이 흔하다(화면에는 바르게 보인다).
글꼴마다 깨졌는지 판정하고, 깨진 글꼴의 문자열을 그림으로 그려 읽은 뒤, '같은 코드 = 같은 글자' 라는 점으로 투표해 코드표를 복원한다.
"""
from __future__ import annotations

import math
import shutil
from collections import Counter, defaultdict

import numpy as np

OKAY = [(0x20, 0x7E), (0xA0, 0xFF), (0x370, 0x3FF), (0x2010, 0x2060), (0x2070, 0x209F), (0x2100, 0x23FF), (0x2460, 0x24FF), (0x2500, 0x27BF), (0x3000, 0x303F), (0x3130, 0x318F), (0x3200, 0x33FF), (0xFF00, 0xFFEF)]
CONF = {"O": "0", "o": "0", "D": "0", "l": "1", "I": "1", "|": "1", "S": "5", "B": "8", "Z": "2"}


def kind(c):
    """g=정상 한글 a=정상 기호·영문 h=한자 b=있을 수 없는 글자"""
    u = ord(c)
    if 0xAC00 <= u <= 0xD7A3:
        try:
            c.encode("euc_kr")
            return "g"
        except UnicodeEncodeError:
            return "b"                                    # 실제 글에는 거의 쓰지 않는 음절
    if any(a <= u <= b for a, b in OKAY):
        return "a"
    if 0x4E00 <= u <= 0x9FFF:
        return "h"
    return "b"


def broken(T):
    """글꼴별 판정 → 깨진 글꼴 번호 집합"""
    N = defaultdict(Counter)
    for t in T:
        for c, f in zip(t[0].replace(" ", ""), t[6]):
            N[f][kind(c)] += 1
    out = set()
    for f, k in N.items():
        n = sum(k.values())
        if k["b"] >= max(1, 0.06 * n) and k["b"] + k["h"] > k["g"] or k["h"] >= max(3, 0.12 * n) and k["h"] > 2 * k["g"]:
            out.add(f)
    return out


def _strip(pg, t, H=46):
    """문자열 하나를 바로 세운 그림(높이 H px 글자)"""
    import cv2
    s, x, y, h, a, w, _ = t
    k = H / max(h, 0.5)
    c, q = abs(math.cos(a)), abs(math.sin(a))
    pw, ph = w + 0.7 * h, 1.55 * h
    dx, dy = (pw * c + ph * q) / 2, (pw * q + ph * c) / 2
    if max(dx, dy) * 2 * k > 6000:
        k = 3000 / max(dx, dy)
    g = pg.crop(x - dx, y - dy, x + dx, y + dy, k)
    if abs(math.sin(a)) > 0.03 or math.cos(a) < 0:
        # 잘린 그림의 실제 왼쪽 아래 기준으로 중심을 다시 잡고 돌린다
        cx, cy = (x - max(0, x - dx)) * k, g.shape[0] - (y - max(0, y - dy)) * k
        M = cv2.getRotationMatrix2D((cx, cy), -math.degrees(a), 1)
        W, Z = int(pw * k), int(ph * k)
        M[0, 2] += W / 2 - cx
        M[1, 2] += Z / 2 - cy
        g = cv2.warpAffine(g, M, (max(4, W), max(4, Z)), borderValue=255, flags=cv2.INTER_CUBIC)
    return g


def _read(imgs):
    """여러 줄을 한 장에 모아 한 번에 읽는다 → [문자열]"""
    import cv2
    import pytesseract
    out = [""] * len(imgs)
    order = sorted(range(len(imgs)), key=lambda i: imgs[i].shape[1])
    for a in range(0, len(order), 36):
        J = order[a:a + 36]
        W = max(imgs[i].shape[1] for i in J) + 120
        ys, y = [], 40
        for i in J:
            ys.append(y)
            y += imgs[i].shape[0] + 26
        G = np.full((y + 40, W), 255, np.uint8)
        for i, y0 in zip(J, ys):
            g = imgs[i]
            lo = int(np.percentile(g, 0.5)) if g.size else 0
            g = g if lo < 60 else cv2.normalize(g, None, 0, 255, cv2.NORM_MINMAX)
            G[y0:y0 + g.shape[0], 60:60 + g.shape[1]] = g
        try:
            d = pytesseract.image_to_data(G, lang="kor+eng", config="--psm 6 -c preserve_interword_spaces=1", output_type=pytesseract.Output.DICT)
        except Exception:
            continue
        R = defaultdict(list)
        for w, x, t, h, c in zip(d["text"], d["left"], d["top"], d["height"], d["conf"]):
            if (w or "").strip() and float(c) > 10:
                m = t + h / 2
                j = next((n for n, i in enumerate(J) if ys[n] - 13 <= m < ys[n] + imgs[i].shape[0] + 13), None)
                if j is not None:
                    R[J[j]].append((x, w.strip()))
        for i, L in R.items():
            out[i] = " ".join(w for _, w in sorted(L))
    return out


def repair(pg, T, cache):
    """T = Page.texts() → (고친 목록, 깨진 문자열 수, 못 읽은 수)"""
    bad = broken(T)
    if not bad:
        return T, 0, 0
    B = [i for i, t in enumerate(T) if any(f in bad for f in t[6])]
    names = {v: k for k, v in pg.fonts.items()}
    if not shutil.which("tesseract"):
        return [t for i, t in enumerate(T) if i not in set(B)], len(B), len(B)
    # 같은 문자열은 한 번만 읽는다
    U = {}
    for i in B:
        t = T[i]
        k = (tuple(names[f] for f in t[6]), t[0], round(t[5] / max(t[3], 0.1) / max(1, len(t[0])), 1))
        if k not in U or t[3] > T[U[k][0]][3]:
            U[k] = [i]
    todo = [k for k in U if k not in cache]
    if todo:
        ink = pg.ink()
        for k, s in zip(todo, _read([_strip(ink, T[U[k][0]]) for k in todo])):
            cache[k] = s
        ink.p.close()
    # 투표: 같은 (글꼴, 코드) 는 같은 글자
    V = defaultdict(Counter)
    for k in cache:
        c, r = k[1].replace(" ", ""), cache[k].replace(" ", "")
        if len(c) == len(r) and len(c) == len(k[0]):
            for f, a, b in zip(k[0], c, r):
                V[f, a][b] += 1 if len(c) > 1 else 0.6
    # 영문·숫자는 코드가 일정하게 밀려 있는 일이 많다
    shift = {}
    for f in {f for f, _ in V}:
        S = Counter()
        for (g, a), v in V.items():
            if g == f:
                for b, n in v.items():
                    if b.isascii() and b.isalnum():
                        S[ord(a) - ord(b)] += n
        if S:
            d, n = S.most_common(1)[0]
            if n >= 0.45 * sum(S.values()) and n >= 3:
                shift[f] = d
    M = {}
    for (f, a), v in V.items():
        M[f, a] = v.most_common(1)[0][0]
    out, lost = [], 0
    for i, t in enumerate(T):
        if i not in U and not any(f in bad for f in t[6]):
            out.append(t)
            continue
        k = (tuple(names[f] for f in t[6]), t[0], round(t[5] / max(t[3], 0.1) / max(1, len(t[0])), 1))
        r = cache.get(k, "")
        s, j, miss = "", 0, 0
        for c in t[0]:
            if c == " ":
                s += " "
                continue
            f = t[6][j] if j < len(t[6]) else t[6][-1]
            j += 1
            if f not in bad:
                s += c
                continue
            n = names[f]
            d = ord(c) - shift[n] if n in shift else -1
            m = M.get((n, c))
            if 0x21 <= d <= 0x7E and (m is None or m.isascii() or V[n, c][m] < 2):
                s += chr(d)
            elif m is not None:
                s += m
            else:
                miss += 1
        if miss and len(r.replace(" ", "")) >= 1:
            s = r
        s = " ".join(s.split()) if " " in t[0] else s.replace(" ", "")
        if not s:
            lost += 1
            continue
        out.append((s, *t[1:]))
    return out, len(B), lost
