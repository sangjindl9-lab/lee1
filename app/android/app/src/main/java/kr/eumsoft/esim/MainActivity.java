package kr.eumsoft.esim;

import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        // 결제 앱 호출·eSIM 설치 링크를 처리하는 플러그인은 브리지가 만들어지기 전에 등록해야 한다.
        registerPlugin(ExternalLinkPlugin.class);
        super.onCreate(savedInstanceState);
        // 결제창(PG·카드사)이 쓰는 제3자 쿠키 허용
        CookieManager cm = CookieManager.getInstance();
        cm.setAcceptCookie(true);
        cm.setAcceptThirdPartyCookies(bridge.getWebView(), true);
        WebSettings ws = bridge.getWebView().getSettings();
        ws.setJavaScriptCanOpenWindowsAutomatically(true);
        ws.setSupportMultipleWindows(false);
    }
}
