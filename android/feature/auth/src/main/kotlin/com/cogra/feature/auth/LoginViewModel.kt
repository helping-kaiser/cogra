package com.cogra.feature.auth

import android.os.Build
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.faultAsAnswer
import com.cogra.domain.identity.LogIn
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

data class LoginUiState(
    val email: String = "",
    val password: String = "",
    /** The "don't remember me" opt-in (auth.md "Sign-out"); default off. */
    val forgetOnSignOut: Boolean = false,
    val inProgress: Boolean = false,
    /** The refusal to render; null when none. */
    val error: ErrorCode? = null,
    val transportFailed: Boolean = false,
    /** The sign-in is taken and its session stored. */
    val signedIn: Boolean = false,
) {
    /** Sign in waits while either field is empty (SignIn.md:87). */
    val waiting: Boolean get() = email.isBlank() || password.isEmpty()

    val canSubmit: Boolean get() = !waiting && !inProgress
}

/**
 * Success flips the token store. Signed out, the app's auth-state holder then
 * navigates; over a session the screen's own door does, on [LoginUiState.signedIn].
 */
@HiltViewModel
class LoginViewModel @Inject constructor(private val logIn: LogIn) : ViewModel() {

    private val _state = MutableStateFlow(LoginUiState())
    val state: StateFlow<LoginUiState> = _state.asStateFlow()

    // A changed credential drops a session held for the old one: the retry
    // press reuses a held session only for the sign-in it was made for.
    // A line the server answered stands until that press (SignIn.md:79).
    fun onEmailChange(value: String) {
        if (value != _state.value.email) logIn.forgetHeldSession()
        _state.update { it.copy(email = value, transportFailed = false) }
    }

    fun onPasswordChange(value: String) {
        if (value != _state.value.password) logIn.forgetHeldSession()
        _state.update { it.copy(password = value, transportFailed = false) }
    }

    fun onForgetOnSignOutChange(value: Boolean) = _state.update { it.copy(forgetOnSignOut = value) }

    fun onSubmit() {
        val current = _state.value
        if (!current.canSubmit) return
        _state.update { it.copy(inProgress = true, error = null, transportFailed = false) }
        viewModelScope.launch {
            val outcome = logIn.logIn(
                current.email.trim(),
                current.password,
                Build.MODEL,
                forgetOnSignOut = current.forgetOnSignOut,
            ).faultAsAnswer()
            when (outcome) {
                is Outcome.Success -> _state.update { it.copy(inProgress = false, signedIn = true) }
                is Outcome.Refused -> _state.update {
                    it.copy(inProgress = false, error = outcome.errors.first().code)
                }
                is Outcome.Failed -> _state.update {
                    it.copy(inProgress = false, transportFailed = true)
                }
            }
        }
    }
}
