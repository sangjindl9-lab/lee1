"""외부 참조 도면을 함께 올리면 한 장으로 합쳐지는지"""
from pathlib import Path

import ezdxf

from app.engine.cad import read_cad


def test_bind(tmp_path: Path):
    a = ezdxf.new("R2010")
    a.layers.add("WALL", color=5)
    a.modelspace().add_line((0, 0), (6000, 0), dxfattribs={"layer": "WALL"})
    a.modelspace().add_line((0, 0), (0, 4000), dxfattribs={"layer": "WALL"})
    a.saveas(tmp_path / "A-101.dxf")
    b = ezdxf.new("R2010")
    b.modelspace().add_circle((3000, 2000), 150)
    b.add_xref_def("..\\건축\\A-101.dwg", "A-101")
    b.modelspace().add_blockref("A-101", (1000, 500))
    b.saveas(tmp_path / "E-101.dxf")
    r = read_cad(tmp_path / "E-101.dxf", tmp_path)[0]
    assert r.xrefs == ["A-101"] and len(r.prims) == 1
    r = read_cad(tmp_path / "E-101.dxf", tmp_path, {"a-101": tmp_path / "A-101.dxf"})[0]
    assert r.embedded == ["a-101"] and not r.xrefs
    xs = sorted(round(float(p.pts[:, 0].max())) for p in r.prims if p.k == "l")
    assert xs == [1000, 7000]
