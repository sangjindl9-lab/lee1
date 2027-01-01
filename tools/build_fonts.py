"""가변 글꼴(Variable Font)에서 게임에 넣을 고정 굵기 글꼴을 만든다.
사용: python3 tools/build_fonts.py <원본 폴더> (원본은 google/fonts 저장소의 OFL 글꼴)
"""
import sys, os
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

SRC = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), "..", "Assets", "Localization", "Fonts", "Resources", "Fonts")
JOBS = [
    ("NotoSans-VF.ttf", {"wght": 500, "wdth": 100}, "NotoSans-Medium.ttf"),
    ("NotoSans-VF.ttf", {"wght": 700, "wdth": 100}, "NotoSans-Bold.ttf"),
    ("NotoSansArabic-VF.ttf", {"wght": 500, "wdth": 100}, "NotoSansArabic-Medium.ttf"),
    ("NotoSansDevanagari-VF.ttf", {"wght": 500, "wdth": 100}, "NotoSansDevanagari-Medium.ttf"),
    ("NotoSansThai-VF.ttf", {"wght": 500, "wdth": 100}, "NotoSansThai-Medium.ttf"),
    ("NotoSansKR-VF.ttf", {"wght": 500}, "NotoSansKR-Medium.ttf"),
    ("NotoSansJP-VF.ttf", {"wght": 500}, "NotoSansJP-Medium.ttf"),
    ("NotoSansSC-VF.ttf", {"wght": 500}, "NotoSansSC-Medium.ttf"),
    ("NotoSansTC-VF.ttf", {"wght": 500}, "NotoSansTC-Medium.ttf"),
]
for src, axes, out in JOBS:
    font = TTFont(os.path.join(SRC, src))
    inst = instancer.instantiateVariableFont(font, axes)
    path = os.path.join(OUT, out)
    inst.save(path)
    print(out, os.path.getsize(path), "glyphs", inst["maxp"].numGlyphs)
