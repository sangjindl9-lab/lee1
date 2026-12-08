package kr.eumsoft.viewer;

/**
 * 인앱 리뷰를 물어볼 때인지 판단하는 규칙만 모아 둔 곳.
 * 안드로이드에 기대지 않으므로 단위 시험(ReviewPolicyTest)으로 규칙을 확인한다.
 */
public final class ReviewPolicy {

    /** 핵심 동작(문서 열기·저장)이 이만큼 성공해야 한 번 물어본다. */
    public static final int NEED = 3;

    /** 한 번 물어본 뒤 이 기간 동안은 다시 묻지 않는다(60일). */
    public static final long COOLDOWN_MS = 60L * 24 * 60 * 60 * 1000;

    private ReviewPolicy() {}

    /**
     * @param successCount  지금까지 쌓인 핵심 동작 성공 횟수(이번 성공 포함)
     * @param lastAskedAt   마지막으로 리뷰를 요청한 시각(없으면 0)
     * @param now           지금 시각
     */
    public static boolean shouldAsk(int successCount, long lastAskedAt, long now) {
        if (successCount < NEED) return false;
        return lastAskedAt <= 0 || now - lastAskedAt >= COOLDOWN_MS;
    }
}
