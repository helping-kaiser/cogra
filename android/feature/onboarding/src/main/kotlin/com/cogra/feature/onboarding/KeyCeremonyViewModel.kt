package com.cogra.feature.onboarding

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.identity.CeremonyBackup
import com.cogra.domain.identity.DeclineEnd
import com.cogra.domain.identity.DeclinedKey
import com.cogra.domain.identity.KeyCeremony
import com.cogra.domain.identity.UnconfirmedBackup
import com.cogra.domain.signing.RegistrationFlow
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/** Why the attach did not land; the same choice retries it. */
enum class AttachError {
    /**
     * Transport failed or the server refused — `ACTOR_KEY_IN_USE` included,
     * whose own line is retired (seam 551, question 71).
     */
    NETWORK,
}

data class KeyCeremonyUiState(
    val inProgress: Boolean = false,
    /** The recovery code, displayed exactly once; never persisted. */
    val recoveryCode: String? = null,
    /** `I've written it down` is running; a second press is refused (RecoveryCode.md:31). */
    val confirming: Boolean = false,
    /** The press did not get the backup onto the server; the code stays (RecoveryCode.md:39). */
    val notSent: Boolean = false,
    /** The server refused the press's attach or upload; the code stays (RecoveryCode.md:41). */
    val notThrough: Boolean = false,
    /** The decline path asks for an explicit confirmation of the price. */
    val confirmingDecline: Boolean = false,
    val attachError: AttachError? = null,
    val done: Boolean = false,
    /** What the snackbar says where the ceremony ended; null when it ended with nothing to say. */
    val ending: CeremonyEnding? = null,
) {
    /** The ceremony ended with its backup on the server: `Key made and backed up.` (RecoveryCode.md:33). */
    val backedUp: Boolean get() = ending == CeremonyEnding.BACKED_UP
}

/** The snackbar where the ceremony's road ends, the reader back where it began. */
enum class CeremonyEnding {
    /**
     * `Key made and backed up.`: the code's backup landed (RecoveryCode.md:33), or a decline over a
     * backed key (KeyDecline.md:17).
     */
    BACKED_UP,

    /** `Key made — no backup yet. You can make a code in settings.`: the decline's key (KeyDecline.md:15). */
    NO_BACKUP,

    /**
     * `That code doesn't work for this account. You can make a new one in settings.`: the account already
     * runs on the key this device holds, so the shown code seals a key it does not (RecoveryCode.md:35,
     * ApplicantWaiting.md:33; jakob 2026-12-04, question 34).
     */
    VOID_CODE,
}

/**
 * The key ceremony as a logged-in step (auth.md "Application" step 3):
 * the key and its code are made in memory and shown; the typed-back
 * code's `I've written it down` keeps the key, attaches its public halves
 * and uploads the sealed backup, all at that moment (RecoveryCode.md:33).
 * A process death before the press leaves nothing (:47) — the code and the
 * key live only in this ViewModel, never in saved state. A later ceremony
 * mints again only over a slot whose key the account's standing shows free:
 * the first keep over a held key reads it first (KeyCeremony.keepAndAttach).
 */
@HiltViewModel
class KeyCeremonyViewModel @Inject constructor(
    private val ceremony: KeyCeremony,
    private val registration: RegistrationFlow,
) : ViewModel() {

    private val _state = MutableStateFlow(KeyCeremonyUiState())
    val state = _state.asStateFlow()

    /** The shown code's key and blob, until the press lands them. */
    private var unconfirmed: UnconfirmedBackup? = null

    /** The decline's key, held for its retries until the press lands it. */
    private var declined: DeclinedKey? = null

    fun onAcceptBackup() {
        if (_state.value.inProgress || _state.value.recoveryCode != null) return
        _state.update { it.copy(inProgress = true, attachError = null) }
        viewModelScope.launch {
            val backup = ceremony.mintWithCode()
            unconfirmed = backup
            _state.update { it.copy(inProgress = false, recoveryCode = backup.code) }
        }
    }

    /** `I've written it down`, the code typed back. */
    fun onCodeSaved() {
        val backup = unconfirmed ?: return
        if (_state.value.confirming) return
        _state.update { it.copy(confirming = true, notSent = false, notThrough = false) }
        viewModelScope.launch {
            when (val ended = ceremony.confirmBackup(backup)) {
                // The approval came first (RecoveryCode.md:37): the ceremony
                // ends with no fault line and no snackbar. With no key left on
                // this device the feed's head shows the restore card
                // (KeyRestoreBanner, the member husk).
                // The slot's own key was the attached one (read before the
                // keep): nothing was kept, so the ceremony ends the way it
                // does for an account whose key is attached, and the snackbar
                // says the shown code is void (RecoveryCode.md:35).
                CeremonyBackup.BACKED_UP, CeremonyBackup.APPROVED_MEANWHILE, CeremonyBackup.ALREADY_ATTACHED -> {
                    unconfirmed = null
                    val ending = when (ended) {
                        CeremonyBackup.BACKED_UP -> CeremonyEnding.BACKED_UP
                        CeremonyBackup.ALREADY_ATTACHED -> CeremonyEnding.VOID_CODE
                        else -> null
                    }
                    _state.update { it.copy(confirming = false, ending = ending) }
                    finish()
                }
                CeremonyBackup.NOT_SENT -> _state.update { it.copy(confirming = false, notSent = true) }
                CeremonyBackup.NOT_THROUGH -> _state.update { it.copy(confirming = false, notThrough = true) }
            }
        }
    }

    fun onDeclineBackup() = _state.update { it.copy(confirmingDecline = true) }

    fun onCancelDecline() = _state.update { it.copy(confirmingDecline = false) }

    /**
     * The stated price accepted: no backup, the key exists only here. The key
     * is minted at the first press and every press after it attaches that
     * same key — never a new one over a key whose attach may have landed.
     */
    fun onConfirmDecline() {
        if (_state.value.inProgress) return
        _state.update { it.copy(inProgress = true, confirmingDecline = false, attachError = null) }
        viewModelScope.launch {
            val key = declined ?: ceremony.mintDeclined().also { declined = it }
            when (val ended = ceremony.confirmDecline(key)) {
                // Approved meanwhile (KeyDecline.md:23): the ceremony ends with
                // no fault line and no snackbar, the slot as it stood before.
                DeclineEnd.ATTACHED, DeclineEnd.ATTACHED_BACKED, DeclineEnd.APPROVED_MEANWHILE -> {
                    declined = null
                    val ending = when (ended) {
                        DeclineEnd.ATTACHED -> CeremonyEnding.NO_BACKUP
                        DeclineEnd.ATTACHED_BACKED -> CeremonyEnding.BACKED_UP
                        else -> null
                    }
                    _state.update { it.copy(inProgress = false, ending = ending) }
                    finish()
                }
                DeclineEnd.NOT_SENT, DeclineEnd.NOT_THROUGH ->
                    _state.update { it.copy(inProgress = false, attachError = AttachError.NETWORK) }
            }
        }
    }

    /** The proof just changed server-side: poll now instead of waiting out the slow delay. */
    private fun finish() {
        registration.ensureAdvancing()
        _state.update { it.copy(done = true) }
    }
}

/** The words the snackbar says for this ending, byte for byte as the boards give them. */
internal val CeremonyEnding.words: Int
    get() = when (this) {
        CeremonyEnding.BACKED_UP -> R.string.backup_made_and_backed_up
        CeremonyEnding.NO_BACKUP -> R.string.backup_made_no_backup
        CeremonyEnding.VOID_CODE -> R.string.backup_code_void
    }
