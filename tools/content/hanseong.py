"""두 번째 도시 '한성'의 배치·스테이지·바닥 메시를 만든다.

  python3 tools/content/hanseong.py

원주 생성기(wonju.py)의 도구(배치, 스테이지 정의, 빈 땅 채우기, 바닥 메시)를 그대로 쓰고
도로망·강·건물·스테이지만 이 파일에서 새로 정한다. 새 도시를 더 만들 때는 이 파일을 복사해 고치면 된다.
"""
import json
import os

import wonju as W
from wonju import E, L, RP, SW, Stage, place

W.CITY = "hanseong"
W.rnd.seed(2077)
W.ROADS[:] = [
    ("avenue", (-262, 0), (340, 0), 14),
    ("south", (-262, -110), (206, -110), 10),
    ("north", (-262, 110), (206, 110), 10),
    ("v1", (-200, -206), (-200, 176), 10),
    ("v2", (-100, -206), (-100, 176), 10),
    ("v3", (0, -206), (0, 176), 10),
    ("v4", (100, -206), (100, 176), 10),
    ("river", (200, -206), (200, 176), 10),
]
W.RIVER_X = (232, 292)
W.HILLS = ((-60, 420, 230, 150, 90), (220, 400, 190, 120, 70), (-330, 350, 170, 95, 60), (520, 260, 170, 90, 60), (560, -40, 160, 60, 50),
           (-430, 80, 150, 55, 40), (-420, -190, 150, 45, 40), (0, -380, 200, 40, 50), (330, -360, 170, 45, 40))


def build_city():
    # 1 스테이지: 시장 거리
    d = "hd01"
    place("shop_row", -78, -24, 0, d, "a1"); place("shop_row", -50, -24, 0, d, "a2"); place("shop_row", -22, -24, 0, d, "a3")
    place("shop_row", -78, -84, 180, d, "a4"); place("convenience", -54, -84, 180, d, "a5"); place("villa", -32, -84, 180, d, "a6"); place("convenience", -14, -84, 180, d, "a7")
    # 2 스테이지: 아파트 숲
    d = "hd02"
    place("apartment", -66, 30, 0, d, "b1"); place("apartment_b", -66, 80, 180, d, "b2"); place("apartment_tall", -25, 56, 0, d, "b3")
    place("shop_row", -24, 22, 0, d, "b4"); place("convenience", -60, 56, 0, d, "b5")
    # 3 스테이지: 환상 간선
    d = "hd03"
    place("office", 28, 28, 0, d, "c1"); place("hotel", 70, 28, 0, d, "c2"); place("school", 50, 74, 180, d, "c3")
    # 4 스테이지: 종합병원
    d = "hd04"
    place("hospital", 34, -32, 0, d, "e1"); place("fire_station", 76, -24, 0, d, "e2"); place("police", 78, -86, 180, d, "e3")
    place("shop_row", 22, -90, 180, d, "e4"); place("villa", 48, -88, 180, d, "e5")
    # 5 스테이지: 공단
    d = "hd05"
    place("factory", -150, -150, 0, d, "f1"); place("warehouse", -50, -150, 0, d, "f2")
    place("shop_row", -170, -194, 180, d, "f3"); place("convenience", -130, -194, 180, d, "f4"); place("villa", -70, -194, 180, d, "f5"); place("villa_b", -40, -194, 180, d, "f6")
    # 6 스테이지: 도심
    d = "hd06"
    place("apartment_tall", 130, 30, 0, d, "g1"); place("office", 172, 26, 0, d, "g2"); place("mart", 150, 78, 180, d, "g3")
    place("hotel", 124, -24, 0, d, "g4"); place("office", 168, -26, 0, d, "g5"); place("apartment", 134, -86, 180, d, "g6"); place("shop_row", 176, -90, 180, d, "g7")
    # 아직 복구하지 못한 곳: 중앙역과 북쪽 업무 지구
    place("station", 50, 150, 0, "hf01", "station"); place("apartment_tall", -150, 146, 0, "hf01"); place("office", -60, 148, 0, "hf01"); place("hotel", 150, 148, 0, "hf01")
    # 전력 기반 시설(강 건너)
    place("substation", 340, 52, 180, "grid", "substation")
    place("tower", 366, 112, 20, "grid"); place("tower", 386, 190, 20, "grid"); place("tower", 404, 268, 20, "grid")
    W.PLANT_SITES.extend([
        {"id": "p1", "kind": "field", "x": 326, "z": -52, "rot": 0}, {"id": "p2", "kind": "field", "x": 358, "z": -52, "rot": 0},
        {"id": "p3", "kind": "field", "x": 390, "z": -52, "rot": 0}, {"id": "p4", "kind": "field", "x": 326, "z": -86, "rot": 0},
        {"id": "p5", "kind": "field", "x": 358, "z": -86, "rot": 0}, {"id": "p6", "kind": "field", "x": 390, "z": -86, "rot": 0},
        {"id": "r1", "kind": "river", "x": 262, "z": -150, "rot": 0}, {"id": "r2", "kind": "river", "x": 262, "z": 120, "rot": 0},
    ])
    W.DISTRICTS.extend([
        {"id": "hd01", "stage": 1, "rect": [-93, -103, -7, -7]},
        {"id": "hd02", "stage": 2, "rect": [-93, 7, -7, 103]},
        {"id": "hd03", "stage": 3, "rect": [7, 7, 93, 103]},
        {"id": "hd04", "stage": 4, "rect": [7, -103, 93, -7]},
        {"id": "hd05", "stage": 5, "rect": [-193, -206, -7, -117]},
        {"id": "hd06", "stage": 6, "rect": [107, -103, 193, 103]},
        {"id": "grid", "stage": 0, "rect": [300, -110, 420, 300]},
    ])
    W.street_furniture()
    place("bus_stop", -150, -9.8, 0, ""); place("bus_stop", -50, 9.8, 180, ""); place("bus_stop", 50, -9.8, 0, ""); place("bus_stop", 150, 9.8, 180, "")


