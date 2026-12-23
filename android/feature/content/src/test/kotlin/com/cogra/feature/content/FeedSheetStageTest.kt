package com.cogra.feature.content

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.media3.common.util.UnstableApi
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.StanceControl
import com.cogra.core.designsystem.StanceControlState
import com.cogra.core.designsystem.StancePadMode
import com.cogra.core.designsystem.v2.media.AutoplaySuppression
import com.cogra.core.designsystem.v2.media.DeviceStops
import com.cogra.core.designsystem.v2.media.LocalAutoplaySuppression
import com.cogra.core.designsystem.v2.media.VideoSound
import com.cogra.core.designsystem.v2.media.VideoStage
import com.cogra.domain.CommentView
import com.cogra.domain.FieldStatus
import com.cogra.domain.MediaAssetView
import com.cogra.domain.PostView
import com.cogra.domain.feed.FeedCard
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testModeratedField
import com.cogra.domain.testing.testPost
import com.google.common.truth.Truth.assertThat
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * THE THREAD RAISED OVER A PLAYING FEED, end to end: the real [FeedScreen]
 * with its stage, the real [CommentsSheet] in its own window with its own,
 * and [VideoStage]'s one player between them.
 *
 * A sheet over a surface suspends that surface's stage (jakob 2026-09-24,
 * `design/readme.md`, "The feed-video rulings"). `SheetOverStageTest`
 * (core:designsystem) pins the suspension on two bare hosts; this pins that
 * the feed hands its host the thread's open state.
 */
// Media3's `UnstableApi` is a lint marker rather than a Kotlin opt-in,
// so it propagates by being applied here — `@OptIn` has no effect on it.
@UnstableApi
@RunWith(RobolectricTestRunner::class)
// A phone-sized window, so the feed's first clip stands past the 70% gate.
@Config(qualifiers = "w411dp-h891dp")
class FeedSheetStageTest {

    @get:Rule
    val compose = createComposeRule()

    private var dismissThread: () -> Unit = {}

    private var suppressed = false

    private var opened = 0

    private var pad by mutableStateOf(StancePadMode.CLOSED)

    @After
    fun tearDown() {
        VideoStage.release()
        VideoSound.reset()
    }

    /**
     * The raised thread suspends the feed's stage (jakob 2026-09-24), and the
     * thread's own stage gives its clip the player.
     */
    @Test
    fun raisingTheThreadStopsTheFeedClipAndTheThreadsClipPlays() {
        renderFeed(thread = listOf(clipComment()))
        assertHolds(POST_CLIP)

        openThread()

        assertHolds(COMMENT_CLIP)
    }

    /** A thread with nothing to play still stops the card under it. */
    @Test
    fun aThreadWithoutClipsStillStopsTheFeedClip() {
        renderFeed(thread = listOf(testComment("c1")))

        openThread()

        assertThat(VideoStage.holding?.url).isEqualTo(POST_CLIP)
        assertThat(VideoStage.holding?.owner).isNull()
        assertThat(VideoStage.holding?.player?.playWhenReady).isFalse()
    }

    /** The thread drops, and the card under it takes the player back at once. */
    @Test
    fun droppingTheThreadHandsTheFeedClipThePlayerBack() {
        renderFeed(thread = listOf(clipComment()))
        openThread()

        closeThread()

        assertHolds(POST_CLIP)
    }

    /** Feed.md:69, :71 (design round 89 clip return, e976035f5) — the real opinion pad over the real feed. */
    @Test
    fun theOpinionPadPausesTheFeedsClipAndItsClosingPlaysItOn() {
        renderFeed(thread = emptyList())
        assertThat(plays()).isTrue()

        pad = StancePadMode.STICKY
        compose.waitForIdle()
        assertHolds(POST_CLIP)
        assertThat(plays()).isFalse()

        pad = StancePadMode.CLOSED
        compose.waitForIdle()
        assertHolds(POST_CLIP)
        assertThat(plays()).isTrue()
    }

    /** Feed.md:43-57, FeedCover.md:21-31 — the device's no-autoplay setting, through the real card. */
    @Test
    fun suppressedTheFeedsClipWaitsForItsPlayDisc() {
        suppressed = true
        renderFeed(thread = emptyList())
        assertThat(VideoStage.holding).isNull()

        compose.onNodeWithTag(PLAY_DISC, useUnmergedTree = true).performClick()
        compose.waitForIdle()

        assertHolds(POST_CLIP)
        assertThat(plays()).isTrue()
        assertThat(opened).isEqualTo(0)
        compose.onNodeWithTag(PLAY_DISC, useUnmergedTree = true).assertDoesNotExist()
    }

