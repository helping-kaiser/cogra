// THE `Didn't sign` REOPEN ASK, mounted once beside the shell's other start-time
// duties (`DeviceLockKeeper`): each time an account is signed in — at app
// start, at sign-in, at a switch — the acts an earlier process left in flight
// for it are asked after, once per process and account (`DidntSignReopen`,
// seam 650 point 1; SigningAfterClose.md:37). Nothing is signed or sent; a
// store fault is left for the next start.

package com.cogra.app.ui

import androidx.compose.runtime.Composable
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.CograLog
import com.cogra.domain.didntsign.DidntSignReopen
import com.cogra.domain.faultClasses
import com.cogra.domain.store.TokenStore
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import java.io.IOException
import javax.inject.Inject

@HiltViewModel
class DidntSignKeeperViewModel @Inject constructor(
    private val reopen: DidntSignReopen,
    private val tokens: TokenStore,
) : ViewModel() {
    init {
        viewModelScope.launch {
            tokens.tokens.map { it?.accountId }.distinctUntilChanged().collect { account ->
                if (account != null) {
                    try {
                        reopen.askOnce(account)
                    } catch (e: IOException) {
                        // the device's own store did not answer: the next start asks again
                        CograLog.w("DidntSignKeeper") { "in-flight entries not asked after: ${e.faultClasses()}" }
                    }
                }
            }
        }
    }
}

@Composable
fun DidntSignKeeper() {
    hiltViewModel<DidntSignKeeperViewModel>()
}
