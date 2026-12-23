package com.cogra.feature.onboarding

import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.cogra.domain.AuthTokens
import com.cogra.domain.BirthDate
import com.cogra.domain.InviterView
import com.cogra.domain.Outcome
import com.cogra.domain.identity.Register
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ThrowingOnboardingRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.GraphicsMode
import java.io.IOException

/**
 * The join form's two legal doors (Join.md:107, 109), pressed where their words
 * stand: a door is a run of words in its line, so the layout needs native
 * graphics to give it any width.
 */
@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class JoinLegalDoorsTest {

    @get:Rule
    val compose = createComposeRule()

    private val answer = CompletableDeferred<Outcome<AuthTokens>>()
    private val held = object : ThrowingOnboardingRepository() {
        override suspend fun register(
            inviteLink: String,
            handle: String,
            email: String,
            password: String,
            dateOfBirth: String,
            deviceLabel: String?,
        ): Outcome<AuthTokens> = answer.await()
    }
    private val vm = JoinViewModel(Register(held, FakeTokenStore()), JoinDraft())
    private val opened = mutableListOf<String>()

    private fun show() = compose.setContent {
        JoinRoute(
            inviteId = "0d9e4a71-2f4b-4a1e-9c53-8d54f0a3b2c1",
            inviter = InviterView(handle = "mira", displayName = "Mira Voss"),
            onBack = {},
            onAbout = {},
            onTerms = { opened += "terms" },
            onPrivacy = { opened += "privacy" },
            onSignIn = {},
            onSpent = {},
            onCreated = {},
            viewModel = vm,
        )
    }

    private fun press(path: String) =
        compose.onNodeWithTag(path, useUnmergedTree = true).performScrollTo().performClick()

    @Test
    fun eachDoorOpensItsOwnPage() {
        show()
        press("join.terms.open")
        assertThat(opened).containsExactly("terms")
        press("join.privacy.open")
        assertThat(opened).containsExactly("terms", "privacy").inOrder()
    }

    @Test
    fun theDoorsRefuseAPressWhileTheAccountIsBeingMade() {
        show()
        vm.onHandleChange("noor")
        vm.onEmailChange("noor@fieldmail.org")
        vm.onPasswordChange("fielddayfield")
        vm.onConfirmChange("fielddayfield")
        vm.onBirthDateChange(BirthDate("07", "11", "1996"))
        press("join.commit.action")
        compose.waitForIdle()
        compose.mainClock.advanceTimeBy(300)
        assertThat(vm.state.value.inFlight).isTrue()
        press("join.terms.open")
        press("join.privacy.open")
        assertThat(opened).isEmpty()

        answer.complete(Outcome.Failed(IOException("offline")))
        compose.waitForIdle()
        press("join.terms.open")
        assertThat(opened).containsExactly("terms")
    }
}
