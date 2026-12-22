// The app-shell notice, rendered above the NavHost: the storage-loss notice
// surfaces the StorageHealth mark — secure-store data was lost, never
// silently. A dialog, not a snackbar: a security warning is dismissed, never
// timed out. The reuse notice and the dead lock's notice are the feed's own
// head cards (feature:home `SecurityNoticeCard`, `LockLostNotice`).

package com.cogra.app.ui

import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.cogra.app.R
import com.cogra.core.designsystem.v2.media.CoverKind
import com.cogra.core.designsystem.v2.media.CoversSurface
import com.cogra.domain.store.StorageHealth
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

/** How long a collected notice stays hot without a collector (a configuration change). */
private const val STOP_TIMEOUT_MS = 5_000L

@HiltViewModel
class SecurityNoticeViewModel @Inject constructor(
    private val storageHealth: StorageHealth,
) : ViewModel() {
    val storageLost: StateFlow<Boolean> = storageHealth.storageLost
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), false)

    fun acknowledgeStorageLoss() {
        viewModelScope.launch { storageHealth.acknowledge() }
    }
}

@Composable
fun SecurityNoticeHost() {
    val viewModel: SecurityNoticeViewModel = hiltViewModel()
    val storageLost by viewModel.storageLost.collectAsStateWithLifecycle()
    CoversSurface(open = storageLost, kind = CoverKind.Suspend)
    if (storageLost) {
        StorageLossDialog(onAcknowledge = viewModel::acknowledgeStorageLoss)
    }
}

@Composable
fun StorageLossDialog(onAcknowledge: () -> Unit) {
    AlertDialog(
        onDismissRequest = onAcknowledge,
        title = { Text(stringResource(R.string.storage_notice_title)) },
        text = { Text(stringResource(R.string.storage_notice_body)) },
        confirmButton = {
            TextButton(
                onClick = onAcknowledge,
                modifier = Modifier.testTag("storage_notice_dismiss"),
            ) {
                Text(stringResource(R.string.security_notice_confirm))
            }
        },
        modifier = Modifier.testTag("storage_notice"),
    )
}
