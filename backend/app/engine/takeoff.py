"""물량 산출 · 설계 검토 · 설계변경 비교 · 도면 질의응답 (모두 프로젝트 모델만 사용, 외부 AI 없음)"""
from __future__ import annotations

import math
import re
from collections import defaultdict

from . import kb

DEF = {"slackDevice": 0, "slackPanel": 0, "scConduit": 10, "scWire": 10, "scCable": 5, "scComm": 5, "include": ["신설"]}
JO = lambda w, a, b: w + (a if w and 0xAC00 <= ord(w[-1]) <= 0xD7A3 and (ord(w[-1]) - 0xAC00) % 28 else b)  # noqa: E731


def _d(M):
    return {d["id"]: d for d in M["devices"]}


def quantities(M, opt=None):
    """→ [{id, disc, cat, name, spec, unit, floor, status, direct, path, vertical, slack, surcharge, total, kind, refs, routes, basis}]"""
    o = {**DEF, **(opt or {})}
    D = _d(M)
    FN = {f["id"]: f["name"] for f in M["floors"]}
    rows = {}
    def row(k, **kw):
        if k not in rows:
            rows[k] = {"id": f"q{len(rows)}", "direct": 0, "path": 0.0, "vertical": 0.0, "slack": 0.0, "home": 0.0, "rate": 0, "refs": [], "routes": [], **kw}
        return rows[k]
    for d in M["devices"]:
        if d.get("deleted"):
            continue
        r = row(("dev", d["disc"], d["group"], d["name"], d["spec"], d["floor"], d["status"]), disc=d["disc"], cat=d["group"], name=d["name"], spec=d["spec"], unit=d["unit"], floor=d["floor"], floorName=FN.get(d["floor"], ""), status=d["status"],
                kind="도면 직접 확인" if d["sure"] else "확인 필요", basis=d["legend"])
        r["direct"] += 1
        r["refs"].append(d["id"])
        if not d["sure"]:
            r["kind"] = "확인 필요"
    # 배선기구 박스: 벽부 배선기구·조명 1개당 박스 1개 (부속은 직접 확인 수량이 아니므로 추정)
    BX = {"스위치": "스위치박스", "콘센트": "아웃렛박스(콘센트용)", "통신 아웃렛": "아웃렛박스(통신용)", "조명기구": "8각 박스(조명용)"}
    for d in M["devices"]:
        if d.get("deleted") or d["group"] not in BX or d["status"] == "철거":
            continue
        r = row(("box", d["disc"], BX[d["group"]], d["floor"], d["status"]), disc=d["disc"], cat="박스·부속", name=BX[d["group"]], spec="", unit="개", floor=d["floor"], floorName=FN.get(d["floor"], ""), status=d["status"], kind="추정(기구 1개당 1개)", basis="기구 수량에서 산출")
        r["direct"] += 1
        r["refs"].append(d["id"])
    for c in M["circuits"]:
        R = [r for r in M["routes"] if r["circ"] == c["id"]]
        sp = c.get("spec")
        comm = c["disc"] == "통신"
        nd = len(c["devices"])
        def add(kind, name, spec, mult, rate):
            r = row((kind, c["disc"], name, spec, c["floor"]), disc=c["disc"], cat=kind, name=name, spec=spec, unit="m", floor=c["floor"], floorName=FN.get(c["floor"], ""), status="신설", kind="추정 경로 산출" if name != "규격 미확인" else "확인 필요", basis=c["specBasis"] or "규격 표기를 찾지 못함", rate=rate)
            r["rate"] = rate
            for q in R:
                n = mult
                if kind in ("전선",) and q.get("ticks") and mult >= 2 and sp and len(sp["wires"]) == 1:
                    n = q["ticks"]
                r["path"] += q["len2d"] * n / 1000
                r["vertical"] += q["lenV"] * n / 1000
                r["routes"].append(q["id"])
            if c.get("home"):
                r["home"] += (c["home"]["len2d"] + c["home"]["lenV"]) * mult / 1000
            if kind != "배관":
                r["slack"] += (o["slackDevice"] * nd + o["slackPanel"]) * mult / 1000
            r.setdefault("circs", [])
            if c["id"] not in r["circs"]:
                r["circs"].append(c["id"])
        if not sp:
            if R:
                add("배관", "규격 미확인", "", 1, 0)
            continue
        cd = sp.get("conduit")
        if cd:
            add("배관", cd["mat"], f"{cd['d']}C", cd.get("n", 1) or 1, o["scConduit"])
        for w in sp["wires"]:
            iscomm = bool(kb.COMM_KIND.search(w["kind"]))
            cable = iscomm or (w.get("cores") or 0) >= 2 or w["kind"].startswith("F-CV")
            add("통신케이블" if iscomm else "케이블" if cable else "전선", kb.wire_label(w), "", w["n"], o["scComm"] if iscomm else o["scCable"] if cable else o["scWire"])
    out = []
    for r in rows.values():
        if r["unit"] == "m":
            net = r["path"] + r["vertical"] + r["home"] + r["slack"]
            r["surcharge"] = net * r["rate"] / 100
            r["total"] = net + r["surcharge"]
            for k in ("path", "vertical", "home", "slack", "surcharge", "total"):
                r[k] = round(r[k], 1)
        else:
            r["surcharge"], r["total"] = 0, r["direct"]
        out.append(r)
    order = {"조명기구": 0, "스위치": 1, "콘센트": 2, "분전반": 3, "CCTV": 4, "통신단자함": 5, "네트워크 랙": 6, "통신 아웃렛": 7, "통신장비": 8, "방송": 9, "출입통제": 10, "방범": 11, "박스·부속": 50, "박스": 49, "배관": 60, "전선": 61, "케이블": 62, "통신케이블": 63}
    dk = {"전기": 0, "통신": 1, "소방": 2, "공통": 3}
    out.sort(key=lambda r: (dk.get(r["disc"], 9), order.get(r["cat"], 30), r["name"], r["spec"], r["floor"], r["status"]))
    for i, r in enumerate(out):
        r["id"] = f"q{i}"
    return out


