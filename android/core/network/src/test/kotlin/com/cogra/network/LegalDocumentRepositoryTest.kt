// The legal texts' one read against a MockWebServer through the real
// generated client.

package com.cogra.network

import com.apollographql.apollo.ApolloClient
import com.cogra.domain.Outcome
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalText
import com.cogra.network.repo.LegalDocumentRepositoryImpl
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import org.junit.After
import org.junit.Before
import org.junit.Test

class LegalDocumentRepositoryTest {

    private lateinit var server: MockWebServer
    private lateinit var client: ApolloClient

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

    private suspend fun read(kind: LegalDocumentKind = LegalDocumentKind.TERMS) =
        LegalDocumentRepositoryImpl(client).inForce(kind)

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
        read(LegalDocumentKind.TERMS)
        read(LegalDocumentKind.PRIVACY_POLICY)
        val terms = server.takeRequest().body.readUtf8()
        val privacy = server.takeRequest().body.readUtf8()
        assertThat(terms).contains("\"kind\":\"TERMS\"")
        assertThat(privacy).contains("\"kind\":\"PRIVACY_POLICY\"")
        assertThat(terms).doesNotContain("latest")
    }

    @Test
    fun noAnswerIsAFailedRead() = runTest {
        server.enqueue(MockResponse().setResponseCode(503))
        assertThat(read()).isInstanceOf(Outcome.Failed::class.java)
    }
}
