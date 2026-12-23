// The Saved list's read against a MockWebServer through the real generated
// Apollo client: the reader's search rides to the server as `bookmarks`'
// own `query` (the one search law runs there), with the cursor it pages
// on, and an unnarrowed read sends no query at all.

package com.cogra.network

import com.cogra.domain.Outcome
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.network.repo.SavedRepositoryImpl
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import org.junit.Rule
import org.junit.Test

class SavedRepositoryTest {

    private val tokenStore = FakeTokenStore()

    @get:Rule
    val api = GraphQlServerRule(tokenStore)

    private fun repo() = SavedRepositoryImpl(api.client, api.guard())

    private fun enqueueEmptyPage(morePeople: Boolean = false) {
        api.server.enqueue(
            MockResponse()
                .setBody(
                    """{"data":{"me":{"__typename":"User","id":"u1","bookmarks":{"__typename":"BookmarkConnection",
                    "edges":[],"pageInfo":{"__typename":"PageInfo","hasNextPage":false,"endCursor":null},
                    "hasMorePeople":$morePeople}}}}""",
                )
                .addHeader("Content-Type", "application/json"),
        )
    }

    /**
     * The variables object the last request carried, as JSON text — flat, so
     * it ends at its first brace. (The body's own `query` key is the document.)
     */
    private fun sentVariables(): String =
        api.server.takeRequest().body.readUtf8()
            .substringAfter("\"variables\":", missingDelimiterValue = "{}")
            .substringBefore("}")

    @Test
    fun aSearchRidesToTheServerWithTheCursorItPagesOn() = runTest {
        enqueueEmptyPage()
        val outcome = repo().savedPage(query = "@ada long", after = "k1")
        assertThat((outcome as Outcome.Success).value?.entries).isEmpty()
        val variables = sentVariables()
        assertThat(variables).contains("\"query\":\"@ada long\"")
        assertThat(variables).contains("\"after\":\"k1\"")
    }

    @Test
    fun anUnnarrowedReadSendsNoQuery() = runTest {
        enqueueEmptyPage()
        repo().savedPage(query = null, after = null)
        val variables = sentVariables()
        assertThat(variables).doesNotContain("\"query\"")
        assertThat(variables).doesNotContain("\"after\"")
        assertThat(variables).doesNotContain("\"kinds\"")
    }

    // SavedSearch.md:7: the server's flag is the door; read as served.
    @Test
    fun theServersPeopleFlagIsRead() = runTest {
        enqueueEmptyPage(morePeople = true)
        val outcome = repo().savedPage(query = "@m", after = null)
        assertThat((outcome as Outcome.Success).value?.hasMorePeople).isTrue()
        assertThat(sentVariables()).doesNotContain("\"kinds\"")
    }

    // SavedSearch.md:17: See all profiles asks the same query over the people alone.
    @Test
    fun thePeopleAloneAskTheQueryWithKindsUser() = runTest {
        enqueueEmptyPage()
        repo().savedPage(query = "@m", after = null, peopleAlone = true)
        val variables = api.server.takeRequest().body.readUtf8().substringAfter("\"variables\":")
        assertThat(variables).contains("\"query\":\"@m\"")
        assertThat(variables).contains("\"kinds\":[\"USER\"]")
    }
}
