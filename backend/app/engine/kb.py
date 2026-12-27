"""전기·정보통신 도면 지식 사전.

- 품명(한글/영문/약호) → 기구 종류, 구수, 크기, 설치 방식
- 배관배선 표기 해석: 'HFIX 2.5sq×3 (16C)', 'UTP CAT.6 4P×2 (HI-PVC 22C)' …
- 설치 높이 표기 해석: 'H:1,200', 'FL+300', '바닥에서 1.2m' …
- 기본 높이는 도면에 근거가 없을 때 3D 표시에만 쓰는 '통상값'이며, 항상 '가정'으로 표시한다.
  (스위치 FL+1,200 · 콘센트 FL+300 · 분전반 상단 FL+1,800 : 국방부 전기 표준상세도 ED-05 표기)
"""
from __future__ import annotations

import re

# type: (표시명, 공종, 물량구분, 설치방식, 통상높이mm, 단위)
def jo(w, a, b):
    """받침에 맞는 조사 붙이기: jo('콘센트','을','를') → 콘센트를"""
    c = re.sub(r"[^0-9A-Za-z가-힣]", "", w)[-1:] or "가"
    if "가" <= c <= "힣":
        k = (ord(c) - 0xAC00) % 28
        f = k != 0 and not (a == "으로" and k == 8)
    else:
        f = c in "013678LMNRlmnr" and not (a == "으로" and c in "178LRlr")
    return w + (a if f else b)


