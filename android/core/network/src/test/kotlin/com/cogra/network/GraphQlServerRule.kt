package com.cogra.network

import com.apollographql.apollo.ApolloClient
import com.cogra.domain.identity.EndLocalSession
import com.cogra.domain.store.TokenStore
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.network.auth.AuthGuard
import com.cogra.network.auth.SessionRefresher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.rules.ExternalResource
import javax.inject.Provider

/**
 * A GraphQL server for one test and the plain generated client that talks to
 * it. A test that needs its own interceptors on the client builds both itself.
 *
 * [tokens] is the session the repositories under test read; the test keeps it,
 * so that it can sign an account in or out.
 */
class GraphQlServerRule(private val tokens: TokenStore) : ExternalResource() {

    val server = MockWebServer()
    lateinit var client: ApolloClient
        private set

    override fun before() {
        server.start()
        client = ApolloClient.Builder().serverUrl(server.url("/graphql").toString()).build()
    }

    override fun after() {
        client.close()
        server.shutdown()
    }

    /** The next answer the server gives. */
    fun enqueue(json: String) {
        server.enqueue(MockResponse().setBody(json).addHeader("Content-Type", "application/json"))
    }

    /** The guard a repository takes, over [tokens] and this [client]. */
    fun guard() = AuthGuard(
        tokens,
        SessionRefresher(tokens, EndLocalSession(FakeLockCustodyStore(), tokens), Provider { client }),
    )
}
