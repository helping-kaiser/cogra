package com.cogra.feature.auth

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.hasContentDescription
import androidx.compose.ui.test.hasProgressBarRangeInfo
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.cogra.core.designsystem.v2.atom.LegalDoorPage
import com.cogra.core.designsystem.v2.atom.LegalDoorsHost
import com.cogra.core.designsystem.v2.atom.LocalLegalDoors
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.testing.ThrowingAccountRepository
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import kotlinx.coroutines.CompletableDeferred
import org.json.JSONObject
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.File
import java.io.IOException

/**
 * The reset link's check, before the form stands (ResetNew.md:5-15, :75),
 * through the route a mailed link opens. The clock is the test's own, and each
 * check answers when the test lets it. A tall screen, so nothing has to scroll.
 */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w390dp-h1700dp")
class ResetNewLinkCheckTest {

    @get:Rule
    val compose = createComposeRule()

    /** The tokens asked about, and the answer each ask still waits for. */
    private val asked = mutableListOf<String>()
    private val answers = mutableListOf<CompletableDeferred<Outcome<Boolean>>>()
    private val account = object : ThrowingAccountRepository() {
        override suspend fun passwordResetLinkCheck(token: String): Outcome<Boolean> {
            asked += token
            return CompletableDeferred<Outcome<Boolean>>().also { answers += it }.await()
        }
    }
    private val vm = ResetNewViewModel(account)
    private val opened = mutableListOf<LegalDoorPage>()
    private var expired = 0

    private val live = Outcome.Success(true)
    private val spent = Outcome.Success(false)
    private val noAnswer = Outcome.Failed(IOException("offline"))
    private fun refused(code: ErrorCode) = Outcome.Refused(listOf(UserError(code, code.name)))

    private fun show() {
        compose.mainClock.autoAdvance = false
        compose.setContent {
            CompositionLocalProvider(LocalLegalDoors provides LegalDoorsHost(signedOut = true) { opened += it }) {
                ResetNewRoute(token = TOKEN, onSignIn = {}, onExpired = { expired++ }, onLeave = {}, viewModel = vm)
            }
        }
        advance(FRAMES)
    }

    private fun advance(millis: Long) {
        compose.mainClock.advanceTimeBy(millis)
        compose.waitForIdle()
    }

    private fun answer(outcome: Outcome<Boolean>) {
        answers.last().complete(outcome)
        compose.waitForIdle()
        advance(FRAMES)
    }

    private fun tag(path: String) = compose.onNodeWithTag(path, useUnmergedTree = true)

    private fun stands(tag: String) =
        compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()

    private fun onlyTheDoorsStand() {
        for (path in listOf(LOADING, FAULT, LIMITED, RETRY, "reset.title", "reset.password", "reset.commit")) {
            assertWithMessage(path).that(stands(path)).isFalse()
        }
        tag("reset.legal").assertIsDisplayed()
    }

    private fun theFormStands() {
        tag("reset.title").assertTextEquals("Set a new password")
        tag("reset.password.input").assertIsDisplayed()
        for (path in listOf(LOADING, FAULT, LIMITED, RETRY)) assertWithMessage(path).that(stands(path)).isFalse()
    }

    /** The fault in the form's place: its line over Retry, the doors under both. */
    private fun theFaultStands(fault: String, line: String) {
        val heads = tag(fault).assertIsDisplayed().getUnclippedBoundsInRoot()
        compose.onNodeWithTag(RETRY).assertIsDisplayed().assertTextEquals("Retry")
        tag(LINE).assertTextEquals(line)
        val words = tag(LINE).getUnclippedBoundsInRoot()
        val retry = tag(RETRY).getUnclippedBoundsInRoot()
        assertThat(words.top.value).isWithin(0.5f).of(heads.top.value)
        assertThat(retry.top.value).isAtLeast(words.bottom.value)
        assertThat(tag("reset.legal").getUnclippedBoundsInRoot().top.value).isAtLeast(retry.bottom.value)
        for (path in listOf(LOADING, "reset.title", "reset.password", "reset.commit")) {
            assertWithMessage(path).that(stands(path)).isFalse()
        }
        noHeaderStands()
    }

    // ResetNew.md:17.
    private fun noHeaderStands() {
        assertThat(stands("reset.header")).isFalse()
        compose.onNode(hasContentDescription("Back")).assertDoesNotExist()
    }

