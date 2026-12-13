import XCTest

/// 「이음과 문서」를 사람이 쓰듯이 조작한다: 실행 → 새 한글 문서 입력·저장 → 엑셀 열기·수정·저장 → 워드·PDF 열기.
/// 단계가 실패해도 멈추지 않고 기록(DEMO: …)만 남긴다 — 어디까지 되는지 보는 것이 목적이다.
final class DemoTour: XCTestCase {
    let app = XCUIApplication(bundleIdentifier: "kr.eumsoft.docs")
    let board = XCUIApplication(bundleIdentifier: "com.apple.springboard")

    func note(_ s: String) { print("DEMO: \(s)") }

    /// 이름이 labels 중 하나인(또는 포함하는) 첫 요소
    func find(_ labels: [String], in root: XCUIElement? = nil, contains: Bool = false, timeout: TimeInterval = 8) -> XCUIElement? {
        let r = root ?? app
        let deadline = Date().addingTimeInterval(timeout)
        repeat {
            for label in labels {
                let p = contains ? NSPredicate(format: "label CONTAINS %@", label) : NSPredicate(format: "label == %@", label)
                for q in [r.buttons, r.staticTexts, r.cells, r.links, r.otherElements] {
                    let e = q.matching(p).firstMatch
                    if e.exists && e.isHittable { return e }
                }
            }
            usleep(400_000)
        } while Date() < deadline
        return nil
    }
    @discardableResult
    func tap(_ labels: [String], contains: Bool = false, timeout: TimeInterval = 8, _ what: String) -> Bool {
        if let e = find(labels, contains: contains, timeout: timeout) { e.tap(); note("OK   \(what)"); usleep(900_000); return true }
        note("MISS \(what) — 보이는 단추: " + app.buttons.allElementsBoundByIndex.prefix(30).map { $0.label }.filter { !$0.isEmpty }.joined(separator: ", "))
        return false
    }
    /// 파일 고르기 창이 떠 있는가 (아래쪽 「둘러보기」 탭으로 판단)
    func pickerOpen() -> Bool { app.buttons["둘러보기"].exists || app.buttons["Browse"].exists }
    /// 파일 고르기 창에서 파일 하나를 누른다. 안 보이면 「둘러보기 → 나의 iPhone」으로 간다.
    func pick(_ name: String) -> Bool {
        let p = NSPredicate(format: "label CONTAINS %@", name)
        var label = app.staticTexts.matching(p).firstMatch
        if !label.waitForExistence(timeout: 5) {
            _ = tap(["둘러보기", "Browse"], timeout: 3, "둘러보기 탭")
            _ = tap(["나의 iPhone", "On My iPhone"], timeout: 4, "나의 iPhone")
            label = app.staticTexts.matching(p).firstMatch
            if !label.waitForExistence(timeout: 6) { note("MISS 파일이 보이지 않음: \(name)"); return false }
        }
        sleep(1)
        // 여러 방법으로 눌러 보고, 창이 닫히면(=파일이 골라지면) 성공
        let cell = app.cells.containing(p).firstMatch
        let f = label.frame, win = app.frame
        let iconSpot = app.coordinate(withNormalizedOffset: CGVector(dx: f.midX / win.width, dy: (f.minY - 40) / win.height))
        let tries: [(String, () -> Void)] = [
            ("아이콘 좌표 누르기", { iconSpot.tap() }),
            ("칸 누르기", { if cell.exists { cell.tap() } }),
            ("아이콘 자리 누르기", { label.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: -2.5)).tap() }),
            ("이름 누르기", { label.tap() }),
            ("두 번 누르기", { label.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: -2.5)).doubleTap() }),
        ]
        for (how, act) in tries {
            act(); sleep(2)
            if !pickerOpen() { note("OK   파일 고르기: \(name) (\(how))"); return true }
            note("     \(how) → 창이 그대로")
        }
        note("MISS 파일 고르기: \(name)")
        return false
    }
    func goHome() { _ = tap(["‹", "홈"], timeout: 5, "홈으로") ; sleep(1) }

    /// 실제 기기(원격 기기 서비스)용: 예제 파일 없이 되는 흐름 — 실행 → 새 한글 문서 → 입력 → 저장 → 홈 → 방금 저장한 문서 다시 열기 → 보기·편집 전환
    func testDevice() {
        continueAfterFailure = true
        board.activate()
        sleep(2)
        let icon = board.icons["이음과 문서"]
        for _ in 0..<4 where !(icon.exists && icon.isHittable) { board.swipeLeft(); sleep(1) }
        if icon.exists && icon.isHittable { icon.tap(); note("OK   아이콘으로 실행") } else { app.launch(); note("MISS 아이콘 — 직접 실행") }
        _ = app.wait(for: .runningForeground, timeout: 30)
        sleep(3)

        guard tap(["새 문서"], timeout: 90, "새 문서") else { note("END"); return }
        _ = tap(["한글 문서 (hwp)"], timeout: 8, "한글 문서 고르기")
        sleep(6)
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.42)).tap()
        sleep(2)
        if app.keyboards.count > 0 {
            for line in ["EUM Docs demo (2026)", "Inspection request - electrical work", "Date: 2026-12-10 10:00"] {
                app.typeText(line); usleep(600_000)
                app.typeText("\n"); usleep(600_000)
            }
            note("OK   글자 입력")
        } else { note("MISS 자판이 뜨지 않음") }
        sleep(2)
        if tap(["저장"], "문서 저장") {
            sleep(4)
            // 저장할 곳 고르기 창의 「저장」: 이름으로 찾아 보고, 안 되면 오른쪽 위 자리를 누른다
            let p = NSPredicate(format: "label IN %@", ["저장", "Save", "이동", "Move"])
            let nav = app.navigationBars.buttons.matching(p).firstMatch
            if nav.exists { nav.tap(); note("OK   저장 창의 저장(이름)") }
            else { app.coordinate(withNormalizedOffset: CGVector(dx: 0.885, dy: 0.125)).tap(); note("     저장 창의 저장(좌표)") }
            sleep(6)
        }
        _ = tap(["완료"], timeout: 4, "편집 끝내기")
        sleep(2)
        goHome()
        sleep(2)
        // 홈의 최근 문서 목록에서 방금 저장한 문서를 다시 연다
        if tap(["새 문서.hwp", "새 문서"], contains: true, timeout: 6, "최근 문서에서 다시 열기") { sleep(6) }
        _ = tap(["편집"], timeout: 5, "편집 모드")
        sleep(2)
        _ = tap(["완료"], timeout: 5, "보기 모드")
        sleep(2)
        goHome()
        // 파일 고르기 창도 보여 준다
        if tap(["문서 열기"], timeout: 8, "문서 열기") {
            sleep(4)
            let p = NSPredicate(format: "label CONTAINS %@", "새 문서")
            let cell = app.cells.containing(p).firstMatch
            if cell.waitForExistence(timeout: 5) { cell.tap(); note("OK   고르기 창에서 파일 누름"); sleep(6) }
            else {
                _ = tap(["둘러보기", "Browse"], timeout: 3, "둘러보기 탭")
                _ = tap(["나의 iPhone", "On My iPhone"], timeout: 4, "나의 iPhone")
                if cell.waitForExistence(timeout: 5) { cell.tap(); note("OK   고르기 창에서 파일 누름(둘러보기)"); sleep(6) }
                else { note("MISS 고르기 창에 파일이 안 보임"); _ = tap(["취소", "Cancel"], timeout: 3, "고르기 취소") }
            }
        }
        sleep(3)
        note("END")
    }

    func testTour() {
        continueAfterFailure = true
        // 1) 홈 화면에서 아이콘을 눌러 실행
        board.activate()
        sleep(2)
        let icon = board.icons["이음과 문서"]
        if !icon.exists { board.swipeLeft(); sleep(1) }
        if icon.exists && icon.isHittable { icon.tap(); note("OK   아이콘으로 실행") } else { app.activate(); note("MISS 아이콘 — 직접 실행") }
        _ = app.wait(for: .runningForeground, timeout: 30)
        sleep(3)

        // 2) 새 한글 문서 → 글자 입력 → 저장
        if tap(["새 문서"], timeout: 90, "새 문서") {
            _ = tap(["한글 문서 (hwp)"], timeout: 8, "한글 문서 고르기")
            sleep(7)
            app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.42)).tap()
            sleep(2)
            if app.keyboards.count > 0 {
                for line in ["검측 요청서 (2026)", "공사: OO빌딩 전기·통신 (1공구)", "일시: 2026-12-10 10:00"] {
                    app.typeText(line); usleep(500_000)
                    app.typeText("\n"); usleep(500_000)
                }
                note("OK   한글 문서에 글자 입력")
            } else { note("MISS 자판이 뜨지 않음(한글 문서 입력)") }
            sleep(2)
            if tap(["저장"], "한글 문서 저장") {
                sleep(3)
                // 저장할 곳 고르기 창
                // 저장할 곳 고르기 창의 「저장」(오른쪽 위) — 창이 다른 프로세스라 화면 좌표로 누른다
                app.coordinate(withNormalizedOffset: CGVector(dx: 0.885, dy: 0.125)).tap()
                note("     저장 창의 저장 누름"); sleep(5)
            }
            sleep(2)
            _ = tap(["완료"], timeout: 3, "편집 끝내기")
            goHome()
        }

        // 3) 엑셀 열기 → 셀 고치기 → 저장
        if tap(["문서 열기"], timeout: 10, "문서 열기") {
            sleep(3)
            if pick("전기공사 내역서") {
                sleep(7)
                _ = tap(["편집"], "엑셀 편집 모드")
                if tap(["120"], "셀 선택(수량 120)") {
                    let fx = app.textFields.firstMatch
                    if fx.exists { fx.tap(); usleep(600_000); fx.typeText(String(repeating: XCUIKeyboardKey.delete.rawValue, count: 4) + "150"); note("OK   셀 값 입력") }
                    _ = tap(["✓"], "입력 확정")
                    sleep(2)
                }
                if tap(["저장"], "엑셀 저장") { _ = tap(["덮어쓰기"], timeout: 5, "덮어쓰기 확인"); sleep(3) }
                _ = tap(["완료"], timeout: 3, "편집 끝내기")
                goHome()
            } else { _ = tap(["취소", "Cancel"], timeout: 3, "고르기 취소") }
        }

        // 4) 워드 열기
        if tap(["문서 열기"], timeout: 10, "문서 열기") {
            sleep(3)
            if pick("검측요청서 워드") { sleep(7); app.swipeUp(); sleep(2); goHome() } else { _ = tap(["취소", "Cancel"], timeout: 3, "고르기 취소") }
        }
        // 5) PDF 열기
        if tap(["문서 열기"], timeout: 10, "문서 열기") {
            sleep(3)
            if pick("검측요청서 PDF") { sleep(7); app.swipeUp(); sleep(2); goHome() } else { _ = tap(["취소", "Cancel"], timeout: 3, "고르기 취소") }
        }
        sleep(2)
        note("END")
    }
}
