// THE FOREGROUND'S QUESTION HOW THE ACCOUNT STANDS, mounted once beside the
// shell's other duties: each time the app comes back to the front with an
// account signed in, `me` is read again. The answer records the freeze
// (`AccountFreezeInterceptor`), and the shell turns on it both ways: onto the
// frozen screen, and back into the app when the freeze has ended. A frozen
// account sends no write that could tell, so without this read the end of a
// freeze would wait for the token's next refresh.
//
// The first start is the account read's own (`AccountPreferencesViewModel`).

package com.cogra.app.ui

import androidx.compose.runtime.Composable
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.viewModelScope
import com.cogra.domain.repo.AccountRepository
import com.cogra.domain.store.TokenStore
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.launch
import javax.inject.Inject

@HiltViewModel
class AccountFreezeKeeperViewModel @Inject constructor(
    private val account: AccountRepository,
    private val tokens: TokenStore,
) : ViewModel() {

    private var started = false

    fun onForeground() {
        if (!started) {
            started = true
            return
        }
        viewModelScope.launch {
            // No answer changes nothing: what is known stands until the next one.
            if (tokens.current() != null) account.me()
        }
    }
}

@Composable
fun AccountFreezeKeeper() {
    val keeper: AccountFreezeKeeperViewModel = hiltViewModel()
    LifecycleEventEffect(Lifecycle.Event.ON_START) { keeper.onForeground() }
}
