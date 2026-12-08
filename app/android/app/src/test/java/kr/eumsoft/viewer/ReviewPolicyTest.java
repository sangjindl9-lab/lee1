package kr.eumsoft.viewer;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** 인앱 리뷰를 물어보는 조건(성공 3번 · 60일 쿨다운)을 확인한다. */
public class ReviewPolicyTest {

    private static final long DAY = 24L * 60 * 60 * 1000;

    @Test
    public void doesNotAskBeforeThreeSuccesses() {
        assertFalse(ReviewPolicy.shouldAsk(0, 0L, 1_000_000L));
        assertFalse(ReviewPolicy.shouldAsk(2, 0L, 1_000_000L));
    }

    @Test
    public void asksAtThirdSuccess() {
        assertTrue(ReviewPolicy.shouldAsk(3, 0L, 1_000_000L));
    }

    @Test
    public void staysQuietDuringCooldown() {
        long asked = 10_000 * DAY;
        assertFalse(ReviewPolicy.shouldAsk(5, asked, asked + 59 * DAY));
    }

    @Test
    public void asksAgainAfterCooldown() {
        long asked = 10_000 * DAY;
        assertTrue(ReviewPolicy.shouldAsk(3, asked, asked + 60 * DAY));
    }
}
