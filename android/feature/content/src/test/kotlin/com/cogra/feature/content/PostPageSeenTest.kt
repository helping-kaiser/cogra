// A POST'S OWN PAGE IS A SEEING, for every post (jakob 2026-12-09; History.md:5,
// :7): the page reports its post block by the lists' own rule — wholly in view,
// or both edges of a tall post — the reader's own post and another's alike, a
// removed one as its card counts in a list, and nothing while the thread covers
// the page, nor ever a comment read in the thread (History.md:17). The view
// model's half (the reports reach the tracker and go out at the checkpoint) is
// `PostPageSeenViewModelTest`.

package com.cogra.feature.content

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.height
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.EdgeSighting
import com.cogra.domain.ActorRef
import com.cogra.domain.Landing
import com.cogra.domain.PostView
import com.cogra.domain.Removal
import com.cogra.domain.RemovalAgent
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testPost
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Instant

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class PostPageSeenTest {

    @get:Rule
    val compose = createComposeRule()

    private val seen = mutableListOf<List<String>>()
    private val edges = mutableListOf<EdgeSighting>()
    private var checkpoints = 0
    private val reports = PageSeenReports(
        onSeen = { seen += it },
        onEdgesSeen = { edges += it },
        onCheckpoint = { checkpoints++ },
    )

    private val me = ActorRef("u1", "me")

    @Composable
    private fun Page(post: PostView, landOn: String? = null, thread: (@Composable (() -> Unit) -> Unit)? = null) {
        PostDetailScreen(
            state = PostDetailUiState(loading = false, post = post),
            viewerId = me.id,
            onRefresh = {},
            onReveal = { _, _ -> },
            onEdit = {},
            onOpenActor = {},
            onOpenPost = {},
            onOpenTopic = {},
            onReference = {},
            onShare = {},
            onBack = {},
            // The thread's stand-in: a control that drops it.
            commentsSheet = thread ?: { onDismiss ->
                Button(onClick = onDismiss, modifier = Modifier.testTag(DROP_THE_THREAD)) { Text("Close") }
            },
            landOn = landOn,
            seen = reports,
        )
    }

    private fun render(post: PostView, landOn: String? = null, pageHeight: Int? = null) {
        compose.setContent {
            if (pageHeight == null) {
                Page(post, landOn)
            } else {
                Box(Modifier.height(pageHeight.dp)) { Page(post, landOn) }
            }
        }
        compose.waitForIdle()
    }

    @Test
    fun theReadersOwnPostMetOnItsPageIsSeen() {
        render(testPost("p1", author = me, landing = Landing.Pending))
        assertThat(seen.flatten()).containsExactly("p1")
    }

    @Test
    fun someoneElsesPostCountsTheSameWay() {
        render(testPost("p1", author = ActorRef("u2", "other")))
        assertThat(seen.flatten()).containsExactly("p1")
    }

    @Test
    fun aRemovedPostsPageCountsAsItsCardDoesInAList() {
        val removed = testPost("p1", author = me)
            .copy(removal = Removal(Instant.now().minusSeconds(20), RemovalAgent.ACCOUNT))
        render(removed)
        assertThat(seen.flatten()).containsExactly("p1")
    }

    @Test
    fun aPostTallerThanThePageIsNotYetSeenOnlyItsTopEdgeIs() {
        render(testPost("p1", author = me), pageHeight = TALLER_THAN_THIS)
        assertThat(seen).isEmpty()
        assertThat(edges).contains(EdgeSighting("p1", top = true, bottom = false))
    }

    @Test
    fun nothingIsReportedWhileTheThreadCoversThePageAndThePostIsSeenOnceItDrops() {
        render(testPost("p1", author = me), landOn = "c1")
        assertThat(seen).isEmpty()
        assertThat(edges).isEmpty()

        compose.onNodeWithTag(DROP_THE_THREAD).performClick()
        compose.waitForIdle()
        assertThat(seen.flatten()).containsExactly("p1")
    }

    // History.md:17 (jakob 2026-12-16, point 7): a comment joins History only as a card
    // standing whole on a list; one read in the post's thread never joins it. The real
    // thread, its comment whole on screen, reports nothing; only the post is seen.
    @Test
    fun aCommentReadInTheThreadNeverJoinsHistory() {
        compose.setContent {
            Page(testPost("p1", author = me), landOn = "c1") { onDismiss ->
                Column {
                    Button(onClick = onDismiss, modifier = Modifier.testTag(DROP_THE_THREAD)) { Text("Close") }
                    CommentsSheet(
                        state = CommentsUiState(loading = false, comments = listOf(testComment("c1"))),
                        viewerId = me.id,
                        signedIn = true,
                        onDismiss = onDismiss,
                        onLoadMoreComments = {},
                        onAddComment = {},
                        onReplyTo = {},
                        onEditComment = {},
                        onCommentSignedShown = {},
                        onLoadMoreReplies = {},
                        onReveal = { _, _ -> },
                        onOpenActor = {},
                        onOpenTopic = {},
                        onOpenPost = {},
                        onReference = {},
                        onLicense = {},
                        onSignInOrJoin = {},
                    )
                }
            }
        }
        compose.waitForIdle()
        // The thread stands, its comment drawn.
        val drawn = SemanticsMatcher("a part of c1") {
            it.config.getOrNull(SemanticsProperties.TestTag)?.startsWith("comment_c1") == true
        }
        assertThat(compose.onAllNodes(drawn, useUnmergedTree = true).fetchSemanticsNodes()).isNotEmpty()
        assertThat(seen.flatten()).doesNotContain("c1")
        assertThat(edges.map { it.nodeId }).doesNotContain("c1")

        compose.onNodeWithTag(DROP_THE_THREAD).performClick()
        compose.waitForIdle()
        assertThat(seen.flatten()).containsExactly("p1")
        assertThat(edges.map { it.nodeId }).doesNotContain("c1")
    }

    @Test
    fun leavingThePageIsACheckpoint() {
        var shown by mutableStateOf(true)
        compose.setContent {
            if (shown) Page(testPost("p1"))
        }
        compose.waitForIdle()
        val before = checkpoints
        shown = false
        compose.waitForIdle()
        assertThat(checkpoints).isEqualTo(before + 1)
    }

    private companion object {
        /** A page shorter than the bare card's header, title and row. */
        const val TALLER_THAN_THIS = 120

        const val DROP_THE_THREAD = "drop_the_thread"
    }
}
