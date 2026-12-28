// How a row names content with no title of its own (design digest item 50;
// B11), and what the comment card's head row names (FeedCommentShapes.md) —
// web's twins are `row-content.test.ts` and `comment-feed-card.test.ts`.

package com.cogra.domain.saved

import com.cogra.domain.FieldStatus
import com.cogra.domain.ModeratedField
import com.cogra.domain.ModerationState
import com.cogra.domain.RemovalAgent
import com.cogra.domain.removal.REMOVED_BY_AUTHOR
import com.cogra.domain.removal.REMOVED_BY_THE_PLATFORM
import com.google.common.truth.Truth.assertThat
import org.junit.Test

class SavedRowsTest {

    private fun text(value: String?, status: FieldStatus = FieldStatus.NORMAL) = ModeratedField(value, status)

    private fun post(
        title: String? = "The long way home",
        content: String? = "Took the coast road",
        mimeTypes: List<String> = emptyList(),
        cover: String? = null,
        status: FieldStatus = FieldStatus.NORMAL,
        moderation: ModerationState = ModerationState.NORMAL,
        removedBy: RemovalAgent? = null,
    ) = CommentTarget.Post(
        id = "p1",
        title = text(title, status),
        content = text(content, status),
        mimeTypes = mimeTypes,
        coverUrl = cover,
        authorHandle = "ada",
        moderation = moderation,
        removed = status == FieldStatus.REDACTED,
        removedBy = removedBy,
    )

    // Seam 546: a passed proposal's removal reads the platform's line in the
    // head row (copy-voice, *Two removal marks, never interchangeable*);
    // AUTHOR and ACCOUNT the author's — the node's own mark, whatever the
    // moderation status says.
    @Test
    fun a_removed_posts_head_row_follows_its_removal_agent() {
        val line = { by: RemovalAgent ->
            headRowOf(post(status = FieldStatus.REDACTED, removedBy = by)).title
        }
        assertThat(line(RemovalAgent.AUTHOR)).isEqualTo(REMOVED_BY_AUTHOR)
        assertThat(line(RemovalAgent.ACCOUNT)).isEqualTo(REMOVED_BY_AUTHOR)
        assertThat(line(RemovalAgent.MODERATION)).isEqualTo(REMOVED_BY_THE_PLATFORM)
        assertThat(line(RemovalAgent.PLATFORM)).isEqualTo(REMOVED_BY_THE_PLATFORM)
        assertThat(headRowOf(post(status = FieldStatus.REDACTED, removedBy = RemovalAgent.MODERATION)).label)
            .isEqualTo("@ada's removed post")
    }

    // FeedCommentShapes.md:23: a removed comment answered reads its author's
    // handle over the removal line, the tile empty, spoken as removed.
    @Test
    fun a_removed_comments_head_row_reads_its_author_over_its_agents_line() {
        val row = { by: RemovalAgent ->
            headRowOf(
                CommentTarget.Comment(
                    id = "c0",
                    content = text(null, FieldStatus.REDACTED),
                    authorHandle = "tobias",
                    removed = true,
                    removedBy = by,
                ),
            )
        }
        for (by in listOf(RemovalAgent.AUTHOR, RemovalAgent.ACCOUNT)) {
            assertThat(row(by).sub).isEqualTo(REMOVED_BY_AUTHOR)
        }
        assertThat(row(RemovalAgent.PLATFORM).sub).isEqualTo(REMOVED_BY_THE_PLATFORM)
        val moderated = row(RemovalAgent.MODERATION)
        assertThat(moderated.sub).isEqualTo(REMOVED_BY_THE_PLATFORM)
        assertThat(moderated.title).isEqualTo("@tobias")
        assertThat(moderated.removed).isTrue()
        assertThat(moderated.comment).isTrue()
        assertThat(moderated.coverUrl).isNull()
        assertThat(moderated.label).isEqualTo("@tobias's removed comment")
    }

    @Test
    fun a_titled_post_reads_its_title() {
        val title = postTitle(text("The long way home"), text("words"), emptyList(), "ada")
        assertThat(title).isEqualTo("The long way home")
    }

    @Test
    fun an_untitled_words_post_reads_its_first_line() {
        assertThat(postTitle(text(null), text("Hello there\nand more"), emptyList(), "ada")).isEqualTo("Hello there")
    }

    @Test
    fun an_untitled_media_post_is_named_by_b11() {
        assertThat(postTitle(text(null), text(null), listOf("video/mp4"), "ada")).isEqualTo("A video by @ada")
        assertThat(mediaStandIn(listOf("image/png"), "ada")).isEqualTo("Pictures by @ada")
    }

    @Test
    fun a_head_row_names_a_post_by_its_title_over_its_author() {
        val row = headRowOf(post())
        assertThat(row.title).isEqualTo("The long way home")
        assertThat(row.sub).isEqualTo("@ada")
        assertThat(row.comment).isFalse()
        assertThat(row.removed).isFalse()
        assertThat(row.label).isEqualTo("“The long way home” — @ada")
    }

    @Test
    fun a_head_row_names_an_untitled_post_by_its_first_words() {
        val row = headRowOf(post(title = null, content = "Low tide at six\nanyone?"))
        assertThat(row.title).isEqualTo("Low tide at six")
    }

    @Test
    fun a_head_row_takes_the_posts_cover_as_its_mark() {
        assertThat(headRowOf(post(cover = "https://m/c.webp")).coverUrl).isEqualTo("https://m/c.webp")
    }

    @Test
    fun a_removed_post_keeps_its_head_row_reading_the_removal_line_with_an_empty_tile() {
        val row = headRowOf(post(status = FieldStatus.REDACTED, cover = "https://m/c.webp"))
        assertThat(row.title).isEqualTo(REMOVED_BY_AUTHOR)
        assertThat(row.sub).isEqualTo("@ada")
        assertThat(row.removed).isTrue()
        assertThat(row.coverUrl).isNull()
        val platform = headRowOf(post(status = FieldStatus.REDACTED, moderation = ModerationState.ILLEGAL))
        assertThat(platform.title).isEqualTo(REMOVED_BY_THE_PLATFORM)
    }

    @Test
    fun a_head_row_names_a_comment_by_its_author_over_its_first_words() {
        val row = headRowOf(CommentTarget.Comment("c0", text("The light is real\nI saw it."), "sol"))
        assertThat(row.title).isEqualTo("@sol")
        assertThat(row.sub).isEqualTo("The light is real")
        assertThat(row.comment).isTrue()
        assertThat(row.label).isEqualTo("@sol's comment")
    }
}
