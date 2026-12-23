// The legal texts and the acceptance of a changed Terms version, against a
// MockWebServer through the real generated client.

package com.cogra.network

import com.apollographql.apollo.ApolloClient
import com.cogra.domain.AuthTokens
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.identity.EndLocalSession
import com.cogra.domain.legal.AccountTerms
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalText
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.network.auth.AuthGuard
import com.cogra.network.auth.SessionRefresher
import com.cogra.network.repo.AccountChangedException
import com.cogra.network.repo.LegalDocumentRepositoryImpl
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Before
import org.junit.Test
import javax.inject.Provider

class LegalDocumentRepositoryTest {

    private lateinit var server: MockWebServer
    private lateinit var client: ApolloClient
    private val tokens = FakeTokenStore().apply { this.tokens.value = AuthTokens("a", "r", "u1") }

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

    private fun document(inForce: String) =
        """{"data":{"legalDocument":{"__typename":"LegalDocument","kind":"TERMS","inForce":$inForce}}}"""

    private fun repo() = LegalDocumentRepositoryImpl(
        client,
        AuthGuard(
            tokens,
            SessionRefresher(tokens, EndLocalSession(FakeLockCustodyStore(), tokens), Provider { client }),
        ),
        tokens,
    )

    private suspend fun read(kind: LegalDocumentKind = LegalDocumentKind.TERMS) = repo().inForce(kind)

    @Test
    fun everyLanguageOfTheVersionInForceComesBack() = runTest {
        enqueue(
            document(
                """{"__typename":"LegalVersion","version":1,"texts":[
                   {"__typename":"LegalText","language":"de","body":"## Eins"},
                   {"__typename":"LegalText","language":"en","body":"## One"}]}""",
            ),
        )
        assertThat((read() as Outcome.Success).value)
            .containsExactly(LegalText("de", "## Eins"), LegalText("en", "## One"))
            .inOrder()
    }

    @Test
    fun aDocumentWithNoVersionInForceHasNoText() = runTest {
        enqueue(document("null"))
        assertThat((read() as Outcome.Success).value).isEmpty()
    }

    @Test
    fun theReadNamesItsDocumentAndNeverAsksForAnAnnouncedVersion() = runTest {
        enqueue(document("null"))
        enqueue(document("null"))
        enqueue(document("null"))
        read(LegalDocumentKind.TERMS)
        read(LegalDocumentKind.PRIVACY_POLICY)
        read(LegalDocumentKind.IMPRINT)
        val terms = server.takeRequest().body.readUtf8()
        val privacy = server.takeRequest().body.readUtf8()
        val imprint = server.takeRequest().body.readUtf8()
        assertThat(terms).contains("\"kind\":\"TERMS\"")
        assertThat(privacy).contains("\"kind\":\"PRIVACY_POLICY\"")
        assertThat(imprint).contains("\"kind\":\"IMPRINT\"")
        assertThat(terms).doesNotContain("latest")
    }

    @Test
    fun noAnswerIsAFailedRead() = runTest {
        server.enqueue(MockResponse().setResponseCode(503))
        assertThat(read()).isInstanceOf(Outcome.Failed::class.java)
    }

    // Terms.md:79: the page says it did not go through, never that no server was reached.
    @Test
    fun aServerFaultOnTheReadIsAnAnswer() = runTest {
        enqueue("""{"data":null,"errors":[{"message":"no","extensions":{"code":"INTERNAL"}}]}""")
        assertThat(codes(read())).containsExactly(ErrorCode.INTERNAL)
    }

    private fun version(number: Int, body: String) =
        """{"__typename":"LegalVersion","version":$number,"texts":[
           {"__typename":"LegalText","language":"en","body":"$body"}]}"""

    private fun accountTerms(waiting: String?, inForce: String?) =
        """{"data":{"legalDocument":{"__typename":"LegalDocument","kind":"TERMS","inForce":$inForce},
           "me":{"__typename":"User","id":"u1","termsToAccept":$waiting}}}"""

    private fun accepted(user: String?, errors: String = "") =
        """{"data":{"acceptTerms":{"__typename":"AcceptTermsPayload","user":$user,"userErrors":[$errors]}}}"""

    private fun fault(code: String, field: String = "null") =
        """{"__typename":"UserError","message":"no","code":"$code","field":$field}"""

