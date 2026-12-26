"""엑셀 물량산출서 · 설계변경 증감표 · PDF 보고서"""
from __future__ import annotations

import io
import os
from datetime import datetime
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter as CL

from .takeoff import DEF, checks, quantities

THIN = Side(style="thin", color="9AA0A6")
BOX = Border(left=THIN, right=THIN, top=THIN, bottom=THIN)
HF = PatternFill("solid", fgColor="E9ECEF")
SUBF = PatternFill("solid", fgColor="F6F7F8")
F = lambda b=False, s=10, c="000000": Font(name="맑은 고딕", bold=b, size=s, color=c)  # noqa: E731
MID = Alignment(horizontal="center", vertical="center", wrap_text=True)
LEF = Alignment(vertical="center", wrap_text=True)


def _sheet(wb, title, name, heads, widths, info):
    ws = wb.create_sheet(title)
    n = len(heads)
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=n)
    ws["A1"] = title
    ws["A1"].font, ws["A1"].alignment = F(True, 16), Alignment(horizontal="center", vertical="center")
    ws.row_dimensions[1].height = 32
    ws["A2"] = f"공사명 : {name}"
    ws["A2"].font = F(True)
    ws["A3"] = info
    ws["A3"].font = F(False, 9, "5F6368")
    for i, (h, w) in enumerate(zip(heads, widths), 1):
        c = ws.cell(4, i, h)
        c.font, c.fill, c.border, c.alignment = F(True), HF, BOX, MID
        ws.column_dimensions[CL(i)].width = w
    ws.row_dimensions[4].height = 24
    ws.freeze_panes = "A5"
    ws.print_title_rows = "4:4"
    ws.page_setup.orientation, ws.page_setup.paperSize = "landscape", 9
    ws.page_setup.fitToWidth, ws.page_setup.fitToHeight = 1, 0
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.oddFooter.center.text = "&P / &N"
    ws.page_margins.left = ws.page_margins.right = 0.4
    return ws


def _put(ws, r, vals, fmt=None, bold=False, fill=None):
    for i, v in enumerate(vals, 1):
        c = ws.cell(r, i, v)
        c.font, c.border = F(bold), BOX
        c.alignment = LEF if isinstance(v, str) and not str(v).startswith("=") else Alignment(vertical="center")
        if fill:
            c.fill = fill
        if fmt and i in fmt:
            c.number_format = fmt[i]


