"""말로 고치기: 사용자가 적은 한국어 문장을 실제 수정으로 바꾼다.

도면도 문장도 밖으로 보내지 않는다(외부 AI 를 부르지 않고 이 서버·이 PC 안에서만 해석한다).
결과는 두 가지다.
  edits    기구·회로를 바로 고친다(되돌리기 한 번에 통째로 취소)
  answers  층·축척·천장고·기호 뜻처럼 도면 해석이 달라지는 것 → 저장하고 다시 분석
알아듣지 못하면 지어내지 않고 무엇이 필요한지 되묻는다.
"""
from __future__ import annotations

import math
import re
from collections import Counter

from . import kb
from .kb import jo
from .place import FloorGeo
from .sheets import OUT, TYPES, floor_name, floor_of, floors_of

LIGHT, FIRE, CAM, SPK = "조명기구", "감지기", "CCTV", "스피커"
# (정규식, 종류, 묶음 이름) — 앞에 있는 것이 먼저. 종류가 None 이면 여러 종류를 아우르는 말
WORDS = [
    (r"바닥\s*콘센트|플로어\s*콘센트", "floor_outlet", None), (r"시스템\s*박스", "system_box", None),
    (r"(?:통신|랜|LAN|인터넷|데이터|네트워크|정보통신)\s*(?:콘센트|아웃렛|아울렛|단자(?!함)|포트|인출구|수구)|RJ-?45", "data_outlet", None), (r"전화\s*(?:콘센트|아웃렛|아울렛|단자(?!함)|인출구|수구)", "tel_outlet", None), (r"(?:TV|티비|텔레비전)\s*(?:콘센트|아웃렛|아울렛|단자(?!함)|유니트|유닛|수구)", "tv_outlet", None),
    (r"콘센트", "outlet", None), (r"(?:네트워크|스위칭|POE|PoE)\s*(?:스위치|허브)|허브", "net_switch", None), (r"스위치|점멸기", "switch", None),
    (r"(?:LED\s*)?평판\s*(?:등|조명)|엣지등|면\s*조명", "led_panel", None), (r"형광등|직관등|라인\s*(?:등|조명)|바등|레이스웨이등", "led_bar", None), (r"다운\s*라이트|매입등", "downlight", None), (r"직부등|천장등|원형등|방등", "surface_light", None), (r"센서등|감지등", "sensor_light", None), (r"펜던트\s*(?:등|조명)?|걸이등", "pendant", None),
    (r"벽부등|벽등|브라켓\s*(?:등|조명)?", "wall_light", None), (r"비상\s*조명등?|비상등", "emergency_light", None), (r"(?:피난구|통로|거실)?\s*유도등", "exit_sign", None), (r"투광등", "floodlight", None), (r"보안등|가로등|외등|정원등", "pole_light", None),
    (r"조명\s*기구|조명|전등|등기구|램프|(?<![가-힣])등(?=\s|$|을|은|이|도|만|들)", None, LIGHT),
    (r"분전반|분전함|판넬|두꺼비집", "panel", None), (r"배전반|수배전반", "switchboard", None), (r"MCC|동력\s*제어반|제어반", "mcc", None), (r"차단기함?", "breaker", None), (r"전력량계함?|계량기함?", "meter", None),
    (r"돔\s*(?:카메라|CCTV)|(?:카메라|CCTV)\s*돔|돔형", "cctv_dome", None), (r"(?:불릿|총알|박스)형?\s*(?:카메라|CCTV)", "cctv_bullet", None), (r"PTZ\s*(?:카메라|CCTV)?|스피드\s*돔|회전형\s*카메라", "cctv_ptz", None), (r"CCTV\s*함체|카메라\s*함체", "cctv_box", None), (r"CCTV|씨씨티비|카메라", None, CAM),
    (r"천[장정]\s*스피커|매입\s*스피커", "speaker_ceiling", None), (r"벽(?:부|걸이)?\s*스피커", "speaker_wall", None), (r"컬럼\s*스피커", "speaker_column", None), (r"스피커", None, SPK), (r"음량\s*조절기|볼륨", "volume", None), (r"앰프", "amp", None),
    (r"연기\s*감지기|연감지기", "smoke", None), (r"(?:열|차동식|정온식)\s*감지기|차동식|정온식", "heat", None), (r"감지기", None, FIRE), (r"발신기|소화전", "fire_bell", None), (r"(?:화재)?\s*수신기", "fire_panel", None), (r"시각\s*경보기|경종|사이렌|싸이렌", "siren", None),
    (r"비상벨|호출벨|호출\s*버튼", "em_bell", None), (r"카드\s*리더기?|카드키|리더기", "card_reader", None), (r"퇴실\s*버튼", "exit_button", None), (r"전기정|전자정", "elock", None), (r"인터폰|월패드|비디오폰|도어폰", "intercom", None), (r"출입\s*통제기?", "access_ctrl", None),
    (r"방송\s*단자함", "bc_terminal", None), (r"MDF", "mdf", None), (r"IDF", "idf", None), (r"(?:통신)?\s*단자함", "terminal", None), (r"랙|RACK", "rack", None), (r"무선\s*(?:AP|공유기)|와이파이|(?<![A-Z])AP(?![A-Z])|공유기", "ap", None), (r"NVR|DVR|녹화기", "nvr", None), (r"모니터", "monitor", None),
    (r"풀\s*박스", "pullbox", None), (r"조인트\s*박스|정션\s*박스|접속함", "jbox", None), (r"아웃렛\s*박스|아울렛\s*박스", "outlet_box", None), (r"접지\s*(?:단자|봉|함)|(?<![가-힣])접지(?=\s|$|야|로|를|다)", "ground", None), (r"전동기|모터|펌프", "motor", None), (r"환풍기|환기팬|팬", "fan", None), (r"에어컨|냉난방기", "aircon", None), (r"맨홀|핸드홀|수공", "manhole", None),
]
WORDS = [(re.compile(a, re.I), t, g) for a, t, g in WORDS]
GROUP = {LIGHT: lambda d: d["group"] == "조명기구", FIRE: lambda d: d["type"] in ("smoke", "heat"), CAM: lambda d: d["type"].startswith("cctv_") and d["type"] not in ("cctv_box", "cctv_pole"), SPK: lambda d: d["type"].startswith("speaker")}
DEFAULT = {LIGHT: "surface_light", FIRE: "smoke", CAM: "cctv_dome", SPK: "speaker_ceiling"}
TYPO = [(r"콘[센샌쎈셴][트드뜨터]|콘세트|컨센트|콘쎈트|콘센(?=\s|$|을|은|이)", "콘센트"), (r"스[위윗뤼][치찌취지]|스윗치|스위취", "스위치"), (r"스[피삐][커카]", "스피커"), (r"다운나이트|다운라잇", "다운라이트"), (r"감찌기|감지끼", "감지기"), (r"씨씨티[비브]|시시티[비브]|cc\s?tv", "CCTV"), (r"분전판", "분전반"), (r"노피|노이(?=\s*\d)", "높이"), (r"되돌[려리러]", "되돌려"), (r"천정", "천장"), (r"바꺼|바꼬|바꾸어|바꿔", "바꿔"), (r"지워|지어(?=\s*줘)|지우", "지워"), (r"옴겨|옮겨|옮기", "옮겨"), (r"옥 외", "옥외")]
KN = {"한": 1, "두": 2, "세": 3, "네": 4, "다섯": 5, "여섯": 6, "일곱": 7, "여덟": 8, "아홉": 9, "열": 10}
THIS = r"이거|이것|이건|이게|요거|요건|요게|저거|저건|그거|그건|그게|이놈|이\s*(?:동그라미|원|네모|세모|사각형|삼각형|기호|그림|표시|기구|심벌|심볼|도형|부분|자리|곳|데|위치|스위치|콘센트|조명|등|카메라|스피커|감지기|단자함|분전반|박스|장비)|선택한|고른|누른|찍은|표시한|표시된|표시되어|여기|거기"
SYM = r"동그라미|원(?=\s|은|이|을|모양)|네모|세모|사각형|삼각형|기호|심벌|심볼|그림|도형|표시"
ALL = r"전부|모두|다(?=\s|$)|전체|싹|일괄|같은\s*(?:기호|거|것|모양|그림)|똑같은"
NUM = r"(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(mm|㎜|밀리(?:미터)?|미리|cm|㎝|센[치티](?:미터)?|m(?![a-z])|미터|메타|메다)?"
DEV_NO = re.compile(r"[A-Z]{1,4}-?B?\d{2,4}[A-Z]?", re.I)


