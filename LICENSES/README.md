# 외부 구성요소

| 구성요소 | 용도 | 라이선스 |
|---|---|---|
| LibreDWG (커밋 a8ccb1f) | DWG → DXF 변환. 별도 실행 파일로만 호출 | GPL-3.0 이상 (`LibreDWG-GPLv3.txt`), 소스: github.com/LibreDWG/libredwg |
| Tesseract OCR, kor·eng 학습 자료 | 스캔 도면 글자 인식 | Apache-2.0 |
| PDFium, pypdfium2 | PDF 읽기 | BSD-3-Clause, Apache-2.0 |
| ezdxf | DXF 읽기 | MIT |
| FastAPI, uvicorn, python-multipart | 서버 | MIT, BSD, Apache-2.0 |
| NumPy, SciPy, Shapely, OpenCV, Pillow | 계산·그림 처리 | BSD, Apache-2.0, HPND |
| openpyxl, ReportLab | 엑셀·PDF 출력 | MIT, BSD |
| cryptography, bcrypt | 암호화 | Apache-2.0, BSD |
| React, three.js, zustand, three-mesh-bvh, three-gpu-pathtracer | 화면·3D | MIT |
| lucide | 아이콘 | ISC |
| N8AO, @pmndrs/assets(HDRI) | 음영, 환경광 | CC0 |
| postprocessing | 화면 효과 | Zlib |
| Pretendard | 글꼴 | SIL OFL 1.1 |

기구 3D 모델과 바닥·벽 무늬는 이 프로젝트에서 코드로 직접 만든 것이라 외부 모델 파일이 없습니다.
LibreDWG는 GPL이므로 설치 파일을 배포할 때 위 라이선스 문서와 소스 위치를 함께 제공해야 합니다. 상용 납품에서 GPL 구성요소를 원하지 않으면 ODA SDK 등으로 바꿀 수 있습니다(`docs/엔진비교.md`).
