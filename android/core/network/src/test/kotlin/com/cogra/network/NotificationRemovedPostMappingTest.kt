// A REMOVED POST'S AUTHOR, AS A NOTIFICATION READS IT (Notifications.md:15,
// :23): the pointer to a removed post that carries a mention or a citation
// names its author's handle, or a deleted account once the account is gone —
// which the wire tells by the author's display name standing REDACTED.

package com.cogra.network

import com.apollographql.apollo.ApolloClient
import com.cogra.domain.Outcome
import com.cogra.domain.RemovalAgent
import com.cogra.domain.identity.EndLocalSession
import com.cogra.domain.notifications.NotificationSubject
import com.cogra.domain.saved.SavedNode
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.network.auth.AuthGuard
import com.cogra.network.auth.SessionRefresher
import com.cogra.network.repo.NotificationsRepositoryImpl
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Before
import org.junit.Test
import javax.inject.Provider

class NotificationRemovedPostMappingTest {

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

    private fun repo(): NotificationsRepositoryImpl {
        val guard = AuthGuard(
            tokenStore,
            SessionRefresher(tokenStore, EndLocalSession(FakeLockCustodyStore(), tokenStore), Provider { client }),
        )
        return NotificationsRepositoryImpl(client, guard)
    }

    private val redacted = """{"__typename":"ModeratedText","value":null,"status":"REDACTED"}"""

    /** A citation row whose subject is a removed post by [author] (a JSON object, or `null`). */
    private fun citation(id: String, author: String) = """
        {"__typename":"NotificationEdge","cursor":"$id","node":{"__typename":"Notification",
         "id":"$id","kind":"CITATION","createdAt":"2026-12-03T10:00:00Z","readAt":null,
         "actor":{"__typename":"User","id":"a1","handle":"ada",
           "displayName":{"__typename":"ModeratedText","value":"Ada","status":"NORMAL"},"avatar":null},
         "subject":{"__typename":"Post","id":"p-$id","title":$redacted,"description":$redacted,
           "content":$redacted,"attachments":[],"moderationStatus":"NORMAL","sensitiveReason":null,
           "author":$author},
         "context":null,"record":null,"application":null}}
    """.trimIndent()

    private fun author(status: String) =
        """{"__typename":"User","id":"u3","handle":"mira",
           "displayName":{"__typename":"ModeratedText","status":"$status"}}"""

    @Test
    fun `a removed post's author reads deleted only when the account is gone`() = runTest {
        val edges = listOf(
            citation("n1", author("NORMAL")),
            citation("n2", author("REDACTED")),
            citation("n3", "null"),
        )
        val body = """{"data":{"me":{"__typename":"User","id":"me","notifications":{
           "__typename":"NotificationConnection","edges":[${edges.joinToString(",")}],
           "pageInfo":{"__typename":"PageInfo","hasNextPage":false,"endCursor":null}}}}}"""
        server.enqueue(MockResponse().setBody(body).addHeader("Content-Type", "application/json"))

        val page = checkNotNull((repo().page(null) as Outcome.Success).value)
        val posts = page.notifications.map { (it.subject as NotificationSubject.Content).node as SavedNode.Post }

        assertThat(posts.map { it.authorHandle to it.authorDeleted })
            .containsExactly("mira" to false, "mira" to true, null to false)
            .inOrder()
    }

    /** A mention row whose subject is a comment with [removal] (a JSON object, or `null`) by [author]. */
    private fun commentMention(id: String, removal: String, author: String) = """
        {"__typename":"NotificationEdge","cursor":"$id","node":{"__typename":"Notification",
         "id":"$id","kind":"MENTION","createdAt":"2026-12-03T10:00:00Z","readAt":null,
         "actor":{"__typename":"User","id":"a1","handle":"ada",
           "displayName":{"__typename":"ModeratedText","value":"Ada","status":"NORMAL"},"avatar":null},
         "subject":{"__typename":"Comment","id":"c-$id","content":$redacted,"attachments":[],
           "moderationStatus":"NORMAL","sensitiveReason":null,"removal":$removal,
           "author":$author,"post":null},
         "context":null,"record":null,"application":null}}
    """.trimIndent()

    private fun commentAuthor(status: String) =
        """{"__typename":"User","id":"u4","handle":"tobias",
           "displayName":{"__typename":"ModeratedText","value":null,"status":"$status"}}"""

    private fun removal(by: String) = """{"__typename":"Removal","at":"2026-12-02T09:00:00Z","by":"$by"}"""

    /** Notifications.md:21, :29: a comment's remover and its author's deletion ride the wire to the row. */
    @Test
    fun `a removed comment's remover and deleted author reach the row`() = runTest {
        val edges = listOf(
            commentMention("n1", removal("MODERATION"), commentAuthor("NORMAL")),
            commentMention("n2", removal("AUTHOR"), commentAuthor("REDACTED")),
            commentMention("n3", "null", "null"),
        )
        val body = """{"data":{"me":{"__typename":"User","id":"me","notifications":{
           "__typename":"NotificationConnection","edges":[${edges.joinToString(",")}],
           "pageInfo":{"__typename":"PageInfo","hasNextPage":false,"endCursor":null}}}}}"""
        server.enqueue(MockResponse().setBody(body).addHeader("Content-Type", "application/json"))

        val page = checkNotNull((repo().page(null) as Outcome.Success).value)
        val comments = page.notifications.map { (it.subject as NotificationSubject.Content).node as SavedNode.Comment }

        assertThat(comments.map { Triple(it.authorHandle, it.authorDeleted, it.removedBy) })
            .containsExactly(
                Triple("tobias", false, RemovalAgent.MODERATION),
                Triple("tobias", true, RemovalAgent.AUTHOR),
                Triple(null, false, null),
            )
            .inOrder()
    }
}
