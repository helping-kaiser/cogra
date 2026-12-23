package com.cogra.feature.onboarding

import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalOnBackPressedDispatcherOwner
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.cogra.core.designsystem.v2.atom.LegalDoorsHost
import com.cogra.core.designsystem.v2.atom.LocalLegalDoors
import com.cogra.domain.AuthTokens
import com.cogra.domain.BirthDate
import com.cogra.domain.InviterView
import com.cogra.domain.Outcome
import com.cogra.domain.identity.Register
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ThrowingOnboardingRepository
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import kotlinx.coroutines.CompletableDeferred
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.IOException

/**
 * Join.md:51: every way out of the form refuses a press from 200ms after the
 * press of Create account until its answer, and answers one before that. The
 * clock is the test's own. A tall screen, so nothing has to scroll, and native
 * graphics, so the doors inside a sentence have a width to be pressed on.
 */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w390dp-h1700dp")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class JoinWaysOutTest {

    @get:Rule
    val compose = createComposeRule()

    private var answer = CompletableDeferred<Outcome<AuthTokens>>()
    private val repository = object : ThrowingOnboardingRepository() {
        override suspend fun register(
            inviteLink: String,
            handle: String,
            email: String,
            password: String,
            dateOfBirth: String,
            deviceLabel: String?,
        ): Outcome<AuthTokens> = answer.await()
    }
    private val vm = JoinViewModel(Register(repository, FakeTokenStore()), JoinDraft())

    private val left = mutableListOf<String>()
    private lateinit var pressSystemBack: () -> Unit

    /** Every way out: the control that is pressed, and what the press asks for. */
    private val controls = mapOf(
        "join.header.back" to "back",
        "join.header.help" to "about",
        "join.signInDoor" to "signIn",
        "join.terms.open" to "terms",
        "join.privacy.open" to "privacy",
        "join.legal.imprint" to "IMPRINT",
        "join.legal.privacy" to "PRIVACY",
        "join.legal.terms" to "TERMS",
    )

    private fun show() {
        compose.mainClock.autoAdvance = false
        compose.setContent {
            val dispatcher = LocalOnBackPressedDispatcherOwner.current!!.onBackPressedDispatcher
            pressSystemBack = dispatcher::onBackPressed
            // What stands under the form in the app: the shell, which system Back returns to.
            BackHandler { left += SYSTEM_BACK }
            CompositionLocalProvider(LocalLegalDoors provides LegalDoorsHost(signedOut = true) { left += it.name }) {
                JoinRoute(
                    inviteId = "0d9e4a71-2f4b-4a1e-9c53-8d54f0a3b2c1",
                    inviter = InviterView(handle = "mira", displayName = "Mira Voss"),
                    onBack = { left += "back" },
                    onAbout = { left += "about" },
                    onTerms = { left += "terms" },
                    onPrivacy = { left += "privacy" },
                    onSignIn = { left += "signIn" },
                    onSpent = {},
                    onCreated = {},
                    viewModel = vm,
                )
            }
        }
        compose.mainClock.advanceTimeBy(FRAMES)
    }

    private fun press(path: String) =
        compose.onNodeWithTag(path, useUnmergedTree = true).assertIsDisplayed().performClick()

    private fun systemBack() {
        compose.runOnUiThread { pressSystemBack() }
        compose.waitForIdle()
    }

    /** A filled form's press of Create account, unanswered. */
    private fun createAccount() {
        answer = CompletableDeferred()
        vm.onHandleChange("noor")
        vm.onEmailChange("noor@fieldmail.org")
        vm.onPasswordChange("fielddayfield")
        vm.onConfirmChange("fielddayfield")
        vm.onBirthDateChange(BirthDate("07", "11", "1996"))
        compose.mainClock.advanceTimeBy(FRAMES)
        press("join.commit.action")
        compose.mainClock.advanceTimeBy(FRAMES)
        assertThat(vm.state.value.inFlight).isTrue()
    }

    private fun noAnswerComes() {
        answer.complete(Outcome.Failed(IOException("offline")))
        compose.waitForIdle()
        compose.mainClock.advanceTimeBy(FRAMES)
        assertThat(vm.state.value.inFlight).isFalse()
    }

    @Test
    fun everyWayOutAnswersInsideTheFirst200ms() {
        show()
        for ((path, asked) in controls) {
            left.clear()
            createAccount()
            press(path)
            assertWithMessage(path).that(left).containsExactly(asked)
            noAnswerComes()
        }
        left.clear()
        createAccount()
        systemBack()
        assertThat(left).containsExactly(SYSTEM_BACK)
    }

    @Test
    fun everyControlRefusesFrom200msUntilTheAnswerAndNeverDims() {
        show()
        createAccount()
        compose.mainClock.advanceTimeBy(PAST_THE_HOLD)
        for (path in controls.keys) {
            compose.onNodeWithTag(path, useUnmergedTree = true).assertIsEnabled()
            press(path)
            assertWithMessage(path).that(left).isEmpty()
        }
        noAnswerComes()
        press("join.header.back")
        assertThat(left).containsExactly("back")
    }

    @Test
    fun systemBackRefusesFrom200msUntilTheAnswer() {
        show()
        createAccount()
        compose.mainClock.advanceTimeBy(PAST_THE_HOLD)
        systemBack()
        assertThat(left).isEmpty()
        noAnswerComes()
        systemBack()
        assertThat(left).containsExactly(SYSTEM_BACK)
    }

    private companion object {
        const val SYSTEM_BACK = "systemBack"

        /** A few frames: enough for a state to reach the screen, well inside 200ms. */
        const val FRAMES = 48L
        const val PAST_THE_HOLD = 300L
    }
}
