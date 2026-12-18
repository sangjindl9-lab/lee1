import UIKit
import Capacitor
import UniformTypeIdentifiers

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        return true
    }

    // 파일 앱·메일·카톡에서 "이음뷰어로 열기"
    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        if url.isFileURL {
            EumFilesPlugin.opened(url)
            return true
        }
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }
}

/// Main.storyboard 가 쓰는 화면. 앱 전용 플러그인(EumFiles)을 등록한다.
class ViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(EumFilesPlugin())
    }
}

/// 안드로이드 EumFilesPlugin.java 와 같은 기능(파일 열기·저장·공유)을 아이폰에서 제공한다.
/// 주소(uri) 규칙: "bm:<북마크 base64>" = 파일 앱 등의 원본 위치(덮어쓰기 저장 가능),
///                "file://…/Library/opened/…" = 다른 앱이 넘겨 준 복사본(저장은 '다른 이름으로'),
///                "save:<이름>" = 저장할 곳을 아직 안 고른 새 파일(쓰는 순간 저장 위치 고르기 창).
@objc(EumFilesPlugin)
public class EumFilesPlugin: CAPPlugin, CAPBridgedPlugin, UIDocumentPickerDelegate {
    public let identifier = "EumFilesPlugin"
    public let jsName = "EumFiles"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "pickOpen", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pickSave", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "read", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "write", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "share", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "print", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "getLaunch", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "version", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openUrl", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "exit", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clipboard", returnType: CAPPluginReturnPromise),
    ]

    private static weak var current: EumFilesPlugin?
    private static var pendingLaunch: [String: String]?
    private static var jsReady = false

    private var pickCall: CAPPluginCall?
    private var exportCall: CAPPluginCall?
    private var exportUri = ""

    /// "save:…" 주소 → 처음 저장할 때 고른 위치(북마크). 다음 저장·최근 문서 열기에 쓴다.
    private static let savedKey = "eumviewer.saved"
    private static func savedBookmark(_ uri: String) -> String? {
        (UserDefaults.standard.dictionary(forKey: savedKey) as? [String: String])?[uri]
    }
    private static func setSavedBookmark(_ uri: String, _ bm: String) {
        var d = (UserDefaults.standard.dictionary(forKey: savedKey) as? [String: String]) ?? [:]
        d[uri] = bm
        UserDefaults.standard.set(d, forKey: savedKey)
    }

    override public func load() {
        EumFilesPlugin.current = self
    }

    // MARK: 다른 앱에서 넘어온 파일

    static func opened(_ url: URL) {
        guard let f = fileInfo(launched: url) else { return }
        if jsReady, let me = current, let json = try? JSONSerialization.data(withJSONObject: f),
           let s = String(data: json, encoding: .utf8) {
            DispatchQueue.main.async { me.bridge?.triggerWindowJSEvent(eventName: "eumLaunch", data: s) }
        } else {
            pendingLaunch = f
        }
    }

    private static func fileInfo(launched url: URL) -> [String: String]? {
        let name = url.lastPathComponent
        let inbox = url.path.hasPrefix(NSHomeDirectory()) || url.path.hasPrefix(FileManager.default.temporaryDirectory.path)
        if !inbox, let uri = bookmarkUri(url) {
            return ["uri": uri, "name": name]
        }
        // 메일·카톡 등이 앱 안(Inbox)에 넣어 준 복사본 → Library/opened 로 옮겨 최근 문서에서 다시 열 수 있게
        let dir = openedDir()
        let dest = dir.appendingPathComponent("\(Int(Date().timeIntervalSince1970 * 1000))_\(name)")
        let ok = url.startAccessingSecurityScopedResource()
        defer { if ok { url.stopAccessingSecurityScopedResource() } }
        do {
            try FileManager.default.copyItem(at: url, to: dest)
            if inbox { try? FileManager.default.removeItem(at: url) }
            return ["uri": dest.absoluteString, "name": name, "copied": "true"]
        } catch {
            return nil
        }
    }

    private static func openedDir() -> URL {
        let dir = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0].appendingPathComponent("opened")
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        // 30일 지난 복사본은 지운다
        let limit = Date().addingTimeInterval(-30 * 24 * 3600)
        for f in (try? FileManager.default.contentsOfDirectory(at: dir, includingPropertiesForKeys: [.contentModificationDateKey])) ?? [] {
            if let d = try? f.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate, d < limit {
                try? FileManager.default.removeItem(at: f)
            }
        }
        return dir
    }

    private static func bookmarkUri(_ url: URL) -> String? {
        let ok = url.startAccessingSecurityScopedResource()
        defer { if ok { url.stopAccessingSecurityScopedResource() } }
        guard let data = try? url.bookmarkData(options: [], includingResourceValuesForKeys: nil, relativeTo: nil) else { return nil }
        return "bm:" + data.base64EncodedString()
    }

    /// uri → 실제 파일 위치. 앱 업데이트로 앱 폴더 경로가 바뀌어도 Library/opened 복사본을 찾는다.
    private func resolve(_ uri: String) throws -> URL {
        if uri.hasPrefix("save:"), let bm = EumFilesPlugin.savedBookmark(uri) { return try resolve(bm) }
        if uri.hasPrefix("bm:"), let data = Data(base64Encoded: String(uri.dropFirst(3))) {
            var stale = false
            return try URL(resolvingBookmarkData: data, options: [], relativeTo: nil, bookmarkDataIsStale: &stale)
        }
        if let url = URL(string: uri), url.isFileURL {
            if FileManager.default.fileExists(atPath: url.path) { return url }
            if let r = url.path.range(of: "/Library/opened/") {
                return EumFilesPlugin.openedDir().appendingPathComponent(String(url.path[r.upperBound...]))
            }
            return url
        }
        throw NSError(domain: "EumFiles", code: 1, userInfo: [NSLocalizedDescriptionKey: "unknown uri"])
    }

    @objc func getLaunch(_ call: CAPPluginCall) {
        EumFilesPlugin.jsReady = true
        let f = EumFilesPlugin.pendingLaunch
        EumFilesPlugin.pendingLaunch = nil
        call.resolve(f ?? [:])
    }

    // MARK: 열기·읽기·쓰기

    @objc func pickOpen(_ call: CAPPluginCall) {
        let mime = call.getString("mime") ?? "*/*"
        let types: [UTType]
        if mime == "application/pdf" { types = [.pdf] }
        else if mime.hasPrefix("image/") { types = [.image] }
        else { types = [.item] }
        DispatchQueue.main.async {
            self.pickCall = call
            let picker = UIDocumentPickerViewController(forOpeningContentTypes: types, asCopy: false)
            picker.delegate = self
            picker.allowsMultipleSelection = false
            self.bridge?.viewController?.present(picker, animated: true)
        }
    }

    @objc func pickSave(_ call: CAPPluginCall) {
        // 저장 위치는 실제로 쓸 때(write) 아이폰 '파일' 창에서 고른다.
        let name = call.getString("name") ?? "document"
        call.resolve(["uri": "save:" + UUID().uuidString + "/" + name, "name": name])
    }

    @objc func read(_ call: CAPPluginCall) {
        let uri = call.getString("uri") ?? ""
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let url = try self.resolve(uri)
                let ok = url.startAccessingSecurityScopedResource()
                defer { if ok { url.stopAccessingSecurityScopedResource() } }
                var err: NSError?
                var data: Data?
                var readErr: Error?
                NSFileCoordinator().coordinate(readingItemAt: url, options: [], error: &err) { u in
                    do { data = try Data(contentsOf: u) } catch { readErr = error }
                }
                if let e = err ?? readErr { throw e }
                call.resolve(["data": (data ?? Data()).base64EncodedString()])
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    @objc func write(_ call: CAPPluginCall) {
        let uri = call.getString("uri") ?? ""
        guard let data = Data(base64Encoded: call.getString("data") ?? "") else { call.reject("bad data"); return }
        if uri.hasPrefix("save:") && EumFilesPlugin.savedBookmark(uri) == nil {
            let name = String(uri.split(separator: "/", maxSplits: 1).last ?? "document")
            let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            let tmp = dir.appendingPathComponent(name)
            do {
                try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
                try data.write(to: tmp)
            } catch { call.reject(error.localizedDescription); return }
            DispatchQueue.main.async {
                self.exportCall = call
                self.exportUri = uri
                let picker = UIDocumentPickerViewController(forExporting: [tmp], asCopy: true)
                picker.delegate = self
                self.bridge?.viewController?.present(picker, animated: true)
            }
            return
        }
        DispatchQueue.global(qos: .userInitiated).async {
            do {
                let url = try self.resolve(uri)
                let ok = url.startAccessingSecurityScopedResource()
                defer { if ok { url.stopAccessingSecurityScopedResource() } }
                var err: NSError?
                var writeErr: Error?
                NSFileCoordinator().coordinate(writingItemAt: url, options: .forReplacing, error: &err) { u in
                    do { try data.write(to: u) } catch { writeErr = error }
                }
                if let e = err ?? writeErr { throw e }
                call.resolve()
            } catch {
                call.reject(error.localizedDescription)
            }
        }
    }

    public func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        if let call = exportCall {
            exportCall = nil
            if let dest = urls.first, let bm = EumFilesPlugin.bookmarkUri(dest) {
                EumFilesPlugin.setSavedBookmark(exportUri, bm)
            }
            call.resolve()
            return
        }
        guard let call = pickCall else { return }
        pickCall = nil
        guard let url = urls.first else { call.resolve([:]); return }
        if let uri = EumFilesPlugin.bookmarkUri(url) {
            call.resolve(["uri": uri, "name": url.lastPathComponent])
        } else {
            call.reject("이 파일을 열 수 없습니다.")
        }
    }

    public func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        if let call = exportCall {
            exportCall = nil
            let lang = Locale.preferredLanguages.first ?? "ko"
            call.reject(lang.hasPrefix("ja") ? "キャンセルしました" : lang.hasPrefix("ko") ? "취소했습니다" : "Cancelled")
            return
        }
        pickCall?.resolve([:])
        pickCall = nil
    }

    // MARK: 공유·인쇄

    /// 공유·인쇄용으로 원래 이름을 단 임시 복사본을 만든다.
    private func tempCopy(_ uri: String, _ name: String) throws -> URL {
        let src = try resolve(uri)
        let ok = src.startAccessingSecurityScopedResource()
        defer { if ok { src.stopAccessingSecurityScopedResource() } }
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let dest = dir.appendingPathComponent(name.isEmpty ? src.lastPathComponent : name.replacingOccurrences(of: "/", with: "_"))
        try Data(contentsOf: src).write(to: dest)
        return dest
    }

    @objc func share(_ call: CAPPluginCall) {
        do {
            let file = try tempCopy(call.getString("uri") ?? "", call.getString("name") ?? "")
            DispatchQueue.main.async {
                guard let vc = self.bridge?.viewController else { call.reject("no view"); return }
                let sheet = UIActivityViewController(activityItems: [file], applicationActivities: nil)
                sheet.popoverPresentationController?.sourceView = vc.view
                sheet.popoverPresentationController?.sourceRect = CGRect(x: vc.view.bounds.midX, y: vc.view.bounds.midY, width: 1, height: 1)
                vc.present(sheet, animated: true)
                call.resolve()
            }
        } catch {
            call.reject(error.localizedDescription)
        }
    }

    @objc func print(_ call: CAPPluginCall) {
        do {
            let file = try tempCopy(call.getString("uri") ?? "", call.getString("name") ?? "")
            DispatchQueue.main.async {
                let pc = UIPrintInteractionController.shared
                pc.printingItem = file
                pc.present(animated: true)
                call.resolve()
            }
        } catch {
            call.reject(error.localizedDescription)
        }
    }

    // MARK: 기타

    @objc func version(_ call: CAPPluginCall) {
        let info = Bundle.main.infoDictionary ?? [:]
        call.resolve([
            "code": Int(info["CFBundleVersion"] as? String ?? "0") ?? 0,
            "name": info["CFBundleShortVersionString"] as? String ?? "",
            "fromPlay": false,
            "ios": true,
        ])
    }

    @objc func openUrl(_ call: CAPPluginCall) {
        guard let url = URL(string: call.getString("url") ?? "") else { call.reject("bad url"); return }
        DispatchQueue.main.async {
            UIApplication.shared.open(url)
            call.resolve()
        }
    }

    /// 클립보드 글자 (입력창의 붙여넣기 버튼용)
    @objc func clipboard(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(["text": UIPasteboard.general.string ?? ""]) }
    }

    /// 아이폰 앱은 스스로 종료하지 않는다(App Store 규칙).
    @objc func exit(_ call: CAPPluginCall) {
        call.resolve()
    }
}
