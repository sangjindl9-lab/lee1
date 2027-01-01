# 광고·결제 연동 안내

기준: 0.2.0 (2027-01-02)

## 지금 상태

| 항목 | 상태 |
|---|---|
| 게임 쪽 흐름(버튼, 보상 지급, 실패·취소 처리, 구매 복원, 중복 지급 방지) | 구현함. 서버 실행에서 자동 점검함(TEST_REPORT.md) |
| 광고 SDK(AdMob 등) | **넣지 않음** |
| 결제 SDK(Unity IAP 등) | **넣지 않음** |
| 테스트 APK | 테스트 광고 화면·테스트 결제 창이 나온다. 화면에 "테스트"라고 적혀 있고 실제 광고·실제 결제가 아니다 |
| 출시 구성(AAB, iOS) | `BLACKOUT_RELEASE` 로 빌드해 테스트 제공자를 뺀다. SDK 를 붙이기 전까지 광고 버튼과 결제 상품이 화면에 나오지 않는다 |

SDK 를 넣지 않은 이유: 이 개발 환경에는 휴대폰이 없어 광고·결제 SDK 가 실제로 뜨는지 확인할 수 없다.
확인하지 못한 SDK 를 넣으면 앱이 시작하다 멈춰도 알 수 없으므로, 게임 쪽 흐름을 먼저 완성하고 SDK 는 기기에서 확인하며 붙이도록 남겼다.

운영 광고 ID 와 실결제는 사용자 승인 후에만 켠다(개발 지시서 조건).

## 코드 구조

| 파일 | 역할 |
|---|---|
| `Assets/Scripts/Advertising/AdService.cs` | `IAdService`(보상형·전면), `NoAds`(광고 없음), `TestAds`(테스트 화면) |
| `Assets/Scripts/Purchases/StoreService.cs` | `IStoreService`(가격·보유·구매·복원), `NoStore`, `TestStore` |
| `Assets/Scripts/Gameplay/GameApp.Empire.cs` | `InitServices()` 에서 제공자를 고른다. 광고·구매 결과에 따른 보상 지급 |
| `Assets/Scripts/Economy/Empire.cs` | `GrantPurchase`(거래 번호로 중복 지급 방지), `InterstitialDue`(전면 광고 간격) |
| `Assets/Scripts/Core/BuildInfo.cs` | `TestServices` — `BLACKOUT_RELEASE` 가 정의되면 false |

실제 SDK 는 `IAdService`, `IStoreService` 를 구현하는 클래스를 하나씩 추가하고 `InitServices()` 에서 그 클래스를 쓰게 바꾸면 된다. 게임 쪽 코드는 고칠 필요가 없다.

## 광고가 나오는 곳

| 위치 | 종류 | 보상 |
|---|---|---|
| 메인 화면 수익 받기 옆 ×2 | 보상형 | 쌓인 수익 두 배 |
| 연구 화면 | 보상형 | 연구 시간 30분 단축 |
| 복구 성공 화면 | 보상형 | 복구 보상의 50% 추가 |
| 복구를 마치고 도시로 돌아갈 때 | 전면 | 없음. 튜토리얼 뒤부터, 복구 3회마다, 최소 3분 간격. 광고 제거 상품 보유 시 나오지 않음 |

보상형 광고는 끝까지 봤을 때만 보상을 준다. 실패·건너뛰기는 보상이 없고 안내 문구만 나온다.

## 결제 상품

| 상품 ID | 종류 | 내용 |
|---|---|---|
| `iap.gems_s` / `iap.gems_m` / `iap.gems_l` | 소모성 | 보석 100 / 550 / 1200 |
| `iap.noads` | 비소모성 | 전면 광고 제거 |
| `iap.season` | 비소모성(시즌마다 다시 팔려면 구독 또는 시즌별 상품으로 바꿔야 함) | 시즌 추가 보상 |

가격은 게임에 적어 두지 않는다. 스토어가 알려 주는 현지 가격을 그대로 표시한다(`IStoreService.Price`).

권한 판단 원칙
- 비소모성 상품(광고 제거, 시즌 이용권)의 보유 여부는 저장 파일이 아니라 스토어가 알려 주는 보유 목록으로만 판단한다. 저장 파일을 고쳐도 권한이 생기지 않는다.
- 소모성 상품(보석)은 거래 번호를 저장해 같은 거래로 두 번 지급하지 않는다.
- 결제가 실패하거나 취소되면 아무것도 지급하지 않는다. 성공 처리를 꾸며 내는 코드는 없다.
- 보석 잔액은 기기 저장 파일에 있다. 잔액 조작까지 막으려면 서버 영수증 검증과 서버 잔액 관리가 필요하다(아래 후속 작업).

## 실제 광고를 붙일 때 (AdMob 기준)

1. AdMob 계정에서 앱(Android, iOS)을 등록하고 앱 ID, 보상형·전면 광고 단위 ID 를 만든다.
2. Google Mobile Ads Unity 플러그인을 `Packages/manifest.json` 에 추가한다(OpenUPM 또는 GitHub 릴리스).
3. 앱 ID 는 플러그인 설정(Assets > Google Mobile Ads > Settings)에 넣는다. 광고 단위 ID 는 소스에 적지 말고 빌드 때 주입한다(GitHub 비밀값 → 빌드 인자 → `Resources` 의 설정 파일).
4. `AdMobAds : IAdService` 를 만든다. 개발 빌드에서는 Google 이 공개한 테스트 광고 단위 ID 를 쓴다.
5. 유럽 등 동의가 필요한 지역은 UMP(User Messaging Platform) 동의 창을 먼저 띄운다. 설정 화면의 "이용 기록 수집 동의"와는 별개다.
6. 휴대폰에서 확인할 것: 광고 로드·표시, 보상 지급, 광고 중 전화·홈 버튼, 네트워크 끊김, 광고 뒤 소리·화면 복귀.
7. 스토어 심사 자료: 데이터 보안 양식(Play), 앱 개인정보(App Store), 개인정보처리방침에 광고 식별자 항목 추가.

## 실제 결제를 붙일 때 (Unity IAP 기준)

1. Play Console, App Store Connect 에 위 상품 ID 로 인앱 상품을 만든다. (Galaxy Store, 원스토어는 각자 SDK 가 따로 필요하다.)
2. `com.unity.purchasing` 패키지를 추가하고 `UnityIapStore : IStoreService` 를 만든다.
3. 구매 완료 콜백에서 영수증을 검증한 뒤에만 `PurchaseResult.Success` 를 돌려준다. 소모성 상품은 지급이 저장된 뒤 `ConfirmPendingPurchase` 를 부른다(지급 전에 앱이 꺼져도 다음 실행 때 다시 처리된다).
4. iOS 는 "구매 복원" 버튼이 필수다. 상점 화면에 이미 있다.
5. 휴대폰에서 확인할 것: 테스트 계정 결제, 취소, 결제 중 앱 종료 후 재실행, 재설치 후 복원, 환불 후 권한 회수.
6. 권장 후속 작업: 서버 영수증 검증(Play Developer API, App Store Server API). 앱 서버를 두는 경우 보석 잔액도 서버에서 관리한다.

## 사용자 승인이 필요한 일

- 운영 광고 단위 ID 사용
- 실결제 상품 활성화
- 스토어 등록과 심사 제출
