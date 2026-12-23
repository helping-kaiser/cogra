package com.cogra.feature.onboarding

import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.cogra.core.designsystem.v2.atom.LegalDoorPage
import com.cogra.core.designsystem.v2.atom.LegalDoorsHost
import com.cogra.core.designsystem.v2.atom.LocalLegalDoors
import com.cogra.domain.InviterView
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
 * The three legal doors on the join's and the mail link's screens
 * (InviteEntry.md:49, Join.md:133, JoinInvalid.md:51, VerifiedApp.md:35, VerifyExpired.md:59).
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

    private fun entry(state: InviteEntryUiState): @Composable () -> Unit = {
        InviteEntryScreen(state, {}, {}, {}, {})
    }

    private fun join(state: JoinUiState): @Composable () -> Unit = {
        JoinScreen(state, InviterView(handle = "mira", displayName = "Mira Voss"), {}, {}, {}, {})
    }

    private val expired: @Composable () -> Unit = {
        VerifyExpiredScreen(VerifyEmailUiState(check = VerifyCheck.Expired), false, false, {}, {}, {})
    }

    private val landings = mapOf<String, @Composable () -> Unit>(
        "VerifiedApp" to drawn { VerifiedAppScreen(signedIn = false, onOnward = {}) },
        "VerifyExpired" to expired,
    )

    @Test
    fun everyBoardsDoorsStandAndOpen() = everyDoorStandsAndOpens(
        mapOf(
            "InviteEntry" to entry(InviteEntryUiState()),
            "InviteEntryError" to entry(InviteEntryUiState(input = "x", notALink = true)),
            "JoinInvalid" to entry(InviteEntryUiState(invalid = true)),
            "Join" to join(JoinUiState()),
            "JoinErrors" to join(JoinUiState(fault = JoinFault.entries.first())),
        ) + landings,
    )

    // VerifiedApp.md:27, :29, :35: the check's faults end with the line as the landing does.
    @Test
    fun theDoorsStandUnderACheckThatFailed() {
        show(mapOf("fault" to drawn { VerifyCheckFaultScreen(limited = false, onRetry = {}) }))
        compose.onNodeWithTag("verify.legal.imprint").assertIsDisplayed().performClick()
        assertThat(opened).containsExactly(LegalDoorPage.IMPRINT)
    }

    @Test
    fun aMailLinksScreenHasNoDoorsForASignedInReader() = noDoorStandsSignedIn(landings)

    // Join.md:137: the notice keeps its own door above the line.
    @Test
    fun theJoinFormsLineStandsUnderItsPrivacyNotice() {
        show(mapOf("Join" to join(JoinUiState())))
        val notice = compose.onNodeWithTag("join.privacy", useUnmergedTree = true).getUnclippedBoundsInRoot()
        val line = compose.onNodeWithTag("join.legal", useUnmergedTree = true).getUnclippedBoundsInRoot()
        assertThat(line.top.value).isAtLeast(notice.bottom.value)
    }

    // InviteEntry.md:33, Join.md:53, VerifyExpired.md:49.
    @Test
    fun theDoorsRefuseAPressWhileTheScreenWaitsOnItsAnswer() {
        val waiting = VerifyEmailUiState(check = VerifyCheck.Expired, resending = true)
        show(
            mapOf(
                "inviteEntry" to entry(InviteEntryUiState(input = "x", inFlight = true)),
                "join" to join(JoinUiState(inFlight = true)),
                "verify" to drawn { VerifyExpiredScreen(waiting, false, resendingSlow = true, {}, {}, {}) },
            ),
        )
        for (name in listOf("inviteEntry", "join", "verify")) {
            board = name
            compose.waitForIdle()
            compose.mainClock.advanceTimeBy(300)
            compose.onNodeWithTag("$name.legal.terms").performClick()
            assertWithMessage(name).that(opened).isEmpty()
        }
    }

    private fun noDoorStandsSignedIn(screens: Map<String, @Composable () -> Unit>) {
        show(screens)
        signedOut = false
        for (name in screens.keys) {
            board = name
            compose.waitForIdle()
            assertWithMessage(name).that(compose.onAllNodesWithText("Imprint").fetchSemanticsNodes()).isEmpty()
        }
    }
}
