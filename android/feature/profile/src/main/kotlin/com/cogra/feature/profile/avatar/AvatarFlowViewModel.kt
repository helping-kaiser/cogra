package com.cogra.feature.profile.avatar

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.Outcome
import com.cogra.domain.di.ApplicationScope
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.MediaProcessor
import com.cogra.domain.media.MediaRepository
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.profile.SignedProfile
import com.cogra.domain.repo.ProfileRepository
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.store.IdentityStore
import com.cogra.feature.profile.DeviceNetwork
import com.cogra.feature.profile.ProfileChangeOutcome
import com.cogra.feature.profile.ProfileChangeSeed
import com.cogra.feature.profile.ProfileChanges
import com.cogra.feature.profile.ProfileSealFault
import com.cogra.feature.profile.letGo
import com.cogra.feature.profile.over
import com.cogra.feature.profile.seed
import com.cogra.feature.profile.standingSeed
import com.cogra.feature.profile.unansweredFault
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * The profile-picture flow: pick → circular crop → seal.
 *
 * **The seal is not decoration.** A profile update is a signed act, so the
 * picture's seal signs through the same [ProfileChanges] the edit's seal does:
 * from the press the change goes on whatever happens to the seal
 * (AvatarSeal.md:69), its wait then stands under the profile's head (:71) and
 * a failure after Close is a row on Didn't sign (:73-77), and it signs only for
 * the account that pressed.
 *
 * The picture uploads on leaving the crop stage, which is where the bytes
 * stop changing. The seal waits on the upload: a press while it runs is taken
 * and signs once the picture is up (:13). Because that wait is part of the
 * signing, the upload runs on the application scope and is aborted with the
 * flow only when nothing was pressed ([dropUpload]).
 */
