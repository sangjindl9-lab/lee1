"""Windows 설치형 실행 파일: 내 컴퓨터 안에서만 서버를 켜고 창 하나로 보여 준다(인터넷 없이 동작)."""
import os
import socket
import sys
import threading
import time
import urllib.request
from pathlib import Path

HERE = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent.parent))
T = HERE / "tools"
os.environ["DESKTOP"] = "1"
os.environ.setdefault("DATA_DIR", str(Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "전기통신도면도우미"))
os.environ.setdefault("WEB_DIR", str(HERE / "web"))
os.environ.setdefault("EXAMPLE_DIR", str(HERE / "example"))
if T.exists():
    os.environ["PATH"] = f"{T / 'libredwg'}{os.pathsep}{T / 'tesseract'}{os.pathsep}{os.environ.get('PATH', '')}"
    os.environ["DWG2DXF"], os.environ["DWGREAD"] = str(T / "libredwg" / "dwg2dxf.exe"), str(T / "libredwg" / "dwgread.exe")
    os.environ["TESSDATA_PREFIX"] = str(T / "tesseract" / "tessdata")
if not getattr(sys, "frozen", False):
    sys.path.insert(0, str(HERE / "backend"))
if sys.stdout is None:                                   # 콘솔 없는 실행 파일
    Path(os.environ["DATA_DIR"]).mkdir(parents=True, exist_ok=True)
    sys.stdout = sys.stderr = open(Path(os.environ["DATA_DIR"]) / "실행기록.txt", "a", encoding="utf-8", buffering=1)


def port():
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    n = s.getsockname()[1]
    s.close()
    return n


def serve(p):
    import uvicorn
    from app.main import app
    uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=p, log_config=None, access_log=False)).run()


def ready(p, sec=60):
    t = time.time()
    while time.time() - t < sec:
        try:
            if urllib.request.urlopen(f"http://127.0.0.1:{p}/health", timeout=2).status == 200:
                return True
        except Exception:
            time.sleep(0.2)
    return False


def selftest(p):
    """설치 파일을 만들 때 실제 도면 분석까지 되는지 확인한다"""
    import json
    H = {"X-Space": "selftest-selftest-0001"}

    def call(path, data=None, method=None):
        r = urllib.request.Request(f"http://127.0.0.1:{p}/api{path}", data=data, method=method, headers=H)
        return json.loads(urllib.request.urlopen(r, timeout=60).read())
    info = call("/info")
    pid = call("/example", b"", "POST")["id"]
    for _ in range(240):
        m = call(f"/projects/{pid}")
        if m["status"] in ("done", "failed"):
            break
        time.sleep(1)
    out = {"info": {k: info[k] for k in ("dwg", "ocr", "desktop")}, "status": m["status"], "summary": m.get("summary"), "error": m.get("error"), "web": urllib.request.urlopen(f"http://127.0.0.1:{p}/").status}
    Path(os.environ.get("SELFTEST_OUT", "selftest.json")).write_text(json.dumps(out, ensure_ascii=False, indent=1), "utf-8")
    return m["status"] == "done" and info["dwg"] and info["ocr"]


def main():
    if len(sys.argv) > 2 and sys.argv[1] == "--worker":
        from app.worker import main as run
        return run(sys.argv[2])
    p = port()
    threading.Thread(target=serve, args=(p,), daemon=True).start()
    if not ready(p):
        return 1
    if "--selftest" in sys.argv:
        ok = selftest(p)
        os._exit(0 if ok else 1)
    import webview
    webview.settings["ALLOW_DOWNLOADS"] = True
    webview.create_window("전기통신도면 도우미", f"http://127.0.0.1:{p}/", width=1440, height=900, min_size=(900, 600))
    webview.start(private_mode=False, storage_path=str(Path(os.environ["DATA_DIR"]) / "화면저장"))
    os._exit(0)


if __name__ == "__main__":
    import multiprocessing
    multiprocessing.freeze_support()
    sys.exit(main() or 0)
