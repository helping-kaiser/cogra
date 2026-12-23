package com.cogra.feature.settings

import androidx.annotation.StringRes
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.AccountDeletionPath
import com.cogra.domain.AccountState
import com.cogra.domain.LicenseChoice
import com.cogra.domain.Outcome
import com.cogra.domain.SessionInfo
import com.cogra.domain.deletion.AccountDeletion
import com.cogra.domain.deletion.AccountDeletionState
import com.cogra.domain.deletion.DeletionStanding
import com.cogra.domain.feed.FeedFilter
import com.cogra.domain.feed.ReaderDefaults
import com.cogra.domain.freeze.SignOutOverSealedSet
import com.cogra.domain.identity.DeviceLock
import com.cogra.domain.identity.LockFault
import com.cogra.domain.identity.LockedSignOut
import com.cogra.domain.identity.SignOut
import com.cogra.domain.repo.SessionRepository
import com.cogra.domain.settings.PendingEmailChange
import com.cogra.domain.settings.SensitiveContentChoice
import com.cogra.domain.settings.SettingsAccount
import com.cogra.domain.settings.SettingsRepository
import com.cogra.domain.settings.UNVEIL_LEVEL
import com.cogra.domain.stance.KeptPickStore
import com.cogra.domain.stance.StanceInputMode
import com.cogra.domain.stance.opinions
import com.cogra.domain.store.ActorSeedState
import com.cogra.domain.store.DevicePreferences
import com.cogra.domain.store.IdentityStore
import com.cogra.domain.store.ThemeChoice
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.receiveAsFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.time.Instant
import javax.inject.Inject

/** Which door the Email row opens (Settings.md :91-103; G1/G2 ruled). */
enum class EmailDoor {
    /** No change in flight, or the last one ran out: the change request. */
    REQUEST,

    /** A side is still owed: the confirmation, on the owed side. */
    CONFIRM,

    /** An applicant whose address is not verified yet: their own change, even while pending (G2). */
    APPLICANT,
}

