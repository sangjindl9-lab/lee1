"""도면 분석 작업(별도 프로세스). 서버가 다시 시작돼도 이어서 처리할 수 있도록 상태는 파일에 남긴다."""
from __future__ import annotations

import json
import logging
import pickle
import struct
import sys
import tempfile
import time
import traceback
import zlib
from pathlib import Path

import numpy as np

from . import store

logging.getLogger("ezdxf").setLevel(logging.ERROR)


def progress(pid, text, pct):
    p = store.pdir(pid) / "progress.json"
    t = p.with_suffix(".tmp")
    t.write_text(json.dumps({"text": text, "pct": pct, "t": time.time()}, ensure_ascii=False), "utf-8")
    t.replace(p)


class Refs:
    """같은 현장에 올린 CAD 파일을 이름으로 찾아 준다(필요할 때만 푼다)"""
    def __init__(self, pid, names, work, me):
        self.a = (pid, names, work, me)

    def get(self, stem):
        pid, names, work, me = self.a
        f = names.get((stem or "").lower())
        if not f or f["id"] == me or Path(f["name"]).suffix.lower() not in (".dwg", ".dxf"):
            return None
        p = work / f"ref_{f['id']}{Path(f['name']).suffix.lower()}"
        if not p.exists():
            p.write_bytes(store.get(store.pdir(pid) / "files" / f["id"]))
        return p


def load_raws(pid, work):
    """원본 → Raw (파일별 결과를 저장해 두고 재분석 때 다시 읽지 않는다)"""
    from .engine.cad import read_cad
    from .engine.pdf import read_image, read_pdf
    m = store.meta(pid)
    d = store.pdir(pid)
    out, errors = [], {}
    names = {Path(f["name"]).stem.lower(): f for f in m["files"]}
    for i, f in enumerate(m["files"]):
        progress(pid, f"도면 읽기: {f['name']}", 2 + int(9 * i / max(1, len(m["files"]))))
        c = d / "cache" / f"{f['id']}.bin"
        L = None
        if c.exists():
            try:
                L = pickle.loads(zlib.decompress(store.get(c)))          # 이 서버가 직접 암호화·서명해 저장한 자료만 읽는다
            except Exception:
                L = None
        if L and Path(f["name"]).suffix.lower() in (".dwg", ".dxf"):              # 참조 도면이 새로 올라왔거나 빠졌으면 다시 읽는다
            q = L[0]
            if any(x.lower() in names for x in getattr(q, "xrefs", [])) or any(x not in names for x in getattr(q, "embedded", [])):
                L = None
        if L is None:
            ext = Path(f["name"]).suffix.lower()
            p = work / f"{f['id']}{ext}"
            p.write_bytes(store.get(d / "files" / f["id"]))
            try:
                if ext in (".dwg", ".dxf"):
                    L = read_cad(p, work / f["id"], Refs(pid, names, work, f["id"]))
                elif ext == ".pdf":
                    L = read_pdf(p, work / f["id"], lambda a, b: progress(pid, f"도면 읽기: {f['name']} ({a + 1}/{b}쪽)", 2 + int(9 * (i + a / b) / len(m["files"]))))
                else:
                    L = read_image(p, work / f["id"])
            except Exception as ex:
                errors[f["id"]] = str(ex) if type(ex).__name__ == "ConversionError" else f"파일을 읽지 못했습니다 ({type(ex).__name__})"
                traceback.print_exc()
                continue
            for r in L:
                if r.image and r.image.get("path"):
                    r.image["data"] = Path(r.image["path"]).read_bytes()
                    r.image["path"] = "image"
            store.put(c, zlib.compress(pickle.dumps(L, protocol=5), 1))
        out += [(f["id"], f["name"], r) for r in L]
    used = {x for _, _, r in out for x in getattr(r, "embedded", [])}                # 다른 도면에 합쳐진 참조 파일은 따로 세지 않는다
    if used:
        keep = [t for t in out if Path(t[1]).stem.lower() not in used or getattr(t[2], "embedded", None)]
        out = keep or out
    return out, errors


