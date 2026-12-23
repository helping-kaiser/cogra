package com.cogra.feature.content

import androidx.compose.foundation.layout.Box
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.cogra.domain.FieldStatus
import com.cogra.domain.ModeratedField
import com.cogra.domain.testing.testPost
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * The answer no on the post detail: `PostNotFound` and `CommentNotFound`
 * (their behavior sidecars, line by line), kept apart from a removed node's
 * mark and from a load fault.
 */
@RunWith(RobolectricTestRunner::class)
class DetailNotFoundTest {

    @get:Rule
    val compose = createComposeRule()

    private fun render(
        state: PostDetailUiState,
        landOn: String? = null,
        onBack: () -> Unit = {},
        onRefresh: () -> Unit = {},
        backDescription: String? = null,
    ) {
        compose.setContent {
            PostDetailScreen(
                state = state,
                viewerId = null,
                onRefresh = onRefresh,
                onReveal = { _, _ -> },
                onEdit = {},
                onOpenActor = {},
                onOpenPost = {},
                onOpenTopic = {},
                onReference = {},
                onShare = {},
                onBack = onBack,
                commentsSheet = { Box(Modifier.testTag(THREAD)) },
                landOn = landOn,
                backDescription = backDescription,
            )
        }
    }

    private fun shown(tag: String) = compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()

    private val missingPost = PostDetailUiState(loading = false, notFound = true)

    // PostNotFound.md:3 — the whole screen reads This post doesn't exist.
    @Test
    fun aMissingPostReadsThePostNotFoundWords() {
        render(missingPost)
        compose.onNodeWithTag("detail_not_found").assertTextEquals("This post doesn't exist.")
    }

    // PostNotFound.md:3, :7 — the header carries its back arrow, no menu, and nothing retries.
    @Test
    fun aMissingPostKeepsOnlyTheBackArrow() {
        render(missingPost)
        assertThat(shown("postDetail.header.back")).isTrue()
        assertThat(shown("postDetail.header.menu")).isFalse()
        assertThat(shown("detail_retry")).isFalse()
        assertThat(shown("detail_body")).isFalse()
        assertThat(compose.onAllNodes(hasClickAction() and hasTestTag("detail_not_found")).fetchSemanticsNodes())
            .isEmpty()
    }

    // PostNotFound.md:7 — nothing on the screen acts on a post, even over a
    // post this device still held from before the read said no.
    @Test
    fun aMissingPostOverAHeldPostCarriesNoMenu() {
        render(missingPost.copy(post = testPost("held")))
        compose.onNodeWithTag("detail_not_found").assertTextEquals("This post doesn't exist.")
        assertThat(shown("postDetail.header.menu")).isFalse()
        assertThat(shown("detail_body")).isFalse()
    }

    // PostNotFound.md:11 — the header back arrow leads back.
    @Test
    fun theBackArrowLeadsBack() {
        var back = false
        render(missingPost, onBack = { back = true })
        compose.onNodeWithTag("postDetail.header.back").performClick()
        assertThat(back).isTrue()
    }

    // CommentNotFound.md:3 — the whole screen reads This comment doesn't
    // exist., the header keeps only its back arrow, AND NEVER a thread opens.
    @Test
    fun aMissingCommentReadsTheCommentNotFoundWordsAndNoThreadOpens() {
        render(
            PostDetailUiState(loading = false, post = testPost("p1"), commentNotFound = true),
            landOn = "never",
        )
        compose.onNodeWithTag("detail_comment_not_found").assertTextEquals("This comment doesn't exist.")
        assertThat(shown(THREAD)).isFalse()
        assertThat(shown("detail_body")).isFalse()
        assertThat(shown("postDetail.header.menu")).isFalse()
        assertThat(shown("detail_not_found")).isFalse()
    }

    // CommentNotFound.md:3 — the thread waits for the comment to answer, so it
    // never opens over one that is not there; it opens once the answer is yes.
    @Test
    fun aLandingThreadWaitsForItsCommentToAnswer() {
        render(PostDetailUiState(loading = false, post = testPost("p1"), landingPending = true), landOn = "c1")
        assertThat(shown(THREAD)).isFalse()
    }

    @Test
    fun aLandingThreadOpensOnceItsCommentAnswers() {
        render(PostDetailUiState(loading = false, post = testPost("p1")), landOn = "c1")
        assertThat(shown(THREAD)).isTrue()
    }

    // PostNotFound.md:9 — a removed post never reaches this screen: it stands as its mark.
    @Test
    fun aRemovedPostStandsAsItsMarkNeverTheAnswerNo() {
        val removed = testPost("p1").copy(
            content = ModeratedField(null, FieldStatus.REDACTED),
            attachments = emptyList(),
        )
        render(PostDetailUiState(loading = false, post = removed))
        assertThat(shown("detail_not_found")).isFalse()
        assertThat(shown("detail_body")).isTrue()
        val chip = compose.onAllNodesWithTag("postDetail.card.authorChip", useUnmergedTree = true)
        assertThat(chip.fetchSemanticsNodes()).isNotEmpty()
    }

    // PostNotFound.jsx: the state leads the page under the header, padding 8 / 24 and its own 8.
    @Test
    fun theAnswerNoLeadsThePage() {
        render(missingPost)
        val header = compose.onNodeWithTag("postDetail.header").getUnclippedBoundsInRoot()
        val line = compose.onNodeWithTag("detail_not_found").getUnclippedBoundsInRoot()
        assertThat(line.top.value - header.bottom.value).isWithin(HALF_DP).of(8f)
        assertThat(line.left.value).isWithin(HALF_DP).of(24f)
    }

    // PostNotFound.md:15, CommentNotFound.md:15 — with no origin named, the arrow reads Back to feed.
    @Test
    fun aMissingPostsArrowReadsBackToFeedWhereNoOriginIsNamed() {
        render(missingPost)
        compose.onNodeWithTag("postDetail.header.back").assertContentDescriptionEquals("Back to feed")
    }

    @Test
    fun aMissingCommentsArrowReadsBackToFeedWhereNoOriginIsNamed() {
        render(PostDetailUiState(loading = false, post = testPost("p1"), commentNotFound = true))
        compose.onNodeWithTag("postDetail.header.back").assertContentDescriptionEquals("Back to feed")
    }

    // PostNotFound.md:17 — else it names the origin.
    @Test
    fun theArrowNamesItsOrigin() {
        render(missingPost, backDescription = "Back to Notifications")
        compose.onNodeWithTag("postDetail.header.back").assertContentDescriptionEquals("Back to Notifications")
    }

    // PostNotFound.md:5 — the answer no is never the failure voice: a load
    // fault keeps its own line and its Retry.
    @Test
    fun aLoadFaultKeepsItsFaultStateNeverTheAnswerNo() {
        var retried = false
        render(
            PostDetailUiState(loading = false, transportFault = TransportFault.REFRESH),
            onRefresh = { retried = true },
        )
        assertThat(shown("detail_transport_error")).isTrue()
        assertThat(shown("detail_not_found")).isFalse()
        assertThat(shown("detail_comment_not_found")).isFalse()
        compose.onNodeWithTag("detail_retry").performClick()
        assertThat(retried).isTrue()
    }

    private companion object {
        const val THREAD = "thread_slot"
        const val HALF_DP = 0.5f
    }
}
