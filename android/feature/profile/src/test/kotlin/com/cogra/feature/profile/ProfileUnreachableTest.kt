package com.cogra.feature.profile

import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasProgressBarRangeInfo
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.cogra.domain.Outcome
import com.cogra.domain.testing.testProfile
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.IOException

/**
 * A profile's read that reached no server: `ProfileUnreachable`, its board and
 * its behavior sidecar. The registry names no path on this board.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
class ProfileUnreachableTest {

    @get:Rule
    val compose = createComposeRule()

    private val dispatcher = StandardTestDispatcher()
    private lateinit var page: UnreadProfile

    @Before
    fun openAnUnreachableProfile() {
        Dispatchers.setMain(dispatcher)
        page = UnreadProfile(compose, dispatcher, Outcome.Failed(IOException("offline")))
        page.open("ada")
    }

    @After
    fun resetDispatcher() = Dispatchers.resetMain()

    // ProfileUnreachable.md:3 — the sentence, in the failure voice, announced.
    @Test
    fun theLineNamesTheProfileInTheFailureVoice() {
        val line = compose.onNodeWithTag("profile_transport_error")
        line.assertTextEquals("Can't reach the server — this profile can't load right now.")
        assertThat(line.fetchSemanticsNode().config.contains(SemanticsProperties.LiveRegion)).isTrue()
        assertThat(page.styleOf("profile_transport_error").color).isEqualTo(lightColorScheme().error)
    }

    // ProfileUnreachable.jsx: padding 16 / 24, a 12 gap, the Retry leading the column under the line.
    @Test
    fun theLineAndItsRetryLeadThePage() {
        val header = page.bounds("profile.header")
        val line = page.bounds("profile_transport_error")
        val retry = page.bounds("profile_retry")
        assertThat(line.top.value - header.bottom.value).isWithin(HALF_DP).of(16f)
        assertThat(line.left.value).isWithin(HALF_DP).of(24f)
        assertThat(retry.top.value - line.bottom.value).isWithin(HALF_DP).of(12f)
        assertThat(retry.left.value).isWithin(HALF_DP).of(24f)
    }

    // ProfileUnreachable.md:5, :15 — the header keeps the handle, and a cold entry's arrow names the feed.
    @Test
    fun theHeaderKeepsTheHandle() {
        compose.onNodeWithTag("profile.header.title", useUnmergedTree = true).assertTextEquals("@ada")
        compose.onNodeWithTag("profile.header.back").assertContentDescriptionEquals("Back to feed")
    }

    // ProfileUnreachable.md:9 — the read now reaches the server: the profile opens in the fault's place.
    @Test
    fun retryOpensTheProfileOnceItAnswers() {
        page.answer = Outcome.Success(testProfile(id = "u2", handle = "ada"))
        compose.onNodeWithTag("profile_retry").assertTextEquals("Retry").performClick()
        page.settle()
        compose.waitForIdle()
        assertThat(page.reads).containsExactly("ada", "ada")
        assertThat(page.shown("profile_transport_error")).isFalse()
        assertThat(page.shown("profile.tabRow")).isTrue()
        compose.onNodeWithTag("profile.header.title", useUnmergedTree = true).assertTextEquals("@ada")
    }

    // ProfileUnreachable.md:11 — still no server: the fault stands in place.
    @Test
    fun retryThatReachesNoServerLeavesTheFault() {
        compose.onNodeWithTag("profile_retry").performClick()
        page.settle()
        compose.waitForIdle()
        assertThat(page.reads).containsExactly("ada", "ada")
        assertThat(page.shown("profile_transport_error")).isTrue()
        assertThat(page.shown("profile_not_found")).isFalse()
    }

    // ProfileUnreachable.md:19 — the fault until the read is 200ms late, then Loading… until the answer, no spinner.
    @Test
    fun theFaultStandsUntilTheRetryIsLateThenLoading() {
        compose.mainClock.autoAdvance = false
        compose.onNodeWithTag("profile_retry").performClick()
        advance(FRAMES)
        advance(100)
        assertThat(page.shown("profile_transport_error")).isTrue()
        assertThat(page.shown("profile_loading")).isFalse()

        advance(200)
        assertThat(page.shown("profile_transport_error")).isFalse()
        compose.onNodeWithTag("profile_loading").assertTextEquals("Loading…")
        compose.onNode(hasProgressBarRangeInfo(ProgressBarRangeInfo.Indeterminate)).assertDoesNotExist()
        // The header keeps the handle all the while (:5).
        compose.onNodeWithTag("profile.header.title", useUnmergedTree = true).assertTextEquals("@ada")

        page.settle()
        advance(100)
        assertThat(page.shown("profile_transport_error")).isTrue()
        assertThat(page.shown("profile_loading")).isFalse()
    }

    /** What was written before the time passes is on its way to the screen when it starts. */
    private fun advance(millis: Long) {
        compose.waitForIdle()
        compose.mainClock.advanceTimeBy(millis)
        compose.waitForIdle()
    }

    private companion object {
        const val HALF_DP = 0.5f

        /** A few frames: enough for a press to reach the screen, well inside 200ms. */
        const val FRAMES = 48L
    }
}
