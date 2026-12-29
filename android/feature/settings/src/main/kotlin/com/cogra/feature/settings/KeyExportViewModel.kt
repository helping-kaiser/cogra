package com.cogra.feature.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.identity.ExportActorKey
import com.cogra.domain.identity.ExportedSecret
import com.cogra.domain.store.ActorSeedState
import com.cogra.domain.store.IdentityStore
import com.cogra.domain.store.TokenStore
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.drop
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** What stands in the key step (`KeyStep`, `_shared.jsx`). */
enum class KeyStepStand {
    /** No step: this device holds no key, its store cannot be read, or the read has not answered. */
    NONE,

    /** The phone's own unlock is asked: the lead alone, the key not shown. */
    ASKING,

    /** The unlock was not passed: the lead over `Show my key`. */
    REFUSED,

    /** The key in its two encodings. */
    SHOWN,

    /** A key is kept here and its read fails, on opening or behind the unlock: Your key's own line. */
    NOT_GIVEN,
}

data class KeyExportUiState(
    /** Empty until the gate is passed — a secret is never held early. */
    val secrets: List<ExportedSecret> = emptyList(),
    /** Whether the key's read has its answer, which is what tells empty from not-yet. */
    val revealed: Boolean = false,
    /** Whether this device keeps the key, one that will not open included; false until a read says so. */
    val held: Boolean = false,
    /** The key is here and no unlock has passed for it, or the read behind one broke: `Show my key` asks again. */
    val refused: Boolean = false,
) {
    val stand: KeyStepStand
        get() = when {
            secrets.isNotEmpty() -> KeyStepStand.SHOWN
            !held -> KeyStepStand.NONE
            revealed -> KeyStepStand.NOT_GIVEN
            refused -> KeyStepStand.REFUSED
            else -> KeyStepStand.ASKING
        }

    /** This device keeps no key, and a read said so. */
    val absent: Boolean get() = revealed && !held && secrets.isEmpty()

    /** Names what stands, never the key: a printed state must not carry it. */
    override fun toString(): String = "KeyExportUiState(stand=$stand, revealed=$revealed)"
}

/**
 * The one holder of a shown key: Your key's page and the key step of the
 * sign-out dialog, the deletion request and the grace page. The key is in
 * memory only, and goes when the step closes or the active account changes.
 */
@HiltViewModel
class KeyExportViewModel @Inject constructor(
    private val exportActorKey: ExportActorKey,
    private val identity: IdentityStore,
    tokens: TokenStore,
) : ViewModel() {

    private val _state = MutableStateFlow(KeyExportUiState())
    val state = _state.asStateFlow()

    /** The read in flight; it ends with what it reads for. */
    private var reading: Job? = null
    private var stepOpen = false

    init {
        viewModelScope.launch {
            // A rotated token names the same account and changes nothing here.
            tokens.tokens.map { it?.accountId }.distinctUntilChanged().drop(1).collect {
                forgetKey()
                if (stepOpen) readHeld()
            }
        }
    }

    /** Called only behind the device gate; the screen owns that gate. */
    fun onReveal() {
        if (_state.value.revealed) return
        read {
            val secrets = readOrNull { exportActorKey() }
            _state.update {
                if (secrets == null) it.copy(refused = true) else it.copy(secrets = secrets, revealed = true)
            }
        }
    }

    /**
     * Your key opens. [unlocked] is the phone's own unlock, passed on the
     * surface that led here; without it nothing is read but whether there is
     * a key to ask for. A page that already has its answer keeps it, but for
     * one without the key: a restore may have brought it back since.
     */
    fun onPageOpened(unlocked: Boolean) {
        val shown = _state.value
        if (reading?.isActive == true || (shown != KeyExportUiState() && !shown.absent)) return
        if (unlocked) {
            _state.value = KeyExportUiState(held = true)
            onReveal()
            return
        }
        read {
            _state.value = when (readOrNull { identity.actorSeedState() }) {
                ActorSeedState.ABSENT -> KeyExportUiState(revealed = true)
                ActorSeedState.UNREADABLE -> NotGiven
                ActorSeedState.PRESENT, null -> KeyExportUiState(held = true, refused = true)
            }
        }
    }

    /** The key step stands: whether there is a key to ask the unlock for. */
    fun onStepOpened() {
        stepOpen = true
        readHeld()
    }

    /** The unlock asked on opening was cancelled, or this phone has none to ask. */
    fun onUnlockRefused() = _state.update { it.copy(refused = true) }

    /** The step's surface closed: nothing of the key stays behind it. */
    fun onStepClosed() {
        stepOpen = false
        forgetKey()
    }

    private fun readHeld() = read {
        _state.value = when (readOrNull { identity.actorSeedState() }) {
            ActorSeedState.PRESENT -> KeyExportUiState(held = true)
            ActorSeedState.UNREADABLE -> NotGiven
            ActorSeedState.ABSENT -> KeyExportUiState(revealed = true)
            null -> KeyExportUiState()
        }
    }

    private fun forgetKey() {
        reading?.cancel()
        _state.value = KeyExportUiState()
    }

    private fun read(block: suspend () -> Unit) {
        reading?.cancel()
        reading = viewModelScope.launch { block() }
    }

    /**
     * A store that cannot answer shows no key and says nothing of it: the
     * step stands on surfaces whose own acts must go on.
     */
    private suspend fun <T> readOrNull(read: suspend () -> T): T? =
        runCatching { read() }.onFailure { if (it is CancellationException) throw it }.getOrNull()

    private companion object {
        /** A kept key that will not open: there is nothing to ask the unlock for. */
        val NotGiven = KeyExportUiState(held = true, revealed = true)
    }
}
