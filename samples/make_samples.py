"""시험·예제용 도면 생성기.

같은 건물을 '서로 다른 설계사무소가 그린 것처럼' 세 가지 작도 방식으로 만들고, 정답(기구 종류·좌표·회로)을 따로 저장한다.
엔진은 정답 파일을 절대 읽지 않는다. 기호 모양은 사용자가 제공했던 실제 전기·통신 심볼 도면에서 가져왔다.
  A: 한 파일에 모든 도면 배치, 블록 사용, 한글 레이어, 표 형식 범례
  B: 도면별 개별 DXF, 블록 분해(EXPLODE), 영문/의미 없는 레이어, 다른 기호 체계, 기준점 제각각
  C: A 를 벡터 PDF 로 출력 / D: C 를 기울여 스캔한 이미지 PDF
"""
from __future__ import annotations

import json
import math
import random
import sys
from pathlib import Path

import ezdxf
from ezdxf.enums import TextEntityAlignment as TA
from shapely.geometry import LineString, Polygon, box
from shapely.ops import unary_union

HERE = Path(__file__).resolve().parent
LIB = {}
for f in ("symbol_library.json", "symbol_library_learned.json"):
    d = json.load(open(HERE.parent / "backend/app/data" / f, encoding="utf-8"))
    for e in (d["symbols"] if isinstance(d, dict) else d):
        LIB.setdefault(e["name"], e)

X = [0, 6600, 13200, 19800, 26400]
Y = [0, 5700, 8100, 13800]
EXT, INT = 200, 150

# ---------------------------------------------------------------- 건물 정의 (벽 중심선, 개구부)
def building(floor):
    W = [(0, 0, 26400, 0, EXT), (0, 13800, 26400, 13800, EXT), (0, 0, 0, 13800, EXT), (26400, 0, 26400, 13800, EXT)]
    O, R = [], []
    d = lambda x, y, ang, w, side, sw, k="door": O.append((k, x, y, ang, w, side, sw))  # noqa: E731
    if floor == 1:
        W += [(0, 5700, 11000, 5700, INT), (15400, 5700, 26400, 5700, INT), (0, 8100, 26400, 8100, INT),
              (6600, 0, 6600, 5700, INT), (11000, 0, 11000, 5700, INT), (15400, 0, 15400, 5700, INT), (21000, 0, 21000, 5700, INT),
              (4400, 8100, 4400, 13800, INT), (8800, 8100, 8800, 13800, INT), (12600, 8100, 12600, 13800, INT), (15800, 8100, 15800, 13800, INT), (19000, 8100, 19000, 13800, INT), (22600, 8100, 22600, 13800, INT)]
        R = [("사무실-1", 3300, 2850), ("회의실", 8800, 2850), ("로비", 13200, 2600), ("방재실", 18200, 2850), ("소장실", 23700, 2850), ("복도", 9000, 6900),
             ("전기실", 2200, 10950), ("통신실", 6600, 10950), ("창고", 10700, 10950), ("화장실(남)", 14200, 10950), ("화장실(여)", 17400, 10950), ("탕비실", 20800, 10950), ("계단실", 24500, 12700)]
        d(5600, 5700, 0, 900, -1, 1); d(7600, 5700, 0, 900, -1, 0); d(16400, 5700, 0, 900, -1, 0); d(22000, 5700, 0, 900, -1, 0)
        d(3200, 8100, 0, 1000, 1, 1); d(5400, 8100, 0, 900, 1, 0); d(9800, 8100, 0, 900, 1, 0); d(13500, 8100, 0, 800, 1, 0); d(18000, 8100, 0, 800, 1, 1); d(20000, 8100, 0, 900, 1, 0); d(24500, 8100, 0, 1000, 1, 1)
        d(13200, 0, 0, 1800, -1, 0, "double"); d(26400, 6900, 90, 1000, 1, 0)
        for x, w in ((2000, 1800), (4600, 1800), (8800, 2400), (18200, 2400), (22400, 1500), (24800, 1500)):
            O.append(("window", x, 0, 0, w, 0, 0))
        for x, w in ((2200, 1500), (6600, 1500), (10700, 1200), (14200, 900), (17400, 900), (20800, 1500)):
            O.append(("window", x, 13800, 0, w, 0, 0))
        O.append(("window", 0, 2850, 90, 1800, 0, 0))
        st = (23200, 9400, 25600, 12000)
    else:
        W += [(0, 5700, 26400, 5700, INT), (0, 8100, 26400, 8100, INT), (13200, 0, 13200, 5700, INT), (19800, 0, 19800, 5700, INT),
              (8800, 8100, 8800, 13800, INT), (12600, 8100, 12600, 13800, INT), (15800, 8100, 15800, 13800, INT), (19000, 8100, 19000, 13800, INT), (22600, 8100, 22600, 13800, INT)]
        R = [("대회의실", 6600, 2850), ("사무실-2", 16500, 2850), ("휴게실", 23100, 2850), ("복도", 9000, 6900), ("교육장", 4400, 10950), ("EPS", 10700, 10950),
             ("화장실(남)", 14200, 10950), ("화장실(여)", 17400, 10950), ("문서고", 20800, 10950), ("계단실", 24500, 12700)]
        d(2000, 5700, 0, 1800, -1, 0, "double"); d(11800, 5700, 0, 900, -1, 1); d(14300, 5700, 0, 900, -1, 0); d(20900, 5700, 0, 900, -1, 0)
        d(1500, 8100, 0, 900, 1, 0); d(7600, 8100, 0, 900, 1, 1); d(9800, 8100, 0, 900, 1, 0); d(13500, 8100, 0, 800, 1, 0); d(18000, 8100, 0, 800, 1, 1); d(20000, 8100, 0, 900, 1, 0); d(24500, 8100, 0, 1000, 1, 1)
        for x, w in ((3000, 2400), (6600, 2400), (10200, 2400), (16500, 2400), (23100, 2400), ):
            O.append(("window", x, 0, 0, w, 0, 0))
        for x, w in ((2400, 2400), (6200, 2400), (14200, 900), (17400, 900), (20800, 1500), (24500, 1500)):
            O.append(("window", x, 13800, 0, w, 0, 0))
        O.append(("window", 0, 2850, 90, 1800, 0, 0)); O.append(("window", 26400, 2850, 90, 1800, 0, 0))
        st = (23200, 9400, 25600, 12000)
    cols = [box(x - 250, y - 250, x + 250, y + 250) for x in X for y in (Y[0] + 150, Y[3] - 150)] + [box(x - 250, y - 250, x + 250, y + 250) for x in (X[1], X[3]) for y in (Y[1], Y[2])]
    walls = unary_union([LineString([(a, b), (c, e)]).buffer(t / 2, cap_style=3) for a, b, c, e, t in W])
    cuts = []
    for k, x, y, ang, w, side, sw in O:
        t = 260
        cuts.append(box(x - w / 2, y - t / 2, x + w / 2, y + t / 2) if ang == 0 else box(x - t / 2, y - w / 2, x + t / 2, y + w / 2))
    return {"walls": walls.difference(unary_union(cuts)), "open": O, "rooms": R, "cols": cols, "stair": st, "W": W}


