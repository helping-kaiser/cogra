// THE DEAD LOCK'S NOTICE AT THE FEED'S HEAD (FeedLockLost.jsx, FeedLockLost.md):
// the security notice's vehicle in the app's words, read off the board itself,
// `Got it` its one control, standing after the security notice; and the words
// chosen by the account's recovery code, never guessed. Fakes only: no lock is
// made or lost here.

package com.cogra.feature.home

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.width
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.io.File

@RunWith(RobolectricTestRunner::class)
class LockLostNoticeTest {

    @get:Rule
    val compose = createComposeRule()

    /** The board, from this module's directory (android/feature/home). */
    private val board = File("../../../design/designs/canonical/screens/FeedLockLost.jsx").readText()

    private val noCodeTitle = "Your key is gone for good"
    private val noCodeBody = "This app held the only copy of your key, and it has no recovery code. " +
        "Its lock can't be opened anymore. Your key, your draft and any opinions you kept pending here are gone " +
        "— no one, including CoGra, can bring them back."
    private val madeTitle = "What you kept here is gone"
    private val madeBody = "Your draft and any opinions you kept pending here were locked, and that lock can't " +
        "be opened anymore, so they're gone."

    private fun render(code: LockLostCode, onGotIt: () -> Unit = {}) {
        compose.setContent {
            Box(Modifier.width(360.dp)) {
                StatusBanners(
                    state = HomeUiState(loading = false),
                    onResendEmailChange = {},
                    onResend = {},
                    onResumePending = {},
                    onStartKeyCeremony = {},
                    securityNotice = { SecurityNoticeCard(onChangePassword = {}, onGotIt = {}) },
                    lockLostNotice = { LockLostNotice(code, onGotIt) },
                )
            }
        }
        compose.waitForIdle()
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    @Test
    fun withNoRecoveryCodeTheNoticeSaysTheKeyIsGoneInTheAppsWords() {
        // FeedLockLost.md:9, :11 (Its lock: jakob 2026-12-07, point 5); the board's own words.
        assertThat(board).contains(noCodeTitle)
        assertThat(board).contains(noCodeBody)
        render(LockLostCode.NONE)
        node("feed.lockLostNotice.title").assertTextEquals(noCodeTitle)
        node("feed.lockLostNotice.body").assertTextEquals(noCodeBody)
        // No cause is named in the no-code body (FeedLockLost.md:11, jakob 2026-12-04, question 28 (b)).
        assertThat(noCodeBody).doesNotContain("signed out from another device")
    }

    @Test
    fun withARecoveryCodeTheNoticeSaysWhatWasKeptHereIsGone() {
        // FeedLockLost.md:17 (jakob 2026-12-09): no cause is named with a code either.
        assertThat(board).contains(madeTitle)
        assertThat(board).contains(madeBody)
        render(LockLostCode.MADE)
        node("feed.lockLostNotice.title").assertTextEquals(madeTitle)
        node("feed.lockLostNotice.body").assertTextEquals(madeBody)
    }

    @Test
    fun gotItIsTheCardsOneControlAndPutsItAway() {
        var gotIt = 0
        render(LockLostCode.NONE, onGotIt = { gotIt++ })
        // FeedLockLost.md:17: `Got it` alone, and no other control.
        val clickable = compose.onAllNodes(
            SemanticsMatcher.keyIsDefined(SemanticsActions.OnClick) and
                hasAnyAncestor(hasTestTag("feed.lockLostNotice")),
            useUnmergedTree = true,
        ).fetchSemanticsNodes()
        assertThat(clickable).hasSize(1)
        compose.onNodeWithTag("feed.lockLostNotice.dismiss").assertTextEquals("Got it").performClick()
        assertThat(gotIt).isEqualTo(1)
    }

    @Test
    fun theNoticeStandsAfterTheSecurityNotice() {
        // FeedLockLost.md:7: after feed.securityNotice when both are due.
        render(LockLostCode.NONE)
        val security = compose.onAllNodes(hasTestTag(SECURITY_NOTICE_TAG), useUnmergedTree = true)
            .fetchSemanticsNodes().single().boundsInRoot
        val lost = compose.onAllNodes(hasTestTag("feed.lockLostNotice"), useUnmergedTree = true)
            .fetchSemanticsNodes().single().boundsInRoot
        assertThat(lost.top).isAtLeast(security.bottom)
    }

    @Test
    fun noNoticeOnTheOwnProfile() {
        compose.setContent {
            StatusBanners(
                state = HomeUiState(loading = false),
                onResendEmailChange = {},
                onResend = {},
                onResumePending = {},
                onStartKeyCeremony = {},
                application = ApplicationCardActions(surface = ApplicationSurface.PROFILE),
                lockLostNotice = { LockLostNotice(LockLostCode.NONE) {} },
            )
        }
        assertThat(
            compose.onAllNodes(hasTestTag("feed.lockLostNotice"), useUnmergedTree = true).fetchSemanticsNodes(),
        ).isEmpty()
    }
}
