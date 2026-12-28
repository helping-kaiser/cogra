package com.cogra.feature.profile

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.ErrorCode
import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.content.isBioTooLong
import com.cogra.domain.content.isDisplayNameTooLong
import com.cogra.domain.content.isWebsiteUrlTooLong
import com.cogra.domain.di.ApplicationScope
import com.cogra.domain.faultAsAnswer
import com.cogra.domain.has
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.CropWindow
import com.cogra.domain.media.MediaProcessor
import com.cogra.domain.media.MediaRepository
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.profile.SignedProfile
import com.cogra.domain.repo.ProfileRepository
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.signing.KnownMedia
import com.cogra.domain.signing.SentProfile
import com.cogra.domain.signing.WriteResult
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.answeredNo
import com.cogra.domain.signing.known
import com.cogra.domain.signing.refusesWholeAct
import com.cogra.domain.stance.isWriteRule
import com.cogra.domain.store.IdentityStore
import com.cogra.feature.profile.avatar.SETTLING_POLL_MS
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/**
 * The profile picture, as the form holds it.
 *
 * The three states are the contract's three (D13) plus the one the form
 * needs while a new picture is on its way: [Held] is what the account
 * already has and the form has not touched, [Cleared] is the explicit
 * clear, [Picked] is a local file mid-upload, and [Uploaded] is the
 * asset the update will name. Only [Cleared] and [Uploaded] change
 * anything; [Held] sends nothing at all, which is what makes "leave it
 * alone" distinguishable from "clear it".
 */
sealed interface ProfileImageState {
    data class Held(val url: String?) : ProfileImageState

    data object Cleared : ProfileImageState

    data class Picked(val uri: String) : ProfileImageState

    /**
     * On the server. [known] is what the intent check holds the avatar
     * entry to: the upload digest this device computed and the server
     * echoed, and the rendition digest.
     */
    data class Uploaded(val mediaId: String, val url: String, val known: KnownMedia? = null) : ProfileImageState

    /**
     * The new picture did not go up. [fault] is why, read off the answer's kind
     * and never its words; [crop] is the framing it came back from the crop
     * with, which a Retry sends again (ProfileEdit.md:31-:39, :113).
     */
    data class Failed(val uri: String, val fault: PictureUploadFault, val crop: CropSpec) : ProfileImageState

    /**
     * The form has staged something about the picture: a new one or the
     * removal. [Held] is the picture as it stood.
     */
    val staged: Boolean get() = this is Cleared || isNewPicture

    /**
     * A new picture back from the crop, on its way, up or failed: what the
     * seal's row names `picture` and the row's `Undo` takes back
     * (ProfileEditSeal.md:5, ProfileEdit.md:117). A [Failed] one stays staged,
     * so the other changes are never signed without it (ProfileEdit.md:35).
     */
    val isNewPicture: Boolean get() = this is Picked || this is Uploaded || this is Failed

    /** A new picture that is not up: the seal opens over its gate (ProfileEditSeal.md:23, :29). */
    val awaitsUpload: Boolean get() = this is Picked || this is Failed

    /** What the header should draw right now, or null for the monogram. */
    val previewUrl: Any?
        get() = when (this) {
            is Held -> url
            is Picked -> uri
            is Uploaded -> url
            is Failed -> uri
            Cleared -> null
        }

    /** This state, or the server's picture where the form has none of its own. */
    fun orHeld(url: String?): ProfileImageState =
        if (this is Held) Held(url) else this

    /** The wire value: absent, an explicit clear, or an id. */
    fun toUpdate(): MediaFieldUpdate = when (this) {
        is Held, is Picked, is Failed -> MediaFieldUpdate.Untouched
        Cleared -> MediaFieldUpdate.Clear
        is Uploaded -> MediaFieldUpdate.Set(mediaId)
    }
}

/**
 * Why the new picture did not go up, as the row under it reads it
 * (ProfileEdit.md:31, :33, :113).
 */
enum class PictureUploadFault {
    /** It never arrived: `One picture didn't upload.` with Retry. */
    Failed,

    /** Refused — by the server, or before it left (not a picture): the line alone, no Retry. */
    Refused,

    /** RATE_LIMITED past the bounded re-sends: `Limit reached for now.` with Retry. */
    Limited,
}

/** The edit's two stages: the form, and the change's seal (`ProfileEdit` → `ProfileEditSeal`). */
enum class ProfileEditStage { Form, Seal }

/**
 * What took the commit's place on the seal when a press did not land
 * (ProfileEditSeal.md:49-:63): the fault line and Retry — no answer
 * ([Offline]) or the device's own refusal ([NotThrough], copy-voice's answered
 * refusal), or the mail address not verified yet ([UnverifiedEmail],
 * NetworkError.md:43) — the write rule's notice, the bug's, or the key-absent notice.
 * [NoWordBack] is the approval that may still land: its line stands with Retry
 * and Close, and the seal stays locked under it (NetworkError.md:11).
 * [NoNetwork] is [Offline] where the device itself has no network and nothing left
 * it: its own line, and the same freedom under it (NetworkError.md:93, :95).
 */
enum class ProfileSealFault { Offline, NoNetwork, NoWordBack, NotThrough, UnverifiedEmail, WriteRule, Bug, KeyAbsent }

