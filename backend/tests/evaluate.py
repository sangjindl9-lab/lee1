"""정확도 측정: 정답을 아는 시험 도면으로 인식률·누락률·오인식률·위치 오차·높이·회로를 잰다.
사용: python -m tests.evaluate A B C D   (samples/make_samples.py 로 시험 도면을 먼저 만든다)
시험 도면은 직접 만든 것이라, 실제 현장 도면의 성적을 보장하지 않는다.
"""
import collections
import glob
import json
import math
import sys
import tempfile
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "backend"))
from app.engine.cad import read_cad  # noqa: E402
from app.engine.model import analyze  # noqa: E402
from app.engine.pdf import read_pdf  # noqa: E402

O = ROOT / "samples" / "out"
SETS = {"A": ("블록으로 그린 DXF 1개", ["A_관리동_전체도면.dxf"], "A"), "B": ("블록을 모두 풀고 다른 기호를 쓴 DXF 12개", "B/*.dxf", "B"), "C": ("벡터 PDF", ["C_관리동_벡터.pdf"], "A"), "D": ("기울고 잡음 있는 스캔 PDF", ["D_관리동_스캔.pdf"], "A"), "E": ("범례가 없고 글자 코드가 깨진 PDF (KS 기호)", ["E_관리동_범례없음_글자깨짐.pdf"], "E")}


HGT = {"switch": 1200, "outlet": 300, "panel": 1800, "data_outlet": 300, "tel_outlet": 300, "terminal": 1500, "cctv_bullet": 3000, "card_reader": 1200, "em_bell": 1200, "led_panel": 2700, "led_bar": 2700, "downlight": 2700, "sensor_light": 2700, "ap": 2700, "speaker_ceiling": 2700, "cctv_dome": 2700}   # 시험 도면 범례·일반사항에 적힌 높이
WC = (12600, 19000, 8100)                                                          # 화장실 두 칸: 일반사항에 천장고 2,500 으로 적혀 있다


def run(k):
    name, files, tr = SETS[k]
    files = sorted(glob.glob(str(O / files))) if isinstance(files, str) else [O / f for f in files]
    t = time.time()
    raws = []
    with tempfile.TemporaryDirectory() as w:
        for i, f in enumerate(files):
            f = Path(f)
            L = read_pdf(f, Path(w)) if f.suffix == ".pdf" else read_cad(f, Path(w))
            if f.suffix != ".pdf":
                L = L[:1]
            raws += [(f"f{i}", f.name, r) for r in L]
        M, _ = analyze(raws, {}, lambda *a: None)
    T = json.loads((O / f"truth_{tr}.json").read_text("utf-8"))
    n = collections.Counter()
    err, wall, miss, fp = [], [], collections.Counter(), collections.Counter()
    for fl in M["floors"]:
        gx, gy = fl["grid"]["x"].get("X1"), fl["grid"]["y"].get("Y1")
        D = [d for d in M["devices"] if d["floor"] == fl["id"]]
        G = [g for g in T if g["floor"] == fl["id"]]
        # 같은 분전반이 여러 도면에 그려진 정답은 하나로 센다
        U = []
        for g in G:
            if not any(u["type"] == g["type"] and math.dist((u["cx"], u["cy"]), (g["cx"], g["cy"])) < 200 for u in U):
                U.append(g)
        if gx is None or gy is None:                                  # 축선을 못 읽은 스캔: 건물 외곽 기준
            P0 = [p for o in fl["outline"] for p in o]                  # 외곽선에는 기둥이 튀어나와 있어 가운데를 맞춘다 (건물 중심 = 13,200 / 6,900)
            gx, gy = ((min(p[0] for p in P0) + max(p[0] for p in P0)) / 2 - 13200, (min(p[1] for p in P0) + max(p[1] for p in P0)) / 2 - 6900) if P0 else (0, 0)
        P = sorted((math.dist((d["sx"] - gx, d["sy"] - gy), (g["cx"], g["cy"])), i, j) for i, d in enumerate(D) for j, g in enumerate(U) if d["type"] == g["type"])
        ud, ug = set(), {}
        for e, i, j in P:
            if e > 400 or i in ud or j in ug:
                continue
            ud.add(i)
            ug[j] = i
            err.append(e)
        n["정답"] += len(U)
        n["찾음"] += len(D)
        n["맞음"] += len(ug)
        for j, i in ug.items():
            d, g = D[i], U[j]
            n["구수"] += (g["p"].get("gang", 1) == d["p"].get("gang", 1))
            hz = 800 if g["p"].get("wp") else HGT.get(g["type"])
            if hz == 2700 and WC[0] < g["cx"] < WC[1] and g["cy"] > WC[2]:
                hz = 2500
            if hz in (2700, 2500) and k == "B":                        # B 도면에는 천장고가 적혀 있지 않다 → 채점하지 않고 '가정'으로 표시되는지만 본다
                n["가정표시"] += not d["zSure"]
                n["가정대상"] += 1
                hz = None
            if hz:
                n["높이대상"] += 1
                n["높이맞음"] += abs(hz - d["z"]) < 6
            if g.get("x") is not None:
                wall.append(math.dist((d["x"] - gx, d["y"] - gy), (g["x"], g["y"])))
            if g.get("circ"):
                n["회로대상"] += 1
                cs = [c for c in M["circuits"] if d["id"] in c["devices"]]
                n["회로맞음"] += any(c["circ"] == g["circ"] or (c["panel"] == g["panel"] and g["circ"] == "U1") for c in cs)      # 통신은 도면에 단자함 이름만 적혀 있다
        for j, g in enumerate(U):
            if j not in ug:
                miss[g["type"]] += 1
        for i, d in enumerate(D):
            if i not in ud:
                fp[d["type"]] += 1
    pc = lambda a, b: round(100 * a / b, 1) if b else None  # noqa: E731
    err.sort()
    return {"도면": name, "층": len(M["floors"]), "정답 기구": n["정답"], "인식률%": pc(n["맞음"], n["정답"]), "누락률%": pc(n["정답"] - n["맞음"], n["정답"]), "오인식률%": pc(n["찾음"] - n["맞음"], n["찾음"]), "구수 일치%": pc(n["구수"], n["맞음"]),
            "기호 위치 오차 mm(중앙값/최대)": [round(err[len(err) // 2], 1), round(err[-1], 1)] if err else None, "설치면 오차 mm(평균)": round(sum(wall) / len(wall), 1) if wall else None, "높이 일치%": pc(n["높이맞음"], n["높이대상"]), **({"높이 없는 기구를 '가정'으로 표시한 비율%": pc(n["가정표시"], n["가정대상"])} if n["가정대상"] else {}), "회로 연결 일치%": pc(n["회로맞음"], n["회로대상"]),
            "걸린 시간 초": round(time.time() - t, 1), "누락": dict(miss), "오인식": dict(fp)}


if __name__ == "__main__":
    R = {k: run(k) for k in (sys.argv[1:] or list("ABC"))}
    print(json.dumps(R, ensure_ascii=False, indent=1))
