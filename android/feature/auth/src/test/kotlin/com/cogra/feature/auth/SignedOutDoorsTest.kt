package com.cogra.feature.auth

import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalOnBackPressedDispatcherOwner
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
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
 * The three legal doors on the sign-in's and the reset's screens
 * (SignIn.md:103, Reset.md:37, ResetNew.md:71, ResetExpired.md:25).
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

    private fun drawn(screen: @Composable () -> Unit) = screen

    private fun signIn(state: LoginUiState): @Composable () -> Unit = {
        LoginScreen(state, {}, {}, {}, {}, {}, {}, {})
    }

    private val reset: @Composable () -> Unit = { PasswordResetScreen(ResetUiState(), {}, {}) }

    private fun resetNew(state: ResetNewUiState): @Composable () -> Unit = { ResetNewScreen(state, {}, {}, {}) }

    @Test
    fun everyBoardsDoorsStandAndOpen() = everyDoorStandsAndOpens(
        mapOf(
            "SignIn" to signIn(LoginUiState()),
            "SignInError" to signIn(LoginUiState(error = ErrorCode.INVALID_CREDENTIALS)),
            "SignInExpired" to signIn(LoginUiState(transportFailed = true)),
            "SignInLimited" to signIn(LoginUiState(error = ErrorCode.RATE_LIMITED)),
            "Reset" to reset,
            "ResetNew" to resetNew(ResetNewUiState()),
            "ResetNewErrors" to resetNew(ResetNewUiState(fault = R.string.reset_new_no_answer)),
            "ResetExpired" to drawn { ResetExpiredScreen({}, {}) },
        ),
    )

    // SignIn.md:83, Reset.md:27, ResetNew.md:77: from 200ms after the press until its answer.
    @Test
    fun theDoorsRefuseAPressWhileTheFormWaitsOnItsAnswer() {
        val boards = mapOf<String, @Composable () -> Unit>(
            "SignIn" to signIn(LoginUiState(email = "a@b.c", password = "x", inProgress = true)),
            "Reset" to drawn { PasswordResetScreen(ResetUiState(email = "a@b.c", inFlight = true), {}, {}) },
            "ResetNew" to resetNew(ResetNewUiState(password = "x", confirm = "x", inFlight = true)),
        )
        show(boards)
        val lines = listOf("SignIn" to "signIn.legal", "Reset" to "reset.legal", "ResetNew" to "reset.legal")
        for ((name, line) in lines) {
            board = name
            compose.waitForIdle()
            compose.mainClock.advanceTimeBy(300)
            compose.onNodeWithTag("$line.terms").performClick()
            assertWithMessage(name).that(opened).isEmpty()
        }
    }

    // Reset.md:27: the header's arrow and system Back are ways out too.
    @Test
    fun theResetsOwnWaysOutWaitWithTheDoors() {
        var left = 0
        var sending by mutableStateOf(true)
        lateinit var pressSystemBack: () -> Unit
        compose.setContent {
            val dispatcher = LocalOnBackPressedDispatcherOwner.current!!.onBackPressedDispatcher
            pressSystemBack = dispatcher::onBackPressed
            PasswordResetScreen(ResetUiState(email = "a@b.c", inFlight = sending), {}, {}, onBack = { left++ })
        }
        compose.mainClock.advanceTimeBy(300)
        compose.onNodeWithTag("reset.header.back").performClick()
        compose.runOnUiThread { pressSystemBack() }
        compose.waitForIdle()
        assertThat(left).isEqualTo(0)
        compose.onNodeWithTag("reset.title", useUnmergedTree = true).assertIsDisplayed()
        sending = false
        compose.waitForIdle()
        compose.onNodeWithTag("reset.header.back").performClick()
        assertThat(left).isEqualTo(1)
    }

    // ResetNew.md:77: the doors and system Back, from 200ms after the press of Set the
    // new password until its answer, and neither before nor after.
    @Test
    fun theNewPasswordsWaysOutWaitForItsAnswerFrom200ms() {
        val left = mutableListOf<String>()
        var sending by mutableStateOf(false)
        lateinit var pressSystemBack: () -> Unit
        compose.mainClock.autoAdvance = false
        compose.setContent {
            val dispatcher = LocalOnBackPressedDispatcherOwner.current!!.onBackPressedDispatcher
            pressSystemBack = dispatcher::onBackPressed
            // What the route lays under the form (ResetNew.md:63).
            BackHandler { left += "back" }
            CompositionLocalProvider(LocalLegalDoors provides LegalDoorsHost(signedOut = true) { left += it.name }) {
                resetNew(ResetNewUiState(password = "fielddayfield", confirm = "fielddayfield", inFlight = sending))()
            }
        }
        fun pressEveryWayOut(): List<String> {
            left.clear()
            listOf("imprint", "privacy", "terms").forEach { compose.onNodeWithTag("reset.legal.$it").performClick() }
            compose.runOnUiThread { pressSystemBack() }
            return left.toList()
        }
        val every = LegalDoorPage.entries.map { it.name } + "back"
        compose.mainClock.advanceTimeBy(FRAMES)
        sending = true
        compose.mainClock.advanceTimeBy(FRAMES)
        assertWithMessage("inside 200ms").that(pressEveryWayOut()).isEqualTo(every)

        compose.mainClock.advanceTimeBy(PAST_THE_HOLD)
        assertWithMessage("held").that(pressEveryWayOut()).isEmpty()
        listOf("imprint", "privacy", "terms")
            .forEach { compose.onNodeWithTag("reset.legal.$it").assertIsDisplayed().assertIsEnabled() }

        sending = false
        compose.mainClock.advanceTimeBy(FRAMES)
        assertWithMessage("answered").that(pressEveryWayOut()).isEqualTo(every)
    }

    private companion object {
        const val FRAMES = 48L
        const val PAST_THE_HOLD = 250L
    }
}
