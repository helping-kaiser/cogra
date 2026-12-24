// ONE SIGNING OF A NEW PROFILE PICTURE (AvatarSeal): wait for its upload,
// re-state the profile as it stands beside it, prepare, sign, and — taken —
// lay the picture over the head (AvatarSeal.md:37). Moved out of the seal's
// ViewModel so the profile change feeder signs a row's picture afresh through
// this same path (ProfileChangeFeeder).

package com.cogra.feature.profile.avatar

import com.cogra.domain.ErrorCode
import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.ProfileView
import com.cogra.domain.faultAsAnswer
import com.cogra.domain.has
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.MediaProcessor
import com.cogra.domain.media.MediaRepository
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.profile.Setting
import com.cogra.domain.profile.SignedPicture
import com.cogra.domain.profile.SignedProfile
import com.cogra.domain.profile.SignedProfileFields
import com.cogra.domain.repo.ProfileRepository
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.NoActorKeyException
import com.cogra.domain.signing.SentProfile
import com.cogra.domain.signing.WriteResult
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.known
import com.cogra.domain.signing.profileExpectation
import com.cogra.domain.signing.profileUpdate
import com.cogra.domain.store.IdentityStore
import com.cogra.feature.profile.KeptAsset
import com.cogra.feature.profile.ProfileChangeKept
import com.cogra.feature.profile.ProfileChangeOutcome
import com.cogra.feature.profile.ProfileChangeProgress
import com.cogra.feature.profile.StillPressing
import com.cogra.feature.profile.outcomeOfUntaken
import com.cogra.feature.profile.refusalOf

/** What the picture's signing signs with. */
internal class AvatarSigningDeps(
    val profiles: ProfileRepository,
    val signer: WriteSigner,
    val head: SignedProfile,
    val identity: IdentityStore,
)

/**
 * One signing of the new picture. It holds values only, never the ViewModel:
 * it may outlive it. [upload] is the picture's way up, which the press waits
 * on; [framed] the framed bytes as far as they are known, which a closed
 * change's row keeps for a fresh signing (seam 650 point 2).
 */
