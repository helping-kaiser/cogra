package com.cogra.feature.profile

import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import com.cogra.domain.Outcome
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

/**
 * A handle that resolves to nothing: `ProfileNotFound`, its board and its
 * behavior sidecar. The registry names no path on this board.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@RunWith(RobolectricTestRunner::class)
class ProfileNotFoundTest {

    @get:Rule
    val compose = createComposeRule()

    private val dispatcher = StandardTestDispatcher()
    private lateinit var page: UnreadProfile

    @Before
    fun openAProfileThatIsNotThere() {
        Dispatchers.setMain(dispatcher)
        page = UnreadProfile(compose, dispatcher, Outcome.Success(null))
        page.open("marlow")
    }

    @After
    fun resetDispatcher() = Dispatchers.resetMain()

    // ProfileNotFound.md:3, :11 — the answer no in the calm voice, never the error colour.
    @Test
    fun theAnswerNoIsCalm() {
        compose.onNodeWithTag("profile_not_found").assertTextEquals("This profile doesn't exist.")
        val style = page.styleOf("profile_not_found")
        assertThat(style.color).isEqualTo(lightColorScheme().onSurfaceVariant)
        assertThat(style.fontSize).isEqualTo(Typography().bodyMedium.fontSize)
    }

    // ProfileNotFound.jsx: the state leads the page under the header, padding 8 / 24 and its own 8.
    @Test
    fun theAnswerNoLeadsThePage() {
        val line = page.bounds("profile_not_found")
        assertThat(line.top.value - page.bounds("profile.header").bottom.value).isWithin(HALF_DP).of(8f)
        assertThat(line.left.value).isWithin(HALF_DP).of(24f)
    }

    // ProfileNotFound.md:5, :17 — the header keeps the handle that was asked for.
    @Test
    fun theHeaderKeepsTheHandleAskedFor() {
        compose.onNodeWithTag("profile.header.title", useUnmergedTree = true).assertTextEquals("@marlow")
        compose.onNodeWithTag("profile.header.back").assertContentDescriptionEquals("Back to feed")
    }

    // ProfileNotFound.md:7, :9 — no Retry, no ⋮.
    @Test
    fun nothingButTheArrowLeadsOn() {
        assertThat(page.shown("profile_retry")).isFalse()
        assertThat(page.shown("profile_transport_error")).isFalse()
        assertThat(page.shown("profile.identity.actionRow.menu")).isFalse()
    }

    private companion object {
        const val HALF_DP = 0.5f
    }
}
