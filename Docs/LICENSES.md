# 에셋·글꼴·라이브러리 사용 조건

외부에서 가져온 그림·모델·소리는 **없다.** 아래가 전부다.

## 글꼴

| 글꼴 | 쓰는 곳 | 출처 | 라이선스 | 상업 이용·앱 포함 |
|---|---|---|---|---|
| Noto Sans (Medium, Bold) | 라틴·키릴·베트남어 등 | Google Fonts (`google/fonts` 저장소) | SIL Open Font License 1.1 | 가능 |
| Noto Sans KR / JP / SC / TC (Medium) | 한국어, 일본어, 중국어 간체·번체 | 같음 | SIL OFL 1.1 | 가능 |
| Noto Sans Arabic / Devanagari / Thai (Medium) | 아랍어, 힌디어, 태국어 | 같음 | SIL OFL 1.1 | 가능 |
| Barlow Condensed (SemiBold, Bold) | 제목·숫자 | 같음 | SIL OFL 1.1 | 가능 |

- 라이선스 원문은 글꼴 폴더의 `OFL-*.txt` 에 같이 들어 있다.
- 가변 글꼴에서 굵기 하나만 뽑아 썼다(`tools/build_fonts.py`). OFL 은 수정·재배포를 허용하되, 예약 이름(Reserved Font Name)이 지정된 글꼴은 수정본에 그 이름을 쓸 수 없다.
  - Noto Sans, Noto Sans Arabic/Devanagari/Thai, Barlow Condensed: 예약 이름 없음.
  - Noto Sans KR/JP/SC/TC: 저작권자 Adobe, **예약 이름 'Source'**. 포함한 파일의 글꼴 이름은 "Noto Sans KR" 등이며 'Source' 를 쓰지 않는다(이름 표 확인함).
  - 뽑아낸 파일의 내부 전체 이름이 굵기와 다르게 "Thin"/"Regular" 로 남아 있다. 동작에는 영향이 없다.
- OFL 글꼴은 글꼴 자체만 따로 팔 수 없다(앱에 넣어 배포하는 것은 가능).

## 3D 모델·텍스처·아이콘

전부 이 저장소의 스크립트가 만든 것이다. 저작권은 프로젝트 소유자에게 있다.

- 모델 54종, 무늬판 텍스처: `tools/art/*.py`
- 도시 배치·바닥: `tools/content/wonju.py`
- UI 아이콘: `Assets/Scripts/UI/Ui.cs` 안의 벡터 경로
- 간판 글자는 지어낸 이름이다(실제 상표 없음). 도시는 원주에서 분위기만 빌린 **가상의 도시**이고 실제 건물·상호·지도 데이터를 쓰지 않았다.

## 소리

효과음은 실행 중에 코드가 합성한다(`Assets/Scripts/Gameplay/Sfx.cs`).

배경음악 2곡(`bgm_city`, `bgm_puzzle`)과 환경음 2종(`amb_city`, `amb_rain`)은 `tools/audio/make_audio.py` 가 사인파·잡음으로 합성해 만든 자작 음원이다. 외부 음원·샘플·녹음 파일을 쓰지 않았다. OGG 변환에는 ffmpeg(libvorbis)를 도구로만 썼다.

## 소프트웨어

| 항목 | 라이선스 |
|---|---|
| Unity 6 엔진, URP, Input System, UI Toolkit | Unity 소프트웨어 약관 / Unity Companion License. **매출·투자 규모에 따라 Unity Personal 을 쓸 수 없을 수 있다. 출시 전 본인 조건 확인 필요.** |
| GameCI (`game-ci/unity-builder`) | MIT — 빌드 서버에서만 쓰고 앱에는 들어가지 않는다 |
| Blender(`bpy`), NumPy, Pillow, OpenCV, fontTools | 제작 도구로만 쓰고 앱에는 들어가지 않는다 |

## 들어 있지 않은 것

광고 SDK, 결제 SDK, 분석 SDK, 유료 에셋, AI 생성 이미지·음원.