    // ResetNew.md:5, :7.
    @Test
    fun nothingStandsForTheFirst200msThenLoadingHeadsTheColumn() {
        show()
        onlyTheDoorsStand()
        advance(100)
        onlyTheDoorsStand()
        advance(200)
        tag(LOADING).assertIsDisplayed().assertTextEquals("Loading…")
        assertThat(stands("reset.title")).isFalse()
        assertThat(tag("reset.legal").getUnclippedBoundsInRoot().top.value)
            .isAtLeast(tag(LOADING).getUnclippedBoundsInRoot().bottom.value)
        compose.onNode(hasProgressBarRangeInfo(ProgressBarRangeInfo.Indeterminate)).assertDoesNotExist()
        noHeaderStands()
        advance(5_000)
        tag(LOADING).assertTextEquals("Loading…")
        answer(live)
        theFormStands()
    }

    // ResetNew.md:9.
    @Test
    fun noAnswerReadsTheFaultInTheFormsPlace() {
        show()
        answer(noAnswer)
        theFaultStands(FAULT, UNCHECKED)
    }

    // ResetNew.md:11: a read's two answers read alike.
    @Test
    fun anAnsweredFaultReadsTheSame() {
        show()
        answer(refused(ErrorCode.INTERNAL))
        theFaultStands(FAULT, UNCHECKED)
    }

    // ResetNew.md:13.
    @Test
    fun theRateLimitReadsItsOwnLineOverTheSameRetry() {
        show()
        answer(refused(ErrorCode.RATE_LIMITED))
        theFaultStands(LIMITED, "Too many tries. Wait a little, then try again.")
    }

    // ResetNew.md:15.
    @Test
    fun retryChecksTheSameLinkAgainAndALiveOneOpensTheForm() {
        show()
        answer(noAnswer)
        tag(RETRY).performClick()
        advance(FRAMES)
        assertThat(asked).containsExactly(TOKEN, TOKEN)
        answer(refused(ErrorCode.RATE_LIMITED))
        theFaultStands(LIMITED, "Too many tries. Wait a little, then try again.")
        tag(RETRY).performClick()
        advance(FRAMES)
        assertThat(asked).containsExactly(TOKEN, TOKEN, TOKEN)
        answer(live)
        theFormStands()
        assertThat(expired).isEqualTo(0)
    }

    // ResetNew.md:15, :59.
    @Test
    fun retryOnASpentLinkOpensResetExpiredAndNeverTheForm() {
        show()
        answer(noAnswer)
        tag(RETRY).performClick()
        advance(FRAMES)
        answer(spent)
        advance(300)
        assertThat(expired).isEqualTo(1)
        onlyTheDoorsStand()
    }

    // ResetNew.md:75: the doors stand, and open, beside the wait and beside a failed check.
    @Test
    fun theDoorsOpenWhileTheLinkIsCheckedAndBesideItsFault() {
        show()
        advance(300)
        tag("reset.legal.imprint").performClick()
        answer(noAnswer)
        tag("reset.legal.terms").performClick()
        assertThat(opened).containsExactly(LegalDoorPage.IMPRINT, LegalDoorPage.TERMS).inOrder()
    }

    /** Every path the registry gives ResetNew is worn in one of the link's four states, each fault by its key. */
    @Test
    fun everyRegisteredPathStandsInOneOfTheLinksStates() {
        val nodes = JSONObject(File("../../../design/designs/canonical/nodes.json").readText())
            .getJSONObject("screens").getJSONObject("ResetNew").getJSONObject("nodes")
        val keys = nodes.getJSONArray("reset.fault")
        // An instance's root wears its key; a part inside it wears its bare path (DataNode.kt).
        val roots = (0 until keys.length()).map { "reset.fault:${keys.getString(it)}" }
        assertThat(roots).containsExactly(FAULT, LIMITED)
        val registered = nodes.keys().asSequence().filter { it != "reset.fault" }.toList() + roots
        assertThat(registered).containsAtLeast(LOADING, RETRY)

        val worn = mutableSetOf<String>()
        fun look() = registered.filterTo(worn) { stands(it) }
        show()
        advance(300)
        look()
        answer(noAnswer)
        look()
        tag(RETRY).performClick()
        advance(FRAMES)
        answer(refused(ErrorCode.RATE_LIMITED))
        look()
        tag(RETRY).performClick()
        advance(FRAMES)
        answer(live)
        look()
        assertThat(worn).containsExactlyElementsIn(registered)
    }

    private companion object {
        const val TOKEN = "reset-token-1"
        const val LOADING = "reset.loading"
        const val FAULT = "reset.fault:fault"
        const val LIMITED = "reset.fault:limited"
        const val RETRY = "reset.fault.retry"
        const val LINE = "reset_fault_line"
        const val UNCHECKED = "Can't reach the server — this link can't be checked right now."

        /** A few frames: enough for a state to reach the screen, well inside 200ms. */
        const val FRAMES = 48L
    }
}