/** The edit's three fields, in the edit's order — what a typed change stages. */
enum class ProfileField { DisplayName, Bio, Website }

data class ProfileEditUiState(
    /** The account's own id: the node a profile payload binds to. */
    val profileId: String = "",
    val loading: Boolean = true,
    /** The form's own read failed: nothing to edit yet. */
    val transportFailed: Boolean = false,
    val displayName: String = "",
    val bio: String = "",
    val websiteUrl: String = "",
    val avatar: ProfileImageState = ProfileImageState.Held(null),
    /**
     * The fields a change was typed into since the edit opened. A field stays
     * staged when its words are typed back: the edit signs what is staged,
     * never by comparing the fields' bytes (ProfileEdit.md:41; design/readme.md,
     * the unchanged-edit guard).
     */
    val staged: Set<ProfileField> = emptySet(),
    val stage: ProfileEditStage = ProfileEditStage.Form,
    /** `Sign the change` was pressed and has not answered. */
    val signing: Boolean = false,
    val fault: ProfileSealFault? = null,
    val emptyName: Boolean = false,
    /** CoGra reserves this name: the Display name field's own line, until the next Save (ProfileEdit.md:93). */
    val nameReserved: Boolean = false,
    /**
     * Save's preparation refused the name as reserved: Save stays dimmed until
     * the Display name field is edited, any edit (ProfileEdit.md:87, :89). The field's line
     * ([nameReserved]) outlives it, until the next press of Save.
     */
    val nameRefused: Boolean = false,
    /**
     * The server refused Save's preparation by the write rule: `Signing limit
     * reached for now.` stands on Save and Save dims, until a newly staged change or
     * the next opening of the edit; an undone one never lifts it (ProfileEdit.md:57, :63, :65).
     */
    val writeRuleRefused: Boolean = false,
    /** Save asked the server to prepare the change and has no answer yet (ProfileEdit.md:55). */
    val preparing: Boolean = false,
    /** One-shot: the change was taken while the seal stood; the caller pops back and confirms. */
    val saved: Boolean = false,
    /**
     * One-shot: the change expired on the open seal; the seal closes with no snackbar and
     * the feed's card stands (ProfileEditSeal.md:89). The caller leaves as Close leaves.
     */
    val expired: Boolean = false,
    /** The profile as it stands, read at the edit's opening: what a closed change's row is named by. */
    val standing: ProfileChangeSeed? = null,
    /** The account's own picture as the edit read it: what `Undo` returns to. */
    val heldAvatarUrl: String? = null,
    /**
     * A staged removal stood when the new picture was picked, so `Undo` brings
     * it back (ProfileEdit.md:117). A newer pick over a pick keeps it.
     */
    val removalBeforePick: Boolean = false,
    /**
     * The seal opened over a new picture that was not up, on its way or already
     * failed: nothing is prepared yet, its gate reads the upload, and a press
     * waits for the picture, then prepares and signs (ProfileEditSeal.md:23, :29).
     */
    val gated: Boolean = false,
    /**
     * The last profile or picture change has not landed: Save stands inert under
     * `Your last change is still settling.` until it lands or its did-not-land
     * card arrives (ProfileEdit.md:103-:109). One change is in flight at a time.
     */
    val settling: Boolean = false,
) {
    /**
     * The change is out and may land: while it signs, and while its approval has no
     * word back. Nothing may be edited, dropped or prepared beside it, and the way
     * out only closes the seal (NetworkError.md:13, :19).
     */
    val locked: Boolean
        get() = signing || fault == ProfileSealFault.NoWordBack

    /** A picture is still on its way: a Save opens the seal over its gate (ProfileEditSeal.md:23). */
    val imagesPending: Boolean
        get() = avatar is ProfileImageState.Picked

    /**
     * The gated seal's upload gate (ProfileEditSeal.md:23-:31): running while the
     * picture goes up, its fault reading once it did not arrive, its refused
     * reading once it was refused; nothing once it is up, or on a seal Save
     * prepared.
     */
    internal val sealGate: SealGate?
        get() = if (!gated) {
            null
        } else {
            when (val picture = avatar) {
                is ProfileImageState.Picked -> SealGate.Uploading
                is ProfileImageState.Failed ->
                    if (picture.fault == PictureUploadFault.Refused) SealGate.Refused else SealGate.Failed
                else -> null
            }
        }

    /** The gated seal's fault is the rate limit's: the short limit line (ProfileEditSeal.md:97). */
    internal val sealGateLimited: Boolean
        get() = gated && (avatar as? ProfileImageState.Failed)?.fault == PictureUploadFault.Limited

    val displayNameTooLong: Boolean get() = isDisplayNameTooLong(displayName)
    val bioTooLong: Boolean get() = isBioTooLong(bio)
    val websiteUrlTooLong: Boolean get() = isWebsiteUrlTooLong(websiteUrl)

    /**
     * A change is staged: a field typed into, or the picture changed or removed.
     * Without one Save stays visible and inert under `Nothing to sign yet`, and
     * the seal never opens (ProfileEdit.md:41-:51).
     */
    val anythingStaged: Boolean
        get() = staged.isNotEmpty() || avatar.staged

    /**
     * Save answers: a change staged, no field over its ruled cap, and no refusal
     * at Save's preparation dimming it (ProfileEdit.md:57, :85, :87). A picture on
     * its way or failed does not dim it: Save opens the seal over its gate
     * (ProfileEditSeal.md:23, :29).
     */
    val canSubmit: Boolean
        get() = anythingStaged && !displayNameTooLong && !bioTooLong && !websiteUrlTooLong &&
            !writeRuleRefused && !nameRefused && !settling

    /** The seal's one acts row: the staged parts (ProfileEditSeal.md:5-9). */
    val changeSummary: String
        get() = profileChangeSummary(
            renewed = listOfNotNull(
                "picture".takeIf { avatar.isNewPicture },
                "display name".takeIf { ProfileField.DisplayName in staged },
                "bio".takeIf { ProfileField.Bio in staged },
                "website".takeIf { ProfileField.Website in staged },
            ),
            removed = avatar == ProfileImageState.Cleared,
        )
}

