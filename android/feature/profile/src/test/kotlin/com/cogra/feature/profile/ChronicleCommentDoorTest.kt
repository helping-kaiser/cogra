// A TAG OR A CITATION OF A COMMENT OPENS THE COMMENT IN ITS THREAD, LANDED ON
// (Profile.md:85, ProfileOther.md:93): the Everything tab's card hands both
// ids to the comment's door, never only the post's; a post's card keeps the
// post's door (:81, :83). The row's door itself is read in core:network
// (`ChronicleCommentDoorRepositoryTest`); the route to the thread in :app.

package com.cogra.feature.profile

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.cogra.domain.ActFamily
import com.cogra.domain.RecordAbout
import com.cogra.domain.RecordLink
import com.cogra.domain.RecordRow
import com.cogra.domain.testing.testProfile
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.time.Duration
import java.time.Instant

@RunWith(RobolectricTestRunner::class)
class ChronicleCommentDoorTest {

    @get:Rule
    val compose = createComposeRule()

    private val now = Instant.parse("2026-10-22T12:00:00Z")
    private val posts = mutableListOf<String>()
    private val comments = mutableListOf<Pair<String, String>>()

    private fun tapTheOnlyAct(row: RecordRow) {
        compose.setContent {
            ProfileScreen(
                state = ProfileUiState(
                    loading = false,
                    tab = ProfileTab.EVERYTHING,
                    profile = testProfile(id = "u1", handle = "ada"),
                    rows = listOf(row),
                ),
                profileSavedResult = false,
                onProfileSavedResultConsumed = {},
                onTabChange = {},
                onLoadMore = {},
                onRetry = {},
                onEdit = {},
                onOpenSettings = {},
                onOpenInvites = {},
                onOpenPost = { posts += it },
                onOpenComment = { postId, commentId -> comments += postId to commentId },
                onBack = {},
                now = now,
            )
        }
        compose.onNodeWithTag("chronicle_row_open", useUnmergedTree = true).performScrollTo().performClick()
    }

    private fun act(family: ActFamily, link: RecordLink) = RecordRow(
        id = "act:1",
        family = family,
        genesis = false,
        snippet = "Words",
        link = link,
        landedAt = now.minus(Duration.ofDays(3)),
        about = RecordAbout.COMMENT,
    )

    @Test
    fun aTagOfACommentOpensTheCommentInItsThread() {
        tapTheOnlyAct(act(ActFamily.TAG, RecordLink.ToComment("p1", "c1")))
        assertThat(comments).containsExactly("p1" to "c1")
        assertThat(posts).isEmpty()
    }

    @Test
    fun aCitationOfACommentOpensTheCommentInItsThread() {
        tapTheOnlyAct(act(ActFamily.REFERENCE, RecordLink.ToComment("p1", "c2")))
        assertThat(comments).containsExactly("p1" to "c2")
        assertThat(posts).isEmpty()
    }

    @Test
    fun aTagOfAPostKeepsThePostsDoor() {
        tapTheOnlyAct(act(ActFamily.TAG, RecordLink.ToPost("p1")).copy(about = RecordAbout.POST))
        assertThat(posts).containsExactly("p1")
        assertThat(comments).isEmpty()
    }
}
