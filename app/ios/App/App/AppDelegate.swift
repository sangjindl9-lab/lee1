import UIKit
import Capacitor
import WebKit

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // Override point for customization after application launch.
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        // Called when the app was launched with a url. Feel free to add additional processing here,
        // but if you want the App API to support tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        // Called when the app was launched with an activity, including Universal Links.
        // Feel free to add additional processing here, but if you want the App API to support
        // tracking app url opens, make sure to keep this call
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

}

// MARK: - 이음이심: 웹뷰 밖으로 넘길 주소 처리

/// 앱의 메인 화면. 외부 링크 플러그인을 브리지에 등록한다(Main.storyboard 의 클래스).
class MainViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(ExternalLinkPlugin())
        // 화면 왼쪽 끝에서 밀어 이전 화면으로
        webView?.allowsBackForwardNavigationGestures = true
    }
}

/// eSIM 원터치 설치 링크(esimsetup.apple.com)와 결제 중 카드사·간편결제 앱 호출(ispmobile:// 등)은
/// 웹뷰 안이 아니라 iOS 가 직접 열어야 동작한다. 나머지 http(s) 주소는 앱 안에서 그대로 연다.
@objc(ExternalLinkPlugin)
public class ExternalLinkPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "ExternalLinkPlugin"
    public let jsName = "ExternalLink"
    public let pluginMethods: [CAPPluginMethod] = []

    private static let systemHosts: Set<String> = ["esimsetup.apple.com", "esimsetup.android.com", "apps.apple.com", "itunes.apple.com"]

    public override func shouldOverrideLoad(_ navigationAction: WKNavigationAction) -> NSNumber? {
        guard let url = navigationAction.request.url else { return nil }
        let scheme = (url.scheme ?? "").lowercased()
        if scheme == "http" || scheme == "https" {
            if let host = url.host?.lowercased(), Self.systemHosts.contains(host) {
                DispatchQueue.main.async { UIApplication.shared.open(url, options: [:]) }
                return true
            }
            return nil
        }
        if ["about", "data", "blob", "javascript", "capacitor"].contains(scheme) { return nil }
        // 카드사·간편결제 앱, 전화·메일 등
        DispatchQueue.main.async {
            UIApplication.shared.open(url, options: [:])
        }
        return true
    }
}
