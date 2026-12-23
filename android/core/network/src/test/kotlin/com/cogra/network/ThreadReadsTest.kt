// The two reads a hide leaves the open thread with (ReplyEntry.md:63, :67): one
// comment by id, as its thread wears it, and the comment counts of the cards on
// screen, against a MockWebServer through the real generated Apollo client.

package com.cogra.network

import com.apollographql.apollo.ApolloClient
import com.cogra.domain.Outcome
import com.cogra.domain.identity.EndLocalSession
import com.cogra.domain.repo.ContentRepository
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.network.auth.AuthGuard
import com.cogra.network.auth.SessionRefresher
import com.cogra.network.repo.ContentRepositoryImpl
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Assert.assertThrows
import org.junit.Before
import org.junit.Test
import javax.inject.Provider

class ThreadReadsTest {

    private lateinit var server: MockWebServer
    private lateinit var client: ApolloClient
    private val tokenStore = FakeTokenStore()

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        client = ApolloClient.Builder().serverUrl(server.url("/graphql").toString()).build()
    }

    @After
    fun tearDown() {
        client.close()
        server.shutdown()
    }

    private fun enqueue(json: String) {
        server.enqueue(MockResponse().setBody(json).addHeader("Content-Type", "application/json"))
    }

    private fun repo() = ContentRepositoryImpl(
        client,
        AuthGuard(
            tokenStore,
            SessionRefresher(tokenStore, EndLocalSession(FakeLockCustodyStore(), tokenStore), Provider { client }),
        ),
    )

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
        enqueue(comment("""{"__typename":"Comment","id":"c0"}"""))
        val read = checkNotNull((repo().threadComment("c1") as Outcome.Success).value)
        assertThat(read.comment.id).isEqualTo("c1")
        assertThat(read.comment.replyCount).isEqualTo(2)
        assertThat(read.parentId).isEqualTo("c0")
        assertThat(read.postId).isEqualTo("p1")
    }

    @Test
    fun aCommentOnThePostHasNoParent() = runTest {
        enqueue(comment("""{"__typename":"Post"}"""))
        assertThat((repo().threadComment("c1") as Outcome.Success).value?.parentId).isNull()
    }

    @Test
    fun anUnknownCommentIsNull() = runTest {
        enqueue("""{"data":{"comment":null}}""")
        assertThat((repo().threadComment("c1") as Outcome.Success).value).isNull()
    }

    /** Posts and comments in one read; an id the server serves nothing for is left out. */
    @Test
    fun theCountsComeByIdForPostsAndComments() = runTest {
        enqueue(
            """{"data":{"feed":{"__typename":"FeedConnection","edges":[
                {"__typename":"FeedEdge","node":{"__typename":"Post","id":"p1",
                  "comments":{"__typename":"CommentConnection","totalCount":5}}},
                {"__typename":"FeedEdge","node":{"__typename":"Comment","id":"c1",
                  "replies":{"__typename":"CommentConnection","totalCount":2}}}]}}}""",
        )
        val counts = (repo().threadCounts(listOf("p1", "c1", "gone")) as Outcome.Success).value
        assertThat(counts).containsExactly("p1", 5, "c1", 2)
        assertThat(server.takeRequest().body.readUtf8()).contains("\"ids\":[\"p1\",\"c1\",\"gone\"]")
    }

    /** Nothing to count asks nothing; more than one page's worth is the caller's to split. */
    @Test
    fun theCountsReadKeepsToOnePage() = runTest {
        assertThat((repo().threadCounts(emptyList()) as Outcome.Success).value).isEmpty()
        assertThat(server.requestCount).isEqualTo(0)
        val tooMany = List(ContentRepository.MAX_THREAD_COUNTS + 1) { "p$it" }
        assertThrows(IllegalArgumentException::class.java) {
            kotlinx.coroutines.runBlocking { repo().threadCounts(tooMany) }
        }
    }
}
