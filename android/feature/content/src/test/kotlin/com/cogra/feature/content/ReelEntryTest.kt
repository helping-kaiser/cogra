package com.cogra.feature.content

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import androidx.media3.common.util.UnstableApi
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.v2.media.VideoStage
import com.cogra.domain.FieldStatus
import com.cogra.domain.MediaAssetView
import com.cogra.domain.PostView
import com.cogra.domain.testing.testModeratedField
import com.cogra.domain.testing.testPost
import com.google.common.truth.Truth.assertThat
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * THE FEED CARD'S DOOR INTO THE STREAM (`Reel.md:3`, FeedShapes.md:15): a clip
 * at least as tall as it is wide opens the stream on itself, its door named
 * `Open the stream`; a wide clip opens its post, as every card's media did.
 * The hosted lists (a profile's posts, a tag's page) open it the same way.
 */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
class ReelEntryTest {

    @get:Rule
    val compose = createComposeRule()

    @After
    fun tearDown() = VideoStage.release()

    @Test
    fun aPortraitClipsTapOpensTheStreamOnIt() {
        val opened = render(clip(ratio = 9f / 16f))

        compose.onNodeWithContentDescription(OPEN_THE_STREAM).performSemanticsAction(SemanticsActions.OnClick)

        assertThat(opened.stream).containsExactly(POST)
        assertThat(opened.post).isEmpty()
    }

    @Test
    fun aSquareClipsTapOpensTheStreamToo() {
        val opened = render(clip(ratio = 1f))

        compose.onNodeWithTag(MEDIA, useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)

        assertThat(opened.stream).containsExactly(POST)
    }

    @Test
    fun aWideClipsTapOpensItsPostAsBefore() {
        val opened = render(clip(ratio = 16f / 9f))

        compose.onNodeWithTag(MEDIA, useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)

        assertThat(opened.post).containsExactly(POST)
        assertThat(opened.stream).isEmpty()
        compose.onNodeWithContentDescription(OPEN_THE_STREAM).assertDoesNotExist()
    }

    /** `Reel.md:5` — a stream clip's card WORDS open the list's stream too: its post has no page (round 88 lane C). */
    @Test
    fun aStreamClipCardsWordsOpenTheStream() {
        val opened = render(clip(ratio = 9f / 16f))

        compose.onNodeWithTag("feed.card:$POST").performSemanticsAction(SemanticsActions.OnClick)

        assertThat(opened.stream).containsExactly(POST)
        assertThat(opened.post).isEmpty()
    }

    /** A wide clip's card words open the post as before. */
    @Test
    fun aWideClipsCardWordsOpenItsPost() {
        val opened = render(clip(ratio = 16f / 9f))
        compose.onNodeWithTag("feed.card:$POST").performSemanticsAction(SemanticsActions.OnClick)
        assertThat(opened.post).containsExactly(POST)
    }

    /** A list that hands no stream door keeps its card's words opening the post. */
    @Test
    fun withNoStreamDoorACardsWordsOpenItsPost() {
        val noStream = render(clip(ratio = 9f / 16f), streams = false)
        compose.onNodeWithTag("feed.card:$POST").performSemanticsAction(SemanticsActions.OnClick)
        assertThat(noStream.post).containsExactly(POST)
        assertThat(noStream.stream).isEmpty()
    }

    /** The door is named for where it goes, never by the clip's alt text (FeedShapes.md:15). */
    @Test
    fun theStreamsDoorIsNeverNamedByTheAltText() {
        render(clip(ratio = 9f / 16f, alt = ALT))

        compose.onNodeWithContentDescription(OPEN_THE_STREAM).assertExists()
        compose.onNodeWithContentDescription(ALT, substring = true).assertDoesNotExist()
    }

    /** A list that hands no stream door keeps its card's media opening the post. */
    @Test
    fun withNoStreamDoorAPortraitClipOpensItsPost() {
        val opened = render(clip(ratio = 9f / 16f), streams = false)

        compose.onNodeWithTag(MEDIA, useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)

        assertThat(opened.post).containsExactly(POST)
    }

    /** `Reel.md:3` — a hosted list's card (a profile's posts, a tag's page) opens the stream through its doors. */
    @Test
    fun aHostedCardsPortraitClipOpensTheStreamThroughItsDoors() {
        val opened = renderHosted(clip(ratio = 9f / 16f))

        compose.onNodeWithContentDescription(OPEN_THE_STREAM).performSemanticsAction(SemanticsActions.OnClick)

        assertThat(opened.stream).containsExactly(POST)
        assertThat(opened.post).isEmpty()
    }

    /** `Reel.md:3` — on a hosted list a wide clip still opens its post. */
    @Test
    fun aHostedCardsWideClipOpensItsPost() {
        val opened = renderHosted(clip(ratio = 16f / 9f))

        compose.onNodeWithTag(HOSTED_MEDIA, useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)

        assertThat(opened.post).containsExactly(POST)
        assertThat(opened.stream).isEmpty()
    }

    private fun renderHosted(post: PostView): Opened {
        val opened = Opened()
        compose.setContent {
            HostedCardsScope(
                doors = CardDoors(
                    onOpenPost = { opened.post += it },
                    onOpenComment = { _, _, _ -> },
                    onOpenActor = {},
                    onOpenTopic = {},
                    onOpenStream = { opened.stream += it },
                ),
                routes = HostedCardRoutes(
                    viewerId = null,
                    signedIn = true,
                    onEditPost = {},
                    onCitePost = {},
                    onReply = {},
                    onEditComment = { _, _ -> },
                    onSignInOrJoin = {},
                ),
                hooks = CardHooks(),
                revealed = emptyMap(),
                tag = "profile",
                notify = {},
            ) { hosted -> hosted.post(post, DataNode("profile") / "posts" / "card") }
        }
        compose.waitForIdle()
        return opened
    }

    private class Opened {
        val stream = mutableListOf<String>()
        val post = mutableListOf<String>()
    }

    private fun render(post: PostView, streams: Boolean = true): Opened {
        val opened = Opened()
        compose.setContent {
            FeedScreen(
                state = FeedUiState(loading = false, posts = listOf(post)),
                onRefresh = {},
                onLoadMore = {},
                onOpenPost = { opened.post += it },
                onOpenActor = {},
                onOpenTopic = {},
                kinds = FeedKindHooks(onOpenStream = if (streams) ({ id -> opened.stream += id }) else null),
            )
        }
        compose.waitForIdle()
        return opened
    }

    private fun clip(ratio: Float, alt: String? = null): PostView = testPost(POST).copy(
        content = testModeratedField(null),
        attachments = listOf(
            MediaAssetView(
                id = "m1",
                url = "https://example.invalid/clip.mp4",
                altText = alt,
                status = FieldStatus.NORMAL,
                aspectRatio = ratio,
                mimeType = "video/mp4",
                durationMs = 12_000,
            ),
        ),
    )

    private companion object {
        const val POST = "p1"
        const val MEDIA = "feed.card.media"
        const val HOSTED_MEDIA = "profile.posts.card.media"
        const val OPEN_THE_STREAM = "Open the stream"
        const val ALT = "A man standing at the edge of a lake"
    }
}