def sheet_bin(s) -> bytes:
    """화면 표시용 도면 자료: [헤더길이][헤더 JSON][float32 선분]"""
    by, fills = {}, []
    for p in s.prims:
        if p.k == "x":
            continue
        if p.k == "f":
            fills.append([p.sty, [round(float(v), 1) for v in p.pts.reshape(-1)]])
            continue
        a = np.hstack([p.pts[:-1], p.pts[1:]]).astype(np.float32)
        by.setdefault(p.sty, []).append(a)
    ch, arr, off = [], [], 0
    for st, L in by.items():
        a = np.vstack(L)
        ch.append([st, off, len(a)])
        off += len(a)
        arr.append(a)
    data = np.vstack(arr).astype("<f4").tobytes() if arr else b""
    head = json.dumps({"w": s.w, "h": s.h, "styles": [[x["layer"], x["color"], x["lw"], 1 if x["lt"] else 0] for x in s.styles], "chunks": ch, "fills": fills, "n": off,
                       "texts": [[t.s, round(t.x, 1), round(t.y, 1), round(t.h, 1), round(t.ang, 4), round(t.w, 1), t.sty] for t in s.texts],
                       "image": ({"x0": round((s.raw.image["x0"] - s.origin[0]) * s.mm, 1), "y0": round((s.raw.image["y0"] - s.origin[1]) * s.mm, 1), "x1": round((s.raw.image["x1"] - s.origin[0]) * s.mm, 1), "y1": round((s.raw.image["y1"] - s.origin[1]) * s.mm, 1)} if s.raw.image and s.raw.image.get("data") else None)},
                      ensure_ascii=False, separators=(",", ":")).encode()
    head += b" " * ((4 - (len(head) % 4)) % 4)
    return struct.pack("<I", len(head)) + head + data


def sig(d):
    return f"{d['floor']}:{round(d['sx'] / 20)}:{round(d['sy'] / 20)}"


