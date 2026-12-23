// The refresh machinery (auth.md "Refresh token"; android/CLAUDE.md
// "Auth / tokens"): single-flight rotation, replay-once on
// UNAUTHENTICATED, and the reuse-detected sign-out.

package com.cogra.network.auth

import com.apollographql.apollo.ApolloClient
import com.apollographql.apollo.api.http.HttpRequest
import com.apollographql.apollo.api.http.HttpResponse
import com.apollographql.apollo.network.http.HttpInterceptor
import com.apollographql.apollo.network.http.HttpInterceptorChain
import com.cogra.domain.AuthTokens
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.identity.EndLocalSession
import com.cogra.domain.store.HeldLock
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.network.repo.SessionRepositoryImpl
import com.google.common.truth.Truth.assertThat
import java.io.IOException
import javax.inject.Provider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Before
import org.junit.Test

class RefreshTest {

    private lateinit var server: MockWebServer
    private lateinit var client: ApolloClient
    private val tokenStore = FakeTokenStore()
    private val custody = FakeLockCustodyStore()

    /** The retry window's clock; a suite case moves it by hand. */
    private var now = 0L

    /** How many of the next answers the network loses after the server sent them. */
    private var drops = 0

    /** Runs once per request, after the server answered and before the device reads it. */
    private var onAnswered: suspend (send: Int) -> Unit = {}
    private var sends = 0

    /**
     * A lost answer as the device meets it: the request reaches the server,
     * which acts on it, and the connection dies before the answer is read.
     * Apollo turns the thrown `IOException` into its own `ApolloNetworkException`.
     */
    private val network = object : HttpInterceptor {
        override suspend fun intercept(request: HttpRequest, chain: HttpInterceptorChain): HttpResponse {
            val response = chain.proceed(request)
            sends += 1
            onAnswered(sends)
            if (drops == 0) return response
            drops -= 1
            response.body?.close()
            throw IOException("connection reset before the answer was read")
        }
    }

