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

`wonju.py` 를 복사해 도로·구역·건물 배치를 바꾸고 `GameData` 의 도시 목록에 id 를 추가한다. 지금 게임은 도시 하나만 불러온다(세계 지도 화면 없음).

## 새 언어·문구

`tools/i18n/build_langs.py` 의 표에 키와 문장을 넣고 실행한다. 테스트가 누락·변수(`{0}`) 불일치·복수형·길이를 검사해 `Docs/generated/localization-audit.md` 에 적는다.