def apply_edits(M, edits):
    """사용자가 고친 기구·회로를 분석 결과 위에 얹는다"""
    from .engine import kb
    from .engine.place import FloorGeo
    geo = {}

    def G(f):
        if f not in geo:
            geo[f] = FloorGeo(next(q for q in M["floors"] if q["id"] == f))
        return geo[f]

    edits = [q for e in edits for q in (e["edits"] if e["op"] == "batch" else [e]) if e["op"] != "answers"]
    D = {sig(d): d for d in M["devices"]}
    for d in M["devices"]:
        d["sig"] = sig(d)
    for e in edits:
        op = e["op"]
        if op == "add":
            t = e["type"]
            c = kb.CATALOG.get(t, kb.CATALOG["unknown"])
            fl = next((f for f in M["floors"] if f["id"] == e["floor"]), None)
            if not fl:
                continue
            b0 = next((q for q in fl["sheets"] if q["id"] == fl["base"]), {"dx": 0, "dy": 0})
            z0 = e["z"] if e.get("z") is not None else c[4] if c[4] is not None else fl["ceil"]
            d = {"id": e["id"], "type": t, "p": e.get("p") or {}, "name": kb.disp(t, e.get("p")), "legend": "사용자 추가", "spec": "", "key": None, "floor": e["floor"], "sx": e["x"], "sy": e["y"], "size": 300, "rot": 0, "mount": c[3], "zref": "중심", "zBasis": "사용자 입력" if e.get("z") is not None else "천장 기구" if c[3] == "ceiling" else "도면에 높이 표기가 없어 통상값으로 가정",
                 "zSure": e.get("z") is not None or c[3] == "ceiling", "z": float(z0), "score": 1, "basis": "사용자 추가", "sure": True, "sheets": [{"id": fl["base"], "x": e["x"] - b0["dx"], "y": e["y"] - b0["dy"], "h": None}], "disc": c[1], "group": c[2], "unit": c[5], "status": "신설", "tag": None, "x": e["x"], "y": e["y"], "n": e.get("n"),
                 "posBasis": "사용자 지정", "posSure": True, "dims": e.get("dims") or {}, "room": e.get("room"), "roomName": e.get("roomName"), "axis": {}, "no": e.get("no") or "추가", "noAuto": True, "sig": e["id"], "user": True}
            if "dims" not in e:                                   # 말로 추가한 기구: 벽·실에 맞춰 놓는다
                d["mount"] = d["p"].get("mount") or d["mount"]
                d.update(G(e["floor"]).place(e["x"], e["y"], d["mount"]))
                d["axis"] = d["axis"] or {}
            if e.get("temp"):
                d.update(posBasis="실 안에 고르게 나눠 놓은 임시 위치", posSure=False)
            M["devices"].append(d)
            D[e["id"]] = d
            continue
        if op == "circuit":
            for c in M["circuits"]:
                if f"{c['floor']}:{c['name']}:{c['sheet']}" == e["key"]:
                    if e.get("level"):
                        c["level"], c["levelBasis"] = e["level"], "사용자 지정"
                    if e.get("mode"):
                        c["mode"] = e["mode"]
                    if e.get("panel") is not None:
                        c["panel"] = e["panel"]
                    if e.get("circ") is not None:
                        c["circ"] = e["circ"]
                    c["name"] = " ".join(q for q in (c["panel"], c["circ"]) if q) or c["name"]
                    c["ekey"] = e["key"]
            continue
        d = D.get(e["sig"])
        if not d:
            continue
        d["edited"] = True
        if op == "delete":
            d["deleted"] = True
        elif op == "restore":
            d["deleted"] = False
        elif op == "height":
            d["z"], d["zSure"], d["zBasis"], d["zref"] = float(e["z"]), True, "사용자 입력", "중심"
        elif op == "type":
            c = kb.CATALOG.get(e["type"], kb.CATALOG["unknown"])
            pm = (e.get("p") or {}).get("mount") or c[3]
            if pm != d["mount"]:                                  # 천장 기구 ↔ 벽 기구처럼 설치면이 달라지면 자리와 높이도 다시 잡는다
                f = next(q for q in M["floors"] if q["id"] == d["floor"])
                d["mount"] = pm
                d.update(G(d["floor"]).place(d["x"], d["y"], pm, 1500))
                d["axis"] = d["axis"] or {}
                if d["zBasis"] != "사용자 입력":
                    d["z"], d["zref"] = (f["ceil"], "천장면") if pm == "ceiling" else (float(c[4] or 0), "중심")
                    d["zBasis"], d["zSure"] = ("천장 기구", True) if pm == "ceiling" else ("도면에 높이 표기가 없어 통상값으로 가정", False)
            elif c[4] is not None and d["type"] != e["type"] and "통상값" in d["zBasis"]:
                d["z"] = float(c[4])
            d.update(type=e["type"], p=e.get("p") or {}, name=kb.disp(e["type"], e.get("p")), disc=c[1], group=c[2], unit=c[5], sure=True, basis="사용자 확인")
        elif op == "move":
            if e.get("snap"):
                d.update(G(d["floor"]).place(e["x"], e["y"], d["mount"], e.get("lim", 1500)))
                d["axis"] = d["axis"] or {}
                d.update(posBasis="사용자가 옮김", posSure=True)
                continue
            d.update(x=e["x"], y=e["y"], posBasis="사용자가 옮김", posSure=True)
            if "n" in e:
                d["n"] = e["n"]
            if e.get("dims"):
                d["dims"] = e["dims"]
        elif op == "no":
            d["no"], d["noAuto"] = str(e["no"])[:20], False
        elif op == "status":
            d["status"] = e["status"]
        elif op == "param":
            d["p"] = {**d["p"], **e["p"]}
            d["name"] = kb.disp(d["type"], d["p"])
        elif op == "cam":
            d["cam"] = {**(d.get("cam") or {}), **e["cam"]}
    ortho = {c["id"] for c in M["circuits"] if c.get("mode") == "ortho"}
    F = {f["id"]: f for f in M["floors"]}
    I = {d["id"]: d for d in M["devices"]}
    for c in M["circuits"]:
        c.setdefault("ekey", f"{c['floor']}:{c['name']}:{c['sheet']}")
    LV = {c["id"]: c["level"] for c in M["circuits"]}
    for r in M["routes"]:
        z = F[r["floor"]]["ceil"] + 150 if LV[r["circ"]] == "ceiling" else -50.0
        ch = z != r["z"]
        if r["circ"] in ortho and len(r["pts"]) >= 2:
            a, b = r["pts"][0], r["pts"][-1]
            r["pts"] = [a, [b[0], a[1]], b] if abs(a[0] - b[0]) > 1 and abs(a[1] - b[1]) > 1 else [a, b]
            r["len2d"] = round(abs(a[0] - b[0]) + abs(a[1] - b[1]), 1)
            r["kind"] = "사용자 지정(직각)"
            ch = True
        if ch or edits:
            r["z"] = z
            r["lenV"] = round(sum(abs(z - I[e]["z"]) for e in (r["from"], r["to"]) if e and e in I and I[e]["mount"] in ("wall", "floorstand")), 1)
    for c in M["circuits"]:
        R = [r for r in M["routes"] if r["circ"] == c["id"]]
        c["len2d"], c["lenV"] = round(sum(r["len2d"] for r in R), 1), round(sum(r["lenV"] for r in R), 1)
    return M


