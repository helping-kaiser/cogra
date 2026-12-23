// One legal page's read (waiting, failed, or the text in the reader's
// language), and the press of `Accept` where a Terms version waits for the
// account (TermsAccept.md).

package com.cogra.feature.legal

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.flatMap
import com.cogra.domain.has
import com.cogra.domain.legal.AccountTerms
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalDocumentRepository
import com.cogra.domain.legal.LegalText
import com.cogra.domain.legal.TermsAcceptance
import com.cogra.domain.legal.forReader
import com.cogra.domain.legal.germanThenEnglish
import com.cogra.domain.legal.inTheOtherLanguage
import com.cogra.domain.map
import com.cogra.domain.store.SessionRead
import com.cogra.domain.store.TokenStore
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.filterNotNull
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

sealed interface LegalUiState {
    data object Loading : LegalUiState

    /** [reading]: a press of `Retry` is on its way, the fault still the last answer. */
    data class Failed(val fault: ReadFault, val reading: Boolean = false) : LegalUiState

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

    /** The Imprint: every language it is published in at once, in the page's own order. */
    data class Together(val texts: List<LegalText>) : LegalUiState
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

    /** The language the reader swapped to: a newer text comes in it too. */
    private var chosen: String? = null

    /** The press whose acceptance this page has not said yet. */
    private var press: TermsAcceptance.Press? = null

    init {
        // A version accepted on another page leaves this one nothing to ask
        // (TermsAccept.md:21). This page's own press returns the reader instead.
        viewModelScope.launch {
            acceptance.accepted.filterNotNull().collect { version ->
                val shown = _state.value as? LegalUiState.Ready ?: return@collect
                if (shown.toAccept == version && !_consent.value.sending) _state.value = shown.copy(toAccept = null)
            }
        }
    }

    /**
     * The page opened on [kind] for a reader of [languageTag]; the same page drawn
     * again reads nothing anew. [versionInForce]: from the join form the Terms are
     * the version that applies, whoever is signed in behind it (Terms.md:73).
     */
    fun open(kind: LegalDocumentKind, languageTag: String, versionInForce: Boolean = false) {
        val request = Request(kind, languageTag, versionInForce)
        if (request == asked) return
        asked = request
        chosen = null
        _consent.update { it.copy(fault = null) }
        _state.value = LegalUiState.Loading
        read(request)
    }

    /** The language line: the text that stands gives way to the same version in the other language. */
    fun onLanguage() {
        val shown = _state.value as? LegalUiState.Ready ?: return
        val other = shown.other ?: return
        chosen = other.language
        _state.value = shown.copy(text = other, other = shown.text)
    }

    /** Reads again under the fault (Terms.md:85); a press while one is on its way asks nothing more. */
    fun onRetry() {
        val request = asked ?: return
        if (read?.isActive == true) return
        _state.update { if (it is LegalUiState.Failed) it.copy(reading = true) else it }
        read(request)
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

    private fun read(request: Request) {
        read?.cancel()
        read = viewModelScope.launch {
            _state.value = when (val answer = answerTo(request)) {
                is Outcome.Success -> answer.value
                is Outcome.Refused -> LegalUiState.Failed(ReadFault.NOT_THROUGH)
                is Outcome.Failed -> LegalUiState.Failed(ReadFault.NO_SERVER)
            }
        }
    }

    private suspend fun answerTo(request: Request): Outcome<LegalUiState> = when (request.kind) {
        LegalDocumentKind.IMPRINT -> documents.inForce(request.kind).flatMap { published ->
            val texts = published.germanThenEnglish()
            if (texts.isEmpty()) noAnswerToShow("no Imprint") else Outcome.Success(LegalUiState.Together(texts))
        }
        LegalDocumentKind.TERMS, LegalDocumentKind.PRIVACY_POLICY -> reading(request)
    }

    /** Reads the text again under the one that stands, which stays unless a newer one comes. */
    private suspend fun readAgain(): Outcome<LegalUiState.Ready> {
        val request = checkNotNull(asked)
        val again = reading(request)
        // Another language asked for meanwhile has its own read on the way.
        if (again is Outcome.Success && asked == request) {
            val stood = _state.value as? LegalUiState.Ready
            val newer = stood != null && again.value.toAccept.let { it != null && it != stood.toAccept }
            _state.value = again.value.copy(swaps = (stood?.swaps ?: 0) + if (newer) 1 else 0)
        }
        return again
    }

    private suspend fun reading(request: Request): Outcome<LegalUiState.Ready> =
        textsOf(request).flatMap { (texts, toAccept) ->
            val text = texts.forReader(chosen ?: request.languageTag)
            if (text == null) {
                noAnswerToShow("no legal text for this reader")
            } else {
                Outcome.Success(LegalUiState.Ready(text, toAccept, texts.inTheOtherLanguage(text)))
            }
        }

    /**
     * What waits is an account's alone: signed out, for the Privacy Policy, and
     * from the join form, no account's state is asked for.
     */
    private suspend fun textsOf(request: Request): Outcome<AccountTerms> {
        val asksTheAccount = request.kind == LegalDocumentKind.TERMS && !request.versionInForce
        val session = if (asksTheAccount) tokens.read() else SessionRead.None
        return when (session) {
            is SessionRead.Present -> documents.termsForAccount()
            SessionRead.None -> documents.inForce(request.kind).map { AccountTerms(it, toAccept = null) }
            SessionRead.Unreadable -> noAnswerToShow("the session could not be read")
        }
    }

    private data class Request(val kind: LegalDocumentKind, val languageTag: String, val versionInForce: Boolean)
}

/** Not a server out of reach, so the page does not say it is one. */
private fun noAnswerToShow(why: String): Outcome<Nothing> =
    Outcome.Refused(listOf(UserError(ErrorCode.INTERNAL, why)))

private fun Outcome<*>.fault(): ConsentFault? = when (this) {
    is Outcome.Success -> null
    is Outcome.Refused -> if (has(ErrorCode.RATE_LIMITED)) ConsentFault.RATE_LIMITED else ConsentFault.NOT_THROUGH
    is Outcome.Failed -> ConsentFault.NO_ANSWER
}
