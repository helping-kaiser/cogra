// The creating-edge stance on the content write, as the wire carries it.
// Every stance value is a required input field and the server fills
// nothing in, so what the seal shows is exactly what rides — the pinned
// pre-fill as much as a value the author moved. Split out of
// ContentRepositoryTest, which sits at detekt's LargeClass edge.

package com.cogra.network

import com.cogra.domain.DEFAULT_STANCE
import com.cogra.domain.LicenseChoice
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.network.repo.ContentRepositoryImpl
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test

class ContentStanceWireTest {

    private val tokenStore = FakeTokenStore()

    @get:Rule
    val api = GraphQlServerRule(tokenStore)

    private fun repo() = ContentRepositoryImpl(api.client, api.guard())

    private suspend fun postWith(pDirected: Double): String {
        api.enqueue(
            """{"data":{"preparePost":{"__typename":"PrepareContentPayload",
               "node":"node-1","writes":[],"userErrors":[]}}}""",
        )
        repo().preparePost(
            title = "T",
            description = null,
            content = "B",
            license = LicenseChoice(attribution = 1.0, provenance = 0.0),
            pDirected = pDirected,
        )
        return api.server.takeRequest().body.readUtf8()
    }

    /** The author's picked creating-edge stance rides exactly as the seal showed it. */
    @Test
    fun aPostCarriesTheAuthorsPickedStanceOnTheWire() = runTest {
        assertThat(postWith(-0.8)).contains("\"pDirected\":-0.8")
    }

    /**
     * An untouched seal still states its value: the pre-filled +0.1 rides
     * as the explicit field the wire requires, never as an absent key.
     */
    @Test
    fun anUntouchedSealSendsItsPreFillExplicitly() = runTest {
        assertThat(postWith(DEFAULT_STANCE)).contains("\"pDirected\":0.1")
    }

    /** The reply seal's pad names both parameters, and both ride. */
    @Test
    fun aCommentCarriesItsPickedStancePairOnTheWire() = runTest {
        api.enqueue(
            """{"data":{"prepareComment":{"__typename":"PrepareContentPayload",
               "node":"c1","writes":[],"userErrors":[]}}}""",
        )
        repo().prepareComment(
            target = "p1",
            content = "Nice",
            license = LicenseChoice.PublicDomain,
            pDirected = 0.6,
            pInterest = -0.3,
        )
        val body = api.server.takeRequest().body.readUtf8()
        assertThat(body).contains("\"pDirected\":0.6")
        assertThat(body).contains("\"pInterest\":-0.3")
    }

    /**
     * A zero leaves the device as the positive one (PR-91 rider): a pad that
     * never moved on one axis can pick `-0.0`, and the record must not carry
     * a sign of zero the web client's JSON never can.
     */
    @Test
    fun aNegativeZeroPickRidesAsThePositiveZero() = runTest {
        api.enqueue(
            """{"data":{"prepareComment":{"__typename":"PrepareContentPayload",
               "node":"c1","writes":[],"userErrors":[]}}}""",
        )
        repo().prepareComment(
            target = "p1",
            content = "Nice",
            license = LicenseChoice.PublicDomain,
            pDirected = -0.0,
            pInterest = 0.4,
        )
        val body = api.server.takeRequest().body.readUtf8()
        assertThat(body).contains("\"pDirected\":0")
        assertThat(body).doesNotContain("\"pDirected\":-0")
    }
}