# ---------------------------------------------------------------- 기구 배치 (정답)
def devices(floor):
    """(시트종류, type, params, x, y, ang, extra) — 벽부 기구의 x,y 는 벽 마감면의 설치점, ang 은 벽에서 실내로 향하는 방향"""
    D = []
    L, S, P, T, C = "전등", "전등", "전열", "통신", "CCTV"
    def lights(typ, pr, xs, ys, circ, grp):
        for y in ys:
            for x in xs:
                D.append(dict(sheet=L, type=typ, p=pr, x=x, y=y, a=0, circ=circ, grp=grp(x, y) if callable(grp) else grp))
    def wall(sheet, typ, pr, x, y, a, **k):
        D.append(dict(sheet=sheet, type=typ, p=pr, x=x, y=y, a=a, **k))
    pan = {"size": [600, 600], "watt": 40.0}
    N, E_, S_, W_ = 90, 0, 270, 180
    if floor == 1:
        lights("led_panel", pan, (1700, 4900), (1600, 4100), "L1", lambda x, y: "a" if y < 3000 else "b")
        wall(S, "switch", {"gang": 2}, 4950, 5625, S_, circ="L1", grp="a,b")
        lights("led_panel", pan, (7900, 9800), (1600, 4100), "L1", "c")
        wall(S, "switch", {"gang": 1}, 8250, 5625, S_, circ="L1", grp="c")
        lights("downlight", {"dia": 150}, (11900, 13200, 14500), (1500, 3600, 5400), "L2", lambda x, y: "d" if y < 3000 else "e")
        wall(S, "switch", {"gang": 2}, 11075, 4600, E_, circ="L2", grp="d,e")
        lights("led_panel", pan, (17000, 19500), (1600, 4100), "L2", "f")
        wall(S, "switch", {"gang": 1}, 17050, 5625, S_, circ="L2", grp="f")
        lights("led_panel", pan, (22400, 25000), (2850,), "L2", "g")
        wall(S, "switch", {"gang": 1}, 22650, 5625, S_, circ="L2", grp="g")
        lights("led_bar", {"size": [300, 1200]}, (2200, 6600, 11000, 15400, 19800, 24200), (6900,), "L3", "h")
        wall(S, "switch", {"gang": 1, "way": 3}, 1200, 5775, N, circ="L3", grp="h")
        wall(S, "switch", {"gang": 1, "way": 3}, 25400, 5775, N, circ="L3", grp="h")
        lights("led_bar", {"size": [300, 1200]}, (2200,), (9900, 12100), "L4", "i"); wall(S, "switch", {"gang": 1}, 2500, 8175, N, circ="L4", grp="i")
        lights("led_panel", pan, (6600,), (9900, 12100), "L4", "j"); wall(S, "switch", {"gang": 1}, 6050, 8175, N, circ="L4", grp="j")
        lights("led_bar", {"size": [300, 1200]}, (10700,), (10950,), "L4", "k"); wall(S, "switch", {"gang": 1}, 10450, 8175, N, circ="L4", grp="k")
        lights("downlight", {"dia": 150}, (13500, 14900), (9600, 12000), "L4", "l"); wall(S, "switch", {"gang": 1}, 14100, 8175, N, circ="L4", grp="l")
        lights("downlight", {"dia": 150}, (16700, 18100), (9600, 12000), "L4", "m"); wall(S, "switch", {"gang": 1}, 17400, 8175, N, circ="L4", grp="m")
        lights("led_panel", pan, (20800,), (10950,), "L4", "n"); wall(S, "switch", {"gang": 1}, 20650, 8175, N, circ="L4", grp="n")
        lights("sensor_light", {}, (24500,), (9000,), "L4", "")
        D.append(dict(sheet=S, type="panel", p={}, x=75 + 25, y=10950, a=E_, tag="LP-1"))
        for x, y, a in ((700, 100, N), (3300, 100, N), (6525, 1500, W_), (6525, 4300, W_), (100, 1200, E_), (100, 4500, E_)):
            wall(P, "outlet", {"gang": 2, "ground": True}, x, y, a, circ="R1")
        for x, y, a in ((6675, 1500, E_), (6675, 4300, E_), (10925, 1500, W_), (10925, 4300, W_)):
            wall(P, "outlet", {"gang": 2, "ground": True}, x, y, a, circ="R1")
        for x, y, a in ((11075, 1200, E_), (15325, 1200, W_), (15475, 1500, E_), (15475, 4300, E_), (20925, 1500, W_), (20925, 3000, W_), (20925, 4300, W_)):
            wall(P, "outlet", {"gang": 2, "ground": True}, x, y, a, circ="R2")
        for x, y, a in ((21075, 1500, E_), (21075, 4300, E_), (26300, 2850, W_)):
            wall(P, "outlet", {"gang": 2, "ground": True}, x, y, a, circ="R2")
        for x, y, a in ((4325, 10000, W_), (4325, 12500, W_), (4475, 10000, E_), (8725, 10000, W_), (8725, 12500, W_), (8875, 11000, E_)):
            wall(P, "outlet", {"gang": 1, "ground": True}, x, y, a, circ="R3")
        wall(P, "outlet", {"gang": 1, "wp": True}, 12675, 9200, E_, circ="R4"); wall(P, "outlet", {"gang": 1, "wp": True}, 15875, 9200, E_, circ="R4")
        for x, y, a in ((19075, 10500, E_), (19075, 12300, E_), (22525, 11000, W_)):
            wall(P, "outlet", {"gang": 2, "ground": True}, x, y, a, circ="R4")
        D.append(dict(sheet=P, type="panel", p={}, x=100, y=10950, a=E_, tag="LP-1"))
        for x, y, a in ((1500, 100, N), (3900, 100, N), (100, 3600, E_), (6675, 2900, E_), (15475, 2900, E_), (20925, 2250, W_), (21075, 2900, E_)):
            wall(T, "data_outlet", {"gang": 2}, x, y, a, circ="U1")
        wall(T, "tel_outlet", {"gang": 1}, 6525, 2900, W_, circ="U1"); wall(T, "tel_outlet", {"gang": 1}, 26300, 4200, W_, circ="U1")
        for x, y in ((3300, 2850), (13200, 4600), (20000, 6900)):
            D.append(dict(sheet=T, type="ap", p={}, x=x, y=y, a=0, circ="U1"))
        D.append(dict(sheet=T, type="terminal", p={}, x=4475, y=9200, a=E_, tag="TB-1")); D.append(dict(sheet=T, type="rack", p={}, x=7700, y=13300, a=S_, tag="RACK-1"))
        for x, y in ((3300, 1200), (8850, 2850), (13200, 2600), (18200, 1200), (4500, 6900), (13200, 6900), (22000, 6900)):
            D.append(dict(sheet=T, type="speaker_ceiling", p={"watt": 3.0}, x=x, y=y, a=0, circ="S1"))
        for x, y in ((13200, 1000), (1000, 6500), (13200, 7400), (25200, 6500), (6600, 11600)):
            D.append(dict(sheet=C, type="cctv_dome", p={}, x=x, y=y, a=0, circ="C1"))
        for x, y, a in ((9900, -100, S_), (16400, -100, S_), (26500, 3600, E_), (-100, 7000, W_)):
            wall(C, "cctv_bullet", {}, x, y, a, circ="C1")
        wall(C, "card_reader", {}, 12050, -100, S_, circ="C2"); wall(C, "card_reader", {}, 4700, 8025, S_, circ="C2")
        wall(C, "em_bell", {}, 13800, 8175, N, circ="C2"); wall(C, "em_bell", {}, 17100, 8175, N, circ="C2")
        D.append(dict(sheet=C, type="rack", p={}, x=20300, y=700, a=N, tag="RACK-2"))
    else:
        lights("led_panel", pan, (1700, 4300, 6900, 9500, 12000), (1600, 4100), "L1", lambda x, y: "a" if x < 5000 else "b")
        wall(S, "switch", {"gang": 2}, 3200, 5625, S_, circ="L1", grp="a,b")
        lights("led_panel", pan, (14900, 18100), (1600, 4100), "L2", "c"); wall(S, "switch", {"gang": 1}, 14950, 5625, S_, circ="L2", grp="c")
        lights("pendant", {}, (21600, 24600), (2850,), "L2", "d"); wall(S, "switch", {"gang": 1}, 21550, 5625, S_, circ="L2", grp="d")
        lights("led_bar", {"size": [300, 1200]}, (2200, 6600, 11000, 15400, 19800, 24200), (6900,), "L3", "e")
        wall(S, "switch", {"gang": 1, "way": 3}, 800, 5775, N, circ="L3", grp="e"); wall(S, "switch", {"gang": 1, "way": 3}, 25400, 5775, N, circ="L3", grp="e")
        lights("led_panel", pan, (1800, 4400, 7000), (9700, 12200), "L4", "f"); wall(S, "switch", {"gang": 1}, 2150, 8175, N, circ="L4", grp="f")
        lights("led_bar", {"size": [300, 1200]}, (10700,), (10950,), "L4", "g"); wall(S, "switch", {"gang": 1}, 10450, 8175, N, circ="L4", grp="g")
        lights("downlight", {"dia": 150}, (13500, 14900), (9600, 12000), "L4", "h"); wall(S, "switch", {"gang": 1}, 14100, 8175, N, circ="L4", grp="h")
        lights("downlight", {"dia": 150}, (16700, 18100), (9600, 12000), "L4", "i"); wall(S, "switch", {"gang": 1}, 17400, 8175, N, circ="L4", grp="i")
        lights("led_bar", {"size": [300, 1200]}, (20800,), (10950,), "L4", "j"); wall(S, "switch", {"gang": 1}, 20650, 8175, N, circ="L4", grp="j")
        lights("sensor_light", {}, (24500,), (9000,), "L4", "")
        D.append(dict(sheet=S, type="panel", p={}, x=8875, y=11600, a=E_, tag="LP-2")); D.append(dict(sheet=P, type="panel", p={}, x=8875, y=11600, a=E_, tag="LP-2"))
        for x, y, a in ((100, 1200, E_), (100, 4500, E_), (4900, 100, N), (8400, 100, N), (13125, 1500, W_), (13125, 4300, W_)):
            wall(P, "outlet", {"gang": 2, "ground": True}, x, y, a, circ="R1")
        for x, y, a in ((13275, 1500, E_), (13275, 4300, E_), (19725, 1500, W_), (19725, 4300, W_), (19875, 1500, E_), (19875, 4300, E_), (26300, 1200, W_)):
            wall(P, "outlet", {"gang": 2, "ground": True}, x, y, a, circ="R2")
        for x, y, a in ((100, 9500, E_), (100, 12500, E_), (8725, 9500, W_), (8725, 12500, W_), (19075, 10500, E_), (22525, 11000, W_)):
            wall(P, "outlet", {"gang": 2, "ground": True}, x, y, a, circ="R3")
        wall(P, "outlet", {"gang": 1, "wp": True}, 12675, 9200, E_, circ="R4"); wall(P, "outlet", {"gang": 1, "wp": True}, 15875, 9200, E_, circ="R4")
        for x, y, a in ((100, 3700, E_), (8000, 100, N), (13275, 2900, E_), (19725, 2900, W_), (19875, 2900, E_), (100, 11000, E_)):
            wall(T, "data_outlet", {"gang": 2}, x, y, a, circ="U1")
        for x, y in ((6600, 2850), (16500, 2850), (4400, 10950)):
            D.append(dict(sheet=T, type="ap", p={}, x=x, y=y, a=0, circ="U1"))
        D.append(dict(sheet=T, type="terminal", p={}, x=8875, y=9900, a=E_, tag="TB-2"))
        for x, y in ((3300, 2850), (9900, 2850), (16500, 1200), (23100, 4600), (4500, 6900), (13200, 6900), (22000, 6900)):
            D.append(dict(sheet=T, type="speaker_ceiling", p={"watt": 3.0}, x=x, y=y, a=0, circ="S1"))
        for x, y in ((1000, 6500), (13200, 7400), (25200, 6500)):
            D.append(dict(sheet=C, type="cctv_dome", p={}, x=x, y=y, a=0, circ="C1"))
        wall(C, "em_bell", {}, 13800, 8175, N, circ="C2"); wall(C, "em_bell", {}, 17100, 8175, N, circ="C2")
        D.append(dict(sheet=C, type="terminal", p={}, x=8875, y=9900, a=E_, tag="TB-2"))
    for i, d in enumerate(D):
        d["floor"] = floor
        d["id"] = f"{floor}-{d['sheet']}-{i}"
    return D


