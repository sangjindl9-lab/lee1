# 라이선스 검토

근거: `pnpm licenses list --json` 결과(`docs/dependency-licenses.json`, 설치된 전체 의존성 672개 패키지)와 직접 채택한 패키지의 LICENSE 파일. 법률 검토가 아니며, 운영 전 변호사 확인이 필요하다.

## 분포

MIT 510 · Apache-2.0 69 · ISC 40 · BSD-2/3-Clause 22 · BlueOak-1.0.0 7 · OFL-1.1 4 · MIT-0 3 · MPL-2.0 3 · LGPL-3.0-or-later 2 · Unlicense 2 · Unknown 2 · 기타 이중 라이선스 5 · 0BSD 1 · EPL-2.0 1 · CC-BY-4.0 1

## 주의가 필요한 항목

| 패키지 | 라이선스 | 들어온 경로 | 판단 |
| --- | --- | --- | --- |
| @img/sharp-libvips-linux-x64 / linuxmusl-x64 | LGPL-3.0-or-later | Next.js 의 이미지 최적화(sharp)의 사전 빌드 동적 라이브러리 | 수정 없이 동적 연결된 형태로 재배포. LGPL 고지와 라이선스 사본 포함 의무 → THIRD_PARTY_NOTICES.md 에 기재. 현재 코드는 next/image 를 쓰지 않으므로 운영 이미지에서 제외할 수 있음(확인 필요) |
| lightningcss (+플랫폼 바이너리) | MPL-2.0 | Tailwind CSS 빌드 도구 | 빌드 시에만 사용, 수정 없음. 배포물에 소스 변경이 없으므로 추가 의무 없음 |
| dompurify | MPL-2.0 OR Apache-2.0 | 간접 의존성(개발 도구) | Apache-2.0 선택 |
| elkjs | EPL-2.0 | 간접 의존성(개발 도구로 추정) | 런타임 포함 여부 미확인 → **확인 필요** |
| humanize-number, only | Unknown(메타데이터에 라이선스 없음) | MailDev 의 간접 의존성(koa 계열) | 개발 전용 도구에만 포함, 운영 배포물에는 없음. 원문 확인은 하지 못함 → **확인 필요** |
| caniuse-lite | CC-BY-4.0 | 빌드 도구 데이터 | 빌드 시에만 사용. 출처 표시로 충분 |
| @zone-eu/mailsplit | MIT OR EUPL-1.1+ | MailDev(개발 전용) | MIT 선택 |
| postgres, robust-predicates | Unlicense | 간접 의존성 | 제약 없음 |

## 데이터·글꼴

| 대상 | 라이선스 | 배포·고지 |
| --- | --- | --- |
| Unihan kDefinition 발췌(328자) | Unicode License V3 | 데이터와 함께 저작권 고지·허가 고지를 포함해야 함 → THIRD_PARTY_NOTICES.md |
| npm hanja 의 한자→한글 표 | MIT | 검증에만 사용(개발 의존성), 배포물에 포함하지 않음. 표의 원출처는 패키지에 명시돼 있지 않음 → 음 자료의 1차 출처 **미확인** |
| Pretendard, Hahmlet, Noto Serif KR, Nanum Brush Script | SIL OFL 1.1 | 웹·PDF 임베딩 허용. 글꼴 단독 판매 금지, 고지 유지 |
| 이름·성씨·금지어 목록 | 자체 작성 | 사실 목록. 원어민 검수 전 |
| 한국 이름 예시, 문구, 수묵 그림(SVG), 도장 | 자체 작성 | — |

모델 가중치·사진·음성 자산은 이번 범위에 없다.

## 결론

상업 이용을 막는 라이선스는 발견하지 못했다. 다만 elkjs(EPL-2.0)의 런타임 포함 여부, Unknown 2건의 원문, sharp-libvips 의 운영 이미지 포함 여부, hanja 표의 1차 출처는 확인하지 못했으므로 **승인된 것으로 처리하지 않는다**.

## 2차 추가 (2026-12-17)
- sharp(Apache-2.0)와 함께 설치되는 `@img/sharp-libvips-*` 는 LGPL-3.0-or-later 이다. 라이브러리를 수정하지 않고 동적 연결로 쓰므로 소스 공개 의무는 libvips 자체에 한한다. 배포 이미지에 고지문을 포함해야 한다(THIRD_PARTY_NOTICES 갱신 필요, 법무 확인 전).
- 계절 팔레트 색상표, 꿈 상징 설명, 관상·손금 용어 설명은 직접 작성했다. 외부 저작물을 옮기지 않았다.
