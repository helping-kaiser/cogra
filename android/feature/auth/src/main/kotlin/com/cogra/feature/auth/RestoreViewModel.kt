package com.cogra.feature.auth

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.CograLog
import com.cogra.domain.faultClasses
import com.cogra.domain.identity.ActorRestorer
import com.cogra.domain.identity.DeviceLock
import com.cogra.domain.identity.HoldAnswer
import com.cogra.domain.identity.RestoreResult
import com.cogra.domain.identity.hasRecoveryCodeLength
import com.cogra.domain.store.TokenStore
import dagger.hilt.android.lifecycle.HiltViewModel
import java.io.IOException
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** Why a ticked restore did not start. */
enum class RestoreLockFault {
    /** The lock answered anything but held, or did not answer (Restore.md:37). */
    NOT_HELD,

    /** This device's own: its store did not take the lock, or the account is not signed in (Restore.md:35). */
    DEVICE,
}

data class RestoreUiState(
    val code: String = "",
    /** The "don't remember me" opt-in (auth.md "Sign-out"); default off. */
    val forgetOnSignOut: Boolean = false,
    val inProgress: Boolean = false,
    val result: RestoreResult? = null,
    val lockFault: RestoreLockFault? = null,
) {
    val restored: Boolean get() = result == RestoreResult.Restored

    /** The press is taken: until its answer, and once restored until the screen has left. */
    val held: Boolean get() = inProgress || restored

    /** Restore.md:55-57 — any character wakes the button, a space included. */
    val canSubmit: Boolean get() = code.isNotEmpty() && !held
}

/**
 * Key recovery on this device: the account's blob opened with the
 * user's recovery code (auth.md "Key recovery"). With "don't remember" ticked
 * the device lock is held first, and without it the restore never starts
 * (Restore.md:37).
 */
@HiltViewModel
class RestoreViewModel @Inject constructor(
    private val restorer: ActorRestorer,
    private val deviceLock: DeviceLock,
    private val tokens: TokenStore,
) : ViewModel() {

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
        if (current.forgetOnSignOut && !hasRecoveryCodeLength(current.code)) {
            // Answered before a lock is asked for: a mistyped length spends none of the hour's issues.
            val length = RestoreResult.MalformedCode("not a recovery code's length")
            _state.update { it.copy(result = length, lockFault = null) }
            return
        }
        _state.update { it.copy(inProgress = true, result = null, lockFault = null) }
        viewModelScope.launch {
            val fault = if (current.forgetOnSignOut) lockFault() else null
            if (fault != null) {
                _state.update { it.copy(inProgress = false, lockFault = fault) }
                return@launch
            }
            val result = restorer.restore(current.code, forgetOnSignOut = current.forgetOnSignOut)
            _state.update { it.copy(inProgress = false, result = result) }
        }
    }

    /**
     * Null once the signed-in account holds its device lock. A lock outlives a
     * restore that then fails: it seals nothing by itself, the next press uses
     * it, and an account flagged at its sign-in still needs it.
     */
    private suspend fun lockFault(): RestoreLockFault? {
        val account = tokens.current()?.accountId ?: return RestoreLockFault.DEVICE
        val answer = try {
            deviceLock.hold(account)
        } catch (e: IOException) {
            CograLog.w("Restore") { "the device's store did not take the lock: ${e.faultClasses()}" }
            return RestoreLockFault.DEVICE
        }
        return when (answer) {
            // The lock is this account's; another one signed in meanwhile holds none.
            HoldAnswer.Held -> RestoreLockFault.DEVICE.takeIf { tokens.current()?.accountId != account }
            is HoldAnswer.NotHeld -> RestoreLockFault.NOT_HELD
        }
    }
}