    private fun refresher(clock: ElapsedClock = ElapsedClock { now }) =
        SessionRefresher(tokenStore, EndLocalSession(custody, tokenStore), Provider { client }, clock)

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        client = ApolloClient.Builder()
            .serverUrl(server.url("/graphql").toString())
            .addHttpInterceptor(network)
            // The suite's tokens are opaque, so the readiness gate reads
            // no expiry off them and leaves the refresh-on-refusal path
            // exactly as it was — which is what these cases are about.
            .addHttpInterceptor(BearerInterceptor(SessionGate(tokenStore, Provider { refresher() })))
            .build()
    }

    @After
    fun tearDown() {
        client.close()
        server.shutdown()
    }

    private fun enqueue(json: String) {
        server.enqueue(MockResponse().setBody(json).addHeader("Content-Type", "application/json"))
    }

    private fun refreshSuccess(access: String, refresh: String) =
        """{"data":{"refreshSession":{"__typename":"RefreshPayload",
           "auth":{"__typename":"AuthSession","accessToken":"$access","refreshToken":"$refresh",
           "user":{"__typename":"User","id":"u1"}},
           "userErrors":[]}}}"""

    /**
     * The real wire shape for a guarded mutation with a bad access
     * token: a GraphQL errors-array entry with `extensions.code`, null
     * data — never a payload userError (api-spec.md "Errors are
     * tiered"; crates/api extend_with).
     */
    private fun unauthenticated() =
        """{"data":null,"errors":[{"message":"authentication required",
           "extensions":{"code":"UNAUTHENTICATED"}}]}"""

    @Test
    fun anExpiredAccessTokenRefreshesAndReplaysOnce() = runTest {
        tokenStore.save(AuthTokens("stale-access", "refresh-1", "u1"))
        val sessions = SessionRepositoryImpl(
            client,
            AuthGuard(tokenStore, refresher()),
        )
        enqueue(unauthenticated())
        enqueue(refreshSuccess("access-2", "refresh-2"))
        enqueue(
            """{"data":{"revokeOtherSessions":{"__typename":"RevokeSessionsPayload",
               "revokedCount":3,"userErrors":[]}}}""",
        )

        val outcome = sessions.revokeOtherSessions()
        assertThat((outcome as Outcome.Success).value).isEqualTo(3)
        assertThat(server.requestCount).isEqualTo(3)
        // The rotated pair replaced the stored one.
        assertThat(tokenStore.current()).isEqualTo(AuthTokens("access-2", "refresh-2", "u1"))
        // The replay carried the fresh access token.
        server.takeRequest()
        server.takeRequest()
        val replay = server.takeRequest()
        assertThat(replay.getHeader("Authorization")).isEqualTo("Bearer access-2")
    }

    @Test
    fun aStillUnauthenticatedReplayGivesUp() = runTest {
        tokenStore.save(AuthTokens("stale", "refresh-1", "u1"))
        val sessions = SessionRepositoryImpl(
            client,
            AuthGuard(tokenStore, refresher()),
        )
        enqueue(unauthenticated())
        enqueue(refreshSuccess("access-2", "refresh-2"))
        enqueue(unauthenticated())

        val outcome = sessions.revokeOtherSessions()
        assertThat(outcome).isInstanceOf(Outcome.Refused::class.java)
        assertThat((outcome as Outcome.Refused).errors.single().code)
            .isEqualTo(ErrorCode.UNAUTHENTICATED)
        // Exactly one refresh and one replay — never a loop.
        assertThat(server.requestCount).isEqualTo(3)
    }

    @Test
    fun reuseDetectionSignsTheDeviceOut() = runTest {
        tokenStore.save(AuthTokens("access", "stolen-refresh", "u1"))
        custody.custodyOf("u1")["key-seed"] = byteArrayOf(1, 2, 3)
        val refresher = refresher()
        enqueue(
            """{"data":{"refreshSession":{"__typename":"RefreshPayload","auth":null,
               "userErrors":[{"__typename":"UserError","message":"reuse detected",
               "code":"REFRESH_TOKEN_INVALID","field":null}]}}}""",
        )
        assertThat(refresher.refresh("access")).isFalse()
        assertThat(tokenStore.current()).isNull()
        // Not opted out: the identity material stays as it was.
        assertThat(custody.custodyOf("u1")).containsKey("key-seed")
        assertThat(custody.locked).isEmpty()
    }

    @Test
    fun `remote_session_end_never_purges_and_never_asks`() = runTest {
        // The refresh-failure token clear honors "don't remember me" by
        // LOCKING the account's custody (sign-out-custody §3.6), never by
        // purging an only copy.
        tokenStore.save(AuthTokens("access", "stolen-refresh", "u1"))
        custody.custodyOf("u1")["key-seed"] = byteArrayOf(1, 2, 3)
        custody.forget += "u1"
        custody.holdLock("u1", HeldLock("lock-1", ByteArray(32) { 1 }))
        val refresher = refresher()
        enqueue(
            """{"data":{"refreshSession":{"__typename":"RefreshPayload","auth":null,
               "userErrors":[{"__typename":"UserError","message":"reuse detected",
               "code":"REFRESH_TOKEN_INVALID","field":null}]}}}""",
        )
        assertThat(refresher.refresh("access")).isFalse()
        assertThat(tokenStore.current()).isNull()
        assertThat(custody.custodyOf("u1")).isEmpty()
        assertThat(custody.locked.getValue("u1").second).containsKey("key-seed")
    }

    /**
     * The one other caller of the local end: an invalid refresh token never
     * removes what an applicant's own deletion does, with a lock or without one.
     */
    @Test
    fun `an_invalid_refresh_removes_nothing_of_a_dont_remember_account`() = runTest {
        for (account in listOf("locked", "unlocked")) {
            tokenStore.save(AuthTokens("access", "refresh-1", account))
            custody.custodyOf(account)["key-seed"] = byteArrayOf(1, 2, 3)
            custody.forget += account
            if (account == "locked") custody.holdLock(account, HeldLock("lock-1", ByteArray(32) { 1 }))
            enqueue(reuseDetected)
            assertThat(refresher().refresh("access")).isFalse()
            assertThat(tokenStore.current()).isNull()
        }
        assertThat(custody.locked.getValue("locked").second).containsKey("key-seed")
        assertThat(custody.lockId("locked")).isEqualTo("lock-1")
        assertThat(custody.custodyOf("unlocked")).containsKey("key-seed")
        assertThat(custody.forget).containsExactly("locked", "unlocked")
    }

    @Test
    fun concurrentCallersShareOneRefresh() = runTest {
        tokenStore.save(AuthTokens("stale", "refresh-1", "u1"))
        val refresher = refresher()
        enqueue(refreshSuccess("access-2", "refresh-2"))

        val results = listOf(
            async(Dispatchers.IO) { refresher.refresh("stale") },
            async(Dispatchers.IO) { refresher.refresh("stale") },
        ).awaitAll()

        assertThat(results).containsExactly(true, true)
        // The second caller found fresh tokens and never hit the server.
        assertThat(server.requestCount).isEqualTo(1)
        assertThat(tokenStore.current()).isEqualTo(AuthTokens("access-2", "refresh-2", "u1"))
    }

    @Test
    fun refreshingWhileSignedOutIsANoOp() = runTest {
        val refresher = refresher()
        assertThat(refresher.refresh(null)).isFalse()
        assertThat(server.requestCount).isEqualTo(0)
    }

    private val reuseDetected =
        """{"data":{"refreshSession":{"__typename":"RefreshPayload","auth":null,
           "userErrors":[{"__typename":"UserError","message":"reuse detected",
           "code":"REFRESH_TOKEN_INVALID","field":null}]}}}"""

    /** The refresh tokens the requests presented, in order. */
    private fun presented(): List<String> = List(server.requestCount) {
        val body = server.takeRequest().body.readUtf8()
        checkNotNull(Regex(""""refreshToken":"([^"]+)"""").find(body)) { "no refresh token in $body" }.groupValues[1]
    }

    @Test
    fun aLostAnswerIsRetriedWithTheSameTokenAndTheSuccessorStoredOnce() = runTest {
        tokenStore.save(AuthTokens("access", "refresh-1", "u1"))
        drops = 1
        // The server rotated on the first request; inside the grace it hands
        // the replay of the consumed token the same successor (auth.md
        // "Rotation grace").
        enqueue(refreshSuccess("access-2", "refresh-2"))
        enqueue(refreshSuccess("access-2", "refresh-2"))

        assertThat(refresher().refresh("access")).isTrue()
        assertThat(presented()).containsExactly("refresh-1", "refresh-1").inOrder()
        assertThat(tokenStore.current()).isEqualTo(AuthTokens("access-2", "refresh-2", "u1"))
    }

    @Test
    fun retriesBackOff250500And1000msAndStopAfterThree() = runTest {
        tokenStore.save(AuthTokens("access", "refresh-1", "u1"))
        drops = 4
        val startedAt = mutableListOf<Long>()
        val scheduler = testScheduler
        onAnswered = { startedAt += scheduler.currentTime }
        repeat(4) { enqueue(refreshSuccess("access-2", "refresh-2")) }

        assertThat(refresher().refresh("access")).isFalse()
        assertThat(startedAt).containsExactly(0L, 250L, 750L, 1_750L).inOrder()
        assertThat(presented()).containsExactly("refresh-1", "refresh-1", "refresh-1", "refresh-1")
        // The window spent: the token is kept, as nothing can tell a consumed
        // one from one whose request never arrived.
        assertThat(tokenStore.current()).isEqualTo(AuthTokens("access", "refresh-1", "u1"))
    }

    @Test
    fun aRetryStartsUpToHalfTheGraceAfterTheFirstAttemptAndNeverLater() = runTest {
        tokenStore.save(AuthTokens("access", "refresh-1", "u1"))
        drops = 3
        // The first attempt takes the whole half; the second runs past it.
        onAnswered = { send -> now = if (send == 1) 5_000L else 5_001L }
        repeat(3) { enqueue(refreshSuccess("access-2", "refresh-2")) }

        assertThat(refresher().refresh("access")).isFalse()
        assertThat(server.requestCount).isEqualTo(2)
        assertThat(tokenStore.current()).isEqualTo(AuthTokens("access", "refresh-1", "u1"))
    }

    @Test
    fun aDeviceAsleepThroughTheBackoffCountsTheSleepAndDoesNotRetry() = runTest {
        tokenStore.save(AuthTokens("access", "refresh-1", "u1"))
        drops = 1
        // The first read starts the window; the next comes after a doze.
        var reads = 0
        val dozing = ElapsedClock { if (reads++ == 0) 0L else 60_000L }
        repeat(2) { enqueue(refreshSuccess("access-2", "refresh-2")) }

        assertThat(refresher(dozing).refresh("access")).isFalse()
        assertThat(server.requestCount).isEqualTo(1)
        assertThat(tokenStore.current()).isEqualTo(AuthTokens("access", "refresh-1", "u1"))
    }

    @Test
    fun anAnsweredFailureOrRefusalIsNeverRetried() = runTest {
        val answers = listOf(
            // An HTTP status, a gateway's included: ApolloHttpException.
            MockResponse().setResponseCode(502),
            // A body that is not JSON: JsonEncodingException.
            MockResponse().setBody("not json").addHeader("Content-Type", "application/json"),
            // The errors array.
            MockResponse().setBody("""{"data":null,"errors":[{"message":"boom"}]}""")
                .addHeader("Content-Type", "application/json"),
            // A refusal that is not reuse detection.
            MockResponse().setBody(
                """{"data":{"refreshSession":{"__typename":"RefreshPayload","auth":null,
                   "userErrors":[{"__typename":"UserError","message":"slow down",
                   "code":"RATE_LIMITED","field":null}]}}}""",
            ).addHeader("Content-Type", "application/json"),
        )
        for (answer in answers) {
            tokenStore.save(AuthTokens("access", "refresh-1", "u1"))
            val before = server.requestCount
            server.enqueue(answer)
            // A retry would find this one waiting and store its pair.
            enqueue(refreshSuccess("access-2", "refresh-2"))

            assertThat(refresher().refresh("access")).isFalse()
            assertThat(server.requestCount - before).isEqualTo(1)
            assertThat(tokenStore.current()).isEqualTo(AuthTokens("access", "refresh-1", "u1"))
            server.takeRequest()
            // Drain the unanswered spare before the next case.
            refresher().refresh("access")
        }
    }

    @Test
    fun anAnswerThatLandsAfterASignOutNeverSignsTheDeviceBackIn() = runTest {
        tokenStore.save(AuthTokens("access", "refresh-1", "u1"))
        onAnswered = { tokenStore.clear() }
        enqueue(refreshSuccess("access-2", "refresh-2"))

        assertThat(refresher().refresh("access")).isFalse()
        assertThat(tokenStore.current()).isNull()
    }

    @Test
    fun aReuseAnswerThatLandsAfterAnotherSignInNeverEndsTheNewSession() = runTest {
        tokenStore.save(AuthTokens("access", "refresh-1", "u1"))
        custody.custodyOf("u2")["key-seed"] = byteArrayOf(1, 2, 3)
        custody.forget += "u2"
        val other = AuthTokens("access-u2", "refresh-u2", "u2")
        onAnswered = { tokenStore.save(other) }
        enqueue(reuseDetected)

        assertThat(refresher().refresh("access")).isFalse()
        assertThat(tokenStore.current()).isEqualTo(other)
        assertThat(custody.custodyOf("u2")).containsKey("key-seed")
    }

    @Test
    fun aSignOutDuringTheBackoffStopsTheRetries() = runTest {
        tokenStore.save(AuthTokens("access", "refresh-1", "u1"))
        drops = 1
        onAnswered = { tokenStore.clear() }
        repeat(2) { enqueue(refreshSuccess("access-2", "refresh-2")) }

        assertThat(refresher().refresh("access")).isFalse()
        assertThat(server.requestCount).isEqualTo(1)
        assertThat(tokenStore.current()).isNull()
    }

    @Test
    fun aRefreshArrivingDuringTheRetriesWaitsAndFindsTheSuccessor() = runTest {
        tokenStore.save(AuthTokens("access", "refresh-1", "u1"))
        drops = 1
        repeat(2) { enqueue(refreshSuccess("access-2", "refresh-2")) }
        val refresher = refresher()

        val results = listOf(
            async { refresher.refresh("access") },
            async { refresher.refresh("access") },
        ).awaitAll()

        // The lock held through the backoff: the second caller never spent
        // the token, it found the stored successor.
        assertThat(results).containsExactly(true, true)
        assertThat(server.requestCount).isEqualTo(2)
        assertThat(tokenStore.current()).isEqualTo(AuthTokens("access-2", "refresh-2", "u1"))
    }
}