# ---------------------------------------------------------------- 기호 정의: (type,구수등) → 라이브러리 이름, 크기, 범례 품명/규격/높이
SYM_A = {
    ("led_panel", ""): ("LED 조명-2", 600, "LED 평판등 (매입형)", "600x600, 40W", "천장", "LED-600"),
    ("led_bar", ""): ("FL 형광등", 1200, "LED 직관등 (직부형)", "300x1200, 50W", "천장", "LED-BAR"),
    ("downlight", ""): ("LED 조명-3 (매입다운라이트)", 300, "LED 다운라이트", "Ø150, 15W", "천장", "DL-6"),
    ("sensor_light", ""): ("LED 조명-6 (센서등)", 380, "센서등", "LED 15W", "천장", "SEN"),
    ("pendant", ""): ("LED 조명-7 (펜던트)", 400, "펜던트등", "LED 30W", "천장", "PEN"),
    ("switch", 1): ("Switch 1-1", 170, "매입 스위치 1구", "1P 15A 250V", "1,200", "SW1"),
    ("switch", 2): ("Switch 1-2", 320, "매입 스위치 2구", "1P 15A 250V", "1,200", "SW2"),
    ("switch", 3): ("Switch 3-1", 200, "매입 스위치 3로", "1P 15A 250V", "1,200", "SW3W"),
    ("outlet", 1): ("con 1구", 300, "매입 콘센트 1구 (접지형)", "2P 15A 250V", "300", "CON1"),
    ("outlet", 2): ("con 2구", 300, "매입 콘센트 2구 (접지형)", "2P 15A 250V", "300", "CON2"),
    ("outlet", "wp"): ("con 1구 WP", 300, "콘센트 1구 (방우형)", "2P 15A 250V", "800", "CON1W"),
    ("panel", ""): ("분전반", 700, "전등·전열 분전반", "도면 참조", "상단 1,800", "PNL"),
    ("data_outlet", 2): ("RJ-45 모듈러잭 수구 2구", 320, "통신 인출구 2구", "RJ45 CAT.6", "300", "DATA2"),
    ("tel_outlet", 1): ("통신 인출구 (con-t0)", 300, "전화 인출구", "RJ11", "300", "TEL"),
    ("ap", ""): ("AP", 400, "무선 AP", "WiFi6, PoE", "천장", "AP"),
    ("terminal", ""): ("중간단자함", 700, "통신 단자함", "600x700x150", "중심 1,500", "TB"),
    ("rack", ""): ("RACK", 700, "통신 랙", "19\" 36U", "바닥", "RACK"),
    ("speaker_ceiling", ""): ("스피커 (천장형)", 360, "천장형 스피커", "3W", "천장", "SPK"),
    ("cctv_dome", ""): ("CAMD", 420, "돔형 CCTV 카메라", "IP 4MP, 2.8mm", "천장", "CAM-D"),
    ("cctv_bullet", ""): ("카메라(CCTV)", 480, "고정형 CCTV 카메라 (옥외)", "IP 4MP, 4mm", "3,000", "CAM-B"),
    ("card_reader", ""): ("CR", 300, "카드리더기", "RF 13.56MHz", "1,200", "CR"),
    ("em_bell", ""): ("누름버튼", 280, "비상벨", "", "1,200", "EB"),
}
SYM_B = dict(SYM_A)
SYM_B.update({
    ("led_panel", ""): ("FPL 등기구 (FPL-14)", 600, "EDGE LIGHT 600x600", "LED 40W", "CEILING", "X1"),
    ("led_bar", ""): ("형광등(슬림형)", 1200, "LED LINE LIGHT", "LED 50W 300x1200", "CEILING", "X2"),
    ("downlight", ""): ("매입 다운라이트", 280, "DOWN LIGHT 6\"", "LED 15W", "CEILING", "X3"),
    ("sensor_light", ""): ("센서등", 420, "SENSOR LIGHT", "LED 15W", "CEILING", "X4"),
    ("pendant", ""): ("식탁등", 400, "PENDANT LIGHT", "LED 30W", "CEILING", "X5"),
    ("switch", 1): ("스위치 1구", 180, "단로 스위치 1구", "15A 250V", "1.2m", "X6"),
    ("switch", 2): ("스위치 2구", 330, "단로 스위치 2구", "15A 250V", "1.2m", "X7"),
    ("switch", 3): ("3로 스위치", 200, "삼로 스위치 1구", "15A 250V", "1.2m", "X8"),
    ("outlet", 1): ("콘센트 1구", 300, "콘센트 1구 (접지극부)", "16A 250V", "0.3m", "X9"),
    ("outlet", 2): ("콘센트 2구", 300, "콘센트 2구 (접지극부)", "16A 250V", "0.3m", "X10"),
    ("outlet", "wp"): ("콘센트 1구(WP 방수형)", 300, "콘센트 1구 방수형 WP", "16A 250V", "0.8m", "X11"),
    ("panel", ""): ("EP-1P", 700, "LIGHTING PANEL (분전반)", "SEE DWG", "TOP 1.8m", "X12"),
    ("data_outlet", 2): ("RJ-45 모듈러잭 수구 1구", 320, "DATA OUTLET 2PORT", "RJ45 CAT.6", "0.3m", "X13"),
    ("speaker_ceiling", ""): ("천정형 스피커 (3W) - 원형", 360, "CEILING SPEAKER", "3W", "CEILING", "X14"),
    ("terminal", ""): ("국선단자함", 700, "통신 단자함 (T.B)", "600x700x150", "1.5m", "X15"),
})
CUSTOM = {
    "AP": [("c", (50, 50, 50)), ("a", (50, 30, 32, 40, 140)), ("a", (50, 30, 20, 40, 140)), ("f", (50, 30, 5))],
    "RACK": [("p", [(0, 10), (100, 10), (100, 90), (0, 90), (0, 10)]), ("l", [(0, 30), (100, 30)]), ("l", [(0, 50), (100, 50)]), ("l", [(0, 70), (100, 70)])],
    "CAMD": [("c", (50, 50, 50)), ("l", [(0, 50), (100, 50)]), ("f", (50, 25, 11))],
    "CR": [("p", [(20, 0), (80, 0), (80, 100), (20, 100), (20, 0)]), ("l", [(20, 60), (80, 60)]), ("c", (50, 30, 12))],
}


