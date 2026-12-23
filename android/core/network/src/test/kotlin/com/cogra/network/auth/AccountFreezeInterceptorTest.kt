// Where the phone learns of a freeze (auth.md "A frozen account"): the sign-in,
// the refresh, the `me` read, any refused write and the upload's part route,
// each recorded before the caller reads its answer, and against the right account.

package com.cogra.network.auth

import com.apollographql.apollo.ApolloClient
import com.cogra.domain.AuthTokens
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.freeze.AccountFreeze
import com.cogra.domain.freeze.AccountFreezeStore
import com.cogra.domain.has
import com.cogra.domain.identity.EndLocalSession
import com.cogra.domain.media.PartFailure
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.InMemoryAccountFreezeStore
import com.cogra.network.graphql.VerifyEmailMutation
import com.cogra.network.graphql.type.VerifyEmailInput
import com.cogra.network.repo.AccountRepositoryImpl
import com.cogra.network.repo.DeviceLockRepositoryImpl
import com.cogra.network.repo.PartUploader
import com.cogra.network.repo.SessionRepositoryImpl
import com.cogra.network.repo.freezeOf
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.channels.trySendBlocking
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.IOException
import java.util.concurrent.TimeUnit
import javax.inject.Provider

class AccountFreezeInterceptorTest {

    @get:Rule
    val temp = TemporaryFolder()

    private lateinit var server: MockWebServer
    private lateinit var client: ApolloClient
    private val tokens = FakeTokenStore()
    private val freezes = InMemoryAccountFreezeStore()

    @Before
    fun setUp() {
        server = MockWebServer()
        server.start()
        client = clientOver(freezes)
    }

    @After
    fun tearDown() {
        client.close()
        server.shutdown()
    }

    private fun clientOver(store: AccountFreezeStore) = ApolloClient.Builder()
        .serverUrl(server.url("/graphql").toString())
        .addHttpInterceptor(BearerInterceptor(SessionGate(tokens) { refresher() }))
        .addInterceptor(AccountFreezeInterceptor(tokens, FreezeHearing(store)))
        .build()

    private fun refresher() =
        SessionRefresher(tokens, EndLocalSession(FakeLockCustodyStore(), tokens), Provider { client })

    private fun guard() = AuthGuard(tokens, refresher())

    private fun json(body: String) = MockResponse().setBody(body).addHeader("Content-Type", "application/json")

    private fun enqueue(body: String) = server.enqueue(json(body))

    private fun refused(kind: String?) = enqueue(refusalBody(kind))

    private fun refusalBody(kind: String?) =
        """{"data":null,"errors":[{"message":"frozen","extensions":{"code":"ACCOUNT_FROZEN"${
            kind?.let { ""","accountFreeze":"$it"""" }.orEmpty()
        }}}]}"""

    private fun session(freeze: String) =
        """"auth":{"__typename":"AuthSession","accessToken":"a2","refreshToken":"r2",
           "user":{"__typename":"User","id":"u1","accountFreeze":$freeze}}"""

    private fun me(freeze: String) = enqueue(meBody(freeze))

    private fun meBody(freeze: String) =
        """{"data":{"me":{"__typename":"User","id":"u1","handle":"joiner",
           "displayName":{"__typename":"ModeratedText","value":null},"accountState":"MEMBER",
           "accountFreeze":$freeze,"hasReciprocated":true,"vouchBackDismissed":false,"actorPubkey":"k",
           "invitedBy":null,"preferences":null}}}"""

    private suspend fun signedIn(account: String = "u1") = tokens.save(AuthTokens("a", "r", account))

    /** The session is stored only by the caller, so the freeze is known before anything can open on it. */
    @Test
    fun `the sign-in's answer is known before its session is stored`() = runTest {
        enqueue(
            """{"data":{"logIn":{"__typename":"LogInPayload",${session("\"HOLD\"")},
               "reuseDetectedAt":null,"userErrors":[]}}}""",
        )
        val grant = SessionRepositoryImpl(client, guard()).logIn("e@x.com", "pw", null)
        assertThat(grant).isInstanceOf(Outcome.Success::class.java)
        assertThat(tokens.current()).isNull()
        assertThat(freezes.known.value).containsExactly("u1", AccountFreeze.HOLD)
    }

