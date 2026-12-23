// The account deletion's screens under Robolectric, bound to the registered
// `deleteAccount.*` paths (nodes.json "DeleteAccount", "DeleteAccountMail",
// "DeleteAccountPending", "DeleteAccountConfirmed").

package com.cogra.feature.settings

import androidx.compose.ui.test.assertIsOff
import androidx.compose.ui.test.assertIsOn
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import com.cogra.domain.deletion.AccountDeletion
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import com.cogra.core.designsystem.R as DesignR

@RunWith(RobolectricTestRunner::class)
class DeletionScreensTest {

    @get:Rule
    val compose = createComposeRule()

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    /** A button reads its label from the child it merges, so it is asserted on the merged tree. */
    private fun button(tag: String) = compose.onNodeWithTag(tag)

    private fun request(state: DeleteAccountUiState, onSend: () -> Unit = {}, onDeleteNow: () -> Unit = {}) {
        compose.setContent {
            DeleteAccountScreen(state, onBack = {}, onToggleSweep = {}, onSend = onSend, onDeleteNow = onDeleteNow)
        }
    }

    // ------------------------------------------------------- the request

    @Test
    fun `the_members_request_says_what_goes_and_what_stays_and_sends_the_link`() {
        var sent = 0
        request(DeleteAccountUiState(case = DeleteAccountCase.MEMBER), onSend = { sent++ })
        node("deleteAccount.title").assertTextEquals("Delete account")
        node("deleteAccount.body").assertTextEquals(
            "This takes your name off CoGra. What you signed stays on the graph, because it is other " +
                "people's record as much as yours — what goes is everything that says it was you.",
        )
        node("deleteAccount.goes.label").assertTextEquals("What goes")
        node("deleteAccount.stays.label").assertTextEquals("What stays")
        node("deleteAccount.sweep").assertIsOff()
        node("deleteAccount.sweep.label").assertTextEquals("Also remove what I posted")
        button("deleteAccount.commit:member").performScrollTo().assertTextEquals("Send the confirmation link")
            .performClick()
        assertThat(sent).isEqualTo(1)
        node("deleteAccount.note").assertExists()
        button("deleteAccount.commit:applicant").assertDoesNotExist()
    }

    /** DeleteAccount.md, the note's two readings and the words of what goes. */
    @Test
    fun `the_note_names_the_recovery_code_only_where_one_exists`() {
        val case = DeleteAccountCase.MEMBER
        request(DeleteAccountUiState(case = case, hasRecoveryCode = true))
        node("deleteAccount.note").assertTextEquals(
            "Nothing is deleted until you open that link. After that it runs in seven days, and you can cancel " +
                "from any device until it does. Your recovery code stops working once the account is gone.",
        )
        compose.onNodeWithText(
            "Your sessions, and what this account kept for you alone: saved items, hidden accounts, what you " +
                "have read, your notifications.",
            useUnmergedTree = true,
        ).assertExists()
        node("deleteAccount.sweepHint").assertTextEquals(
            "The words and pictures go out of your posts and comments, each leaving its mark.",
        )
    }

    @Test
    fun `an_account_without_a_recovery_code_reads_nothing_of_one`() {
        request(DeleteAccountUiState(case = DeleteAccountCase.MEMBER))
        node("deleteAccount.note").assertTextEquals(
            "Nothing is deleted until you open that link. After that it runs in seven days, and you can cancel " +
                "from any device until it does.",
        )
    }

    @Test
    fun `a_ticked_sweep_reads_ticked`() {
        request(DeleteAccountUiState(case = DeleteAccountCase.MEMBER, includeContent = true))
        node("deleteAccount.sweep").assertIsOn()
    }

    @Test
    fun `a_send_with_no_answer_stands_its_line_above_the_commit`() {
        request(DeleteAccountUiState(case = DeleteAccountCase.MEMBER, fault = R.string.network_error))
        node("deleteAccount.commit_fault").performScrollTo()
            .assertTextEquals("That didn't send. Try again.")
        button("deleteAccount.commit:member").assertTextEquals("Send the confirmation link")
    }

