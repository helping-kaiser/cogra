package com.cogra.feature.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.Outcome
import com.cogra.domain.identity.SecurityNotices
import com.cogra.domain.settings.SettingsRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

/** What the page can say of a key that is not here (YourKeyAbsent.md). */
enum class KeyAbsence {
    /** A backup may bring it here: `Restore the key`. */
    RESTORABLE,

    /** The account has no backup yet, and the key is elsewhere (`:13`). */
    NO_BACKUP,

    /** The only key went with a lock on this device: the account can never sign again (`:29`, `:31`). */
    GONE,
}

/**
 * Where a key that is not here stands: whether there is a backup, by the
 * account's own answer alone (a read that is out or failed says nothing of
 * it), and whether this device was told that the only key is gone. Apart from
 * [KeyExportViewModel], so the holder of a shown key asks no server.
 */
@HiltViewModel
class KeyAbsentViewModel @Inject constructor(
    private val settings: SettingsRepository,
    notices: SecurityNotices,
) : ViewModel() {

    /** Whether the account has a backup; null until it has answered. */
    private val backup = MutableStateFlow<Boolean?>(null)

    /** Null until this device's own store has answered, so no way is shown that then goes. */
    val absence: StateFlow<KeyAbsence?> =
        combine(backup, notices.keyGone, notices.lockLost) { backup, keyGone, lockLost ->
            when {
                // A backup that is there after all brings the key back.
                backup == true -> KeyAbsence.RESTORABLE
                // Told and put away, or still being told: the same fact.
                keyGone || (lockLost && backup == false) -> KeyAbsence.GONE
                backup == false -> KeyAbsence.NO_BACKUP
                else -> KeyAbsence.RESTORABLE
            }
        }.stateIn(viewModelScope, SharingStarted.Eagerly, null)

    fun onAbsent() {
        viewModelScope.launch {
            val account = (settings.settingsAccount() as? Outcome.Success)?.value ?: return@launch
            backup.value = account.keyBackupCreatedAt != null
        }
    }
}
