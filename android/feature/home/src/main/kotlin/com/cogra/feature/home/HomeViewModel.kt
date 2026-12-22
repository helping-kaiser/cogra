package com.cogra.feature.home

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.AccountState
import com.cogra.domain.ActorRef
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.ReaderStanding
import com.cogra.domain.UserProfile
import com.cogra.domain.di.WebOrigin
import com.cogra.domain.identity.holdsAccountKey
import com.cogra.domain.invites.InvitesRepository
import com.cogra.domain.invites.MyApplication
import com.cogra.domain.repo.AccountRepository
import com.cogra.domain.repo.OnboardingRepository
import com.cogra.domain.signing.NoActorKeyException
import com.cogra.domain.signing.RegistrationFlow
import com.cogra.domain.signing.RegistrationProgress
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.stance.KeptFamily
import com.cogra.domain.stance.KeptPickStore
import com.cogra.domain.stance.StanceTarget
import com.cogra.domain.store.IdentityStore
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch

/**
 * Where the vouch card's put-away stands (VouchBack.md:37-41). `Got it` is a
 * read-side comfort: it answers at once, so the card steps aside while the
 * put-away is asked, and only a refusal brings it back.
 */
enum class VouchPutAway {
    /** Never asked: the card stands. */
    STANDING,

    /** Asked, not yet answered: the card has stepped aside. */
    ASKING,

    /** Did not go through: the card is back, saying so, with Retry (ruling 44). */
    FAILED,

    /** Kept by the server: the card is away for good. */
    AWAY,
}

data class HomeUiState(
    val loading: Boolean = true,
    /** A pull-to-refresh pass is in flight. */
    val refreshing: Boolean = false,
    /**
     * An applicant browsing the shell before landing (auth.md
     * "Application"): reads are open, acting is gated, and the
     * application rides along as the cards below.
     */
    val applicant: Boolean = false,
    /** The applicant flow's last report; null before the first pass. */
    val progress: RegistrationProgress? = null,
    /**
     * The application the account reads by precedence, with its ask link —
     * what the applicant's own card says (ApplicantWaiting, ApplicantRejected).
     * Null for a member, or before the read answers.
     */
    val application: MyApplication? = null,
    /** The waiting card was put away on this device (ApplicantWaiting.md:15). */
    val cardPutAway: Boolean = false,
    /** One-shot: the ask link landed on the clipboard; cleared once shown. */
    val askLinkCopied: Boolean = false,
    val resendEmail: String = "",
    /** One-shot: a fresh token was just sent; cleared once shown. */
    val resent: Boolean = false,
    val resending: Boolean = false,
    /** The resend refusal to render; null when none. */
    val resendError: ErrorCode? = null,
    /** The resend got no answer: the card's own line and Retry in Resend's place (ApplicantFeed.md:63). */
    val resendOffline: Boolean = false,
    /** The line's Retry has not answered after 200ms: `Resending the link…`, Retry gone (ApplicantFeed.md:89). */
    val resendWaiting: Boolean = false,
    /** One-shot: the approval just came through in this app run. */
    val approved: Boolean = false,
    /** One-shot: landed in this app run — greet the new member once. */
    val welcome: Boolean = false,
    val profile: UserProfile? = null,
    /** Signed in without the actor key — the husk state (auth.md). */
    val huskWarning: Boolean = false,
    /**
     * The member who vouched the account in, while the vouch card stands on
     * server state alone (VouchBack.md:3): landed, the pair incomplete,
     * never put away. No key term — a vouch-back set with the key
     * elsewhere waits as any pick does (VouchBackPad.md:41).
     */
    val vouchVoucher: ActorRef? = null,
    val vouchPutAway: VouchPutAway = VouchPutAway.STANDING,
    /** Handshakes parked mid-flight on this device. */
    val pendingHandshakes: Int = 0,
    val transportFailed: Boolean = false,
    /** One-shot: a restore just landed the actor key; cleared once shown. */
    val actorRestored: Boolean = false,
) {
    /**
     * The account's actor key is attached but not on this device —
     * the restore ask, member husk and mid-flow applicant alike. It
     * rides the screen's collapsing top (KeyRestoreBanner), never
     * the banner stack.
     */
    val keyElsewhere: Boolean
        get() {
            if (huskWarning) return true
            if (!applicant) return false
            return when (val p = progress) {
                is RegistrationProgress.AwaitingApproval -> p.keyAttached && !p.keyOnDevice
                RegistrationProgress.AwaitingSigningKey -> true
                else -> false
            }
        }

    /** The vouch card is on the feed: it stands and has not stepped aside. */
    val vouchCardStands: Boolean
        get() = vouchVoucher != null &&
            (vouchPutAway == VouchPutAway.STANDING || vouchPutAway == VouchPutAway.FAILED)
}

/** The quiet register follows a Retry still unanswered past this (ApplicantFeed.md:89). */
private const val RESEND_QUIET_AFTER_MS = 200L

