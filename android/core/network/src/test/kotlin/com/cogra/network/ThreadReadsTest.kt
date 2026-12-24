// The two reads a hide leaves the open thread with (ReplyEntry.md:63, :67): one
// comment by id, as its thread wears it, and the comment counts of the cards on
// screen, against a MockWebServer through the real generated Apollo client.

package com.cogra.network

import com.cogra.domain.Outcome
import com.cogra.domain.repo.ContentRepository
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.network.repo.ContentRepositoryImpl
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertThrows
import org.junit.Rule
import org.junit.Test

class ThreadReadsTest {

    private val tokenStore = FakeTokenStore()

    @get:Rule
    val api = GraphQlServerRule(tokenStore)

    private fun repo() = ContentRepositoryImpl(api.client, api.guard())

    private fun comment(target: String) = """{"data":{"comment":
        {"__typename":"Comment","id":"c1",
         "content":{"__typename":"ModeratedText","value":"hi","status":"NORMAL"},
         "attachments":[],"attachmentsStatus":"NORMAL","author":null,
         "createdAt":"2026-08-12T10:05:00+00:00","updatedAt":"2026-08-12T10:05:00+00:00",
         "landing":{"__typename":"Landing","state":"LANDED","epoch":4},"moderationStatus":"NORMAL",
         "removal":null,"genesisRecordId":"rec:c1",
         "sensitiveSelfMark":false,"sensitiveReason":null,
         "license":{"__typename":"License","attribution":1.0,"provenance":0.0},
         "topics":[],"referenceCount":0,
         "replies":{"__typename":"CommentConnection","totalCount":2},
         "target":$target,
         "post":{"__typename":"Post","id":"p1"}}}}"""

    @Test
    fun aReplyComesWithItsCountItsParentAndItsPost() = runTest {
        api.enqueue(comment("""{"__typename":"Comment","id":"c0"}"""))
        val read = checkNotNull((repo().threadComment("c1") as Outcome.Success).value)
        assertThat(read.comment.id).isEqualTo("c1")
        assertThat(read.comment.replyCount).isEqualTo(2)
        assertThat(read.parentId).isEqualTo("c0")
        assertThat(read.postId).isEqualTo("p1")
    }

    @Test
    fun aCommentOnThePostHasNoParent() = runTest {
        api.enqueue(comment("""{"__typename":"Post"}"""))
        assertThat((repo().threadComment("c1") as Outcome.Success).value?.parentId).isNull()
    }

    @Test
    fun anUnknownCommentIsNull() = runTest {
        api.enqueue("""{"data":{"comment":null}}""")
        assertThat((repo().threadComment("c1") as Outcome.Success).value).isNull()
    }

    /** Posts and comments in one read; an id the server serves nothing for is left out. */
    @Test
    fun theCountsComeByIdForPostsAndComments() = runTest {
        api.enqueue(
            """{"data":{"feed":{"__typename":"FeedConnection","edges":[
                {"__typename":"FeedEdge","node":{"__typename":"Post","id":"p1",
                  "comments":{"__typename":"CommentConnection","totalCount":5}}},
                {"__typename":"FeedEdge","node":{"__typename":"Comment","id":"c1",
                  "replies":{"__typename":"CommentConnection","totalCount":2}}}]}}}""",
        )
        val counts = (repo().threadCounts(listOf("p1", "c1", "gone")) as Outcome.Success).value
        assertThat(counts).containsExactly("p1", 5, "c1", 2)
        assertThat(api.server.takeRequest().body.readUtf8()).contains("\"ids\":[\"p1\",\"c1\",\"gone\"]")
    }

    /** Nothing to count asks nothing; more than one page's worth is the caller's to split. */
    @Test
    fun theCountsReadKeepsToOnePage() = runTest {
        assertThat((repo().threadCounts(emptyList()) as Outcome.Success).value).isEmpty()
        assertThat(api.server.requestCount).isEqualTo(0)
        val tooMany = List(ContentRepository.MAX_THREAD_COUNTS + 1) { "p$it" }
        assertThrows(IllegalArgumentException::class.java) {
            kotlinx.coroutines.runBlocking { repo().threadCounts(tooMany) }
        }
    }
}