CATALOG = {
    "switch": ("스위치", "전기", "스위치", "wall", 1200, "개"),
    "outlet": ("콘센트", "전기", "콘센트", "wall", 300, "개"),
    "floor_outlet": ("바닥 콘센트", "전기", "콘센트", "floor", 0, "개"),
    "system_box": ("시스템박스", "전기", "콘센트", "floor", 0, "개"),
    "panel": ("분전반", "전기", "분전반", "wall", 1500, "면"),
    "switchboard": ("배전반", "전기", "분전반", "floorstand", 0, "면"),
    "mcc": ("MCC반", "전기", "분전반", "floorstand", 0, "면"),
    "breaker": ("차단기함", "전기", "분전반", "wall", 1500, "개"),
    "meter": ("전력량계함", "전기", "분전반", "wall", 1500, "개"),
    "led_panel": ("LED 평판등", "전기", "조명기구", "ceiling", None, "개"),
    "led_bar": ("LED 직관등", "전기", "조명기구", "ceiling", None, "개"),
    "downlight": ("다운라이트", "전기", "조명기구", "ceiling", None, "개"),
    "surface_light": ("직부등", "전기", "조명기구", "ceiling", None, "개"),
    "sensor_light": ("센서등", "전기", "조명기구", "ceiling", None, "개"),
    "pendant": ("펜던트등", "전기", "조명기구", "ceiling", None, "개"),
    "wall_light": ("벽부등", "전기", "조명기구", "wall", 2100, "개"),
    "emergency_light": ("비상조명등", "전기", "조명기구", "wall", 2300, "개"),
    "exit_sign": ("유도등", "전기", "조명기구", "wall", 2200, "개"),
    "floodlight": ("투광등", "전기", "조명기구", "pole", 4000, "개"),
    "pole_light": ("옥외 보안등", "전기", "조명기구", "pole", 5000, "개"),
    "ground": ("접지", "전기", "접지", "floor", 0, "개소"),
    "pullbox": ("풀박스", "공통", "박스", "ceiling", None, "개"),
    "jbox": ("조인트박스", "공통", "박스", "ceiling", None, "개"),
    "outlet_box": ("아웃렛박스", "공통", "박스", "ceiling", None, "개"),
    "motor": ("전동기", "전기", "동력", "floor", 0, "대"),
    "fan": ("환풍기", "전기", "동력", "ceiling", None, "대"),
    "aircon": ("에어컨", "전기", "동력", "wall", 2200, "대"),
    "manhole": ("맨홀·수공", "공통", "옥외", "floor", 0, "개소"),
    "cctv_dome": ("돔 CCTV", "통신", "CCTV", "ceiling", None, "대"),
    "cctv_bullet": ("불릿 CCTV", "통신", "CCTV", "wall", 2500, "대"),
    "cctv_ptz": ("PTZ CCTV", "통신", "CCTV", "wall", 3500, "대"),
    "nvr": ("NVR", "통신", "통신장비", "rack", 1000, "대"),
    "monitor": ("모니터", "통신", "통신장비", "wall", 1500, "대"),
    "poe_switch": ("PoE 스위치", "통신", "통신장비", "rack", 1200, "대"),
    "net_switch": ("네트워크 스위치", "통신", "통신장비", "rack", 1200, "대"),
    "fdf": ("광분배함", "통신", "통신장비", "wall", 1500, "면"),
    "media_conv": ("광컨버터", "통신", "통신장비", "rack", 1200, "대"),
    "mdf": ("MDF", "통신", "통신단자함", "wall", 1500, "면"),
    "idf": ("IDF", "통신", "통신단자함", "wall", 1500, "면"),
    "terminal": ("통신단자함", "통신", "통신단자함", "wall", 1500, "면"),
    "bc_terminal": ("방송단자함", "통신", "통신단자함", "wall", 1500, "면"),
    "tv_box": ("TV 증폭기함", "통신", "통신단자함", "wall", 1500, "면"),
    "rack": ("네트워크 랙", "통신", "네트워크 랙", "floorstand", 0, "대"),
    "data_outlet": ("데이터 아웃렛", "통신", "통신 아웃렛", "wall", 300, "개"),
    "tel_outlet": ("전화 아웃렛", "통신", "통신 아웃렛", "wall", 300, "개"),
    "tv_outlet": ("TV 아웃렛", "통신", "통신 아웃렛", "wall", 300, "개"),
    "ap": ("무선 AP", "통신", "통신장비", "ceiling", None, "대"),
    "speaker_ceiling": ("천장 스피커", "통신", "방송", "ceiling", None, "개"),
    "speaker_wall": ("벽부 스피커", "통신", "방송", "wall", 2300, "개"),
    "speaker_column": ("컬럼 스피커", "통신", "방송", "wall", 2800, "개"),
    "amp": ("방송 앰프", "통신", "방송", "floorstand", 0, "대"),
    "volume": ("음량조절기", "통신", "방송", "wall", 1200, "개"),
    "card_reader": ("카드리더기", "통신", "출입통제", "wall", 1200, "개"),
    "elock": ("전기정", "통신", "출입통제", "door", 1000, "개"),
    "access_ctrl": ("출입통제기", "통신", "출입통제", "wall", 1500, "대"),
    "exit_button": ("퇴실 버튼", "통신", "출입통제", "wall", 1200, "개"),
    "intercom": ("인터폰", "통신", "출입통제", "wall", 1400, "대"),
    "em_bell": ("비상벨", "통신", "방범", "wall", 1200, "개"),
    "cctv_box": ("옥외 CCTV 함체", "통신", "CCTV", "pole", 1500, "면"),
    "cctv_pole": ("CCTV 폴", "통신", "CCTV", "pole", 0, "본"),
    "smoke": ("연기감지기", "소방", "소방", "ceiling", None, "개"),
    "heat": ("열감지기", "소방", "소방", "ceiling", None, "개"),
    "fire_bell": ("발신기", "소방", "소방", "wall", 1200, "개"),
    "fire_panel": ("화재수신기", "소방", "소방", "wall", 1500, "면"),
    "siren": ("시각경보기", "소방", "소방", "wall", 2200, "개"),
    "unknown": ("미확인 기호", "공통", "미확인", "wall", 1200, "개"),
}