    @Test
    fun `the_applicants_case_deletes_at_once_and_draws_none_of_the_members_parts`() {
        var deleted = 0
        request(DeleteAccountUiState(case = DeleteAccountCase.APPLICANT), onDeleteNow = { deleted++ })
        node("deleteAccount.body")
            .assertTextEquals("Nothing has landed yet — deleting removes your application and your account right away.")
        button("deleteAccount.commit:applicant").assertTextEquals("Delete my account").performClick()
        assertThat(deleted).isEqualTo(1)
        node("deleteAccount.goes").assertDoesNotExist()
        node("deleteAccount.stays").assertDoesNotExist()
        node("deleteAccount.sweep").assertDoesNotExist()
        node("deleteAccount.note").assertDoesNotExist()
        button("deleteAccount.commit:member").assertDoesNotExist()
    }

    @Test
    fun `a_spent_mail_limit_stands_its_line_above_the_commit`() {
        // DeleteAccount.md:25 (round 87): a limit that is not a retry.
        request(DeleteAccountUiState(case = DeleteAccountCase.MEMBER, fault = DesignR.string.limit_reached_for_now))
        node("deleteAccount.commit_fault").performScrollTo()
            .assertTextEquals("Limit reached for now. Try again in a little while.")
        button("deleteAccount.commit:member").assertTextEquals("Send the confirmation link")
    }

    @Test
    fun `the_applicants_delete_in_flight_reads_deleting_my_account`() {
        // ER-G12, DeleteAccount.md:49 — past the participle delay, in its own place.
        request(DeleteAccountUiState(case = DeleteAccountCase.APPLICANT, inFlight = true))
        compose.mainClock.advanceTimeBy(500)
        button("deleteAccount.commit:applicant").assertTextEquals("Deleting my account…")
    }

    @Test
    fun `no_case_is_drawn_before_the_path_is_read`() {
        request(DeleteAccountUiState())
        button("deleteAccount.commit:member").assertDoesNotExist()
        button("deleteAccount.commit:applicant").assertDoesNotExist()
    }

    // ----------------------------------------------------------- the mail

    @Test
    fun `the_mail_screen_names_the_address_and_offers_resend`() {
        var resent = 0
        compose.setContent {
            DeleteAccountMailScreen(
                DeleteAccountMailUiState(email = "sol@solferreira.art"),
                onBack = {},
                onResend = { resent++ },
            )
        }
        node("deleteAccount.title").assertTextEquals("Check your mail")
        node("deleteAccount.body").assertTextEquals(
            "We sent a link to sol@solferreira.art. Opening it confirms the deletion and starts the seven days.",
        )
        node("deleteAccount.note").assertExists()
        button("deleteAccount.resend").assertTextEquals("Resend the link").performClick()
        assertThat(resent).isEqualTo(1)
    }

    // -------------------------------------------------------- the grace

    @Test
    fun `the_grace_page_states_the_deadline_in_full_with_cancel`() {
        var canceled = 0
        compose.setContent {
            DeleteAccountPendingScreen(
                DeleteAccountPendingUiState(
                    deletion = AccountDeletion(NOW.plusSeconds(6 * 86_400), includesContent = false),
                    now = NOW,
                ),
                onBack = {},
                onCancel = { canceled++ },
            )
        }
        node("deleteAccount.title").assertTextEquals("Delete account")
        node("deleteAccount.body").assertTextEquals(
            "Your account is deleted in 6 days, on 13.10.2026. Until then nothing has changed, " +
                "and canceling keeps everything as it is.",
        )
        button("deleteAccount.cancel").assertTextEquals("Cancel").performClick()
        assertThat(canceled).isEqualTo(1)
    }

    // ------------------------------------------------------ the landing