def xlsx(M, name, opt=None, diff=None) -> bytes:
    Q = quantities(M, opt)
    o = {**DEF, **(opt or {})}
    wb = Workbook()
    wb.remove(wb.active)
    now = datetime.now().strftime("%Y-%m-%d")
    # 총괄
    ws = _sheet(wb, "물량 총괄표", name, ["공종", "구분", "품 명", "규 격", "단위", "수량", "산출 구분", "비 고"], [8, 14, 30, 26, 7, 12, 20, 30], f"작성일 {now} · 길이는 도면 연결선 기준 추정 물량이며 실제 시공 경로 확정 후 조정이 필요합니다")
    det_ref = {}
    ws2 = _sheet(wb, "층별 산출내역", name, ["공종", "구분", "품 명", "규 격", "층", "상태", "단위", "직접 확인 수량", "평면 경로", "수직 구간", "분전반까지(추정)", "여장", "할증률(%)", "할증", "합계", "산출 구분", "산출 근거"],
                 [7, 12, 28, 22, 8, 7, 6, 11, 11, 11, 13, 9, 9, 9, 12, 18, 34], f"작성일 {now} · 평면 경로·수직 구간 단위 m")
    r = 5
    for q in Q:
        L = q["unit"] == "m"
        _put(ws2, r, [q["disc"], q["cat"], q["name"], q["spec"], q["floorName"], q["status"], q["unit"], None if L else q["direct"], q["path"] if L else None, q["vertical"] if L else None, q["home"] if L else None, q["slack"] if L else None, q["rate"] if L else None,
                      f"=ROUND((I{r}+J{r}+K{r}+L{r})*M{r}/100,1)" if L else None, f"=I{r}+J{r}+K{r}+L{r}+N{r}" if L else f"=H{r}", q["kind"], q["basis"]], {k: "#,##0.0" for k in (9, 10, 11, 12, 14)} | {15: "#,##0.0" if L else "#,##0", 8: "#,##0"})
        det_ref.setdefault((q["disc"], q["cat"], q["name"], q["spec"], q["unit"]), []).append((r, q))
        r += 1
    r = 5
    for (a, b, c, d, u), L in det_ref.items():
        kinds = sorted({q["kind"] for _, q in L})
        st = {q["status"] for _, q in L}
        _put(ws, r, [a, b, c, d, u, "=" + "+".join(f"'층별 산출내역'!O{i}" for i, _ in L), " / ".join(kinds), "" if st == {"신설"} else ", ".join(sorted(st))], {6: "#,##0.0" if u == "m" else "#,##0"})
        r += 1
    # 기구 설치표
    FN = {f["id"]: f["name"] for f in M["floors"]}
    ws = _sheet(wb, "기구 설치 위치표", name, ["층", "번호", "기구명", "규격", "설치 장소", "분전반·회로", "설치 높이(cm)", "높이 근거", "문틀에서(cm)", "왼쪽 벽(cm)", "오른쪽 벽(cm)", "가까운 축선(mm)", "도면", "확인"],
                [7, 11, 22, 20, 14, 16, 10, 26, 10, 10, 10, 20, 16, 10], f"작성일 {now} · 치수는 도면에 그려진 벽선 기준 · '가정'은 도면에 근거가 없는 값")
    ST = {s["id"]: s for s in M["sheets"]}
    CC = {c["id"]: c["name"] for c in M["circuits"]}
    r = 5
    for d in sorted([d for d in M["devices"] if not d.get("deleted")], key=lambda d: (d["floor"], d["disc"], d["group"], d["no"])):
        z = d["dims"]
        g = lambda k: round(z[k]["mm"] / 10, 1) if k in z else None  # noqa: E731,B023
        ax = d.get("axis") or {}
        _put(ws, r, [FN[d["floor"]], d["no"], d["name"], d["spec"], d["roomName"] or "", ", ".join(CC[c] for c in d.get("circuits", [])[:2] if c in CC), round(d["z"] / 10, 1), d["zBasis"] + ("" if d["zSure"] else " (가정)"), g("door"), g("left"), g("right"),
                     " / ".join(f"{ax[k]['n']}{ax[k]['mm']:+.0f}" for k in ("x", "y") if k in ax), ST[d["sheets"][0]["id"]]["number"] or ST[d["sheets"][0]["id"]]["title"], "" if d["sure"] and d["posSure"] else "확인 필요"], {7: "#,##0.0", 9: "#,##0.0", 10: "#,##0.0", 11: "#,##0.0"})
        r += 1
    # 회로표
    ws = _sheet(wb, "회로별 산출", name, ["층", "분전반", "회로", "차단기", "부하", "기구 수", "배관·배선", "규격 근거", "평면 경로(m)", "수직(m)", "분전반까지 추정(m)", "도면"], [7, 10, 10, 22, 26, 8, 28, 30, 11, 10, 13, 14], f"작성일 {now}")
    r = 5
    for c in M["circuits"]:
        h = c.get("home")
        _put(ws, r, [FN[c["floor"]], c["panel"] or "", c["circ"] or "번호 없음", c["breaker"] or "", c["load"] or "", len(c["devices"]), c["spec"]["text"] if c["spec"] else "규격 미확인", c["specBasis"] or "", round(c["len2d"] / 1000, 1), round(c["lenV"] / 1000, 1), round((h["len2d"] + h["lenV"]) / 1000, 1) if h else None, ST[c["sheet"]]["number"] or ST[c["sheet"]]["title"]], {9: "#,##0.0", 10: "#,##0.0", 11: "#,##0.0"})
        r += 1
    ws = _sheet(wb, "검토 결과", name, ["구분", "항목", "내용", "층"], [12, 24, 90, 10], f"작성일 {now} · 도면 상호 비교 결과이며 법규 판정이 아닙니다")
    for i, k in enumerate(checks(M)):
        _put(ws, 5 + i, [k["level"], k["kind"], k["text"], FN.get(k["floor"], "")])
    ws = _sheet(wb, "산출 기준", name, ["항목", "값", "설명"], [28, 18, 90], f"작성일 {now}")
    rows = [("전선관 할증률", f"{o['scConduit']}%", "표준품셈 옥내 전선관 할증률(화면에서 변경 가능)"), ("전선 할증률", f"{o['scWire']}%", "표준품셈 옥내전선 할증률(화면에서 변경 가능)"), ("케이블 할증률", f"{o['scCable']}% / 통신 {o['scComm']}%", "표준품셈 옥내 케이블 할증률(화면에서 변경 가능)"),
            ("여장", f"기구당 {o['slackDevice']}mm · 분전반당 {o['slackPanel']}mm", "도면에 근거가 없어 기본값은 0 입니다"), ("평면 경로", "", "도면에 그려진 회로 연결선의 길이입니다. 실제 배관 경로와 다를 수 있습니다"), ("수직 구간", "", "천장(천장고+150mm) 또는 바닥 배관에서 기구 설치 높이까지의 거리입니다"), ("분전반까지(추정)", "", "도면에 화살표(인출)만 있고 선이 없는 구간을 직각 경로로 추정한 값입니다")]
    for f in M["floors"]:
        rows.append((f"{f['name']} 층고 / 천장고", f"{f['h']:,.0f} / {f['ceil']:,.0f} mm", f"{f['hBasis']} / {f['ceilBasis']}"))
    for i, q in enumerate(rows):
        _put(ws, 5 + i, list(q))
    if diff:
        _diff_sheets(wb, name, diff, FN, now)
    b = io.BytesIO()
    wb.save(b)
    return b.getvalue()


