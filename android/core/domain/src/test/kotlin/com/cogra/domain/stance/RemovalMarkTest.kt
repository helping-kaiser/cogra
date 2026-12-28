// The one removal line the kept picks' rows, the cited-by row and the
// chronicle's second line read (`removalMark`; copy-voice, *Two removal
// marks, never interchangeable*). web's twin is `kept-preview.test.ts`.

package com.cogra.domain.stance

import com.cogra.domain.RemovalAgent
import com.cogra.domain.removal.removalMark
import com.google.common.truth.Truth.assertThat
import org.junit.Test

class RemovalMarkTest {

    @Test
    fun authorAndAccountReadTheAuthorsLine() {
        assertThat(removalMark(RemovalAgent.AUTHOR)).isEqualTo("Removed by its author")
        assertThat(removalMark(RemovalAgent.ACCOUNT)).isEqualTo("Removed by its author")
    }

    /** Seam 546: the kept picks' rows keep what they read today — this line. */
    @Test
    fun aPassedProposalsRemovalReadsThePlatformsLine() {
        assertThat(removalMark(RemovalAgent.MODERATION)).isEqualTo("Removed under the platform's rules")
    }

    /** Notifications.md:21, CitedBy.md:17, KeptPicksReview.md:17, Profile.md:45. */
    @Test
    fun cograsRemovalReadsThePlatformsLine() {
        assertThat(removalMark(RemovalAgent.PLATFORM)).isEqualTo("Removed under the platform's rules")
    }

    @Test
    fun anAgentThisBuildCannotNameIsNeverReadAsAVerdict() {
        assertThat(removalMark(RemovalAgent.UNKNOWN)).isEqualTo("Removed by its author")
        assertThat(removalMark(null)).isNull()
    }
}
