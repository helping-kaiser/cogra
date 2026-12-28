// WHAT A KEPT PICK'S ROW DRAWS OF ITS TARGET (KeptPicksReview.md:13): "a kept
// pick whose target was removed or redacted keeps its row, wearing the
// removed-mark face in place of a live preview, and still signs". A redaction
// takes the whole record's payload, so one REDACTED field says the thing is gone.

package com.cogra.network

import com.cogra.domain.Outcome
import com.cogra.domain.removal.REMOVED_BY_AUTHOR
import com.cogra.domain.removal.REMOVED_BY_THE_PLATFORM
import com.cogra.domain.stance.KEPT_DELETED_ACCOUNT
import com.cogra.domain.stance.KeptPreview
import com.cogra.domain.stance.StanceKind
import com.cogra.domain.stance.StanceTarget
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.network.repo.KeptPreviewRepositoryImpl
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test

private const val STILL = "https://media.test/still.webp"
private const val PICTURE = "https://media.test/picture.webp"

class KeptPreviewRepositoryTest {

    @get:Rule
    val api = GraphQlServerRule(FakeTokenStore())

    private suspend fun preview(kind: StanceKind, body: String): KeptPreview {
        api.enqueue("""{"data":{$body}}""")
        val repo = KeptPreviewRepositoryImpl(api.client, api.guard())
        return (repo.preview(StanceTarget.Node("n1"), kind) as Outcome.Success).value
    }

    private fun text(value: String?, status: String = "NORMAL"): String {
        val words = value?.let { "\"$it\"" } ?: "null"
        return """{"__typename":"ModeratedText","value":$words,"status":"$status"}"""
    }

    private fun removal(by: String) = """{"__typename":"Removal","by":"$by"}"""

    private fun media(url: String, status: String) =
        """{"__typename":"MediaAttachment","id":"$url","url":"$url","status":"$status"}"""

    private fun clip(status: String, still: String = "NORMAL") =
        """{"__typename":"MediaAttachment","id":"clip","url":"https://media.test/clip.mp4","status":"$status",
            "mimeType":"video/mp4","coverMedia":${media(STILL, still)}}"""

    private fun picture(status: String) =
        """{"__typename":"MediaAttachment","id":"pic","url":"$PICTURE","status":"$status",
            "mimeType":"image/webp","coverMedia":null}"""

    private val ada = """{"__typename":"User","id":"u1","handle":"ada"}"""

    private suspend fun post(
        attachments: String,
        title: String = text("Tide tables"),
        content: String = text(null),
        removal: String = "null",
    ) = preview(
        StanceKind.POST,
        """"post":{"__typename":"Post","id":"n1","removal":$removal,"title":$title,"content":$content,
            "attachments":[$attachments],"author":$ada}""",
    )

    private suspend fun comment(content: String, removal: String = "null") = preview(
        StanceKind.COMMENT,
        """"comment":{"__typename":"Comment","id":"n1","removal":$removal,"content":$content,"author":$ada}""",
    )

    private suspend fun person(displayName: String, avatar: String) = preview(
        StanceKind.PERSON,
        """"user":{"__typename":"User","id":"n1","handle":"mira","displayName":$displayName,"avatar":$avatar}""",
    )

    @Test
    fun `a standing clip draws its still and its live name`() = runTest {
        val row = post(clip("NORMAL"))
        assertThat(row.src).isEqualTo(STILL)
        assertThat(row.removed).isNull()
        assertThat(row.name).startsWith("Tide tables")
    }

    @Test
    fun `a redacted clip under a standing still wears the mark and hands on no still`() = runTest {
        val row = post(clip("REDACTED"))
        assertThat(row.src).isNull()
        assertThat(row.removed).isEqualTo(REMOVED_BY_AUTHOR)
    }

    @Test
    fun `a removed post hands on no cover whatever gallery the read carried`() = runTest {
        val rows = listOf(clip("NORMAL"), picture("NORMAL")).map { post(it, removal = removal("MODERATION")) }
        assertThat(rows.map { it.src }).containsExactly(null, null)
        assertThat(rows.map { it.removed }).containsExactly(REMOVED_BY_THE_PLATFORM, REMOVED_BY_THE_PLATFORM)
    }

    @Test
    fun `a redacted title or text wears the mark and hands on no cover`() = runTest {
        val rows = listOf(
            post(picture("NORMAL"), title = text(null, "REDACTED")),
            post(picture("NORMAL"), content = text(null, "REDACTED")),
        )
        assertThat(rows.map { it.src }).containsExactly(null, null)
        assertThat(rows.map { it.removed }).containsExactly(REMOVED_BY_AUTHOR, REMOVED_BY_AUTHOR)
    }

    @Test
    fun `a redacted picture wears the mark`() = runTest {
        val row = post(picture("REDACTED"))
        assertThat(row.src).isNull()
        assertThat(row.removed).isEqualTo(REMOVED_BY_AUTHOR)
    }

    /** The still alone redacted: the clip stands, so the row stays live and only the still goes. */
    @Test
    fun `a standing clip with a redacted still stays live without a tile picture`() = runTest {
        val row = post(clip("NORMAL", still = "REDACTED"))
        assertThat(row.src).isNull()
        assertThat(row.removed).isNull()
    }

    @Test
    fun `a redacted comment wears the mark, a wordless one its kind`() = runTest {
        assertThat(comment(text(null, "REDACTED")).removed).isEqualTo(REMOVED_BY_AUTHOR)
        assertThat(comment(text(null, "REDACTED"), removal("PLATFORM")).removed).isEqualTo(REMOVED_BY_THE_PLATFORM)
        val wordless = comment(text(null))
        assertThat(wordless.removed).isNull()
        assertThat(wordless.name).startsWith("A comment")
    }

    @Test
    fun `a deleted person reads the deleted mark and hands on no picture`() = runTest {
        val gone = person(text(null, "REDACTED"), media(PICTURE, "NORMAL"))
        assertThat(gone.src).isNull()
        assertThat(gone.removed).isEqualTo(KEPT_DELETED_ACCOUNT)
        val standing = person(text("Mira"), media(PICTURE, "NORMAL"))
        assertThat(standing.src).isEqualTo(PICTURE)
        assertThat(standing.removed).isNull()
    }
}