# 순서가 중요하다(구체적인 것 먼저)
RULES = [
    ("exit_button", r"퇴실|EXIT\s*(BUTTON|SW)|REX"),
    ("elock", r"전기정|전자정|데드볼트|DEAD\s*BOLT|EM\s*-?LOCK|MAGNETIC\s*LOCK|ELECTRIC\s*(LOCK|STRIKE)|전자자석"),
    ("card_reader", r"카드\s*(리더|인식|판독)|CARD\s*READER|지문\s*인식|리더기|\bC/?R\b"),
    ("access_ctrl", r"출입\s*(통제|관리|보안)|ACCESS\s*CONTROL|\bACU\b"),
    ("em_bell", r"비상\s*(벨|호출)|EMERGENCY\s*(BELL|CALL)|호출\s*(버튼|벨)|누름\s*버튼|푸시\s*버튼|PUSH\s*BUTTON"),
    ("intercom", r"인터폰|INTERPHONE|INTERCOM|도어\s*폰|비디오\s*폰|월패드|현관.{0,4}(카메라|기)|DOOR\s*PHONE|욕실폰"),
    ("cctv_box", r"(CCTV|카메라).{0,8}(함체|제어함|BOX)|옥외.{0,4}함체"),
    ("cctv_pole", r"(CCTV|카메라|통신).{0,6}(폴|POLE|주\b|지주)|통신주|강관주"),
    ("cctv_ptz", r"PTZ|스피드\s*돔|SPEED\s*DOME|회전형.{0,6}(카메라|CCTV)"),
    ("cctv_dome", r"(돔|DOME).{0,12}(카메라|CCTV|CAM)|(카메라|CCTV|CAM).{0,12}(돔|DOME)"),
    ("cctv_bullet", r"불릿|BULLET|(고정|적외선|박스|하우징|옥외).{0,8}(카메라|CCTV)|CCTV|카메라|\bCAM(ERA)?\b"),
    ("nvr", r"\bNVR\b|\bDVR\b|녹화\s*(기|장치)|영상\s*저장"),
    ("poe_switch", r"P\.?O\.?E"),
    ("net_switch", r"(스위칭|SWITCHING|SWITCH)\s*(허브|HUB)|L[23]\s*(스위치|SWITCH|SW)|네트워크\s*스위치|백본|워크그룹|\bHUB\b|허브|라우터"),
    ("fdf", r"광\s*(분배|단자|접속)|\bFDF\b|\bOFD\b"),
    ("media_conv", r"광\s*(컨버터|변환|모듈)|MEDIA\s*CONV|\bM/?C\b\s*\(?광"),
    ("ap", r"무선\s*(AP|랜|LAN)|\bWIFI|WI-FI|\bAP\b|액세스\s*포인트|억세스\s*포인트|WIRELESS"),
    ("rack", r"\bRACK\b|랙(?!.*단자)|허브\s*랙"),
    ("bc_terminal", r"방송\s*단자|스피커\s*단자|\bS\.?T\.?B\b"),
    ("tv_box", r"TV.{0,6}(증폭|분배|기기|함)|선로\s*장치함"),
    ("mdf", r"\bMDF\b|주\s*배선반|국선\s*단자함|주\s*단자함"),
    ("idf", r"\bIDF\b|중간\s*(배선반|단자함)|층\s*단자함"),
    ("terminal", r"(통신|세대|통합|전화|구내|중간|동|층|TEL)?.{0,4}단자(함|반)|TERMINAL\s*(BOX|BOARD)|\bT\.?B\b"),
    ("speaker_column", r"컬럼.{0,6}스피커|COLUMN\s*SP|혼\s*스피커|HORN"),
    ("speaker_wall", r"(벽부|벽\s*걸이|벽|WALL|노출).{0,8}(스피커|SPEAKER|SPK)|(스피커|SPEAKER).{0,8}(벽|WALL)"),
    ("speaker_ceiling", r"스피커|SPEAKER|\bSPK\b"),
    ("volume", r"음량|볼륨|VOLUME|\bATT\b|어테누"),
    ("amp", r"앰프|\bAMP\b|방송\s*(장비|주장치|랙)|증폭기"),
    ("tv_outlet", r"TV.{0,8}(유니트|유닛|UNIT|수구|아울?렛|OUTLET)|직렬\s*유닛"),
    ("data_outlet", r"(데이터|DATA|LAN|통신|RJ\s*-?45|모듈러|모듈라|정보|구내통신|UTP).{0,14}(아울렛|아웃렛|아우트렛|콘센트|수구|인출구|OUTLET|잭|JACK)|RJ\s*-?45|\bUTP\s*OUTLET"),
    ("tel_outlet", r"(전화|TEL|VOICE).{0,8}(아울렛|아웃렛|콘센트|수구|인출구|OUTLET|잭|JACK)?"),
    ("monitor", r"모니터|MONITOR"),
    ("exit_sign", r"유도등|유도표지|EXIT\s*(LIGHT|SIGN|LAMP)|피난구|통로\s*등"),
    ("emergency_light", r"비상\s*(조명|등|용\s*다운)|EMERGENCY\s*(LIGHT|LAMP)"),
    ("smoke", r"연기.{0,3}감지|SMOKE\s*DET|광전식"),
    ("heat", r"(차동|정온|열).{0,4}감지|HEAT\s*DET|감지기"),
    ("fire_bell", r"발신기|MANUAL\s*(STATION|CALL)"),
    ("fire_panel", r"수신(기|반)|FIRE\s*(ALARM)?\s*(CONTROL)?\s*PANEL"),
    ("siren", r"시각\s*경보|싸이렌|사이렌|경종|STROBE|SIREN"),
    ("system_box", r"시스템\s*박스|SYSTEM\s*BOX"),
    ("floor_outlet", r"(바닥|플로어|FLOOR).{0,8}(콘센트|OUTLET|박스)"),
    ("switchboard", r"배전반|수배전|\bSWGR\b|SWITCH\s*(BOARD|GEAR)|저압반|\bLV\s*-?\s*PANEL"),
    ("mcc", r"\bMCC\b|동력\s*제어반|기동반"),
    ("meter", r"전력량계|계량기|\bWHM\b|\bKWH\b"),
    ("panel", r"분전\s*(반|함)|배분전|PANEL\s*BOARD|LIGHTING\s*PANEL|\bL\.?P\b|\bP\.?P\b|전등.{0,4}반|(?<!LED )(?<!평)(?<!평판 )\bPANEL\b"),
    ("breaker", r"차단기|MCCB|ELCB|\bELB\b|안전\s*스위치|SAFETY\s*SW|개폐기"),
    ("outlet", r"콘센트|RECEPTACLE|\bCON(?:SENT)?\b|\bC\.?O\b|OUTLET(?!\s*BOX)|아울렛(?!\s*박스)|전열"),
    ("outlet_box", r"(아웃|아울)\s*렛?트?렛?\s*박스|OUTLET\s*BOX"),
    ("switch", r"스위치|점멸기|SWITCH|\bSW\b|디머|조광기|셀렉터"),
    ("sensor_light", r"센서\s*등|SENSOR\s*(LIGHT|LAMP)|감지등"),
    ("pendant", r"펜던트|펜단트|PENDANT|식탁등|걸이등|체인등|공장등|고천장|HIGH\s*BAY"),
    ("pole_light", r"보안등|가로등|외등|POLE\s*LIGHT|STREET\s*LIGHT|정원등|볼라드"),
    ("floodlight", r"투광|FLOOD|스포츠\s*라이트"),
    ("wall_light", r"벽부\s*등|브라켓|BRACKET|WALL\s*(LIGHT|LAMP)|거울등"),
    ("downlight", r"다운\s*라이트|DOWN\s*-?\s*LIGHT|매입등|D/L\b"),
    ("led_bar", r"형광등|직관|FL\s*\d+W|레이스\s*웨이|트러프|라인\s*(등|조명)|LINE\s*LIGHT|바\s*등|(직부|노출).{0,8}(300\s*[Xx×]\s*1200|1200\s*[Xx×]\s*(150|200|300))"),
    ("led_panel", r"평판|엣지|EDGE|면\s*조명|(?<![\dXx×*])(?:300|320|595|600|605|640|1200|1210|1285)\s*[Xx×*]\s*(?:300|320|595|600|605|640|1200|1210|1285)(?!\s*[\dXx×*])|T\s*-?\s*BAR|LED\s*PANEL|FPL"),
    ("surface_light", r"직부|천장등|천정등|원형등|방습등|CEILING\s*LIGHT|방등|거실등|주방등"),
    ("led_panel", r"LED|조명|등기구|LIGHT|LAMP|LUMINAIRE"),
    ("pullbox", r"풀\s*박스|PULL\s*BOX|\bP/?B\b"),
    ("jbox", r"조인트|죠인트|JOINT|JUNCTION|연결\s*박스|\bJ/?B\b"),
    ("ground", r"접지|GROUND|EARTH|피뢰"),
    ("motor", r"전동기|MOTOR|모터|펌프|PUMP"),
    ("fan", r"환\s*(풍|기)|\bFAN\b|선풍기"),
    ("aircon", r"에어컨|냉난방기|\bRC\b|실내기|AIR\s*CON"),
    ("manhole", r"맨홀|핸드\s*홀|수공|MANHOLE|HAND\s*HOLE"),
]
RULES = [(t, re.compile(r, re.I)) for t, r in RULES]

