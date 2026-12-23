// One legal page's read (waiting, failed, or the text in the reader's
// language), and the press of `Accept` where a Terms version waits for the
// account (TermsAccept.md).

package com.cogra.feature.legal

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.flatMap
import com.cogra.domain.has
import com.cogra.domain.legal.AccountTerms
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalDocumentRepository
import com.cogra.domain.legal.LegalText
import com.cogra.domain.legal.TermsAcceptance
import com.cogra.domain.legal.forReader
import com.cogra.domain.map
import com.cogra.domain.store.SessionRead
import com.cogra.domain.store.TokenStore
import com.cogra.domain.valueOrNull
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

sealed interface LegalUiState {
    data object Loading : LegalUiState

    data class Failed(val fault: ReadFault) : LegalUiState

    /**
     * [toAccept]: the Terms version [text] is, while the reader still has to accept it.
     * [other]: the same version in the language the page can swap to.
     * [swaps]: how often a newer version took the place of the one that stood.
     */
    data class Ready(
        val text: LegalText,
        val toAccept: Int? = null,
        val other: LegalText? = null,
        val swaps: Int = 0,
    ) : LegalUiState
}

/** Why the text did not come (Terms.md:23, :79). */
enum class ReadFault { NO_SERVER, NOT_THROUGH }

/** Why a press of `Accept` did not go through (TermsAccept.md:25-29). */
enum class ConsentFault { NO_ANSWER, NOT_THROUGH, RATE_LIMITED }

/**
 * The press of `Accept`. [sending] outlives an acceptance: nothing is left to
 * press while the page leaves.
 */
data class ConsentUiState(
    val sending: Boolean = false,
    val fault: ConsentFault? = null,
    val accepted: Boolean = false,
)

@HiltViewModel
class LegalViewModel @Inject constructor(
    private val documents: LegalDocumentRepository,
    private val acceptance: TermsAcceptance,
    private val tokens: TokenStore,
) : ViewModel() {

    private val _state = MutableStateFlow<LegalUiState>(LegalUiState.Loading)
    val state: StateFlow<LegalUiState> = _state.asStateFlow()

    private val _consent = MutableStateFlow(ConsentUiState())
    val consent: StateFlow<ConsentUiState> = _consent.asStateFlow()

    private var asked: Request? = null
    private var read: Job? = null

    /** The press whose acceptance this page has not said yet. */
    private var press: TermsAcceptance.Press? = null

    /** The page opened on [kind] for a reader of [languageTag]; the same page drawn again reads nothing anew. */
    fun open(kind: LegalDocumentKind, languageTag: String, versionInForce: Boolean = false) {
        val request = Request(kind, languageTag)
        if (request == asked) return
        asked = request
        load(request)
    }

    /** The language line: the text that stands gives way to the same version in the other language. */
    fun onLanguage() = Unit

    fun onRetry() {
        asked?.let(::load)
    }

    /**
     * Accepts the version whose text stands on the page. A version CoGra has
     * announced a newer one after says nothing: the newer text takes the older
     * one's place, and `Accept` is for that one (TermsAccept.md:31).
     */
    fun onAccept() {
        val version = (_state.value as? LegalUiState.Ready)?.toAccept ?: return
        if (_consent.value.sending) return
        _consent.value = ConsentUiState(sending = true)
        val sent = acceptance.press(version)
        press = sent
        viewModelScope.launch {
            val answer = sent.answer()
            if (answer is Outcome.Success) {
                _consent.value = ConsentUiState(sending = true, accepted = true)
                return@launch
            }
            press = null
            val newerAnnounced = answer is Outcome.Refused && answer.has(ErrorCode.BAD_INPUT)
            _consent.value = ConsentUiState(fault = (if (newerAnnounced) readAgain() else answer).fault())
        }
    }

    /** The page returns the reader and says the acceptance itself. */
    fun onReturning() {
        press = null
    }

    override fun onCleared() {
        press?.let(acceptance::leave)
    }

    private fun load(request: Request) {
        read?.cancel()
        _consent.update { it.copy(fault = null) }
        _state.value = LegalUiState.Loading
        read = viewModelScope.launch {
            _state.value = reading(request).valueOrNull() ?: LegalUiState.Failed(ReadFault.NO_SERVER)
        }
    }

    /** Reads the text again under the one that stands, which stays unless a newer one comes. */
    private suspend fun readAgain(): Outcome<LegalUiState.Ready> {
        val request = checkNotNull(asked)
        val again = reading(request)
        // Another language asked for meanwhile has its own read on the way.
        if (again is Outcome.Success && asked == request) _state.value = again.value
        return again
    }

    private suspend fun reading(request: Request): Outcome<LegalUiState.Ready> =
        textsOf(request.kind).flatMap { (texts, toAccept) ->
            val text = texts.forReader(request.languageTag)
            if (text == null) {
                Outcome.Failed(IllegalStateException("no legal text for this reader"))
            } else {
                Outcome.Success(LegalUiState.Ready(text, toAccept))
            }
        }

    /** What waits is an account's alone: signed out, and for the Privacy Policy, no account's state is asked for. */
    private suspend fun textsOf(kind: LegalDocumentKind): Outcome<AccountTerms> {
        val session = if (kind == LegalDocumentKind.TERMS) tokens.read() else SessionRead.None
        return when (session) {
            is SessionRead.Present -> documents.termsForAccount()
            SessionRead.None -> documents.inForce(kind).map { AccountTerms(it, toAccept = null) }
            SessionRead.Unreadable -> Outcome.Failed(IllegalStateException("the session could not be read"))
        }
    }

    private data class Request(val kind: LegalDocumentKind, val languageTag: String)
}

private fun Outcome<*>.fault(): ConsentFault? = when (this) {
    is Outcome.Success -> null
    is Outcome.Refused -> if (has(ErrorCode.RATE_LIMITED)) ConsentFault.RATE_LIMITED else ConsentFault.NOT_THROUGH
    is Outcome.Failed -> ConsentFault.NO_ANSWER
}
