package com.cogra.feature.legal

import androidx.lifecycle.ViewModelStore
import com.cogra.domain.AuthTokens
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.legal.AccountTerms
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalText
import com.cogra.domain.legal.TermsAcceptance
import com.cogra.domain.store.SessionRead
import com.cogra.domain.store.TokenStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ScriptedLegalDocumentRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.io.IOException

/** The Terms as the account they wait for meets them (TermsAccept.md). */
@OptIn(ExperimentalCoroutinesApi::class)
class TermsAcceptViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val session = FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", "u1") }
    private val documents = ScriptedLegalDocumentRepository().apply { waits(2, NEW) }
    private val acceptance = TermsAcceptance(documents, session, TestScope(dispatcher))

    // Made in the test, once Main is set: a page listens from its first moment.
    private val vm by lazy { LegalViewModel(documents, acceptance, session) }

    private val newerAnnounced = refused(ErrorCode.BAD_INPUT)

    @Before
    fun setUp() = Dispatchers.setMain(dispatcher)

    @After
    fun tearDown() = Dispatchers.resetMain()

    private fun refused(code: ErrorCode) = Outcome.Refused(listOf(UserError(code, "the server's own words")))

    private fun ready(body: String, toAccept: Int?, swaps: Int = 0) =
        LegalUiState.Ready(LegalText("en", body), toAccept, swaps = swaps)

    private fun TestScope.openTerms() {
        vm.open(LegalDocumentKind.TERMS, "en")
        advanceUntilIdle()
    }

    /** A press whose answer the test holds back. */
    private fun holdTheAnswer() = CompletableDeferred<Outcome<Unit>>().also { held ->
        documents.acceptance = { held.await() }
    }

    @Test
    fun theAccountItWaitsForReadsTheWaitingVersion() = runTest(dispatcher) {
        openTerms()
        assertThat(vm.state.value).isEqualTo(ready(NEW, toAccept = 2))
        // One read decides both the text and the question.
        assertThat(documents.accountReads).isEqualTo(1)
        assertThat(documents.reads).isEmpty()
    }

    // TermsAccept.md:47 (jakob 2026-12-23, M1): the form's own page, whoever is signed in behind it.
    @Test
    fun fromTheJoinFormTheVersionInForceStandsAndNothingWaits() = runTest(dispatcher) {
        documents.answer = { Outcome.Success(listOf(LegalText("en", "In force"))) }
        vm.open(LegalDocumentKind.TERMS, "en", versionInForce = true)
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(ready("In force", toAccept = null))
        assertThat(documents.accountReads).isEqualTo(0)
        vm.onAccept()
        advanceUntilIdle()
        assertThat(documents.accepted).isEmpty()
    }

    // TermsAccept.md:45; and the newer text keeps the language the reader chose.
    @Test
    fun theGermanTextAcceptsTheSameVersionAndANewerOneStaysGerman() = runTest(dispatcher) {
        fun both(version: Int) = Outcome.Success(
            AccountTerms(listOf(LegalText("en", "v$version"), LegalText("de", "V$version")), version),
        )
        documents.accountTerms = { both(2) }
        openTerms()
        vm.onLanguage()
        assertThat((vm.state.value as LegalUiState.Ready).toAccept).isEqualTo(2)
        documents.acceptance = { version -> if (version == 2) newerAnnounced else Outcome.Success(Unit) }
        documents.accountTerms = { both(3) }
        vm.onAccept()
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(
            LegalUiState.Ready(LegalText("de", "V3"), toAccept = 3, other = LegalText("en", "v3"), swaps = 1),
        )
        vm.onAccept()
        advanceUntilIdle()
        assertThat(documents.accepted).containsExactly(2, 3).inOrder()
    }

    // TermsAccept.md:21: a page left open under the one the version was accepted on asks no more.
    @Test
    fun aVersionAcceptedOnAnotherPageLeavesNothingToAccept() = runTest(dispatcher) {
        openTerms()
        acceptance.press(2)
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(ready(NEW, toAccept = null))
    }

    @Test
    fun aSignedOutReadersPageNeverAsksForAnAccount() = runTest(dispatcher) {
        session.tokens.value = null
        openTerms()
        assertThat((vm.state.value as LegalUiState.Ready).toAccept).isNull()
        assertThat(documents.accountReads).isEqualTo(0)
        vm.onAccept()
        advanceUntilIdle()
        assertThat(documents.accepted).isEmpty()
    }

    @Test
    fun thePrivacyPolicyNeverAsksForAnAccountNorForAnAcceptance() = runTest(dispatcher) {
        vm.open(LegalDocumentKind.PRIVACY_POLICY, "en")
        advanceUntilIdle()
        assertThat((vm.state.value as LegalUiState.Ready).toAccept).isNull()
        assertThat(documents.accountReads).isEqualTo(0)
    }

    // Never the text without its question.
    @Test
    fun aReadThatDidNotAnswerIsAFailedRead() = runTest(dispatcher) {
        documents.accountTerms = { Outcome.Failed(IOException("offline")) }
        openTerms()
        assertThat(vm.state.value).isEqualTo(LegalUiState.Failed(ReadFault.NO_SERVER))
        documents.waits(2, NEW)
        vm.onRetry()
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(ready(NEW, toAccept = 2))
    }

    @Test
    fun aSessionThatCannotBeReadIsAFailedReadNotASignedOutOne() = runTest(dispatcher) {
        val unreadable = object : TokenStore by session {
            override suspend fun read(): SessionRead = SessionRead.Unreadable
        }
        val page = LegalViewModel(documents, acceptance, unreadable)
        page.open(LegalDocumentKind.TERMS, "en")
        advanceUntilIdle()
        assertThat(page.state.value).isEqualTo(LegalUiState.Failed(ReadFault.NOT_THROUGH))
        assertThat(documents.reads).isEmpty()
    }

    @Test
    fun aPressNamesTheVersionShownAndIsSentOnce() = runTest(dispatcher) {
        val held = holdTheAnswer()
        openTerms()
        vm.onAccept()
        vm.onAccept()
        advanceUntilIdle()
        vm.onAccept()
        assertThat(vm.consent.value).isEqualTo(ConsentUiState(sending = true))
        held.complete(Outcome.Success(Unit))
        advanceUntilIdle()
        // Accepted: nothing is left to press while the page leaves.
        assertThat(vm.consent.value).isEqualTo(ConsentUiState(sending = true, accepted = true))
        vm.onAccept()
        advanceUntilIdle()
        assertThat(documents.accepted).containsExactly(2)
    }

    @Test
    fun aPressThatDidNotGoThroughSaysItsCauseAndTheNextIsTheRetry() = runTest(dispatcher) {
        openTerms()
        val causes = listOf(
            Outcome.Failed(IOException("offline")) to ConsentFault.NO_ANSWER,
            refused(ErrorCode.INTERNAL) to ConsentFault.NOT_THROUGH,
            refused(ErrorCode.UNKNOWN) to ConsentFault.NOT_THROUGH,
            refused(ErrorCode.RATE_LIMITED) to ConsentFault.RATE_LIMITED,
        )
        for ((answer, fault) in causes) {
            documents.acceptance = { answer }
            vm.onAccept()
            // The last press's line goes with the new one.
            assertThat(vm.consent.value.fault).isNull()
            advanceUntilIdle()
            assertThat(vm.consent.value).isEqualTo(ConsentUiState(fault = fault))
            assertThat(vm.state.value).isEqualTo(ready(NEW, toAccept = 2))
        }
        documents.acceptance = { Outcome.Success(Unit) }
        vm.onAccept()
        advanceUntilIdle()
        assertThat(vm.consent.value.accepted).isTrue()
        assertThat(documents.accepted).containsExactly(2, 2, 2, 2, 2)
        assertThat(documents.accountReads).isEqualTo(1)
    }

    @Test
    fun aNewerVersionTakesTheOlderOnesPlaceWithoutALine() = runTest(dispatcher) {
        openTerms()
        documents.acceptance = { version -> if (version == 2) newerAnnounced else Outcome.Success(Unit) }
        val again = CompletableDeferred<Outcome<AccountTerms>>()
        documents.accountTerms = { again.await() }
        vm.onAccept()
        advanceUntilIdle()
        // The older text stays and the press still waits: no blank page between them.
        assertThat(vm.state.value).isEqualTo(ready(NEW, toAccept = 2))
        assertThat(vm.consent.value).isEqualTo(ConsentUiState(sending = true))

        again.complete(Outcome.Success(AccountTerms(listOf(LegalText("en", NEWEST)), toAccept = 3)))
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(ready(NEWEST, toAccept = 3, swaps = 1))
        assertThat(vm.consent.value).isEqualTo(ConsentUiState())

        vm.onAccept()
        advanceUntilIdle()
        assertThat(documents.accepted).containsExactly(2, 3).inOrder()
        assertThat(vm.consent.value.accepted).isTrue()
    }

    @Test
    fun aNewerTextThatCannotBeReadKeepsTheOlderOneAndSaysThePressDidNotSend() = runTest(dispatcher) {
        openTerms()
        documents.acceptance = { newerAnnounced }
        documents.accountTerms = { Outcome.Failed(IOException("offline")) }
        vm.onAccept()
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(ready(NEW, toAccept = 2))
        assertThat(vm.consent.value).isEqualTo(ConsentUiState(fault = ConsentFault.NO_ANSWER))

        documents.waits(3, NEWEST)
        vm.onAccept()
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(ready(NEWEST, toAccept = 3, swaps = 1))
        assertThat(vm.consent.value).isEqualTo(ConsentUiState())
    }

    @Test
    fun aLanguageChangedWhileSendingReadsAnewAndKeepsThePress() = runTest(dispatcher) {
        val held = holdTheAnswer()
        openTerms()
        vm.onAccept()
        advanceUntilIdle()
        documents.accountTerms = {
            Outcome.Success(AccountTerms(listOf(LegalText("en", NEW), LegalText("de", "Neu")), toAccept = 2))
        }
        vm.open(LegalDocumentKind.TERMS, "de")
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(
            LegalUiState.Ready(LegalText("de", "Neu"), toAccept = 2, other = LegalText("en", NEW)),
        )
        assertThat(vm.consent.value.sending).isTrue()
        held.complete(Outcome.Success(Unit))
        advanceUntilIdle()
        assertThat(vm.consent.value.accepted).isTrue()
    }

    /** The page's end, as the back stack brings it: its store is cleared. */
    private fun leaveThePage() = ViewModelStore().apply { put("page", vm) }.clear()

    @Test
    fun aPageLeftWhileSendingCallsNothingOffAndHandsOverTheWord() = runTest(dispatcher) {
        val held = holdTheAnswer()
        openTerms()
        vm.onAccept()
        advanceUntilIdle()
        leaveThePage()
        held.complete(Outcome.Success(Unit))
        advanceUntilIdle()
        assertThat(documents.accepted).containsExactly(2)
        assertThat(acceptance.unsaid.value).isTrue()
    }

    @Test
    fun aPageThatSaidItLeavesNothingToSay() = runTest(dispatcher) {
        openTerms()
        vm.onAccept()
        advanceUntilIdle()
        vm.onReturning()
        leaveThePage()
        advanceUntilIdle()
        assertThat(acceptance.unsaid.value).isFalse()
    }

    @Test
    fun aPageLeftWithoutAPressOrAfterAFailedOneAcceptsNothing() = runTest(dispatcher) {
        openTerms()
        documents.acceptance = { refused(ErrorCode.INTERNAL) }
        vm.onAccept()
        advanceUntilIdle()
        leaveThePage()
        advanceUntilIdle()
        assertThat(acceptance.unsaid.value).isFalse()
    }

    private companion object {
        const val NEW = "The announced text"
        const val NEWEST = "The text announced after that"
    }
}