LINE_WORDS = re.compile(r"전선관|배관|배선|케이블|트레이|덕트|레이스웨이|입상|입하|통과|간선|CONDUIT|CABLE|TRAY|WIRE|WIRING|DUCT|HFIX|HIV|\bIV\b|F-?CV|UTP|광케이블|HI-?PVC|\bCD\b|\bELP\b|은폐|노출\s*배|매입\s*배", re.I)


def classify_name(name: str, block: bool = False):
    """품명 → (type, params) 또는 None. block=True 면 블록 이름만 보고 짐작하는 경우라 치수만 적힌 이름(가구·위생기구일 수 있음)은 버린다"""
    if not name:
        return None
    s = re.sub(r"\s+", " ", name.strip())
    if LINE_WORDS.search(s) and not re.search(r"콘센트|아웃렛|아울렛|단자함|스위치|카메라|수구|분전|박스|BOX|RACK|OUTLET", s, re.I):
        return None
    for q in (s, re.sub(r"(?<=[가-힣]) (?=[가-힣])", "", s)):
        for t, rx in RULES:
            if rx.search(q):
                if block and t == "led_panel" and not re.search(r"평판|조명|등기구|LED|LIGHT|LAMP|EDGE|엣지|FPL|T-?BAR|LUMIN", q, re.I):
                    continue
                return t, params_of(t, q)
    return None


