package kr.eumsoft.docs;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;

import com.google.android.play.core.review.ReviewInfo;
import com.google.android.play.core.review.ReviewManager;
import com.google.android.play.core.review.ReviewManagerFactory;

/**
 * 구글 플레이 인앱 리뷰(In-App Review).
 *
 * 앱을 켜자마자 묻지 않는다. 문서를 저장하는 데 성공할 때마다 횟수를 세고,
 * 3번째 성공에서(그리고 한 번 물어본 뒤 60일이 지난 뒤에) 조용히 한 번만 띄운다.
 * 별점을 강요하거나 보상을 주지 않는다(플레이 정책). 실패해도 앱 동작에는 영향이 없다.
 */
public final class InAppReview {

    private static final String PREFS = "eum_review";
    private static final String K_COUNT = "success_count";
    private static final String K_LAST = "last_asked_at";

    private InAppReview() {}

    /** 핵심 동작이 성공한 자리에서 부른다. 화면이 자리를 잡도록 잠깐 뒤에 띄운다. */
    public static void success(Activity act) {
        if (act == null) return;
        try {
            if (act.isFinishing() || act.isDestroyed()) return;
            SharedPreferences p = act.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
            int count = p.getInt(K_COUNT, 0) + 1;
            long last = p.getLong(K_LAST, 0L);
            long now = System.currentTimeMillis();
            if (!ReviewPolicy.shouldAsk(count, last, now)) {
                p.edit().putInt(K_COUNT, count).apply();
                return;
            }
            p.edit().putInt(K_COUNT, 0).putLong(K_LAST, now).apply();
            // 문서를 막 연 뒤라 화면이 아직 그려지는 중일 수 있다 → 1.2초 뒤에 띄운다.
            new android.os.Handler(android.os.Looper.getMainLooper()).postDelayed(() -> ask(act), 1200);
        } catch (Exception ignored) { }
    }

    private static void ask(final Activity act) {
        try {
            if (act.isFinishing() || act.isDestroyed()) return;

            final ReviewManager manager = ReviewManagerFactory.create(act);
            manager.requestReviewFlow().addOnCompleteListener(task -> {
                try {
                    if (!task.isSuccessful()) return;
                    ReviewInfo info = task.getResult();
                    if (act.isFinishing() || act.isDestroyed()) return;
                    manager.launchReviewFlow(act, info);
                } catch (Exception ignored) { }
            });
        } catch (Exception ignored) { }
    }
}