internal class AvatarChangeSigning(
    private val upload: suspend () -> AvatarUpload,
    private val framed: () -> ProcessedPicture?,
    private val deps: AvatarSigningDeps,
) {
    suspend fun sign(pressing: StillPressing, progress: ProfileChangeProgress): ProfileChangeOutcome = with(deps) {
        if (!pressing.holds()) return ProfileChangeOutcome.Foreign
        progress.kept(keptNow(asset = null))
        // Pressed GIVEN the key is not on this device: the notice, and nothing
        // prepared or signed (:53).
        if (identity.actorSeed() == null) return ProfileChangeOutcome.KeyAbsent
        // The press waits on the seal's own upload, and a failed one drops the
        // press with nothing signed (AvatarSeal.md:21); a refused one is never
        // sent again (:77).
        val picture = when (val held = upload()) {
            is AvatarUpload.Done -> held
            is AvatarUpload.Refused -> return ProfileChangeOutcome.PictureRefused.also { progress.kept(keptNow(null)) }
            // AvatarSeal.md:91: the rate limit's stop reads its own line, Retry kept.
            is AvatarUpload.Failed ->
                return (if (held.limited) ProfileChangeOutcome.UploadLimited else ProfileChangeOutcome.UploadFailed)
                    .also { progress.kept(keptNow(null)) }
            else -> return ProfileChangeOutcome.UploadFailed.also { progress.kept(keptNow(null)) }
        }
        var kept = keptNow(KeptAsset(picture.mediaId, picture.url, picture.known))
        progress.kept(kept)
        val profile = when (val read = profiles.myProfile().faultAsAnswer()) {
            is Outcome.Success -> read.value ?: return ProfileChangeOutcome.Offline
            is Outcome.Refused -> return ProfileChangeOutcome.NotThrough
            is Outcome.Failed -> return ProfileChangeOutcome.Offline
        }
        val profileId = profile.id
        val sent = restated(profile, picture)
        // What is sent to prepare is the row's before it is sent: a prepare
        // whose answer is lost can still be recognised on the server.
        kept = kept.copy(profileId = profileId, sent = sent)
        progress.kept(kept)
        val prepared = when (
            val outcome = profiles.prepareProfileUpdate(sent.displayName, sent.bio, sent.websiteUrl, sent.avatar)
                .faultAsAnswer()
        ) {
            is Outcome.Success -> outcome.value
            is Outcome.Refused -> return refusalOf(outcome.errors)
            is Outcome.Failed -> return ProfileChangeOutcome.Offline
        }
        // The account may have changed while the upload or the prepare ran.
        if (!pressing.holds()) return ProfileChangeOutcome.Foreign
        // Staged BEFORE the first signature: a closed change's Retry asks this
        // same signing again, never a fresh one.
        progress.staged(prepared.map { it.id }, kept)
        signPrepared(prepared, sent, picture, profileId)
    }

    /** What a row keeps of this change so far: the framed bytes, and the asset once up. */
    private fun keptNow(asset: KeptAsset?) =
        ProfileChangeKept(pictureOnly = true, profileId = null, sent = null, picture = framed(), asset = asset)

    /**
     * `prepareProfileUpdate` takes the FULL intended field set — a null bio or
     * website clears it — so a picture-only change re-states the rest as it
     * stands now. A bare picture would silently wipe the bio.
     */
    private fun restated(profile: ProfileView, picture: AvatarUpload.Done) = SentProfile(
        displayName = profile.displayName.value.orEmpty(),
        bio = profile.bio.value,
        websiteUrl = profile.websiteUrl.value,
        avatar = MediaFieldUpdate.Set(picture.mediaId),
    )

    /** The prepared change, signed and — taken — laid over the head. */
    private suspend fun signPrepared(
        prepared: List<PreparedWriteView>,
        sent: SentProfile,
        picture: AvatarUpload.Done,
        profileId: String,
    ): ProfileChangeOutcome = with(deps) {
        // One profile update on this device's own profile, its payload held to
        // the fields it re-states and the avatar this device uploaded
        // (PayloadExpectation.kt).
        val ledger = picture.known?.let { mapOf(picture.mediaId to it) }.orEmpty()
        val expected = profileExpectation(profileId, sent, ledger)
        val signing = head.begin()
        val results = try {
            signer.sign(prepared, Expectation(listOf(profileUpdate(expected))))
        } catch (_: NoActorKeyException) {
            // The key went between the press and the signing: nothing was signed.
            return ProfileChangeOutcome.KeyAbsent
        }
        if (!results.all { it is WriteResult.Done }) return outcomeOfUntaken(results)
        // Taken: the fields re-stated beside it are not the change's, so only
        // the picture is laid.
        picture.url?.let {
            head.lay(signing, profileId, SignedProfileFields(avatar = Setting(SignedPicture(picture.mediaId, it))))
        }
        ProfileChangeOutcome.Taken
    }
}

internal const val UNREADABLE = "That file could not be read as a picture."

private const val REFUSED = "The server would not take that picture."
private const val TRANSPORT = "The upload could not reach the server."

/**
 * One upload of the framed picture. It is never weighed here: a picture is
 * weighed as CoGra encodes it, so only an unreadable one stops before it
 * leaves (AvatarCrop's refusals are `gif` and `unreadable`, jakob
 * 2026-12-11). [onFramed] is handed the framed bytes once they exist.
 */
internal suspend fun uploaded(
    uri: String,
    spec: CropSpec,
    processor: MediaProcessor,
    media: MediaRepository,
    onFramed: (ProcessedPicture) -> Unit = {},
): AvatarUpload {
    // The circle is a mask on a square: the stored bytes are the 1:1 crop,
    // and every surface draws the circle over them.
    val picture = processor.process(uri, spec) ?: return AvatarUpload.Refused(UNREADABLE)
    onFramed(picture)
    return sentUp(picture, media)
}

/** The framed bytes sent up. A profile picture carries no description: the monogram is its stated fallback. */
internal suspend fun sentUp(picture: ProcessedPicture, media: MediaRepository): AvatarUpload =
    when (val outcome = media.uploadMedia(picture)) {
        is Outcome.Success -> AvatarUpload.Done(outcome.value.id, outcome.value.known(), outcome.value.url)
        // RATE_LIMITED past the bounded re-sends is a fault waiting mends, read off its
        // code: the gate's limit line with Retry (AvatarSeal.md:85).
        is Outcome.Refused -> if (outcome.has(ErrorCode.RATE_LIMITED)) {
            AvatarUpload.Failed(TRANSPORT, limited = true)
        } else {
            AvatarUpload.Refused(outcome.errors.firstOrNull()?.message ?: REFUSED)
        }
        is Outcome.Failed -> AvatarUpload.Failed(TRANSPORT)
    }