def key_of(d):
    p = d["p"]
    t = d["type"]
    if t == "switch":
        return (t, 3) if p.get("way") == 3 else (t, p.get("gang", 1))
    if t == "outlet":
        return (t, "wp") if p.get("wp") else (t, p.get("gang", 1))
    if t in ("data_outlet", "tel_outlet"):
        return (t, p.get("gang", 1))
    return (t, "")


_SH = {}


def shape_of(name):
    """기호 모양을 가운데 정렬(외곽 상자 중심 = 50,50)해서 돌려준다"""
    if name not in _SH:
        g = _shape_raw(name)
        xs, ys = [], []
        for t, q in g:
            if t == "c":
                xs += [q[0] - q[2], q[0] + q[2]]; ys += [q[1] - q[2], q[1] + q[2]]
            elif t in ("l", "fp", "p"):
                xs += [a for a, _ in q]; ys += [b for _, b in q]
        dx, dy = 50 - (min(xs) + max(xs)) / 2, 50 - (min(ys) + max(ys)) / 2
        _SH[name] = [(t, (q[0] + dx, q[1] + dy, *q[2:]) if t in ("c", "a", "f") else [(a + dx, b + dy) for a, b in q]) for t, q in g]
    return _SH[name]


def _shape_raw(name):
    if name in CUSTOM:
        return CUSTOM[name]
    out = []
    for q in LIB[name]["thumb"]:
        P = [(x, 100 - y) for x, y in q["p"]]
        if q["t"] == "c":
            xs, ys = [a for a, _ in P], [b for _, b in P]
            out.append(("c", ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, (max(xs) - min(xs)) / 2)))
        elif q["t"] == "f":
            out.append(("fp", P))
        else:
            out.append(("l", P))
    return out


class Pen:
    """레이아웃(모델공간 또는 블록)에 그리는 얇은 도우미"""

    def __init__(self, sp, layers, dx=0.0, dy=0.0):
        self.sp, self.L, self.dx, self.dy = sp, layers, dx, dy

    def at(self, k):
        v = self.L[k]
        return {"layer": v[0], **({"color": v[1]} if len(v) > 1 else {})}

    def line(self, a, b, k):
        self.sp.add_line((a[0] + self.dx, a[1] + self.dy), (b[0] + self.dx, b[1] + self.dy), self.at(k))

    def poly(self, P, k, close=False):
        self.sp.add_lwpolyline([(x + self.dx, y + self.dy) for x, y in P], close=close, dxfattribs=self.at(k))

    def text(self, s, x, y, h, k, al=TA.MIDDLE_CENTER, rot=0):
        self.sp.add_text(s, height=h, rotation=rot, dxfattribs={**self.at(k), "style": "KOR"}).set_placement((x + self.dx, y + self.dy), align=al)

    def circle(self, x, y, r, k):
        self.sp.add_circle((x + self.dx, y + self.dy), r, self.at(k))

    def arc(self, x, y, r, a0, a1, k):
        self.sp.add_arc((x + self.dx, y + self.dy), r, a0, a1, self.at(k))

    def fill(self, P, k):
        h = self.sp.add_hatch(dxfattribs=self.at(k))
        h.paths.add_polyline_path([(x + self.dx, y + self.dy) for x, y in P], is_closed=True)

    def shape(self, name, size, x, y, rot, k, mirror=False):
        c, s = math.cos(math.radians(rot)), math.sin(math.radians(rot))
        f = size / 100
        def tr(p):
            u, v = (p[0] - 50) * f * (-1 if mirror else 1), (p[1] - 50) * f
            return (x + u * c - v * s, y + u * s + v * c)
        for t, g in shape_of(name):
            if t == "c":
                q = tr(g[:2])
                self.circle(q[0], q[1], g[2] * f, k)
            elif t == "a":
                q = tr(g[:2])
                self.arc(q[0], q[1], g[2] * f, g[3] + rot, g[4] + rot, k)
            elif t == "f":
                q = tr(g[:2])
                self.fill([(q[0] + g[2] * f * math.cos(a / 8 * math.pi), q[1] + g[2] * f * math.sin(a / 8 * math.pi)) for a in range(16)], k)
            elif t == "fp":
                self.fill([tr(p) for p in g], k)
            else:
                self.poly([tr(p) for p in g], k)


LAY_A = {"wall": ("A-벽체", 5), "col": ("S-기둥", 6), "door": ("A-창호", 3), "win": ("A-창호", 4), "grid": ("A-중심선", 1), "dim": ("A-치수", 8), "room": ("A-실명", 2), "stair": ("A-계단", 8),
         "frame": ("0-도곽", 7), "title": ("0-도곽", 7), "sym": ("E-기구", 1), "wire": ("E-배선", 6), "etext": ("E-문자", 3), "legend": ("E-범례", 7), "csym": ("T-기구", 30), "cwire": ("T-배선", 140), "furn": ("A-가구", 9)}