    private val account = """{"__typename":"User","id":"u1"}"""

    private fun codes(outcome: Outcome<*>) = (outcome as Outcome.Refused).errors.map { it.code }

    @Test
    fun theVersionWaitingForTheAccountIsTheOneItReads() = runTest {
        enqueue(accountTerms(waiting = version(2, "New"), inForce = version(1, "Old")))
        assertThat(repo().termsForAccount())
            .isEqualTo(Outcome.Success(AccountTerms(listOf(LegalText("en", "New")), toAccept = 2)))
        assertThat(server.requestCount).isEqualTo(1)
    }

    @Test
    fun anAccountNothingWaitsForReadsTheVersionInForce() = runTest {
        enqueue(accountTerms(waiting = null, inForce = version(1, "Old")))
        enqueue(accountTerms(waiting = null, inForce = null))
        assertThat(repo().termsForAccount())
            .isEqualTo(Outcome.Success(AccountTerms(listOf(LegalText("en", "Old")), toAccept = null)))
        assertThat(repo().termsForAccount()).isEqualTo(Outcome.Success(AccountTerms(emptyList(), toAccept = null)))
    }

    // Never a reader who owes nothing: the page would drop the question.
    @Test
    fun anAccountTheServerDidNotResolveIsARefusal() = runTest {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse =
                if (request.body.readUtf8().contains("TermsForAccount")) {
                    MockResponse().setBody(
                        """{"data":{"legalDocument":{"__typename":"LegalDocument","kind":"TERMS",
                           "inForce":${version(1, "Old")}},"me":null}}""",
                    )
                } else {
                    MockResponse().setResponseCode(503)
                }
        }
        assertThat(codes(repo().termsForAccount())).containsExactly(ErrorCode.UNAUTHENTICATED)
    }

    @Test
    fun anAcceptanceNamesItsVersion() = runTest {
        enqueue(accepted(account))
        assertThat(repo().acceptTerms(2)).isEqualTo(Outcome.Success(Unit))
        assertThat(server.takeRequest().body.readUtf8()).contains("\"input\":{\"version\":2}")
    }

    @Test
    fun aNewerVersionAnnouncedMeanwhileIsBadInput() = runTest {
        enqueue(accepted(user = null, errors = fault("BAD_INPUT", """["version"]""")))
        assertThat(codes(repo().acceptTerms(2))).containsExactly(ErrorCode.BAD_INPUT)
    }

    // Both tiers carry the answer (api-spec.md "Errors are tiered"): neither
    // one may read as no answer.
    @Test
    fun aServerFaultAndALimitAreAnswersOnEitherTier() = runTest {
        for (code in listOf("INTERNAL", "RATE_LIMITED")) {
            enqueue(accepted(user = null, errors = fault(code)))
            enqueue("""{"data":null,"errors":[{"message":"no","extensions":{"code":"$code"}}]}""")
            repeat(2) { assertThat(codes(repo().acceptTerms(2))).containsExactly(ErrorCode.valueOf(code)) }
        }
        enqueue("""{"data":null,"errors":[{"message":"no","extensions":{"code":"INTERNAL"}}]}""")
        assertThat(codes(repo().termsForAccount())).containsExactly(ErrorCode.INTERNAL)
    }

    @Test
    fun noAnswerToAPressOrToTheAccountsReadIsAFailure() = runTest {
        server.enqueue(MockResponse().setResponseCode(503))
        server.enqueue(MockResponse().setResponseCode(503))
        assertThat(repo().acceptTerms(2)).isInstanceOf(Outcome.Failed::class.java)
        assertThat(repo().termsForAccount()).isInstanceOf(Outcome.Failed::class.java)
    }

    // The guard asks again after a refusal: by then the device may hold another
    // account, which has read nothing.
    @Test
    fun aPressIsNeverSentAgainForAnotherAccount() = runTest {
        server.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                tokens.tokens.value = AuthTokens("a2", "r2", "u2")
                return MockResponse().setBody(
                    """{"data":null,"errors":[{"message":"no","extensions":{"code":"UNAUTHENTICATED"}}]}""",
                )
            }
        }
        val outcome = repo().acceptTerms(2)
        assertThat((outcome as Outcome.Failed).cause).isInstanceOf(AccountChangedException::class.java)
        assertThat(server.requestCount).isEqualTo(1)
    }
}
