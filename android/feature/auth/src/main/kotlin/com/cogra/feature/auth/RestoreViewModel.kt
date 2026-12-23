package com.cogra.feature.auth

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.identity.ActorRestorer
import com.cogra.domain.identity.RestoreResult
import com.cogra.domain.identity.hasRecoveryCodeLength
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class RestoreUiState(
    val code: String = "",
    /** The "don't remember me" opt-in (auth.md "Sign-out"); default off. */
    val forgetOnSignOut: Boolean = false,
    val inProgress: Boolean = false,
    val result: RestoreResult? = null,
) {
    val restored: Boolean get() = result == RestoreResult.Restored

    /** The press is taken: until its answer, and once restored until the screen has left. */
    val held: Boolean get() = inProgress || restored

    /** Restore.md:55-57 — any character wakes the button, a space included. */
    val canSubmit: Boolean get() = code.isNotEmpty() && !held
}

/**
 * Key recovery on this device: the account's blob opened with the
 * user's recovery code (auth.md "Key recovery").
 */
@HiltViewModel
class RestoreViewModel @Inject constructor(private val restorer: ActorRestorer) : ViewModel() {

    private val _state = MutableStateFlow(RestoreUiState())
    val state: StateFlow<RestoreUiState> = _state.asStateFlow()

    /**
     * Restore.md:45 — only the length line re-checks as the reader types,
     * going once the code has its length; every other line stands until the
     * next press.
     */
    fun onCodeChange(value: String) = _state.update {
        val lengthLineGoes = it.result is RestoreResult.MalformedCode && hasRecoveryCodeLength(value)
        it.copy(code = value, result = if (lengthLineGoes) null else it.result)
    }

    fun onForgetOnSignOutChange(value: Boolean) = _state.update { it.copy(forgetOnSignOut = value) }

    fun onSubmit() {
        val current = _state.value
        if (!current.canSubmit) return
        _state.update { it.copy(inProgress = true, result = null) }
        viewModelScope.launch {
            val result = restorer.restore(current.code, forgetOnSignOut = current.forgetOnSignOut)
            _state.update { it.copy(inProgress = false, result = result) }
        }
    }
}
