# 이음챗 배포 안내 (eumchat-stability → eumchat)

> 사용자 승인 전에는 아래 어떤 단계도 운영에 하지 않는다.

## 현재 배포 구조(2026-12-06 확인)
- Railway 프로젝트 eumchat / 서비스 eumchat / 환경 production
- 소스: GitHub `sangjindl9-lab/lee1`, 브랜치 **`eumchat`** (이 브랜치에 푸시하면 자동 배포)
- 빌드: Railpack, 감시 경로 `src/** server/** shared/** public/** package.json index.html vite.config.js`
- 볼륨 `/data`, 헬스체크 `/health`, 복제 1개
- 수정 브랜치 `eumchat-stability` 는 배포 대상이 아님 → 푸시해도 운영 영향 없음
- GitHub Actions `eumchat-ci.yml` 은 테스트만 하고 배포하지 않음(Railway 의 checkSuites=false)

## 병합 시 함께 들어가는 설정 파일
`railway.json` (config as code — 대시보드 설정보다 우선):
```json
{ "deploy": { "startCommand": "node server/index.js", "healthcheckPath": "/health", "drainingSeconds": 15 } }
```
- `drainingSeconds: 15` — Railway 기본값은 0초(SIGTERM 직후 강제 종료)라 마지막 저장이 끊길 수 있다. 서버 종료 처리는 8초 안에 끝난다.
- `startCommand` — npm 을 거치지 않고 node 가 직접 SIGTERM 을 받도록.

## 환경변수
| 변수 | 필요 | 설명 |
|---|---|---|
| `PAYMENTS_ENABLED` | **병합 전 추가 필수** | `true` 여야 결제 지급. 없으면 꺼짐 |
| `DATA_DIR` | 있음(그대로) | `/data` |
| `ADMIN_PASSWORD`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `ANDROID_PACKAGE`, `ANDROID_SHA256`, `VAPID_*` | 있음(그대로) | 변경 없음 |
| `MAX_CONN_PER_IP` | 선택 | 기본 20 (같은 와이파이 사용자가 많으면 늘림) |
| `MAX_CONN_TOTAL` | 선택 | 기본 5000 |
| `BACKUP_EVERY_MIN`, `BACKUP_KEEP` | 선택 | 기본 60분, 48개 |
| `BROADCAST_DELAY_MS` | 선택 | 기본 1000 (회원·토크 목록 방송 묶음 간격) |
| `SHUTDOWN_TIMEOUT_MS` | 선택 | 기본 8000 |
| `ALLOW_EMPTY_DB` | 넣지 말 것 | 손상 DB 를 빈 DB 로 대체 |

## 배포 순서(승인 후)
1. 관리자 화면이나 `railway ssh` 로 현재 DB 수동 백업(`docs/DATABASE_BACKUP.md`)
2. Railway 변수에 `PAYMENTS_ENABLED=true` 추가(이 시점엔 기존 코드라 영향 없음)
3. GitHub 에서 `eumchat-stability` → `eumchat` Pull Request, CI 통과 확인 후 병합 → 자동 배포
4. 배포 로그 확인: `DB 로드: ok`, `결제 확인: 켜짐`, `Google 결제 검증 준비 완료`, `이음챗 서버 실행`
5. `https://eumchat-production.up.railway.app/health` → `{"ok":true}`
6. 관리자 → 현황 → 서버 상태: DB 정상, 결제 확인 켜짐, 백업 1개 이상
7. 앱에서: 가입·토크·대화 신청·가상 회원 표시·차단·신고 확인, 테스트 계정으로 소액 결제 1건(라이선스 테스터) → 관리자 충전 탭에 `결제 완료`
8. 이상하면 `docs/ROLLBACK_GUIDE.md`

## 배포 중 사용자 영향
볼륨을 쓰는 서비스 1대라 교체 때 수 초 끊긴다. 앱은 `server.restart` 안내를 받고 자동 재연결하며, 그 사이 보낸 요청은 재전송된다(중복 처리 없음).
