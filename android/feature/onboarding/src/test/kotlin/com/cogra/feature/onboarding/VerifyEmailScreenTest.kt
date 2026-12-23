package com.cogra.feature.onboarding

import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * VerifiedApp.md and VerifyExpired.md line by line against their screens, on
 * the registered `verify` paths (nodes.json `VerifiedApp`, `VerifyExpired`).
 */
@RunWith(RobolectricTestRunner::class)
class VerifyEmailScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private fun tag(path: String) = compose.onNodeWithTag(path)

    private fun shown(path: String) =
        compose.onAllNodesWithTag(path, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()

    // -- VerifiedApp --

    /** VerifiedApp.md:5-7 — no field, no header; the mark, the heading and the one way on. */
    @Test
    fun theLandingIsTheMarkTheHeadingAndGoToTheFeed() {
        var pressed = 0
        compose.setContent { VerifiedAppScreen(signedIn = true, onOnward = { pressed++ }) }
        assertThat(shown("verify.mark")).isTrue()
        tag("verify.title").assertTextEquals("Email verified")
        tag("verify.onward").assertTextEquals("Go to the feed").performClick()
        assertThat(pressed).isEqualTo(1)
        assertThat(shown("verify.body")).isFalse()
        assertThat(shown("verify.fault:limited")).isFalse()
    }

    /** VerifiedApp.jsx: the mark, the heading and the way on, centred on the screen. */
    @Test
    fun theLandingStandsCentred() {
        compose.setContent { VerifiedAppScreen(signedIn = false, onOnward = {}) }
        val mark = compose.onNodeWithTag("verify.mark", useUnmergedTree = true).fetchSemanticsNode().boundsInRoot
        val onward = tag("verify.onward").fetchSemanticsNode().boundsInRoot
        val screen = compose.onRoot().fetchSemanticsNode().boundsInRoot
        assertThat((mark.top + onward.bottom) / 2).isWithin(CENTRE).of(screen.center.y)
    }

    /** VerifiedApp.md:13 — with no session the way on reads Sign in. */
    @Test
    fun withNoSessionTheWayOnReadsSignIn() {
        compose.setContent { VerifiedAppScreen(signedIn = false, onOnward = {}) }
        tag("verify.onward").assertTextEquals("Sign in")
    }

    /** VerifiedApp.md:27 — the rate limit's line over Retry, and NEVER the mark or the heading. */
    @Test
    fun aLimitedCheckLeadsWithItsLineOverRetry() {
        var retried = 0
        compose.setContent { VerifyCheckFaultScreen(limited = true, onRetry = { retried++ }) }
        assertThat(shown("verify.fault:limited")).isTrue()
        tag("verify_fault_line").assertTextEquals("Too many tries. Wait a little, then try again.")
        tag("verify.fault.retry").assertTextEquals("Retry").performClick()
        assertThat(retried).isEqualTo(1)
        assertThat(shown("verify.mark")).isFalse()
        assertThat(shown("verify.title")).isFalse()
    }

    /** VerifiedApp.md:29 — no answer: the reset link's own line. */
    @Test
    fun aCheckWithNoAnswerLeadsWithTheResetLinksLine() {
        compose.setContent { VerifyCheckFaultScreen(limited = false, onRetry = {}) }
        assertThat(shown("verify.fault:fault")).isTrue()
        tag("verify_fault_line").assertTextEquals("Can't reach the server — this link can't be checked right now.")
    }

    // -- VerifyExpired --

    private fun expired(
        state: VerifyEmailUiState = VerifyEmailUiState(check = VerifyCheck.Expired),
        signedIn: Boolean = true,
        slow: Boolean = false,
    ) {
        compose.setContent {
            VerifyExpiredScreen(
                state = state,
                signedIn = signedIn,
                resendingSlow = slow,
                onEmailChange = {},
                onResend = {},
                onOnward = {},
            )
        }
    }

    /** VerifyExpired.md:5-11 — the heading, the paragraph, Resend the link over Go to the feed; no mark. */
    @Test
    fun theDeadLinkPageSaysSoAndOffersTheResend() {
        expired()
        tag("verify.title").assertTextEquals("This link doesn't work anymore")
        tag("verify.body").assertTextEquals(
            "It may have expired or already been used. If your account is still waiting on its email, " +
                "the new link picks it back up.",
        )
        tag("verify.resend").assertTextEquals("Resend the link")
        tag("verify.onward").assertTextEquals("Go to the feed")
        assertThat(shown("verify.mark")).isFalse()
        // VerifyExpired.md:39 — the status line stands only after a press.
        assertThat(shown(VERIFY_RESENT_TAG)).isFalse()
    }

    /** VerifyExpired.md:13, :21 — no session: Sign in, and the Email field once Resend was pressed. */
    @Test
    fun signedOutTheWayOnIsSignInAndTheFieldStandsOncePressed() {
        expired(VerifyEmailUiState(check = VerifyCheck.Expired, emailFieldOpen = true), signedIn = false)
        tag("verify.onward").assertTextEquals("Sign in")
        assertThat(shown(VERIFY_EMAIL_TAG)).isTrue()
    }

    /** VerifyExpired.md:15, :17 — past 200ms the commit reads Resending the link… and never dims. */
    @Test
    fun aSlowResendReadsItsParticipleUndimmed() {
        expired(VerifyEmailUiState(check = VerifyCheck.Expired, resending = true), slow = true)
        tag("verify.resend").assertTextEquals("Resending the link…").assertIsEnabled()
    }

    /** VerifyExpired.md:35 — signed in, the status line names the address. */
    @Test
    fun theStatusLineNamesTheAccountsAddress() {
        expired(
            VerifyEmailUiState(check = VerifyCheck.Expired, resent = ResendStatus.ToAddress("noor@fieldmail.org")),
        )
        tag(VERIFY_RESENT_TAG).assertTextEquals(
            "If your account is still waiting on its email, a fresh link is on its way to noor@fieldmail.org.",
        )
    }

    /** VerifyExpired.md:37 — signed out, the status line never says whether the address has an account. */
    @Test
    fun theStatusLineWithNoSessionSaysNothingOfTheAddress() {
        expired(VerifyEmailUiState(check = VerifyCheck.Expired, resent = ResendStatus.ToAnyone), signedIn = false)
        tag(VERIFY_RESENT_TAG).assertTextEquals(
            "If that address has an account still waiting on its email, a fresh link is on its way.",
        )
    }

    /** Seam 702 — the mail limit's line above Resend the link, which stays. */
    @Test
    fun aResendOverTheLimitReadsTheMailLimitsLine() {
        expired(VerifyEmailUiState(check = VerifyCheck.Expired, resendFault = R.string.verify_mail_limit))
        tag(VERIFY_RESEND_FAULT_TAG).assertTextEquals("Limit reached for now. Try again in a little while.")
        tag("verify.resend").assertTextEquals("Resend the link")
    }

    /** VerifyExpired.md:25 — no answer: the line above Resend the link, which stays the retry. */
    @Test
    fun aResendWithNoAnswerSaysSoAboveTheButton() {
        expired(VerifyEmailUiState(check = VerifyCheck.Expired, resendFault = R.string.verify_not_sent))
        tag(VERIFY_RESEND_FAULT_TAG).assertTextEquals("That didn't send. Try again.")
        tag("verify.resend").assertTextEquals("Resend the link")
    }

    private companion object {
        /** The way on answers at 48, 4 past its pill, so the drawn block sits up to 2dp off its measured one. */
        const val CENTRE = 3f
    }
}
