"""DWG → DXF 자동 변환 (사용자는 DXF 변환을 신경 쓰지 않는다).

1) 환경변수 DWG_CONVERTER_CMD 가 있으면 그 변환기(예: ODA File Converter, 별도 라이선스)를 쓰고
2) 없으면 LibreDWG(dwg2dxf, GPLv3)를 '별도 실행 파일'로만 호출한다.
이전 프로젝트(K-ElecTakeoff)에서 실제 도면으로 검증한 보정 코드(동적 블록 이름 복원, 여러 줄 문자 복구)를 그대로 가져왔다.
"""
from __future__ import annotations

import os
import re
import subprocess
from pathlib import Path

import ezdxf

DWG_CONVERTER_CMD = os.environ.get("DWG_CONVERTER_CMD", "")


class ConversionError(Exception):
    pass


DWG_VERSIONS = {b"AC1012": "R13", b"AC1014": "R14", b"AC1015": "AutoCAD 2000", b"AC1018": "AutoCAD 2004",
                b"AC1021": "AutoCAD 2007", b"AC1024": "AutoCAD 2010", b"AC1027": "AutoCAD 2013", b"AC1032": "AutoCAD 2018"}


def find_dwg2dxf() -> str | None:
    import shutil
    for cand in (os.environ.get("DWG2DXF", ""), "dwg2dxf", "/opt/libredwg/bin/dwg2dxf", "/usr/local/bin/dwg2dxf"):
        p = shutil.which(cand) or (cand if Path(cand).exists() else None)
        if p:
            return p
    return None


def convert_dwg_to_dxf(dwg_path: Path, out_dir: Path) -> tuple[Path, list[str]]:
    """DWG → DXF. 1) KET_DWG_CONVERTER_CMD (예: ODA File Converter) 가 설정되면 그것을, 2) 없으면 내장 LibreDWG(dwg2dxf, GPL 별도 실행)를 쓴다.
    변환기가 없거나 실패하면 ConversionError — 성공한 척 하지 않는다. 반환: (dxf 경로, 경고 목록)"""
    out_dir.mkdir(parents=True, exist_ok=True)
    warnings: list[str] = []
    head = dwg_path.read_bytes()[:6]
    ver = DWG_VERSIONS.get(head)
    if not head.startswith(b"AC10"):
        raise ConversionError("DWG 파일 형식이 아닙니다(헤더 불일치). 파일이 손상되었는지 확인하십시오.")
    if DWG_CONVERTER_CMD:
        cmd = DWG_CONVERTER_CMD.format(**{"in": str(dwg_path), "out_dir": str(out_dir)})
        proc = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=900)
        if proc.returncode != 0:
            raise ConversionError(f"DWG 변환 실패(code {proc.returncode}): {proc.stderr[:500]}")
        cands = list(out_dir.glob("*.dxf")) + list(out_dir.glob("*.DXF"))
        if not cands:
            raise ConversionError("DWG 변환기가 DXF 파일을 생성하지 않았습니다.")
        return cands[0], warnings
    exe = find_dwg2dxf()
    if not exe:
        raise ConversionError("서버에 DWG 변환기(LibreDWG dwg2dxf)가 설치되어 있지 않습니다. 관리자에게 문의하거나 CAD 에서 DXF 로 저장해 업로드하십시오.")
    if ver is None:
        warnings.append(f"DWG 버전 코드 {head.decode(errors='replace')} — 지원 범위(R13~2018 형식) 밖일 수 있습니다.")
    out = out_dir / (dwg_path.stem + ".dxf")
    if out.exists():
        out.unlink()
    import os
    env = {**os.environ, "LD_LIBRARY_PATH": "/opt/libredwg/lib:" + os.environ.get("LD_LIBRARY_PATH", "")}
    try:
        proc = subprocess.run([exe, "-y", "-o", str(out), str(dwg_path)], capture_output=True, text=True, timeout=900, env=env)
    except subprocess.TimeoutExpired:
        raise ConversionError("DWG 변환이 15분 안에 끝나지 않았습니다. 도면을 나누거나 DXF 로 저장해 업로드하십시오.")
    if not out.exists() or out.stat().st_size < 200:
        err = (proc.stderr or proc.stdout or "")[-500:]
        raise ConversionError(f"DWG 변환 실패({ver or '버전 미상'}): {err or '출력 파일 없음'}")
    tail = out.read_bytes()
    if b"ENTITIES" not in tail:
        hint = (" AutoCAD 2007 형식(AC1021) DWG 는 변환기(LibreDWG) 지원이 불완전합니다." if head == b"AC1021" else "")
        raise ConversionError(
            f"DWG({ver or '버전 미상'})의 도면 본문(모델 공간 객체)을 읽지 못했습니다.{hint} "
            "CAD 에서 '다른 이름으로 저장' → AutoCAD 2010 또는 2013 DWG, 혹은 DXF 로 저장해 다시 올리십시오.")
    if proc.returncode != 0:
        warnings.append(f"DWG 변환기가 오류 코드 {proc.returncode} 로 끝났습니다. 도면 일부 객체가 빠졌을 수 있으니 "
                        "결과를 확인하거나 CAD 에서 DXF 로 저장해 올리십시오.")
    try:
        resolved = resolve_anonymous_inserts(dwg_path, out)
    except Exception as ex:   # 복원 실패해도 변환 결과는 사용 (경고로 알림)
        resolved, warnings = 0, warnings + [f"동적 블록 이름 복원 실패: {type(ex).__name__}"]
    if resolved:
        warnings.append(f"동적 블록 {resolved}개의 원래 블록명을 복원했습니다 (예: '*U' → 'con 1구').")
    fixed = repair_dxf_text_breaks(out)
    if fixed:
        warnings.append(f"변환된 DXF 에서 줄바꿈이 섞인 문자열 {fixed}곳을 복구했습니다 (여러 줄 문자).")
    warnings.append(f"DWG({ver or '버전 미상'}) 를 LibreDWG 로 DXF 변환했습니다. 표(ACAD_TABLE)·와이프아웃·호 치수 객체는 변환되지 않을 수 있습니다"
                    " — 범례가 CAD '표' 객체로 그려진 경우 범례 영역을 수동 지정하거나 DXF 로 저장해 올리십시오.")
    return out, warnings