ENGINE = 2                                                     # 도면 해석 규칙이 크게 바뀌면 올린다 → 예전 현장은 열 때 다시 분석


def run(pid):
    from .engine.model import analyze
    t0 = time.time()
    d = store.pdir(pid)
    store.update(pid, status="running", error=None)
    progress(pid, "도면 읽기", 1)
    with tempfile.TemporaryDirectory() as w:
        raws, errors = load_raws(pid, Path(w))
        if not raws:
            store.update(pid, status="failed", error="; ".join(errors.values()) or "읽을 수 있는 도면이 없습니다", fileErrors=errors)
            return
        ans = store.get_json(d / "answers.bin", {})
        M, sheets = analyze(raws, ans, lambda t, p: progress(pid, t, p))
    progress(pid, "3D 자료 저장", 94)
    keep = set()
    for s in sheets:
        store.put(d / "sheets" / f"{s.id}.bin", zlib.compress(sheet_bin(s), 4))
        keep.add(f"{s.id}.bin")
        if s.raw.image and s.raw.image.get("data"):
            store.put(d / "sheets" / f"{s.id}.img", s.raw.image["data"])
            keep.add(f"{s.id}.img")
    for f in (d / "sheets").glob("*"):
        if f.name not in keep:
            f.unlink()
    M["fileErrors"] = errors
    M["seconds"] = round(time.time() - t0, 1)
    store.put_json(d / "model.bin", M)
    n = {"floors": len(M["floors"]), "devices": len(M["devices"]), "sheets": len(M["sheets"]), "questions": sum(1 for q in M["questions"] if not q.get("more"))}
    store.update(pid, status="done", updated=time.time(), summary=n, fileErrors=errors, rev_ready=False, analyzed=time.time(), engine=ENGINE)
    store.log(pid, "자동 분석", f"도면 {n['sheets']}장 · 기구 {n['devices']}개 · {M['seconds']}초")
    progress(pid, "완료", 100)


def main(pid):
    try:
        run(pid)
    except Exception as ex:
        traceback.print_exc()
        store.update(pid, status="failed", error=f"분석 중 문제가 생겼습니다 ({type(ex).__name__}). 도면을 나눠 올리거나 다시 시도해 주세요.")


if __name__ == "__main__":
    main(sys.argv[1])