def build_stages():
    out = []

    # 1. 시장 거리 — 상가는 집보다 전기를 훨씬 많이 쓴다. 큰 변압기 한 대와 굵은 저압선으로 나눠 보낸다
    s = Stage(1, "hd01", 0, 4000, 500)
    s.node("src", "source", (-93.5, -55), cap=400, level="mv")
    s.node("q1", "slot", (-70, -55)); s.node("q2", "slot", (-44, -55)); s.node("q3", "slot", (-20, -55))
    for h in ("a1", "a2", "a3", "a4", "a5", "a6", "a7"):
        s.load(h)
    s.o["wires"] = ["lv", "lvh", "mv"]; s.o["equips"] = ["pole", "tx100", "tx300"]
    best = s.solution(E("q2", "tx300"), E("q1", "pole"), E("q3", "pole"), L("src", "q2", "mv"), L("q2", "q1", "lvh"), L("q2", "q3", "lvh"),
                      L("q1", "a1"), L("q1", "a4"), L("q2", "a2"), L("q2", "a5"), L("q3", "a3"), L("q3", "a6"), L("q3", "a7"))
    s.o["budget"] = best + 1500
    s.stars({"type": "budget", "max": best + 150}, {"type": "maxUtil", "max": 0.9})
    s.o["hints"] = ["hint.transformer", "hint.capacity"]
    out.append(s)

    # 2. 아파트 숲 — 간선 두 개의 용량 안에서 아파트를 나눠 맡긴다. 아파트는 특고압을 직접 받는다
    s = Stage(2, "hd02", 0, 5000, 650)
    s.node("fa", "source", (-93.5, 55), cap=350, level="mv"); s.node("fb", "source", (-6.5, 40), cap=400, level="mv")
    s.node("w1", "slot", (-72, 52)); s.node("w2", "slot", (-46, 50)); s.node("t1", "slot", (-24, 34)); s.node("t2", "slot", (-50, 100))
    s.load("b1", level="mv"); s.load("b2", level="mv"); s.load("b3", level="mv"); s.load("b4"); s.load("b5")
    s.o["wires"] = ["lv", "lvh", "mv"]; s.o["equips"] = ["pole", "tx50", "tx100"]
    best = s.solution(E("w1", "tx50"), E("t1", "tx50"), L("fa", "w1", "mv"), L("w1", "b1", "mv"), L("w1", "b2", "mv"), L("w1", "b5"),
                      L("fb", "b3", "mv"), L("fb", "t1", "mv"), L("t1", "b4"))
    s.o["budget"] = best + 1200
    s.stars({"type": "budget", "max": best + 200}, {"type": "maxUtil", "max": 0.95})
    s.o["hints"] = ["hint.mv", "hint.feeder"]
    out.append(s)

    # 3. 환상 간선 — 고장 구간을 떼어 내고 반대쪽 간선으로 돌린다. 그런데 반대쪽 용량이 모자라다
    s = Stage(3, "hd03", 1500, 6000, 800)
    s.node("fa", "source", (6.5, 45), cap=250, level="mv"); s.node("fb", "source", (93.5, 45), cap=200, level="mv")
    s.node("r1", "pole", (14, 45)); s.node("r2", "pole", (50, 45)); s.node("r3", "pole", (86, 45))
    s.node("txs", "transformer", (38, 47), equip="tx100", cap=100)
    s.line("f1", "fa", "r1", "mv"); s.line("bad", "r1", "r2", "mv", "fault", "closed"); s.line("l2", "r2", "r3", "mv", "ok", "closed")
    s.line("tie", "fb", "r3", "mv", "ok", "open"); s.line("f5", "r2", "txs", "mv")
    s.load("c1", level="mv"); s.load("c2", level="mv"); s.load("c3")
    s.line("sv1", "r1", "c1", "mv"); s.line("sv2", "r3", "c2", "mv"); s.line("sv3", "txs", "c3", "lvh")
    s.o["wires"] = ["mv"]
    best = s.solution(SW("bad"), SW("tie"), SW("l2"), L("r1", "txs", "mv"))
    s.solution(RP("bad"), SW("tie"))
    s.stars({"type": "budget", "max": best + 60}, {"type": "noRepair", "max": 0})
    s.o["hints"] = ["hint.fault", "hint.switch", "hint.feeder"]
    out.append(s)

    # 4. 종합병원 — 병원·소방서·경찰서가 먼저다. 간선이 모자란 만큼은 비상발전기가 맡는다(제한 시간)
    s = Stage(4, "hd04", 0, 7000, 950, 200)
    s.node("src", "source", (6.5, -62), cap=300, level="mv")
    s.node("j1", "pole", (20, -62)); s.node("jt", "transformer", (64, -52), equip="tx50", cap=50)
    s.line("f1", "src", "j1", "mv"); s.line("f2", "j1", "jt", "mv")
    s.node("g1", "slot", (62, -76)); s.node("g2", "slot", (34, -80)); s.node("g3", "slot", (86, -60))
    s.load("e1", level="mv"); s.load("e2"); s.load("e3"); s.load("e4", required=False); s.load("e5", required=False)
    s.o["wires"] = ["lv", "lvh", "mv"]; s.o["equips"] = ["gen100", "pole"]
    best = s.solution(L("j1", "e1", "mv"), L("jt", "e2"), E("g1", "gen100"), E("g2", "pole"), L("g1", "e3"), L("g1", "e5"), L("g1", "g2"), L("g2", "e4"))
    s.solution(L("j1", "e1", "mv"), L("jt", "e2"), E("g1", "gen100"), L("g1", "e3"))
    s.o["budget"] = best + 900
    s.stars({"type": "budget", "max": best + 150}, {"type": "optional", "max": 0}, {"type": "time", "max": 150})
    s.o["hints"] = ["hint.priority", "hint.generator", "hint.time"]
    out.append(s)

    # 5. 공단 — 공장과 물류창고는 특고압을 직접 받는다. 특고압선 재고가 빠듯하다
    s = Stage(5, "hd05", 0, 8500, 1100)
    s.node("src", "source", (-100, -122), cap=800, level="mv")
    s.node("k1", "slot", (-112, -150)); s.node("k2", "slot", (-112, -184)); s.node("k3", "slot", (-150, -182)); s.node("k4", "slot", (-88, -150)); s.node("k5", "slot", (-58, -178))
    s.load("f1", level="mv"); s.load("f2", level="mv"); s.load("f3"); s.load("f4"); s.load("f5"); s.load("f6")
    s.o["wires"] = ["lv", "lvh", "mv"]; s.o["equips"] = ["pole", "tx50", "tx100", "tx300"]
    ops = [E("k1", "pole"), E("k3", "tx100"), E("k4", "pole"), E("k5", "tx50"), L("src", "f1", "mv"), L("src", "k1", "mv"), L("k1", "k3", "mv"),
           L("src", "k4", "mv"), L("k4", "f2", "mv"), L("k4", "k5", "mv"), L("k3", "f3"), L("k3", "f4"), L("k5", "f5"), L("k5", "f6")]
    best = s.solution(*ops)
    mv_len = sum(s.dist(o["a"], o["b"]) for o in ops if o["op"] == "line" and o["wire"] == "mv")
    lv_len = sum(s.dist(o["a"], o["b"]) for o in ops if o["op"] == "line" and o["wire"] == "lv")
    s.o["stock"] = {"mv": round(mv_len + 10), "lv": round(lv_len + 20)}
    s.o["budget"] = best + 1500
    s.stars({"type": "budget", "max": best + 200}, {"type": "wire", "max": round(mv_len + lv_len + 8)})
    s.o["hints"] = ["hint.wire", "hint.mv"]
    out.append(s)

    # 6. 도심 대정전 — 간선 셋, 고장 하나. 큰 건물을 용량에 맞게 나눠 맡기고 길 건너까지 선을 끌어간다(제한 시간)
    s = Stage(6, "hd06", 0, 12000, 1500, 300)
    s.node("fa", "source", (106.5, 50), cap=550, level="mv"); s.node("fb", "source", (193.5, -50), cap=450, level="mv"); s.node("fc", "source", (150, -103.5), cap=350, level="mv")
    s.node("n1", "pole", (116, 50)); s.node("n2", "pole", (150, 50)); s.node("n3", "pole", (186, 50))
    s.node("s1", "pole", (186, -50)); s.node("s2", "pole", (150, -54)); s.node("s3", "pole", (116, -54))
    s.line("a1", "fa", "n1", "mv"); s.line("a2", "n1", "n2", "mv"); s.line("a3", "n2", "n3", "mv")
    s.line("b1", "fb", "s1", "mv"); s.line("bad", "s1", "s2", "mv", "fault", "closed"); s.line("b3", "s2", "s3", "mv")
    s.line("tie", "fc", "s2", "mv", "ok", "open")
    s.node("x1", "slot", (190, -10)); s.node("x2", "slot", (170, -72)); s.node("x3", "slot", (110, 6.5))
    s.load("g1", level="mv"); s.load("g2", level="mv"); s.load("g3", level="mv"); s.load("g4", level="mv"); s.load("g5", level="mv"); s.load("g6", level="mv")
    s.load("g7", required=False)
    s.o["wires"] = ["lv", "lvh", "mv"]; s.o["equips"] = ["pole", "tx50", "tx100"]
    best = s.solution(SW("bad"), SW("tie"), L("n1", "g1", "mv"), L("n1", "g3", "mv"), E("x1", "pole"), L("s1", "x1", "mv"), L("x1", "g2", "mv"), L("s1", "g5", "mv"),
                      L("s3", "g4", "mv"), L("s2", "g6", "mv"), E("x2", "tx50"), L("s2", "x2", "mv"), L("x2", "g7"))
    s.solution(SW("bad"), SW("tie"), L("n1", "g1", "mv"), L("n2", "g3", "mv"), E("x1", "pole"), L("s1", "x1", "mv"), L("x1", "g2", "mv"), L("s1", "g5", "mv"),
               L("s3", "g4", "mv"), L("s2", "g6", "mv"))
    s.o["budget"] = best + 2000
    s.stars({"type": "budget", "max": best + 250}, {"type": "optional", "max": 0}, {"type": "time", "max": 220})
    s.o["hints"] = ["hint.feeder", "hint.fault", "hint.optional"]
    out.append(s)
    return W.write_stages(out)


