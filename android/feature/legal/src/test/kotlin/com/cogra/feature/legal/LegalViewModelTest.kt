package com.cogra.feature.legal

import com.cogra.domain.Outcome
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
    private val vm = viewModel()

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
        assertThat(vm.state.value).isEqualTo(LegalUiState.Ready(german))
    }

    @Test
    fun theSamePageDrawnAgainReadsNothingAnew() = runTest(dispatcher) {
        vm.open(LegalDocumentKind.TERMS, "en")
        advanceUntilIdle()
        vm.open(LegalDocumentKind.TERMS, "en")
        assertThat(vm.state.value).isEqualTo(LegalUiState.Ready(english))
        advanceUntilIdle()
        assertThat(documents.reads).containsExactly(LegalDocumentKind.TERMS)
    }

    @Test
    fun aChangedLanguageReadsForTheNewReader() = runTest(dispatcher) {
        vm.open(LegalDocumentKind.TERMS, "en")
        advanceUntilIdle()
        vm.open(LegalDocumentKind.TERMS, "de")
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(LegalUiState.Ready(german))
    }

    @Test
    fun retryAsksAgainForTheSameDocument() = runTest(dispatcher) {
        documents.answer = { Outcome.Failed(IOException("offline")) }
        vm.open(LegalDocumentKind.PRIVACY_POLICY, "en")
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(LegalUiState.Failed)

        documents.answer = { Outcome.Success(listOf(english)) }
        vm.onRetry()
        assertThat(vm.state.value).isEqualTo(LegalUiState.Loading)
        advanceUntilIdle()
        assertThat(vm.state.value).isEqualTo(LegalUiState.Ready(english))
        assertThat(documents.reads)
            .containsExactly(LegalDocumentKind.PRIVACY_POLICY, LegalDocumentKind.PRIVACY_POLICY)
    }

    @Test
    fun noVersionInForceAndNoLanguageToFallBackOnAreFailedReads() = runTest(dispatcher) {
        for (texts in listOf(emptyList(), listOf(german))) {
            documents.answer = { Outcome.Success(texts) }
            val page = viewModel()
            page.open(LegalDocumentKind.TERMS, "fr")
            advanceUntilIdle()
            assertThat(page.state.value).isEqualTo(LegalUiState.Failed)
        }
    }
}
