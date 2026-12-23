// A Terms version accepted after its page was left (TermsAccept.md): the reader
// went back while the acceptance was on its way, so the surface they are on now
// says it, once.

package com.cogra.app.ui

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.ui.res.stringResource
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.domain.legal.TermsAcceptance
import com.cogra.feature.legal.R
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.StateFlow
import javax.inject.Inject

@HiltViewModel
class TermsAcceptedViewModel @Inject constructor(
    private val acceptance: TermsAcceptance,
) : ViewModel() {
    val unsaid: StateFlow<Boolean> = acceptance.unsaid

    fun said() = acceptance.said()
}

/** [onSay] shows a line on the shell's snackbar and outlives this effect. */
@Composable
fun TermsAcceptedHost(onSay: (String) -> Unit) {
    val viewModel: TermsAcceptedViewModel = hiltViewModel()
    val unsaid by viewModel.unsaid.collectAsStateWithLifecycle()
    val line = stringResource(R.string.legal_accepted)
    val say by rememberUpdatedState(onSay)
    LaunchedEffect(unsaid) {
        if (unsaid) {
            viewModel.said()
            say(line)
        }
    }
}
