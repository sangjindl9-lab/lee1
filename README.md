# 이음과 문서 — 한글 · 엑셀 · 워드 · PPT 편집뷰어 (안드로이드)

한컴독스처럼 한글 문서를 휴대폰에서 열어 보고, 고치고, **같은 확장자(.hwp / .hwpx)로 저장**하는 앱입니다.
인터넷 없이 동작합니다(문서가 서버로 올라가지 않습니다).

## 설치
저장소의 **Releases → "이음과 문서 앱 (최신)" → `eum-hwp.apk`** 를 휴대폰에서 내려받아 설치합니다.
`eum-hwp` 브랜치에 올리면 GitHub Actions 가 APK 를 자동으로 다시 만듭니다.

## 기능
- 홈: 문서 열기 · 새 문서 · 최근 문서
- 파일 관리자/메신저에서 문서 파일을 눌러 "이음과 문서"로 바로 열기
- **한글(hwp · hwpx)**: 보기 ↔ 편집 전환, 글자·문단 모양, 표, 그림, 머리말/꼬리말, 각주, 수식, 쪽 설정, 찾기, PDF로 저장/인쇄
- **엑셀(xlsx · xlsm · csv · 구형 xls)**
  - 셀 값/수식 고치기(자동 재계산), 셀 서식(굵게·기울임·밑줄·크기·글자색·채우기·맞춤·줄바꿈·테두리·표시 형식)
  - 행·열 추가·삭제 — 수식, 병합, 그림·차트 위치, 차트 자료 범위, 이름 정의(인쇄 영역)를 함께 민다
  - 정렬(오름/내림, 제목 줄 제외 선택), 필터(보기 전용), 찾기·바꾸기, 사진·글 상자 넣기
  - 저장할 때 그림·도형·차트는 원본 그대로 유지. 피벗 표·매크로는 빠질 수 있음(첫 덮어쓰기 때 확인)
  - 구형 xls 는 값·수식·병합·열 너비만 가져오고(글꼴·색·테두리 제외) xlsx 로 저장. csv 는 csv 로 저장
- **워드(docx) · PPT(pptx)**: 문단/슬라이드 글자 고치기, 글자 모양(굵게·기울임·밑줄·크기·색), 문단 추가·삭제, 슬라이드 복제·삭제, 찾기·바꾸기
  - 손대지 않은 그림·표·레이아웃은 원본 그대로. 새 표·그림 넣기는 없음
- **PDF**: 보기(쪽 이동·확대), 찾기, 공유 — 고치기는 없음
- **텍스트(txt · md · log)**: 보기·고치기·저장(EUC-KR 파일도 열림, 저장은 UTF-8), 찾기·바꾸기
- **구형 워드(doc) · PPT(ppt)**: 글자만 뽑아 보기(표·그림·서식 제외), txt 로 저장
- **자동 저장·복구**: 고치던 문서를 앱 안에 임시 보관해, 저장하지 않고 앱이 꺼져도 다음에 켤 때 되살릴 수 있음
- 저장(원본에 덮어쓰기) · 다른 이름으로 저장 · 공유

## 구성
| 위치 | 내용 |
|---|---|
| `app/www/eum/` | 우리 앱 화면(홈·상단 바·파일 연결) — `eum-shell.js`, `eum-shell.css` |
| `app/www/eum/eum-sheet.js` | 엑셀 화면. `eum/lib/` 의 ExcelJS(MIT)·fast-formula-parser(MIT)·SSF(Apache-2.0) 사용, 구형 xls 는 SheetJS(Apache-2.0)로 변환 |
| `app/www/eum/eum-office.js` | 워드·PPT 화면. 보기는 docx-preview(Apache-2.0)·pptx-preview(ISC), 고치기는 원본 XML 의 필요한 곳만 교체(JSZip) |
| `app/www/eum/eum-pdf.js` | PDF 화면. `eum/lib/pdfjs/` 의 PDF.js(Apache-2.0) 사용 |
| `app/www/eum/eum-text.js` | 텍스트 화면과 구형 doc·ppt 글자 보기. OLE 구조는 SheetJS(Apache-2.0)의 CFB 로 읽음 |
| `app/www/` (그 외) | 문서 엔진·편집기: 오픈소스 [rhwp](https://github.com/edwardkim/rhwp) v0.8.7 빌드본 (Rust → WebAssembly, MIT) |
| `app/android/` | 안드로이드 앱(Capacitor). `EumFilesPlugin.java` 가 파일 열기·저장·인쇄·공유 담당 |
| `scripts/build-www.sh` | 편집기 빌드본을 다시 만드는 스크립트 (엔진 버전 올릴 때만 사용) |

## 라이선스 고지
문서 엔진 rhwp 는 MIT 라이선스입니다(`THIRD_PARTY_rhwp_LICENSE`). 포함 글꼴과 그 밖의 고지는 `THIRD_PARTY_rhwp_NOTICES.md` 참고.
