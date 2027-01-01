# 도시·스테이지 추가 방법

도시와 스테이지는 손으로 JSON 을 쓰지 않고 **파이썬 스크립트가 만들고, 테스트가 검사한다.**

## 흐름

```
tools/content/wonju.py  →  Assets/Data/Cities/Resources/Cities/wonju.json      (건물 배치·구역·도로)
                           Assets/Data/Levels/Resources/Levels/wonju-NN.json   (스테이지)
                           Assets/Art/Environment/Resources/Models/wonju_ground.bomesh (바닥)
dotnet run --project DomainTests   →  해답 재현, 별점, 예산 검사
python3 tools/content/plot_city.py →  Docs/generated/city_map.png (평면도)
```

## 스테이지 하나 추가하기

`wonju.py` 의 `build_stages()` 안에 다음 순서로 쓴다.

1. `Stage(번호, 구역, 예산, 보상, 시간당 수익, 제한시간)` 을 만든다.
2. 노드를 놓는다 — `node(id, "source" | "pole" | "transformer" | "slot", (x, y), …)`, 건물은 `load(건물 id, 수요 kW, required=…, priority=…)`.
3. 이미 깔려 있는 선은 `line(id, a, b, "lv" | "lvh" | "mv", state="ok" | "fault", switch="none" | "closed" | "open")`.
4. 쓸 수 있는 전선·설비·재고를 정한다(`wires`, `equips`, `stock`).
5. **기준 해답**을 적는다 — `solution(L(a, b, "lv"), E(slot, "tx50"), SW(line), RP(line))`. 스크립트가 경간 초과를 바로 잡아내고 비용을 계산한다.
6. 별 조건 `stars(절약 기준, 보너스…)`, 힌트 키, 번역 키(`stage.<id>.title`, `.brief`)를 넣는다.

규칙(게임용으로 단순화한 것이며 실제 전기설비 설계 기준이 아니다):

| 전선 | 허용 용량 | 단가 | 최대 길이 |
|---|---|---|---|
| 저압선 `lv` | 60 kW | 12/m | 40 m |
| 굵은 저압선 `lvh` | 150 kW | 24/m | 40 m |
| 특고압선 `mv` | 2,000 kW | 30/m | 65 m |

설비: 전주 150, 변압기 50kW 600 / 100kW 1,000 / 300kW 2,400, 비상발전기 100kW 1,500. 선로 수리 180 + 6/m.

## 검사

`DomainTests/DataTests.cs` 가 스테이지마다 확인한다.

- 아무것도 안 하면 실패하는가
- 기준 해답을 그대로 실행하면 성공하고 별 3개인가, 예산 안인가
- 다른 해답도 성공하는가(여러 해법 확인)
- 노드·선·건물 참조가 모두 맞는가

통과하지 못하면 서버 빌드가 멈춘다.

## 새 도시

두 번째 도시 한성이 이 방법으로 만들어졌다. `tools/content/hanseong.py` 가 본보기다.

1. `tools/content/hanseong.py` 를 복사한다. 이 파일은 `wonju.py` 의 도구(배치, 스테이지 정의, 빈 땅 채우기, 바닥 메시)를 가져다 쓰고 도시마다 다른 것만 정한다.
   - `W.CITY`(도시 id), `W.ROADS`(도로망. 큰길 이름은 `avenue`), `W.RIVER_X`(강), `W.HILLS`(배경 산)
   - `build_city()`: 건물 배치, 발전소 부지(`W.PLANT_SITES`, 종류 `field` 또는 `river`), 구역(`W.DISTRICTS`)
   - `build_stages()`: 스테이지와 기준 해답. 경간·비용은 만들 때 검사된다
   - `main()`: 빈 땅 채우기 구역(`W.ZONES`), 바닥 메시 이름, 도시 JSON(간선 경로 `feeder` 포함)
2. `python3 tools/content/<도시>.py` 를 실행한다. `Cities/<도시>.json`, `Levels/<도시>-NN.json`, `<도시>_ground.bomesh` 가 생긴다.
3. `Assets/Data/Balance/Resources/Balance/empire.json` 의 `cities` 에 개방 조건(앞 도시, 별, 자금, 회사 단계)을 추가한다. 게임은 이 목록의 도시를 모두 불러오고 세계지도에 보여 준다.
4. 문구를 추가한다: `city.<도시>`, `stage.<도시>-NN.title`, `stage.<도시>-NN.brief` (20개 언어, `tools/i18n/strings_v2.py` 방식).
5. `dotnet run --project DomainTests -c Release` 로 해답 재현과 문구 누락을 확인한다.

한계: 지금 도구는 남북·동서로 곧은 도로망, 남북으로 흐르는 강 하나, 동서 철도 하나만 그린다. 해안·언덕 도시처럼 모양이 다른 도시는 바닥 메시 코드를 더 만들어야 한다.

## 새 언어·문구

`tools/i18n/build_langs.py`(0.1.0 문구) 또는 `tools/i18n/strings_v2.py`(0.2.0 문구)의 표에 키와 문장을 넣고 `python3 tools/i18n/build_langs.py` 를 실행한다. 같은 문장을 쓰는 키는 `strings_v2.py` 의 `ALIAS` 에 적으면 번역을 한 번만 쓴다. 테스트가 누락·변수(`{0}`) 불일치·복수형·길이를 검사해 `Docs/generated/localization-audit.md` 에 적는다.