def main():
    build_city()
    stages = build_stages()
    mid = ["villa", "villa_b", "shop_row", "convenience", "villa"]
    high = ["apartment_b", "office", "shop_row", "apartment", "hotel", "villa", "apartment_tall"]
    W.ZONES = [((-258, -206, -207, 178), mid), ((-193, -103, -107, 103), high), ((-193, 117, 193, 178), high), ((7, -206, 193, -117), high),
               ((-193, -206, -7, -117), mid), ((207, -206, 224, 178), mid)]
    W.TREE_AREA = (-262, -210, 224, 180)
    W.fill_city(stages)
    W.build_ground("hanseong_ground")
    city = {
        "id": "hanseong", "name": "city.hanseong", "country": "kr", "bounds": list(W.BOUNDS), "instances": W.INST, "districts": W.DISTRICTS,
        "roads": [{"name": n, "a": list(a), "b": list(b), "width": w} for (n, a, b, w) in W.ROADS],
        "rail": {"z": list(W.RAIL_Y), "x0": W.BOUNDS[0], "x1": W.BOUNDS[2]},
        "stages": [s.o["id"] for s in stages],
        "camera": {"x": 0, "z": 0, "distance": 540, "yaw": 38, "pitch": 40},
        "ground": "hanseong_ground",
        "plantSites": W.PLANT_SITES,
        "feeder": {"from": 222, "to": -250, "z": 9.4, "skip": W.cross_x()},
    }
    d = os.path.join(W.ROOT, "Assets", "Data", "Cities", "Resources", "Cities")
    with open(os.path.join(d, "hanseong.json"), "w", encoding="utf-8") as f:
        json.dump(city, f, ensure_ascii=False, separators=(",", ":"))
    print("city instances", len(W.INST), "districts", len(W.DISTRICTS))


if __name__ == "__main__":
    main()