def _diff_sheets(wb, name, diff, FN, now):
    ws = _sheet(wb, "설계변경 증감표", name, ["공종", "구분", "품 명", "규 격", "단위", "변경 전", "변경 후", "증 감"], [8, 14, 30, 26, 7, 12, 12, 12], f"작성일 {now} · 길이는 도면 연결선 기준 추정 물량")
    r = 5
    for q in diff["quantity"]:
        k = "#,##0.0" if q["unit"] == "m" else "#,##0"
        _put(ws, r, [q["disc"], q["cat"], q["name"], q["spec"], q["unit"], q["before"], q["after"], f"=G{r}-F{r}"], {6: k, 7: k, 8: k + ";[Red]-" + k + ";-"}, fill=None if abs(q["delta"]) > 0.05 else SUBF)
        r += 1
    ws = _sheet(wb, "설계변경 내역", name, ["변경", "층", "번호", "기구명", "내용", "설치 장소"], [14, 8, 12, 26, 60, 18], f"작성일 {now}")
    for i, c in enumerate(diff["changes"]):
        _put(ws, 5 + i, [c["kind"], FN.get(c["floor"], str(c["floor"])), c["no"], c["name"], c["detail"], c.get("room") or ""])


def diff_xlsx(name, diff, FN) -> bytes:
    wb = Workbook()
    wb.remove(wb.active)
    _diff_sheets(wb, name, diff, FN, datetime.now().strftime("%Y-%m-%d"))
    b = io.BytesIO()
    wb.save(b)
    return b.getvalue()


# ---------------------------------------------------------------- PDF
def _font():
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.cidfonts import UnicodeCIDFont
    from reportlab.pdfbase.ttfonts import TTFont
    if "KR" in pdfmetrics.getRegisteredFontNames():
        return "KR", "KRB"
    here = Path(__file__).resolve().parents[1] / "data" / "fonts"
    try:
        pdfmetrics.registerFont(TTFont("KR", str(here / "Pretendard-Regular.ttf")))
        pdfmetrics.registerFont(TTFont("KRB", str(here / "Pretendard-SemiBold.ttf")))
        return "KR", "KRB"
    except Exception:
        pdfmetrics.registerFont(UnicodeCIDFont("HYGothic-Medium"))
        return "HYGothic-Medium", "HYGothic-Medium"