DG = {"일": 1, "이": 2, "삼": 3, "사": 4, "오": 5, "육": 6, "칠": 7, "팔": 8, "구": 9}


def norm(q):
    s = re.sub(r"\s+", " ", q.replace("\u200b", "").strip())
    for a, b in TYPO:
        s = re.sub(a, b, s, flags=re.I)
    s = re.sub(r"(?<![가-힣])([일이삼사오육칠팔구])층", lambda m: f"{DG[m[1]]}층", s)
    d = "[일이삼사오육칠팔구]"                                     # '천이백', '삼백' 같은 한글 숫자
    s = re.sub(rf"(?<![가-힣])({d}?천)?\s?({d}?백)?({d}?십)?(?=\s*(?:으로|로|에|미리|밀리|mm|cm|센|짜리|\s|$))", lambda m: str(sum((DG.get(x[0], 1) * k) for x, k in zip(m.groups(), (1000, 100, 10)) if x)) if m[1] or m[2] else m[0], s)
    return s


FLOOR_WORD = re.compile(r"지하\s*\d+\s*층|(?:지상\s*)?\d{1,2}\s*층|(?<![A-Z\d])B\d\s*F?(?![A-Z\d])|(?<![\d.])\d{1,2}F(?![A-Z])", re.I)


def chop(x):
    """'콘센트 높이 300 스위치 높이 1200', '1층 2.4 2층 2.6' 처럼 이어 쓴 문장을 나눈다"""
    for P in ([t[0] for t in types_in(x)], [m.start() for m in FLOOR_WORD.finditer(x)]):
        y = FLOOR_WORD.sub(lambda m: "_" * len(m[0]), x)
        N = [m.start() for m in re.finditer(NUM, y)]
        for a, b in zip(P, P[1:]):
            if any(a < n < b for n in N) and any(n > b for n in N):
                return [x[:b].strip()] + chop(x[b:].strip())
    return [x]


def mm(m, lo=None):
    """숫자+단위 → mm. 단위가 없으면 크기로 짐작한다(10 미만 m, 250 이하 cm, 그 밖 mm)"""
    v = float(m[1].replace(",", ""))
    u = (m[2] or "").lower()
    if u in ("mm", "㎜") or u.startswith(("밀리", "미리")):
        return v
    if u in ("cm", "㎝") or u.startswith("센"):
        return v * 10
    if u:
        return v * 1000
    return v * 1000 if v < 10 and v > 0 else v * 10 if v <= 250 else v


def types_in(s):
    """문장에 나온 기구 이름들 → [(시작, 끝, 종류, 묶음)]"""
    used, out = [], []
    for rx, t, g in WORDS:
        for m in rx.finditer(s):
            if not any(a < m.end() and m.start() < b for a, b in used):
                used.append((m.start(), m.end()))
                out.append((m.start(), m.end(), t, g))
    return sorted(out)


def params_in(s, t):
    p = {}
    m = re.search(r"([1-6]|한|두|세|네)\s*구(?![가-힣])|([1-6]|한|두|세|네)\s*구(?=짜리|로|형|야|용|\s)", s)
    if m and t in ("switch", "outlet", "data_outlet", "tel_outlet", "tv_outlet", "floor_outlet", "system_box", None):
        v = m[1] or m[2]
        p["gang"] = KN.get(v) or int(v)
    if t in ("switch", None):
        m = re.search(r"([34]|삼|사)\s*로(?=\s|$|스위치|야|점)", s)
        if m and not re.search(r"\d[34]\s*로", s):
            p["way"] = {"삼": 3, "사": 4}.get(m[1]) or int(m[1])
    if t in ("outlet", None):
        if re.search(r"방수|방우|(?<![A-Z])WP(?![A-Z])", s, re.I):
            p["wp"] = True
        if re.search(r"접지(?:형|극)", s):
            p["ground"] = True
        if re.search(r"대기\s*전력", s):
            p["standby"] = True
        if re.search(r"전용", s):
            p["dedicated"] = True
    return p


def name_of(t, p=None):
    return kb.disp(t, p) if p else kb.CATALOG.get(t, kb.CATALOG["unknown"])[0]


