package com.cogra.feature.content

import com.cogra.domain.FieldStatus
import com.cogra.domain.MediaAssetView
import com.cogra.domain.PostView
import com.cogra.domain.testing.testModeratedField
import com.cogra.domain.testing.testPost
import com.google.common.truth.Truth.assertThat
import org.junit.Test

/** Which posts the stream carries (`Reel.md:3`, `:125`; seam 511 G1). */
class StreamClipTest {

    @Test
    fun aPortraitClipIsTheStreams() {
        assertThat(clip(ratio = 9f / 16f).isStreamClip()).isTrue()
    }

    @Test
    fun aSquareClipIsTheStreams() {
        assertThat(clip(ratio = 1f).isStreamClip()).isTrue()
    }

    /** Reel.md:37 (design round 89 reel fill, d0a3c5c6c) — an unstated shape never keeps a clip out. */
    @Test
    fun aClipWhosePostStatesNoShapeIsTheStreams() {
        val stated = clip(ratio = MediaAssetView.ratioOf(null))
        val post = stated.copy(attachments = stated.attachments.map { it.copy(shapeStated = false) })

        assertThat(post.isStreamClip()).isTrue()
    }

    @Test
    fun aWideClipOpensItsPost() {
        assertThat(clip(ratio = 16f / 9f).isStreamClip()).isFalse()
    }

    @Test
    fun aClipOnlyJustWiderThanTallStaysOut() {
        assertThat(clip(ratio = 1.01f).isStreamClip()).isFalse()
    }

    @Test
    fun aRemovedClipIsNoStreamClip() {
        assertThat(clip(ratio = 9f / 16f).copy(attachmentsStatus = FieldStatus.REDACTED).isStreamClip()).isFalse()
    }

    @Test
    fun aRedactedVideoIsNoStreamClip() {
        val post = clip(ratio = 9f / 16f)
        val gone = post.copy(attachments = post.attachments.map { it.copy(status = FieldStatus.REDACTED) })

        assertThat(gone.isStreamClip()).isFalse()
    }

    @Test
    fun aPictureIsNoStreamClip() {
        val post = clip(ratio = 9f / 16f)

        assertThat(post.copy(attachments = post.attachments.map { it.copy(mimeType = "image/jpeg") }).isStreamClip())
            .isFalse()
    }

    @Test
    fun aWordsPostIsNoStreamClip() {
        assertThat(testPost("words").isStreamClip()).isFalse()
    }

    @Test
    fun theNarrowingKeepsTheListsOrder() {
        val list = listOf(clip("a", 9f / 16f), clip("b", 16f / 9f), testPost("c"), clip("d", 1f), clip("e", 0.8f))

        assertThat(list.streamClips().map(PostView::id)).containsExactly("a", "d", "e").inOrder()
    }

    private fun clip(id: String = "p", ratio: Float): PostView = testPost(id).copy(
        content = testModeratedField(null),
        attachments = listOf(
            MediaAssetView(
                id = "asset-$id",
                url = "https://example.invalid/$id.mp4",
                altText = null,
                status = FieldStatus.NORMAL,
                aspectRatio = ratio,
                mimeType = "video/mp4",
                durationMs = 5_000,
            ),
        ),
    )
}