def pdf(M, name, opt=None, shots=None) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import Image, PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle
    f, fb = _font()
    H1 = ParagraphStyle("h1", fontName=fb, fontSize=18, leading=24, spaceAfter=4)
    H2 = ParagraphStyle("h2", fontName=fb, fontSize=12, leading=17, spaceBefore=10, spaceAfter=5)
    P = ParagraphStyle("p", fontName=f, fontSize=9, leading=13, textColor=colors.HexColor("#333333"))
    C = ParagraphStyle("c", fontName=f, fontSize=8, leading=10.5)
    CB = ParagraphStyle("cb", fontName=fb, fontSize=8, leading=10.5)
    esc = lambda s: str(s if s is not None else "").replace("&", "&amp;").replace("<", "&lt;")  # noqa: E731
    def tab(head, rows, w):
        t = Table([[Paragraph(esc(h), CB) for h in head]] + [[Paragraph(esc(v), C) if not isinstance(v, (int, float)) else Paragraph(f"{v:,.1f}" if isinstance(v, float) else f"{v:,}", ParagraphStyle("r", parent=C, alignment=2)) for v in r] for r in rows], colWidths=[x * mm for x in w], repeatRows=1)
        t.setStyle(TableStyle([("GRID", (0, 0), (-1, -1), 0.4, colors.HexColor("#A9AEB4")), ("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#ECEEF0")), ("VALIGN", (0, 0), (-1, -1), "MIDDLE"), ("TOPPADDING", (0, 0), (-1, -1), 2.2), ("BOTTOMPADDING", (0, 0), (-1, -1), 3)]))
        return t
    b = io.BytesIO()
    doc = SimpleDocTemplate(b, pagesize=landscape(A4), leftMargin=14 * mm, rightMargin=14 * mm, topMargin=13 * mm, bottomMargin=13 * mm, title=f"{name} 물량산출 보고서")
    E = [Paragraph("전기·정보통신 물량산출 보고서", H1), Paragraph(f"공사명 : {esc(name)}　　작성일 : {datetime.now():%Y-%m-%d}", P), Spacer(1, 4)]
    if shots:
        for s in shots[:3]:
            try:
                im = Image(io.BytesIO(s))
                k = min(250 * mm / im.imageWidth, 118 * mm / im.imageHeight)
                im.drawWidth, im.drawHeight = im.imageWidth * k, im.imageHeight * k
                E += [im, Spacer(1, 6)]
            except Exception:
                pass
    E.append(Paragraph("건물 정보", H2))
    E.append(tab(["층", "바닥 높이", "층 높이", "근거", "천장 높이", "근거", "실 수"], [[x["name"], f"{x['z']:,.0f}", f"{x['h']:,.0f}", x["hBasis"], f"{x['ceil']:,.0f}", x["ceilBasis"], len(x["rooms"])] for x in M["floors"]], [18, 22, 22, 75, 22, 85, 20]))
    Q = quantities(M, opt)
    T = {}
    for q in Q:
        k = (q["disc"], q["cat"], q["name"], q["spec"], q["unit"])
        v = T.setdefault(k, [0, set()])
        v[0] += q["total"]
        v[1].add(q["kind"])
    E.append(PageBreak())
    E.append(Paragraph("물량 총괄", H2))
    E.append(Paragraph("배관·배선 길이는 도면의 회로 연결선을 따라 잰 추정 물량(수직 구간·분전반까지 추정 거리·할증 포함)입니다. 실제 배관 경로가 정해지면 달라질 수 있습니다.", P))
    E.append(Spacer(1, 4))
    E.append(tab(["공종", "구분", "품명", "규격", "단위", "수량", "산출 구분"], [[*k, float(v[0]) if k[4] == "m" else int(v[0]), " / ".join(sorted(v[1]))] for k, v in T.items()], [16, 28, 66, 56, 14, 24, 62]))
    FN = {x["id"]: x["name"] for x in M["floors"]}
    CC = {c["id"]: c["name"] for c in M["circuits"]}
    for x in M["floors"]:
        D = sorted([d for d in M["devices"] if d["floor"] == x["id"] and not d.get("deleted")], key=lambda d: (d["disc"], d["group"], d["no"]))
        if not D:
            continue
        E += [PageBreak(), Paragraph(f"{esc(x['name'])} 기구 설치 위치", H2)]
        g = lambda d, k: f"{d['dims'][k]['mm']:,.0f}" if k in d["dims"] else ""  # noqa: E731
        ax = lambda d: ", ".join(f"{q['n']} {q['mm']:+,.0f}" for q in (d.get("axis") or {}).values())  # noqa: E731
        E.append(tab(["번호", "기구", "장소", "회로", "바닥에서(mm)", "문틀(mm)", "왼쪽 벽(mm)", "오른쪽 벽(mm)", "축선(mm)", "확인"],
                     [[d["no"], d["name"], d["roomName"] or "", ", ".join(CC[c] for c in d.get("circuits", [])[:2] if c in CC), f"{d['z']:,.0f}" + ("" if d["zref"] in ("중심", "천장면") else f" ({d['zref']})"), g(d, "door"), g(d, "left"), g(d, "right"), ax(d), ("" if d["zSure"] else "높이 가정 ") + ("" if d["sure"] and d["posSure"] else "확인 필요")] for d in D[:1500]], [22, 50, 28, 30, 26, 20, 22, 24, 34, 18]))
    E.append(Paragraph("치수는 도면에 그려진 벽선 기준입니다. 마감 두께와 시공 오차는 포함하지 않았습니다. '높이 가정'은 도면에 높이 표기가 없어 통상값을 쓴 기구입니다.", P))
    K = checks(M)
    if K:
        E.append(PageBreak())
        E.append(Paragraph("검토 결과", H2))
        E.append(tab(["구분", "항목", "층", "내용"], [[k["level"], k["kind"], FN.get(k["floor"], ""), k["text"]] for k in K[:60]], [22, 48, 16, 180]))
    def foot(c, d):
        c.setFont(f, 8)
        c.setFillColor(colors.HexColor("#777777"))
        c.drawRightString(landscape(A4)[0] - 14 * mm, 7 * mm, f"{d.page}")
        c.drawString(14 * mm, 7 * mm, "전기통신도면 도우미")
    doc.build(E, onFirstPage=foot, onLaterPages=foot)
    return b.getvalue()


__all__ = ["xlsx", "pdf", "diff_xlsx", "os"]