# ================================================================ 설계 검토
def checks(M):
    D = _d(M)
    FN = {f["id"]: f["name"] for f in M["floors"]}
    out = []
    def add(level, kind, text, floor=None, ids=(), at=None, why=""):
        out.append({"id": f"k{len(out)}", "level": level, "kind": kind, "text": text, "floor": floor, "devices": list(ids)[:40], "at": at, "why": why})
    dev = [d for d in M["devices"] if not d.get("deleted")]
    # 범례에 없는 기호
    for s in M["sheets"]:
        for u in s["unknown"]:
            f = (s["floors"] or [None])[0]
            add("확인 필요", "범례에 없는 기호", f"'{s['title']}'에 범례에 없는 기호 {u['n']}개 (블록 {u['block']})", f, why="기호 확인 메뉴에서 어떤 기구인지 알려 주면 전체에 적용됩니다")
        if s.get("kind") == "image" and s["hits"] and s["type"].endswith("평면도"):
            add("확인 필요", "스캔 도면", f"{kb.jo(chr(39) + s['title'] + chr(39), '은', '는')} 스캔이나 사진이라 기구 위치까지만 읽었습니다. 배관·배선 연결선은 읽지 않아 회로와 전선 물량이 빠져 있습니다", (s["floors"] or [None])[0], why="CAD 파일(DWG, DXF)이나 CAD에서 바로 만든 PDF를 올리면 회로까지 읽습니다")
    for d in dev:
        if d.get("win") and 800 < d["z"] < 2200:
            add("확인 필요", "창문과 겹치는 기구", f"{d['no']} {kb.jo(d['name'], '이', '가')} 창문 자리에 {d['z'] / 10:g}cm 높이로 표기되어 있습니다", d["floor"], [d["id"]], [d["x"], d["y"]], why="창 크기와 창대 높이는 건축 입면도에서 확인하세요")
    for c in M["circuits"]:
        if c.get("also"):
            add("확인 필요", "회로 이름이 둘 이상", f"이어진 배선 하나에 '{c['label']}' 와(과) '{', '.join(c['also'][:3])}' 표기가 함께 있습니다. 도면에서 배선이 닿거나 겹쳐 하나로 읽혔을 수 있습니다", c["floor"], c["devices"], why="회로 추적 화면에서 분전반과 회로 번호를 고칠 수 있습니다")
    # 중복
    by = defaultdict(list)
    for d in dev:
        by[(d["floor"], d["type"])].append(d)
    for (f, t), L in by.items():
        L.sort(key=lambda d: d["x"])
        for i, a in enumerate(L):
            for b in L[i + 1:]:
                if b["x"] - a["x"] > 160:
                    break
                if abs(a["y"] - b["y"]) < 160 and abs(a["z"] - b["z"]) < 200 and a["status"] == b["status"] and (not a.get("n") or not b.get("n") or a["n"][0] * b["n"][0] + a["n"][1] * b["n"][1] > 0.5):
                    add("오류", "중복 설치 기구", f"{a['name']} 2개가 {math.dist((a['x'], a['y']), (b['x'], b['y'])) / 10:.0f}cm 안에 겹쳐 있습니다 ({a['no']}, {b['no']})", f, (a["id"], b["id"]), [a["x"], a["y"]])
    # 회로번호 누락
    for c in M["circuits"]:
        if not c["circ"] and c["disc"] == "전기" and c["devices"]:
            add("확인 필요", "회로번호 누락", f"{FN[c['floor']]} 기구 {len(c['devices'])}개가 연결된 배선에 회로번호가 없습니다", c["floor"], c["devices"])
    hung = [d for d in dev if not d.get("circuits") and d["group"] in ("조명기구", "콘센트", "CCTV")]
    g = defaultdict(list)
    for d in hung:
        g[(d["floor"], d["group"])].append(d)
    for (f, gr), L in g.items():
        add("확인 필요", "배선 연결 없음", f"{FN[f]} {gr} {len(L)}개에 연결된 배선을 도면에서 찾지 못했습니다", f, [d["id"] for d in L])
    # 분전반 결선도 ↔ 평면도
    used = defaultdict(set)
    for c in M["circuits"]:
        if c["panel"] and c["circ"]:
            used[c["panel"]] |= {q.strip() for q in c["circ"].split(",")}
    for pn, p in M["panels"].items():
        names = {r["circ"]: r for r in p["rows"]}
        for q in sorted(used.get(pn, set()) - set(names)):
            c = next(c for c in M["circuits"] if c["panel"] == pn and q in (c["circ"] or ""))
            add("오류", "결선도와 평면도 불일치", f"평면도의 {pn} {q} 회로가 분전반 결선도에 없습니다", c["floor"], c["devices"])
        if pn in used:
            for q in names:
                if q not in used[pn] and not re.search(r"예비|SPARE|스페어", names[q]["load"] or "", re.I):
                    add("확인 필요", "결선도와 평면도 불일치", f"분전반 결선도의 {pn} {q} ({names[q]['load'] or '부하명 없음'}) 회로를 평면도에서 찾지 못했습니다")
        # 패널보드 존재
        if not any(d["tag"] == pn for d in dev) and pn in used:
            add("확인 필요", "분전반 위치 없음", f"{pn} 분전반의 설치 위치를 평면도에서 찾지 못했습니다")
    # 도면 간 수량 (같은 층 같은 기구가 여러 도면에 다른 개수로)
    cnt = defaultdict(lambda: defaultdict(int))
    for d in dev:
        for s in d["sheets"]:
            if d["group"] in ("분전반", "통신단자함", "네트워크 랙"):
                cnt[(d["floor"], d["name"])][s["id"]] += 1
    ST = {s["id"]: s for s in M["sheets"]}
    for (f, nm), q in cnt.items():
        if len(q) >= 2 and len(set(q.values())) > 1:
            t = ", ".join(f"{ST[k]['number'] or ST[k]['title']} {v}개" for k, v in q.items())
            add("확인 필요", "도면 간 수량 불일치", f"{FN[f]} {nm}: {t}", f)
    # 문 ↔ 스위치
    fl = {f["id"]: f for f in M["floors"]}
    for d in dev:
        if d["type"] == "switch" and d.get("n"):
            for o in fl[d["floor"]]["openings"]:
                if o["kind"] == "door" and not o.get("double") and o.get("hinge"):
                    h, op = o["hinge"][0], o["open"][0]
                    side = (op[0] - h[0]) * d["n"][0] + (op[1] - h[1]) * d["n"][1]
                    dist = math.dist((d["x"], d["y"]), h)
                    if dist < o["w"] * 0.98 and side > 0.5 * o["w"] and d["dims"].get("door"):
                        m = ((o["p1"][0] + o["p2"][0]) / 2, (o["p1"][1] + o["p2"][1]) / 2)
                        if math.dist((d["x"], d["y"]), h) < math.dist((d["x"], d["y"]), m):
                            add("확인 필요", "문과 스위치 간섭", f"{d['no']} 스위치가 문 경첩 쪽 {dist / 10:.0f}cm 에 있어 문을 열면 가려질 수 있습니다", d["floor"], (d["id"],), [d["x"], d["y"]])
                            break
            dd = d["dims"].get("door")
            if dd and dd["mm"] < 90:
                add("확인 필요", "문과 스위치 간섭", f"{d['no']} 스위치 중심이 문틀 끝에서 {dd['mm'] / 10:.1f}cm 로 너무 가깝습니다(문틀·몰딩 폭 확인)", d["floor"], (d["id"],), [d["x"], d["y"]])
    # 천장 기구 간섭
    ce = [d for d in dev if d["mount"] == "ceiling" and d["type"] not in ("jbox", "pullbox", "outlet_box")]
    def half(d):
        s = d["p"].get("size")
        if s and d["type"].startswith("led"):
            return max(s[:2]) / 2 if d["type"] == "led_panel" else min(s[:2])
        return {"cctv_dome": 70, "speaker_ceiling": 110, "ap": 110, "downlight": 85}.get(d["type"], 120)
    for i, a in enumerate(ce):
        for b in ce[i + 1:]:
            if a["floor"] == b["floor"] and a["type"] != b["type"]:
                q = math.dist((a["x"], a["y"]), (b["x"], b["y"]))
                if q < half(a) + half(b):
                    add("오류" if q < 0.6 * (half(a) + half(b)) else "확인 필요", "천장 기구 간섭", f"{a['no']} {kb.jo(a['name'], '과', '와')} {b['no']} {kb.jo(b['name'], '이', '가')} 천장에서 겹칩니다 (중심 간 {q / 10:.0f}cm)", a["floor"], (a["id"], b["id"]), [a["x"], a["y"]])
    # 기둥 ↔ 기구
    from shapely.geometry import LineString, Point, Polygon
    for f in M["floors"]:
        cols = [Polygon(c) for c in f["columns"] if len(c) >= 4]
        for d in dev:
            if d["floor"] == f["id"] and d["mount"] == "ceiling" and any(c.contains(Point(d["x"], d["y"])) for c in cols):
                add("오류", "기둥 간섭", f"{d['no']} {d['name']} 위치가 기둥 안입니다", f["id"], (d["id"],), [d["x"], d["y"]])
        hit = defaultdict(int)
        for r in M["routes"]:
            if r["floor"] == f["id"] and len(r["pts"]) >= 2:
                L = LineString(r["pts"])
                if any(L.crosses(c) or L.within(c) for c in cols):
                    hit[r["circ"]] += 1
        for c, n in hit.items():
            q = next(x for x in M["circuits"] if x["id"] == c)
            add("참고", "기둥과 배관 경로", f"{q['name']} 배선 {n}곳이 기둥 위치를 지납니다. 도면상 연결선이므로 실제 배관은 기둥을 피해 시공해야 합니다", f["id"], q["devices"])
    # 전기 ↔ 통신 근접 평행
    for f in M["floors"]:
        cd = {c["id"]: c for c in M["circuits"]}
        E = [r for r in M["routes"] if r["floor"] == f["id"] and cd[r["circ"]]["disc"] == "전기" and r["len2d"] > 1200]
        T = [r for r in M["routes"] if r["floor"] == f["id"] and cd[r["circ"]]["disc"] == "통신" and r["len2d"] > 1200]
        n, tot, ids = 0, 0.0, set()
        TL = [(LineString(t["pts"]), t) for t in T]
        for e in E:
            B = LineString(e["pts"]).buffer(150)
            for L, t in TL:
                if L.intersects(B) and abs(e["z"] - t["z"]) < 200:
                    k = L.intersection(B).length
                    if k > 700:
                        n += 1
                        tot += k
                        ids |= {t["circ"], e["circ"]}
        if n:
            add("확인 필요", "전기·통신 경로 이격", f"{f['name']} 전기와 통신 연결선이 15cm 안에서 나란히 가는 구간 {n}곳 (약 {tot / 1000:.0f}m). 이격 기준은 적용 시방서로 확인하세요", f["id"], [], why="도면상 연결선 기준이며 법규 위반으로 단정하지 않습니다")
    # 설치 높이
    h = defaultdict(lambda: defaultdict(list))
    for d in dev:
        if d["mount"] == "wall" and d["zSure"]:
            h[d["name"]][round(d["z"])].append(d)
    for nm, q in h.items():
        if len(q) > 1:
            t = ", ".join(f"{k / 10:g}cm {len(v)}개" for k, v in sorted(q.items()))
            add("참고", "설치 높이 다름", f"{nm}: {t}", None, [d["id"] for v in q.values() for d in v][:40])
    a = [d for d in dev if not d["zSure"]]
    if a:
        t = sorted({d["name"] for d in a})
        add("확인 필요", "설치 높이 근거 없음", f"{len(a)}개 기구의 설치 높이가 도면에 없어 통상값으로 표시했습니다 ({', '.join(t[:5])}{' 외' if len(t) > 5 else ''})", None, [d["id"] for d in a][:40])
    order = {"오류": 0, "확인 필요": 1, "참고": 2}
    out.sort(key=lambda q: order[q["level"]])
    return out


