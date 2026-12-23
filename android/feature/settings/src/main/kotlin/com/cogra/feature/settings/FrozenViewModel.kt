package com.cogra.feature.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.freeze.AccountFreeze
import com.cogra.domain.freeze.SignOutKeepingEverything
import com.cogra.domain.freeze.WatchReaderFreeze
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

data class FrozenUiState(
    /** Which of the two screens stands; null until the device's own record answers, which draws neither. */
    val freeze: AccountFreeze? = null,
    /** The legal hold's sign-out is on its way. */
    val signingOut: Boolean = false,
)

/**
 * Which frozen screen stands, and the legal hold's own sign-out. The ordinary
 * screen signs out through [SettingsViewModel], as Settings' row does; this one
 * is handed nothing that can clear.
 */
@HiltViewModel
class FrozenViewModel @Inject constructor(
    watchReaderFreeze: WatchReaderFreeze,
    private val signOutKeepingEverything: SignOutKeepingEverything,
) : ViewModel() {

    private val _state = MutableStateFlow(FrozenUiState())
    val state = _state.asStateFlow()

    init {
        viewModelScope.launch {
            watchReaderFreeze().collect { reader ->
                // A freeze that ended, or a session that did, leaves the screen as it
                // stands until the shell has turned from it: never the other kind's.
                reader.freeze?.let { freeze -> _state.update { it.copy(freeze = freeze) } }
            }
        }
    }

    /** `Sign out` under a legal hold: no dialog, nothing cleared, whatever the don't-remember switch says. */
    fun onSignOutHeld() {
        if (_state.value.signingOut) return
        _state.update { it.copy(signingOut = true) }
        viewModelScope.launch { signOutKeepingEverything() }
    }
}