    @Test
    fun `a sign-in that answers no freeze ends the one known here`() = runTest {
        freezes.record("u1", AccountFreeze.ORDINARY)
        enqueue(
            """{"data":{"logIn":{"__typename":"LogInPayload",${session("null")},
               "reuseDetectedAt":null,"userErrors":[]}}}""",
        )
        SessionRepositoryImpl(client, guard()).logIn("e@x.com", "pw", null)
        assertThat(freezes.known.value).isEmpty()
    }

    @Test
    fun `the refresh says how the account stands and keeps the session`() = runTest {
        signedIn()
        val answer = session("\"ORDINARY\"")
        enqueue("""{"data":{"refreshSession":{"__typename":"RefreshPayload",$answer,"userErrors":[]}}}""")
        assertThat(refresher().refresh("a")).isTrue()
        assertThat(freezes.known.value).containsExactly("u1", AccountFreeze.ORDINARY)
        assertThat(tokens.current()?.refreshToken).isEqualTo("r2")
    }

    @Test
    fun `me moves the freeze every way it can go`() = runTest {
        signedIn()
        val account = AccountRepositoryImpl(client, guard())
        for ((word, known) in listOf(
            "\"ORDINARY\"" to AccountFreeze.ORDINARY,
            "\"HOLD\"" to AccountFreeze.HOLD,
            "\"ORDINARY\"" to AccountFreeze.ORDINARY,
            "null" to null,
        )) {
            me(word)
            account.me()
            assertThat(freezes.known.value["u1"]).isEqualTo(known)
        }
    }

    @Test
    fun `a refused write names the freeze of the session that sent it and ends nothing`() = runTest {
        signedIn()
        refused("ORDINARY")
        val outcome = AccountRepositoryImpl(client, guard()).dismissVouchBack()
        // A fault to the writer, which keeps what it holds for a retry.
        assertThat(outcome).isInstanceOf(Outcome.Failed::class.java)
        assertThat(freezes.known.value).containsExactly("u1", AccountFreeze.ORDINARY)
        assertThat(tokens.current()).isEqualTo(AuthTokens("a", "r", "u1"))
        assertThat(server.requestCount).isEqualTo(1)
    }

    /** No kind, or one this build cannot name: the careful one, which clears nothing. */
    @Test
    fun `a refusal without a kind it can read is taken as a hold`() = runTest {
        signedIn()
        refused(null)
        AccountRepositoryImpl(client, guard()).dismissVouchBack()
        assertThat(freezes.known.value).containsExactly("u1", AccountFreeze.HOLD)
    }

    /** The sign-in's leg speaks for the account signing in, not for the session stored here. */
    @Test
    fun `the device lock's refusal reaches the sign-in and freezes nobody else`() = runTest {
        signedIn("someone-else")
        val locks = DeviceLockRepositoryImpl(client, guard())
        refused("HOLD")
        val released = locks.release("lock-1", "pw", "fresh-token")
        assertThat((released as Outcome.Refused).has(ErrorCode.ACCOUNT_FROZEN)).isTrue()
        refused("HOLD")
        val discarded = locks.discard("lock-1", "fresh-token")
        assertThat((discarded as Outcome.Refused).has(ErrorCode.ACCOUNT_FROZEN)).isTrue()
        assertThat(freezes.known.value).isEmpty()
    }

    /** A mailed link belongs to the account it was mailed to. */
    @Test
    fun `a mailed link refused for its own account freezes nobody signed in`() = runTest {
        signedIn()
        refused("ORDINARY")
        client.mutation(VerifyEmailMutation(VerifyEmailInput("t"))).execute()
        assertThat(freezes.known.value).isEmpty()
    }

    @Test
    fun `a guest's refusal is nobody's freeze`() = runTest {
        refused("ORDINARY")
        AccountRepositoryImpl(client, guard()).dismissVouchBack()
        assertThat(freezes.known.value).isEmpty()
    }

