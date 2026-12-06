import UIKit
import Capacitor

/// 앱 안에 둔 플러그인(EumFiles)을 등록하는 화면. Main.storyboard 의 시작 화면이 이 클래스다.
class EumViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(EumFilesPlugin())
        // 빌드 서버의 시뮬레이터 점검용: "-eumDemo new" 로 띄우면 화면이 뜬 뒤 새 문서를 연다
        let args = ProcessInfo.processInfo.arguments
        if let i = args.firstIndex(of: "-eumDemo"), i + 1 < args.count, args[i + 1] == "new" {
            DispatchQueue.main.asyncAfter(deadline: .now() + 8) { [weak self] in
                self?.bridge?.webView?.evaluateJavaScript("window.dispatchEvent(new CustomEvent('eumDemo',{detail:'new'}))")
            }
        }
    }
}
