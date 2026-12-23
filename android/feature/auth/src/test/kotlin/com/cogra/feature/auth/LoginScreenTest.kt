package com.cogra.feature.auth

import androidx.activity.compose.LocalOnBackPressedDispatcherOwner
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasProgressBarRangeInfo
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performSemanticsAction
import com.cogra.domain.ErrorCode
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * SignIn.md and SignIn.jsx against the drawn screen, on the board's own phone
 * (390 wide). Tags are the registered `signIn.*` paths, except the email
 * input, `Forgot password?` and `Browse the feed`, which keep the tags the
 * app's navigation tests press.
 */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w390dp-h900dp")
class LoginScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private val filled = LoginUiState(email = "a@b.c", password = "x")
    private val waits = "Waiting for your email and password"

    private var back = 0
    private var submits = 0
    private val left = mutableListOf<String>()
    private lateinit var pressSystemBack: () -> Unit

    private fun render(
        state: LoginUiState,
        onForgetOnSignOutChange: (Boolean) -> Unit = {},
        onBack: (() -> Unit)? = { back++ },
    ) {
        compose.setContent {
            val dispatcher = LocalOnBackPressedDispatcherOwner.current!!.onBackPressedDispatcher
            pressSystemBack = dispatcher::onBackPressed
            LoginScreen(
                state = state,
                onEmailChange = {},
                onPasswordChange = {},
                onForgetOnSignOutChange = onForgetOnSignOutChange,
                onSubmit = { submits++ },
                onForgotPassword = { left += "forgot" },
                onJoin = { left += "invite" },
                onBrowse = { left += "browse" },
                onBack = onBack,
            )
        }
    }

    private fun tag(path: String) = compose.onNodeWithTag(path, useUnmergedTree = true)

    private fun top(path: String): Float = tag(path).fetchSemanticsNode().positionInRoot.y

    private fun press(path: String) = compose.onNodeWithTag(path).performScrollTo().performClick()

    // SignIn.jsx, jakob N6 — the full head stands behind the header, and the
    // body is a sheet 236 below the 48dp header, its title 24 inside it.
    @Test
    fun theFullHeadStandsBehindTheHeaderAndTheFormIsASheetOverItsFoot() {
        render(LoginUiState())
        assertThat(top("entry_head")).isEqualTo(0f)
        assertThat(top("signIn.header")).isEqualTo(0f)
        assertThat(top("signIn.title")).isWithin(1f).of(48f + 236f + 24f)
        tag("signIn.title").assertTextEquals("Sign in to CoGra")
        assertThat(tag("signIn.title").fetchSemanticsNode().positionInRoot.x).isEqualTo(24f)
    }

    // SignIn.md:99 — the drawing and the wordmark are hidden from assistive technology.
    @Test
    fun theHeadSaysNothingToAScreenReader() {
        render(LoginUiState())
        tag("entry_head").assert(SemanticsMatcher.keyIsDefined(SemanticsProperties.HideFromAccessibility))
        assertThat(tag("entry_head").fetchSemanticsNode().children).isEmpty()
        compose.onAllNodes(hasText("co"), useUnmergedTree = true).assertCountEquals(0)
    }

    // SignIn.jsx — fields, box, commit, then the three text rows; the app
    // carries no download row (SignIn.md:23).
    @Test
    fun theFormReadsInTheBoardsOrder() {
        render(LoginUiState())
        val order = listOf(
            "signIn.title",
            "login_email",
            "signIn.password",
            "signIn.forget",
            "signIn.commit.action",
            "login_forgot",
            "signIn.invite",
            "login_browse",
        )
        assertThat(order.map(::top)).isInStrictOrder()
        compose.onNodeWithTag("login_forgot").assertTextEquals("Forgot password?")
        compose.onNodeWithTag("signIn.invite").assertTextEquals("New here? Enter your invite")
        compose.onNodeWithTag("login_browse").assertTextEquals("Just looking? Browse the feed →")
        compose.onNode(hasText("APK", substring = true)).assertDoesNotExist()
    }

    // SignIn.md:97 — as the signed-out first screen it has no header arrow.
    @Test
    fun theFirstScreenHasNoArrow() {
        render(LoginUiState(), onBack = null)
        compose.onNodeWithTag("signIn.header.back").assertDoesNotExist()
    }

    @Test
    fun theArrowGoesBack() {
        render(LoginUiState())
        compose.onNodeWithTag("signIn.header.back").performClick()
        assertThat(back).isEqualTo(1)
    }

    // SignIn.md:87 — disabled, no line above it, the reason spoken.
    @Test
    fun signInWaitsOnBothFieldsAndSpeaksWhatItWaitsFor() {
        render(filled.copy(password = ""))
        compose.onNodeWithTag("signIn.commit.action")
            .assertIsNotEnabled()
            .assert(SemanticsMatcher.expectValue(SemanticsProperties.StateDescription, waits))
        compose.onNode(hasText(waits), useUnmergedTree = true).assertDoesNotExist()
    }

    // SignIn.md:89 — both fields hold a character: it wakes and the description goes.
    @Test
    fun signInWakesOnceBothFieldsHoldACharacter() {
        render(filled)
        compose.onNodeWithTag("signIn.commit.action")
            .assertIsEnabled()
            .assert(SemanticsMatcher.keyNotDefined(SemanticsProperties.StateDescription))
    }

    // SignIn.md:69 — the line stands above Sign in, which stays the retry.
    @Test
    fun aRefusalStandsAboveSignIn() {
        render(filled.copy(error = ErrorCode.INVALID_CREDENTIALS))
        tag("signIn.fault").assertTextEquals("That email and password don't match.")
        assertThat(top("signIn.fault")).isLessThan(top("signIn.commit.action"))
        compose.onNodeWithTag("signIn.commit.action").assertIsEnabled()
    }

    // SignIn.md:71 — the login backoff.
    @Test
    fun aRateLimitedRefusalRendersTheBackoffCopy() {
        render(filled.copy(error = ErrorCode.RATE_LIMITED))
        tag("signIn.fault").assertTextEquals("Too many tries in a row. Wait a moment, then try again.")
    }

    // SignIn.md:75.
    @Test
    fun noAnswerSaysItDidntSend() {
        render(filled.copy(transportFailed = true))
        tag("signIn.fault").assertTextEquals("That didn't send. Try again.")
    }

    // SignIn.md:77 — INTERNAL, or a BAD_INPUT naming no field.
    @Test
    fun anInternalAnswerSaysItDidntGoThrough() {
        render(filled.copy(error = ErrorCode.INTERNAL))
        tag("signIn.fault").assertTextEquals("That didn't go through. Try again.")
    }

    @Test
    fun thePasswordFieldCarriesItsVisibilityToggle() {
        render(LoginUiState())
        compose.onNodeWithTag("signIn.password.reveal").assertExists()
    }

    // SignIn.md:37-41, 81 — a second press is refused undimmed; Signing in…
    // from 200ms, still at 5s, and never a spinner.
    @Test
    fun signInRefusesASecondPressAndReadsSigningInFrom200Ms() {
        compose.mainClock.autoAdvance = false
        render(filled.copy(inProgress = true))
        compose.mainClock.advanceTimeBy(100)
        compose.onNode(hasText("Sign in"), useUnmergedTree = true).assertExists()
        compose.mainClock.advanceTimeBy(150)
        compose.onNode(hasText("Signing in…"), useUnmergedTree = true).assertExists()
        compose.mainClock.advanceTimeBy(5_000)
        compose.onNode(hasText("Signing in…"), useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("signIn.commit.action").assertIsEnabled()
            .performSemanticsAction(SemanticsActions.OnClick)
        assertThat(submits).isEqualTo(0)
        compose.onNode(hasProgressBarRangeInfo(ProgressBarRangeInfo.Indeterminate)).assertDoesNotExist()
    }

    // SignIn.md:83 — the ways out hold from 200ms after the press, system Back with them.
    @Test
    fun theWaysOutHoldWhileSignInWaits() {
        compose.mainClock.autoAdvance = false
        render(filled.copy(inProgress = true))
        val ways = listOf("login_forgot", "signIn.invite", "login_browse", "signIn.header.back")
        compose.mainClock.advanceTimeBy(100)
        ways.forEach { compose.onNodeWithTag(it).performSemanticsAction(SemanticsActions.OnClick) }
        assertThat(left).containsExactly("forgot", "invite", "browse").inOrder()
        assertThat(back).isEqualTo(1)
        compose.mainClock.advanceTimeBy(200)
        ways.forEach { compose.onNodeWithTag(it).assertIsEnabled().performSemanticsAction(SemanticsActions.OnClick) }
        compose.runOnUiThread { pressSystemBack() }
        assertThat(left).hasSize(3)
        assertThat(back).isEqualTo(1)
    }

    @Test
    fun theDontRememberRowIsOneAccessibleToggle() {
        // The row carries the toggle semantics (checkbox role, off by
        // default) and tapping it reports the flip — the documented
        // checkbox-with-label pattern.
        var reported: Boolean? = null
        render(LoginUiState(), onForgetOnSignOutChange = { reported = it })
        compose.onNodeWithTag("signIn.forget").assertIsOff()
        press("signIn.forget")
        assertThat(reported).isTrue()
    }

    @Test
    fun theDontRememberRowRendersItsState() {
        render(LoginUiState(forgetOnSignOut = true))
        compose.onNodeWithTag("signIn.forget").assertIsOn()
    }

    @Test
    fun theEntryCarriesItsThreeWaysOut() {
        render(LoginUiState())
        press("login_forgot")
        press("signIn.invite")
        press("login_browse")
        assertThat(left).containsExactly("forgot", "invite", "browse").inOrder()
    }

    // SignIn.md:85 — on a short phone the page scrolls to its last row.
    @Test
    @Config(qualifiers = "w320dp-h470dp")
    fun onAShortPhoneThePageScrollsToItsLastRow() {
        render(LoginUiState())
        press("login_browse")
        assertThat(left).containsExactly("browse")
    }
}