    /** A read that left before the freeze and answers after it is old news; one that left later is not. */
    @Test
    fun `an answer sent before the newest one heard undoes nothing`() = runTest {
        val hearing = FreezeHearing(freezes)
        val early = hearing.leaving()
        val write = hearing.leaving()
        hearing.heard(write, "u1", AccountFreeze.HOLD)
        hearing.heard(early, "u1", null)
        assertThat(freezes.known.value).containsExactly("u1", AccountFreeze.HOLD)
        // Each account has its own order.
        hearing.heard(early, "u2", AccountFreeze.ORDINARY)
        assertThat(freezes.known.value).containsEntry("u2", AccountFreeze.ORDINARY)
        hearing.heard(hearing.leaving(), "u1", null)
        assertThat(freezes.known.value).doesNotContainKey("u1")
    }

    /** The same over the wire: the slow read left first. */
    @Test
    fun `a slow account read does not lift the freeze a later write met`() = runTest {
        signedIn()
        val slow = Channel<Unit>()
        val account = AccountRepositoryImpl(client, guard())
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse =
                if ("query Me" in request.body.readUtf8()) {
                    slow.trySendBlocking(Unit)
                    json(meBody("null")).setHeadersDelay(SLOW_MS, TimeUnit.MILLISECONDS)
                } else {
                    json(refusalBody("ORDINARY"))
                }
        }
        val read = async(Dispatchers.IO) { account.me() }
        slow.receive()
        account.dismissVouchBack()
        assertThat(freezes.known.value).containsExactly("u1", AccountFreeze.ORDINARY)
        assertThat(read.await()).isInstanceOf(Outcome.Success::class.java)
        assertThat(freezes.known.value).containsExactly("u1", AccountFreeze.ORDINARY)
    }

    @Test
    fun `a disk that does not take the freeze still answers the caller`() = runTest {
        signedIn()
        val broken = object : AccountFreezeStore by freezes {
            override suspend fun record(account: String, freeze: AccountFreeze?) = throw IOException("disk")
        }
        val overBroken = clientOver(broken)
        me("\"ORDINARY\"")
        assertThat(AccountRepositoryImpl(overBroken, guard()).me()).isInstanceOf(Outcome.Success::class.java)
        overBroken.close()
    }

    // ------------------------------------------------------- the part route

    private suspend fun sendOnePart(code: Int, body: String): PartFailure? {
        server.enqueue(MockResponse().setResponseCode(code).setBody(body).addHeader("Content-Type", "application/json"))
        val file = temp.newFile().apply { writeBytes(ByteArray(PART) { it.toByte() }) }
        val hearing = FreezeHearing(freezes)
        return PartUploader(tokens, { refresher() }, server.url("/graphql").toString(), hearing = hearing)
            .sendAll("session", file, PART, 1) {}
    }

    @Test
    fun `a part refused for a frozen account names the freeze and is not sent again`() = runTest {
        signedIn()
        val failure = sendOnePart(
            FORBIDDEN,
            """{"code":"ACCOUNT_FROZEN","message":"frozen","field":null,"accountFreeze":"HOLD"}""",
        )
        assertThat(failure).isEqualTo(PartFailure.REFUSED)
        assertThat(freezes.known.value).containsExactly("u1", AccountFreeze.HOLD)
        assertThat(server.requestCount).isEqualTo(1)
    }

    @Test
    fun `another refusal of a part is no freeze`() = runTest {
        signedIn()
        assertThat(sendOnePart(FORBIDDEN, """{"code":"FORBIDDEN","message":"no","field":null}"""))
            .isEqualTo(PartFailure.REFUSED)
        assertThat(freezes.known.value).isEmpty()
        assertThat(freezeOf("not json")).isNull()
        assertThat(freezeOf("")).isNull()
        assertThat(freezeOf(null)).isNull()
        assertThat(freezeOf("""{"code":"ACCOUNT_FROZEN"}""")).isEqualTo(AccountFreeze.HOLD)
    }

    private companion object {
        const val PART = 4
        const val FORBIDDEN = 403
        const val SLOW_MS = 600L
    }
}
