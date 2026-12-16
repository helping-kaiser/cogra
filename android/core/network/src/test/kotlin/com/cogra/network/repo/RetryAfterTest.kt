// The `Retry-After` a 429 may carry (RFC 9110 §10.2.3), read the way the
// part uploader waits on it. web's twin is `retryAfterMs` in
// `part-uploader.ts` (PR #932).

package com.cogra.network.repo

import com.google.common.truth.Truth.assertThat
import org.junit.Test

class RetryAfterTest {

    private val now = 1_765_000_000_000L

    @Test
    fun delaySecondsAreMilliseconds() {
        assertThat(retryAfterMs("7", now)).isEqualTo(7_000L)
        assertThat(retryAfterMs(" 0 ", now)).isEqualTo(0L)
    }

    @Test
    fun anHttpDateIsTheWaitUntilThen() {
        val at = java.time.Instant.ofEpochMilli(now).plusSeconds(12)
        val date = java.time.format.DateTimeFormatter.RFC_1123_DATE_TIME
            .format(at.atZone(java.time.ZoneOffset.UTC))
        assertThat(retryAfterMs(date, now)).isEqualTo(12_000L)
    }

    @Test
    fun aDateAlreadyPastIsNoWait() {
        assertThat(retryAfterMs("Thu, 01 Jan 2015 00:00:00 GMT", now)).isEqualTo(0L)
    }

    @Test
    fun absentOrUnreadableNamesNoWait() {
        assertThat(retryAfterMs(null, now)).isNull()
        assertThat(retryAfterMs("", now)).isNull()
        assertThat(retryAfterMs("soon", now)).isNull()
        assertThat(retryAfterMs("-3", now)).isNull()
    }
}
