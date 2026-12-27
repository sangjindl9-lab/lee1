# 전기통신도면 도우미 (Electrical & ICT Drawing Assistant)

전기·정보통신 도면(DWG, DXF, PDF, 스캔, 사진)을 올리면 벽·문·창·기구·회로를 읽어 3D 건물로 세우고, 기구 설치 위치와 치수, 회로, 물량을 보여 주는 프로그램입니다.
한 엔진을 웹(Railway)과 Windows 설치형이 같이 씁니다. 외부 AI나 유료 API를 쓰지 않으며 도면은 서버(설치형은 내 컴퓨터) 밖으로 나가지 않습니다.

## 구성

| 폴더 | 내용 |
|---|---|
| `backend/app/engine` | 도면 해석 엔진: 불러오기, 도면 분리·분류, 축척, 범례, 벽체, 정합, 기구, 회로, 물량, 검토, 비교, 질문 |
| `backend/app` | API 서버(FastAPI), 암호화 저장, 분석 작업 프로세스 |
| `frontend` | 화면(React, three.js) |
| `installer` | Windows 실행 파일(PyInstaller)과 설치 파일(Inno Setup) |
| `samples/make_samples.py` | 정답을 아는 시험 도면 만들기 |
| `backend/tests` | API 시험, 참조 도면 시험, 정확도 측정 |
| `docs` | 엔진 비교, 기능 상태, 정확도 |

## 실행

```bash
pip install -r backend/requirements.txt          # Python 3.13, tesseract-ocr + kor 필요
cd frontend && npm ci --legacy-peer-deps && npm run build && cd ..
cd backend && DWG2DXF=/opt/libredwg/bin/dwg2dxf uvicorn app.main:app --port 8000
```

## 환경 변수

| 이름 | 뜻 |
|---|---|
| `DATA_DIR` | 저장 폴더(볼륨) |
| `DATA_KEY` | 저장 암호화 키. 없으면 저장 폴더에 임의 키를 만든다. 바꾸면 이전 자료를 열 수 없다 |
| `ADMIN_ID`, `ADMIN_PASSWORD_HASH` | 관리자 화면(`/#/admin`) 로그인. 비밀번호는 bcrypt 해시로만 둔다 |
| `DWG2DXF`, `DWGREAD`, `DWG_CONVERTER_CMD` | DWG 변환기 위치. ODA 변환기로 바꿀 때 `DWG_CONVERTER_CMD` 사용 |
| `WORKERS`, `JOB_TIMEOUT`, `MAX_FILE_MB` | 동시 분석 수, 제한 시간(초), 파일 크기 제한 |

## 시험

```bash
python samples/make_samples.py                   # samples/out 에 시험 도면 생성
KOR_TTF=나눔고딕.ttf python samples/make_ks.py      # 범례 없는 KS 기호 도면, 옥외 도면
cd backend && python -m pytest -q tests && python -m tests.evaluate A B C D E
```

사용한 외부 구성요소와 라이선스는 `LICENSES/README.md`에 있습니다.
