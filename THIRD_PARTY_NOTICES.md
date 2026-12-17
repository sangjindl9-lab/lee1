# 제3자 고지

이 제품에는 아래 오픈소스·데이터·글꼴이 포함되거나 함께 배포된다. 각 저작권은 해당 권리자에게 있다. 전체 의존성과 라이선스는 `docs/dependency-licenses.json` 에 있다.

## 데이터

**Unicode Unihan Database (kDefinition 발췌)** — Copyright © 1991-2026 Unicode, Inc. Unicode License V3 에 따라 사용한다.
출처: https://github.com/unicode-org/unihan-database (커밋 c2dab924176558b0c9688446ffe096420057242e). 포함 위치: `packages/engines/src/kname/data/unihan-definitions.json`.
허가 고지 전문: https://www.unicode.org/license.txt — 데이터 파일과 함께 위 저작권 고지와 허가 고지를 유지한다.

## 글꼴 (SIL Open Font License 1.1)

- Pretendard — Copyright © Kil Hyung-jin. https://github.com/orioncactus/pretendard
- Hahmlet — Copyright © The Hahmlet Project Authors. https://github.com/hyper-type/hahmlet
- Noto Serif KR — Copyright © The Noto Project Authors. https://github.com/notofonts/noto-cjk
- Nanum Brush Script — Copyright © NAVER Corporation · Sandoll Communications.

OFL 전문: https://openfontlicense.org/open-font-license-official-text/

## 주요 런타임 패키지

| 패키지 | 라이선스 | 저작권 |
| --- | --- | --- |
| next | MIT | © Vercel, Inc. |
| react, react-dom | MIT | © Meta Platforms, Inc. and affiliates |
| next-intl | MIT | © Jan Amann |
| tailwindcss | MIT | © Tailwind Labs, Inc. |
| drizzle-orm | Apache-2.0 | © Drizzle Team |
| pg | MIT | © Brian Carlson |
| bullmq | MIT | © Taskforce.sh Inc. |
| ioredis | MIT | © Zihua Li and contributors |
| playwright-core | Apache-2.0 | © Microsoft Corporation |
| @aws-sdk/client-s3 | Apache-2.0 | © Amazon.com, Inc. or its affiliates |
| nodemailer | MIT-0 | © Andris Reinman |
| zod | MIT | © Colin McDonnell |
| lucide-react | ISC | © Lucide Contributors |
| qrcode | MIT | © Ryan Day |
| @node-rs/argon2 | MIT | © LongYinan and contributors |
| sharp / libvips (Next.js 가 선택적으로 사용) | Apache-2.0 / LGPL-3.0-or-later | © Lovell Fuller and contributors / libvips contributors. libvips 는 수정 없이 동적 라이브러리로 포함되며 LGPL 에 따라 교체할 수 있다 |

MIT·ISC·Apache-2.0 전문은 각 패키지의 LICENSE 파일(`node_modules/<패키지>/LICENSE`)에 있다.

## 디자인 지침

화면 정리에 쓴 점검 목록 "unslop" — Damir Sokolovsky(@heydamir), CC BY 4.0. https://github.com/heydamir/unslop

## 개발 전용 도구(배포물에 포함되지 않음)

hanja(MIT), s3rver(MIT), maildev(MIT), vitest(MIT), @playwright/test(Apache-2.0), drizzle-kit(MIT), tsx(MIT), typescript(Apache-2.0).
