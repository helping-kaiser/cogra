package com.cogra.feature.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.Outcome
import com.cogra.domain.settings.SettingsRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * Whether the account has no backup, by the account's own answer alone: a
 * read that is out or failed says nothing of it. Apart from
 * [KeyExportViewModel], so the holder of a shown key asks no server.
 */
@HiltViewModel
class KeyAbsentViewModel @Inject constructor(private val settings: SettingsRepository) : ViewModel() {

    private val _noBackup = MutableStateFlow(false)
    val noBackup = _noBackup.asStateFlow()

    fun onAbsent() {
        viewModelScope.launch {
            val account = (settings.settingsAccount() as? Outcome.Success)?.value ?: return@launch
            _noBackup.value = account.keyBackupCreatedAt == null
        }
    }
}