data class SettingsUiState(
    /** The one Settings read; null until it answers, and when it cannot. */
    val account: SettingsAccount? = null,
    /** Whether this phone holds the account's actor key. */
    val actorKeyHere: Boolean = false,
    /** How many plain picks wait unsigned for their review (Settings.md:75, KeptPicksReview.md:37). */
    val keptPicks: Int = 0,
    /** The moment the ages read from — the read's own. */
    val now: Instant = Instant.EPOCH,
    val theme: ThemeChoice = ThemeChoice.AUTO,
    val stanceInputMode: StanceInputMode = StanceInputMode.Default,
    val showExactValues: Boolean = false,
    val forgetOnSignOut: Boolean = false,
    /** The session whose revoke is in flight. */
    val revokingSessionId: String? = null,
    /** The sessions whose revoke did not go through: each row keeps its line until Retry. */
    val revokeFailed: Set<String> = emptySet(),
    val revokingOthers: Boolean = false,
    /** `Sign out everywhere else` got no answer: its line and Retry stand in its place (Settings.md:113). */
    val revokeOthersFailed: Boolean = false,
    val signingOut: Boolean = false,
    val signOutConfirmOpen: Boolean = false,
    /** `SignOutClear` stands over the page: a backed key's forget-on sign-out asks first (Settings.md:191). */
    val signOutClearOpen: Boolean = false,
    /** Which of SignOutConfirm's answers runs: only its own place reads `Signing out…` (SignOutConfirm.md:25). */
    val signOutPressed: SignOutAnswer? = null,
    /** `Sign out, keep them locked` did not go through: its line stands (SignOutConfirm.md:27, :29, :31). */
    val lockFault: LockFault? = null,
    /** `EraseConfirm` stands over the page; nothing is erased before an answer. */
    val eraseConfirmOpen: Boolean = false,
    /**
     * THE READER'S FEED DEFAULT (SettingsReading.md): the filter every feed
     * opens with, kept on this device — CoGra's own until the reader sets one.
     */
    val readerDefault: FeedFilter = FeedFilter.DEFAULT,
    /** What your feed shows' staged filter; null when its sheet is closed. */
    val readingSheet: FeedFilter? = null,
    /** The default license sheet's staged pair; null when the sheet is closed. */
    val licenseSheet: LicenseChoice? = null,
    /** The optimistic default while its save is in flight (K4.1). */
    val licenseSaving: LicenseChoice? = null,
    /** A save that did not go through — what Retry sends again. */
    val licenseFailed: LicenseChoice? = null,
    /** The account's `Always unveil sensitive content` — the account's, never this phone's. */
    val alwaysUnveil: Boolean = false,
    /** `AlwaysShowConfirm` stands over the page; the switch stays off before an answer. */
    val unveilConfirmOpen: Boolean = false,
    /** The value whose write did not go through, kept for its Retry; null while no failure stands. */
    val unveilFailed: Boolean? = null,
    /**
     * Where the account stands on deletion: the server's path (OS-15) and
     * the confirmed deletion in its grace. Null until the read answers.
     */
    val deletion: DeletionStanding? = null,
    /** The band's Cancel is in flight. */
    val cancelingDeletion: Boolean = false,
    /** The band's Cancel got no answer: its line and Retry stand in Cancel's place (SettingsDeleting.md:17). */
    val cancelDeletionFailed: Boolean = false,
) {
    /** The confirmed deletion in its grace, if one is: the band stands and the row counts down. */
    val graceDeletion: AccountDeletion?
        get() = deletion?.deletion

    /**
     * The row's locked look — exactly when neither deletion verb answers from
     * here (`deletionPath == LOCKED`; an unknown path is the weaker claim).
     */
    val deletionLocked: Boolean
        get() = deletion?.path == AccountDeletionPath.LOCKED || deletion?.path == AccountDeletionPath.UNKNOWN

    /** This device first, then the rest in the read's order — keyed 1..n by position. */
    val sessions: List<SessionInfo>
        get() = account?.sessions.orEmpty().sortedByDescending { it.isCurrent }

    /** What the Default license row reads. Null in the account reads as public domain. */
    val defaultLicense: LicenseChoice
        get() = licenseSaving ?: account?.defaultLicense ?: LicenseChoice.PublicDomain

    /** A change with a side still owed; one past its window is no change at all. */
    val pendingEmailChange: PendingEmailChange?
        get() = account?.pendingEmailChange?.takeIf { it.expiresAt.isAfter(now) }

    /** A recovery code is known to exist; an unread account reads as none, the safe reading. */
    val backupMade: Boolean
        get() = account?.keyBackupCreatedAt != null

    /** The applicant before the key ceremony: no actor key is bound yet. */
    val beforeKeyCeremony: Boolean
        get() = account != null && account.actorPubkey == null

    val emailDoor: EmailDoor
        get() = when {
            account?.accountState == AccountState.APPLICANT && !account.emailVerified -> EmailDoor.APPLICANT
            pendingEmailChange != null -> EmailDoor.CONFIRM
            else -> EmailDoor.REQUEST
        }
}

/** One-shot answers the page says once (a consumed event, never a sticky flag). */
sealed interface SettingsEvent {
    /** A snackbar; [arg] fills the string's one placeholder when it has one. */
    data class Snackbar(@StringRes val text: Int, val arg: String? = null, val argRes: Int? = null) : SettingsEvent

    /** After a revoke, focus moves to this session's row (next, else previous). */
    data class FocusSession(val id: String) : SettingsEvent

    /** The dialog closed without signing out: focus returns to the Sign out row. */
    data object FocusSignOut : SettingsEvent

    /** The erase dialog closed with nothing erased: focus returns to its row (EraseConfirm.md:23). */
    data object FocusErase : SettingsEvent