@HiltViewModel
class HomeViewModel @Inject constructor(
    private val account: AccountRepository,
    private val signer: WriteSigner,
    private val identity: IdentityStore,
    private val onboarding: OnboardingRepository,
    private val registration: RegistrationFlow,
    private val invites: InvitesRepository,
    @WebOrigin private val webOrigin: String,
    /** A vouch-back kept for the key, which `Got it` drops as Cancel drops one (VouchBack.md:52). */
    private val keptPicks: KeptPickStore,
    /**
     * The app's one answer to "is this reader an applicant", which every
     * posting door reads: each re-read here records it, so the landing's
     * re-read unlocks those doors the moment it answers.
     */
    private val standing: ReaderStanding,
) : ViewModel() {

    private val _state = MutableStateFlow(HomeUiState())
    val state = _state.asStateFlow()

    init {
        viewModelScope.launch {
            registration.progress.collect(::onProgress)
        }
        refresh()
    }

    /** Live transitions become one-shots; a cold open shows only state. */
    private fun onProgress(progress: RegistrationProgress?) {
        _state.update { state ->
            val approved = state.approved ||
                (
                    state.progress is RegistrationProgress.AwaitingApproval &&
                        progress is RegistrationProgress.AwaitingLanding
                    )
            state.copy(progress = progress, approved = approved)
        }
        if (progress is RegistrationProgress.Member) {
            // A landing watched live greets once; either way the member
            // shape must be re-read while the UI still shows applicant.
            if (registration.consumeLanded()) _state.update { it.copy(welcome = true) }
            if (_state.value.applicant) refresh()
        }
    }

    /**
     * The Restore destination reported success into Home's back-stack
     * entry; Home outlives that push/pop, so this is the only signal
     * that the husk state must be re-read.
     */
    fun onActorRestored() {
        _state.update { it.copy(actorRestored = true) }
        // An applicant restoring mid-flow may have a Registration to
        // sign now — poll immediately.
        if (_state.value.applicant) registration.ensureAdvancing()
        refresh()
    }

    /**
     * `Retry` on the key that did not attach (ApplicantFeed.md:39): the poll
     * passes at once, and its repair attach sends the same key again under
     * its one gate — no mint, no restore. The card leaves with the pass that
     * reads the key attached.
     */
    fun onRetryAttach() {
        if (_state.value.applicant) registration.ensureAdvancing()
    }

    /**
     * The banners came into view again — the app back in the foreground, or
     * the reader back on the surface carrying them. WHEN THE EMAIL IS VERIFIED
     * THE VERIFY CARD LEAVES (ApplicantFeed.md:51), wherever the verification
     * happened — a browser on another device included — and with no refresh
     * asked of the reader (jakob 2026-12-17): the applicant's loop passes at
     * once instead of waiting out its delay, the same read it makes anyway.
     * A member has no loop and nothing is read (android.md "The actor key").
     */
    fun onForeground() {
        if (_state.value.applicant) registration.ensureAdvancing()
    }

    /** Pull-to-refresh: the one manual re-pull, applicant or member. */
    fun onPullRefresh() {
        _state.update { it.copy(refreshing = true) }
        if (_state.value.applicant) registration.ensureAdvancing()
        refresh()
    }

    fun refresh() {
        viewModelScope.launch {
            val pending = identity.handshakeIds().size
            when (val outcome = account.me()) {
                is Outcome.Success -> {
                    val profile = outcome.value
                    standing.record(profile?.accountState)
                    val applicant = profile?.accountState == AccountState.APPLICANT
                    // The poll/sign loop is onboarding-only: started (or
                    // poked) for an applicant, never for a member.
                    if (applicant) {
                        registration.ensureAdvancing()
                        readApplication()
                    }
                    val member = profile?.accountState == AccountState.MEMBER
                    // A key the account does not have is no key here: the
                    // member's way back is the same card (RecoveryCode.md:37).
                    val keyHere = identity.holdsAccountKey(profile?.actorPubkey)
                    // The pair's state is the graph's (hasReciprocated),
                    // the dismissal the account's (vouchBackDismissed);
                    // the device holds neither, and the key is no term.
                    val stands = member &&
                        profile?.invitedBy != null &&
                        profile?.hasReciprocated == false &&
                        profile?.vouchBackDismissed == false
                    _state.update {
                        it.copy(
                            loading = false,
                            refreshing = false,
                            applicant = applicant,
                            profile = profile,
                            // The applicant cards carry their own key
                            // guidance; the husk card is the member's.
                            huskWarning = member && !keyHere,
                            vouchVoucher = if (stands) profile?.invitedBy else null,
                            // A failed put-away says so "until Retry or the
                            // next fresh load" (ruling 55's comfort-revert).
                            vouchPutAway = if (it.vouchPutAway == VouchPutAway.FAILED) {
                                VouchPutAway.STANDING
                            } else {
                                it.vouchPutAway
                            },
                            pendingHandshakes = pending,
                            transportFailed = false,
                        )
                    }
                }
                is Outcome.Refused -> _state.update {
                    // The auth-state holder handles a dead session; here
                    // just stop loading.
                    it.copy(loading = false, refreshing = false, pendingHandshakes = pending)
                }
                is Outcome.Failed -> _state.update {
                    it.copy(loading = false, refreshing = false, transportFailed = true)
                }
            }
        }
    }

    fun onResendEmailChange(v: String) =
        _state.update { it.copy(resendEmail = v, resent = false, resendError = null, resendOffline = false) }

    fun onResend() {
        val email = _state.value.resendEmail.trim()
        if (email.isBlank() || _state.value.resending) return
        // THE LINE'S RETRY (ApplicantFeed.md:89, :91): the line stands through the
        // first 200ms, then reads `Resending the link…` quietly, its Retry gone,
        // until the resend answers as `Resend the link` does.
        val retry = _state.value.resendOffline
        _state.update { it.copy(resending = true, resent = false, resendError = null) }
        val waiting = if (retry) {
            viewModelScope.launch {
                delay(RESEND_QUIET_AFTER_MS)
                _state.update { if (it.resending) it.copy(resendWaiting = true) else it }
            }
        } else {
            null
        }
        viewModelScope.launch {
            val outcome = onboarding.resendVerificationEmail(email)
            waiting?.cancel()
            _state.update { it.copy(resendWaiting = false, resendOffline = false) }
            when (outcome) {
                is Outcome.Success -> _state.update { it.copy(resending = false, resent = true) }
                // The rate limiter is the one refusal this silent verb
                // can produce — say so instead of claiming the mail is
                // on its way.
                is Outcome.Refused -> _state.update {
                    it.copy(
                        resending = false,
                        resendError = outcome.errors.firstOrNull()?.code ?: ErrorCode.INTERNAL,
                    )
                }
                // No answer: the card stays, its own line with Retry in the
                // place of Resend the link, never the snackbar (ApplicantFeed.md:63).
                is Outcome.Failed -> _state.update { it.copy(resending = false, resendOffline = true) }
            }
        }
    }

    /** The ask link whole (auth.md "Link URLs": `/vouch/<link-id>`). */
    fun askUrl(askLink: String): String = "$webOrigin/vouch/$askLink"

    /**
     * The applicant's own card: the application by precedence, whom it names,
     * and the ask link it holds; and whether its waiting form was put away here.
     * A read that fails keeps what the card last said.
     */
    private fun readApplication() {
        viewModelScope.launch {
            val putAway = identity.applicationCardPutAway()
            val mine = (invites.myApplication() as? Outcome.Success)?.value
            _state.update { it.copy(application = mine ?: it.application, cardPutAway = putAway) }
        }
    }

    /**
     * `Got it` on the waiting card: it steps aside and stays away on this
     * device (ApplicantWaiting.md:15). The closed and landing cards stand
     * whatever it says (:17, :19).
     */
    fun onPutCardAway() {
        _state.update { it.copy(cardPutAway = true) }
        viewModelScope.launch { identity.putApplicationCardAway() }
    }

    fun onAskLinkCopied() = _state.update { it.copy(askLinkCopied = true) }

    fun onAskLinkCopiedShown() = _state.update { it.copy(askLinkCopied = false) }

    fun onApprovedShown() = _state.update { it.copy(approved = false) }

    fun onWelcomeShown() = _state.update { it.copy(welcome = false) }

    /**
     * `Got it` (and the failed put-away's `Retry`): the card steps aside
     * at once, silently — no snackbar, no reminder, nothing in its place
     * (VouchBack.md:37) — while the put-away is asked. It is account state,
     * so it holds on every device (:45). A put-away that did not go through
     * brings the card back with `That didn't go through.` and `Retry` in its
     * row (:39, ruling 44): the NEVERs describe the successful outcome only.
     */
    fun onPutAway() {
        if (_state.value.vouchPutAway == VouchPutAway.ASKING) return
        _state.update { it.copy(vouchPutAway = VouchPutAway.ASKING) }
        viewModelScope.launch {
            _state.value.vouchVoucher?.let { voucher ->
                keptPicks.drop(listOf(StanceTarget.Node(voucher.id)), KeptFamily.VOUCH_BACK)
            }
            val kept = account.dismissVouchBack() is Outcome.Success
            _state.update {
                it.copy(vouchPutAway = if (kept) VouchPutAway.AWAY else VouchPutAway.FAILED)
            }
        }
    }

    /**
     * Continues every parked handshake (process-death recovery). Without
     * the key on this device nothing signs (KeyElsewhere.md) and the
     * material stays parked for the key's return — never a crash
     * (android.md "Degrade, never crash").
     */
    fun onResumePending() {
        viewModelScope.launch {
            try {
                signer.resume()
            } catch (_: NoActorKeyException) {
                // Nothing to do here: the key card at the feed's head is the way back.
            }
            _state.update { it.copy(pendingHandshakes = identity.handshakeIds().size) }
        }
    }

    fun onActorRestoredShown() {
        _state.update { it.copy(actorRestored = false) }
    }

    fun onResentShown() = _state.update { it.copy(resent = false) }
}