/**
 * The Profile row's words (ProfileEditSeal.md:5-9; copy-voice, *The profile's
 * seal*): `A new` and the changed parts in the edit's order, joined `, ` and a
 * last ` and `; `The picture removed` alone, `, the picture removed` after the
 * others. The seal opens only over a staged change, so the row is never empty.
 */
internal fun profileChangeSummary(renewed: List<String>, removed: Boolean): String = buildList {
    if (renewed.isNotEmpty()) add("A new ${listed(renewed)}")
    if (removed) add(if (isEmpty()) "The picture removed" else "the picture removed")
}.joinToString(", ")

private fun listed(parts: List<String>): String =
    if (parts.size <= 1) parts.joinToString("") else "${parts.dropLast(1).joinToString(", ")} and ${parts.last()}"

/**
 * The profile edit form: pre-filled from the current version, saved as
 * a parallel Registration prepared by the backend and signed here
 * (substrate.md §9). The form holds the full field set — a blanked bio
 * or website clears; the display name cannot blank.
 */
@HiltViewModel
class ProfileEditViewModel @Inject constructor(
    private val profiles: ProfileRepository,
    private val media: MediaRepository,
    private val processor: MediaProcessor,
    private val signer: WriteSigner,
    private val signedProfile: SignedProfile,
    private val changes: ProfileChanges,
    private val identity: IdentityStore,
    /** The staged writes, read where an approval got no word back. */
    private val stagedWrites: WriteRepository,
    /** Asked where a press got no answer and nothing of it left the device. */
    private val network: DeviceNetwork,
    /**
     * Where the new picture's upload runs. A press on the gated seal waits on it
     * as part of the signing, which outlives the seal (ProfileEditSeal.md:81), so
     * it runs here, as the avatar seal's does, and stops with the edit only when
     * nothing was pressed.
     */
    @ApplicationScope private val appScope: CoroutineScope,
) : ViewModel() {

    private val _state = MutableStateFlow(ProfileEditUiState())
    val state = _state.asStateFlow()

    init {
        load()
    }

    fun load() {
        _state.update { it.copy(loading = true, transportFailed = false) }
        viewModelScope.launch {
            when (val outcome = profiles.myProfile()) {
                is Outcome.Success -> {
                    val profile = outcome.value
                    if (profile == null) {
                        _state.update { it.copy(loading = false, transportFailed = true) }
                    } else {
                        _state.update {
                            it.copy(
                                profileId = profile.id,
                                loading = false,
                                displayName = profile.displayName.value.orEmpty(),
                                bio = profile.bio.value.orEmpty(),
                                websiteUrl = profile.websiteUrl.value.orEmpty(),
                                // A picture the author has already touched
                                // outranks the one the server holds: a
                                // reload reached from the retry button
                                // would otherwise discard an upload still
                                // in flight.
                                avatar = it.avatar.orHeld(profile.avatar?.url),
                                standing = profile.seed(),
                                heldAvatarUrl = profile.avatar?.url,
                            )
                        }
                        // The edit opening over a change still in flight holds Save
                        // under the settling line (ProfileEdit.md:103).
                        watchSettling()
                    }
                }
                is Outcome.Refused -> _state.update { it.copy(loading = false, transportFailed = true) }
                is Outcome.Failed -> _state.update { it.copy(loading = false, transportFailed = true) }
            }
        }
    }

    // A field typed into stages its change (ProfileEdit.md:47); a value that
    // did not move — a focus or selection event — stages nothing. A staged
    // change ends the write rule's line on Save (:63); a changed display name
    // lets Save answer again after a reserved one (:89), while the field's own
    // line stays until the next press of Save (:93).
    fun onDisplayNameChange(v: String) = _state.update {
        val moved = it.displayName != v
        it.copy(
            displayName = v,
            emptyName = false,
            staged = it.staging(ProfileField.DisplayName, moved),
            nameRefused = it.nameRefused && !moved,
        ).restaged(moved)
    }

    fun onBioChange(v: String) = _state.update {
        val moved = it.bio != v
        it.copy(bio = v, staged = it.staging(ProfileField.Bio, moved)).restaged(moved)
    }

    fun onWebsiteChange(v: String) = _state.update {
        val moved = it.websiteUrl != v
        it.copy(websiteUrl = v, staged = it.staging(ProfileField.Website, moved)).restaged(moved)
    }

    fun onSavedConsumed() = _state.update { it.copy(saved = false) }

    fun onExpiredConsumed() = _state.update { it.copy(expired = false) }

    private var settlingWatch: Job? = null

    /**
     * THE EDIT HOLDS WHILE THE LAST CHANGE SETTLES (ProfileEdit.md:103-:109), the
     * avatar crop's twin (`AvatarFlowViewModel.watchSettling`): the profile is
     * read where it stands and, while it is pending, asked again once per epoch
     * close until it lands, or its did-not-land card arrives, which leaves it
     * landed too. A read with no answer says nothing: the hold stands as it was
     * and asks again.
     */
    private fun watchSettling() {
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
     * A refusal at `input` read against the standing profile (ProfileEditSeal.md:93,
     * Profile.md:133): unlanded, one change is in flight, so it stays
     * [ProfileChangeOutcome.RefusedAtInput] and the edit holds under the settling
     * line; landed, the refusal's other meaning, the bug notice as before; a read
     * refused, not through; no answer, no answer. Any other outcome passes through.
     */
    private suspend fun settledReading(outcome: ProfileChangeOutcome): ProfileChangeOutcome {
        if (outcome != ProfileChangeOutcome.RefusedAtInput) return outcome
        return when (val read = profiles.myProfileLanded().faultAsAnswer()) {
            is Outcome.Success -> if (read.value == false) {
                watchSettling()
                ProfileChangeOutcome.RefusedAtInput
            } else {
                ProfileChangeOutcome.Bug
            }
            is Outcome.Refused -> ProfileChangeOutcome.NotThrough
            is Outcome.Failed -> ProfileChangeOutcome.Offline
        }
    }

    // -- The profile picture (D13) --

    /**
     * A picked avatar: cropped to its fixed shape, processed and
     * uploaded exactly as a post's pictures are — same pipeline, same
     * `uploadMedia`, only the shape differs. With no framing the picture
     * is taken from the middle of whatever was picked.
     */
    fun onAvatarPicked(uri: String) = onAvatarFramed(uri, window = null)

    /**
     * The picture the crop handed back: `AvatarCrop`'s Next, opened from
     * Change picture, returns here holding it, and this form's one Save
     * signs it with the fields (ProfileEdit.md, AvatarCrop.md). It uploads
     * at once, framed as the author left it, so Save waits only on bytes
     * already on their way.
     */
    fun onAvatarFramed(uri: String, window: CropWindow?) =
        pick(uri, CropSpec(targetRatio = AVATAR_RATIO, window = window))

    /** Back to the monogram, which is the designed placeholder. */
    fun onAvatarCleared() = _state.update { it.copy(avatar = ProfileImageState.Cleared).restaged(true) }

    /**
     * `Undo` in the picture's row. Over a new picture it takes the pick back,
     * its running upload aborted, and what stood before returns: the picture,
     * the monogram or a staged removal (ProfileEdit.md:117, :119). Over a staged
     * removal the picture returns as it stood (:25). An undoing is never a
     * newly staged change, so the write rule's line stays where it stands (:65).
     */
    fun onAvatarUndone() {
        dropPictureUpload()
        _state.update {
            val before = if (it.avatar.isNewPicture && it.removalBeforePick) {
                ProfileImageState.Cleared
            } else {
                ProfileImageState.Held(it.heldAvatarUrl)
            }
            it.copy(avatar = before, removalBeforePick = false)
        }
    }

    /**
     * `Retry` under the picture's row: the failed upload tries again, framed as
     * it came back from the crop (ProfileEdit.md:37). A refused picture has no
     * Retry to press (:33).
     */
    fun onAvatarUploadRetried() {
        val failed = _state.value.avatar as? ProfileImageState.Failed ?: return
        if (failed.fault == PictureUploadFault.Refused) return
        pick(failed.uri, failed.crop)
    }

    /** The new picture's upload in flight, so [dropPictureUpload] can abort it. */
    private var pictureUpload: Job? = null

    /**
     * The running or last upload's answer, which a press on the gated seal waits
     * on (ProfileEditSeal.md:23). A Deferred rather than the state: the signing
     * may outlive this ViewModel, and the avatar seal waits the same way.
     */
    @Volatile
    private var pictureAttempt: Deferred<ProfileImageState> = noAttempt()

    /** The framed bytes of the running or last upload, once processed: what a closed gated change's row keeps. */
    @Volatile
    private var pictureFramed: ProcessedPicture? = null

    /**
     * THE UPLOAD NOTHING WAITS ON ANY MORE IS ABORTED (ProfileEdit.md:119): the
     * edit is left, `Undo`, or a newer picture came back from its crop. The
     * cancelled job cancels the HTTP call itself, and the attempt is let go, so
     * an answer already on its way speaks for nothing. From the press on `Sign
     * the change` the upload is the change's, which is never cancelled
     * (ProfileEditSeal.md:41).
     */
    private fun dropPictureUpload() {
        if (_state.value.locked) return
        pictureUpload?.cancel()
        pictureAttempt = noAttempt()
        pictureFramed = null
    }

    private fun pick(uri: String, crop: CropSpec) {
        dropPictureUpload()
        val picked = ProfileImageState.Picked(uri)
        val answer = CompletableDeferred<ProfileImageState>()
        pictureAttempt = answer
        _state.update {
            val removal = if (it.avatar.isNewPicture) it.removalBeforePick else it.avatar == ProfileImageState.Cleared
            it.copy(avatar = picked, removalBeforePick = removal).restaged(true)
        }
        val processor = processor
        val media = media
        pictureUpload = appScope.launch {
            val next = uploadedPicture(uri, crop, processor, media) { bytes ->
                if (pictureAttempt === answer) pictureFramed = bytes
            }
            // Only the running attempt answers, and only its own picture: a newer
            // pick, the same picture framed anew included, or Undo made it stale.
            _state.update {
                if (pictureAttempt === answer && it.avatar == picked) it.copy(avatar = next) else it
            }
            answer.complete(next)
        }.also { job ->
            // A cancelled upload answers too, so a press never waits on it for ever.
            job.invokeOnCompletion { answer.complete(ProfileImageState.Failed(uri, PictureUploadFault.Failed, crop)) }
        }
    }

    /**
     * The change Save prepared, which the seal's commit signs. Values only, never
     * the ViewModel's state: the signing may outlive the ViewModel.
     */
    private var prepared: ProfileChangeSigning? = null

    /**
     * Some approval of this edit may have left this device. Kept for as long as the
     * edit stands, not per Save: a second Save makes a new change that knows nothing of
     * the first, and changed or not it is the same edit, whose first approval may land.
     */
    private var approvalMayBeOut = false

    /** The change closed on: its row signs it from here on, so nothing of it is ever let go. */
    private var handedOver = false

    /**
     * THE SEAL IS LEFT, by any way out. From the press, or over no word back, it closes
     * and the change goes on as its row's. Free, what the server holds unsigned of it is
     * let go (NetworkError.md:87), and the edit stays as it is.
     *
     * Drawn as signing with nothing to close, the press has not begun yet, or its answer
     * is not drawn yet: nothing is let go under it. The route leaves, and once the edit is
     * [gone] the press either began and closes, or never begins or has its answer.
     */
    private fun leaveSeal(gone: Boolean = false) {
        if (handedOver) return
        if (_state.value.locked && changes.close()) {
            handedOver = true
            return
        }
        if (_state.value.signing && !gone) return
        appScope.letGo(prepared?.leftBehind(stagedWrites), identity, changes::active)
    }

    /** The change this edit's seal was last left over, which the same edit saved again may finish. */
    private var leftBefore: ProfileChangeSigning? = null

    /**
     * Save: the form's checks, then the server is asked to prepare the change,
     * and the change's seal opens once the preparation passes — nothing is
     * signed before the seal's own commit (ProfileEdit.md:55). A refusal there
     * stays on the form: the reserved name on its field (:87), the write rule on
     * Save (:57). Each preparation that passes spends one unit of the server's
     * rate limit, so the seal signs THIS preparation and never prepares again.
     */
    fun onSubmit() {
        val s = _state.value
        // Nothing staged: Save is inert and the seal never opens (ProfileEdit.md:47);
        // dimmed by a refusal at the preparation, it does not answer (:57, :87).
        if (!s.takesSave) return
        // Every real press of Save takes the reserved line away (ProfileEdit.md:93),
        // even one that stops at a guard below.
        _state.update { it.copy(nameReserved = false) }
        if (s.displayName.isBlank()) {
            _state.update { it.copy(emptyName = true) }
            return
        }
        if (s.displayNameTooLong || s.bioTooLong || s.websiteUrlTooLong) return
        leftBefore = prepared?.askable ?: leftBefore
        prepared = null
        // THE SEAL OPENS OVER A PICTURE THAT IS NOT UP (ProfileEditSeal.md:23, :29):
        // its gate reads the upload, running or already failed, and nothing is
        // prepared yet; a press waits for the picture, then prepares and signs
        // (`AvatarChangeSigning`'s order).
        if (s.avatar.awaitsUpload) {
            _state.update { it.copy(stage = ProfileEditStage.Seal, gated = true, fault = null) }
            return
        }
        _state.update { it.copy(preparing = true, gated = false) }
        viewModelScope.launch {
            val change = changeOf(s, preparedFor = changes.active()).also { it.leftBefore = leftBefore }
            val saving = StillPressing { change.preparedFor != null && changes.active() == change.preparedFor }
            // A refusal at `input` is read against the standing profile first: one
            // change in flight holds the edit, never the bug notice (ProfileEditSeal.md:93).
            val refused = change.prepare(profiles, stagedWrites, saving)?.let { settledReading(it) }
            // The form moved while the server prepared: the seal would read back
            // what the preparation does not hold. Nothing opens; the next Save
            // prepares what the form says then.
            if (!_state.value.sameForm(s)) {
                _state.update { it.copy(preparing = false) }
                return@launch
            }
            if (refused.opensTheSeal()) prepared = change
            _state.update { it.atSave(refused?.over(approvalMayBeOut), network) }
        }
    }

    /** The seal's commit and its ways out (ProfileEditSeal.md:35-:81): the seal is its own stage. */
    val seal = SealCommit()

    inner class SealCommit internal constructor() {
        /**
         * `Sign the change`: refuses a second press until the signing answers
         * (ProfileEditSeal.md:35). It signs the change Save prepared; a Retry
         * asks that same signing again and prepares nothing. The signing runs
         * in [ProfileChanges], so a seal closed on it never cancels it (:81).
         */
        fun onSign() {
            val s = _state.value
            if (s.stage != ProfileEditStage.Seal || s.signing) return
            // A failed or refused gate disables the commit (ProfileEditSeal.md:25-:29).
            if (s.sealGate == SealGate.Failed || s.sealGate == SealGate.Refused) return
            val ready = prepared
            if (ready == null && !s.gated) return
            // A Retry over no word back keeps its line, and the lock, until the answer.
            _state.update { it.copy(signing = true, fault = it.fault.takeIf { _ -> it.locked }) }
            val deps = ProfileChangeDeps(profiles, signer, stagedWrites, signedProfile, identity, changes::active)
            val standing = s.standing
            val seed: suspend () -> ProfileChangeSeed = { standing ?: profiles.standingSeed() }
            val picture = pictureAttempt
            val framed = { pictureFramed }
            val form = s
            viewModelScope.launch {
                if (!changes.mayAskAgain()) {
                    // Another account is active: nothing is asked under it, and the line stands.
                    _state.update { it.copy(signing = false) }
                    return@launch
                }
                val preparedFor = changes.active()
                val outcome = changes.sign(seed) { pressing, progress ->
                    // A change of its own, also where an earlier one was closed on: that one's row
                    // left at this press, so leaving the seal now closes, or lets go, anew.
                    handedOver = false
                    val change = ready ?: run {
                        // THE PRESS WAITS FOR THE PICTURE, then prepares and signs
                        // (ProfileEditSeal.md:23). The change is kept for its row FIRST, the
                        // framed bytes in it, so a seal closed while the picture goes up
                        // leaves a row whose Retry sends them (DidntSign.md:33, :77). Only
                        // WITH its bytes: a row kept without them would retry the fields
                        // alone, less than was pressed; before framing it keeps nothing.
                        framed()?.let { progress.kept(gatedKept(form, it)) }
                        when (val landed = picture.await()) {
                            is ProfileImageState.Uploaded ->
                                changeOf(form.copy(avatar = landed), preparedFor).also { prepared = it }
                            is ProfileImageState.Failed -> {
                                framed()?.let { progress.kept(gatedKept(form, it)) }
                                return@sign when (landed.fault) {
                                    PictureUploadFault.Refused -> ProfileChangeOutcome.PictureRefused
                                    PictureUploadFault.Limited -> ProfileChangeOutcome.UploadLimited
                                    PictureUploadFault.Failed -> ProfileChangeOutcome.UploadFailed
                                }
                            }
                            else -> return@sign ProfileChangeOutcome.UploadFailed
                        }
                    }
                    change.sign(pressing, deps, progress)
                }
                approvalMayBeOut = approvalMayBeOut || prepared?.approvalMayHaveLeft == true
                val read = settledReading(outcome).over(approvalMayBeOut)
                _state.update { it.answered(read, network) }
                // The answer itself may lead back to the form: the seal is left all the same.
                if (_state.value.stage == ProfileEditStage.Form) leaveSeal()
            }
        }

        /**
         * The arrow, Back and the system gesture. On the seal before the press,
         * the edit comes back one stage behind (ProfileEditSeal.md:73-:75); from
         * the press they close the seal and the change goes on (:81). Answers
         * whether the stage handled it; false means the route leaves.
         */
        fun onBack(): Boolean {
            val s = _state.value
            return when {
                s.locked -> {
                    leaveSeal()
                    false
                }
                s.stage == ProfileEditStage.Seal -> {
                    leaveSeal()
                    _state.update { it.copy(stage = ProfileEditStage.Form, fault = null, gated = false) }
                    true
                }
                else -> false
            }
        }

        /** The header X: the flow is left (:77), or, from the press, the seal closes and the change goes on (:81). */
        fun onLeave() = leaveSeal()

        /**
         * A notice's `Not now`: the write rule's brings the seal back as it stood
         * before the press (:57); the bug's returns the profile edit as it was
         * left (:65).
         */
        fun onNotNow() {
            if (_state.value.fault == ProfileSealFault.Bug) leaveSeal()
            _state.update {
                when (it.fault) {
                    ProfileSealFault.Bug -> it.copy(stage = ProfileEditStage.Form, fault = null)
                    // No notice stands, and nothing here frees a change that may land.
                    ProfileSealFault.NoWordBack -> it
                    else -> it.copy(fault = null)
                }
            }
        }
    }

    /**
     * The seal can go without Back or the X — a sign-out or a session's end
     * clears the whole stack (CograNavGraph.kt, `popUpTo(0)`) — and the change
     * still goes on, its answer the head's (ProfileEditSeal.md:81-:87). A
     * rotation never reaches here: the entry's ViewModel outlives it.
     */
    override fun onCleared() {
        // Unpressed, the picture's upload has nobody to answer and stops with the edit. A held press
        // goes on after the edit is gone: its row keeps the framed bytes it was pressed with.
        if (!_state.value.locked) dropPictureUpload()
        leaveSeal(gone = true)
    }

    internal companion object {
        /** D13's fixed crop: a circle-masked square. */
        const val AVATAR_RATIO = 1f
    }
}

/** No upload runs: the answer a press would read is "nothing picked". */
private fun noAttempt(): Deferred<ProfileImageState> = CompletableDeferred(ProfileImageState.Held(null))

/**
 * The picture as it came back from the crop, framed, processed and sent up
 * exactly as a post's pictures are. The answer's KIND decides the row: the rate
 * limit's code reads the limit line, any other refusal (or bytes that do not
 * decode) the refused one, a transport fault the failed one (ProfileEdit.md:31,
 * :33, :113). Values only, never the ViewModel: it runs on the application scope.
 */
private suspend fun uploadedPicture(
    uri: String,
    crop: CropSpec,
    processor: MediaProcessor,
    media: MediaRepository,
    onFramed: (ProcessedPicture) -> Unit = {},
): ProfileImageState {
    val processed = processor.process(uri, crop)
        ?: return ProfileImageState.Failed(uri, PictureUploadFault.Refused, crop)
    onFramed(processed)
    return when (val outcome = media.uploadMedia(processed)) {
        is Outcome.Success ->
            ProfileImageState.Uploaded(outcome.value.id, outcome.value.url, outcome.value.known())
        is Outcome.Refused -> ProfileImageState.Failed(
            uri,
            if (outcome.has(ErrorCode.RATE_LIMITED)) PictureUploadFault.Limited else PictureUploadFault.Refused,
            crop,
        )
        is Outcome.Failed -> ProfileImageState.Failed(uri, PictureUploadFault.Failed, crop)
    }
}

/**
 * The gated change as its row keeps it before the picture is up: the fields as
 * sent, the new picture's framed bytes to send, no asset yet (`signEdit` sends
 * them first on a Retry). It takes the bytes, never null: a gated change is
 * kept only together with its picture, so no Retry can sign the fields alone.
 */
private fun gatedKept(form: ProfileEditUiState, framed: ProcessedPicture) = ProfileChangeKept(
    pictureOnly = false,
    profileId = form.profileId,
    sent = SentProfile(
        displayName = form.displayName.trim(),
        bio = form.bio.ifBlank { null },
        websiteUrl = form.websiteUrl.trim().ifBlank { null },
        avatar = MediaFieldUpdate.Untouched,
    ),
    picture = framed,
    asset = null,
)

private fun ProfileEditUiState.staging(field: ProfileField, moved: Boolean): Set<ProfileField> =
    if (moved) staged + field else staged

/** A staged change ends the write rule's line and Save's dimming with it (ProfileEdit.md:63). */
private fun ProfileEditUiState.restaged(moved: Boolean): ProfileEditUiState =
    if (moved) copy(writeRuleRefused = false) else this

/**
 * Save takes a press: the form stands, no preparation is out, a change is staged
 * (a picture on its way or failed included: the seal opens over its gate), and no
 * refusal at the preparation dims it.
 */
private val ProfileEditUiState.takesSave: Boolean
    get() = stage == ProfileEditStage.Form && !preparing && anythingStaged &&
        !writeRuleRefused && !nameRefused && !settling

/** Save's preparation answered [this] (null: it passed): the seal opens, save for a refusal the form keeps. */
private fun ProfileChangeOutcome?.opensTheSeal(): Boolean =
    this != ProfileChangeOutcome.NameReserved && this != ProfileChangeOutcome.WriteRule &&
        this != ProfileChangeOutcome.RefusedAtInput

/**
 * The edit as Save's preparation leaves it. Passed, the seal opens. The reserved
 * name stays on its field and dims Save (ProfileEdit.md:87); the write rule
 * stands on Save and dims it (:57). Any other answer opens the seal with its
 * fault in the commit's place, as before Save asked the server — the law draws
 * no form shape for it — and its Retry prepares this one change.
 */
private fun ProfileEditUiState.atSave(
    refused: ProfileChangeOutcome?,
    network: DeviceNetwork,
): ProfileEditUiState = when (refused) {
    null -> copy(preparing = false, stage = ProfileEditStage.Seal, fault = null)
    ProfileChangeOutcome.NameReserved -> copy(preparing = false, nameReserved = true, nameRefused = true)
    ProfileChangeOutcome.WriteRule -> copy(preparing = false, writeRuleRefused = true)
    // One change in flight: Save holds under the settling line, the seal never opens (ProfileEdit.md:103).
    ProfileChangeOutcome.RefusedAtInput -> copy(preparing = false, settling = true)
    else -> copy(preparing = false, stage = ProfileEditStage.Seal).answered(refused, network)
}

/** The form still says what [then] said: the same fields, the same picture, the same staged parts. */
private fun ProfileEditUiState.sameForm(then: ProfileEditUiState): Boolean =
    displayName == then.displayName && bio == then.bio && websiteUrl == then.websiteUrl &&
        avatar == then.avatar && staged == then.staged

/** The seal as the signing's answer leaves it. */
private fun ProfileEditUiState.answered(
    outcome: ProfileChangeOutcome,
    network: DeviceNetwork,
): ProfileEditUiState = when (outcome) {
    ProfileChangeOutcome.Taken -> copy(signing = false, fault = null, saved = true)
    // The name's own line stands under its field, on the form, and Save dims
    // until the name changes (ProfileEdit.md:87).
    ProfileChangeOutcome.NameReserved ->
        copy(signing = false, fault = null, stage = ProfileEditStage.Form, nameReserved = true, nameRefused = true)
    ProfileChangeOutcome.Offline, ProfileChangeOutcome.NotSent ->
        copy(signing = false, fault = network.unansweredFault(outcome))
    ProfileChangeOutcome.NoWordBack -> copy(signing = false, fault = ProfileSealFault.NoWordBack)
    ProfileChangeOutcome.NotThrough -> copy(signing = false, fault = ProfileSealFault.NotThrough)
    ProfileChangeOutcome.UnverifiedEmail -> copy(signing = false, fault = ProfileSealFault.UnverifiedEmail)
    ProfileChangeOutcome.WriteRule -> copy(signing = false, fault = ProfileSealFault.WriteRule)
    // An expiry on the open seal closes it, the feed's card standing for the account
    // that pressed (`ProfileChanges`), NEVER the bug notice (ProfileEditSeal.md:89).
    ProfileChangeOutcome.Expired -> copy(signing = false, fault = null, expired = true)
    ProfileChangeOutcome.Bug -> copy(signing = false, fault = ProfileSealFault.Bug)
    // Another account is active: nothing was prepared or signed for it.
    ProfileChangeOutcome.Foreign -> copy(signing = false)
    // One change in flight, read at the press: back to the edit under the settling line,
    // never the bug notice (ProfileEditSeal.md:93, ProfileEdit.md:103).
    ProfileChangeOutcome.RefusedAtInput ->
        copy(signing = false, fault = null, stage = ProfileEditStage.Form, settling = true)
    // The key-absent notice takes the commit's place (ProfileEditSeal.md:67).
    ProfileChangeOutcome.KeyAbsent -> copy(signing = false, fault = ProfileSealFault.KeyAbsent)
    // The edit signs a picture already uploaded; it never waits on one.
    ProfileChangeOutcome.UploadFailed, ProfileChangeOutcome.UploadLimited, ProfileChangeOutcome.PictureRefused ->
        copy(signing = false, fault = null)
}

/**
 * A refusal by its codes (copy-voice, *Faults by code*; the post seal's
 * `sealFaultOf`): the reserved name goes back to its field; the write rule is
 * its notice; an unverified mail address its line (NetworkError.md:43); a refusal
 * of the whole act its own (ProfileEditSeal.md:59, AvatarSeal.md:49); anything
 * else is a bug.
 */
internal fun refusalOf(errors: List<UserError>): ProfileChangeOutcome = when {
    errors.any { it.code == ErrorCode.DISPLAY_NAME_RESERVED && it.field?.firstOrNull() == "displayName" } ->
        ProfileChangeOutcome.NameReserved
    isWriteRule(errors) -> ProfileChangeOutcome.WriteRule
    errors.any { it.code == ErrorCode.EMAIL_NOT_VERIFIED } -> ProfileChangeOutcome.UnverifiedEmail
    // ONE CHANGE IN FLIGHT (api-spec.md `PrepareProfileUpdateInput`): BAD_INPUT at
    // `input`, read against the standing profile before it is answered.
    errors.any { it.code == ErrorCode.BAD_INPUT && it.field == listOf("input") } ->
        ProfileChangeOutcome.RefusedAtInput
    refusesWholeAct(errors) -> ProfileChangeOutcome.NotThrough
    else -> ProfileChangeOutcome.Bug
}

/**
 * A signing that was not taken: a refusal reads by its codes; a server fault,
 * and the device's own refusal of bytes that were not what the form sent, read
 * as an answered refusal — `That didn't go through. Try again.`
 * (copy-voice, *One rule for a refused or failed act*), never the bug notice,
 * which is for a refusal nobody can name; anything else never answered.
 */
internal fun outcomeOfUntaken(results: List<WriteResult>): ProfileChangeOutcome {
    val refused = results.filterIsInstance<WriteResult.Refused>().firstOrNull()
    return when {
        // THE SERVER ITSELF DOES NOT KNOW (api-spec.md `approveActs`): never a refusal,
        // so never the bug notice over a change that may still land.
        results.any { it.outcomeUnknown() } -> ProfileChangeOutcome.NoWordBack
        // EVERY WRITE COLLECTED UNLANDED is the whole change's answer
        // (ProfileEditSeal.md:89-:91); beside a write still undecided it reads
        // as that write.
        results.isNotEmpty() && results.all { it.expired() } -> ProfileChangeOutcome.Expired
        refused != null -> refusalOf(refused.errors)
        results.answeredNo() -> ProfileChangeOutcome.NotThrough
        results.approvalNeverLeft() -> ProfileChangeOutcome.NotSent
        else -> ProfileChangeOutcome.Offline
    }
}

private fun WriteResult.expired(): Boolean =
    this is WriteResult.Refused && errors.any { it.code == ErrorCode.STAGED_WRITE_EXPIRED }

private fun WriteResult.outcomeUnknown(): Boolean =
    this is WriteResult.Refused && errors.any { it.code == ErrorCode.APPROVAL_OUTCOME_UNKNOWN }