LAY_B = {"wall": ("L1", 7), "col": ("L1", 7), "door": ("L2", 7), "win": ("L2", 8), "grid": ("L3", 8), "dim": ("L3", 8), "room": ("L4", 7), "stair": ("L2", 8),
         "frame": ("L0", 7), "title": ("L0", 7), "sym": ("L7", 7), "wire": ("L8", 7), "etext": ("L9", 7), "legend": ("L0", 7), "csym": ("L7", 7), "cwire": ("L8", 7), "furn": ("L5", 9)}


def new_doc(units=4):
    doc = ezdxf.new("R2010", setup=True)
    doc.header["$INSUNITS"] = units
    doc.styles.new("KOR", dxfattribs={"font": "malgun.ttf"})
    return doc


FW, FH = 42000, 29700          # A3 @ 1/100


def frame(p: Pen, title, no, scale="1/100", proj="OO 관리동 신축공사 (예제)"):
    p.poly([(0, 0), (FW, 0), (FW, FH), (0, FH)], "frame", True)
    p.poly([(500, 500), (FW - 500, 500), (FW - 500, FH - 500), (500, FH - 500)], "frame", True)
    x = FW - 6500
    p.line((x, 500), (x, FH - 500), "frame")
    rows = [("공 사 명", proj, 3400), ("도 면 명", title, 2600), ("축  척", f"A3 : {scale}" if scale else "NONE", 1800), ("도면번호", no, 1000)]
    for lab, v, y in rows:
        p.line((x, y + 400), (FW - 500, y + 400), "frame")
        p.text(lab, x + 700, y, 200, "title")
        p.text(v, x + 3700, y, 300 if lab == "도 면 명" else 230, "title")
    p.text("설  계", x + 700, 5000, 200, "title"); p.text("검  토", x + 700, 5600, 200, "title"); p.text("승  인", x + 700, 6200, 200, "title")


def plan_bg(p: Pen, floor, ox, oy, full=True, wall_closed=False):
    b = building(floor)
    q = Pen(p.sp, p.L, p.dx + ox, p.dy + oy)
    G = b["walls"]
    for g in (G.geoms if G.geom_type == "MultiPolygon" else [G]):
        for ring in [g.exterior, *g.interiors]:
            P = list(ring.coords)
            if wall_closed:
                q.poly(P[:-1], "wall", True)
            else:
                for a, c in zip(P, P[1:]):
                    q.line(a, c, "wall")
    for c in b["cols"]:
        q.poly(list(c.exterior.coords)[:-1], "col", True)
    for k, x, y, ang, w, side, sw in b["open"]:
        t = EXT if (x in (0, 26400) or y in (0, 13800)) else INT
        def loc(u, v):
            return (x + u, y + v) if ang == 0 else (x - v, y + u)
        if k == "window":
            for v in (-t / 2, -20, 20, t / 2):
                q.line(loc(-w / 2, v), loc(w / 2, v), "win")
        elif k == "double":
            r = w / 2
            for s in (-1, 1):
                h = loc(s * w / 2, side * t / 2)
                tip = loc(s * w / 2, side * (t / 2 + r))
                q.line(h, tip, "door")
                a_open = math.degrees(math.atan2(tip[1] - h[1], tip[0] - h[0])) % 360
                cl = loc(s * w / 2 - s * r, side * t / 2)
                a_cl = math.degrees(math.atan2(cl[1] - h[1], cl[0] - h[0])) % 360
                a0, a1 = (a_open, a_cl) if (a_cl - a_open) % 360 < 180 else (a_cl, a_open)
                q.arc(h[0], h[1], r, a0, a1, "door")
        else:
            s = 1 if sw else -1
            h = loc(s * w / 2, side * t / 2)
            tip = loc(s * w / 2, side * (t / 2 + w))
            q.line(h, tip, "door")
            cl = loc(-s * w / 2, side * t / 2)
            a_open = math.degrees(math.atan2(tip[1] - h[1], tip[0] - h[0])) % 360
            a_cl = math.degrees(math.atan2(cl[1] - h[1], cl[0] - h[0])) % 360
            a0, a1 = (a_open, a_cl) if (a_cl - a_open) % 360 < 180 else (a_cl, a_open)
            q.arc(h[0], h[1], w, a0, a1, "door")
    sx0, sy0, sx1, sy1 = b["stair"]
    for i in range(10):
        q.line((sx0, sy0 + i * 280), (sx0 + 1100, sy0 + i * 280), "stair"); q.line((sx1 - 1100, sy0 + i * 280), (sx1, sy0 + i * 280), "stair")
    for nm, x, y in b["rooms"]:
        q.text(nm, x, y + 700 if nm not in ("복도",) else y - 550, 260, "room")
    for i, x in enumerate(X):
        q.line((x, -2600), (x, 15600), "grid"); q.circle(x, 16000, 400, "grid"); q.text(f"X{i + 1}", x, 16000, 280, "grid")
    for i, y in enumerate(Y):
        q.line((-2600, y), (27800, y), "grid"); q.circle(-3000, y, 400, "grid"); q.text(f"Y{i + 1}", -3000, y, 280, "grid")
    for a, c in zip(X, X[1:]):
        q.line((a, 15000), (c, 15000), "dim"); q.text(f"{c - a:,}", (a + c) / 2, 15180, 220, "dim")
        for e in (a, c):
            q.line((e - 80, 14920), (e + 80, 15080), "dim")
    for a, c in zip(Y, Y[1:]):
        q.line((-1900, a), (-1900, c), "dim"); q.text(f"{c - a:,}", -2080, (a + c) / 2, 220, "dim", rot=90)
    if full:
        q.line((0, 15400), (26400, 15400), "dim"); q.text("26,400", 13200, 15580, 220, "dim")
        for x, y, w, h in ((1200, 1500, 1400, 700), (3400, 1500, 1400, 700)) if floor == 1 else ((3000, 2200, 5400, 1400),):
            q.poly([(x, y), (x + w, y), (x + w, y + h), (x, y + h)], "furn", True)


