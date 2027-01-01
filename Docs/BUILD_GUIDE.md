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
```

Android 설정: 패키지 `kr.eumsoft.blackout`, IL2CPP, ARM64, 최소 Android 8.0(API 26), 화면 자동 회전.

## 서버 자동 빌드 (GitHub Actions)

`.github/workflows/blackout.yml` — `blackout` 브랜치에 올리면 다음이 차례로 돈다.

| 작업 | 하는 일 | 결과물 |
|---|---|---|
| 핵심 로직·데이터 테스트 | `dotnet run --project DomainTests` | 실패하면 빨간불 |
| Unity 빌드 (Linux) | 실행 검증용 빌드 | 다음 작업에 전달 |
| 실행 검증과 스크린샷 | 가상 화면에서 게임을 **실제로 실행**해 스스로 진행시키며 화면을 저장 | `blackout-shots` 브랜치 |
| Unity 빌드 (Android APK) | 테스트용 APK | 릴리스 `blackout-latest` |

필요한 저장소 비밀값: `UNITY_LICENSE`, `UNITY_EMAIL`, `UNITY_PASSWORD` (GameCI 방식).

## 자동 실행·촬영

```
Blackout -boshots <폴더>
```

게임을 새로 시작해 1~10 스테이지를 기준 해답으로 풀고, 화면·20개 언어·화면 비율별 장면을 PNG 로 저장한 뒤 끝난다. 순서는 `Assets/Scripts/Gameplay/ShotDirector.cs`.

## 테스트

```
dotnet run --project DomainTests -c Release
```

전력망 계산, 퍼즐 규칙, 별점, 경영·보상, 저장·복구, 다국어 규칙, **10개 스테이지의 해답 재현**, **20개 언어팩 검사**를 한다. 결과 표는 `Docs/generated/` 에 남는다.

## 출시 전에 해야 하는 것 (아직 안 됨)

- **서명 키**: 지금 APK 는 디버그 서명이다. Play 스토어용 AAB 는 업로드 키스토어가 필요하다. 키스토어·비밀번호는 저장소에 넣지 말고 Actions 비밀값으로 넣는다(`.gitignore` 에 `*.keystore`, `*.jks` 등록됨).
- **iOS**: Mac 이 없어 빌드·검증하지 못했다. Xcode 프로젝트 내보내기까지는 GameCI `iOS` 대상으로 가능하지만 서명·기기 실행은 Mac 이 필요하다.
- **광고·결제 SDK**: 들어 있지 않다. 넣을 때는 테스트 ID 만 쓰고, 운영 ID·실결제는 승인 뒤에 켠다.
