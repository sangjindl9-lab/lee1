package kr.eumsoft.esim;

import android.os.Bundle;
import android.webkit.CookieManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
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

        // 뒤로 가기: 이전 화면이 있으면 그 화면으로, 첫 화면(내 유심)에서는 앱을 닫는다.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView wv = bridge.getWebView();
                if (wv != null && wv.canGoBack()) { wv.goBack(); return; }
                // 다른 탭의 첫 화면이면 먼저 '내 유심'으로, 거기서 한 번 더 누르면 종료
                String url = wv != null ? wv.getUrl() : null;
                if (url != null && !url.matches("^https://eum-esim\\.com/app/?(\\?.*)?$")) { wv.loadUrl("https://eum-esim.com/app"); return; }
                finish();
            }
        });
    }
}
