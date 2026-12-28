// THE HELD PROFILE'S EVERYTHING DOORS (ProfileOtherHeld.md:59-65, word for
// word ProfileOther.md:97-103; round 88, H5): a held profile's chronicle is
// the same ProfileScreen and the same `ChronicleAct` as any other's, the
// reader's opinion living only in the stance control's slot, so its cards'
// doors are the ones every other profile's cards have. The rows' links are
// read in core:network (`ChronicleCommentDoorRepositoryTest`); the back
// arrow's words come from the route (`from = u:<handle>`, :app). The tab's
// two stream lines (:67, :69) belong to the stream's own pass.

package com.cogra.feature.profile

import androidx.compose.foundation.layout.Box
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.performClick
import com.cogra.domain.ActFamily
import com.cogra.domain.RecordAbout
import com.cogra.domain.RecordAct
import com.cogra.domain.RecordLink
import com.cogra.domain.RecordRow
import com.cogra.domain.testing.testProfile
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Duration
import java.time.Instant

// A tall window, so every card of the tab is composed at once.
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h4000dp")
class ProfileOtherHeldDoorsTest {

    @get:Rule
    val compose = createComposeRule()

    private val now = Instant.parse("2026-12-17T12:00:00Z")
    private val opened = mutableListOf<String>()

    private fun row(
        id: String,
        family: ActFamily,
        act: RecordAct,
        about: RecordAbout,
        link: RecordLink,
        snippet: String,
    ) = RecordRow(
        id = id,
        family = family,
        genesis = act == RecordAct.GENESIS,
        snippet = snippet,
        link = link,
        landedAt = now.minus(Duration.ofDays(2)),
        act = act,
        about = about,
    )

    private val commented =
        row(
            "r1",
            ActFamily.REVIEW,
            RecordAct.GENESIS,
            RecordAbout.COMMENT,
            RecordLink.ToComment("p1", "c1"),
            "Low tide",
        )
    private val editedPost =
        row("r2", ActFamily.PUBLISH, RecordAct.ORDINARY, RecordAbout.POST, RecordLink.ToPost("p2"), "Salt maps")
    private val editedComment =
        row("r3", ActFamily.REVIEW, RecordAct.ORDINARY, RecordAbout.COMMENT, RecordLink.ToComment("p1", "c2"), "Kinder")
    private val removedPost =
        row(
            "r4",
            ActFamily.PUBLISH,
            RecordAct.GENESIS,
            RecordAbout.POST,
            RecordLink.ToPost("p3"),
            "Removed by its author",
        )

    /** Ada's profile, another's, with the reader's opinion held on her (the stance slot drawn held). */
    private fun renderHeld(vararg rows: RecordRow) {
        compose.setContent {
            ProfileScreen(
                state = ProfileUiState(
                    loading = false,
                    own = false,
                    tab = ProfileTab.EVERYTHING,
                    profile = testProfile(id = "u-ada", handle = "ada"),
                    rows = rows.toList(),
                ),
                profileSavedResult = false,
                onProfileSavedResultConsumed = {},
                onTabChange = {},
                onLoadMore = {},
                onRetry = {},
                onEdit = {},
                onOpenSettings = {},
                onOpenInvites = {},
                onOpenPost = { opened += "post:$it" },
                onOpenComment = { postId, commentId -> opened += "comment:$postId/$commentId" },
                onBack = {},
                stanceControl = { _, _, _ -> Box(Modifier.testTag("held_stance")) },
                now = now,
            )
        }
    }

    private fun tap(index: Int) {
        compose.onAllNodesWithTag("chronicle_row_open", useUnmergedTree = true)[index].performClick()
    }

    // ProfileOtherHeld.md:59: Commented lands on the comment in its post's thread.
    @Test
    fun commentedOpensThePostWithItsThreadLandedOnTheComment() {
        renderHeld(commented)
        tap(0)
        assertThat(opened).containsExactly("comment:p1/c1")
    }

    // ProfileOtherHeld.md:61: Edited a post opens as the published post's card.
    @Test
    fun editedAPostOpensThePost() {
        renderHeld(editedPost)
        tap(0)
        assertThat(opened).containsExactly("post:p2")
    }

    // ProfileOtherHeld.md:63: Edited a comment opens as Commented.
    @Test
    fun editedACommentOpensAsCommented() {
        renderHeld(editedComment)
        tap(0)
        assertThat(opened).containsExactly("comment:p1/c2")
    }

    // ProfileOtherHeld.md:65: a removed thing's card opens where its act opens.
    @Test
    fun aRemovedThingsCardOpensWhereItsActOpens() {
        renderHeld(removedPost)
        tap(0)
        assertThat(opened).containsExactly("post:p3")
    }

    // The four together, each its own door, in the tab's order.
    @Test
    fun everyCardOfTheHeldTabKeepsItsOwnDoor() {
        renderHeld(commented, editedPost, editedComment, removedPost)
        (0..3).forEach(::tap)
        assertThat(opened).containsExactly("comment:p1/c1", "post:p2", "comment:p1/c2", "post:p3").inOrder()
    }
}