    /** FeedCommentShapes.md:11, :15 — a comment's clip on its own card, autoplay allowed. */
    @Test
    fun aCommentCardsClipTheDeviceStoppedWearsItsPlayDisc() {
        renderFeed(thread = emptyList(), state = feedOf(clipComment()))
        assertHolds(COMMENT_CLIP)

        deviceStops(COMMENT_CLIP)

        assertDiscStarts("feed.commentCard.media.frame.playDisc", COMMENT_CLIP)
        assertThat(opened).isEqualTo(0)
    }

    /** ReplyMedia.md:13, :15 — a comment's clip in the thread. */
    @Test
    fun aThreadsClipTheDeviceStoppedWearsItsPlayDisc() {
        renderFeed(thread = listOf(clipComment()))
        openThread()
        assertHolds(COMMENT_CLIP)

        deviceStops(COMMENT_CLIP)

        assertDiscStarts("postDetail.threadSheet.commentCard.media.frame.playDisc", COMMENT_CLIP)
    }

    /** What the player's report of the device's stop leaves behind (`AudioFocusTest` has the report). */
    private fun deviceStops(url: String) {
        compose.runOnIdle {
            VideoStage.holding?.player?.pause()
            DeviceStops.stopped(url)
        }
        compose.waitForIdle()
    }

    private fun assertDiscStarts(disc: String, url: String) {
        assertHolds(url)
        assertThat(plays()).isFalse()
        compose.onNodeWithTag(disc, useUnmergedTree = true).performClick()
        compose.waitForIdle()
        assertHolds(url)
        assertThat(plays()).isTrue()
        compose.onNodeWithTag(disc, useUnmergedTree = true).assertDoesNotExist()
    }

    private fun feedOf(comment: CommentView) =
        FeedUiState(loading = false, cards = listOf(FeedCard.Comment(comment, target = null, threadPostId = POST)))

    private fun plays(): Boolean = VideoStage.holding?.player?.playWhenReady == true

    private fun renderFeed(
        thread: List<CommentView>,
        state: FeedUiState = FeedUiState(loading = false, posts = listOf(clipPost())),
    ) {
        compose.setContent {
            CompositionLocalProvider(LocalAutoplaySuppression provides AutoplaySuppression { suppressed }) {
                FeedScreen(
                    state = state,
                    onRefresh = {},
                    onLoadMore = {},
                    onOpenPost = { opened++ },
                    onOpenActor = {},
                    onOpenTopic = {},
                    stanceControl = { _, prefix, node -> Stance(prefix, node) },
                    commentsSheet = { _, onDismiss ->
                        dismissThread = onDismiss
                        CommentsSheet(
                            state = CommentsUiState(loading = false, comments = thread),
                            viewerId = null,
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
                    },
                )
            }
        }
        compose.waitForIdle()
    }

    @Composable
    private fun Stance(prefix: String, node: DataNode?) {
        StanceControl(
            state = StanceControlState(pad = pad),
            onHoldDefault = {},
            onOpenPad = { pad = StancePadMode.STICKY },
            onPick = {},
            onCommit = {},
            onDismissPad = { pad = StancePadMode.CLOSED },
            onOpenAlternates = {},
            onOpenSeverance = {},
            onConfirmSeverance = {},
            onDismissSeverance = {},
            onConfirmationShown = {},
            testTagPrefix = prefix,
            node = node,
        )
    }

    /** Through the card's own count, the way a reader raises it. */
    private fun openThread() {
        compose.onNodeIn(feedCard(POST), "feed.card.actionRow.comments").performClick()
        compose.waitForIdle()
    }

    /** The sheet's own dismissal — a swipe down or the scrim, as the feed hears it. */
    private fun closeThread() {
        compose.runOnIdle { dismissThread() }
        compose.waitForIdle()
    }

    private fun assertHolds(url: String) {
        assertThat(VideoStage.holding?.url).isEqualTo(url)
        assertThat(VideoStage.holding?.owner).isNotNull()
    }

    private fun clipPost(): PostView = testPost(POST).copy(
        content = testModeratedField(null),
        attachments = listOf(clip("post-asset", POST_CLIP)),
    )

    /** A comment is words plus media, never instead of them (D16). */
    private fun clipComment(): CommentView =
        testComment("c1").copy(attachments = listOf(clip("comment-asset", COMMENT_CLIP)))

    private fun clip(id: String, url: String) = MediaAssetView(
        id = id,
        url = url,
        altText = null,
        status = FieldStatus.NORMAL,
        aspectRatio = 1f,
        mimeType = "video/mp4",
        durationMs = 5_000,
    )

    private companion object {
        const val POST = "p1"
        const val PLAY_DISC = "feed.card.media.frame.playDisc"
        const val POST_CLIP = "https://example.invalid/post.mp4"
        const val COMMENT_CLIP = "https://example.invalid/comment.mp4"
    }
}
