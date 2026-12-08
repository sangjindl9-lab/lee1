package kr.eumsoft.securitypro

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 인앱 리뷰를 물어보는 조건(검사 완료 3번 · 60일 쿨다운)을 확인한다. */
class ReviewPolicyTest {
    private val day = 24L * 60 * 60 * 1000

    @Test
    fun doesNotAskBeforeThreeSuccesses() {
        assertFalse(ReviewPolicy.shouldAsk(0, 0L, 1_000_000L))
        assertFalse(ReviewPolicy.shouldAsk(2, 0L, 1_000_000L))
    }

    @Test
    fun asksAtThirdSuccess() {
        assertTrue(ReviewPolicy.shouldAsk(3, 0L, 1_000_000L))
    }

    @Test
    fun staysQuietDuringCooldown() {
        val asked = 10_000 * day
        assertFalse(ReviewPolicy.shouldAsk(5, asked, asked + 59 * day))
    }

    @Test
    fun asksAgainAfterCooldown() {
        val asked = 10_000 * day
        assertTrue(ReviewPolicy.shouldAsk(3, asked, asked + 60 * day))
    }
}