    /** The always-show dialog closed: focus returns to the switch (AlwaysShowConfirm.md:11, :15, :17). */
    data object FocusUnveil : SettingsEvent

    /** The Delete account row opens [door]. */
    data class OpenDeletion(val door: DeletionDoor) : SettingsEvent
}

/** SignOutConfirm's two answers that sign out (SignOutConfirm.md:19, :23). */
enum class SignOutAnswer { LOCK, ERASE }

/** Which screen the Delete account row opens. */
enum class DeletionDoor {
    /** No deletion in its grace: the request screen (`DeleteAccount.md:3`). */
    REQUEST,

    /** A confirmed deletion in its grace: the grace page (`SettingsDeleting.md:13`). */
    PENDING,
}

@HiltViewModel
class SettingsViewModel @Inject constructor(
    private val settings: SettingsRepository,
    private val sessions: SessionRepository,
    private val signOut: SignOut,
    private val identity: IdentityStore,
    private val device: DevicePreferences,
    private val sensitive: SensitiveContentChoice,
    private val deletionState: AccountDeletionState,
    private val deviceLock: DeviceLock,
    private val readerDefaults: ReaderDefaults,
    /** The picks kept while the key was elsewhere: the Key backup group's last row (Settings.md:75). */
    private val keptPicks: KeptPickStore,
    private val sealedSet: SignOutOverSealedSet,
) : ViewModel() {

    private val _state = MutableStateFlow(SettingsUiState())
    val state = _state.asStateFlow()

    private val _events = Channel<SettingsEvent>(Channel.BUFFERED)
    val events = _events.receiveAsFlow()

    /** The clock the ages read; a test pins it. */
    internal var clock: () -> Instant = Instant::now

    init {
        viewModelScope.launch {
            keptPicks.watch().collect { kept -> _state.update { it.copy(keptPicks = kept.opinions().size) } }
        }
        viewModelScope.launch {
            identity.stanceInputMode.collect { mode -> _state.update { it.copy(stanceInputMode = mode) } }
        }
        viewModelScope.launch {
            readerDefaults.current.collect { default -> _state.update { it.copy(readerDefault = default) } }
        }
        viewModelScope.launch {
            device.theme.collect { theme -> _state.update { it.copy(theme = theme) } }
        }
        viewModelScope.launch {
            device.showExactValues.collect { on -> _state.update { it.copy(showExactValues = on) } }
        }
        viewModelScope.launch {
            sensitive.alwaysUnveil.collect { on -> _state.update { it.copy(alwaysUnveil = on) } }
        }
        // The account's deletion, as every surface reads it: a cancel pressed
        // on the band anywhere takes it away here too.
        viewModelScope.launch {
            deletionState.standing.collect { standing ->
                _state.update { it.copy(deletion = standing, now = clock()) }
            }
        }
    }

    /** Re-reads the account — on every arrival, so a subpage's change shows on return. */
    fun refresh() {
        viewModelScope.launch { deletionState.refresh() }
        viewModelScope.launch {
            val keyHere = identity.actorSeed() != null
            val forget = identity.forgetOnSignOut()
            val read = settings.settingsAccount()
            // The account's own answer, so a choice made on the web (or
            // another phone) reads here (Settings.md: it follows the account).
            (read as? Outcome.Success)?.value?.let { sensitive.record(it.contentFilteringSeverityLevel) }
            _state.update {
                it.copy(
                    account = (read as? Outcome.Success)?.value ?: it.account,
                    actorKeyHere = keyHere,
                    forgetOnSignOut = forget,
                    now = clock(),
                )
            }
        }
    }

    // ------------------------------------------------------------ device

    /** Repaints at once; the device's choice, never the account's. */
    fun onTheme(choice: ThemeChoice) {
        viewModelScope.launch { device.setTheme(choice) }
    }

    fun onStanceInputMode(mode: StanceInputMode) {
        viewModelScope.launch { identity.setStanceInputMode(mode) }
    }

    fun onShowExactValues() {
        val next = !_state.value.showExactValues
        viewModelScope.launch { device.setShowExactValues(next) }
    }

    /** Flips with no dialog and never signs out. */
    fun onForgetOnSignOut() {
        val next = !_state.value.forgetOnSignOut
        _state.update { it.copy(forgetOnSignOut = next) }
        viewModelScope.launch {
            identity.setForgetOnSignOut(next)
            // The lock follows behind the flipped switch (sign-out-custody
            // §3.4): obtained when on, discarded when off, never waited on.
            deviceLock.followForgetSwitch(next)
        }
    }

    // --------------------------------------------------- default license

    /**
     * WHAT YOUR FEED SHOWS (SettingsReading.md): the sheet opens on the
     * reader's own default, or CoGra's where they set none; every tap stages.
     */
    fun onOpenReading() = _state.update { it.copy(readingSheet = it.readerDefault) }

    fun onStageReading(filter: FeedFilter) = _state.update {
        if (it.readingSheet == null) it else it.copy(readingSheet = filter)
    }

    /** HERE `Reset` STAGES COGRA'S DEFAULT (SettingsReading.md:21) — the one place a reader gets back to it. */
    fun onResetReading() = onStageReading(FeedFilter.DEFAULT)

    /** Scrim, swipe, Back: the default is what it was and nothing staged applies. */
    fun onDismissReading() = _state.update { it.copy(readingSheet = null) }

    /** Done: the sheet closes and the staged filter is saved as the reader's own default, on this device. */
    fun onReadingDone() {
        val staged = _state.value.readingSheet ?: return
        _state.update { it.copy(readingSheet = null, readerDefault = staged) }
        viewModelScope.launch { readerDefaults.save(staged) }
    }

    fun onOpenLicense() = _state.update { it.copy(licenseSheet = it.defaultLicense) }

    fun onStageLicense(choice: LicenseChoice) = _state.update {
        if (it.licenseSheet == null) it else it.copy(licenseSheet = choice)
    }

    /** Scrim, swipe, Back: discard — nothing staged applies. */
    fun onDismissLicense() = _state.update { it.copy(licenseSheet = null) }

    /** Done: the sheet closes, the row reads the pair at once, the save follows (K4.1). */
    fun onLicenseDone() {
        val staged = _state.value.licenseSheet ?: return
        _state.update { it.copy(licenseSheet = null) }
        saveLicense(staged)
    }

    fun onRetryLicense() {
        val failed = _state.value.licenseFailed ?: return
        saveLicense(failed)
    }

    private fun saveLicense(choice: LicenseChoice) {
        _state.update { it.copy(licenseSaving = choice, licenseFailed = null) }
        viewModelScope.launch {
            // Public domain is the default itself: the explicit null restores it.
            val outcome = settings.setDefaultLicense(choice.takeUnless { it == LicenseChoice.PublicDomain })
            _state.update { s ->
                when (outcome) {
                    is Outcome.Success -> s.copy(
                        licenseSaving = null,
                        account = s.account?.copy(defaultLicense = outcome.value),
                    )
                    // It reverts, and the row says so with Retry (the hold's row vehicle).
                    else -> s.copy(licenseSaving = null, licenseFailed = choice)
                }
            }
        }
    }

    // ------------------------------------------------- sensitive content

    /** Only the latest flip's failure may put the switch back. */
    private var unveilSave = 0

    /**
     * The switch's tap. Off, it asks first and nothing turns on before an
     * answer (AlwaysShowConfirm.md:3); on, it turns off at once (`:7`).
     */
    fun onAlwaysUnveil() {
        if (_state.value.alwaysUnveil) saveUnveil(false) else _state.update { it.copy(unveilConfirmOpen = true) }
    }

    /** The dialog's `Turn on` (`:11`): it closes and the one write goes; a second press is no second write. */
    fun onTurnOnUnveil() {
        if (!_state.value.unveilConfirmOpen) return
        closeUnveilConfirm()
        saveUnveil(true)
    }

    /** Cancel, the scrim or Back (`:15`, `:17`): the switch stays off and nothing is saved. */
    fun onDismissUnveilConfirm() = closeUnveilConfirm()

    private fun closeUnveilConfirm() {
        _state.update { it.copy(unveilConfirmOpen = false) }
        viewModelScope.launch { _events.send(SettingsEvent.FocusUnveil) }
    }

    /** The failed row's Retry: the same write asked again, with no dialog (Settings.md:53). */
    fun onRetryUnveil() {
        saveUnveil(_state.value.unveilFailed ?: return)
    }

    /**
     * Saves to the account, optimistically: every veil answers at once. A
     * write that does not go through, no answer or an answered refusal
     * alike, puts the switch back and leaves its row the failure line with
     * Retry — never the snackbar (Settings.md:53).
     */
    private fun saveUnveil(on: Boolean) {
        val before = sensitive.level.value
        _state.update { it.copy(unveilFailed = null) }
        sensitive.record(if (on) UNVEIL_LEVEL else null)
        val save = ++unveilSave
        viewModelScope.launch {
            val outcome = settings.setAlwaysUnveil(on)
            if (save != unveilSave) return@launch
            if (outcome is Outcome.Success) {
                sensitive.record(outcome.value)
            } else {
                sensitive.record(before)
                _state.update { it.copy(unveilFailed = on) }
            }
        }
    }

    // ---------------------------------------------------------- sessions

    fun onRevokeSession(id: String) {
        val s = _state.value
        if (s.revokingSessionId != null || s.revokingOthers) return
        val ordered = s.sessions
        val index = ordered.indexOfFirst { it.id == id }
        val session = ordered.getOrNull(index) ?: return
        // A Retry asks the same revoke again: its line gives way to Revoke's wait.
        _state.update { it.copy(revokingSessionId = id, revokeFailed = it.revokeFailed - id) }
        viewModelScope.launch {
            when (sessions.revokeSession(id)) {
                is Outcome.Success -> {
                    _state.update {
                        it.copy(
                            revokingSessionId = null,
                            account = it.account?.copy(sessions = it.account.sessions.filterNot { x -> x.id == id }),
                        )
                    }
                    _events.send(
                        SettingsEvent.Snackbar(
                            R.string.settings_session_revoked,
                            arg = session.deviceLabel,
                            argRes = R.string.settings_session_unnamed,
                        ),
                    )
                    val next = ordered.getOrNull(index + 1) ?: ordered.getOrNull(index - 1)
                    next?.let { _events.send(SettingsEvent.FocusSession(it.id)) }
                }
                // No answer and an answered refusal alike: the row stays with
                // its own line and Retry, never the snackbar (Settings.md:111).
                is Outcome.Failed, is Outcome.Refused -> _state.update {
                    it.copy(revokingSessionId = null, revokeFailed = it.revokeFailed + id)
                }
            }
        }
    }

    fun onRevokeOthers() {
        val s = _state.value
        if (s.revokingSessionId != null || s.revokingOthers) return
        _state.update { it.copy(revokingOthers = true, revokeOthersFailed = false) }
        viewModelScope.launch {
            when (sessions.revokeOtherSessions()) {
                is Outcome.Success -> {
                    _state.update {
                        it.copy(
                            revokingOthers = false,
                            account = it.account?.copy(sessions = it.account.sessions.filter { x -> x.isCurrent }),
                        )
                    }
                    _events.send(SettingsEvent.Snackbar(R.string.settings_sessions_elsewhere_done))
                }
                // No answer: every session row stays and the row's own line stands
                // with Retry in its place, never the snackbar (Settings.md:113).
                is Outcome.Failed -> _state.update { it.copy(revokingOthers = false, revokeOthersFailed = true) }
                is Outcome.Refused -> {
                    _state.update { it.copy(revokingOthers = false) }
                    refresh()
                }
            }
        }
    }

    // ---------------------------------------------------- delete account

    /**
     * The Delete account row (Settings.md :36-40, SettingsDeleting.md :13):
     * locked, it answers with the snackbar and opens nothing; in the grace it
     * opens the grace page; otherwise the request screen. Nothing is ever
     * deleted from the row. The path is the server's — never the application.
     */
    fun onDeleteAccount() {
        val s = _state.value
        viewModelScope.launch {
            when {
                s.deletionLocked -> _events.send(SettingsEvent.Snackbar(R.string.settings_ending_locked))
                s.graceDeletion != null -> _events.send(SettingsEvent.OpenDeletion(DeletionDoor.PENDING))
                else -> _events.send(SettingsEvent.OpenDeletion(DeletionDoor.REQUEST))
            }
        }
    }

    /**
     * The band's Cancel (SettingsDeleting.md :15, :17): called off with no
     * dialog; the band goes, the row reads `Delete account` again, the
     * footnote returns, and the canceled snackbar — never with Undo. With no
     * answer the band and the deletion still stand, and the band's own line
     * stands with Retry in Cancel's place, never the snackbar (:17).
     */
    fun onCancelDeletion() {
        if (_state.value.cancelingDeletion) return
        _state.update { it.copy(cancelingDeletion = true, cancelDeletionFailed = false) }
        viewModelScope.launch {
            val outcome = deletionState.cancel()
            _state.update { it.copy(cancelingDeletion = false, cancelDeletionFailed = outcome is Outcome.Failed) }
            if (outcome is Outcome.Failed) return@launch
            _events.send(
                SettingsEvent.Snackbar(
                    if (outcome is Outcome.Success) R.string.deletion_canceled else checkNotNull(faultOf(outcome)),
                ),
            )
        }
    }

    // ---------------------------------------------------------- sign out

    /**
     * The four branches (Settings.md:187-193): remembered → the session ends
     * and the key stays; forgotten with no key on this phone → the custody
     * set is cleared, no dialog; forgotten with a backup positively known →
     * `Sign out and clear this app?` asks first, every time (SignOutClear.md:3,
     * :5); forgotten with the key here and no KNOWN backup → `Sign out without
     * a backup?`. An unknown backup state (the read did not answer) takes the
     * last: a needless dialog costs a tap, a wrong erase costs the only key
     * (custody packet §8, "unknown → ask"). A stored key that will not open
     * is a key here, for the same reason.
     *
     * No key on this phone may also mean one still SEALED here, left so by a
     * sign-in under a legal hold: that set is the only copy and is never
     * cleared, so the session alone ends ([SignOutOverSealedSet]).
     */
    fun onSignOut() {
        if (_state.value.signingOut) return
        viewModelScope.launch {
            if (!identity.forgetOnSignOut()) {
                endSession()
                return@launch
            }
            val keyHere = identity.actorSeedState() != ActorSeedState.ABSENT
            val backedUp = _state.value.account?.keyBackupCreatedAt != null
            when {
                !keyHere -> if (sealedSet.applies()) endSessionOverSealedSet() else endSession()
                backedUp -> _state.update { it.copy(signOutClearOpen = true) }
                else -> _state.update { it.copy(signOutConfirmOpen = true, lockFault = null) }
            }
        }
    }

    /**
     * SignOutClear's `Sign out` (SignOutClear.md:15): the forget-on sign-out —
     * the key, the draft, the kept picks, the DidntSign rows, the did-not-land
     * cards and the seen list's copy cleared, whatever the server answers. The
     * dialog holds while it runs, `Signing out…` past 200ms (`:17`); a second
     * press is no second sign-out.
     */
    fun onSignOutClear() {
        if (_state.value.signingOut) return
        viewModelScope.launch { endSession() }
    }

    /** Cancel, the scrim or Back (SignOutClear.md:19-23): still signed in, nothing cleared, focus back on Sign out. */
    fun onDismissSignOutClear() {
        _state.update { it.copy(signOutClearOpen = false) }
        viewModelScope.launch { _events.send(SettingsEvent.FocusSignOut) }
    }

    /**
     * `Sign out, keep them locked` (SignOutConfirm.md:19): the set sealed and
     * the session ended ([SignOut.signOutKeepingLocked]); the token clear
     * flips the auth phase and the graph lands on sign-in. On a fault the
     * dialog stays up with its three answers and the fault's line, nothing
     * touched (`:27`, `:29`, `:31`). Only this answer reads `Signing out…`
     * while it waits (`:25`).
     */
    fun onSignOutKeepLocked() {
        if (_state.value.signingOut) return
        _state.update { it.copy(signingOut = true, signOutPressed = SignOutAnswer.LOCK, lockFault = null) }
        viewModelScope.launch {
            when (val out = signOut.signOutKeepingLocked()) {
                LockedSignOut.SignedOut -> Unit
                is LockedSignOut.Stayed -> _state.update {
                    it.copy(signingOut = false, signOutPressed = null, lockFault = out.fault)
                }
            }
        }
    }

    /**
     * Erase them and sign out: the custody set goes, and the session with it.
     * The dialog holds while the sign-out runs, its pressed answer reading
     * `Signing out…` past 200ms (SignOutConfirm.md); the session's end takes
     * the page away. A second press is no second sign-out.
     */
    fun onEraseAndSignOut() {
        if (_state.value.signingOut) return
        _state.update { it.copy(signOutPressed = SignOutAnswer.ERASE) }
        viewModelScope.launch { endSession() }
    }

    /** Scrim or Back: still signed in, nothing erased, focus back on Sign out. */
    fun onDismissSignOutConfirm() {
        _state.update { it.copy(signOutConfirmOpen = false, lockFault = null) }
        viewModelScope.launch { _events.send(SettingsEvent.FocusSignOut) }
    }

    /** Neither sign-out ask stands any more, and none was answered: the surface that raised it gave way. */
    fun closeSignOutAsks() = _state.update {
        it.copy(signOutConfirmOpen = false, signOutClearOpen = false, lockFault = null)
    }

    /** Make a recovery code: the dialog closes; the caller opens the backup, still signed in. */
    fun onMakeRecoveryCode() = _state.update { it.copy(signOutConfirmOpen = false) }

    // ------------------------------------------------------- clearing data

    /** `Erase everything from this app`: the dialog asks; nothing is erased yet (EraseConfirm.md:3). */
    fun onErase() = _state.update { it.copy(eraseConfirmOpen = true) }

    /**
     * The dialog's erase (`:21`): the session revoked, everything on this
     * phone erased in one edit, the session ended — the shell lands on
     * sign-in with no account offered, and no snackbar answers.
     */
    fun onEraseEverything() {
        _state.update { it.copy(eraseConfirmOpen = false, signingOut = true) }
        viewModelScope.launch { signOut.eraseEverything() }
    }

    /** Cancel, the scrim or Back: still signed in, nothing erased, focus back on the row (`:23`-`:27`). */
    fun onDismissEraseConfirm() {
        _state.update { it.copy(eraseConfirmOpen = false) }
        viewModelScope.launch { _events.send(SettingsEvent.FocusErase) }
    }

    /** Make a recovery code: the dialog closes; the caller opens the backup, still signed in (`:19`). */
    fun onMakeRecoveryCodeFromErase() = _state.update { it.copy(eraseConfirmOpen = false) }

    private suspend fun endSessionOverSealedSet() {
        _state.update { it.copy(signingOut = true) }
        sealedSet()
    }

    private suspend fun endSession() {
        _state.update { it.copy(signingOut = true) }
        // The token clear flips the auth phase; the graph lands on
        // sign-in with the stack cleared.
        signOut.signOut()
    }
}
