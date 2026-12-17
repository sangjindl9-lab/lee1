# 오픈소스 엔진 목록

"검증"은 이 저장소에서 실제로 돌린 명령과 결과만 적었다. 별점이나 README 의 주장은 근거로 쓰지 않았다. 버전은 `pnpm-lock.yaml` 에 고정돼 있다.

## 채택

| 기능 | 저장소·배포처 | 버전 | 라이선스 | 검증 명령 → 결과 | 실제 호출 파일 | 테스트 |
| --- | --- | --- | --- | --- | --- | --- |
| 16개 언어 라우팅·메시지 | github.com/amannn/next-intl (npm next-intl) | 4.17.4 | MIT | `pnpm test:e2e`, 20장 캡처 → /en·/ko·/ar 정상, RTL 적용 | apps/web/src/i18n/*, src/proxy.ts | e2e/t02 |
| 작업 큐 | github.com/taskforcesh/bullmq | 6.7.15 | MIT | `pnpm test:int` → 중복 투입 시 작업 1개, 5회 백오프 실관측 | packages/core/src/outbox.ts, apps/worker/src/main.ts | payments.int, fulfill.int |
| 브라우저 테스트·PDF | github.com/microsoft/playwright (playwright-core, @playwright/test) | 1.66.0 | Apache-2.0 | T02 통과, 영어·한국어 PDF 5쪽 렌더링 | packages/core/src/pdf.ts, apps/web/e2e | e2e/t02, fulfill.int |
| DB 접근·마이그레이션 | github.com/drizzle-team/drizzle-orm | 0.45.4 / kit 0.31.11 | Apache-2.0 | 빈 DB 마이그레이션 → 28 테이블 | packages/db | 전체 통합 시험 |
| 한자 음 대조 자료 | github.com/rockpicado/hanja (npm hanja) | 1.1.5 | MIT | `pnpm verify:hanja` → 270행 통과(2자 탈락시킴) | packages/engines/src/kname/verify-dictionary.ts (개발 의존성) | kname.test |
| 한자 뜻풀이 | github.com/unicode-org/unihan-database kDefinition | 커밋 c2dab924 | Unicode License V3 | 위와 같음 → 정의 328개 발췌 | packages/engines/src/kname/data/unihan-definitions.json | kname.test |
| 웹 프레임워크 | vercel/next.js, facebook/react | 16.5.3 / 19.3.1 | MIT | `pnpm build` 성공 | apps/web | e2e |
| 스타일 | tailwindlabs/tailwindcss | 4.3.5 | MIT | 빌드·캡처 | apps/web/src/app/globals.css | — |
| 입력·결과 검증 | colinhacks/zod | 4.6.7 | MIT | 단위·통합 | engines, core | kname.test, fulfill.int |
| 메일 발송 | nodemailer/nodemailer | 10.6.7 | MIT-0 | T02 에서 3통 발송 | packages/core/src/mail.ts | e2e/t02 |
| S3 호환 저장 | aws/aws-sdk-js-v3 (client-s3) | 3.1192.0 | Apache-2.0 | T02 PDF 저장·내려받기 | packages/core/src/infra.ts | e2e/t02 |
| Redis | redis/ioredis | 6.2.0 | MIT | 통합 시험 | packages/core/src/infra.ts | payments.int |
| PostgreSQL 드라이버 | brianc/node-postgres | 8.23.1 | MIT | 통합 시험 | packages/db | 전체 |
| 비밀번호 해시 | napi-rs/node-rs (argon2) | 2.2.2 | MIT | 시드에서만 사용(관리자 미구현) | packages/db/src/seed.ts | 미시험 |
| QR | soldair/node-qrcode | 1.5.4 | MIT | PDF 2쪽에 렌더링 확인 | apps/web/.../print/kname | 눈으로 확인 |
| 아이콘 | lucide-icons/lucide | 1.94.0 | ISC | 화면 캡처 | apps/web/src/components | — |
| 글꼴 Pretendard | orioncactus/pretendard | 1.3.9 | OFL-1.1 | 화면·PDF | globals.css | — |
| 글꼴 Hahmlet · Noto Serif KR · Nanum Brush Script | fontsource/font-files | 5.3.x | OFL-1.1 | 화면·PDF | globals.css | — |
| (개발 전용) 로컬 S3 | jamhall/s3rver | 3.7.1 | MIT | T02 | scripts/local-services.mjs | — |
| (개발 전용) 테스트 메일함 | maildev/maildev | 3.0.0 | MIT | T02 | scripts/local-services.mjs | — |

채택 엔진의 원본 테스트는 실행하지 않았다(패키지 배포본에 테스트가 들어 있지 않거나 시간상 생략). 대신 위 자체 통합 시험으로 실제 호출을 확인했다.

## 제외·보류

| 후보 | 결정 | 사유 |
| --- | --- | --- |
| Prisma (기본 스택) | 제외 → Drizzle | 마이그레이션 엔진 바이너리를 작업 환경에서 받을 수 없어 검증 불가. PROGRESS.md 참고 |
| cjk-unihan (npm) | 제외 | 0.0.3 으로 오래됐고 Unihan 공식 저장소에서 직접 발췌하는 쪽이 출처가 분명함 |
| Unihan kHangul(한국어 음) | 보류 | unicode.org 접근 차단, 공식 GitHub 저장소에는 이 필드가 없음. 음은 npm hanja 표로 대조했다. 접근이 되면 3중 대조로 강화 |
| tosspayments/tosspayments-sample | 미채택(참고도 못 함) | 저장소를 받지 않았다. 어댑터는 공식 문서 2건을 근거로 작성(packages/payments/src/toss.ts 주석) |
| usingsky/korean_lunar_calendar_js | 미검토 | K-SAJU 미구현. 지원 연도·윤달·간지 기준 검증 전 |
| HyperFlow-Hojung/saju-calander-api | 미검토 | K-SAJU 미구현. 절기 근사 오차·해외 시간대 검증 전 판매 금지 유지 |
| google-ai-edge/mediapipe | 미검토 | K-FACE·K-PALM·K-BEAUTY 미구현 |
| 시간대·절기, 손금 분할, 색상 보정, 메이크업, 이미지 합성·배경 제거·업스케일, TTS, 지도 엔진 | 미조사 | 해당 서비스 미구현 |

## 확인하지 못한 것

- 하위 의존성 전체의 라이선스 원문 대조(자동 수집본 `docs/dependency-licenses.json` 만 있음), 공개 보안 공지 대조, 설치 스크립트 점검.
- CycloneDX 형식 SBOM.

## 2차 추가 (2026-12-17)
| 이름 | 버전 | 라이선스 | 용도 | 비고 |
|---|---|---|---|---|
| sharp | 0.34.5 | Apache-2.0 | 업로드 사진 재인코딩·메타데이터 제거·색 측정 | 사전 빌드 libvips(LGPL-3.0-or-later)를 동적 연결로 함께 받는다. 수정 없이 사용 |
| korean-lunar-calendar | 0.4.0 | MIT | 음력↔양력 변환, 일진 대조 | 지원 범위 1000~2050 |
| @node-rs/argon2 | 2.2.2 | MIT | 관리자 비밀번호 해시 | core 에도 추가 |