# ================================================================ 설계변경 비교
def compare(A, B):
    """기존 모델 A → 변경 모델 B"""
    out = []
    FA, FB = {f["id"]: f for f in A["floors"]}, {f["id"]: f for f in B["floors"]}
    for f in sorted(set(FA) | set(FB)):
        a = [d for d in A["devices"] if d["floor"] == f and not d.get("deleted")]
        b = [d for d in B["devices"] if d["floor"] == f and not d.get("deleted")]
        dx = dy = 0.0
        if f in FA and f in FB:                                   # 두 도면의 기준점 차이를 축선으로 맞춘다
            for ax in ("x", "y"):
                q = [FA[f]["grid"][ax][n] - FB[f]["grid"][ax][n] for n in FA[f]["grid"][ax] if n in FB[f]["grid"][ax]]
                if q:
                    q.sort()
                    v = q[len(q) // 2]
                    dx, dy = (v, dy) if ax == "x" else (dx, v)
        ub = set()
        pairs = []
        for i, p in enumerate(a):
            for j, q in enumerate(b):
                d = math.dist((p["x"], p["y"]), (q["x"] + dx, q["y"] + dy))
                same = p["type"] == q["type"] and p["name"] == q["name"]
                if d < 60 or same and d < 2600:
                    pairs.append((d + (0 if same else 40), i, j))
        pairs.sort()
        ua = set()
        for d, i, j in pairs:
            if i in ua or j in ub:
                continue
            p, q = a[i], b[j]
            ua.add(i), ub.add(j)
            dist = math.dist((p["x"], p["y"]), (q["x"] + dx, q["y"] + dy))
            ch = []
            if dist > 60:
                ch.append(("이동", f"{dist / 10:.0f}cm 이동"))
            if p["name"] != q["name"] or p["spec"] != q["spec"]:
                ch.append(("규격 변경", f"{p['name']} {p['spec']} → {q['name']} {q['spec']}".strip()))
            if abs(p["z"] - q["z"]) > 9:
                ch.append(("설치 높이 변경", f"{p['z'] / 10:g}cm → {q['z'] / 10:g}cm"))
            ca = {c["name"] for c in A["circuits"] if c["id"] in p.get("circuits", [])}
            cb = {c["name"] for c in B["circuits"] if c["id"] in q.get("circuits", [])}
            if ca != cb and ca and cb:
                ch.append(("회로 변경", f"{', '.join(sorted(ca))} → {', '.join(sorted(cb))}"))
            for k, t in ch:
                out.append({"kind": k, "floor": f, "name": q["name"], "no": q["no"], "detail": t, "a": p["id"], "b": q["id"], "ax": p["x"] - dx, "ay": p["y"] - dy, "x": q["x"], "y": q["y"], "room": q.get("roomName")})
        for i, p in enumerate(a):
            if i not in ua:
                out.append({"kind": "삭제", "floor": f, "name": p["name"], "no": p["no"], "detail": p.get("roomName") or "", "a": p["id"], "b": None, "ax": p["x"] - dx, "ay": p["y"] - dy, "x": p["x"] - dx, "y": p["y"] - dy, "z": p["z"], "type": p["type"], "p": p["p"], "n": p.get("n"), "room": p.get("roomName")})
        for j, q in enumerate(b):
            if j not in ub:
                out.append({"kind": "추가", "floor": f, "name": q["name"], "no": q["no"], "detail": q.get("roomName") or "", "a": None, "b": q["id"], "x": q["x"], "y": q["y"], "room": q.get("roomName"), "dev": {**q, "x": q["x"] + dx, "y": q["y"] + dy}})
    # 배선 길이
    for c in B["circuits"]:
        p = next((q for q in A["circuits"] if q["name"] == c["name"] and q["floor"] == c["floor"] and q["circ"]), None)
        if p and abs(p["len2d"] - c["len2d"]) > 300:
            out.append({"kind": "배관 경로 변경", "floor": c["floor"], "name": c["name"], "no": c["circ"] or "", "detail": f"경로 {p['len2d'] / 1000:.1f}m → {c['len2d'] / 1000:.1f}m", "a": None, "b": None, "circ": c["id"]})
    qa, qb = quantities(A), quantities(B)
    k = lambda r: (r["disc"], r["cat"], r["name"], r["spec"], r["unit"])  # noqa: E731
    T = defaultdict(lambda: [0, 0])
    for r in qa:
        T[k(r)][0] += r["total"]
    for r in qb:
        T[k(r)][1] += r["total"]
    diff = [{"disc": a, "cat": c, "name": n, "spec": s, "unit": u, "before": round(v[0], 1), "after": round(v[1], 1), "delta": round(v[1] - v[0], 1)} for (a, c, n, s, u), v in T.items()]
    order = {"추가": 0, "삭제": 1, "이동": 2, "규격 변경": 3, "설치 높이 변경": 4, "회로 변경": 5, "배관 경로 변경": 6}
    out.sort(key=lambda q: (order[q["kind"]], q["floor"], q["name"]))
    return {"changes": out, "quantity": diff}


# ================================================================ 질의응답
TYPE_Q = [
    ("cctv", r"CCTV|카메라|씨씨티비", lambda d: d["group"] == "CCTV"), ("switch", r"스위치(?!허브)|점멸기", lambda d: d["type"] == "switch"), ("outlet", r"콘센트|전열", lambda d: d["group"] == "콘센트"),
    ("light", r"조명|전등|등기구|LED|불", lambda d: d["group"] == "조명기구"), ("panel", r"분전반|판넬|패널", lambda d: d["type"] in ("panel", "switchboard", "mcc")), ("speaker", r"스피커|방송", lambda d: d["group"] == "방송"),
    ("data", r"아웃렛|아울렛|랜|인출구|통신\s*콘센트|데이터", lambda d: d["group"] == "통신 아웃렛"), ("terminal", r"단자함|IDF|MDF", lambda d: d["group"] == "통신단자함"), ("rack", r"랙|RACK", lambda d: d["type"] == "rack"),
    ("ap", r"\bAP\b|와이파이|무선", lambda d: d["type"] == "ap"), ("bell", r"비상벨", lambda d: d["type"] == "em_bell"), ("card", r"카드\s*리더", lambda d: d["type"] == "card_reader"), ("fire", r"감지기", lambda d: d["type"] in ("smoke", "heat")),
]
SUB = [(r"다운\s*라이트", "downlight"), (r"평판", "led_panel"), (r"직관|형광등", "led_bar"), (r"센서등", "sensor_light"), (r"펜던트", "pendant"), (r"유도등", "exit_sign"), (r"비상등|비상\s*조명", "emergency_light"), (r"돔", "cctv_dome"), (r"불릿|고정형", "cctv_bullet"), (r"전화", "tel_outlet")]


def ask(M, q, sel=None, diff=None):
    """자연어 질문 → {text, devices, circuits, floor, evidence:[...], action}"""
    s = q.strip()
    D = _d(M)
    FN = {f["id"]: f["name"] for f in M["floors"]}
    ST = {x["id"]: x for x in M["sheets"]}
    def ev(ds):
        out, seen = [], set()
        for d in ds:
            for sh in d["sheets"]:
                if sh["id"] not in seen:
                    seen.add(sh["id"])
                    t = ST[sh["id"]]
                    out.append({"sheet": sh["id"], "label": " ".join(x for x in (t["number"], t["title"]) if x) + (f" (p.{t['page'] + 1})" if t["kind"] != "dxf" else ""), "x": sh["x"], "y": sh["y"]})
        return out[:6]
    def res(text, ds=(), circ=(), floor=None, evid=None, action=None):
        ds = list(ds)
        return {"text": text, "devices": [d["id"] for d in ds][:400], "circuits": list(circ), "floor": floor, "evidence": evid if evid is not None else ev(ds), "action": action}
    dev = [d for d in M["devices"] if not d.get("deleted")]
    fl = None
    from .sheets import floor_of
    f = floor_of(s) if re.search(r"층|옥상|옥탑|지하", s) else None
    if f is not None:
        if f not in FN:
            return res(f"올려 주신 도면에는 {re.sub('층$', '', str(f))}층 평면도가 없습니다. 있는 층: {', '.join(FN.values())}")
        fl = f
    room = None
    for F_ in M["floors"]:
        for r in F_["rooms"]:
            if r["name"] and len(r["name"]) >= 2 and re.sub(r"\s", "", r["name"]) in re.sub(r"\s", "", s) and (fl is None or F_["id"] == fl):
                if room is None or len(r["name"]) > len(room[1]["name"]):
                    room = (F_["id"], r)
    this = re.search(r"이\s*(스위치|콘센트|조명|등|기구|카메라|CCTV|방|거|것|회로|단자함|분전반)|이건|이게|선택한", s)
    cur = D.get(sel) if sel else None
    kind = next(((k, fn) for k, rx, fn in TYPE_Q if re.search(rx, s, re.I)), None)
    sub = next((t for rx, t in SUB if re.search(rx, s)), None)
    sel_ds = dev
    if sub:
        sel_ds = [d for d in dev if d["type"] == sub]
    elif kind:
        sel_ds = [d for d in dev if kind[1](d)]
    if fl is not None:
        sel_ds = [d for d in sel_ds if d["floor"] == fl]
    if room:
        sel_ds = [d for d in sel_ds if d["room"] == room[1]["id"]]
    elif this and re.search(r"이\s*방", s) and cur and cur["room"]:
        sel_ds = [d for d in sel_ds if d["room"] == cur["room"]]
        room = (cur["floor"], {"name": cur["roomName"] or "이 방", "id": cur["room"]})
    g = re.search(r"([1-6])\s*구", s)
    if g and kind and kind[0] in ("switch", "outlet", "data"):
        sel_ds = [d for d in sel_ds if d["p"].get("gang", 1) == int(g[1])]
    label = " ".join(x for x in (FN.get(fl), room and room[1]["name"], g and f"{g[1]}구", (kb.CATALOG[sub][0] if sub else {"cctv": "CCTV", "switch": "스위치", "outlet": "콘센트", "light": "조명", "panel": "분전반", "speaker": "스피커", "data": "통신 아웃렛", "terminal": "단자함", "rack": "랙", "ap": "무선 AP", "bell": "비상벨", "card": "카드리더기", "fire": "감지기"}.get(kind[0]) if kind else None)) if x)

    # 설계변경
    if re.search(r"설계\s*변경|변경|추가된|삭제된|늘어난|줄어든", s):
        if not diff:
            return res("비교할 변경 도면이 아직 없습니다. '설계변경 비교'에서 변경 도면을 올려 주세요.")
        want = "추가" if "추가" in s or "늘" in s else "삭제" if "삭제" in s or "줄" in s else "이동" if "이동" in s or "옮" in s else None
        L = [c for c in diff["changes"] if not want or c["kind"] == want]
        t = f"설계변경 {want or '전체'} {len(L)}건입니다. " + ", ".join(f"{FN.get(c['floor'], c['floor'])} {c['room'] or ''} {c['name']}({c['kind']})".replace("  ", " ") for c in L[:8]) + (" 외" if len(L) > 8 else "")
        return res(t, evid=[], action={"open": "compare"})
    # 길이
    if re.search(r"길이|몇\s*미터|몇\s*m\b|총\s*연장", s) and re.search(r"배관|전선|케이블|배선|UTP|전선관|트레이", s, re.I):
        Q = quantities(M)
        cats = ["배관"] if re.search(r"배관|전선관", s) else ["통신케이블"] if re.search(r"UTP|통신\s*케이블|랜", s, re.I) else ["전선", "케이블"] if re.search(r"전선|케이블", s) else ["배관", "전선", "케이블", "통신케이블"]
        ds = "통신" if re.search(r"통신|CCTV|UTP", s, re.I) else "전기" if re.search(r"전기|전등|전열", s) else None
        R = [r for r in Q if r["cat"] in cats and (not ds or r["disc"] == ds) and (fl is None or r["floor"] == fl)]
        if not R:
            return res("도면에서 해당 배관·배선을 찾지 못했습니다.")
        g2 = defaultdict(float)
        for r in R:
            g2[f"{r['name']} {r['spec']}".strip()] += r["total"]
        tot = sum(g2.values())
        cs = sorted({c for r in R for c in r.get("circs", [])})
        shs = {next(c["sheet"] for c in M["circuits"] if c["id"] == x) for x in cs}
        return res(f"{' '.join(x for x in (FN.get(fl), ds, cats[0] if len(cats) == 1 else '배관·배선') if x)} 길이는 모두 {tot:,.1f}m 입니다. " + ", ".join(f"{k} {v:,.1f}m" for k, v in sorted(g2.items(), key=lambda t: -t[1])[:6]) + ". 도면의 연결선 길이 + 벽을 타고 내려오는 수직 길이 + 분전반까지 추정 거리 + 할증을 더한 추정 물량입니다.",
                   circ=cs, floor=fl, evid=[{"sheet": x, "label": " ".join(y for y in (ST[x]["number"], ST[x]["title"]) if y)} for x in sorted(shs)][:6], action={"open": "quantity"})
    # 번호로 찾기
    m = re.search(r"([A-Za-z]{1,5})\s*-\s*([A-Za-z]?\d{1,3}[A-Za-z]?)", s)
    if m:
        no = f"{m[1]}-{m[2]}".upper()
        L = [d for d in dev if d["no"].upper() == no]
        if L and L[0]["type"] in ("panel", "terminal", "switchboard") and re.search(r"회로", s):
            L = []
        if L:
            cur = L[0]
            if not re.search(r"어디|위치|보여|찾", s):
                this = True
            else:
                return res(where(cur, FN), [cur], floor=cur["floor"], action={"focus": cur["id"]})
        cc = [c for c in M["circuits"] if c["name"].upper().replace(" ", "") .endswith(no.replace("-", "")) or (c["panel"] or "").upper() == no]
        if cc and not L:
            ids = [D[x] for c in cc for x in c["devices"]]
            return res(f"{no} 에 연결된 회로 {len(cc)}개, 기구 {len(ids)}개입니다.", ids, [c["id"] for c in cc], evid=ev(ids), action={"isolate": [c["id"] for c in cc]})
    m = re.search(r"(\d{1,3})\s*번", s)
    if m and kind and not this:
        L = sorted(sel_ds, key=lambda d: d["no"])
        i = int(m[1])
        t = [d for d in L if re.search(rf"\D0*{i}$", d["no"][-3:])] or (L[i - 1:i] if 0 < i <= len(L) else [])
        if t:
            return res(where(t[0], FN), t[:1], floor=t[0]["floor"], action={"focus": t[0]["id"]})
        return res(f"{label} {i}번을 찾지 못했습니다. 모두 {len(L)}개가 있습니다.", L)
    # 회로만 보기
    if re.search(r"회로", s) and re.search(r"보여|만\s|강조|표시", s):
        want = "전등" if re.search(r"전등|조명", s) else "전열" if re.search(r"전열|콘센트", s) else None
        m = re.search(r"\b([LRPU]\s*-?\s*\d{1,2})\b", s, re.I)
        C = [c for c in M["circuits"] if (fl is None or c["floor"] == fl) and (not want or want in (ST[c["sheet"]]["type"])) and (not m or (c["circ"] or "").replace("-", "").upper() == re.sub(r"[\s-]", "", m[1]).upper())]
        if C:
            return res(f"{' '.join(x for x in (FN.get(fl), want) if x)} 회로 {len(C)}개입니다: " + ", ".join(c["name"] for c in C[:12]), [D[x] for c in C for x in c["devices"]], [c["id"] for c in C], floor=fl, action={"isolate": [c["id"] for c in C]})
        return res("해당 회로를 도면에서 찾지 못했습니다.")
    # 선택 기구에 대한 질문
    tgt = cur if (this or (cur and not kind)) else (sel_ds[0] if len(sel_ds) == 1 else None)
    if re.search(r"어느\s*분전반|전원|차단기|몇\s*번\s*회로|회로\s*번호|어디서\s*전기|어느\s*회로", s):
        L = [tgt] if tgt and not (room and kind) else sel_ds
        if not L or L == [None]:
            return res("먼저 3D 화면이나 도면에서 기구를 눌러 선택하거나, '사무실 조명' 처럼 어느 실인지 알려 주세요.")
        C = [c for c in M["circuits"] if c["disc"] == L[0]["disc"] and any(d["id"] in c["devices"] for d in L)]
        if not C:
            return res("도면에서 이 기구에 연결된 배선을 찾지 못해 전원 공급 분전반을 확인할 수 없습니다.", L)
        t = "; ".join(f"{c['name']}" + (f" (차단기 {c['breaker']})" if c["breaker"] else "") for c in C[:5])
        who = label if len(L) > 1 else f"{L[0]['no']} {L[0]['name']}"
        noc = [c for c in C if not c["panel"]]
        return res(f"{JO(who, '은', '는')} {t} 회로에서 공급됩니다." + (" 회로번호 표기가 없는 배선이 있어 확인이 필요합니다." if noc else ""), L, [c["id"] for c in C], floor=L[0]["floor"], action={"isolate": [c["id"] for c in C]})
    if re.search(r"뭐|무엇|무슨|정체", s) and cur and not kind:
        return res(where(cur, FN) + ("" if cur["sure"] else ". 모양만으로는 확실하지 않은 인식 결과입니다"), [cur], floor=cur["floor"], action={"focus": cur["id"]})
    if re.search(r"문(에서|틀|과)|벽에서|떨어|몇\s*(cm|센치|센티|미리|mm)|거리", s) and not re.search(r"높이", s):
        if not tgt:
            return res("거리를 알고 싶은 기구를 먼저 눌러 선택해 주세요.")
        z = tgt["dims"]
        L = []
        if "door" in z:
            L.append(f"문틀 끝에서 {z['door']['mm'] / 10:.1f}cm")
        elif re.search(r"문", s):
            L.append("같은 벽면에 문이 없어 문까지 거리는 표시할 수 없음")
        for k, n in (("left", "왼쪽 벽에서"), ("right", "오른쪽 벽에서"), ("up", "위쪽 벽에서"), ("down", "아래쪽 벽에서")):
            if k in z:
                L.append(f"{n} {z[k]['mm'] / 10:.1f}cm")
        return res(f"{tgt['no']} {tgt['name']}: " + ", ".join(L) + ". 도면에 그려진 벽선 기준으로 잰 값입니다.", [tgt], floor=tgt["floor"], action={"focus": tgt["id"]})
    if re.search(r"높이|높게", s):
        L = [tgt] if tgt else sel_ds
        if not L:
            return res("도면에서 해당 기구를 찾지 못했습니다.")
        g3 = defaultdict(list)
        for d in L:
            g3[(d["name"], d["z"], d["zBasis"], d["zSure"], d["zref"])].append(d)
        t = "; ".join(f"{k[0]} {k[1] / 10:g}cm ({k[2]}{'' if k[3] else ' — 가정값'})" for k in list(g3)[:5])
        return res(f"설치 높이: {t}", L, floor=fl)
    if re.search(r"어디|위치|보여|찾아", s) and (kind or cur):
        L = [tgt] if tgt and this else sel_ds
        if not L:
            return res(f"{label or '해당 기구'}를 도면에서 찾지 못했습니다.")
        if len(L) == 1:
            return res(where(L[0], FN), L, floor=L[0]["floor"], action={"focus": L[0]["id"]})
        return res(f"{label} {len(L)}개를 표시했습니다.", L, floor=fl, action={"show": True})
    if kind or sub:
        if not sel_ds:
            return res(f"{JO(label, '은', '는')} 올려 주신 도면에서 찾지 못했습니다. (0개)")
        g4 = defaultdict(int)
        for d in sel_ds:
            g4[d["name"]] += 1
        ns = sum(1 for d in sel_ds if not d["sure"])
        t = ", ".join(f"{k} {v}{sel_ds[0]['unit']}" for k, v in sorted(g4.items(), key=lambda t: -t[1])[:8])
        byf = ""
        if fl is None and len(FN) > 1:
            byf = " 층별로는 " + ", ".join(f"{FN[f]} {sum(1 for d in sel_ds if d['floor'] == f)}개" for f in FN if any(d["floor"] == f for d in sel_ds)) + "입니다."
        return res(f"{JO(label, '은', '는')} 모두 {len(sel_ds)}개입니다 ({t})." + byf + (f" 이 중 {ns}개는 확인이 필요한 인식 결과입니다." if ns else ""), sel_ds, floor=fl, action={"show": True})
    if room or re.search(r"실|방", s):
        if room:
            L = [d for d in dev if d["room"] == room[1]["id"]]
            g5 = defaultdict(int)
            for d in L:
                g5[d["name"]] += 1
            a = f", 면적 {room[1]['area']}㎡" if "area" in room[1] else ""
            return res(f"{FN[room[0]]} {room[1]['name']}{a}: " + (", ".join(f"{k} {v}개" for k, v in g5.items()) or "인식된 기구 없음"), L, floor=room[0], action={"show": True})
    return res("도면에서 답을 찾을 수 있는 질문으로 바꿔 주세요. 예: '1층 콘센트 몇 개야?', '회의실 조명은 어느 분전반에서 전원이 와?', '통신배관 전체 길이 계산해줘', 'CCTV 3번 위치 보여줘'", evid=[])


def where(d, FN):
    z = d["dims"]
    p = [f"{FN[d['floor']]} {d['roomName'] or ''}".strip()]
    if d["mount"] == "wall":
        p.append(f"바닥에서 {d['z'] / 10:g}cm" + ("" if d["zSure"] else "(가정)"))
        if "door" in z:
            p.append(f"문틀에서 {z['door']['mm'] / 10:.1f}cm")
        for k, n in (("left", "왼쪽 벽에서"), ("right", "오른쪽 벽에서")):
            if k in z:
                p.append(f"{n} {z[k]['mm'] / 10:.1f}cm")
    else:
        for k, n in (("left", "왼쪽"), ("right", "오른쪽"), ("up", "위"), ("down", "아래")):
            if k in z:
                p.append(f"{n} 벽에서 {z[k]['mm'] / 10:.1f}cm")
    a = d.get("axis") or {}
    if a.get("x") and a.get("y"):
        p.append(f"축선 {a['x']['n']}{a['x']['mm']:+.0f} / {a['y']['n']}{a['y']['mm']:+.0f}mm")
    return f"{d['no']} {d['name']}: " + ", ".join(p)