KNUM = {"한": 1, "두": 2, "세": 3, "네": 4}


def params_of(t: str, s: str) -> dict:
    p = {}
    m = re.search(r"(?<!\d)([1-9])\s*(?:구|련|연|GANG|G\b|포트|PORT)", s, re.I) or (re.search(r"(?:SWITCH|SW)\s*1\s*-\s*([1-6])", s, re.I) if t == "switch" else None)
    if m:
        p["gang"] = int(m[1])
    if t == "switch":
        p.setdefault("gang", 1)
        if re.search(r"3\s*로|삼로|3\s*-?WAY", s, re.I):
            p["way"] = 3
        elif re.search(r"4\s*로|사로|4\s*-?WAY", s, re.I):
            p["way"] = 4
        if re.search(r"일괄|집합|ALL", s, re.I):
            p["all"] = True
    if t in ("outlet", "floor_outlet", "system_box", "data_outlet", "tel_outlet"):
        p.setdefault("gang", 1)
        if re.search(r"방[우수적]|\bW\.?P\b|옥외", s, re.I):
            p["wp"] = True
        if re.search(r"접지|\bE\b|\bET\b", s):
            p["ground"] = True
        if re.search(r"전용|에어컨|단독|20A|30A", s):
            p["dedicated"] = True
        if re.search(r"대기\s*전력|자동\s*차단", s):
            p["standby"] = True
        if re.search(r"누전|\bEL\b", s):
            p["el"] = True
    m = re.search(r"(\d{2,4})\s*[Xx×*]\s*(\d{2,4})(?:\s*[Xx×*]\s*(\d{2,4}))?", s)
    if m:
        p["size"] = [int(v) for v in m.groups() if v]
    m = re.search(r"(?:Ø|ø|φ|∅|\bD\s*[:=]?)\s*(\d{2,3})|(\d{1,2})\s*(?:\"|인치|INCH)", s, re.I)
    if m:
        p["dia"] = int(m[1]) if m[1] else int(m[2]) * 25
    m = re.search(r"(\d+(?:\.\d+)?)\s*W\b", s)
    if m:
        p["watt"] = float(m[1])
    if t == "led_panel" and "size" not in p:
        p["size"] = [600, 600]
    if re.search(r"벽부|벽부형|벽\s*취부|WALL", s, re.I) and t in ("exit_sign", "emergency_light"):
        p["mount"] = "wall"
    if re.search(r"천[장정]", s) and t in ("exit_sign", "emergency_light", "cctv_bullet"):
        p["mount"] = "ceiling"
    if t == "cctv_dome" and re.search(r"벽부|옥외|WALL", s, re.I):
        p["mount"] = "wall"
    m = re.search(r"(\d+(?:\.\d+)?)\s*(?:~\s*(\d+(?:\.\d+)?))?\s*mm", s)
    if m and t.startswith("cctv") and float(m[1]) < 100:
        p["lens"] = [float(m[1])] + ([float(m[2])] if m[2] else [])
    return p


