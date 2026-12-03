// A standing citation whose target was removed (RefsSheet.md:11,
// EditCompose.md:55, RefPairEdit.md:21): the target's `removal` is read, and
// its words never travel past the mapping — against a MockWebServer through
// the real generated Apollo client.

package com.cogra.network

import com.apollographql.apollo.ApolloClient
import com.cogra.domain.Outcome
import com.cogra.domain.ReferenceTargetView
import com.cogra.domain.identity.EndLocalSession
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
import org.junit.Before
import org.junit.Test
import javax.inject.Provider

class RemovedCitationTargetMappingTest {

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

    private fun repo() = ContentRepositoryImpl(
        client,
        AuthGuard(
            tokenStore,
            SessionRefresher(tokenStore, EndLocalSession(FakeLockCustodyStore(), tokenStore), Provider { client }),
        ),
    )

    private val author = """{"__typename":"User","id":"u1","handle":"ada",
        "displayName":{"__typename":"ModeratedText","value":"Ada"}}"""

    private fun removal(by: String?) = by?.let { """{"__typename":"Removal","by":"$it"}""" } ?: "null"

    private fun claim(targetId: String, target: String) =
        """{"__typename":"ReferenceClaim","target":$target,
            "targetId":"$targetId","relevance":0.5,"support":0.5,"withdrawalCost":1,
            "rawRelevance":0.5,"rawSupport":0.5,"pending":false}"""

    private fun citedPost(id: String, by: String?) =
        """{"__typename":"Post","id":"$id",
            "title":{"__typename":"ModeratedText","value":"Salt maps","status":"NORMAL"},
            "content":{"__typename":"ModeratedText","value":"The coast road","status":"NORMAL"},
            "author":$author,"removal":${removal(by)}}"""

    private fun citedComment(id: String, by: String?) =
        """{"__typename":"Comment","id":"$id",
            "content":{"__typename":"ModeratedText","value":"The wax-stick ones","status":"NORMAL"},
            "author":$author,"removal":${removal(by)},
            "target":{"__typename":"Post","id":"p9"}}"""

    private fun detail(references: String) = """
        {"data":{"post":{"__typename":"Post","id":"p1",
         "title":{"__typename":"ModeratedText","value":"Hello","status":"NORMAL"},
         "description":{"__typename":"ModeratedText","value":null,"status":"NORMAL"},
         "content":{"__typename":"ModeratedText","value":"body","status":"NORMAL"},
         "attachments":[],"attachmentsStatus":"NORMAL","author":null,
         "createdAt":"2026-08-12T10:00:00+00:00","updatedAt":"2026-08-12T10:00:00+00:00",
         "landing":{"__typename":"Landing","state":"LANDED","epoch":4},"moderationStatus":"NORMAL",
         "removal":null,"genesisRecordId":"rec:p1",
         "license":{"__typename":"License","attribution":0.0,"provenance":0.0},
         "topics":[],"references":$references,"referenceCount":3,
         "comments":{"__typename":"CommentConnection","totalCount":0,"edges":[],
           "pageInfo":{"__typename":"PageInfo","hasNextPage":false,"endCursor":null}}}}}
    """.trimIndent()

    private suspend fun targets(references: String): List<ReferenceTargetView.Content> {
        server.enqueue(MockResponse().setBody(detail(references)).addHeader("Content-Type", "application/json"))
        val read = checkNotNull((repo().post("p1", 20, null) as Outcome.Success).value)
        return checkNotNull(read.post.references).map { it.target as ReferenceTargetView.Content }
    }

    @Test
    fun aRemovedTargetIsMarkedRemovedAndCarriesNoneOfItsWords() = runTest {
        val (post, comment) = targets(
            "[${claim("l1-p", citedPost("p2", "AUTHOR"))},${claim("l1-c", citedComment("c2", "ACCOUNT"))}]",
        )

        assertThat(post.removed).isTrue()
        assertThat(post.title).isNull()
        assertThat(post.snippet).isNull()
        // The citation stays addressable: its id is what a withdrawal names.
        assertThat(post.id).isEqualTo("p2")
        assertThat(comment.removed).isTrue()
        assertThat(comment.snippet).isNull()
        assertThat(comment.id).isEqualTo("c2")
    }

    @Test
    fun aLiveTargetKeepsItsWords() = runTest {
        val (post) = targets("[${claim("l1-p", citedPost("p2", null))}]")

        assertThat(post.removed).isFalse()
        assertThat(post.title).isEqualTo("Salt maps")
        assertThat(post.snippet).isEqualTo("The coast road")
    }
}
