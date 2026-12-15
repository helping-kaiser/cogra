// `STILL SETTLING` STANDS DIRECTLY ABOVE THE ACTION ROW (`PostCard.jsx`'s
// TopicsLine → … → EditedMarker → PendingMarker → actionRow; `CommentCard.jsx`
// the same): after the tags line, never above it, and never in the row's line
// slot under the row (copy-voice "never `Still settling`" in the slot; seam
// 623). Pinned on the feed card, the detail and the thread's comment card.

package com.cogra.feature.content

import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import com.cogra.domain.Landing
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testTopicClaim
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class StillSettlingPlaceTest {

    @get:Rule
    val compose = createComposeRule()

    private val tagged = listOf(testTopicClaim("rust"))

    private fun bounds(tag: String): Rect =
        compose.onAllNodes(hasTestTag(tag), useUnmergedTree = true).fetchSemanticsNodes().first().boundsInRoot

    /** The marker stands after the tags line and above the row. */
    private fun standsBetween(marker: String, tagsLine: String, row: String) {
        compose.waitForIdle()
        assertThat(bounds(tagsLine).bottom).isAtMost(bounds(marker).top)
        assertThat(bounds(marker).bottom).isAtMost(bounds(row).top)
    }

    @Test
    fun onTheFeedCardItStandsAfterTheTagsLineDirectlyAboveTheRow() {
        val post = testPost("p1", landing = Landing.Pending).copy(topics = tagged)
        compose.setContent {
            FeedScreen(
                state = FeedUiState(loading = false, posts = listOf(post)),
                onRefresh = {},
                onLoadMore = {},
                onOpenPost = {},
                onOpenActor = {},
                onOpenTopic = {},
            )
        }
        standsBetween("feed_post_pending_p1", "feed.card.tagsLine", "feed.card.actionRow")
    }

    @Test
    fun onTheDetailItStandsAfterTheTagsLineDirectlyAboveTheRow() {
        val post = testPost("p1", landing = Landing.Pending).copy(topics = tagged)
        compose.setContent {
            PostDetailScreen(
                state = PostDetailUiState(loading = false, post = post),
                viewerId = null,
                onRefresh = {},
                onReveal = { _, _ -> },
                onEdit = {},
                onOpenActor = {},
                onOpenPost = {},
                onOpenTopic = {},
                onReference = {},
                onShare = {},
                onBack = {},
            )
        }
        standsBetween("detail_pending", "postDetail.card.tagsLine", "postDetail.card.actionRow")
    }

    @Test
    fun onTheThreadsCommentCardItStandsAfterTheTagsLineDirectlyAboveTheRow() {
        val comment = testComment("c1", landing = Landing.Pending).copy(topics = tagged)
        compose.setContent {
            CommentsSheet(
                state = CommentsUiState(loading = false, comments = listOf(comment)),
                viewerId = null,
                signedIn = true,
                onDismiss = {},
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
        standsBetween(
            "postDetail.threadSheet.commentCard.pending",
            "comment_c1_topics_line",
            "postDetail.threadSheet.commentCard.actionRow",
        )
    }
}