# ------------------------------------------------------------ 설치 높이
H_PAT = [
    re.compile(r"(?:F\.?\s*F?\.?\s*L\.?|바닥(?:면|에서|\s*마감)?(?:\s*기준)?|FLOOR)\s*(?:\(?\s*중심\s*\)?)?\s*[+:=에서]*\s*\+?\s*(\d{1,2}[.,]\d{1,3}|\d{2,4}|\d)\s*(mm|cm|m|M|㎜|㎝)?", re.I),
    re.compile(r"\bC?\.?H\.?\s*[:=+]?\s*(\d{1,2}[.,]\d{1,3}|\d{2,4}|\d)\s*(mm|cm|m|M|㎜|㎝)?\b", re.I),
    re.compile(r"높이\s*[:=]?\s*(\d{1,2}[.,]\d{1,3}|\d{2,4}|\d)\s*(mm|cm|m|M|㎜|㎝)?"),
    re.compile(r"(?:상단|중심|하단|TOP|CENTER|BOTTOM)\s*[:=+]?\s*(\d{1,2}[.,]\d{1,3}|\d{2,4}|\d)\s*(mm|cm|m|M|㎜|㎝)?", re.I),
    re.compile(r"^\s*\+?(\d{1,2}[.,]\d{3}|\d{3,4})\s*(mm|㎜)?\s*$"),
    re.compile(r"^\s*(\d{1,2}(?:\.\d{1,3})?)\s*(m|M)\s*$"),
]


def to_mm(num: str, unit: str | None):
    raw = num
    if re.fullmatch(r"\d{1,2},\d{3}", raw):
        return float(raw.replace(",", ""))
    v = float(raw.replace(",", "."))
    u = (unit or "").lower()
    if u in ("mm", "㎜"):
        return v
    if u in ("cm", "㎝"):
        return v * 10
    if u == "m":
        return v * 1000
    return v * 1000 if v < 10 else v


def parse_height(s: str):
    """설치높이 문자 → {'mm':1200,'ref':'중심'|'하단'|'상단'|None} / {'ceiling':True}"""
    if not s:
        return None
    t = s.replace("，", ",").strip()
    for rx in H_PAT:
        m = rx.search(t)
        if m:
            v = to_mm(m[1], m[2])
            if 0 <= v <= 12000:
                ref = "중심" if re.search(r"중심|CENTER|C\.?L\b", t, re.I) else "하단" if re.search(r"하단|BOTTOM", t, re.I) else "상단" if re.search(r"상단|TOP", t, re.I) else None
                return {"mm": round(v), "ref": ref, "text": s.strip()}
    if re.search(r"천[장정]|CEILING|텍스|T-?BAR", t, re.I):
        return {"ceiling": True, "text": s.strip()}
    if re.search(r"^바닥|FLOOR", t, re.I):
        return {"mm": 0, "ref": None, "text": s.strip()}
    return None


# ------------------------------------------------------------ 배관·배선
WIRE = re.compile(
    r"(?P<k>N?FR-?CV-?O?|TFR-?CV|F-?CV(?:-?SB)?|FR-?8|FR-?3|HFIX|HIV|(?<![A-Z])IV|CVV(?:-?SB?)?|(?<![A-Z])CV|VCT[Ff]?|XLPE|GV|F-?GV|UTP|FTP|STP|S/FTP|동축|HFBT|ECX|RG-?\d+|광케이블|F/?O|SM|MM|STP|TIV|SW)\s*"
    r"(?P<a>(?:[^()\[\]/+,]|/(?=\s*\d+\s*C\b)|,(?=\d{3}))*)", re.I)