class Command:
    def __init__(self, M, ctx=None):
        self.M, self.c = M, ctx or {}
        self.dev = [d for d in M["devices"] if not d.get("deleted")]
        self.D = {d["id"]: d for d in M["devices"]}
        self.F = {f["id"]: f for f in M["floors"]}
        self.S = {s["id"]: s for s in M["sheets"]}
        self.edits, self.ans, self.said, self.seen, self.hit, self.need, self.sug, self.act, self.fl = [], {}, [], [], [], [], [], None, None
        self.geo, self.q = {}, ""

    # ------------------------------------------------------------ 대상 찾기
    def G(self, f):
        if f not in self.geo:
            self.geo[f] = FloorGeo(self.F[f])
        return self.geo[f]

    def floors(self, s):
        """문장에 나온 층 → [id] (없으면 [])"""
        if re.search(r"(?:이|지금|현재|보이는)\s*층", s) and self.c.get("floor"):
            return [self.c["floor"]]
        L = []
        for m in re.finditer(r"지하\s*\d+\s*층|(?:지상\s*)?\d{1,2}\s*층|\bB\d\s*F?\b|\b\d{1,2}F\b|옥상|옥탑|지붕|옥외|외부(?=\s|에)", s):
            f = OUT if m[0].startswith("외부") else floor_of(m[0])
            if f is not None and f not in L:
                L.append(f)
        fs = floors_of(s)
        return L if len(L) >= len(fs) else fs

    def rooms(self, s, fl=()):
        k = re.sub(r"\s", "", s)
        L = []
        for f in self.M["floors"]:
            if fl and f["id"] not in fl:
                continue
            for r in f["rooms"]:
                n = re.sub(r"\s", "", r["name"] or "")
                b = re.sub(r"[(\[].*$|[-_]?\d+$", "", n)
                w = len(n) if len(n) >= 2 and n in k else len(b) if len(b) >= 2 and b in k else 0
                if w:
                    L.append((w, f["id"], r))
        m = max((q[0] for q in L), default=0)
        return [(f, r) for n, f, r in L if n == m]

    def tapped(self):
        """사용자가 화면에서 누른 자리"""
        t = self.c.get("tap")
        if not t:
            return None
        if t.get("sheet") and t.get("floor") is None:
            for f in self.M["floors"]:
                q = next((x for x in f["sheets"] if x["id"] == t["sheet"]), None)
                if q:
                    return {"floor": f["id"], "x": t["x"] + q["dx"], "y": t["y"] + q["dy"], "sheet": t["sheet"]}
            return None
        return t if t.get("floor") in self.F else None

    def picked(self, reach=450):
        """선택한 기구, 없으면 누른 자리 바로 옆 기구"""
        d = self.D.get(self.c.get("sel") or "")
        if d and not d.get("deleted"):
            return d
        t = self.tapped()
        if t:
            L = [(min(math.dist((q["sx"], q["sy"]), (t["x"], t["y"])), math.dist((q["x"], q["y"]), (t["x"], t["y"]))), q) for q in self.dev if q["floor"] == t["floor"]]
            b = min(L, key=lambda q: q[0], default=None)
            if b and b[0] < max(reach, 0.6 * b[1]["size"]):
                return b[1]
        return None

    def select(self, s, T, dest=None):
        """문장이 가리키는 기구들 → (목록, 설명). 가리키는 말이 없으면 (None, '')"""
        nos = {x.upper() for x in DEV_NO.findall(s)}
        L = [d for d in self.dev if d["no"].upper() in nos]
        if L:
            return L, ", ".join(d["no"] for d in L[:6])
        if re.search(r"방금|아까|직전", s) and self.c.get("last"):
            L = [self.D[i] for i in self.c["last"] if i in self.D and not self.D[i].get("deleted")]
            if L:
                return L, f"방금 고친 {len(L)}개"
        ex = re.search(r"(.+?)\s*(?:빼고|제외하고|말고|제외한|외에)\s", s)
        exs = ex[1] if ex else ""
        s2 = s[ex.end():] if ex else s
        if ex and not types_in(s2) and not self.floors(s2):
            s2 = s
        this = re.search(THIS, s2)
        flt = [t for t in types_in(s2) if t[:2] not in [d[:2] for d in (dest or [])]] if dest is not None else types_in(s2)
        fl = self.floors(s2)
        rm = self.rooms(s2, fl)
        same = re.search(r"같은\s*(?:기호|거|것|모양|그림)|똑같은", s2)
        if (this or same or (not flt and not fl and not rm and not re.search(ALL, s2))) and not (flt and (fl or rm) and not this):
            d = self.picked()
            if d:
                if same or (this and re.search(ALL, s2)) or (re.search(SYM, s2) and d["key"] and not re.search(r"하나|이것만|이거만|만\s", s2)):
                    if d["key"]:
                        L = [q for q in self.dev if q["key"] == d["key"]]
                        return L, "같은 기호" if len(L) > 1 else f"{d['no']} {d['name']}"
                return [d], f"{d['no']} {d['name']}"
            if this or same:
                return [], "?"
            return None, ""
        d = self.D.get(self.c.get("sel") or "")
        if flt and d and not d.get("deleted") and not fl and not rm and not exs and not re.search(ALL + r"|이\s*(?:방|실|층)|모든|확인|가정", s2) and any(d["type"] == t if t else GROUP[g](d) for _, _, t, g in flt):
            if sum(1 for q in self.dev if q["type"] == d["type"]) > 1:
                self.sug.append("전부: " + (self.q or s))             # 고른 기구가 있으면 그것만. 전부 바꾸는 말을 단추로 권한다
            return [d], f"{d['no']} {d['name']}"
        L, W = self.dev, []
        if fl:
            L = [d for d in L if d["floor"] in fl]
            W.append("·".join(floor_name(f) for f in fl))
        if rm:
            R = {r["id"] for _, r in rm}
            L = [d for d in L if d["room"] in R]
            W.append("·".join(dict.fromkeys(r["name"] for _, r in rm)) if len({r["name"] for _, r in rm}) < 4 else re.sub(r"[(\[].*$|[-_]?\d+$", "", rm[0][1]["name"]))
        elif re.search(r"이\s*방|이\s*실|방\s*안", s2):
            d = self.picked()
            if d and d["room"]:
                L = [q for q in L if q["room"] == d["room"]]
                W.append(d["roomName"] or "이 방")
        if flt:
            def ok(d):
                return any(d["type"] == t if t else GROUP[g](d) for _, _, t, g in flt)
            L = [d for d in L if ok(d)]
            p = params_in(s2, None) if dest is not None or not re.search(r"구로|구\s*짜리로", s2) else {}
            if p.get("gang") and not re.search(r"[1-6한두세네]\s*구\s*(?:짜리)?\s*(?:으)?로", s2):
                L = [d for d in L if d["p"].get("gang", 1) == p["gang"]]
                W.append(f"{p['gang']}구")
            W.append("·".join(dict.fromkeys(g or name_of(t) for _, _, t, g in flt)))
        if re.search(r"확인\s*(?:이)?\s*필요|불확실|미확인|확실하지|의심|애매", s2):
            L = [d for d in L if not d["sure"]]
            W.append("확인이 필요한 기구")
        if re.search(r"가정(?:한|된|값)", s2):
            L = [d for d in L if not d["zSure"]]
            W.append("높이를 가정한 기구")
        if not (fl or rm or flt or re.search(ALL + r"|확인|불확실|가정", s2)):
            return None, ""
        if exs:
            er = {r["id"] for _, r in self.rooms(exs)}
            et = types_in(exs)
            ef = self.floors(exs)
            L = [d for d in L if d["room"] not in er and d["floor"] not in ef and not any(d["type"] == t if t else GROUP[g](d) for _, _, t, g in et)]
            W.append(f"({exs.strip()} 제외)")
        if not flt and not re.search(r"기구|확인|가정", " ".join(W)):
            W.append("기구")
        return L, " ".join(w for w in W if w) or "모든 기구"

    def miss(self, w):
        if w == "?":
            self.need.append("어느 것인지 먼저 3D 화면이나 도면에서 눌러 고른 뒤, 같은 말을 다시 보내 주세요.")
            self.act = {"pick": True}
        else:
            self.need.append(f"{jo(w or '그 기구', '을', '를')} 도면에서 찾지 못했습니다. 층이나 기구 이름을 확인해 주세요.")

    def put(self, L, mk):
        for d in L:
            e = mk(d)
            if e:
                self.edits.append(e)
                self.hit.append(d["id"])

    # ------------------------------------------------------------ 한 토막 해석
    def one(self, s):
        for f in (self.name_cmd, self.sheet_cmd, self.space_cmd, self.circuit_cmd, self.add_cmd, self.move_cmd, self.height_cmd, self.status_cmd, self.delete_cmd, self.type_cmd, self.param_cmd, self.view_cmd):
            if f(s):
                return True
        return False

    # 도면 자체: 층·종류·축척·제외
    def sheet_of(self, s):
        k = re.sub(r"[\s()]", "", s)
        L = [q for q in self.M["sheets"] if q["title"] and len(re.sub(r"[\s()]", "", q["title"])) >= 3 and re.sub(r"[\s()]", "", q["title"]) in k]
        if L:
            m = max(len(q["title"]) for q in L)
            return [q for q in L if len(q["title"]) == m]
        m = re.search(r"(\d{1,3})\s*(?:쪽|페이지|번째\s*(?:장|도면))", s)
        if m:
            cur = self.S.get(self.c.get("sheet") or "")
            L = [q for q in self.M["sheets"] if q["page"] == int(m[1]) - 1 and (not cur or q["fid"] == cur["fid"])]
            if L:
                return L
        if re.search(r"(?:이|지금|현재|보이는|요)\s*(?:도면|페이지|장|그림|배치도|평면도)|(?:^|\s)도면(?:은|이|을)", s) and self.c.get("sheet") in self.S:
            return [self.S[self.c["sheet"]]]
        return []

    def sheet_cmd(self, s):
        m = re.search(r"(?:축척|스케일|scale)\D{0,8}?(?:1\s*[/:대]\s*)?(\d{2,4})(?!\d)|(?<!\d)1\s*[/:]\s*(\d{2,4})(?!\d)", s, re.I)
        if m and not types_in(s):
            den = int(m[1] or m[2])
            L = self.sheet_of(s) or ([self.S[self.c["sheet"]]] if self.c.get("sheet") in self.S else [])
            if not L:
                self.need.append("어느 도면의 축척인지 2D 도면에서 그 도면을 연 뒤 다시 말해 주세요.")
                return True
            for q in L:
                if q["kind"] == "pdf":
                    self.ans.setdefault("scales", {})[q["id"]] = 25.4 / 72 * den
                elif q["scale"]:
                    self.ans.setdefault("scales", {})[q["id"]] = q["mm"] * den / q["scale"]
                else:
                    self.need.append("이 도면은 용지 크기를 몰라 축척 숫자만으로는 맞출 수 없습니다. '거리 측정'으로 아는 길이를 확인해 주세요.")
                    return True
            self.said.append(f"'{L[0]['title'] or L[0]['file']}' 축척을 1/{den}{'로' if str(den)[-1] in '2459' else '으로'}")
            return True
        L = self.sheet_of(s)
        fl = self.floors(re.sub(r"(\S+층)\s*(?:이|은|는|가)?\s*아니(?:라|고)", r"\1을 ", s))
        if len(fl) == 2 and not (L and any(q["title"] and floors_of(q["title"]) and re.sub(r"[\s()]", "", q["title"]) in re.sub(r"[\s()]", "", s) for q in L)) and re.search(r"(?:으)?로\s*(?:바꿔|변경|고쳐|수정|해)|(?:은|는|이|가)\s*.*(?:이야|야|입니다|이다|다)\s*\.?$", s) and not types_in(s):
            a, b = fl
            L = [q for q in self.M["sheets"] if a in q["floors"]]
            if not L:
                self.miss(f"{floor_name(a)} 도면")
                return True
            for q in L:
                self.ans.setdefault("floors", {})[q["id"]] = [b if v == a else v for v in q["floors"]]
            self.said.append(f"{floor_name(a)} 도면 {len(L)}장을 {jo(floor_name(b), '으로', '로')}")
            return True
        if not L or (types_in(re.sub("|".join(re.escape(q["title"]) for q in L if q["title"]) or "$^", "", s)) and not re.search(r"(?:평면도|배치도|범례|계통도|결선도|도면)\s*(?:이야|야|입니다|임|이다|으로|로)", s)):
            return False
        rest = s
        for q in L:
            if q["title"]:
                rest = re.sub(r"\s*".join(map(re.escape, re.sub(r"\s", "", q["title"]))), " ", rest, count=1)
        nm = f"'{L[0]['title'] or L[0]['file']}'" + (f" 등 {len(L)}장" if len(L) > 1 else "")
        if re.search(r"빼|제외|무시|필요\s*없|쓰지\s*마|지워|삭제", rest):
            for q in L:
                self.ans.setdefault("floors", {})[q["id"]] = "x"
            self.said.append(f"{jo(nm, '을', '를')} 3D와 물량에서 제외")
            return True
        fl = self.floors(rest)
        t = next((t for t in TYPES if re.search(t[2], re.sub(r"도면", "평면도", rest) if re.search(r"(?:전등|전열|통신|소방|동력|방송|간선|CCTV)\s*도면", rest) else rest, re.I)), None)
        t = t if t and re.search(r"(?:평면도|배치도|범례|계통도|결선도|단면도|상세도|입면도|(?:전등|전열|통신|소방|동력|방송|간선|CCTV)\s*(?:설비\s*)?도면)", rest) else None
        if not fl and not t:
            return False
        W = []
        for q in L:
            if fl:
                self.ans.setdefault("floors", {})[q["id"]] = fl
            if t and fl != [OUT]:
                self.ans.setdefault("types", {})[q["id"]] = t[0]
        if fl:
            W.append("·".join(floor_name(f) for f in fl))
        if t and fl != [OUT]:
            W.append(t[0])
        if fl == [OUT]:
            W = ["옥외 도면"]
        self.said.append(f"{jo(nm, '을', '를')} {jo(' '.join(W), '으로', '로')}")
        return True

    def name_cmd(self, s):
        m = re.search(r"(?:이름|번호|명칭)(?:을|를|은|는)?\s*([A-Za-z0-9가-힣][A-Za-z0-9가-힣\-_/]{0,18}?)\s*(?:으로|로|이야|야|입니다)(?=\s|$|\.)", s)
        if not m or re.search(r"회로", s):
            return False
        L, w = self.select(s[: m.start()], None)
        if L is None:
            d = self.picked()
            L, w = ([d], d["no"]) if d else ([], "?")
        if len(L) != 1:
            if L:
                self.need.append(f"{w} {len(L)}개가 있습니다. 이름을 바꿀 기구 하나를 눌러 고른 뒤 다시 말해 주세요.")
            else:
                self.miss(w)
            return True
        self.put(L, lambda d: {"op": "no", "sig": d["sig"], "no": m[1]})
        self.said.append(f"{w} 이름을 {jo(m[1], '으로', '로')}")
        return True

    # 천장고·층고
    def space_cmd(self, s):
        m = re.search(r"(천장\s*고|천장\s*높이|반자\s*높이|천장고도?|층\s*고|층\s*높이)[^\d]{0,14}" + NUM, FLOOR_WORD.sub(lambda m: "_" * len(m[0]), s))
        if not m:
            return False
        v = mm((None, m[2], m[3]))
        k = "ceilings" if re.search(r"천장|반자", m[1]) else "storeys"
        if not (1800 <= v <= 30000):
            self.need.append(f"{m[1].replace(' ', '')} {v:,.0f}mm 는 너무 {'낮' if v < 1800 else '높'}습니다. 단위를 붙여 다시 적어 주세요. 예: 2700mm, 2.7m")
            return True
        fl = [f for f in (self.floors(s) or [f for f in self.F if f != OUT]) if f in self.F]
        for f in fl:
            self.ans.setdefault(k, {})[str(f)] = v
        self.said.append(f"{'·'.join(floor_name(f) for f in fl)} {'천장고' if k == 'ceilings' else '층고'}를 {v:,.0f}mm로")
        return True

    def circuit_cmd(self, s):
        if not re.search(r"회로", s) or not re.search(r"(?:이야|야|입니다|임|으로|로|번)\s*(?:바꿔|변경|수정|고쳐|해|연결|지정)?", s) or re.search(r"보여|몇|어디|\?", s):
            return False
        m = re.search(r"((?:LP|PP|EP|L|P|E|TB|MCC)-?[0-9]{0,3}[A-Z]?(?:-\d+)?)\s*(?:분전반)?(?:의)?\s*,?\s*([A-Z]{0,2}-?\d{1,3})?\s*(?:번)?\s*(?:회로)?", s, re.I)
        pn = re.search(r"((?:LP|PP|EP|MCC|TB)-?[0-9A-Z]{1,4})", s, re.I)
        t = s.replace(pn[1], " ") if pn else s
        c = re.search(r"(?<![A-Z\d])([LRPUSCE]-?\d{1,3})(?!\d)|(\d{1,3})\s*번", t, re.I)
        if not m and not c:
            return False
        cid = set(self.c.get("circ") or [])
        L, w = self.select(s, None)
        d = self.picked()
        for q in ([d] if d else []) + (L or []):
            cid |= set(q.get("circuits") or [])
        C = [q for q in self.M["circuits"] if q["id"] in cid]
        if not C:
            self.need.append(f"{d['no']} {d['name']}에 이어진 배선을 도면에서 찾지 못해 회로를 지정할 수 없습니다." if d else "어느 회로인지 먼저 그 회로의 기구를 눌러 고른 뒤 다시 말해 주세요.")
            self.act = None if d else {"pick": True}
            return True
        for q in C[:40]:
            self.edits.append({"op": "circuit", "key": q["ekey"], **({"panel": pn[1].upper()} if pn else {}), **({"circ": (c[1] or c[2]).upper()} if c else {})})
        self.hit += [x for q in C for x in q["devices"]]
        self.said.append(f"회로 {len(C)}개를 {jo(' '.join(x for x in (pn and pn[1].upper(), c and (c[1] or c[2]).upper()) if x), '으로', '로')}")
        return True

    # 추가
    def add_cmd(self, s):
        T = types_in(s)
        if not T or not re.search(r"추가|넣어|넣자|놓아|놔\s*줘|그려|만들어|배치해|설치해|달아|하나\s*더|더\s*있|있어야|빠졌|빠져|빠진|누락|안\s*나[왔와]", s) or re.search(r"높이.{0,12}(?:으)?로\s*(?:설치|달아|맞춰)", s) and not re.search(r"추가|넣어|여기", s) or re.search(r"\d\s*(?:mm|cm|m|센[치티]|미터|미리|밀리)?\s*(?:높이)?\s*(?:에|로|으로)\s*(?:설치|달아|맞춰)", s) and not re.search(r"추가|넣어|여기", s):
            return False
        if re.search(r"\?|몇", s):
            return False
        _, _, t, g = T[-1] if len(T) == 1 else T[-1]
        guess = t is None
        t = t or DEFAULT[g]
        p = params_in(s, t)
        m = re.search(r"(?<!\d)(\d{1,3})\s*(?:개|대|등|조|EA)|(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열)\s*(?:개|대)|하나", s, re.I)
        n = min(60, int(m[1]) if m and m[1] else KN.get(m[2], 1) if m and m[2] else 1)
        z = re.search(r"높이[^\d]{0,6}" + NUM, s)
        z = mm((None, z[1], z[2])) if z else None
        cat = kb.CATALOG[t]
        fl = self.floors(s)
        rm = self.rooms(s, fl)
        pts, temp, where = [], False, ""
        tap = self.tapped()
        o = self.offset(s)
        sel = self.picked()
        if re.search(r"여기|이\s*자리|이\s*곳|이\s*위치|거기|누른|찍은|고른\s*(?:자리|곳|위치)", s) and not rm:
            if tap:
                pts, where = [(tap["floor"], tap["x"], tap["y"])], "누른 자리"
            elif sel:
                pts, where = [(sel["floor"], sel["x"], sel["y"])], f"{sel['no']} 자리"
            else:
                self.need.append("넣을 자리를 3D 바닥이나 도면에서 먼저 눌러 주세요. 그 뒤에 같은 말을 다시 보내면 그 자리에 넣습니다.")
                self.act = {"pick": True}
                return True
        elif o and sel:
            v = self.shift(sel, o)
            pts, where = [(sel["floor"], sel["x"] + v[0] * (i + 1), sel["y"] + v[1] * (i + 1)) for i in range(n)], f"{sel['no']}에서 {o[2]}"
        elif rm:
            if len({f for f, _ in rm}) > 1:                        # 같은 이름의 실이 여러 층에 있으면 보고 있는 층
                rm = [q for q in rm if q[0] == self.c.get("floor")]
                if not rm:
                    self.need.append("같은 이름의 실이 여러 층에 있습니다. '1층 복도에 …'처럼 층을 같이 적어 주세요.")
                    return True
            for f, r in rm:
                L = self.G(f).spread(r, n, cat[3] in ("wall", "floorstand"))
                pts += [(f, *q) for q in L]
            temp, where = True, " · ".join(dict.fromkeys(f"{floor_name(f)} {r['name']}" for f, r in rm))
        elif tap:
            pts, where = [(tap["floor"], tap["x"], tap["y"])], "누른 자리"
        if not pts:
            self.need.append(f"{jo(name_of(t), '을', '를')} 어디에 넣을지 알려 주세요. 자리를 화면에서 누른 뒤 '여기에 추가'라고 하거나, '사무실에 2개 추가'처럼 실 이름을 적어 주세요.")
            self.act = {"pick": True}
            return True
        used = Counter(re.sub(r"\d+$", "", d["no"]) for d in self.M["devices"])
        from .model import PREFIX
        pf = PREFIX.get(t, "D")
        for i, (f, x, y) in enumerate(pts):
            no = f"{pf}-{'B' + str(-f) if f < 0 else f}A{used['+' + pf] + 1:02d}"
            while any(d["no"] == no for d in self.M["devices"]) or any(e.get("no") == no for e in self.edits):
                used["+" + pf] += 1
                no = f"{pf}-{'B' + str(-f) if f < 0 else f}A{used['+' + pf] + 1:02d}"
            self.edits.append({"op": "add", "type": t, "p": p, "floor": f, "x": round(x, 1), "y": round(y, 1), "z": z, "no": no, **({"temp": True} if temp else {})})
        self.fl = pts[0][0]
        self.said.append(f"{where}에 {name_of(t, p)} {'각각 ' + str(n) if temp and len(rm) > 1 else len(pts)}개 추가" + (" (실 안에 고르게 나눈 임시 위치입니다. 기구를 눌러 '오른쪽으로 50cm 옮겨'처럼 맞춰 주세요)" if temp else "") + (f" ({jo(g, '이', '가')} 여러 종류라 {jo(name_of(t), '으로', '로')} 넣었습니다)" if guess else ""))
        return True

    # 이동
    def offset(self, s):
        m = re.search(r"(오른|우측|우로|왼|좌측|좌로|위|아래|윗|아랫)(?:쪽|편)?(?:으로|로|에)?\s*" + NUM, s) or None
        if m:
            k, v = m[1], mm((None, m[2], m[3]))
        else:
            m = re.search(NUM + r"\s*(?:만큼\s*)?(?:떨어(?:진|져)\s*)?(오른|우측|왼|좌측|위|아래)(?:쪽)?", s)
            if not m:
                return None
            k, v = m[3], mm(m)
        k = "right" if k[0] in "오우" else "left" if k[0] in "왼좌" else "up" if k[0] in "위윗" else "down"
        return k, v, {"right": "오른쪽", "left": "왼쪽", "up": "위", "down": "아래"}[k] + f" {v:,.0f}mm"

    @staticmethod
    def shift(d, o):
        k, v, _ = o
        if d["n"] and k in ("left", "right"):                      # 벽에 붙은 기구: 벽을 마주 보고 왼쪽·오른쪽
            r = (-d["n"][1], d["n"][0])
            q = v if k == "right" else -v
            return r[0] * q, r[1] * q
        return {"right": (v, 0), "left": (-v, 0), "up": (0, v), "down": (0, -v)}[k]

    def move_cmd(self, s):
        o = self.offset(s)
        gap = re.search(r"(왼쪽|오른쪽|좌측|우측|위쪽|아래쪽)?\s*(벽|문틀|문)(?:에서|과|이랑|하고|으로부터)\s*(?:거리(?:를)?\s*)?" + NUM, s)
        if not (re.search(r"옮겨|이동|움직|밀어|당겨|이사", s) or re.search(r"[왼오좌우]", s) and o and not re.search(r"높이", s) or gap and re.search(r"떨어|띄워|맞춰|해|로$", s)) or re.search(r"\?|몇|얼마|추가|넣어", s):
            return False
        if gap:
            return self.gap_cmd(s, gap)
        tap = self.tapped()
        L, w = self.select(re.sub(r"여기로?|이\s*자리로?|이쪽", "", s), None)
        d0, T = self.picked(), types_in(s)
        if d0 and (L is None or not (self.floors(s) or self.rooms(s) or re.search(ALL, s) or DEV_NO.search(s)) and (not T or any(d0["type"] == t if t else GROUP[g](d0) for _, _, t, g in T))):
            L, w = [d0], f"{d0['no']} {d0['name']}"                 # 고른 기구가 있으면 그것만 옮긴다
        if o and L and len(L) > 1 and not re.search(ALL, s):
            self.need.append(f"{w} {len(L)}개가 있습니다. 옮길 기구 하나를 눌러 고르거나, 모두 옮기려면 '전부'를 붙여 주세요.")
            self.act = {"pick": True}
            return True
        if o:
            if not L:
                self.miss(w or "?")
                return True
            wall = any(d["n"] for d in L)
            self.put(L, lambda d: (lambda v: {"op": "move", "sig": d["sig"], "x": round(d["x"] + v[0], 1), "y": round(d["y"] + v[1], 1), "snap": True, "lim": 900})(self.shift(d, o)))
            self.said.append(f"{jo(w, '을', '를')} {o[2]} 이동" + (" (벽을 마주 보고 잰 방향)" if wall and o[0] in ("left", "right") else ""))
            return True
        if re.search(r"여기|이\s*자리|이쪽|누른|거기", s):
            d = self.D.get(self.c.get("sel") or "")
            if d and tap and d["floor"] == tap["floor"]:
                self.put([d], lambda d: {"op": "move", "sig": d["sig"], "x": round(tap["x"], 1), "y": round(tap["y"], 1), "snap": True, "lim": 2500})
                self.said.append(f"{d['no']} {jo(d['name'], '을', '를')} 누른 자리로 이동")
            else:
                self.need.append("옮길 기구를 고르고, 옮겨 갈 자리를 누른 뒤 다시 말해 주세요.")
                self.act = {"pick": True}
            return True
        self.need.append("어느 쪽으로 얼마나 옮길지 알려 주세요. 예: '오른쪽으로 50cm 옮겨'")
        return True

    def gap_cmd(self, s, m):
        """'왼쪽 벽에서 50cm', '문에서 20cm' — 벽·문까지 거리를 그 값으로 맞춘다"""
        d = self.picked()
        if not d:
            self.miss("?")
            return True
        v, z = mm((None, m[3], m[4])), d["dims"]
        k = {"왼": "left", "좌": "left", "오": "right", "우": "right", "위": "up", "아": "down"}.get((m[1] or " ")[0])
        if m[2].startswith("문"):
            if "door" not in z:
                self.need.append(f"{d['no']}과 같은 벽면에서 문을 찾지 못했습니다. '왼쪽 벽에서 {v:,.0f}mm'처럼 벽을 기준으로 적어 주세요.")
                return True
            cur, k = z["door"]["mm"], z["door"]["side"]
        else:
            L = [q for q in ("left", "right", "up", "down") if q in z]
            k = k or min(L, key=lambda q: z[q]["mm"], default=None)
            if k not in z:
                self.need.append("그쪽 벽까지 거리를 도면에서 잴 수 없습니다. '오른쪽으로 50cm 옮겨'처럼 적어 주세요.")
                return True
            cur = z[k]["mm"]
        o = {"left": "right", "right": "left", "up": "down", "down": "up"}[k]
        q = self.shift(d, (o, v - cur, ""))
        self.put([d], lambda d: {"op": "move", "sig": d["sig"], "x": round(d["x"] + q[0], 1), "y": round(d["y"] + q[1], 1), "snap": True, "lim": 900})
        self.said.append(f"{d['no']} {jo(d['name'], '을', '를')} {({'left': '왼쪽 ', 'right': '오른쪽 ', 'up': '위쪽 ', 'down': '아래쪽 '}[k] + '벽') if m[2] == '벽' else '문틀'}에서 {v:,.0f}mm 자리로 이동")
        return True

    # 높이
    def height_cmd(self, s):
        hs = re.search(r"높이|(?<![A-Z])H\s*=?\s*(?=\d)", s)
        rel = re.search(NUM + r"\s*(?:만큼\s*)?(?:더\s*)?(올려|높여|높게|위로|내려|낮춰|낮게)", s)
        rel = rel if rel and not re.search(r"\d\s*(?:mm|cm|m|센치|센티|미터)?\s*(?:으로|로|까지)\s*(?:올려|높여|내려|낮춰)", s) else None
        T = types_in(s)
        t2 = s
        for a, b, *_ in reversed(T):
            t2 = t2[:a] + " " * (b - a) + t2[b:]
        t2 = re.sub(r"(?:지하|지상)?\s*\d{1,2}\s*층|\d+\s*구|\d+\s*개|[34]\s*로(?=\s|$)|" + DEV_NO.pattern, " ", t2)
        ms = [m for m in re.finditer(NUM, t2)]
        if not ms:
            if hs and re.search(r"바꿔|고쳐|변경|수정|해\s*줘", s):
                self.need.append("몇 mm로 할지 숫자를 같이 적어 주세요. 예: '1층 콘센트 높이 300으로'")
                return True
            return False
        m = ms[-1]
        if not hs and not rel and not (m[2] or float(m[1].replace(",", "")) >= 100 and (T or re.search(THIS, s))):
            return False
        if not hs and not rel and re.search(r"옮겨|이동|떨어|폭|길이|크기|와트|W\b", s):
            return False
        if re.search(r"\?|몇|얼마", s):
            return False
        if not T and not re.search(THIS + r"|방금|아까|직전|확인|가정|모든\s*기구|기구\s*(?:전부|모두)", s) and not DEV_NO.search(s):
            d = self.picked()                                       # 무엇의 높이인지 말하지 않았을 때는 고른 기구만
            L, w = ([d], f"{d['no']} {d['name']}") if d else ([], "?")
        else:
            L, w = self.select(s, None)
        if L is None:
            d = self.picked()
            L, w = ([d], f"{d['no']} {d['name']}") if d else ([], "?")
        if not L:
            self.miss(w)
            return True
        v = mm(rel or m)
        if rel:
            if not rel[2]:
                v = float(rel[1].replace(",", "")) * (10 if float(rel[1].replace(",", "")) < 50 else 1)
            g = v if re.match(r"올|높|위", rel[3]) else -v
            self.put(L, lambda d: {"op": "height", "sig": d["sig"], "z": max(0.0, round(d["z"] + g, 1))})
            self.said.append(f"{w} 높이를 {abs(g):,.0f}mm {'올림' if g > 0 else '내림'}")
            return True
        if not 0 <= v <= 12000:
            self.need.append(f"높이 {v:,.0f}mm 는 이상합니다. 단위를 붙여 다시 적어 주세요. 예: 1200mm, 120cm")
            return True
        self.put(L, lambda d: {"op": "height", "sig": d["sig"], "z": round(v, 1)})
        self.said.append(f"{w} {len(L)}개 높이를 바닥에서 중심까지 {v:,.0f}mm로" if len(L) > 1 else f"{w} 높이를 바닥에서 중심까지 {v:,.0f}mm로")
        return True

    def status_cmd(self, s):
        m = re.search(r"(기존|기설|신설|철거)\s*(?:것|거|품|기구)?\s*(?:으로|로|이야|야|임|입니다|예정|대상|처리|표시)", s)
        if not m:
            return False
        L, w = self.select(s, None)
        if not L:
            self.miss(w or "?")
            return True
        v = {"기설": "기존"}.get(m[1], m[1])
        self.put(L, lambda d: {"op": "status", "sig": d["sig"], "status": v})
        self.said.append(f"{w} {len(L)}개를 {jo(v, '으로', '로')} 표시" if len(L) > 1 else f"{jo(w, '을', '를')} {jo(v, '으로', '로')} 표시")
        return True

    def delete_cmd(self, s):
        if re.search(r"(지운|삭제한|없앤|뺀)\s*(?:거|것|기구)?.{0,10}(?:살려|복구|되돌려|다시)|다시\s*살려|복구해", s):
            L = [d for d in self.M["devices"] if d.get("deleted")]
            fl, T = self.floors(s), types_in(s)
            L = [d for d in L if (not fl or d["floor"] in fl) and (not T or any(d["type"] == t if t else GROUP[g](d) for _, _, t, g in T))]
            if not L:
                self.need.append("지운 기구가 없습니다.")
                return True
            self.put(L, lambda d: {"op": "restore", "sig": d["sig"]})
            self.said.append(f"지웠던 기구 {len(L)}개를 다시 표시")
            return True
        if not re.search(r"지워|삭제|없애|제거|빼\s*(?:줘|주세요|버려|라|$)|치워|아무\s*것도\s*아니|기구(?:가)?\s*아니|필요\s*없", s):
            return False
        L, w = self.select(s, None)
        if L is None:
            d = self.picked()
            L, w = ([d], f"{d['no']} {d['name']}") if d else ([], "?")
        if not L:
            self.miss(w)
            return True
        self.put(L, lambda d: {"op": "delete", "sig": d["sig"]})
        self.said.append(f"{w} 삭제" if len(L) == 1 else f"{w} {len(L)}개 삭제")
        return True

    # 종류 바꾸기
    def type_cmd(self, s):
        T = types_in(s)
        if not T:
            return False
        neg = re.search(r"(?:가|이|은|는)\s*아니(?:라|고|야|다|에요|예요|잖|라고)", s)
        said = re.search(r"(?:이야|야|입니다|이다|이에요|예요|에요|이잖아|잖아|인데|임|다|맞아|맞는데|아니야|아니냐|아니에요|아닌가|라고|이라고|같아|같은데|거든|인가)[\s.!?~]*$", s)
        to = re.search(r"(?:으로|로)\s*(?:다\s*|전부\s*|모두\s*)?(?:바꿔|변경|교체|수정|고쳐|해|처리|인식|표시|봐|보면|읽어|$)", s)
        sym = re.search(SYM, s)
        if not said and not to and len(T) == 1 and self.picked() is not None or not said and len(T) == 1 and self.tapped():
            rest = re.sub(THIS + r"|[\s.!?,은는이가요]|구|[1-6]|방수|접지", "", s[:T[0][0]] + s[T[0][1]:])
            said = said or (not rest and re.search(r".", s))         # '이거 콘센트' 처럼 이름만 적은 것
        if not (said or to) or (re.search(r"\?|몇|어디|얼마|보여|알려|찾아", s) and not (said and re.search(r"아니|맞", s))):
            return False
        if neg and len(T) == 1:                                     # '콘센트가 아니야'
            d = self.picked()
            self.need.append((f"{d['no']} {jo(d['name'], '은', '는')} " if d else "") + "그러면 어떤 기구인지 알려 주세요. 예: '이건 스위치야'. 기구가 아니면 '이거 지워 줘'라고 하시면 됩니다.")
            return True
        if to and not said:
            q = [t for t in T if t[1] <= to.start() + 1]
            dst = max(q, key=lambda t: t[1]) if q else T[-1]
            gap = s[dst[1]:to.start()].strip()
            if gap and not (gap in ("으",) or re.search(THIS, s) and (self.picked() or {}).get("type") != dst[2] and params_in(gap + " ", None)):
                return False                                      # '콘센트 2구로' 는 종류가 아니라 사양
        else:
            dst = T[-1]
        t = dst[2] or DEFAULT[dst[3]]
        seg = s[max([0] + [x[1] for x in T if x[1] <= dst[0]]):dst[1] + 6]
        p = params_in(seg, t)
        if dst[3] == CAM:                                          # CCTV 라고만 하면 벽·천장으로 정한다
            d = self.picked()
            t = "cctv_bullet" if d and d["mount"] == "wall" else "cctv_dome"
        src = [x for x in T if x is not dst]
        s2 = s[:dst[0]] + " " * (dst[1] - dst[0]) + s[dst[1]:]
        this = re.search(THIS, s) or sym
        d0 = self.picked()
        if (neg or re.search(r"말고", s)) and d0 and len(src) == 1 and (d0["type"] == src[0][2] or src[0][3] and GROUP[src[0][3]](d0)):
            L, w = [d0], f"{d0['no']} {d0['name']}"
        else:
            L, w = self.select(s2, None, None if src else [dst])
        if L and not src and not this and not DEV_NO.search(s2) and not re.search(r"방금|아까|확인|같은|이\s*방", s2) and not (len(self.rooms(s2)) and len(L) <= 3):
            if d0 and not self.floors(s2) and not self.rooms(s2):
                L, w = [d0], f"{d0['no']} {d0['name']}"
            else:
                self.need.append(f"무엇을 {jo(name_of(t, p), '으로', '로')} 바꿀지 알려 주세요. 예: '1층 다운라이트를 {jo(name_of(t), '으로', '로')} 바꿔'. 하나만 바꾸려면 그 기구를 누른 뒤 말해 주세요.")
                return True
        if (L == [] and w == "?") or (L is None):
            L = []
            tap = self.tapped()
            if tap and (this or not src):                          # 누른 자리에 기구가 없다 → 그 자리의 그림을 배운다
                if re.search(r"하나만|이것만|여기만", s):
                    self.edits.append({"op": "add", "type": t, "p": p, "floor": tap["floor"], "x": tap["x"], "y": tap["y"], "z": None, "no": None})
                    self.said.append(f"누른 자리에 {name_of(t, p)} 추가")
                    return True
                f = self.F[tap["floor"]]
                sh = tap.get("sheet") or (self.c.get("sheet") if any(q["id"] == self.c.get("sheet") for q in f["sheets"]) else f["base"])
                q = next(q for q in f["sheets"] if q["id"] == sh)
                x, y = round(tap["x"] - q["dx"]), round(tap["y"] - q["dy"])
                self.ans.setdefault("taught", {})[f"{sh}@{x},{y}"] = {"sheet": sh, "x": x, "y": y, "type": t, "params": p}
                self.said.append(f"누른 자리의 그림을 {jo(name_of(t, p), '으로', '로')} 배우고, 같은 그림을 모든 도면에서 찾아 놓기")
                return True
            if sym:                                               # 아무것도 누르지 않고 '동그라미는 콘센트야'
                k = {"동": "원", "원": "원", "네": "사각형", "사": "사각형", "세": "삼각형", "삼": "삼각형"}.get(sym[0][0])
                U = {}
                for q in self.M["sheets"]:
                    if self.c.get("sheet") in self.S and q["id"] != self.c["sheet"] and re.search(r"이\s*도면", s):
                        continue
                    for u in q.get("unknown") or []:
                        U[u["block"]] = U.get(u["block"], 0) + u["n"]
                U = {b: n for b, n in U.items() if not k or k in b}
                if len(U) == 1:
                    b, n = next(iter(U.items()))
                    self.ans.setdefault("symbols", {})["blk:" + b] = {"type": t, "params": p}
                    self.said.append(f"뜻을 모르던 기호 {n}개를 {jo(name_of(t, p), '으로', '로')}")
                    return True
            self.miss("?")
            return True
        if not L:
            self.miss(w)
            return True
        old = Counter(d["name"] for d in L)
        self.put(L, lambda d: {"op": "type", "sig": d["sig"], "type": t, "p": p or ({k: v for k, v in d["p"].items() if k in ("gang", "wp", "ground")} if d["type"] == t else {})})
        if not self.hit:
            return True
        nm = name_of(t, p) if p else name_of(t)
        self.said.append(f"{w} {len(L)}개를 {jo(nm, '으로', '로')}" if len(L) > 1 else f"{w} → {nm}")
        d = L[0]
        if len(L) == 1 and d["key"]:
            k = sum(1 for q in self.dev if q["key"] == d["key"])
            if k > 1:
                self.sug.append(f"같은 기호 {k}개 전부 {jo(nm, '으로', '로')} 바꿔")
        return bool(old)

    def param_cmd(self, s):
        """구수·3로·방수처럼 종류는 두고 사양만"""
        if not re.search(r"(?:구|로|형|용|짜리)\s*(?:으로|로|이야|야|임|입니다)|방수|방우|접지형", s) or re.search(r"\?|몇", s):
            return False
        T = types_in(s)
        m = re.search(r"([1-6]|한|두|세|네)\s*구\s*(?:짜리)?\s*(?:으)?(?:로|야|이야|입니다|임)|([34]|삼|사)\s*로\s*(?:로|야|스위치)?|방수|방우|접지형|대기\s*전력", s)
        if not m:
            return False
        L, w = self.select(s[: m.start()] + " " + s[m.end():], None)
        if L is None:
            d = self.picked()
            L, w = ([d], f"{d['no']} {d['name']}") if d else ([], "?")
        L = [d for d in L if d["type"] in ("switch", "outlet", "data_outlet", "tel_outlet", "tv_outlet", "floor_outlet", "system_box")]
        if not L:
            self.miss(w if not T else w or "?")
            return True
        p = params_in(m[0] + " ", None)
        self.put(L, lambda d: {"op": "param", "sig": d["sig"], "p": {k: v for k, v in p.items() if k != "way" or d["type"] == "switch"}})
        W = [f"{p['gang']}구" if p.get("gang") else "", f"{p['way']}로" if p.get("way") else "", "방수형" if p.get("wp") else "", "접지형" if p.get("ground") else "", "대기전력 차단" if p.get("standby") else ""]
        self.said.append(f"{w} {len(L)}개를 {jo(' '.join(x for x in W if x), '으로', '로')}" if len(L) > 1 else f"{w} → {' '.join(x for x in W if x)}")
        return True

    def view_cmd(self, s):
        o, t = {}, None
        if re.search(r"\?|몇|얼마|어디", s):
            return False
        on = not re.search(r"꺼|숨겨|가려|없이|안\s*보이|끄", s)
        if re.search(r"확인|가정|불확실|미확인", s) and re.search(r"보여|표시|찾아", s):
            L, w = self.select(s, None)
            self.hit += [d["id"] for d in L or []]
            self.act = {"show": True}
            self.seen.append(f"{w} {len(L or [])}개를 표시했습니다" if L else f"{jo(w or '그런 기구', '은', '는')} 없습니다")
            return True
        if re.search(r"벽", s) and re.search(r"투명|비치|숨겨|보여|보이|가려|없이", s) and not types_in(s):
            o, t = ({"wall": 0.25, "walls": True}, "벽을 투명하게 했습니다") if "투명" in s or "비치" in s else ({"walls": on, "wall": 1}, f"벽을 {'표시했습니다' if on else '숨겼습니다'}")
        elif re.search(r"천장", s) and re.search(r"숨겨|보여|열어|가려|없이|벗겨", s) and not types_in(s):
            on = on and not re.search(r"열어|벗겨", s)
            o, t = {"ceiling": on}, f"천장을 {'표시했습니다' if on else '숨겼습니다'}"
        elif re.search(r"배관|전선관", s) and re.search(r"보여|표시|켜|숨겨|꺼|만", s):
            o, t = ({"only": "conduit", "conduit": True}, "배관만 표시했습니다") if re.search(r"만", s) else ({"conduit": on, "only": ""}, f"배관을 {'표시했습니다' if on else '숨겼습니다'}")
        elif re.search(r"밤|야간|어둡", s):
            o, t = {"night": True}, "밤 화면으로 바꿨습니다"
        elif re.search(r"(?<![가-힣])낮|주간|밝게", s):
            o, t = {"night": False}, "낮 화면으로 바꿨습니다"
        elif re.search(r"도면", s) and re.search(r"숨겨|꺼|가려|보여|켜", s) and not self.sheet_of(s):
            o, t = {"sheet": on}, f"바닥 도면을 {'표시했습니다' if on else '숨겼습니다'}"
        elif re.search(r"(?:불|조명|전등)", s) and re.search(r"켜|꺼|끄", s):
            self.act = {"lights": on}
            self.seen.append(f"조명을 모두 {'켰습니다' if on else '껐습니다'}")
            return True
        else:
            fl = self.floors(s)
            if re.search(r"전체|모든\s*층|다\s*보여", s) and re.search(r"보여|표시|보기", s) and not types_in(s):
                o, t = {"floor": 0}, "모든 층을 표시했습니다"
            elif len(fl) == 1 and fl[0] in self.F and re.search(r"보여|표시|보자|가자|열어|만", s) and not types_in(s) and not self.rooms(s):
                o, t = {"floor": fl[0]}, f"{jo(floor_name(fl[0]), '을', '를')} 표시했습니다"
        if not o:
            return False
        self.act = {**(self.act or {}), "apply": {**((self.act or {}).get("apply") or {}), **o}}
        self.seen.append(t)
        return True

    # ------------------------------------------------------------ 전체
    def run(self, q):
        s = self.q = norm(q)
        m = re.match(r"전부:\s*(.+)$", s)
        if m:
            s = self.q = m[1]
            self.c = {**self.c, "sel": None, "tap": None}
        if re.search(r"^(?:방금\s*(?:한\s*)?(?:거|것)?\s*)?(?:다시\s*)?(?:되돌려|취소|실행\s*취소|원래대로|undo)(?:\s*(?:해|줘|주세요|놔|놓아|해줘|해\s*줘))*[.!]*$", s, re.I):
            return {"undo": True, "text": ""}
        if re.search(r"(?:바꾸|바꿔|지우|지워|삭제하|고치|옮기|옮겨|추가하|건드리|빼)지(?:는|도)?\s*(?:마|말)", s):
            return {"text": "그대로 두었습니다. 바꿀 것이 있으면 바꿀 내용만 적어 주세요.", "edits": [], "answers": {}, "devices": [], "action": None, "suggest": [], "floor": None, "changed": False}
        # 여러 가지를 한 번에: 쉼표·그리고·'~하고'로 나눈다
        t = re.sub(r"(바꿔|바꾸)고(?=\s)", "바꿔|", s)
        t = re.sub(r"(지워|지우)고(?=\s)", "지워|", t)
        t = re.sub(r"(옮겨|옮기)고(?=\s)", "옮겨|", t)
        t = re.sub(r"(추가|삭제|이동|변경|수정)하고(?=\s)", r"\1해|", t)
        t = re.sub(r"(올리)고(?=\s)", "올려|", t)
        t = re.sub(r"(내리|낮추)고(?=\s)", "내려|", t)
        t = re.sub(r"((?:으)?로)\s*하고(?=\s)", r"\1 해|", t)
        t = re.sub(r"(이|)고(?=\s+(?:이건|저건|그건|나머지))", r"야|", t)
        t = re.sub(r"\s*(?:그리고|그러고|또한|그다음에?|다음에)\s+|[;\n]+|,(?!\d)|[.!](?=\s|$)", "|", t)
        P = [y for x in t.split("|") if x.strip() for y in chop(x.strip()) if y]
        done = 0
        if len(P) > 1:
            fl0 = sj = None
            for i, x in enumerate(P):
                k = (len(self.edits), len(self.ans), len(self.said), len(self.need))
                f = self.floors(x)
                if not f and fl0 and types_in(x) and not re.search(THIS, x):    # 앞 문장의 층을 이어받는다
                    x = fl0 + " " + x
                elif len(f) == 1:
                    fl0 = floor_name(f[0])
                k2 = re.search(r"천장\s*고|천장\s*높이|층\s*고|층\s*높이", x)
                T = types_in(x)
                if not T and not k2 and sj and re.search(r"\d", x) and not re.search(THIS, x) and not DEV_NO.search(x):       # '1층 콘센트는 300, 2층은 500'
                    m = re.match(r"\s*((?:지하|지상)?\s*\d{1,2}\s*층|옥외|옥상)?\S{0,2}\s+(.*)$", x)
                    x = f"{m[1] or ''} {sj} {m[2]}" if m else f"{sj} {x}"
                elif k2:
                    sj = k2[0]
                elif T:
                    sj = x[T[0][0]:T[0][1]] + " 높이"
                if self.one(x):
                    done += 1
                elif i and len(P) > 1:
                    self.need.append(f"'{P[i]}' 부분은 알아듣지 못했습니다.")
                del k
        if len(P) <= 1 or not (self.said or self.seen or self.act):
            self.edits, self.ans, self.said, self.seen, self.hit, self.need, self.sug, self.act = [], {}, [], [], [], [], [], None
            done = self.one(s.replace("|", " "))
        if not done:
            return None
        ch = bool(self.edits or self.ans)
        text = ""
        if self.said:
            text = ("고쳤습니다. " if ch else "") + ". ".join(self.said) + "."
        if self.seen:
            text = (text + " " if text else "") + ". ".join(self.seen) + "."
        if self.need:
            text = (text + "\n" if text else "") + "\n".join(dict.fromkeys(self.need))
        return {"text": text, "edits": self.edits, "answers": self.ans, "devices": list(dict.fromkeys(self.hit))[:600], "action": self.act, "suggest": self.sug[:3], "floor": self.fl, "changed": ch}


def run(M, q, ctx=None):
    return Command(M, ctx).run(q)
