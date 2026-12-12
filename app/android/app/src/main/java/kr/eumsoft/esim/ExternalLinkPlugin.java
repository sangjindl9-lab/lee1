package kr.eumsoft.esim;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.net.URISyntaxException;

/**
 * 웹뷰 안에서 열면 안 되는 주소를 휴대폰 쪽으로 넘긴다.
 *  - eSIM 원터치 설치 링크(esimsetup.android.com) → Google Play 서비스의 eSIM 추가 화면
 *  - 결제 중 카드사·간편결제 앱 호출(intent://, ispmobile://, kakaotalk:// 등) → 해당 앱, 없으면 Play 스토어
 *  - 전화·메일·문자 링크
 * 나머지 http(s) 주소는 그대로 앱 안에서 연다(결제창이 앱 밖으로 나가면 결제 결과가 돌아오지 않음).
 */
@CapacitorPlugin(name = "ExternalLink")
public class ExternalLinkPlugin extends Plugin {

    @Override
    public Boolean shouldOverrideLoad(Uri url) {
        String scheme = url.getScheme() == null ? "" : url.getScheme().toLowerCase();
        String host = url.getHost() == null ? "" : url.getHost().toLowerCase();

        if (scheme.equals("http") || scheme.equals("https")) {
            if (host.equals("esimsetup.android.com") || host.equals("esimsetup.apple.com")
                    || host.equals("play.google.com") || host.equals("apps.apple.com")) {
                return open(new Intent(Intent.ACTION_VIEW, url));
            }
            return null; // 앱 안에서 계속
        }
        if (scheme.equals("about") || scheme.equals("data") || scheme.equals("blob") || scheme.equals("javascript")) {
            return null;
        }
        if (scheme.equals("intent")) {
            try {
                Intent intent = Intent.parseUri(url.toString(), Intent.URI_INTENT_SCHEME);
                intent.addCategory(Intent.CATEGORY_BROWSABLE);
                intent.setComponent(null);
                intent.setSelector(null);
                try {
                    getActivity().startActivity(intent);
                } catch (ActivityNotFoundException e) {
                    String fallback = intent.getStringExtra("browser_fallback_url");
                    if (fallback != null && !fallback.isEmpty()) {
                        getBridge().getWebView().loadUrl(fallback);
                    } else if (intent.getPackage() != null) {
                        openMarket(intent.getPackage());
                    }
                }
            } catch (URISyntaxException e) {
                // 잘못된 주소는 무시
            }
            return true;
        }
        // ispmobile://, kakaotalk://, tel:, mailto:, market:// 등
        return open(new Intent(Intent.ACTION_VIEW, url));
    }

    private boolean open(Intent intent) {
        try {
            getActivity().startActivity(intent);
        } catch (ActivityNotFoundException e) {
            Uri u = intent.getData();
            if (u != null && "ispmobile".equalsIgnoreCase(u.getScheme())) openMarket("kvp.jjy.MispAndroid320");
        }
        return true;
    }

    private void openMarket(String pkg) {
        try {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=" + pkg)));
        } catch (ActivityNotFoundException e) {
            getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=" + pkg)));
        }
    }
}
