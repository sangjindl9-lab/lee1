# KOREA DNA

Discover Your Korean Side. — 외국인이 회원가입 없이 한국 문화를 체험하고 원하는 언어로 결제해 개인별 결과를 받는 웹서비스.
DNA 는 문화적 표현이며 유전자·혈통·민족 검사가 아니다.

현재 상태는 `PROGRESS.md`(무엇이 됐고 무엇이 남았는지)와 `ACCEPTANCE.md`(시험 증빙)에 있다. 요약: **K-NAME 비회원 주문 한 경로가 끝까지 동작**하고, 나머지 8개 서비스·관리자·14개 언어 번역은 남아 있다. 실제 판매는 열려 있지 않다.

## 1. 설치와 실행

준비물: Node 22.12 이상, pnpm 10, 그리고 (도커) 또는 (PostgreSQL 16 서버 + Redis 7 서버), PDF 용 Chrome/Chromium.

```bash
cp .env.example .env        # APP_SECRET(32자 이상), S3 키 등을 채운다. 로컬 s3rver 는 S3_ACCESS_KEY_ID=S3RVER, S3_SECRET_ACCESS_KEY=S3RVER
pnpm setup                  # 설치 → 로컬 서비스 → 마이그레이션 → 시드
pnpm dev                    # http://localhost:3100 (웹) + 워커
```

- 도커가 있으면 `docker compose up -d` 뒤 `pnpm db:migrate && pnpm db:seed && pnpm dev`.
- 도커가 없으면 `pnpm services:up` 이 설치된 Postgres·Redis 와 npm 의 s3rver·MailDev 를 띄운다.
- 테스트 메일함: http://127.0.0.1:1080
- Chrome 위치가 표준이 아니면 `.env` 에 `CHROME_PATH` 를 적는다.

## 2. 운영 매뉴얼

| 프로세스 | 명령 | 역할 |
| --- | --- | --- |
| web | `pnpm start:web` | 화면·API. `/api/health`(생존), `/api/ready`(DB·Redis·워커 하트비트) |
| worker | `pnpm start:worker` | outbox 중계(1초), 생성 작업, 결제 대조(15초), 멈춘 작업 재투입(30초), 하트비트(5초) |
| 마이그레이션 | `pnpm db:migrate` | 배포마다 한 번. advisory lock 으로 동시에 떠도 한 번만 적용 |

- 운영 모드(`APP_MODE=production`)는 모의 결제, 문장 틀 해설, 로컬 메일함·저장소 자격증명, http 주소가 하나라도 있으면 **시작을 거부**한다.
- 결제가 "확인 중"에 머물면 워커의 대조 작업이 PG 조회로 닫는다. 수동 개입이 필요한 경우는 `audit_events` 의 `payment.mismatch`, `payment.duplicate_canceled`, `job.failed_final` 을 본다(관리자 화면은 아직 없다 → SQL 로 조회).
- 최종 실패한 생성 작업은 `outbox_events` 의 `admin.alert` 로 남는다. 자동 환불은 아직 구현되지 않았으므로 지금은 사람이 처리해야 한다.

## 3. 관리자

`/admin` 화면은 아직 없다. 시드는 `.env` 의 `ADMIN_LOGIN_ID`, `ADMIN_INITIAL_PASSWORD`(12자 이상)가 있을 때만 최고관리자 계정을 만든다. 저장소와 이미지에는 기본 비밀번호가 들어 있지 않다.
가격 변경은 `product_versions` 에 새 버전 행을 넣는 방식이다(기존 주문은 주문 당시 버전을 참조). 판매 잠금 해제는 `products.sales_lock_reason` 을 비운다 — 엔진 검증과 PG 계약이 끝난 뒤에만.

## 4. Railway 배포 준비

서비스 4개 + 외부 저장소:

| 서비스 | 구성 | 시작 명령 |
| --- | --- | --- |
| web | 이 저장소의 Dockerfile | `pnpm start:web` (배포 전 명령 `pnpm db:migrate`) |
| worker | 같은 이미지 | `pnpm start:worker` |
| PostgreSQL | Railway 플러그인 | `DATABASE_URL` 연결 |
| Redis | Railway 플러그인 | `REDIS_URL` 연결. `maxmemory-policy noeviction` 필요(BullMQ) |
| 비공개 저장소 | Cloudflare R2 · AWS S3 등 | `S3_*`. 임시 디스크에 결과 파일을 두지 않는다 |

- 헬스체크 경로 `/api/health`, 준비 상태 `/api/ready`.
- 롤백: Railway 의 이전 배포로 되돌린다. 마이그레이션은 앞으로만 가므로, 컬럼을 지우는 변경은 "코드 배포 → 다음 배포에서 삭제" 두 단계로 나눈다.
- 이 저장소의 Dockerfile 과 Compose 는 작성 환경의 네트워크 제한으로 **실제 빌드·기동을 확인하지 못했다**.
- 실제 배포, 유료 리소스 생성, 원격 push 는 하지 않았다.

## 5. API

