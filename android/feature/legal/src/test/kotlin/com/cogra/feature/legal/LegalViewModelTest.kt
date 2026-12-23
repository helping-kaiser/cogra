package com.cogra.feature.legal

import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalText
import com.cogra.domain.legal.TermsAcceptance
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ScriptedLegalDocumentRepository
import com.google.common.truth.Truth.assertThat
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

@OptIn(ExperimentalCoroutinesApi::class)
class LegalViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val english = LegalText("en", "The text")
    private val german = LegalText("de", "Der Text")
    private val documents = ScriptedLegalDocumentRepository { Outcome.Success(listOf(english, german)) }

    // Made in the test, once Main is set: a page listens from its first moment.
    private val vm by lazy { viewModel() }

    /** Signed out: the acceptance and the account's own read are TermsAcceptViewModelTest's. */
    private fun viewModel() = FakeTokenStore().let { tokens ->
        LegalViewModel(documents, TermsAcceptance(documents, tokens, TestScope(dispatcher)), tokens)
    }

    @Before
    fun setUp() = Dispatchers.setMain(dispatcher)

    @After
    fun tearDown() = Dispatchers.resetMain()

    @Test
    fun thePageWaitsThenShowsTheReadersLanguage() = runTest(dispatcher) {
        vm.open(LegalDocumentKind.TERMS, "de-AT")
        assertThat(vm.state.value).isEqualTo(LegalUiState.Loading)
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(LegalUiState.Ready(german, other = english))
    }

    @Test
    fun theSamePageDrawnAgainReadsNothingAnew() = runTest(dispatcher) {
        vm.open(LegalDocumentKind.TERMS, "en")
        advanceUntilIdle()
        vm.open(LegalDocumentKind.TERMS, "en")
        assertThat(vm.state.value).isEqualTo(LegalUiState.Ready(english, other = german))
        advanceUntilIdle()
        assertThat(documents.reads).containsExactly(LegalDocumentKind.TERMS)
    }

    @Test
    fun aChangedLanguageReadsForTheNewReader() = runTest(dispatcher) {
        vm.open(LegalDocumentKind.TERMS, "en")
        advanceUntilIdle()
        vm.open(LegalDocumentKind.TERMS, "de")
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(LegalUiState.Ready(german, other = english))
    }

    @Test
    fun theFaultIsTheLastAnswerUntilARetryBringsTheText() = runTest(dispatcher) {
        val offline = LegalUiState.Failed(ReadFault.NO_SERVER)
        documents.answer = { Outcome.Failed(IOException("offline")) }
        vm.open(LegalDocumentKind.PRIVACY_POLICY, "en")
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(offline)

        // Terms.md:85: the fault, and that a read is on its way under it.
        vm.onRetry()
        assertThat(vm.state.value).isEqualTo(offline.copy(reading = true))
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(offline)

        // A second press while the first is on its way asks nothing more.
        documents.answer = { Outcome.Success(listOf(english)) }
        vm.onRetry()
        vm.onRetry()
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(LegalUiState.Ready(english))
        assertThat(documents.reads).isEqualTo(List(3) { LegalDocumentKind.PRIVACY_POLICY })
    }

    // Terms.md:79 (jakob 2026-12-23, M7): an answer, at the opening or at a press of Retry.
    @Test
    fun anErrorTheServerAnsweredIsNotAServerOutOfReach() = runTest(dispatcher) {
        val error = Outcome.Refused(listOf(UserError(ErrorCode.INTERNAL, "no")))
        documents.answer = { error }
        vm.open(LegalDocumentKind.TERMS, "en")
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(LegalUiState.Failed(ReadFault.NOT_THROUGH))
        documents.answer = { Outcome.Failed(IOException("offline")) }
        vm.onRetry()
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(LegalUiState.Failed(ReadFault.NO_SERVER))
    }

    // Terms.md:31: the same version, in the same place, with nothing read again.
    @Test
    fun theLanguageLineSwapsTheTextWithoutARead() = runTest(dispatcher) {
        vm.open(LegalDocumentKind.TERMS, "en")
        advanceUntilIdle()
        vm.onLanguage()
        assertThat(vm.state.value).isEqualTo(LegalUiState.Ready(german, other = english))
        vm.onLanguage()
        assertThat(vm.state.value).isEqualTo(LegalUiState.Ready(english, other = german))
        assertThat(documents.reads).hasSize(1)
    }

    // Imprint.md:7: both texts for every reader, the German first whatever the server's order.
    @Test
    fun theImprintIsBothTextsGermanFirstInEveryLanguage() = runTest(dispatcher) {
        for (language in listOf("de-AT", "en", "fr")) {
            val page = viewModel()
            page.open(LegalDocumentKind.IMPRINT, language)
            advanceUntilIdle()
            assertThat(page.state.value).isEqualTo(LegalUiState.Together(listOf(german, english)))
        }
        assertThat(documents.reads.toSet()).containsExactly(LegalDocumentKind.IMPRINT)
        assertThat(documents.accountReads).isEqualTo(0)
    }

    // No Imprint in force is an ordinary answer of the server's.
    @Test
    fun noImprintInForceIsAnAnswerWithoutAText() = runTest(dispatcher) {
        documents.answer = { Outcome.Success(emptyList()) }
        vm.open(LegalDocumentKind.IMPRINT, "de")
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(LegalUiState.Failed(ReadFault.NOT_THROUGH))
    }

    @Test
    fun noVersionInForceAndNoLanguageToFallBackOnAreAnswersWithoutAText() = runTest(dispatcher) {
        for (texts in listOf(emptyList(), listOf(german))) {
            documents.answer = { Outcome.Success(texts) }
            val page = viewModel()
            page.open(LegalDocumentKind.TERMS, "fr")
            advanceUntilIdle()
            assertThat(page.state.value).isEqualTo(LegalUiState.Failed(ReadFault.NOT_THROUGH))
        }
    }
}
