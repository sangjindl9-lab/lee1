# KOREA DNA — 작업 지침

외국인이 회원가입 없이 한국 문화 결과물(이름·사주 등 9개 서비스)을 결제하고 받는 독립 웹서비스. 요구사항 원문은 `docs/SPEC.md`, 진행 상태는 `PROGRESS.md`, 시험 증빙은 `ACCEPTANCE.md`. 긴 작업을 이어갈 때는 이 세 파일과 코드를 먼저 읽는다.

## 실행

```bash
pnpm setup            # 설치 + 로컬 서비스 + 마이그레이션 + 시드 (.env 는 .env.example 을 복사해 APP_SECRET 등을 채운다)
pnpm dev              # 웹(3100) + 워커
pnpm build && pnpm start:web   # 운영 빌드 실행 (워커는 pnpm start:worker)
pnpm services:up|down|status   # 도커 없이 Postgres 54329 · Redis 63799 · S3 49000 · 메일함 1025/1080
```

도커가 되면 `docker compose up -d` 가 같은 포트를 제공한다.

## 구조

- `apps/web` Next.js App Router(화면·API). `apps/worker` 큐 워커(outbox 중계, 생성, 결제 대조, 하트비트).
- `packages/db` Drizzle 스키마·마이그레이션·시드. `packages/core` 주문·결제 확정·인증·메일·생성 파이프라인.
- `packages/payments` PaymentProvider(모의·토스·PayPal). `packages/engines` 결정론적 엔진(K-NAME). `packages/i18n` 16개 언어 리소스·메일.

## 테스트

```bash
pnpm typecheck && pnpm test      # 타입 · 단위(엔진)
pnpm test:int                    # 통합: 실제 DB(kdna_test)·Redis. 생성 파이프라인 시험은 웹 서버가 떠 있어야 한다
pnpm test:e2e                    # 브라우저(T02): 웹·워커·로컬 서비스가 떠 있어야 한다
pnpm i18n:check                  # 번역 누락 보고
UNIHAN_DIR=<unihan-database 경로> pnpm verify:hanja   # 이름 한자 사전 대조
```

## 반드시 지킬 것

- 결제 확정은 `packages/core/src/orders.ts` 의 `settle()` 한 곳으로만 한다. 성공 URL·웹훅 본문을 승인 증거로 쓰지 않는다.
- 이름·한자 등 계산값은 엔진만 만든다. 언어 모델 응답에서는 문장 필드만 받는다.
- `packages/engines/src/kname/data/hanja.ts` 를 고치면 `pnpm verify:hanja` 를 통과시킨다(한자를 꾸며내지 않는다).
- 화면 문구는 `packages/i18n/messages/en.json` 이 원문이다. 키를 추가하면 `ko.json` 도 함께 고친다.
- 디자인은 `apps/web/src/app/globals.css` 머리말의 방향(밤의 서예가 책상, 인주 도장이 서명)과 토큰을 따른다. 색은 지시서의 다섯 가지만.

## 금지된 운영 작업(별도 승인 없이는 하지 않는다)

외부 공개·원격 push, 실결제·실환불, 실고객 메일 발송, 유료 API 호출, 유료 리소스 생성, 기존 서비스(baro-esim.com, eum-esim.com 등) 변경. 비밀키는 채팅에 요청하지 않고 `.env.example` 의 변수명과 설정 위치로 안내한다. 모의 결제·로컬 대역은 `APP_MODE=production` 에서 시작 자체가 거부된다.
