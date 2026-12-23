package com.cogra.core.designsystem

import androidx.compose.foundation.layout.Box
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeRight
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The snackbar's error form against its master (`tone="error"`, Snackbar.jsx). */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class ErrorSnackbarTest {

    @get:Rule
    val compose = createComposeRule()

    private val node = DataNode("feed.snackbar")
    private val host = SnackbarHostState()
    private val scope = CoroutineScope(Dispatchers.Main + Job())
    private var result: SnackbarResult? = null

    @After
    fun tearDown() = scope.cancel()

    private fun say(visuals: NodeSnackbarVisuals) {
        compose.setContent {
            Cogra2PreviewTheme { Box { CograSnackbarHost(host) } }
        }
        compose.runOnIdle { scope.launch { result = host.showSnackbar(visuals) } }
        compose.waitForIdle()
    }

    private val failure = NodeSnackbarVisuals("That didn't go through.", node, actionLabel = "Retry", error = true)

    @Test
    fun theGlyphStandsBeforeTheWordsAndAddsNoHeight() {
        say(failure)
        fun bounds(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
        val icon = bounds("feed.snackbar.icon")
        with(compose.density) {
            assertThat(icon.width.toDp().value).isWithin(0.5f).of(20f)
            assertThat((bounds("feed.snackbar.message").left - icon.right).toDp().value).isWithin(0.5f).of(16f)
            assertThat(bounds("feed.snackbar").height.toDp().value).isWithin(0.5f).of(44f)
        }
    }

    @Test
    fun aConfirmationWearsNoGlyph() {
        say(NodeSnackbarVisuals("Removed from Saved.", node, actionLabel = "Undo"))
        compose.onNodeWithTag("feed.snackbar.icon", useUnmergedTree = true).assertDoesNotExist()
    }

    /** "An error with an action has no timer ... An error without one leaves by itself after 10000ms." */
    @Test
    fun anErrorWithAnActionHasNoTimer() {
        assertThat(failure.duration).isEqualTo(SnackbarDuration.Indefinite)
        assertThat(failure.copy(actionLabel = null).duration).isEqualTo(SnackbarDuration.Long)
        assertThat(failure.copy(error = false).duration).isEqualTo(SnackbarDuration.Short)
    }

    @Test
    fun itsActionAnswers() {
        say(failure)
        compose.onNodeWithTag("feed.snackbar.action", useUnmergedTree = true).performClick()
        compose.waitForIdle()
        assertThat(result).isEqualTo(SnackbarResult.ActionPerformed)
    }

    /** "Either can always be swiped away sooner." */
    @Test
    fun aSwipePutsItAway() {
        say(failure)
        compose.onNodeWithTag("feed.snackbar", useUnmergedTree = true).assertIsDisplayed()
        compose.onNodeWithTag("feed.snackbar", useUnmergedTree = true).performTouchInput { swipeRight() }
        compose.waitForIdle()
        assertThat(result).isEqualTo(SnackbarResult.Dismissed)
    }
}
