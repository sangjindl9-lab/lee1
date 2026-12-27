import io, os, sys, time, json, pathlib, tempfile
os.environ.setdefault("DATA_DIR", tempfile.mkdtemp())
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from fastapi.testclient import TestClient
from app.main import app
H = {"X-Space": "test-space-0123456789"}
H2 = {"X-Space": "other-space-0123456789"}
ROOT = pathlib.Path(__file__).resolve().parents[2]
def wait(c, pid, h=H):
    for _ in range(300):
        r = c.get(f"/api/projects/{pid}", headers=h).json()
        if r["status"] in ("done", "failed"): return r
        time.sleep(0.2)
    raise AssertionError("timeout")
def test_flow():
    with TestClient(app) as c:
        assert c.get("/api/projects").status_code == 401
        p = c.post("/api/projects", json={"name": "시험 현장"}, headers=H).json()
        pid = p["id"]
        f = ROOT / "samples/out/A_관리동_전체도면.dxf"
        r = c.post(f"/api/projects/{pid}/files", files=[("files", ("전체.dxf", f.read_bytes()))], headers=H).json()
        assert len(r["files"]) == 1 and not r["warnings"]
        r = c.post(f"/api/projects/{pid}/files", files=[("files", ("전체2.dxf", f.read_bytes())), ("files", ("x.txt", b"hi")), ("files", ("가짜.dwg", b"hello"))], headers=H).json()
        assert len(r["files"]) == 1 and len(r["warnings"]) == 3
        assert c.get(f"/api/projects/{pid}", headers=H2).status_code == 404          # 다른 사람은 볼 수 없다
        c.post(f"/api/projects/{pid}/analyze", headers=H)
        r = wait(c, pid); assert r["status"] == "done", r
        M = c.get(f"/api/projects/{pid}/model", headers=H).json()
        assert len(M["devices"]) == 217 and len(M["floors"]) == 2
        b = c.get(f"/api/projects/{pid}/sheets/{M['sheets'][6]['id']}.bin", headers=H); assert b.status_code == 200 and len(b.content) > 5000
        # 저장 파일은 암호문
        from app import store
        raw = next((store.pdir(pid) / "files").iterdir()).read_bytes(); assert b"SECTION" not in raw
        sw = next(d for d in M["devices"] if d["type"] == "switch")
        M2 = c.post(f"/api/projects/{pid}/edits", json={"edit": {"op": "height", "sig": sw["sig"], "z": 1100}}, headers=H).json()
        assert next(d for d in M2["devices"] if d["id"] == sw["id"])["z"] == 1100
        M2 = c.post(f"/api/projects/{pid}/edits", json={"undo": True}, headers=H).json()
        assert next(d for d in M2["devices"] if d["id"] == sw["id"])["z"] == 1200
        q = c.get(f"/api/projects/{pid}/quantities", headers=H).json(); assert sum(r["direct"] for r in q if r["cat"] == "콘센트") == 52
        assert c.get(f"/api/projects/{pid}/checks", headers=H).status_code == 200
        a = c.post(f"/api/projects/{pid}/ask", json={"q": "1층 콘센트 몇 개야?"}, headers=H).json(); assert "31개" in a["text"]
        x = c.get(f"/api/projects/{pid}/export.xlsx", headers=H); assert x.content[:2] == b"PK"; open("/tmp/out.xlsx", "wb").write(x.content)
        x = c.post(f"/api/projects/{pid}/export.pdf", json={}, headers=H); assert x.content[:4] == b"%PDF"; open("/tmp/out.pdf", "wb").write(x.content)
        # 설계변경
        g = ROOT / "samples/out/R_관리동_설계변경.dxf"
        c.post(f"/api/projects/{pid}/revision", files=[("files", ("변경.dxf", g.read_bytes()))], headers=H)
        for _ in range(200):
            r = c.get(f"/api/projects/{pid}", headers=H).json()
            if r["revStatus"] in ("done", "failed"): break
            time.sleep(0.2)
        d = c.get(f"/api/projects/{pid}/diff", headers=H).json()
        k = {}
        for z in d["changes"]: k[z["kind"]] = k.get(z["kind"], 0) + 1
        assert k["추가"] == 1 and k["삭제"] == 1 and k["이동"] == 1 and k["규격 변경"] == 1
        assert c.get(f"/api/projects/{pid}/diff.xlsx", headers=H).content[:2] == b"PK"
        # 공유: 보기 전용은 수정·원본 내려받기 불가
        t = c.post(f"/api/projects/{pid}/share", json={"role": "view", "download": False}, headers=H).json()["token"]
        c.post("/api/join", json={"token": t}, headers=H2)
        assert c.get(f"/api/projects/{pid}/model", headers=H2).status_code == 200
        assert c.post(f"/api/projects/{pid}/edits", json={"undo": True}, headers=H2).status_code == 403
        assert c.get(f"/api/projects/{pid}/files/{r['files'][0]['id']}", headers=H2).status_code == 403
        # 백업·복원
        bk = c.get(f"/api/projects/{pid}/backup", headers=H).content
        n = c.post("/api/restore", files={"file": ("b.e3d", bk)}, headers=H).json(); r = wait(c, n["id"]); assert r["status"] == "done"
        assert c.post("/api/admin/login", json={"id": "admin", "pw": "x"}).status_code == 401
        assert c.delete(f"/api/projects/{pid}", headers=H).json()["ok"]
def test_command():
    with TestClient(app) as c:
        pid = c.post("/api/projects", json={"name": "말로 고치기"}, headers=H).json()["id"]
        f = ROOT / "samples/out/E_관리동_범례없음_글자깨짐.pdf"
        c.post(f"/api/projects/{pid}/files", files=[("files", ("전기.pdf", f.read_bytes()))], headers=H)
        c.post(f"/api/projects/{pid}/analyze", headers=H); assert wait(c, pid)["status"] == "done"
        say = lambda q, **k: c.post(f"/api/projects/{pid}/command", json={"q": q, **k}, headers=H).json()
        r = say("1층 콘센트 높이 45cm로"); assert r["changed"] and len(r["devices"]) == 31
        assert {d["z"] for d in r["model"]["devices"] if d["type"] == "outlet" and d["floor"] == 1} == {450.0}
        r = say("되돌려줘"); assert {d["z"] for d in r["model"]["devices"] if d["type"] == "outlet"} == {300.0}
        r = say("1층 천장고 3m로"); assert r["reanalyze"]; wait(c, pid)
        assert c.get(f"/api/projects/{pid}/model", headers=H).json()["floors"][0]["ceil"] == 3000
        r = say("되돌려줘"); assert r["reanalyze"]; wait(c, pid)
        assert c.get(f"/api/projects/{pid}/model", headers=H).json()["floors"][0]["ceil"] == 2700
        assert "31개" in say("1층 콘센트 몇 개야?")["text"]
        assert "이렇게 적어 보세요" in say("오늘 날씨 좋다")["text"]
        from app import store                                       # 예전 엔진으로 읽은 현장은 열 때 다시 읽는다
        store.update(pid, engine=1)
        assert c.get(f"/api/projects/{pid}", headers=H).json()["status"] == "queued"; assert wait(c, pid)["status"] == "done"
        assert c.get(f"/api/projects/{pid}", headers=H).json()["status"] == "done"
        t = c.post(f"/api/projects/{pid}/share", json={"role": "view", "download": False}, headers=H).json()["token"]
        c.post("/api/join", json={"token": t}, headers=H2)
        r = c.post(f"/api/projects/{pid}/command", json={"q": "콘센트 다 지워"}, headers=H2).json(); assert not r["changed"] and "보기 전용" in r["text"]
