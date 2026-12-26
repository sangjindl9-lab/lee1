"""저장소: 파일과 분석 결과를 암호화(AES-256-GCM)해서 현장별 폴더에 보관한다. 외부 DB 없이 동작(오프라인 설치 가능)."""
from __future__ import annotations

import gzip
import hashlib
import io
import json
import os
import secrets
import shutil
import threading
import time
import zipfile
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

DATA = Path(os.environ.get("DATA_DIR") or (Path.home() / ".elec3d"))
DATA.mkdir(parents=True, exist_ok=True)
(DATA / "projects").mkdir(exist_ok=True)
MAGIC = b"E3D1"
_lock = threading.RLock()


def _key() -> bytes:
    k = os.environ.get("DATA_KEY")
    if k:
        return hashlib.sha256(k.encode()).digest()
    p = DATA / "secret.key"
    if not p.exists():
        p.write_bytes(secrets.token_bytes(32))
        try:
            p.chmod(0o600)
        except OSError:
            pass
    return p.read_bytes()


KEY = _key()


def put(path: Path, data: bytes):
    n = secrets.token_bytes(12)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + f".{secrets.token_hex(3)}.tmp")
    tmp.write_bytes(MAGIC + n + AESGCM(KEY).encrypt(n, data, None))
    os.replace(tmp, path)


def get(path: Path) -> bytes:
    b = path.read_bytes()
    if b[:4] != MAGIC:
        raise ValueError("저장 파일 형식이 다릅니다")
    return AESGCM(KEY).decrypt(b[4:16], b[16:], None)


def put_json(path: Path, obj):
    put(path, gzip.compress(json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode(), 5))


def get_json(path: Path, default=None):
    if not path.exists():
        return default
    return json.loads(gzip.decompress(get(path)))


def h(space: str) -> str:
    return hashlib.sha256(("space:" + space).encode()).hexdigest()[:32]


def pdir(pid: str) -> Path:
    if not pid.isalnum() or len(pid) > 40:
        raise KeyError(pid)
    return DATA / "projects" / pid


def meta(pid: str) -> dict:
    p = pdir(pid) / "meta.json"
    if not p.exists():
        raise KeyError(pid)
    with _lock:
        return json.loads(p.read_text("utf-8"))


def save_meta(pid: str, m: dict):
    p = pdir(pid) / "meta.json"
    with _lock:
        t = p.with_suffix(".tmp")
        t.write_text(json.dumps(m, ensure_ascii=False), "utf-8")
        os.replace(t, p)


def update(pid: str, **kw) -> dict:
    with _lock:
        m = meta(pid)
        m.update(kw)
        save_meta(pid, m)
        return m


def create(name: str, space: str, example=False) -> dict:
    pid = secrets.token_hex(8)
    (pdir(pid) / "files").mkdir(parents=True)
    m = {"id": pid, "name": name[:80], "owner": h(space), "members": {}, "shares": {}, "created": time.time(), "updated": time.time(), "files": [], "status": "empty", "example": example, "hidden": False}
    save_meta(pid, m)
    log(pid, "현장 만들기", name)
    return m


def listing(space: str) -> list[dict]:
    k = h(space)
    out = []
    for d in (DATA / "projects").iterdir():
        try:
            m = meta(d.name)
        except Exception:
            continue
        if m.get("hidden"):
            continue
        if m["owner"] == k or k in m["members"]:
            out.append(m)
    return sorted(out, key=lambda m: -m["updated"])


def role(m: dict, space: str) -> str | None:
    k = h(space or "")
    if m["owner"] == k:
        return "owner"
    q = m["members"].get(k)
    return q["role"] if q else None


def log(pid: str, what: str, detail: str = "", who: str = ""):
    p = pdir(pid) / "history.jsonl"
    with _lock, open(p, "a", encoding="utf-8") as f:
        f.write(json.dumps({"t": time.time(), "what": what, "detail": str(detail)[:200], "who": who[:8]}, ensure_ascii=False) + "\n")


def history(pid: str, n=200):
    p = pdir(pid) / "history.jsonl"
    if not p.exists():
        return []
    return [json.loads(x) for x in p.read_text("utf-8").splitlines()[-n:]][::-1]


def delete(pid: str):
    m = meta(pid)
    if m.get("rev"):
        try:
            shutil.rmtree(pdir(m["rev"]))
        except Exception:
            pass
    shutil.rmtree(pdir(pid))


def size(pid: str) -> int:
    return sum(f.stat().st_size for f in pdir(pid).rglob("*") if f.is_file())


def backup(pid: str) -> bytes:
    """현장 전체를 다른 PC에서도 열 수 있는 zip 으로 (원본 도면 + 사용자가 고친 내용)"""
    m = meta(pid)
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("project.json", json.dumps({"name": m["name"], "files": m["files"], "version": 1}, ensure_ascii=False))
        for f in m["files"]:
            z.writestr(f"files/{f['id']}", get(pdir(pid) / "files" / f["id"]))
        z.writestr("answers.json", json.dumps(get_json(pdir(pid) / "answers.bin", {}), ensure_ascii=False))
        z.writestr("edits.json", json.dumps(get_json(pdir(pid) / "edits.bin", []), ensure_ascii=False))
        z.writestr("history.json", json.dumps(history(pid, 5000), ensure_ascii=False))
    return b.getvalue()


def restore(data: bytes, space: str) -> dict:
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        info = json.loads(z.read("project.json"))
        m = create(info["name"] + " (복원)", space)
        d = pdir(m["id"])
        files = []
        for f in info["files"]:
            fid = "".join(c for c in str(f["id"]) if c.isalnum())[:20]
            put(d / "files" / fid, z.read(f"files/{f['id']}"))
            files.append({"id": fid, "name": str(f["name"])[:200], "size": int(f["size"])})
        put_json(d / "answers.bin", json.loads(z.read("answers.json")))
        put_json(d / "edits.bin", json.loads(z.read("edits.json")))
        return update(m["id"], files=files, status="uploaded")