def _is_group_code(line: bytes) -> bool:
    t = line.strip()
    if t[:1] == b"-":
        t = t[1:]
    return 0 < len(t) <= 4 and t.isdigit()



def find_dwgread() -> str | None:
    import shutil
    for cand in (os.environ.get("DWGREAD", ""), "dwgread", "/opt/libredwg/bin/dwgread", "/usr/local/bin/dwgread"):
        p = shutil.which(cand) or (cand if Path(cand).exists() else None)
        if p:
            return p
    return None


_HEX = re.compile(r"\(\d+\.\d+\.([0-9A-F]+)\)")


def resolve_anonymous_inserts(dwg_path: Path, dxf_path: Path, timeout: int = 600) -> int:
    """동적 블록 참조 복원. LibreDWG 는 동적 블록 인스턴스(익명 블록 *U###)를 DXF 에 이름 '*U' 로만 써서
    어떤 기호인지 잃어버린다. dwgread -v3 덤프에서
      INSERT 핸들 → 익명 블록 핸들, 익명 블록의 EED(AcDbBlockRepBTag, 코드 5) → 원본 동적 블록 핸들
    을 읽어 DXF 의 INSERT 이름을 원본 블록명(예: 'con 1구')으로 바꾼다. 바꾼 개수 반환."""
    import subprocess
    data = dxf_path.read_bytes()
    if not re.search(rb"\n\*U\d*\r?\n", data):
        return 0
    exe = find_dwgread()
    if not exe:
        return 0
    proc = subprocess.Popen([exe, "-v3", str(dwg_path)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    ins2blk: dict[str, str] = {}
    anon_src: dict[str, str] = {}
    cur_type, cur_h, cur_anon = None, None, False
    try:
        import time
        t0 = time.time()
        for raw in proc.stdout:
            if time.time() - t0 > timeout:
                proc.kill()
                break
            line = raw.decode("utf-8", "replace")
            if line.startswith("Add entity ") or line.startswith("Add table record ") or line.startswith("Add object "):
                parts = line.split()
                cur_type = parts[3] if line.startswith("Add table record") else parts[2]
                cur_h, cur_anon = None, False
                continue
            if line.startswith("handle: ") and cur_h is None:
                cur_h = line.split()[1].split(".")[-1]
                continue
            if cur_type in ("INSERT", "MINSERT") and line.startswith("block_header:"):
                m = _HEX.search(line)
                if m and cur_h:
                    ins2blk[cur_h] = m.group(1)
            elif cur_type == "BLOCK_HEADER":
                if "code: 5 [RC], entity:" in line and cur_h:
                    anon_src.setdefault(cur_h, line.rsplit("entity:", 1)[1].split()[0].strip())
    finally:
        proc.stdout.close()
        proc.wait()
    if not ins2blk or not anon_src:
        return 0
    # DXF: BLOCK_RECORD 핸들 → 이름(원래 바이트 그대로, 코드페이지 보존)
    nl = b"\r\n" if b"\r\n" in data[:2000] else b"\n"
    lines = data.split(nl)
    rec_name: dict[str, bytes] = {}
    i = 0
    n = len(lines)
    while i + 1 < n:
        if lines[i].strip() == b"0" and lines[i + 1].strip() == b"BLOCK_RECORD":
            j, h, name = i + 2, None, None
            while j + 1 < n and lines[j].strip() != b"0":
                c = lines[j].strip()
                if c == b"5" and h is None:
                    h = lines[j + 1].strip().decode("ascii", "ignore").upper()
                elif c == b"2" and name is None:
                    name = lines[j + 1]
                j += 2
            if h and name is not None:
                rec_name[h] = name
            i = j
            continue
        i += 1
    changed = 0
    i = 0
    while i + 1 < n:
        if lines[i].strip() == b"0" and lines[i + 1].strip() == b"INSERT":
            j, h, name_idx = i + 2, None, None
            while j + 1 < n and lines[j].strip() != b"0":
                c = lines[j].strip()
                if c == b"5" and h is None:
                    h = lines[j + 1].strip().decode("ascii", "ignore").upper()
                elif c == b"2" and name_idx is None:
                    name_idx = j + 1
                j += 2
            if h and name_idx is not None and re.fullmatch(rb"\*U\d*", lines[name_idx].strip()):
                tgt = ins2blk.get(h, "").upper()
                nm = rec_name.get(tgt)
                if nm is None or nm.strip().startswith(b"*"):
                    src = anon_src.get(tgt, "").upper()      # 익명 블록 → 원본 동적 블록
                    nm = rec_name.get(src)
                if nm is not None and not nm.strip().startswith(b"*"):
                    lines[name_idx] = nm
                    changed += 1
            i = j
            continue
        i += 1
    if changed:
        dxf_path.write_bytes(nl.join(lines))
    return changed

def repair_dxf_text_breaks(path: Path) -> int:
    """LibreDWG 는 여러 줄 문자(MTEXT/속성)의 줄바꿈을 그대로 써서 DXF '코드/값' 짝을 깨뜨린다.
    그룹코드 자리에 숫자가 아닌 줄이 오면 앞 값의 이어지는 줄로 보고 '\\P'(MTEXT 줄바꿈)로 합친다. 복구 건수 반환."""
    data = path.read_bytes()
    lines = data.split(b"\n")
    out: list[bytes] = []
    i, n, fixed = 0, len(lines), 0
    while i < n:
        code = lines[i].rstrip(b"\r")
        if not _is_group_code(code):
            if not code.strip() and i == n - 1:
                break
            if out:
                out[-1] = out[-1] + b"\\P" + code
                fixed += 1
                i += 1
                continue
        out.append(code)
        if i + 1 < n:
            out.append(lines[i + 1].rstrip(b"\r"))
        i += 2
    if fixed:
        path.write_bytes(b"\r\n".join(out) + b"\r\n")
    return fixed



def sanitize_dxf(src: Path, dst: Path) -> list[str]:
    """손상된 DXF 보정 (변환기 출력이 끊기거나 표 항목 이름이 빠진 경우).
    - 그룹코드/값 짝이 깨진 줄(여러 줄 문자열) 이어 붙이기
    - TABLES 의 표 항목(LAYER·LTYPE·STYLE·BLOCK_RECORD 등)에 이름(코드 2)이 없거나 비면 임시 이름 부여
    - 끝에 ENDSEC/EOF 가 없으면 추가
    반환: 고친 내용 설명 목록"""
    data = src.read_bytes()
    lines = data.replace(b"\r\n", b"\n").split(b"\n")
    pairs: list[list[bytes]] = []
    i, n, joined = 0, len(lines), 0
    while i < n:
        code = lines[i].strip()
        if not code and i >= n - 1:
            break
        if not _is_group_code(code):
            if pairs:
                pairs[-1][1] = pairs[-1][1] + b"\\P" + lines[i].rstrip(b"\r")
                joined += 1
            i += 1
            continue
        val = lines[i + 1].rstrip(b"\r") if i + 1 < n else b""
        pairs.append([code, val])
        i += 2
    fixes = []
    if joined:
        fixes.append(f"줄바꿈 섞인 문자열 {joined}곳 복구")
    out: list[list[bytes]] = []
    section, in_table, named, unnamed = None, False, 0, 0
    rec_start = None
    for k, (c, v) in enumerate(pairs):
        if c == b"0":
            # 이전 표 항목 마감: 이름이 없으면 부여
            if rec_start is not None and not named:
                unnamed += 1
                out.insert(rec_start + 1, [b"2", f"_UNNAMED_{unnamed}".encode()])
            rec_start = None
            vs = v.strip()
            if vs == b"SECTION":
                section = "?"
            elif vs == b"ENDSEC":
                section, in_table = None, False
            elif vs == b"TABLE":
                in_table = True
            elif vs == b"ENDTAB":
                in_table = False
            elif section == "TABLES" and in_table:
                rec_start, named = len(out), False
        elif c == b"2" and section == "?":
            section = v.strip().decode("ascii", "ignore")
        elif c == b"2" and rec_start is not None:
            if v.strip():
                named = True
            else:
                unnamed += 1
                v = f"_UNNAMED_{unnamed}".encode()
                named = True
        out.append([c, v])
    if unnamed:
        fixes.append(f"이름 없는 표 항목 {unnamed}개에 임시 이름 부여")
    if not out or out[-1][1].strip() != b"EOF":
        if section is not None:
            out.append([b"0", b"ENDSEC"])
        out.append([b"0", b"EOF"])
        fixes.append("파일 끝(EOF) 누락 보정 — 변환이 중간에 끊겼을 수 있음")
    dst.write_bytes(b"\r\n".join(b for pr in out for b in pr) + b"\r\n")
    return fixes


def _read_dxf_doc(path: Path):
    from ezdxf import recover
    try:
        return ezdxf.readfile(str(path)), []
    except Exception:
        pass
    try:
        doc, _aud = recover.readfile(str(path))
        return doc, ["DXF 구조 오류를 복구 모드로 읽었습니다."]
    except Exception:
        pass
    fixed = path.with_name(path.stem + ".fixed.dxf")
    fixes = sanitize_dxf(path, fixed)
    doc, _aud = recover.readfile(str(fixed))
    return doc, [f"손상된 DXF 를 보정해 읽었습니다: {', '.join(fixes) or '구조 정리'}. 누락된 객체가 있을 수 있으니 확인하십시오."]