COND = re.compile(r"(?P<m>ST(?:EEL)?|HI-?PVC|HI|PVC|CD(?:-?P)?|ELP|FC|FLEX(?:IBLE)?|후강|가요|아연도|GW|PE|합성수지|파상형)?\s*(?:전선관|관)?\s*[-:]?\s*\(?\s*(?P<d>\d{2,3})\s*(?:C|ø|Ø|φ|mm)?\s*(?:[Xx×]\s*(?P<n>\d+))?\s*\)?(?:\s*(?P<m2>ST(?:EEL)?|HI-?PVC|CD|ELP|PE))?", re.I)
COND_STD = {14, 16, 22, 28, 30, 36, 40, 42, 50, 54, 65, 70, 80, 82, 92, 100, 104, 125, 150, 175, 200}
COND_KO = {"ST": "강제전선관", "STEEL": "강제전선관", "후강": "강제전선관", "아연도": "강제전선관", "GW": "강제전선관", "HI-PVC": "합성수지관(HI)", "HIPVC": "합성수지관(HI)", "HI": "합성수지관(HI)",
           "PVC": "합성수지관(HI)", "합성수지": "합성수지관(HI)", "CD": "합성수지제 가요관(CD)", "CDP": "합성수지제 가요관(CD)", "CD-P": "합성수지제 가요관(CD)", "ELP": "파상형 폴리에틸렌관(ELP)", "PE": "폴리에틸렌관(PE)", "파상형": "파상형 폴리에틸렌관(ELP)",
           "FC": "금속제 가요전선관", "FLEX": "금속제 가요전선관", "FLEXIBLE": "금속제 가요전선관", "가요": "금속제 가요전선관"}
COMM_KIND = re.compile(r"UTP|FTP|STP|동축|HFBT|ECX|RG|광|F/?O|SM|MM", re.I)


def parse_wiring(s: str):
    """'HFIX 2.5sq x 3, E-2.5 (HI 16C)' → {wires:[{kind,size,cores,n}], conduit:{mat,d,n}}"""
    if not s or len(s) > 160:
        return None
    t = s.replace("㎟", "sq").replace("mm²", "sq").replace("mm2", "sq").replace("SQ", "sq").replace("Sq", "sq").replace("，", ",")
    wires = []
    for m in WIRE.finditer(t):
        kind, a = m["k"].upper(), m["a"]
        if kind in ("SM", "MM", "SW") and not re.search(r"\d+\s*C", a, re.I):
            continue
        w = {"kind": "광케이블" if re.search(r"광|F/?O|^SM$|^MM$", kind, re.I) else kind, "size": None, "cores": None, "n": 1}
        q = re.search(r"(\d+(?:\.\d+)?)\s*sq", a)
        if q:
            w["size"] = float(q[1])
        q = re.search(r"(\d{1,3})\s*C\b(?!\s*D)", a, re.I)
        if q and int(q[1]) < 100:
            w["cores"] = int(q[1])
        q = re.search(r"(\d{1,3})\s*P\b", a, re.I)
        if q:
            w["pairs"] = int(q[1])
        q = re.search(r"CAT\.?\s*-?\s*(\d[AEae]?)", t, re.I)
        if q and kind in ("UTP", "FTP", "STP"):
            w["cat"] = q[1].upper()
        q = re.search(r"[xX×*-]\s*(\d{1,2})\s*(?:가닥|EA|조|LINE|회선|$|\s|\))", a) or re.search(r"(?:sq|P|C)\s*[xX×*]\s*(\d{1,2})", a)
        if q:
            w["n"] = int(q[1])
        elif w["size"] is None and not w["cores"] and kind not in ("UTP", "FTP", "STP", "광케이블"):
            continue
        if w["size"] is None and kind in ("HFIX", "HIV", "IV"):
            q = re.search(r"(\d+(?:\.\d+)?)", a)
            if q and float(q[1]) in (1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95, 120, 150, 185, 240):
                w["size"] = float(q[1])
        wires.append(w)
    q = re.search(r"\bE\s*-?\s*(?:HFIX|GV|F-?GV)?\s*-?\s*(\d+(?:\.\d+)?)\s*(?:sq)?", t)
    if q and wires and float(q[1]) in (1.5, 2.5, 4, 6, 10, 16, 25, 35, 50, 70, 95):
        wires.append({"kind": wires[0]["kind"] if wires[0]["kind"] in ("HFIX", "HIV", "IV") else "GV", "size": float(q[1]), "cores": None, "n": 1, "earth": True})
    cond = None
    for m in COND.finditer(t):
        d = int(m["d"])
        mat = (m["m"] or m["m2"] or "").upper().replace(" ", "")
        seg = t[m.start():m.end() + 1]
        if d in COND_STD and (mat or re.search(r"\d\s*C", seg, re.I) or ("(" in seg and ")" in seg)):
            if m["m"] is None and m["m2"] is None and re.search(r"(sq|\d)\s*[xX×/-]?\s*$", t[:m.start()]) and "(" not in seg:
                continue
            cond = {"mat": COND_KO.get(mat, "전선관"), "code": mat or None, "d": d, "n": int(m["n"] or 1)}
    if not wires and not cond:
        return None
    return {"wires": wires, "conduit": cond, "text": s.strip()}