@HiltViewModel
class AvatarFlowViewModel @Inject constructor(
    private val profiles: ProfileRepository,
    private val media: MediaRepository,
    private val processor: MediaProcessor,
    private val signer: WriteSigner,
    private val signedProfile: SignedProfile,
    private val identity: IdentityStore,
    private val changes: ProfileChanges,
    /** The staged writes' states, read when a Retry asks the same signing again. */
    private val stagedWrites: WriteRepository,
    /** Asked where a press got no answer and nothing of it left the device. */
    private val network: DeviceNetwork,
    @ApplicationScope private val appScope: CoroutineScope,
) : ViewModel() {

    private val _state = MutableStateFlow(AvatarFlowState())
    val state: StateFlow<AvatarFlowState> = _state.asStateFlow()

    /** The upload in flight, so [dropUpload] can abort it. */
    private var upload: Job? = null

    /** The running or last upload's answer, which a press waits on. */
    @Volatile
    private var attempt: Deferred<AvatarUpload> = noUpload()

    /** The framed bytes of the running or last upload, once processed: what a closed change's row keeps. */
    @Volatile
    private var framed: ProcessedPicture? = null

    /** The profile as it stood when the seal opened: what a closed change's row is named by. */
    @Volatile
    private var standing: ProfileChangeSeed? = null

    /** The signing this seal started, which its Retry asks again (SealSigning.md:31). */
    private val again = AvatarSameSigning(signer, stagedWrites, identity, changes::active)

    /** The change closed on: its row signs it from here on, so nothing of it is ever let go. */
    private var handedOver = false

    /**
     * THE SEAL IS LEFT, by any way out. From the press, or over no word back, it closes
     * and the change goes on as its row's. Free, what the server holds unsigned of it is
     * let go (NetworkError.md:87), and the framing stays as it is.
     *
     * Drawn as signing with nothing to close, the press has not begun yet, or its answer
     * is not drawn yet: nothing is let go under it. The route leaves, and once the flow is
     * [gone] the press either began and closes, or never begins or has its answer.
     */
    private fun leaveSeal(gone: Boolean = false) {
        if (handedOver) return
        if (_state.value.locked && changes.close()) {
            handedOver = true
            return
        }
        if (_state.value.signing && !gone) return
        appScope.letGo(again.leftBehind(), identity, changes::active)
    }

    /**
     * A new pick starts the flow afresh. The route hands its pick in again
     * each time the destination re-enters composition — back from the report
     * or the restore a seal opened — and that same pick keeps the flow where
     * it stood rather than resetting it to the crop. A newer pick aborts the
     * older one's upload.
     */
    fun onPicked(uri: String) {
        if (_state.value.uri == uri) return
        // No newer picture beside a change that may still land (NetworkError.md:19).
        if (_state.value.fault == ProfileSealFault.NoWordBack) return
        dropUpload()
        if (!_state.value.locked) leaveSeal()
        _state.value = AvatarFlowState(uri = uri)
    }

    private var settlingWatch: Job? = null

    /**
     * THE BADGE'S CROP HOLDS WHILE THE LAST CHANGE SETTLES (AvatarCrop.md:27-33).
     * One profile change is in flight at a time: the server refuses a second
     * while the first is unlanded, so the crop reads where the profile stands
     * and, while it is pending, asks again once per epoch close until it
     * lands — or its did-not-land card arrives, which leaves it landed too. A
     * read with no answer says nothing: the hold stands as it was and asks
     * again. Called by the route only when the crop was opened from the badge.
     */
    fun watchSettling() {
        if (settlingWatch?.isActive == true) return
        settlingWatch = viewModelScope.launch {
            while (true) {
                when (val read = profiles.myProfileLanded()) {
                    is Outcome.Success -> {
                        val held = read.value == false
                        _state.update { it.copy(settling = held) }
                        if (!held) return@launch
                    }
                    is Outcome.Refused, is Outcome.Failed -> Unit
                }
                delay(SETTLING_POLL_MS)
            }
        }
    }

    /**
     * The framing, reported by the crop stage after every composition.
     *
     * It goes into the state so it outlives the stage: stepping on to
     * the seal tears the crop composition down, and the author who
     * steps back must find their framing rather than a reset one
     * (jakob 2026-09-01).
     */
    fun onCropCommitted(spec: CropSpec) = _state.update {
        when {
            it.crop == spec -> it
            it.fault == ProfileSealFault.NoWordBack -> it
            // A new framing makes the finished upload the wrong picture:
            // leaving the crop again has to send the one now framed.
            it.upload is AvatarUpload.Done -> it.copy(crop = spec, upload = AvatarUpload.Idle)
            else -> it.copy(crop = spec)
        }
    }

    fun onNext() {
        val next = _state.value.advanced() ?: return
        // The stage moves first, so the upload's own Running is the state
        // the seal opens on rather than being overwritten by a copy taken
        // before it started.
        _state.value = next
        startUpload()
        // The seal opens over the reader's own profile: read as it stands, so
        // a change closed on can name its row without a read at Close.
        if (standing == null) {
            viewModelScope.launch {
                (profiles.myProfile() as? Outcome.Success)?.value?.let { standing = it.seed() }
            }
        }
    }

    /**
     * The arrow, Back and the system gesture. Before the press, one stage back
     * (AvatarSeal.md:61), and only the first stage reports "not handled" so
     * the route leaves. From the press they close the seal and the change goes
     * on (:69): "not handled", so the route leaves.
     */
    fun onBack(): Boolean {
        val locked = _state.value.locked
        leaveSeal()
        if (locked) return false
        val back = _state.value.retreated() ?: return false
        _state.value = back
        return true
    }

    /** The seal's commit and its ways out (AvatarSeal.md:13-69): the seal is its own stage. */
    val seal = SealCommit()

    inner class SealCommit internal constructor() {
        /**
         * `Sign the change`: refuses a second press until the signing answers
         * (:25). The signing runs in [ProfileChanges] from the press, its wait
         * for the upload included, so a seal closed on it never cancels it (:69).
         */
        fun onSign() {
            if (!_state.value.canSign) return
            // A Retry over no word back keeps its line, and the lock, until the answer.
            _state.update { it.copy(signing = true, fault = it.fault.takeIf { _ -> it.locked }) }
            val pending = attempt
            val act = AvatarChangeSigning(
                upload = { pending.await() },
                framed = { framed },
                deps = AvatarSigningDeps(profiles, signer, again.reads, signedProfile, identity),
                again = again,
            )
            val profiles = profiles
            val seed: suspend () -> ProfileChangeSeed = { standing ?: profiles.standingSeed() }
            viewModelScope.launch {
                if (!changes.mayAskAgain()) {
                    // Another account is active: nothing is asked under it, and the line stands.
                    _state.update { it.copy(signing = false) }
                    return@launch
                }
                val outcome = changes.sign(seed) { pressing, progress ->
                    // A change of its own, also where an earlier one was closed on: that one's row
                    // left at this press, so leaving the seal now closes, or lets go, anew.
                    handedOver = false
                    again.during { act.sign(pressing, progress) }
                }
                _state.update { it.answered(outcome.over(again.approvalMayBeOut), network) }
                // The answer itself may lead back to the crop: the seal is left all the same.
                if (_state.value.step == AvatarStep.Crop) leaveSeal()
            }
        }

        /** The header X: the flow is left (:65), or, from the press, the seal closes and the change goes on (:69). */
        fun onLeave() = leaveSeal()

        /** The upload gate's Retry: the upload again, the gate running, nothing signed until a press (:23). */
        fun onRetryUpload() = startUpload()

        /** A notice's `Not now`: the seal as it stood before the press (:47, :55); the bug's, the crop (:51). */
        fun onNotNow() {
            if (_state.value.fault == ProfileSealFault.Bug) leaveSeal()
            _state.update {
                when (it.fault) {
                    ProfileSealFault.Bug -> it.copy(step = AvatarStep.Crop, fault = null)
                    // No notice stands, and nothing here frees a change that may land.
                    ProfileSealFault.NoWordBack -> it
                    else -> it.copy(fault = null)
                }
            }
        }
    }

    /**
     * THE UPLOAD NOTHING WAITS ON ANY MORE IS ABORTED (jakob 2026-12-22, the
     * profile edit's rule, ProfileEdit.md:117): the flow is left, or a newer
     * picture was picked or framed. The cancelled job cancels the HTTP call
     * itself, and the attempt is let go, so an answer already on its way speaks
     * for nothing. From the press on `Sign the change` the upload is the
     * change's, which is never cancelled (AvatarSeal.md:71). The seal's step
     * back to the crop drops nothing.
     */
    private fun dropUpload() {
        if (_state.value.locked) return
        upload?.cancel()
        attempt = noUpload()
        framed = null
    }

    private fun startUpload() {
        val current = _state.value
        val uri = current.uri ?: return
        if (current.upload is AvatarUpload.Done) return
        dropUpload()
        _state.update { it.copy(upload = AvatarUpload.Running) }
        val answer = CompletableDeferred<AvatarUpload>()
        attempt = answer
        val crop = current.crop ?: CropSpec(targetRatio = AVATAR_RATIO)
        val processor = processor
        val media = media
        upload = appScope.launch {
            val next = uploaded(uri, crop, processor, media) { picture -> if (attempt === answer) framed = picture }
            // Only the running attempt answers, and only its own picture: framed
            // anew while it was on its way, the crop's Next sends the new framing.
            _state.update {
                when {
                    attempt !== answer || it.uri != uri -> it
                    it.crop != current.crop -> it.copy(upload = AvatarUpload.Idle)
                    else -> it.copy(upload = next)
                }
            }
            answer.complete(next)
        }.also { job ->
            // A cancelled upload answers too, so a press never waits on it for ever.
            job.invokeOnCompletion { answer.complete(AvatarUpload.Failed(TRANSPORT_CANCELLED)) }
        }
    }

    fun onSavedConsumed() = _state.update { it.copy(saved = false) }

    fun onExpiredConsumed() = _state.update { it.copy(expired = false) }

    /**
     * The seal can go without Back or the X — a sign-out clears the whole stack
     * — and a pressed change still goes on, its answer the head's and the
     * row's (:69-:77). Unpressed, the upload has nobody to answer and stops
     * with the seal.
     */
    override fun onCleared() {
        dropUpload()
        leaveSeal(gone = true)
    }
}

