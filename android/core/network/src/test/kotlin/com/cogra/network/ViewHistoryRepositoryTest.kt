// The seen-list write against a MockWebServer through the real generated
// Apollo client: the ids travel in seen order, and every answer but `ok`
// reads as something the tracker keeps queued.

package com.cogra.network

import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.has
import com.cogra.domain.history.SeenEntry
import com.cogra.domain.history.SeenPage
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.network.repo.ViewHistoryRepositoryImpl
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import java.time.Instant

class ViewHistoryRepositoryTest {

    private val tokenStore = FakeTokenStore()

    @get:Rule
    val api = GraphQlServerRule(tokenStore)

    private fun repo() = ViewHistoryRepositoryImpl(api.client, api.guard())

    @Test
    fun aBatchTravelsInTheOrderItWasSeen() = runTest {
        api.enqueue("""{"data":{"markSeen":{"__typename":"MarkSeenPayload","ok":true,"userErrors":[]}}}""")

        val outcome = repo().markSeen(listOf("c3", "p1", "p2"))

        assertThat(outcome).isEqualTo(Outcome.Success(Unit))
        val body = api.server.takeRequest().body.readUtf8()
        assertThat(body).contains("\"nodes\":[\"c3\",\"p1\",\"p2\"]")
    }

    @Test
    fun aTrippedRateLimitIsARateLimitedRefusal() = runTest {
        api.enqueue(
            """{"data":null,"errors":[{"message":"too many requests",
               "extensions":{"code":"RATE_LIMITED"}}]}""",
        )

        val outcome = repo().markSeen(listOf("p1"))

        assertThat(outcome).isInstanceOf(Outcome.Refused::class.java)
        assertThat((outcome as Outcome.Refused).has(ErrorCode.RATE_LIMITED)).isTrue()
    }

    @Test
    fun anOverLongBatchIsABadInputRefusal() = runTest {
        api.enqueue(
            """{"data":{"markSeen":{"__typename":"MarkSeenPayload","ok":null,"userErrors":[
               {"__typename":"UserError","code":"BAD_INPUT","message":"at most 100","field":["nodes"]}]}}}""",
        )

        val outcome = repo().markSeen(listOf("p1"))

        assertThat(outcome).isInstanceOf(Outcome.Refused::class.java)
        assertThat((outcome as Outcome.Refused).has(ErrorCode.BAD_INPUT)).isTrue()
    }

    // THE SEEN RECORD'S SYNC READ (PR-52): ids and first seenings of every
    // kind History serves, with whose list it is.

    @Test
    fun aSeenPageCarriesTheReaderTheIdsAndTheCursor() = runTest {
        api.enqueue(
            """{"data":{"me":{"__typename":"User","id":"u1","viewHistory":{"__typename":"ViewHistoryConnection",
               "edges":[
                 {"__typename":"ViewHistoryEdge","firstSeenAt":"2026-10-13T09:00:00+00:00",
                  "node":{"__typename":"Post","id":"p1"}},
                 {"__typename":"ViewHistoryEdge","firstSeenAt":"2026-10-13T08:00:00+00:00",
                  "node":{"__typename":"Hashtag","id":"t1"}}],
               "pageInfo":{"__typename":"PageInfo","hasNextPage":true,"endCursor":"c2"}}}}}""",
        )

        val page = (repo().seenPage(100, after = "c1") as Outcome.Success).value

        assertThat(page).isEqualTo(
            SeenPage(
                reader = "u1",
                entries = listOf(
                    SeenEntry("p1", Instant.parse("2026-10-13T09:00:00Z")),
                    SeenEntry("t1", Instant.parse("2026-10-13T08:00:00Z")),
                ),
                endCursor = "c2",
                hasNextPage = true,
            ),
        )
        val body = api.server.takeRequest().body.readUtf8()
        assertThat(body).contains("\"first\":100")
        assertThat(body).contains("\"after\":\"c1\"")
    }

    @Test
    fun aSeenPageWithNoReaderIsNull() = runTest {
        api.enqueue("""{"data":{"me":null}}""")

        assertThat(repo().seenPage(100, after = null)).isEqualTo(Outcome.Success(null))
    }
}
