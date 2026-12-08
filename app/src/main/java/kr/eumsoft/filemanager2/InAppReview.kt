package kr.eumsoft.filemanager2

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import com.google.android.play.core.review.ReviewManagerFactory
import java.lang.ref.WeakReference

/**
 * 구글 플레이 인앱 리뷰(In-App Review).
 *
 * 앱을 켜자마자 묻지 않는다. 파일을 복사·이동·압축·해제하는 데 성공할 때마다 횟수를 세고,
 * 3번째 성공에서(그리고 한 번 물어본 뒤 60일이 지난 뒤에) 조용히 한 번만 띄운다.
 * 별점을 강요하거나 보상을 주지 않는다(플레이 정책). 실패해도 앱 동작에는 영향이 없다.
 */
object InAppReview {
    private const val PREFS = "eum_review"
    private const val K_COUNT = "success_count"
    private const val K_LAST = "last_asked_at"

    @Volatile private var current: WeakReference<Activity>? = null

    /** 지금 떠 있는 화면을 기억해 둔다(MainActivity 가 부른다). 파일 작업은 화면 밖에서 끝나기 때문. */
    fun attach(act: Activity) {
        current = WeakReference(act)
    }

    /** 화면이 들고 있는 Context 에서 Activity 를 꺼낸다. */
    fun activityOf(ctx: Context?): Activity? {
        var c = ctx
        while (c is ContextWrapper) {
            if (c is Activity) return c
            c = c.baseContext
        }
        return null
    }

    fun success() {
        val act = current?.get() ?: return
        success(act)
    }

    fun success(ctx: Context?) = activityOf(ctx)?.let { success(it) }

    /** 핵심 동작이 성공한 자리에서 부른다. */
    fun success(act: Activity) {
        try {
            if (act.isFinishing || act.isDestroyed) return
            val p = act.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val count = p.getInt(K_COUNT, 0) + 1
            val last = p.getLong(K_LAST, 0L)
            val now = System.currentTimeMillis()
            if (!ReviewPolicy.shouldAsk(count, last, now)) {
                p.edit().putInt(K_COUNT, count).apply()
                return
            }
            p.edit().putInt(K_COUNT, 0).putLong(K_LAST, now).apply()
            ask(act)
        } catch (_: Exception) {
        }
    }

    private fun ask(act: Activity) {
        try {
            val manager = ReviewManagerFactory.create(act)
            manager.requestReviewFlow().addOnCompleteListener { task ->
                try {
                    if (!task.isSuccessful) return@addOnCompleteListener
                    if (act.isFinishing || act.isDestroyed) return@addOnCompleteListener
                    manager.launchReviewFlow(act, task.result)
                } catch (_: Exception) {
                }
            }
        } catch (_: Exception) {
        }
    }
}
