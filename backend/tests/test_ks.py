"""범례 없는 도면: KS 기호, 깨진 글자, 옥외 도면, 눌러서 가르친 기호"""
import json
import math
import pathlib
import sys
import tempfile
from collections import Counter

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import pytest  # noqa: E402
from app.engine import command  # noqa: E402
from app.engine.model import analyze  # noqa: E402
from app.engine.pdf import read_pdf  # noqa: E402
from app.engine.sheets import OUT as OUTDOOR, is_outdoor  # noqa: E402
from app.worker import apply_edits  # noqa: E402

pytestmark = pytest.mark.skipif(not (pathlib.Path(__file__).resolve().parents[2] / "samples/out/truth_F.json").exists(), reason="samples/make_ks.py 로 시험 도면을 먼저 만드세요")
OUT = pathlib.Path(__file__).resolve().parents[2] / "samples/out"
_C = {}


def model(n, ans=None):
    k = n + json.dumps(ans or {})
    if k not in _C:
        p = OUT / n
        M, _ = analyze([("f0", p.name, r) for r in read_pdf(p, pathlib.Path(tempfile.mkdtemp()))], ans or {}, lambda *a: None)
        _C[k] = json.dumps(M, default=float)
    return apply_edits(json.loads(_C[k]), [])


E, F = "E_관리동_범례없음_글자깨짐.pdf", "F_옥외배치도_낯선기호.pdf"


def test_broken_font_and_ks_symbols():
    M = model(E)
    assert [s["title"] for s in M["sheets"]][:3] == ["지상1층 평면도", "지상1층 전등설비 평면도", "지상1층 전열설비 평면도"]
    assert [f["id"] for f in M["floors"]] == [1, 2]
    assert {"사무실-1", "방재실", "화장실(여)"} <= {r["name"] for r in M["floors"][0]["rooms"]}
    n = Counter(d["type"] for d in M["devices"])
    assert n["outlet"] == 52 and n["switch"] == 23 and n["panel"] == 2 and n["smoke"] + n["heat"] == 20
    o = [d for d in M["devices"] if d["type"] == "outlet"]
    assert all(d["mount"] == "wall" and d["n"] and d["sure"] for d in o)
    assert Counter(d["p"]["gang"] for d in o) == {2: 42, 1: 10} and sum(1 for d in o if d["p"].get("wp")) == 4
    assert all(not d["zSure"] for d in o)                                    # 높이 표기가 없으면 '가정'


def test_outdoor():
    assert is_outdoor("옥외통신 배치도") and is_outdoor("건물 배치도") and not is_outdoor("장비 배치도") and not is_outdoor("옥외등 상세도")
    M = model(F)
    s = next(s for s in M["sheets"] if "옥외" in s["title"])
    assert s["floors"] == [OUTDOOR] and s["scale"] == 450
    assert not any(q["kind"] in ("floor", "scale") for q in M["questions"])
    f = M["floors"][-1]
    assert f["name"] == "옥외" and f["out"] and not f["walls"]
    assert Counter(d["type"] for d in M["devices"] if d["floor"] == OUTDOOR) == {"manhole": 4}


def test_teach_symbol():
    P = json.loads((OUT / "truth_F.json").read_text())
    M = model(F)
    f1 = M["floors"][0]
    r = command.run(M, "이 동그라미는 환풍기야", {"tap": {"floor": 1, "x": P[1][0], "y": P[1][1]}, "sheet": f1["base"], "floor": 1})
    assert r["changed"] and not r["edits"]
    M2 = model(F, r["answers"])
    D = [d for d in M2["devices"] if d["type"] == "fan"]
    assert len(D) == 4 and all(min(math.dist((d["sx"], d["sy"]), p) for p in P) < 60 for d in D)


def ops(r):
    return Counter(e["op"] for e in r["edits"])


def test_commands():
    M = model(E)
    o = next(d for d in M["devices"] if d["type"] == "outlet")
    lt = next(d for d in M["devices"] if d["type"] == "led_panel")
    sel = {"sel": o["id"], "floor": 1, "sheet": "f0_2"}
    R = lambda q, c=None: command.run(M, q, c or {})  # noqa: E731
    r = R("1층 콘센트 높이 300으로")
    assert ops(r) == {"height": 31} and all(e["z"] == 300 for e in r["edits"])
    r = R("1층 콘센트 높이 500으로 하고 2층은 30센치로 해줘")
    assert Counter(e["z"] for e in r["edits"]) == {500: 31, 300: 21}
    assert ops(R("콘센트 높이 300", sel)) == {"height": 1}                    # 고른 기구가 있으면 그것만
    assert ops(R("전부: 콘센트 높이 300", sel)) == {"height": 52}
    r = R("하단에 표시되어 있는 거 그거 콘센트 아니야", {"sel": lt["id"], "floor": 1})
    assert ops(r)["type"] >= 1 and r["edits"][0]["type"] == "outlet"
    r = R("이건 콘센트가 아니야", sel)
    assert not r["edits"] and "어떤 기구인지" in r["text"]
    assert ops(R("1층 콘센트 2구로 바꿔줘")) == {"param": 31}
    r = R("1층 다운라이트 전부 센서등으로 바꿔")
    assert ops(r) == {"type": 17} and r["edits"][0]["type"] == "sensor_light"
    assert R("이 도면은 옥외 배치도야", sel)["answers"] == {"floors": {"f0_2": [99]}}
    assert R("1층 도면은 1층이 아니라 지하1층이야")["answers"]["floors"]["f0_0"] == [-1]
    assert R("천장고를 1층 2.4 2층 2.6으로")["answers"] == {"ceilings": {"1": 2400, "2": 2600}}
    assert ops(R("콘센트 전부 지우지 마")) == {}
    assert not R("전부 콘센트로 바꿔")["edits"]                              # 무엇을 바꿀지 모르면 되묻는다
    assert R("되돌려줘")["undo"]
    assert R("1층 콘센트 몇 개야?") is None
    r = R("1층 사무실-1에 콘센트 2개 추가")
    M2 = apply_edits(model(E), [{"op": "batch", "edits": [{**e, "id": f"u{i}"} for i, e in enumerate(r["edits"])]}])
    D = [d for d in M2["devices"] if d.get("user")]
    assert len(D) == 2 and all(d["n"] and d["roomName"] == "사무실-1" and d["dims"] for d in D)
    r = R("왼쪽 벽에서 1미터로 맞춰줘", sel)
    M2 = apply_edits(model(E), [{"op": "batch", "edits": r["edits"]}])
    assert abs(next(d for d in M2["devices"] if d["id"] == o["id"])["dims"]["left"]["mm"] - 1000) < 3
