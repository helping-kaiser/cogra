// One legal page's read: waiting, failed, or the text in the reader's language.

package com.cogra.feature.legal

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalDocumentRepository
import com.cogra.domain.legal.LegalText
import com.cogra.domain.legal.forReader
import com.cogra.domain.valueOrNull
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

sealed interface LegalUiState {
    data object Loading : LegalUiState

    /** No answer, or an answer with no text this reader can be shown. */
    data object Failed : LegalUiState

    data class Ready(val text: LegalText) : LegalUiState
}

@HiltViewModel
class LegalViewModel @Inject constructor(
    private val documents: LegalDocumentRepository,
) : ViewModel() {

    private val _state = MutableStateFlow<LegalUiState>(LegalUiState.Loading)
    val state: StateFlow<LegalUiState> = _state.asStateFlow()

    private var asked: Request? = null
    private var read: Job? = null

    /** The page opened on [kind] for a reader of [languageTag]; the same page drawn again reads nothing anew. */
    fun open(kind: LegalDocumentKind, languageTag: String) {
        val request = Request(kind, languageTag)
        if (request == asked) return
        asked = request
        load(request)
    }

    fun onRetry() {
        asked?.let(::load)
    }

    private fun load(request: Request) {
        read?.cancel()
        _state.value = LegalUiState.Loading
        read = viewModelScope.launch {
            val text = documents.inForce(request.kind).valueOrNull()?.forReader(request.languageTag)
            _state.value = if (text == null) LegalUiState.Failed else LegalUiState.Ready(text)
        }
    }

    private data class Request(val kind: LegalDocumentKind, val languageTag: String)
}