| 메서드 · 경로 | 인증 | 설명 |
| --- | --- | --- |
| POST /api/kname/preview | 없음(하루 12회/IP) | 무료 이름 1개. DB 에 유료 데이터 없음 |
| POST /api/auth/otp/request · verify | 없음(속도 제한) | 이메일 6자리 코드. 성공 시 세션 쿠키 |
| POST /api/orders | 세션 | 주문 생성. 가격은 서버가 상품 버전에서 읽는다 |
| POST /api/orders/:ref/pay | 세션(본인) | 결제 시작. 확인 중인 시도가 있으면 409 `verifying` |
| GET /api/orders/:ref/status | 세션(본인) | 국면·단계. AI 호출 없음 |
| POST /api/orders/:ref/resend | 세션(본인) | 결과 메일 재발송(주문당 3회) |
| GET /api/payments/return/:provider | — | 결제 후 복귀. 서버가 PG 에 승인·조회 후 주문 화면으로 303 |
| POST /api/webhooks/:provider | PG 서명 | 중복 제거 후 조회로 반영 |
| GET /api/files/:id | 세션(본인) | 비공개 파일 전달. 저장소 주소 비노출 |
| GET /api/access/:token | 만료형 토큰 | 메일 링크 → 세션 → 주문 화면 |
| POST /api/mock-pg/authorize | 세션(본인), 운영 아님 | 테스트 결제 승인·거절 |

상태를 바꾸는 요청은 같은 출처만 받는다(SameSite=Lax 쿠키 + Origin 검사).

## 6. 결제 계약·설정 표

| 공급자 | 수단·통화 | 필요한 것 | 환경변수 | 상태 |
| --- | --- | --- | --- | --- |
| mock | USD | 없음 | `PAYMENT_PROVIDERS=mock` | 로컬 전용. 운영 시작 차단 |
| 토스페이먼츠 | 해외 카드(USD MID), 국내·해외 카드(KRW MID), 토스 경유 PayPal(USD) | 해외카드·다통화·PayPal 계약, 통화별 MID, 외화결제 variantKey, 웹훅 보안 키 | `TOSS_CLIENT_KEY` `TOSS_SECRET_KEY` `TOSS_MID_USD` `TOSS_MID_KRW` `TOSS_VARIANT_KEY_USD` `TOSS_WEBHOOK_SECRET` | 어댑터 작성, 샌드박스 미검증. 결제위젯 화면 미구현 |
| PayPal 직접 | USD | REST 앱, 웹훅 ID | `PAYPAL_ENV` `PAYPAL_CLIENT_ID` `PAYPAL_CLIENT_SECRET` `PAYPAL_WEBHOOK_ID` | 어댑터 작성, 샌드박스 미검증 |

- 키는 채팅이나 저장소에 넣지 않고 배포 환경의 변수로만 넣는다. 토스: 개발자센터 → API 키 / 웹훅. PayPal: developer.paypal.com → Apps & Credentials.
- 키가 없으면 그 공급자는 등록되지 않고, 결제수단이 없는 상품은 결제 버튼이 비활성으로 남는다.
- 운세 등 PG 가 승인하지 않은 업종은 `products.sales_lock_reason` 으로 묶음까지 함께 잠근다. 상품명을 바꿔 위장하지 않는다.
- 표시 통화 중 계약이 없는 통화는 참고 표시만 한다(현재 청구 통화는 USD 하나).

## 7. AI 설정 표

| 기능 | 어댑터 | 환경변수 | 상태 |
| --- | --- | --- | --- |
| 이름 해설 문장 | `template`(로컬 문장 틀. 현재 영어·한국어 틀만 있음) | `AI_TEXT_PROVIDER=template` | 로컬 전용. 결과에 TEST 표시 |
| 이름 해설 문장 | `anthropic`(Messages API, 도구 호출로 구조화) | `ANTHROPIC_API_KEY` `AI_TEXT_MODEL` `AI_TEXT_PRICE_IN_PER_MTOK_CENTS` `AI_TEXT_PRICE_OUT_PER_MTOK_CENTS` | 작성, 유료 호출 미승인으로 미검증 |
| 음성(TTS)·이미지·비전·번역·검수 | 미구현 | `TTS_PROVIDER` `IMAGE_PROVIDER` | 해당 구성품 미판매 |

모델명과 단가는 설정값이다. 단가가 없으면 원가를 "추정"으로 표시한다. 계산값(이름·한자·로마자)은 엔진이 만들고 모델에게서는 문장만 받는다.

## 8. 예상 비용 산식(운영 전 확정 필요)

주문 1건 공헌이익 = 판매가 − PG 수수료(판매가 × 요율 + 건당 고정액) − AI 원가(입력 토큰 × 입력 단가 + 출력 토큰 × 출력 단가) − 메일 1~3통 단가 − 저장(PDF 약 0.4MB × 보관 개월 × GB 단가) − 환불 충당(환불률 × 판매가).
고정비 = Railway web + worker + PostgreSQL + Redis 월 요금 + 저장소 기본료 + 메일 공급자 기본료.
요율·단가는 계약 전이라 넣지 않았다. K-NAME 해설 1건은 입력 약 1.5천·출력 약 2천 토큰 규모로 설계했다(실측 전 추정).

## 9. 백업·복구

- DB: Railway PostgreSQL 의 일일 백업 + 주 1회 `pg_dump --format=custom` 을 비공개 저장소의 별도 버킷으로. 복구는 `pg_restore --clean --if-exists` 후 `pnpm db:migrate`.
- 저장소: 버전 관리 또는 교차 리전 복제를 켠다. 결과 파일은 `results/<결과 ID>/` 아래에 있고 DB 의 `file_objects` 가 색인이다.
- Redis 는 큐 상태만 담는다. 잃어도 outbox 와 작업 재투입 루프가 DB 를 기준으로 다시 채운다.
- 복구 리허설은 **아직 하지 않았다**.

## 10. 폴더

```
apps/web        화면·API          apps/worker     큐 워커
packages/core   주문·결제·생성     packages/db     스키마·마이그레이션·시드
packages/payments 결제 공급자      packages/engines 결정론적 엔진
packages/i18n   16개 언어 리소스   evidence/       시험 로그·화면·PDF
docs/           지시서 원문, 의존성 라이선스 목록
```
