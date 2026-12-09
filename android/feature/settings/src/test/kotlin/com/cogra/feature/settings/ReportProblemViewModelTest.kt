// The report's holder: the kept words and the facts the press hands the
// reader's mail (ReportProblem.md, ReportProblemEmpty.md).

package com.cogra.feature.settings

import com.cogra.domain.AuthTokens
import com.cogra.domain.release.RunningVersion
import com.cogra.domain.report.ReportWords
import com.cogra.domain.testing.FakeTokenStore
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.time.Instant
import java.time.ZoneOffset

@OptIn(ExperimentalCoroutinesApi::class)
class ReportProblemViewModelTest {

    private val names = ReportFactNames(version = "Version", runningOn = "Running on", time = "Time")

    private val tokens = FakeTokenStore()

    @Before
    fun setUp() {
        Dispatchers.setMain(UnconfinedTestDispatcher())
        tokens.tokens.value = session("u1")
    }

    @After
    fun tearDown() = Dispatchers.resetMain()

    private fun session(account: String) = AuthTokens("a-$account", "r-$account", account)

    private fun viewModel(kept: ReportWords = ReportWords(), at: String = "2026-10-01T14:32:00Z") =
        ReportProblemViewModel(kept, tokens, RunningVersion("0.1.2")).apply {
            zone = ZoneOffset.UTC
            clock = { Instant.parse(at) }
            onTick()
        }

    // Seam 504 D2 — the words are the typing account's: hidden under another
    // account, whose own words are kept apart, and back when theirs returns.
    @Test
    fun theWordsBelongToTheAccountThatTypedThem() {
        val kept = ReportWords()
        viewModel(kept).onWords("A's words.")

        // A signs out, B signs in, in the same process.
        tokens.tokens.value = null
        tokens.tokens.value = session("u2")
        val underB = viewModel(kept)
        assertThat(underB.state.value.words).isEmpty()
        underB.onWords("B's words.")

        tokens.tokens.value = session("u1")
        assertThat(viewModel(kept).state.value.words).isEqualTo("A's words.")

        tokens.tokens.value = session("u2")
        assertThat(viewModel(kept).state.value.words).isEqualTo("B's words.")
    }

    // As built (undrawn): the session changing under an open page swaps the
    // field to the new account's words, and what is typed then is theirs.
    @Test
    fun aSessionChangingUnderTheOpenPageNeverCarriesTheWordsAcross() {
        val kept = ReportWords()
        val vm = viewModel(kept)
        vm.onWords("A's words.")

        tokens.tokens.value = null
        assertThat(vm.state.value.words).isEmpty()
        vm.onWords("typed while signed out")

        tokens.tokens.value = session("u2")
        assertThat(vm.state.value.words).isEmpty()
        vm.onWords("B's words.")

        assertThat(kept.of("u1")).isEqualTo("A's words.")
        assertThat(kept.of("u2")).isEqualTo("B's words.")
    }

    // A refreshed token pair for the same account is no change of account.
    @Test
    fun aRefreshedSessionKeepsTheFieldAsTyped() {
        val vm = viewModel()
        vm.onWords("Half a sentence")

        tokens.tokens.value = AuthTokens("a-new", "r-new", "u1")

        assertThat(vm.state.value.words).isEqualTo("Half a sentence")
    }

    // ReportProblemEmpty.md:36 — no words kept, the field stands empty.
    @Test
    fun aFirstVisitOpensOnAnEmptyField() {
        assertThat(viewModel().state.value.words).isEmpty()
    }

    // ReportProblem.md:9 — Version and Time are read back.
    @Test
    fun theFactsReadTheRunningVersionAndTheTime() {
        val state = viewModel().state.value
        assertThat(state.version).isEqualTo("0.1.2")
        assertThat(state.time).isEqualTo("01.10.2026, 14:32")
    }

    // ReportProblem.md:31 — Back keeps the words for the next time the report opens.
    @Test
    fun theWordsOutliveThePageForItsNextOpening() {
        val kept = ReportWords()
        viewModel(kept).onWords("The seal said this shouldn't have happened.")

        // The page was popped; a fresh one opens over the same holder.
        assertThat(viewModel(kept).state.value.words).isEqualTo("The seal said this shouldn't have happened.")
    }

    // ReportProblem.md:29 — the handoff never clears the words.
    @Test
    fun theHandoffKeepsTheWords() {
        val kept = ReportWords()
        val vm = viewModel(kept)
        vm.onWords("Try again said the same thing.")

        vm.onSend("Pixel 6", names)

        assertThat(vm.state.value.words).isEqualTo("Try again said the same thing.")
        assertThat(viewModel(kept).state.value.words).isEqualTo("Try again said the same thing.")
    }

    // ReportProblem.md:21 — Time reads the moment Send by email is pressed.
    @Test
    fun thePressStampsTimeWithItsOwnMoment() {
        val vm = viewModel(at = "2026-10-01T14:32:00Z")
        vm.clock = { Instant.parse("2026-10-01T14:47:10Z") }

        val mail = vm.onSend("Pixel 6", names)

        assertThat(vm.state.value.time).isEqualTo("01.10.2026, 14:47")
        assertThat(mail.body).contains("Time: 01.10.2026, 14:47")
    }

    // ReportProblem.md:25 — the words, the four facts and the report address filled in.
    @Test
    fun theDraftCarriesTheWordsTheFactsAndTheAddress() {
        val vm = viewModel()
        vm.onWords("I tried to post with a citation.")

        val mail = vm.onSend("Pixel 6", names)

        assertThat(mail.to).isEqualTo("reports@cogra.local")
        assertThat(mail.body).isEqualTo(
            "I tried to post with a citation.\n\n" +
                "Version: 0.1.2\nRunning on: Pixel 6\nTime: 01.10.2026, 14:32",
        )
    }

    // ReportProblemEmpty.md:42 — empty, the draft still carries the facts and the address.
    @Test
    fun anEmptyReportStillCarriesTheFacts() {
        val mail = viewModel().onSend("Pixel 6", names)

        assertThat(mail.to).isEqualTo(REPORT_ADDRESS)
        assertThat(mail.body).isEqualTo("Version: 0.1.2\nRunning on: Pixel 6\nTime: 01.10.2026, 14:32")
    }

    // ReportProblemEmpty.md:38 — words of only spaces send as an empty report.
    @Test
    fun onlySpacesTravelAsNoWords() {
        val vm = viewModel()
        vm.onWords("   \n  ")

        assertThat(vm.onSend("Pixel 6", names).body).startsWith("Version: ")
    }

    // ReportProblemEmpty.md:46 — deleting the last character leaves nothing kept.
    @Test
    fun clearingTheFieldKeepsNothing() {
        val kept = ReportWords()
        val vm = viewModel(kept)
        vm.onWords("x")
        vm.onWords("")

        assertThat(viewModel(kept).state.value.words).isEmpty()
    }
}