/** No upload runs: the answer a press would read is "nothing sent". */
private fun noUpload(): Deferred<AvatarUpload> = CompletableDeferred(AvatarUpload.Idle)

/** A circle-masked square (D13's fixed avatar crop). */
private const val AVATAR_RATIO = 1f

/** How often a held crop asks whether the last change has landed: one epoch close (deployment.md, 3 s). */
internal const val SETTLING_POLL_MS = 3_000L

private const val TRANSPORT_CANCELLED = "The upload could not reach the server."

/** The seal as the signing's answer leaves it. */
private fun AvatarFlowState.answered(
    outcome: ProfileChangeOutcome,
    network: DeviceNetwork,
): AvatarFlowState = when (outcome) {
    ProfileChangeOutcome.Taken -> copy(signing = false, fault = null, saved = true)
    // The held press drops; the gate says why, and Sign the change reads itself again (:21).
    ProfileChangeOutcome.UploadFailed, ProfileChangeOutcome.UploadLimited, ProfileChangeOutcome.PictureRefused ->
        copy(signing = false, fault = null)
    ProfileChangeOutcome.Offline, ProfileChangeOutcome.NotSent ->
        copy(signing = false, fault = network.unansweredFault(outcome))
    ProfileChangeOutcome.NoWordBack -> copy(signing = false, fault = ProfileSealFault.NoWordBack)
    ProfileChangeOutcome.NotThrough -> copy(signing = false, fault = ProfileSealFault.NotThrough)
    ProfileChangeOutcome.UnverifiedEmail -> copy(signing = false, fault = ProfileSealFault.UnverifiedEmail)
    ProfileChangeOutcome.WriteRule -> copy(signing = false, fault = ProfileSealFault.WriteRule)
    ProfileChangeOutcome.KeyAbsent -> copy(signing = false, fault = ProfileSealFault.KeyAbsent)
    // A picture-only change sets no name: a refusal of one is no reading of this seal's.
    ProfileChangeOutcome.Bug, ProfileChangeOutcome.NameReserved -> copy(signing = false, fault = ProfileSealFault.Bug)
    // An expiry on the open seal closes it, the feed's card standing for the account that
    // pressed (`ProfileChanges`), NEVER the bug notice and NEVER a row (AvatarSeal.md:93).
    ProfileChangeOutcome.Expired -> copy(signing = false, fault = null, expired = true)
    // Another account is active: nothing was prepared or signed for it.
    ProfileChangeOutcome.Foreign -> copy(signing = false)
    // One change in flight (ProfileEditSeal.md:91, Profile.md:133): back to the
    // crop's own hold, never the bug notice (AvatarCrop.md:27-33); the press's
    // caller starts the watch.
    ProfileChangeOutcome.RefusedAtInput ->
        copy(signing = false, fault = null, step = AvatarStep.Crop, settling = true)
}
