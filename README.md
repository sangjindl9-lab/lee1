# 이음 CAD

전기·통신 도면용 2D 웹 CAD (리본 UI, 150여 명령, 프로젝트 범례, 캐디 AI, DWG/DXF/PDF).

- `public/` — 배포되는 웹판 (Railway가 `server.js`로 제공). exe도 여기의 `version.json`을 보고 업데이트합니다.
- `app/` — React(Vite) 소스. `scripts/release.sh`로 빌드하면 `public/`이 갱신됩니다.
- `desktop/` — Windows exe(Electron). `update.json`의 주소에서 새 버전을 받습니다.

## 업데이트 순서
1. `app/src` 수정
2. `scripts/release.sh` 실행 → `public/` 갱신, 버전 번호 증가
3. 커밋·푸시 (eum-cad 브랜치) → Railway 자동 배포 → 설치된 exe가 30분 안에(또는 다음 실행 때) 새 버전 안내

DWG 읽기는 LibreDWG(GPL-3.0) WebAssembly를 씁니다. 상용 판매 시 라이선스를 확인하세요.
