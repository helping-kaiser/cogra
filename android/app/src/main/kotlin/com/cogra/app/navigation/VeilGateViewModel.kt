// `Always show` on the window a sensitive veil opens (ShowSensitiveConfirm.md):
// the account's own switch, the same state as Settings', written from wherever
// the veil stood.
//
// THE SWITCH TURNS ON ONLY ONCE THE WRITE WENT THROUGH: the post in hand is
// unveiled by the window, so nothing waits on the write, and recording the
// choice first would lift every other veil and drop it again on a failure.

package com.cogra.app.navigation

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.Outcome
import com.cogra.domain.settings.SensitiveContentChoice
import com.cogra.domain.settings.SettingsRepository
import com.cogra.domain.store.TokenStore
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class VeilGateViewModel @Inject constructor(
    private val tokens: TokenStore,
    private val settings: SettingsRepository,
    private val sensitive: SensitiveContentChoice,
) : ViewModel() {

    private val _failure = MutableStateFlow<Int?>(null)

    /**
     * The write that did not go through, by its number, so a retry that fails
     * again is said again; null while there is nothing to say.
     */
    val failure: StateFlow<Int?> = _failure.asStateFlow()

    private var writes = 0
    private var writing: Job? = null

    init {
        // One account's write, and its failure, are nothing to the next one.
        viewModelScope.launch {
            tokens.tokens.map { it?.accountId }.distinctUntilChanged().collect {
                writing?.cancel()
                writing = null
                _failure.value = null
            }
        }
        // Turned on from anywhere, there is nothing left to try again.
        viewModelScope.launch {
            sensitive.alwaysUnveil.collect { on -> if (on) _failure.value = null }
        }
    }

    /** Turns the account's switch on; the window's `Always show`, and the snackbar's Retry. */
    fun onAlwaysShow() {
        if (writing?.isActive == true) return
        _failure.value = null
        writing = viewModelScope.launch {
            val writer = tokens.current()?.accountId ?: return@launch
            val answered = settings.setAlwaysUnveil(true)
            if (tokens.current()?.accountId != writer) return@launch
            if (answered is Outcome.Success) {
                sensitive.record(answered.value)
            } else {
                _failure.value = ++writes
            }
        }
    }

    /** The failure was put away without an answer. */
    fun onFailureDismissed() {
        _failure.value = null
    }
}
