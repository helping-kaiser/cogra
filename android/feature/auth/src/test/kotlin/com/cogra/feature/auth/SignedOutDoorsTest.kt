package com.cogra.feature.auth

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.cogra.core.designsystem.v2.atom.LegalDoorPage
import com.cogra.core.designsystem.v2.atom.LegalDoorsHost
import com.cogra.core.designsystem.v2.atom.LocalLegalDoors
import com.cogra.domain.ErrorCode
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File

/**
 * The three legal doors on sign in, in each of its states (SignIn.md:103, :105).
 * A tall screen, so a page's end is on it.
 */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w390dp-h1700dp")
class SignedOutDoorsTest {

    @get:Rule
    val compose = createComposeRule()

    private val opened = mutableListOf<LegalDoorPage>()
    private var board by mutableStateOf("")
    private var signedOut by mutableStateOf(true)

    private fun registeredDoors(board: String): List<String> =
        JSONObject(File("../../../design/designs/canonical/nodes.json").readText())
            .getJSONObject("screens").getJSONObject(board).getJSONObject("nodes")
            .keys().asSequence().filter { ".legal" in it }.toList()

    private fun show(screens: Map<String, @Composable () -> Unit>) {
        board = screens.keys.first()
        compose.setContent {
            CompositionLocalProvider(LocalLegalDoors provides LegalDoorsHost(signedOut) { opened += it }) {
                key(board) { screens.getValue(board)() }
            }
        }
    }

    /** Each board's registered line stands on its screen, and each door opens its page. */
    private fun everyDoorStandsAndOpens(screens: Map<String, @Composable () -> Unit>) {
        show(screens)
        for (name in screens.keys) {
            board = name
            compose.waitForIdle()
            val paths = registeredDoors(name)
            assertWithMessage(name).that(paths).hasSize(LegalDoorPage.entries.size + 1)
            paths.forEach { compose.onNodeWithTag(it, useUnmergedTree = true).assertIsDisplayed() }
            opened.clear()
            val line = paths.minBy { it.length }
            listOf("imprint", "privacy", "terms").forEach { compose.onNodeWithTag("$line.$it").performClick() }
            assertWithMessage(name).that(opened).containsExactlyElementsIn(LegalDoorPage.entries).inOrder()
        }
    }

    private fun signIn(state: LoginUiState): @Composable () -> Unit = {
        LoginScreen(state, {}, {}, {}, {}, {}, {}, {})
    }

    @Test
    fun everyBoardsDoorsStandAndOpen() = everyDoorStandsAndOpens(
        mapOf(
            "SignIn" to signIn(LoginUiState()),
            "SignInError" to signIn(LoginUiState(error = ErrorCode.INVALID_CREDENTIALS)),
            "SignInExpired" to signIn(LoginUiState(transportFailed = true)),
            "SignInLimited" to signIn(LoginUiState(error = ErrorCode.RATE_LIMITED)),
        ),
    )

    // SignIn.md:83: from 200ms after the press until its answer.
    @Test
    fun theDoorsRefuseAPressWhileTheFormWaitsOnItsAnswer() {
        show(mapOf("SignIn" to signIn(LoginUiState(email = "a@b.c", password = "x", inProgress = true))))
        compose.mainClock.advanceTimeBy(300)
        compose.onNodeWithTag("signIn.legal.terms").performClick()
        assertThat(opened).isEmpty()
    }
}
