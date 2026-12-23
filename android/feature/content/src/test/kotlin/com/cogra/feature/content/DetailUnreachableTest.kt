package com.cogra.feature.content

import androidx.compose.material3.MaterialTheme
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasProgressBarRangeInfo
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.text.TextLayoutResult
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * The post's first read that reached no server: `PostUnreachable`, its board
 * and its behavior sidecar. The registry names no path on this board.
 */
@RunWith(RobolectricTestRunner::class)
class DetailUnreachableTest {

    @get:Rule
    val compose = createComposeRule()

    private var failure = Color.Unspecified
    private var reads = 0

    private fun render(
        state: PostDetailUiState = PostDetailUiState(loading = false, transportFault = TransportFault.REFRESH),
        backDescription: String? = null,
    ) {
        compose.setContent {
            failure = MaterialTheme.colorScheme.error
            PostDetailScreen(
                state = state,
                viewerId = null,
                onRefresh = { reads++ },
                onReveal = { _, _ -> },
                onEdit = {},
                onOpenActor = {},
                onOpenPost = {},
                onOpenTopic = {},
                onReference = {},
                onShare = {},
                onBack = {},
                backDescription = backDescription,
            )
        }
    }

    private fun shown(tag: String) = compose.onAllNodesWithTag(tag).fetchSemanticsNodes().isNotEmpty()

    private fun bounds(tag: String) = compose.onNodeWithTag(tag).getUnclippedBoundsInRoot()

    // PostUnreachable.md:3 — the sentence, in the failure voice, announced.
    @Test
    fun theLineNamesThePostInTheFailureVoice() {
        render()
        compose.onNodeWithTag("detail_transport_error")
            .assertTextEquals("Can't reach the server — this post can't load right now.")
        val config = compose.onNodeWithTag("detail_transport_error").fetchSemanticsNode().config
        assertThat(config.contains(SemanticsProperties.LiveRegion)).isTrue()
        val layouts = mutableListOf<TextLayoutResult>()
        config[SemanticsActions.GetTextLayoutResult].action?.invoke(layouts)
        assertThat(layouts.single().layoutInput.style.color).isEqualTo(failure)
    }

    // PostUnreachable.jsx: padding 16 / 24, a 12 gap, the Retry leading the column under the line.
    @Test
    fun theLineAndItsRetryLeadThePage() {
        render()
        val header = bounds("postDetail.header")
        val line = bounds("detail_transport_error")
        val retry = bounds("detail_retry")
        assertThat(line.top.value - header.bottom.value).isWithin(HALF_DP).of(16f)
        assertThat(line.left.value).isWithin(HALF_DP).of(24f)
        assertThat(retry.top.value - line.bottom.value).isWithin(HALF_DP).of(12f)
        assertThat(retry.left.value).isWithin(HALF_DP).of(24f)
    }

    // PostUnreachable.md:9-11 — Retry reads the post again, once a press.
    @Test
    fun retryReadsThePostAgain() {
        render()
        compose.onNodeWithTag("detail_retry").assertTextEquals("Retry").performClick()
        assertThat(reads).isEqualTo(1)
    }

    // PostUnreachable.md:5, :7 — no title, no menu, and never the answer no.
    @Test
    fun theHeaderKeepsItsArrowAlone() {
        render()
        assertThat(shown("postDetail.header.back")).isTrue()
        assertThat(shown("postDetail.header.title")).isFalse()
        assertThat(shown("postDetail.header.menu")).isFalse()
        assertThat(shown("detail_not_found")).isFalse()
    }

    // PostUnreachable.md:17 — with no origin named, the arrow reads Back to feed.
    @Test
    fun theArrowReadsBackToFeedWhereNoOriginIsNamed() {
        render()
        compose.onNodeWithTag("postDetail.header.back").assertContentDescriptionEquals("Back to feed")
    }

    // PostUnreachable.md:19 — else it names the origin.
    @Test
    fun theArrowNamesItsOrigin() {
        render(backDescription = "Back to Saved")
        compose.onNodeWithTag("postDetail.header.back").assertContentDescriptionEquals("Back to Saved")
    }

    // PostUnreachable.md:31 — the fault until the read is 200ms late, then Loading… until the answer, no spinner.
    @Test
    fun theFaultStandsUntilTheRetryIsLateThenLoading() {
        compose.mainClock.autoAdvance = false
        render(PostDetailUiState(loading = true, refreshing = true, transportFault = TransportFault.REFRESH))
        advance(100)
        assertThat(shown("detail_transport_error")).isTrue()
        assertThat(shown("detail_retry")).isTrue()
        assertThat(shown("detail_loading")).isFalse()

        advance(200)
        assertThat(shown("detail_transport_error")).isFalse()
        assertThat(shown("detail_retry")).isFalse()
        compose.onNodeWithTag("detail_loading").assertTextEquals("Loading…")
        // Nor the pull's own indicator: nothing here was pulled.
        compose.onNode(hasProgressBarRangeInfo(ProgressBarRangeInfo.Indeterminate)).assertDoesNotExist()
    }

    private fun advance(millis: Long) {
        compose.mainClock.advanceTimeBy(millis)
        compose.waitForIdle()
    }

    private companion object {
        const val HALF_DP = 0.5f
    }
}