    private fun landing(deletion: AccountDeletion, signedIn: Boolean, onward: () -> Unit = {}) {
        compose.setContent {
            DeleteAccountConfirmedScreen(
                DeleteAccountConfirmedUiState(landing = ConfirmedLanding.Confirmed(deletion), now = NOW),
                signedIn = signedIn,
                onToggleSweep = {},
                onAdd = {},
                onRetry = {},
                onGoToFeed = onward,
                onSignIn = onward,
            )
        }
    }

    @Test
    fun `the_landing_states_the_seven_days_and_offers_the_sweep_signed_in`() {
        var onward = 0
        landing(AccountDeletion(NOW.plusSeconds(7 * 86_400), includesContent = false), signedIn = true) { onward++ }
        node("deleteAccount.title").assertTextEquals("Your account is deleted in 7 days")
        node("deleteAccount.body")
            .assertTextEquals("That's 14.10.2026. Until then nothing changes, and you can cancel from any device.")
        node("deleteAccount.sweep").assertIsOff()
        button("deleteAccount.add").assertTextEquals("Add it to the deletion")
        button("deleteAccount.onward").performScrollTo().assertTextEquals("Go to the feed").performClick()
        assertThat(onward).isEqualTo(1)
        node("delete_confirmed_signed_out").assertDoesNotExist()
    }

    @Test
    fun `with_the_sweep_in_the_heading_names_it_and_nothing_is_offered`() {
        landing(AccountDeletion(NOW.plusSeconds(7 * 86_400), includesContent = true), signedIn = true)
        node("deleteAccount.title").assertTextEquals("Your account and everything you posted are deleted in 7 days")
        node("deleteAccount.sweep").assertDoesNotExist()
        button("deleteAccount.add").assertDoesNotExist()
    }

    @Test
    fun `signed_out_one_quiet_line_says_the_link_was_enough_and_the_way_on_is_sign_in`() {
        landing(AccountDeletion(NOW.plusSeconds(7 * 86_400), includesContent = false), signedIn = false)
        node("delete_confirmed_signed_out").performScrollTo()
            .assertTextEquals("You're not signed in here, and you don't need to be — the link was the proof.")
        button("deleteAccount.onward").assertTextEquals("Sign in")
    }

    // -------------------------------------------------- the dead link (ER-G1)

    private fun deadLanding(signedIn: Boolean, onBackToSettings: () -> Unit = {}, onSignIn: () -> Unit = {}) {
        compose.setContent {
            DeleteAccountConfirmedScreen(
                DeleteAccountConfirmedUiState(landing = ConfirmedLanding.Dead, now = NOW),
                signedIn = signedIn,
                onToggleSweep = {},
                onAdd = {},
                onRetry = {},
                onGoToFeed = {},
                onSignIn = onSignIn,
                onBackToSettings = onBackToSettings,
            )
        }
    }

    @Test
    fun `a_dead_link_signed_in_says_so_and_goes_back_to_settings`() {
        var back = 0
        deadLanding(signedIn = true, onBackToSettings = { back++ })
        node("deleteAccount.title").assertTextEquals("This link doesn't work anymore")
        node("deleteAccount.body").assertTextEquals(
            "It may have been used already, or a newer request replaced it. " +
                "If you still mean to delete your account, ask again from settings.",
        )
        button("deleteAccount.onward").assertTextEquals("Back to settings").performClick()
        assertThat(back).isEqualTo(1)
        // No mark, no Resend, no signed-out line (DeleteLinkExpired.md:11).
        node("delete_confirmed_signed_out").assertDoesNotExist()
        button("deleteAccount.add").assertDoesNotExist()
    }

    @Test
    fun `a_dead_link_signed_out_offers_sign_in`() {
        var signIn = 0
        deadLanding(signedIn = false, onSignIn = { signIn++ })
        button("deleteAccount.onward").assertTextEquals("Sign in").performClick()
        assertThat(signIn).isEqualTo(1)
    }
}
