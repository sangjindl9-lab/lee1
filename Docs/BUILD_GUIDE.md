# 빌드 안내

## 필요한 것

| 항목 | 버전 | 비고 |
|---|---|---|
| Unity | 6000.3.26f1 (Unity 6.3 LTS) | `ProjectSettings/ProjectVersion.txt` 에 고정 |
| 모듈 | Android Build Support (SDK·NDK·OpenJDK 포함) | iOS 빌드는 Mac + iOS Build Support 필요 |
| 패키지 | URP 17.3.0, Input System 1.14.2, UI Toolkit | `Packages/manifest.json` |
| .NET SDK | 8.0 | 핵심 로직 테스트(`DomainTests`)용. Unity 없이 돈다 |
| Python | 3.11 이상 + `bpy`(Blender 모듈), numpy, Pillow, opencv, fonttools | 3D 모델·도시·글꼴을 다시 만들 때만 필요 |

씬·렌더 설정·재질·UI 패널은 저장소에 들어 있지 않고 **에디터 스크립트가 만든다.** 처음 열었을 때, 그리고 빌드할 때마다 자동으로 실행된다.

## 에디터에서 열기

1. Unity Hub 에서 6000.3.26f1 로 이 폴더를 연다.
2. 메뉴 **BLACKOUT → 프로젝트 준비 (설정·재질·씬 생성)** 를 한 번 누른다.
3. `Assets/Scenes/Boot.unity` 를 열고 재생한다.

## 명령줄 빌드

```
Unity -batchmode -quit -projectPath . -executeMethod Blackout.EditorTools.BuildScript.BuildAndroid   # build/Android/Blackout.apk
Unity -batchmode -quit -projectPath . -executeMethod Blackout.EditorTools.BuildScript.BuildLinux     # build/StandaloneLinux64/Blackout
Unity -batchmode -quit -projectPath . -executeMethod Blackout.EditorTools.BuildScript.BuildWindows   # build/StandaloneWindows64/Blackout.exe
Unity -batchmode -quit -projectPath . -executeMethod Blackout.EditorTools.BuildScript.BuildAndroidAab # build/AndroidAab/Blackout.aab (출시 구성)
Unity -batchmode -quit -projectPath . -executeMethod Blackout.EditorTools.BuildScript.BuildIos        # build/iOS/Blackout (Xcode 프로젝트)
```

버전은 `Assets/Scripts/Core/BuildInfo.cs` 의 `Version`(표시용)과 `VersionCode`(스토어에 올릴 때마다 1씩 증가) 두 곳만 고치면 된다.

| 구성 | 정의 | 광고·결제 |
|---|---|---|
| 테스트(APK, Linux, Windows) | 없음 | 테스트 광고 화면·테스트 결제 창이 나온다 |
| 출시(AAB, iOS) | `BLACKOUT_RELEASE` | 테스트 제공자가 빠진다. 실제 SDK 를 붙이기 전까지 광고 버튼·결제 상품이 보이지 않는다 |

Android 설정: 패키지 `kr.eumsoft.blackout`, IL2CPP, ARM64, 최소 Android 8.0(API 26), 화면 자동 회전.

## 서버 자동 빌드 (GitHub Actions)

`.github/workflows/blackout.yml` — `blackout` 브랜치에 올리면 다음이 차례로 돈다.

| 작업 | 하는 일 | 결과물 |
|---|---|---|
| 핵심 로직·데이터 테스트 | `dotnet run --project DomainTests` | 실패하면 빨간불 |
| Unity 빌드 (Linux) | 실행 검증용 빌드 | 다음 작업에 전달 |
| 실행 검증과 스크린샷 | 가상 화면에서 게임을 **실제로 실행**해 스스로 진행시키며 화면을 저장 | `blackout-shots` 브랜치 |
| Unity 빌드 (Android APK) | 테스트용 APK | 릴리스 `blackout-latest` |
| Unity 빌드 (Android AAB) | 출시 구성 AAB. 커밋 메시지에 `[store-builds]` 가 있을 때만 | 작업 결과물 `Blackout-AAB` (7일 보관) |
| Unity 빌드 (iOS) | Xcode 프로젝트 내보내기. `[store-builds]` 가 있을 때만 | 작업 결과물 `Blackout-iOS-Xcode` (7일 보관) |

AAB 서명: 저장소 비밀값 `BLACKOUT_KEYSTORE_BASE64`(키스토어 파일을 base64 로), `BLACKOUT_KEYSTORE_PASS`, `BLACKOUT_KEYALIAS_NAME`, `BLACKOUT_KEYALIAS_PASS` 를 넣으면 그 업로드 키로 서명한다. 없으면 디버그 키로 서명하며, 그 AAB 는 Play Console 에 올릴 수 없다.

필요한 저장소 비밀값: `UNITY_LICENSE`, `UNITY_EMAIL`, `UNITY_PASSWORD` (GameCI 방식).

## 자동 실행·촬영

```
Blackout -boshots <폴더>
```

게임을 새로 시작해 원주 10개·한성 6개 스테이지를 기준 해답으로 풀고, 화면·20개 언어·화면 비율별 장면을 PNG 로 저장한 뒤 끝난다. 그 사이에 경영·발전소·재난·상점·저장·조작이 실제로 동작하는지 확인해 `player.log` 에 `[check] … → 통과/실패` 로 적는다. 순서는 `Assets/Scripts/Gameplay/ShotDirector.cs`, `ShotDirector.Empire.cs`.

## 테스트

```
dotnet run --project DomainTests -c Release
```

전력망 계산, 퍼즐 규칙, 별점, 경영(직원·연구·발전소·입찰·재난·임무·시즌·순위·결제 지급), 저장·복구, 다국어 규칙, **16개 스테이지의 해답 재현**, **20개 언어팩 검사**를 한다. 결과 표는 `Docs/generated/` 에 남는다.

유니티 없이 C# 이름·인자 불일치를 미리 잡는 보조 검사: `python3 tools/dev/semcheck.py` (유니티 형식은 빈 껍데기로 대신 세우므로 유니티 API 사용 오류는 잡지 못한다. 남는 출력 중 `transform`, `gameObject` 같은 유니티 멤버 줄은 무시한다).

## 음원 다시 만들기

```
python3 tools/audio/make_audio.py      # numpy, ffmpeg 필요. Assets/Audio/**/Resources/Audio/*.ogg
```

## 출시 전에 해야 하는 것 (아직 안 됨)

- **서명 키**: APK 와 지금의 AAB 는 디버그 서명이다. Play Console 에 올리려면 업로드 키스토어를 만들어 위의 비밀값 네 개를 넣어야 한다. 키스토어·비밀번호는 저장소에 넣지 않는다(`.gitignore` 에 `*.keystore`, `*.jks` 등록됨).
- **iOS**: Xcode 프로젝트 내보내기까지는 서버에서 된다. 기기용 앱(.ipa)은 맥의 Xcode, Apple 배포 인증서, 프로비저닝 프로파일이 있어야 만들 수 있다. 맥이 없으면 GitHub 의 macOS 실행기에서 서명·빌드하는 작업을 추가해야 한다(인증서를 비밀값으로 넣는 일 포함, 아직 안 함). 아이폰에서 실행해 본 적은 없다.
- **광고·결제 SDK**: 들어 있지 않다. 방법은 MONETIZATION_GUIDE.md. 운영 ID·실결제는 승인 뒤에 켠다.
