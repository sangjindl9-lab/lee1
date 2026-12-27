"""전기통신도면 도우미 — API 서버"""
from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import subprocess
import sys
import time
import zipfile
import zlib
from pathlib import Path
from urllib.parse import quote

from fastapi import Body, Depends, FastAPI, File, Header, HTTPException, Request, UploadFile
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response

from . import store
from .engine import export, kb, takeoff

ROOT = Path(__file__).resolve().parents[2]
WEB = Path(os.environ.get("WEB_DIR") or ROOT / "frontend" / "dist")
EX = Path(os.environ.get("EXAMPLE_DIR") or ROOT / "samples" / "example")
MAXMB = int(os.environ.get("MAX_FILE_MB", "300"))
EXTS = {".dwg", ".dxf", ".pdf", ".jpg", ".jpeg", ".png"}
DESKTOP = os.environ.get("DESKTOP") == "1"
app = FastAPI(title="전기통신도면 도우미", docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(GZipMiddleware, minimum_size=2000)
SEM: asyncio.Semaphore | None = None
TASKS: dict[str, asyncio.Task] = {}


# ---------------------------------------------------------------- 분석 작업 큐
async def _work(pid: str):
    async with SEM:
        cmd = [sys.executable, "--worker", pid] if getattr(sys, "frozen", False) else [sys.executable, "-m", "app.worker", pid]
        p = await asyncio.create_subprocess_exec(*cmd, cwd=None if getattr(sys, "frozen", False) else str(ROOT / "backend"), env={**os.environ, "PYTHONIOENCODING": "utf-8"}, **({"creationflags": subprocess.CREATE_NO_WINDOW} if os.name == "nt" else {}))
        try:
            await asyncio.wait_for(p.wait(), int(os.environ.get("JOB_TIMEOUT", "2400")))
        except asyncio.TimeoutError:
            p.kill()
            store.update(pid, status="failed", error="분석이 40분을 넘어 멈췄습니다. 도면을 나눠 올려 주세요.")
        try:
            m = store.meta(pid)
        except KeyError:
            return
        if m["status"] == "running":
            store.update(pid, status="failed", error="분석 중 메모리가 부족했거나 프로그램이 멈췄습니다. 도면을 나눠 올려 주세요.")


def enqueue(pid: str):
    t = TASKS.get(pid)
    if t and not t.done():
        t.cancel()
    store.update(pid, status="queued", error=None)
    (store.pdir(pid) / "progress.json").write_text(json.dumps({"text": "차례를 기다리는 중", "pct": 0, "t": time.time()}, ensure_ascii=False), "utf-8")
    TASKS[pid] = asyncio.create_task(_work(pid))


@app.on_event("startup")
async def _start():
    global SEM
    SEM = asyncio.Semaphore(int(os.environ.get("WORKERS", "2")))
    for d in (store.DATA / "projects").iterdir():             # 장애 복구: 멈춘 분석을 다시 시작
        try:
            m = store.meta(d.name)
            if m["status"] in ("running", "queued"):
                enqueue(d.name)
        except Exception:
            pass


# ---------------------------------------------------------------- 접근 권한 (로그인 없이, 기기별 비밀 열쇠로 구분)
def space(x_space: str | None = Header(None), s: str | None = None) -> str:
    v = x_space or s or ""
    if not re.fullmatch(r"[0-9a-zA-Z_-]{16,80}", v):
        raise HTTPException(401, "접속 정보가 없습니다. 새로고침해 주세요.")
    return v


def need(level: str):
    def dep(pid: str, sp: str = Depends(space)):
        try:
            m = store.meta(pid)
        except KeyError:
            raise HTTPException(404, "현장을 찾을 수 없습니다")
        r = store.role(m, sp)
        if m.get("hidden") and m.get("parent"):
            r = store.role(store.meta(m["parent"]), sp)
        if r is None:
            raise HTTPException(404, "현장을 찾을 수 없습니다")
        if level == "edit" and r == "view":
            raise HTTPException(403, "보기 전용 권한입니다")
        if level == "owner" and r != "owner":
            raise HTTPException(403, "현장을 만든 사람만 할 수 있습니다")
        m["role"], m["who"] = r, store.h(sp)
        return m
    return dep


def pub(m):
    return {k: m.get(k) for k in ("id", "name", "created", "updated", "files", "status", "error", "summary", "example", "fileErrors", "role", "rev", "revName", "revStatus")}


@app.get("/api/info")
def info():
    from .engine.dwg import find_dwg2dxf
    import shutil
    return {"ok": True, "dwg": bool(find_dwg2dxf()), "ocr": bool(shutil.which("tesseract")), "desktop": DESKTOP, "maxMB": MAXMB, "types": {k: {"name": v[0], "disc": v[1], "group": v[2], "mount": v[3], "z": v[4]} for k, v in kb.CATALOG.items()}}


@app.get("/api/projects")
def projects(sp: str = Depends(space)):
    return [{**pub(m), "role": store.role(m, sp)} for m in store.listing(sp)]


@app.post("/api/projects")
def create(name: str = Body(..., embed=True), sp: str = Depends(space)):
    n = re.sub(r"\s+", " ", name).strip()
    if not n:
        raise HTTPException(400, "현장 이름을 적어 주세요")
    return {**pub(store.create(n, sp)), "role": "owner"}


@app.post("/api/example")
async def example(sp: str = Depends(space)):
    for m in store.listing(sp):
        if m.get("example") and m["status"] in ("done", "queued", "running"):
            return pub(m)
    m = store.create("예제 · OO 관리동 신축공사", sp, True)
    for f in sorted(EX.glob("*")):
        _add(m["id"], f.name, f.read_bytes())
    enqueue(m["id"])
    return pub(store.meta(m["id"]))


@app.get("/api/projects/{pid}")
async def project(m=Depends(need("view"))):
    from .worker import ENGINE
    if m["status"] == "done" and m.get("engine", 1) < ENGINE and m["role"] != "view" and m["files"] and not m.get("rev") and not m.get("hidden"):
        enqueue(m["id"])                                       # 예전 방식으로 읽은 현장: 답과 수정은 그대로 두고 새로 읽는다
        m = {**store.meta(m["id"]), "role": m["role"], "who": m["who"]}
    p = store.pdir(m["id"]) / "progress.json"
    pr = json.loads(p.read_text("utf-8")) if p.exists() else None
    r = pub(m)
    r["progress"] = pr
    if m.get("rev"):
        try:
            q = store.meta(m["rev"])
            r["revStatus"], r["revError"] = q["status"], q.get("error")
        except KeyError:
            pass
    return r


@app.patch("/api/projects/{pid}")
def rename(name: str = Body(..., embed=True), m=Depends(need("edit"))):
    store.log(m["id"], "이름 바꾸기", name, m["who"])
    return pub(store.update(m["id"], name=name.strip()[:80] or m["name"]))


@app.delete("/api/projects/{pid}")
def remove(m=Depends(need("view")), sp: str = Depends(space)):
    if m["role"] != "owner":                                  # 공유받은 사람은 자기 목록에서만 뺀다
        q = store.meta(m["id"])
        q["members"].pop(store.h(sp), None)
        store.save_meta(m["id"], q)
        return {"ok": True}
    store.delete(m["id"])
    return {"ok": True}


# ---------------------------------------------------------------- 도면 파일
def _safe_name(n: str) -> str:
    n = n.replace("\\", "/").split("/")[-1]
    return re.sub(r"[\x00-\x1f<>:\"|?*]", "_", n)[:180] or "도면"


def _add(pid, name, data) -> list[str]:
    ext = Path(name).suffix.lower()
    out = []
    if ext == ".zip":
        try:
            z = zipfile.ZipFile(io.BytesIO(data))
        except zipfile.BadZipFile:
            return [f"{name}: 압축 파일이 손상되었습니다"]
        tot = 0
        for i in z.infolist()[:2000]:
            nm = i.filename
            if not i.flag_bits & 0x800:
                try:
                    nm = nm.encode("cp437").decode("cp949")
                except Exception:
                    pass
            if i.is_dir() or Path(nm).suffix.lower() not in EXTS or "__MACOSX" in nm:
                continue
            tot += i.file_size
            if tot > 1500 * 1024 * 1024:
                return out + [f"{name}: 압축을 푼 크기가 너무 큽니다"]
            out += _add(pid, _safe_name(nm), z.read(i))
        return out
    if ext not in EXTS:
        return [f"{name}: 지원하지 않는 형식입니다 (DWG, DXF, PDF, JPG, PNG, ZIP)"]
    sg = data[:8]
    ok = {".dwg": sg.startswith(b"AC10"), ".pdf": b"%PDF" in data[:1024], ".png": sg.startswith(b"\x89PNG"), ".jpg": sg.startswith(b"\xff\xd8"), ".jpeg": sg.startswith(b"\xff\xd8"), ".dxf": b"SECTION" in data[:4000] or sg.startswith(b"AutoCAD")}[ext]
    if not ok:
        return [f"{name}: 파일 내용이 {ext[1:].upper()} 형식이 아닙니다"]
    sha = hashlib.sha256(data).hexdigest()
    with store._lock:
        m = store.meta(pid)
        if any(f.get("sha") == sha for f in m["files"]):
            return [f"{name}: 이미 올린 도면입니다"]
        fid = "f" + secrets.token_hex(4)
        store.put(store.pdir(pid) / "files" / fid, data)
        m["files"].append({"id": fid, "name": name, "size": len(data), "sha": sha, "t": time.time()})
        m["status"] = "uploaded" if m["status"] in ("empty", "failed", "uploaded") else m["status"]
        m["updated"] = time.time()
        store.save_meta(pid, m)
    return out


@app.post("/api/projects/{pid}/files")
async def upload(files: list[UploadFile] = File(...), m=Depends(need("edit"))):
    warn = []
    for f in files:
        b = await f.read()
        if len(b) > MAXMB * 1024 * 1024:
            warn.append(f"{f.filename}: {MAXMB}MB 보다 큽니다")
            continue
        warn += _add(m["id"], _safe_name(f.filename or "도면"), b)
        store.log(m["id"], "도면 올리기", f.filename, m["who"])
    return {**pub(store.meta(m["id"])), "warnings": warn}


@app.delete("/api/projects/{pid}/files/{fid}")
def delfile(fid: str, m=Depends(need("edit"))):
    q = store.meta(m["id"])
    q["files"] = [f for f in q["files"] if f["id"] != fid]
    store.save_meta(m["id"], q)
    for p in (store.pdir(m["id"]) / "files" / fid, store.pdir(m["id"]) / "cache" / f"{fid}.bin"):
        if re.fullmatch(r"\w+", fid) and p.exists():
            p.unlink()
    store.log(m["id"], "도면 삭제", fid, m["who"])
    return pub(q)


@app.get("/api/projects/{pid}/files/{fid}")
def download(fid: str, m=Depends(need("view"))):
    if m["role"] != "owner" and not m["members"].get(m["who"], {}).get("download"):
        raise HTTPException(403, "원본 도면 내려받기 권한이 없습니다")
    f = next((f for f in m["files"] if f["id"] == fid), None)
    if not f:
        raise HTTPException(404)
    store.log(m["id"], "원본 내려받기", f["name"], m["who"])
    return _dl(store.get(store.pdir(m["id"]) / "files" / fid), f["name"], "application/octet-stream")


def _dl(b, name, typ):
    return Response(b, media_type=typ, headers={"Content-Disposition": f"attachment; filename*=UTF-8''{quote(name)}"})


# ---------------------------------------------------------------- 분석·모델
@app.post("/api/projects/{pid}/analyze")
async def analyze(m=Depends(need("edit"))):
    if not m["files"]:
        raise HTTPException(400, "먼저 도면을 올려 주세요")
    enqueue(m["id"])
    return {"ok": True}


def model_of(pid):
    M = store.get_json(store.pdir(pid) / "model.bin")
    if not M:
        raise HTTPException(409, "아직 분석이 끝나지 않았습니다")
    from .worker import apply_edits
    return apply_edits(M, store.get_json(store.pdir(pid) / "edits.bin", []))


@app.get("/api/projects/{pid}/model")
def model(m=Depends(need("view"))):
    return JSONResponse(model_of(m["id"]))


@app.get("/api/projects/{pid}/sheets/{sid}.bin")
def sheet(sid: str, m=Depends(need("view"))):
    p = store.pdir(m["id"]) / "sheets" / f"{re.sub(r'[^0-9a-zA-Z_]', '', sid)}.bin"
    if not p.exists():
        raise HTTPException(404)
    return Response(zlib.decompress(store.get(p)), media_type="application/octet-stream", headers={"Cache-Control": "private, no-cache"})


@app.get("/api/projects/{pid}/sheets/{sid}/image")
def image(sid: str, m=Depends(need("view"))):
    p = store.pdir(m["id"]) / "sheets" / f"{re.sub(r'[^0-9a-zA-Z_]', '', sid)}.img"
    if not p.exists():
        raise HTTPException(404)
    return Response(store.get(p), media_type="image/webp")


ANSWER = {"walls", "floors", "types", "scales", "symbols", "heights", "levels", "ceilings", "aligns", "taught", "storeys"}


@app.post("/api/projects/{pid}/answers")
async def answers(body: dict = Body(...), m=Depends(need("edit"))):
    """확인 질문에 대한 답 → 이 현장에만 저장하고 다시 분석"""
    if save_answers(m["id"], body, m["who"]):
        enqueue(m["id"])
    return {"ok": True}


ANAME = {"walls": "벽 확인", "floors": "층 지정", "symbols": "기호 확인", "scales": "축척 확인", "heights": "높이 입력", "types": "도면 종류", "levels": "층 높이", "ceilings": "천장고", "aligns": "도면 겹치기", "taught": "기호 배우기", "storeys": "층고"}


def save_answers(pid, body, who, text=None):
    """답을 저장하고, 되돌릴 수 있게 이전 값을 수정 목록에 남긴다 → 바뀐 개수"""
    p = store.pdir(pid) / "answers.bin"
    a = store.get_json(p, {})
    prev, n = {}, 0
    for g, kv in body.items():
        if g in ANSWER and isinstance(kv, dict):
            for k, v in list(kv.items())[:300]:
                k = str(k)[:300]
                prev.setdefault(g, {})[k] = a.get(g, {}).get(k)
                if v is None:
                    a.setdefault(g, {}).pop(k, None)
                else:
                    a.setdefault(g, {})[k] = v
                n += 1
                store.log(pid, ANAME[g], f"{k} → {json.dumps(v, ensure_ascii=False)}", who)
    store.put_json(p, a)
    if n:
        q = store.pdir(pid) / "edits.bin"
        store.put_json(q, (store.get_json(q, []) + [{"op": "answers", "prev": prev, "text": text}])[-3000:])
    return n


def undo_last(pid, who):
    """마지막 수정 하나를 되돌린다 → (되돌린 것, 다시 분석해야 하는지)"""
    p = store.pdir(pid) / "edits.bin"
    L = store.get_json(p, [])
    if not L:
        return None, False
    e = L.pop()
    store.put_json(p, L)
    store.log(pid, "되돌리기", e.get("text") or e.get("op"), who)
    if e["op"] != "answers":
        return e, False
    q = store.pdir(pid) / "answers.bin"
    a = store.get_json(q, {})
    for g, kv in e["prev"].items():
        for k, v in kv.items():
            if v is None:
                a.setdefault(g, {}).pop(k, None)
            else:
                a.setdefault(g, {})[k] = v
    store.put_json(q, a)
    enqueue(pid)
    return e, True


@app.get("/api/projects/{pid}/answers")
def get_answers(m=Depends(need("view"))):
    return store.get_json(store.pdir(m["id"]) / "answers.bin", {})


OPS = {"delete", "restore", "height", "type", "move", "no", "status", "add", "circuit", "cam", "param"}


@app.post("/api/projects/{pid}/edits")
async def edits(body: dict = Body(...), m=Depends(need("edit"))):
    if body.get("undo"):
        _, again = undo_last(m["id"], m["who"])
        if again:
            return {"reanalyze": True}
    else:
        e = body.get("edit") or {}
        if e.get("op") not in OPS:
            raise HTTPException(400, "알 수 없는 수정입니다")
        push_edit(m["id"], e, m["who"])
    return JSONResponse(model_of(m["id"]))


def push_edit(pid, e, who, text=None):
    for q in e.get("edits") or [e]:
        if q["op"] == "add":
            q["id"] = "u" + secrets.token_hex(4)
    p = store.pdir(pid) / "edits.bin"
    store.put_json(p, (store.get_json(p, []) + [e])[-3000:])
    store.log(pid, "말로 고치기" if text else "회로 수정" if e["op"] == "circuit" else "기구 수정", text or json.dumps(e, ensure_ascii=False)[:600], who)
    store.update(pid, updated=time.time())


HELP = "무엇을 바꿀지 알아듣지 못했습니다. 이렇게 적어 보세요.\n· 1층 콘센트 높이 300으로\n· (기호를 누르고) 이건 콘센트야\n· 사무실에 스위치 2개 추가\n· 이거 오른쪽으로 50cm 옮겨\n· 이 도면은 옥외 배치도야"


@app.post("/api/projects/{pid}/command")
async def command(body: dict = Body(...), m=Depends(need("view"))):
    """말로 고치기. 문장은 이 서버 안에서만 해석하고 밖으로 보내지 않는다"""
    from .engine import command as cmd
    q = str(body.get("q", ""))[:500].strip()
    if not q:
        raise HTTPException(400, "고칠 내용을 적어 주세요")
    pid, view = m["id"], m["role"] == "view"
    M = model_of(pid)
    ctx = {k: body.get(k) for k in ("sel", "tap", "floor", "sheet", "last", "circ")}
    r = cmd.run(M, q, ctx)
    base = {"devices": [], "circuits": [], "evidence": [], "floor": None, "action": None, "suggest": [], "changed": False}
    if r is None:
        a = takeoff.ask(M, q, body.get("sel"), store.get_json(store.pdir(pid) / "diff.bin"))
        if a["text"].startswith("도면에서 답을 찾을 수 있는 질문으로"):
            a["text"], a["evidence"] = HELP, []
        return {**base, **a}
    if view and (r.get("undo") or r["edits"] or r["answers"]):
        return {**base, "text": "보기 전용으로 공유받은 현장이라 고칠 수 없습니다. 편집할 수 있는 주소를 받아 주세요."}
    if r.get("undo"):
        e, again = undo_last(pid, m["who"])
        if e is None:
            return {**base, "text": "되돌릴 수정이 없습니다."}
        return {**base, "text": f"되돌렸습니다{': ' + e['text'] if e.get('text') else ''}.", "changed": True, "reanalyze": again, **({} if again else {"model": model_of(pid)})}
    out = {**base, **{k: r[k] for k in ("text", "devices", "action", "suggest", "floor", "changed")}}
    if r["edits"]:
        push_edit(pid, {"op": "batch", "edits": r["edits"], "text": q}, m["who"], q)
        ids = [e["id"] for e in r["edits"] if e["op"] == "add"]
        out["devices"] = (out["devices"] + ids)[:600]
    if r["answers"]:
        save_answers(pid, r["answers"], m["who"], q)
        enqueue(pid)
        out["reanalyze"] = True
    elif r["edits"]:
        out["model"] = model_of(pid)
    return out


def _opt(req: Request):
    o = {}
    for k in ("slackDevice", "slackPanel", "scConduit", "scWire", "scCable", "scComm"):
        v = req.query_params.get(k)
        if v is not None:
            try:
                o[k] = max(0.0, min(100000.0, float(v)))
            except ValueError:
                pass
    return o


@app.get("/api/projects/{pid}/quantities")
def quant(request: Request, m=Depends(need("view"))):
    return takeoff.quantities(model_of(m["id"]), _opt(request))


@app.get("/api/projects/{pid}/checks")
def check(m=Depends(need("view"))):
    return takeoff.checks(model_of(m["id"]))


@app.post("/api/projects/{pid}/ask")
def ask(body: dict = Body(...), m=Depends(need("view"))):
    q = str(body.get("q", ""))[:300]
    return takeoff.ask(model_of(m["id"]), q, body.get("sel"), store.get_json(store.pdir(m["id"]) / "diff.bin"))


@app.get("/api/projects/{pid}/export.xlsx")
def ex_xlsx(request: Request, m=Depends(need("view"))):
    store.log(m["id"], "엑셀 출력", "", m["who"])
    return _dl(export.xlsx(model_of(m["id"]), m["name"], _opt(request), store.get_json(store.pdir(m["id"]) / "diff.bin")), f"{_safe_name(m['name'])}_물량산출서.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")


@app.post("/api/projects/{pid}/export.pdf")
def ex_pdf(request: Request, body: dict = Body(default={}), m=Depends(need("view"))):
    shots = []
    for s in (body.get("shots") or [])[:3]:
        try:
            shots.append(base64.b64decode(s.split(",", 1)[1]))
        except Exception:
            pass
    store.log(m["id"], "PDF 출력", "", m["who"])
    return _dl(export.pdf(model_of(m["id"]), m["name"], _opt(request), shots), f"{_safe_name(m['name'])}_보고서.pdf", "application/pdf")


# ---------------------------------------------------------------- 설계변경 비교
@app.post("/api/projects/{pid}/revision")
async def revision(files: list[UploadFile] = File(...), m=Depends(need("edit")), sp: str = Depends(space)):
    if m.get("rev"):
        try:
            store.delete(m["rev"])
        except Exception:
            pass
    q = store.create(m["name"] + " 변경", sp)
    q = store.meta(q["id"])
    q["hidden"], q["parent"] = True, m["id"]
    store.save_meta(q["id"], q)
    warn, names = [], []
    for f in files:
        warn += _add(q["id"], _safe_name(f.filename or "도면"), await f.read())
        names.append(f.filename)
    a = store.get_json(store.pdir(m["id"]) / "answers.bin", {})
    keep = {"symbols": {k: v for k, v in (a.get("symbols") or {}).items() if k.startswith(("name:", "blk:"))}, "levels": a.get("levels") or {}, "ceilings": a.get("ceilings") or {}}
    store.put_json(store.pdir(q["id"]) / "answers.bin", keep)
    store.update(m["id"], rev=q["id"], revName=", ".join(n for n in names if n)[:120])
    p = store.pdir(m["id"]) / "diff.bin"
    if p.exists():
        p.unlink()
    store.log(m["id"], "변경 도면 올리기", ", ".join(n for n in names if n), m["who"])
    if not store.meta(q["id"])["files"]:
        raise HTTPException(400, " / ".join(warn) or "읽을 수 있는 도면이 없습니다")
    enqueue(q["id"])
    return {"ok": True, "warnings": warn}


@app.get("/api/projects/{pid}/diff")
def diff(m=Depends(need("view"))):
    if not m.get("rev"):
        raise HTTPException(404, "변경 도면이 없습니다")
    r = store.meta(m["rev"])
    if r["status"] != "done":
        raise HTTPException(409, "변경 도면을 분석하는 중입니다")
    d = takeoff.compare(model_of(m["id"]), model_of(m["rev"]))
    store.put_json(store.pdir(m["id"]) / "diff.bin", d)
    return d


@app.get("/api/projects/{pid}/diff.xlsx")
def diffx(m=Depends(need("view"))):
    d = diff(m)
    M = model_of(m["id"])
    return _dl(export.diff_xlsx(m["name"], d, {f["id"]: f["name"] for f in M["floors"]}), f"{_safe_name(m['name'])}_설계변경증감표.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")


# ---------------------------------------------------------------- 공유·백업·이력
@app.post("/api/projects/{pid}/share")
def share(role: str = Body(...), download: bool = Body(False), m=Depends(need("owner"))):
    if role not in ("view", "edit"):
        raise HTTPException(400)
    t = secrets.token_urlsafe(18)
    q = store.meta(m["id"])
    q["shares"][hashlib.sha256(t.encode()).hexdigest()] = {"role": role, "download": bool(download), "t": time.time()}
    store.save_meta(m["id"], q)
    store.log(m["id"], "공유 링크 만들기", f"{'수정 가능' if role == 'edit' else '보기 전용'}{' · 원본 내려받기 허용' if download else ''}", m["who"])
    return {"token": f"{m['id']}.{t}"}


@app.delete("/api/projects/{pid}/share")
def unshare(m=Depends(need("owner"))):
    q = store.meta(m["id"])
    q["shares"], q["members"] = {}, {}
    store.save_meta(m["id"], q)
    store.log(m["id"], "공유 모두 끊기", "", m["who"])
    return {"ok": True}


@app.post("/api/join")
def join(token: str = Body(..., embed=True), sp: str = Depends(space)):
    try:
        pid, t = token.split(".", 1)
        m = store.meta(pid)
        s = m["shares"][hashlib.sha256(t.encode()).hexdigest()]
    except Exception:
        raise HTTPException(404, "공유 링크가 만료되었거나 잘못되었습니다")
    if store.role(m, sp) != "owner":
        m["members"][store.h(sp)] = {"role": s["role"], "download": s["download"], "t": time.time()}
        store.save_meta(pid, m)
        store.log(pid, "공유로 들어옴", s["role"], store.h(sp))
    return {"id": pid}


@app.get("/api/projects/{pid}/backup")
def backup(m=Depends(need("owner"))):
    store.log(m["id"], "백업", "", m["who"])
    return _dl(store.backup(m["id"]), f"{_safe_name(m['name'])}_백업.e3d", "application/zip")


@app.post("/api/restore")
async def restore(file: UploadFile = File(...), sp: str = Depends(space)):
    try:
        m = store.restore(await file.read(), sp)
    except Exception:
        raise HTTPException(400, "백업 파일을 읽지 못했습니다")
    if m["files"]:
        enqueue(m["id"])
    return pub(m)


@app.get("/api/projects/{pid}/history")
def hist(m=Depends(need("view"))):
    return store.history(m["id"])


# ---------------------------------------------------------------- 관리자 (저장 공간·현장 정리)
_fail: dict[str, list[float]] = {}


def _tok(exp: int) -> str:
    return f"{exp}." + hmac.new(store.KEY, f"admin:{exp}".encode(), hashlib.sha256).hexdigest()


def admin(x_admin: str | None = Header(None)):
    try:
        e = int((x_admin or "").split(".")[0])
        if e > time.time() and hmac.compare_digest(_tok(e), x_admin or ""):
            return True
    except ValueError:
        pass
    raise HTTPException(401, "관리자 로그인이 필요합니다")


@app.post("/api/admin/login")
def admin_login(request: Request, id: str = Body(...), pw: str = Body(...)):
    import bcrypt
    ip = (request.headers.get("x-forwarded-for") or (request.client.host if request.client else "")).split(",")[0]
    L = [t for t in _fail.get(ip, []) if time.time() - t < 600]
    if len(L) >= 8:
        raise HTTPException(429, "잠시 후 다시 시도해 주세요")
    hs = os.environ.get("ADMIN_PASSWORD_HASH", "")
    if hs and id == os.environ.get("ADMIN_ID", "admin") and bcrypt.checkpw(pw.encode()[:72], hs.encode()):
        _fail.pop(ip, None)
        return {"token": _tok(int(time.time()) + 12 * 3600)}
    _fail[ip] = L + [time.time()]
    raise HTTPException(401, "아이디 또는 비밀번호가 다릅니다")


@app.get("/api/admin/projects")
def admin_projects(_=Depends(admin)):
    out = []
    for d in (store.DATA / "projects").iterdir():
        try:
            m = store.meta(d.name)
            out.append({"id": m["id"], "name": m["name"], "created": m["created"], "updated": m["updated"], "status": m["status"], "files": len(m["files"]), "size": store.size(m["id"]), "summary": m.get("summary"), "hidden": m.get("hidden"), "error": m.get("error"), "members": len(m["members"])})
        except Exception:
            continue
    import shutil
    u = shutil.disk_usage(store.DATA)
    return {"projects": sorted(out, key=lambda m: -m["updated"]), "disk": {"total": u.total, "free": u.free}}


@app.delete("/api/admin/projects/{pid}")
def admin_delete(pid: str, _=Depends(admin)):
    store.delete(pid)
    return {"ok": True}


@app.get("/health")
def health():
    return {"ok": True}


# ---------------------------------------------------------------- 화면
@app.get("/{path:path}")
def web(path: str):
    p = (WEB / path).resolve()
    if path and p.is_file() and WEB.resolve() in p.parents:
        return FileResponse(p, headers={"Cache-Control": "public, max-age=31536000, immutable"} if "/assets/" in f"/{path}" else {"Cache-Control": "no-cache"})
    if path.startswith("api/"):
        raise HTTPException(404)
    i = WEB / "index.html"
    if i.exists():
        return FileResponse(i, headers={"Cache-Control": "no-cache"})
    return Response("화면 파일이 없습니다", 503)