def draw_devices(p: Pen, floor, sheet, ox, oy, SYM, blocks, rng, truth, fname, style):
    q = Pen(p.sp, p.L, p.dx + ox, p.dy + oy)
    lay = "sym" if sheet in ("전등", "전열") else "csym"
    wl = "wire" if sheet in ("전등", "전열") else "cwire"
    D = [d for d in devices(floor) if d["sheet"] == sheet]
    pos = {}
    for d in D:
        nm, size, *_ = SYM[key_of(d)]
        cat_wall = d["type"] in ("switch", "outlet", "data_outlet", "tel_outlet", "panel", "terminal", "card_reader", "em_bell", "cctv_bullet", "rack")
        a = math.radians(d["a"])
        off = {"panel": 150, "terminal": 160, "rack": 0}.get(d["type"], size / 2 + 40)
        if d["type"] == "cctv_bullet":
            off = 160
        cx, cy = (d["x"] + math.cos(a) * off, d["y"] + math.sin(a) * off) if cat_wall else (d["x"], d["y"])
        rot = (d["a"] - 90) % 360 if cat_wall else (90 if d["type"] == "led_bar" and d["y"] not in (6900,) else 0)
        if d["type"] == "cctv_bullet":
            rot = (d["a"] + 180) % 360
        d["cx"], d["cy"] = cx, cy
        d["r"] = size / 2
        name = blocks and SYM[key_of(d)][5]
        if blocks:
            p.sp.add_blockref(name, (cx + q.dx, cy + q.dy), dxfattribs={"layer": p.L[lay][0], "rotation": rot})
        else:
            q.shape(nm, size, cx, cy, rot, lay)
        if d["p"].get("way") == 3:
            q.text("3", cx + 200, cy + (170 if d["a"] == 90 else -170), 150, "etext")
        if d["type"] == "outlet" and d["p"].get("wp") and not blocks:
            q.text("WP", cx + 330, cy + 60, 150, "etext")
        if d.get("tag"):
            q.text(d["tag"], cx + 650, cy + (420 if d["type"] != "rack" else 900), 200, "etext")
        if d.get("grp"):
            q.text(d["grp"], cx + (230 if d["type"] == "switch" else size / 2 + 130 if d["type"] != "led_bar" else 330), cy + (230 if d["type"] != "switch" else (330 if d["a"] == 90 else -330)), 160, "etext")
        truth.append({**{k: d[k] for k in ("id", "type", "p", "x", "y", "floor", "sheet")}, "circ": d.get("circ"), "tag": d.get("tag"), "grp": d.get("grp"), "cx": cx, "cy": cy, "file": fname,
                      "panel": f"LP-{floor}" if sheet in ("전등", "전열") else f"TB-{floor}"})
    # 배선: 같은 회로 기구를 가까운 순서로 이음
    by = {}
    for d in D:
        if d.get("circ"):
            by.setdefault(d["circ"], []).append(d)
    routes = []
    for c, L in sorted(by.items()):
        rest = L[1:]
        cur = [L[0]]
        while rest:
            a, b = min(((a, b) for a in cur for b in rest), key=lambda t: math.dist((t[0]["cx"], t[0]["cy"]), (t[1]["cx"], t[1]["cy"])))
            rest.remove(b); cur.append(b)
            va, vb = (a["cx"], a["cy"]), (b["cx"], b["cy"])
            dd = math.dist(va, vb)
            u = ((vb[0] - va[0]) / dd, (vb[1] - va[1]) / dd)
            pa = (va[0] + u[0] * a["r"], va[1] + u[1] * a["r"]); pb = (vb[0] - u[0] * b["r"], vb[1] - u[1] * b["r"])
            def rect_exit(d, s):
                if d["type"] in ("led_panel", "led_bar", "panel", "terminal", "rack"):   # 사각 기호 테두리까지
                    hw, hh = {"led_panel": (300, 300), "led_bar": (150, 600) if d["y"] not in (6900,) else (600, 150)}.get(d["type"], (d["r"], d["r"] / 2))
                    k = min(hw / max(abs(u[0]), 1e-6), hh / max(abs(u[1]), 1e-6))
                    return (d["cx"] + s * u[0] * k, d["cy"] + s * u[1] * k)
                return None
            pa = rect_exit(a, 1) or pa; pb = rect_exit(b, -1) or pb
            if style == "A" and dd > 900:                 # 완만한 호 배선
                p.sp.add_lwpolyline([(pa[0] + q.dx, pa[1] + q.dy, 0.12), (pb[0] + q.dx, pb[1] + q.dy, 0)], format="xyb", dxfattribs=p.at(wl))
            else:
                q.line(pa, pb, wl)
            n = 3 if sheet in ("전등", "전열") else 0
            if n and dd > 1500 and c.startswith(("L", "R")):
                m = ((pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2)
                off = (0.12 * dd / 2) if style == "A" and dd > 900 else 0
                m = (m[0] + u[1] * off, m[1] - u[0] * off)
                for j in range(n):
                    t0 = (m[0] + u[0] * (j - 1) * 70, m[1] + u[1] * (j - 1) * 70)
                    w = (u[0] * 0.5 - u[1], u[1] * 0.5 + u[0])
                    q.line((t0[0] - w[0] * 80, t0[1] - w[1] * 80), (t0[0] + w[0] * 80, t0[1] + w[1] * 80), wl)
        # 홈런: 첫 기구에서 화살표 + 회로 표시
        a = min(L, key=lambda d: d["cx"] + d["cy"] * 0.3)
        dirx = 1 if a["cx"] < 13200 else -1
        s0 = (a["cx"] + dirx * a["r"] * 0.72, a["cy"] - a["r"] * 0.72 if a["type"] != "led_panel" else a["cy"] - 300)
        if a["type"] == "led_panel":
            s0 = (a["cx"], a["cy"] - 300)
        e = (s0[0] + dirx * 420, s0[1] - 420)
        q.line(s0, e, wl)
        q.fill([(e[0], e[1]), (e[0] - dirx * 60, e[1] + 150), (e[0] - dirx * 150, e[1] + 60)], wl)
        q.text((f"LP-{floor}-{c}" if sheet in ("전등", "전열") else f"TB-{floor}" if c == "U1" else c), e[0] + dirx * 420, e[1] - 180, 180, "etext")
        routes.append(c)
    return D


def legend_sheet(p: Pen, keys, SYM, blocks, title, no, order="A", lay="legend", wires=()):
    frame(p, title, no, None)
    p.text("범   례" if order == "A" else "LEGEND", 17500, FH - 1600, 500, "title")
    if order == "A":
        cols = [("기 호", 3000), ("명   칭", 9000), ("규   격", 7000), ("설치높이(mm)", 4500), ("비 고", 5000)]
    else:
        cols = [("DESCRIPTION", 9000), ("SYMBOL", 3200), ("SPEC", 7000), ("HEIGHT", 4000), ("REMARK", 5000)]
    x0, y = 2500, FH - 2600
    xs = [x0]
    for _, w in cols:
        xs.append(xs[-1] + w)
    rh = 1000
    n = len(keys) + len(wires) + 1
    for i in range(n + 1):
        p.line((x0, y - i * rh), (xs[-1], y - i * rh), lay)
    for v in xs:
        p.line((v, y), (v, y - n * rh), lay)
    for (t, _), a, b in zip(cols, xs, xs[1:]):
        p.text(t, (a + b) / 2, y - rh / 2, 260, "title")
    si, ni = (0, 1) if order == "A" else (1, 0)
    for i, k in enumerate(keys):
        nm, size, nam, spec, h, code = SYM[k]
        cy = y - (i + 1.5) * rh
        cx = (xs[si] + xs[si + 1]) / 2
        if blocks:
            p.sp.add_blockref(code, (cx + p.dx, cy + p.dy), dxfattribs={"layer": p.L[lay][0]})
        else:
            p.shape(nm, size, cx, cy, 0, lay)
            if k == ("switch", 3):
                p.text("3", cx + 200, cy + 100, 150, "etext")
        p.text(nam, xs[ni] + 300, cy, 240, "title", TA.MIDDLE_LEFT)
        p.text(spec, xs[2] + 300, cy, 220, "title", TA.MIDDLE_LEFT)
        p.text(h, (xs[3] + xs[4]) / 2, cy, 220, "title")
    for j, (wlay, nam, spec) in enumerate(wires):
        cy = y - (len(keys) + j + 1.5) * rh
        p.line((xs[si] + 500, cy), (xs[si + 1] - 500, cy), wlay)
        p.text(nam, xs[ni] + 300, cy, 240, "title", TA.MIDDLE_LEFT)
        p.text(spec, xs[2] + 300, cy, 220, "title", TA.MIDDLE_LEFT)


NOTES = ["일 반 사 항", "1. 별도 표기 없는 전등·전열 배관배선은 HFIX 2.5sq x 3 (HI-PVC 16C) 로 한다.", "2. 별도 표기 없는 통신 배관배선은 UTP CAT.6 4P x 1 (HI-PVC 22C) 로 한다.", "3. 스피커 배선은 HFIX 1.5sq x 2 (HI-PVC 16C) 로 한다.",
         "4. 기구의 설치높이는 마감바닥에서 기구 중심까지의 높이이며, 분전반은 상단 기준으로 한다.", "5. 천장고 CH : 2,700 (화장실 2,500)", "6. 콘크리트 매입 배관은 HI-PVC 전선관을 사용한다."]
PANELS = {1: [("L1", "MCCB 2P 30AF/20AT", "사무실-1, 회의실 전등", "HFIX 2.5sq x 3 (16C)"), ("L2", "MCCB 2P 30AF/20AT", "로비, 방재실, 소장실 전등", "HFIX 2.5sq x 3 (16C)"), ("L3", "MCCB 2P 30AF/20AT", "복도 전등", "HFIX 2.5sq x 3 (16C)"), ("L4", "MCCB 2P 30AF/20AT", "후면 전등", "HFIX 2.5sq x 3 (16C)"),
              ("R1", "ELB 2P 30AF/20AT", "사무실-1, 회의실 전열", "HFIX 2.5sq x 3 (16C)"), ("R2", "ELB 2P 30AF/20AT", "로비, 방재실, 소장실 전열", "HFIX 2.5sq x 3 (16C)"), ("R3", "ELB 2P 30AF/20AT", "전기실, 통신실 전열", "HFIX 2.5sq x 3 (16C)"), ("R4", "ELB 2P 30AF/20AT", "화장실, 탕비실 전열", "HFIX 2.5sq x 3 (16C)"), ("R5", "ELB 2P 30AF/20AT", "예비", "")],
          2: [("L1", "MCCB 2P 30AF/20AT", "대회의실 전등", "HFIX 2.5sq x 3 (16C)"), ("L2", "MCCB 2P 30AF/20AT", "사무실-2, 휴게실 전등", "HFIX 2.5sq x 3 (16C)"), ("L3", "MCCB 2P 30AF/20AT", "복도 전등", "HFIX 2.5sq x 3 (16C)"), ("L4", "MCCB 2P 30AF/20AT", "교육장, 화장실 전등", "HFIX 2.5sq x 3 (16C)"),
              ("R1", "ELB 2P 30AF/20AT", "대회의실 전열", "HFIX 2.5sq x 3 (16C)"), ("R2", "ELB 2P 30AF/20AT", "사무실-2, 휴게실 전열", "HFIX 2.5sq x 3 (16C)"), ("R3", "ELB 2P 30AF/20AT", "교육장, 문서고 전열", "HFIX 2.5sq x 3 (16C)"), ("R4", "ELB 2P 30AF/20AT", "화장실 전열", "HFIX 2.5sq x 3 (16C)")]}


def panel_sheet(p):
    frame(p, "분전반 결선도", "E-301", None)
    for f, y0 in ((1, 26500), (2, 14000)):
        p.text(f"분전반명 : LP-{f}", 4500, y0 + 500, 320, "title")
        p.text("MAIN MCCB 4P 100AF/75AT", 14000, y0 + 500, 240, "title")
        p.text("간선 : F-CV 25sq/4C x 1, E-16 (ST 54C)", 25000, y0 + 500, 240, "title")
        cols = [2500, 5500, 13000, 22500, 33000]
        n = len(PANELS[f]) + 1
        for i in range(n + 1):
            p.line((cols[0], y0 - i * 1000), (cols[-1], y0 - i * 1000), "legend")
        for x in cols:
            p.line((x, y0), (x, y0 - n * 1000), "legend")
        for t, a, b in zip(("회로번호", "차 단 기", "부 하 명", "배 관 배 선"), cols, cols[1:]):
            p.text(t, (a + b) / 2, y0 - 500, 240, "title")
        for i, r in enumerate(PANELS[f]):
            for t, a, b in zip(r, cols, cols[1:]):
                if t:
                    p.text(t, (a + b) / 2, y0 - (i + 1.5) * 1000, 220, "title")


def section_sheet(p):
    frame(p, "주단면도", "A-201")
    ox, oy = 5000, 6000
    q = Pen(p.sp, p.L, p.dx + ox, p.dy + oy)
    for lv, nm in ((0, "1FL"), (3900, "2FL"), (7800, "RFL")):
        q.line((-1500, lv), (28500, lv), "grid"); q.text(nm, -2300, lv + 200, 280, "dim"); q.text(f"FL + {lv:,}" if lv else "FL ±0", -2300, lv - 250, 200, "dim")
        q.poly([(0, lv - 150), (26400, lv - 150), (26400, lv), (0, lv)], "wall", True)
    for x in X:
        q.poly([(x - 250, 0), (x + 250, 0), (x + 250, 7650), (x - 250, 7650)], "col", True)
    for a, b in ((0, 3900), (3900, 7800)):
        q.line((27800, a), (27800, b), "dim"); q.text(f"{b - a:,}", 28100, (a + b) / 2, 240, "dim", rot=90)
    q.line((0, 2700), (26400, 2700), "win"); q.text("CH : 2,700", 9900, 1500, 240, "dim"); q.line((0, 6600), (26400, 6600), "win"); q.text("CH : 2,700", 9900, 5400, 240, "dim")


def make_A(out: Path, variant=None):
    """한 DXF 에 전체 도면"""
    rng = random.Random(1)
    doc = new_doc()
    for k, v in LAY_A.items():
        if v[0] not in doc.layers:
            doc.layers.add(v[0], color=v[1])
    msp = doc.modelspace()
    for k, (nm, size, *_, code) in SYM_A.items():
        b = doc.blocks.new(code)
        L0 = {n: ("0",) for n in LAY_A}
        pb = Pen(b, L0)
        pb.shape(nm, size, 0, 0, 0, "sym")
        if k == ("outlet", "wp"):
            pass
    truth = []
    fname = out.name
    pens = []
    def P(i, j):
        return Pen(msp, LAY_A, 100000 + i * 45000, 50000 - j * 32000)
    ek = [k for k in SYM_A if k[0] in ("led_panel", "led_bar", "downlight", "sensor_light", "pendant", "switch", "outlet", "panel")]
    tk = [k for k in SYM_A if k not in ek]
    p = P(0, 0); frame(p, "도면 목록표", "G-001", None)
    p.text("도면 목록표", 17500, 27500, 500, "title")
    names = [("G-001", "도면 목록표"), ("E-001", "전기설비 범례"), ("E-002", "일반사항"), ("A-101", "1층 평면도"), ("A-102", "2층 평면도"), ("A-201", "주단면도"), ("E-101", "1층 전등설비 평면도"), ("E-102", "2층 전등설비 평면도"), ("E-201", "1층 전열설비 평면도"), ("E-202", "2층 전열설비 평면도"), ("E-301", "분전반 결선도"), ("T-001", "정보통신설비 범례"), ("T-101", "1층 통신설비 평면도"), ("T-102", "2층 통신설비 평면도"), ("T-201", "1층 CCTV설비 평면도"), ("T-202", "2층 CCTV설비 평면도")]
    for i, (a, b) in enumerate(names):
        p.text(a, 6000, 25500 - i * 1100, 260, "title"); p.text(b, 14000, 25500 - i * 1100, 260, "title")
    legend_sheet(P(1, 0), ek, SYM_A, True, "전기설비 범례", "E-001", wires=[("wire", "천장은폐 배관배선", "HFIX 2.5sq x 3 (HI-PVC 16C)")])
    p = P(2, 0); frame(p, "일반사항", "E-002", None)
    for i, s in enumerate(NOTES):
        p.text(s, 2500, 26500 - i * 1200, 420 if i == 0 else 280, "title", TA.MIDDLE_LEFT)
    legend_sheet(P(3, 0), tk, SYM_A, True, "정보통신설비 범례", "T-001", wires=[("cwire", "통신 배관배선 (천장은폐)", "UTP CAT.6 4P x 1 (HI-PVC 22C)")])
    section_sheet(P(4, 0))
    for f in (1, 2):
        j = f
        p = P(0, j); frame(p, f"{f}층 평면도", f"A-10{f}"); plan_bg(p, f, 6000, 7000)
        for i, (sh, no) in enumerate((("전등", "E-10"), ("전열", "E-20"), ("통신", "T-10"), ("CCTV", "T-20")), 1):
            p = P(i, j); frame(p, f"{f}층 {sh}설비 평면도", f"{no}{f}")
            plan_bg(p, f, 6000, 7000, False)
            draw_devices(p, f, sh, 6000, 7000, SYM_A, True, rng, truth, fname, "A")
    panel_sheet(P(5, 1))
    if variant:
        variant(doc, truth)
    doc.saveas(out)
    return truth


def make_B(outdir: Path):
    """도면별 개별 파일, 블록 분해, 의미 없는 레이어, 기준점 제각각"""
    rng = random.Random(7)
    truth = []
    outdir.mkdir(parents=True, exist_ok=True)
    def one(name, fn):
        doc = new_doc(0)
        for v in LAY_B.values():
            if v[0] not in doc.layers:
                doc.layers.add(v[0], color=v[1])
        p = Pen(doc.modelspace(), LAY_B, rng.randint(-300000, 300000), rng.randint(-200000, 200000))
        fn(p, name)
        doc.saveas(outdir / name)
    ek = [k for k in SYM_B if k[0] in ("led_panel", "led_bar", "downlight", "sensor_light", "pendant", "switch", "outlet", "panel")]
    tk = [k for k in SYM_B if k not in ek]
    one("EL-01.dxf", lambda p, n: legend_sheet(p, ek, SYM_B, False, "ELECTRICAL LEGEND", "EL-01", "B", wires=[("wire", "CONCEALED IN CEILING", "HFIX 2.5sq x 3 (HI 16C)")]))
    one("TL-01.dxf", lambda p, n: legend_sheet(p, tk, SYM_B, False, "COMMUNICATION LEGEND", "TL-01", "B", wires=[("cwire", "UTP CONDUIT (CEILING)", "UTP CAT.6 4P x 1 (HI 22C)")]))
    for f in (1, 2):
        one(f"AR-{f}F.dxf", lambda p, n, f=f: (frame(p, f"{f}층 평면도", f"AR-0{f}"), plan_bg(p, f, 5200, 7600, True, True)))
        for sh, en, no in (("전등", "LIGHTING PLAN", "EL-1"), ("전열", "RECEPTACLE PLAN", "EL-2"), ("통신", "COMMUNICATION PLAN", "TL-1"), ("CCTV", "CCTV PLAN", "TL-2")):
            def fn(p, n, f=f, sh=sh, en=en, no=no):
                ox, oy = 5200 + rng.randint(-300, 900), 7600 + rng.randint(-600, 600)
                frame(p, f"{f}F {en}", f"{no}{f}")
                plan_bg(p, f, ox, oy, False, True)
                draw_devices(p, f, sh, ox, oy, SYM_B, False, rng, truth, n, "B")
            one(f"{no}{f}.dxf", fn)
    return truth


def to_pdf(dxf: Path, pdf: Path, scan: Path | None = None):
    """DXF 의 각 도곽을 A3 벡터 PDF 한 장으로 출력"""
    sys.path.insert(0, str(HERE.parent / "backend"))
    import fitz
    import numpy as np
    from app.engine.cad import read_cad
    from app.engine.sheets import split_sheets
    raw = read_cad(dxf, Path("/tmp"))[0]
    doc = fitz.open()
    font = "/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc"
    k = 72 / 25.4 / 100
    ft = fitz.Font(fontfile=font, fontindex=1) if False else fitz.Font("korea")
    for s in split_sheets(raw):
        x0, y0, x1, y1 = s.box
        pg = doc.new_page(width=1190.55, height=841.89)
        tr = lambda P: np.column_stack([(P[:, 0] - x0) * k, 841.89 - (P[:, 1] - y0) * k])  # noqa: E731,B023
        sh = pg.new_shape()
        cur = None
        for p in sorted([p for p in s.prims if p.k != "x"], key=lambda p: (p.sty, p.k == "f")):
            Q = [fitz.Point(*v) for v in tr(p.pts)]
            if p.k == "c":
                sh.draw_circle(fitz.Point(*tr(np.array([p.c]))[0]), p.r * k)
            elif p.k == "a":
                sh.draw_polyline(Q)
            else:
                sh.draw_polyline(Q)
            lay = raw.styles[p.sty]["layer"]
            lw = 0.5 if "벽체" in lay or "기둥" in lay else 0.25
            sh.finish(color=(0, 0, 0), fill=(0, 0, 0) if p.k == "f" else None, width=lw, closePath=p.k in ("p", "f"))
        sh.commit()
        for t in s.texts:
            fs = t.h * k * 1.25
            w = ft.text_length(t.s, fs)
            px, py = (t.x - x0) * k, 841.89 - (t.y - y0) * k
            if abs(math.sin(t.ang)) > 0.7:
                pg.insert_text((px + fs * 0.33, py + w / 2), t.s, fontsize=fs, fontname="korea", rotate=90)
            else:
                pg.insert_text((px - w / 2, py + fs * 0.33), t.s, fontsize=fs, fontname="korea")
    doc.save(pdf, deflate=True)
    if scan:
        import cv2
        d2 = fitz.open()
        rng = np.random.default_rng(3)
        for i, pg in enumerate(doc):
            pm = pg.get_pixmap(dpi=200, colorspace=fitz.csGRAY)
            im = np.frombuffer(pm.samples, np.uint8).reshape(pm.height, pm.width).copy()
            a = [0.6, -0.5, 0.35, -0.8][i % 4]
            M = cv2.getRotationMatrix2D((im.shape[1] / 2, im.shape[0] / 2), a, 1)
            im = cv2.warpAffine(im, M, (im.shape[1], im.shape[0]), flags=cv2.INTER_AREA, borderValue=255)
            im = cv2.GaussianBlur(im, (3, 3), 0.6)
            im = np.clip(im.astype(float) + rng.normal(0, 7, im.shape), 0, 255).astype(np.uint8)
            ok, buf = cv2.imencode(".jpg", im, [cv2.IMWRITE_JPEG_QUALITY, 80])
            q = d2.new_page(width=1190.55, height=841.89)
            q.insert_image(q.rect, stream=buf.tobytes())
        d2.save(scan)


def make_rev(out: Path):
    """설계변경본: 사무실 콘센트 이동·추가·삭제 등 변경 내역이 알려진 도면"""
    changes = []
    base = devices
    def dev2(floor):
        D = base(floor)
        if floor == 1:
            for d in D:
                if d["sheet"] == "전열" and d["type"] == "outlet" and (d["x"], d["y"]) == (700, 100):
                    d["x"] = 1500; changes.append(("moved", "outlet", 1500, 100))
                if d["sheet"] == "전등" and d["type"] == "led_panel" and (d["x"], d["y"]) == (22400, 2850):
                    d["type"], d["p"] = "downlight", {"dia": 150}; changes.append(("changed", "downlight", 22400, 2850))
            D = [d for d in D if not (d["sheet"] == "전열" and (d["x"], d["y"]) == (26300, 2850))]
            changes.append(("removed", "outlet", 26300, 2850))
            D.append(dict(sheet="전열", type="outlet", p={"gang": 2, "ground": True}, x=23800, y=100, a=90, circ="R2", floor=1, id="1-new-1"))
            changes.append(("added", "outlet", 23800, 100))
        return D
    globals()["devices"] = dev2
    try:
        t = make_A(out)
    finally:
        globals()["devices"] = base
    return t, sorted(set(changes))


if __name__ == "__main__":
    o = HERE / "out"
    o.mkdir(exist_ok=True)
    tA = make_A(o / "A_관리동_전체도면.dxf")
    json.dump(tA, open(o / "truth_A.json", "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    tB = make_B(o / "B")
    json.dump(tB, open(o / "truth_B.json", "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    tR, ch = make_rev(o / "R_관리동_설계변경.dxf")
    json.dump({"devices": tR, "changes": ch}, open(o / "truth_R.json", "w", encoding="utf-8"), ensure_ascii=False, indent=0)
    to_pdf(o / "A_관리동_전체도면.dxf", o / "C_관리동_벡터.pdf", o / "D_관리동_스캔.pdf")
    print(len(tA), len(tB), len(tR), ch)