def wire_label(w):
    a = w["kind"]
    if w.get("cat"):
        a += f" CAT.{w['cat']}"
    if w.get("size"):
        a += f" {w['size']:g}㎟"
    if w.get("cores"):
        a += f" {w['cores']}C"
    if w.get("pairs"):
        a += f" {w['pairs']}P"
    return a + (" (접지)" if w.get("earth") else "")


# ------------------------------------------------------------ 회로·분전반
CIRC = re.compile(r"^\(?([LRPEUAGC]{0,2}[LRPECST]?|전등|전열|동력)\s*[-.]?\s*(\d{1,2})\s*([a-zA-Z가-힣ㄱ-ㅎ]?)\)?$")
PANEL = re.compile(r"\b((?:[A-Z0-9]{0,4}-?)?(?:LP|PP|L/P|P/P|MCC|LV|UPS|EP|TP|DP|SP|RP|LPE|LPN|LPR|LN|LE|TB|IDF|MDF|RACK|STB|HUB)(?:\s*-\s*[A-Z0-9]{1,4}){0,3}[A-Z0-9]?)\b")
HOMERUN = re.compile(r"^((?:[A-Z0-9]{0,4}-?)?(?:LP|PP|L/P|P/P|MCC|EP|TP|DP|SP|RP|LN|LE|TB|IDF|MDF|RACK)(?:\s*-?\s*[A-Z0-9]{1,3})?)\s*[-:/ ]\s*([LRPEUSCT]?\d{1,2}(?:\s*[,.·~]\s*[LRPEUSCT]?\d{1,2})*)$")


def disp(t: str, p: dict | None = None) -> str:
    p = p or {}
    base = CATALOG.get(t, CATALOG["unknown"])[0]
    if t == "switch":
        a = f"{p.get('gang', 1)}구 스위치"
        if p.get("way"):
            a = f"{p['way']}로 스위치" + (f" {p['gang']}구" if p.get("gang", 1) > 1 else "")
        return ("일괄소등 " if p.get("all") else "") + a
    if t in ("outlet",):
        q = []
        if p.get("wp"):
            q.append("방우형")
        if p.get("dedicated"):
            q.append("전용")
        if p.get("standby"):
            q.append("대기전력차단")
        if p.get("ground"):
            q.append("접지")
        return " ".join(q + [f"{p.get('gang', 1)}구 콘센트"])
    if t in ("data_outlet", "tel_outlet"):
        return base + (f" {p['gang']}구" if p.get("gang", 1) > 1 else "")
    if t == "led_panel" and p.get("size"):
        return f"{base} {p['size'][0]}×{p['size'][1]}"
    if t == "terminal":
        return base
    return base
