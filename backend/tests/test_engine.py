"""엔진 단위 시험: 사용자 답(도면 종류), 방별 천장고, 나뉜 문장 잇기"""
import pathlib
import sys
import tempfile

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
from app.engine.cad import read_cad  # noqa: E402
from app.engine.model import analyze  # noqa: E402
from app.engine.pdf import read_pdf  # noqa: E402

OUT = pathlib.Path(__file__).resolve().parents[2] / "samples/out"


def load(n):
    p = OUT / n
    w = pathlib.Path(tempfile.mkdtemp())
    return [("f0", p.name, r) for r in (read_pdf(p, w) if p.suffix == ".pdf" else read_cad(p, w)[:1])]


def test_type_answer():
    M, _ = analyze(load("A_관리동_전체도면.dxf"), {}, lambda *a: None)
    s = next(s for s in M["sheets"] if s["type"] == "전등평면도")
    for v in ("전열평면도", {"type": "전열평면도", "disc": "전기"}):                 # 화면은 글자만, 예전 저장본은 묶음으로 보낸다
        M2, _ = analyze(load("A_관리동_전체도면.dxf"), {"types": {s["id"]: v}}, lambda *a: None)
        t = next(q for q in M2["sheets"] if q["id"] == s["id"])
        assert t["type"] == "전열평면도" and t["disc"] == "전기"


def test_room_ceiling_and_split_text():
    for n in ("A_관리동_전체도면.dxf", "C_관리동_벡터.pdf"):
        M, _ = analyze(load(n), {}, lambda *a: None)
        assert all(f["ceil"] == 2700 and f["ceilSure"] for f in M["floors"])
        wc = [d for d in M["devices"] if d["type"] == "downlight" and "화장실" in (d["roomName"] or "")]
        assert wc and all(d["z"] == 2500 for d in wc)
        assert not any(d["z"] == 2500 for d in M["devices"] if d["type"] == "downlight" and "화장실" not in (d["roomName"] or ""))


def test_no_invention():
    """벽만 있는 도면에서 기구·회로·물량을 지어내지 않는다"""
    import ezdxf
    d = ezdxf.new("R2010")
    d.header["$INSUNITS"] = 4
    m = d.modelspace()
    for a, b in (((0, 0), (8000, 0)), ((8000, 0), (8000, 6000)), ((8000, 6000), (0, 6000)), ((0, 6000), (0, 0)), ((200, 200), (7800, 200)), ((7800, 200), (7800, 5800)), ((7800, 5800), (200, 5800)), ((200, 5800), (200, 200))):
        m.add_line(a, b, dxfattribs={"layer": "WALL"})
    m.add_text("1층 평면도", dxfattribs={"height": 300}).set_placement((2500, -1500))
    p = pathlib.Path(tempfile.mkdtemp()) / "빈건물.dxf"
    d.saveas(p)
    M, _ = analyze([("f0", p.name, r) for r in read_cad(p, p.parent)[:1]], {}, lambda *a: None)
    assert M["devices"] == [] and M["circuits"] == [] and M["routes"] == []
    from app.engine.takeoff import quantities
    assert quantities(M) == []
