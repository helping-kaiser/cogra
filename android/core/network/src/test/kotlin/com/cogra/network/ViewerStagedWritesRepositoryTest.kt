// The viewer's staged writes against a MockWebServer through the real
// generated Apollo client: read page by page to the end, every state kept,
// and a set not read whole is never answered as a part.

package com.cogra.network

import com.apollographql.apollo.ApolloClient
import com.cogra.domain.Outcome
import com.cogra.domain.WriteState
import com.cogra.domain.identity.EndLocalSession
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.network.auth.AuthGuard
import com.cogra.network.auth.SessionRefresher
import com.cogra.network.repo.VIEWER_WRITES_MAX_PAGES
import com.cogra.network.repo.ViewerStagedWritesRepositoryImpl
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Before
import org.junit.Test
import javax.inject.Provider

class ViewerStagedWritesRepositoryTest {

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

    private fun repo() = ViewerStagedWritesRepositoryImpl(
        client,
        AuthGuard(
            tokenStore,
            SessionRefresher(tokenStore, EndLocalSession(FakeLockCustodyStore(), tokenStore), Provider { client }),
        ),
    )

    private fun enqueue(json: String) {
        server.enqueue(MockResponse().setBody(json).addHeader("Content-Type", "application/json"))
    }

    private fun write(id: String, state: String) =
        """{"__typename":"StagedWriteEdge","node":{"__typename":"StagedWrite","carried":false,"id":"$id",
        "state":"$state","family":"OPINION","canonicalProposal":"AQID","verifiedAct":null,"record":null}}"""

    private fun page(writes: List<String>, next: String?) = """{"data":{"me":{"__typename":"User","id":"u1",
        "stagedWrites":{"__typename":"StagedWriteConnection","edges":[${writes.joinToString(",")}],
        "pageInfo":{"__typename":"PageInfo","hasNextPage":${next != null},"endCursor":${next?.let { "\"$it\"" }}}}}}}"""

    @Test
    fun theViewersWritesAreReadPageByPageToTheEndInEveryState() = runTest {
        enqueue(page(listOf(write("w3", "LANDED"), write("w2", "EXPIRED")), next = "c1"))
        enqueue(page(listOf(write("w1", "AWAITING_APPROVAL")), next = null))
        val outcome = repo().viewerStagedWrites() as Outcome.Success
        assertThat(outcome.value.map { it.id }).containsExactly("w3", "w2", "w1").inOrder()
        assertThat(outcome.value.map { it.state })
            .containsExactly(WriteState.LANDED, WriteState.EXPIRED, WriteState.AWAITING_APPROVAL).inOrder()
        server.takeRequest()
        assertThat(server.takeRequest().body.readUtf8()).contains("\"after\":\"c1\"")
    }

    @Test
    fun aSetLongerThanTheReadTakesIsNoAnswerNeverAPart() = runTest {
        repeat(VIEWER_WRITES_MAX_PAGES) { enqueue(page(listOf(write("w$it", "SEALING")), next = "c$it")) }
        assertThat(repo().viewerStagedWrites()).isInstanceOf(Outcome.Failed::class.java)
    }

    @Test
    fun aPageThatDoesNotArriveIsNoAnswerNeverAPart() = runTest {
        enqueue(page(listOf(write("w2", "SEALING")), next = "c1"))
        server.enqueue(MockResponse().setResponseCode(500))
        assertThat(repo().viewerStagedWrites()).isInstanceOf(Outcome.Failed::class.java)
    }

    @Test
    fun noViewerIsARefusalNeverAnEmptySet() = runTest {
        enqueue("""{"data":{"me":null}}""")
        assertThat(repo().viewerStagedWrites()).isInstanceOf(Outcome.Refused::class.java)
    }
}
