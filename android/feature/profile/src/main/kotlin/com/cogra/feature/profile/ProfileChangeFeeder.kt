// THE PROFILE CHANGE AS A `Didn't sign` FEEDER (`DidntSignRetrying.kt`): how
// its rows' Retry is rebuilt and, when nothing of the first try is alive on
// the server, signed afresh (jakob 2026-12-11, seam 650 point 2: a fresh
// signing only when nothing of the first try is alive). web's twin is
// `web/src/lib/profile/profile-change-feeder.ts`.
//
// WHAT A ROW KEEPS is [ProfileChangeKept]: the fields sent to prepare and the
// profile's id (enough to rebuild the expectation of a staged row), the new
// picture's asset once up, and the picture's own framed bytes while it is not.
//
// A FRESH SIGNING runs THROUGH THE SEALS' OWN SIGNING PATH, unchanged: the
// picture's change through [AvatarChangeSigning], the edit's through
// [ProfileChangeSigning] — the same prepare, the same `WriteSigner.sign`, the
// same head laid. It uploads a picture at most once: the asset is written to
// the row the moment it is up, so a Retry that dies after the upload prepares
// from it next time. What it prepares is staged on the row BEFORE the first
// signature, so every later Retry asks that same signing again.

package com.cogra.feature.profile

import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.StagedWriteView
import com.cogra.domain.didntsign.DidntSignFeeder
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignKindHooks
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignRow
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.didntsign.FeederContent
import com.cogra.domain.didntsign.FreshSigning
import com.cogra.domain.didntsign.RetryAnswer
import com.cogra.domain.didntsign.proposesExactly
import com.cogra.domain.media.MediaRepository
import com.cogra.domain.profile.SignedProfile
import com.cogra.domain.profile.SignedProfileFields
import com.cogra.domain.repo.ProfileRepository
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.store.IdentityStore
import com.cogra.domain.store.TokenStore
import com.cogra.feature.profile.avatar.AvatarChangeSigning
import com.cogra.feature.profile.avatar.AvatarSigningDeps
import com.cogra.feature.profile.avatar.AvatarUpload
import com.cogra.feature.profile.avatar.sentUp
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton

/** The landing's confirmation, the seals' own (AvatarSeal.md:37; ProfileEditSeal.md:45; copy-voice). */
const val PROFILE_SIGNED = "Signed — your profile shows it now, still settling."

/** What a profile change's row kept, or null for a row of another feeder, version or shape. */
fun keptOf(row: DidntSignRow): ProfileChangeKept? = when (val retry = row.retry) {
    is DidntSignRetry.Staged -> ProfileChangeKept.of(retry.content)
    is DidntSignRetry.Unstaged -> ProfileChangeKept.of(retry.content)
    is DidntSignRetry.Kept, DidntSignRetry.None -> null
}

@Singleton
class ProfileChangeFeeder @Inject constructor(
    private val profiles: ProfileRepository,
    private val media: MediaRepository,
    private val signer: WriteSigner,
    private val head: SignedProfile,
    private val identity: IdentityStore,
    private val tokens: TokenStore,
    private val rows: DidntSignRows,
    private val changes: ProfileChanges,
    private val stagedWrites: WriteRepository,
) : DidntSignFeeder {
    override val feeder: String = PROFILE_CHANGE_FEEDER
    override val version: Int = PROFILE_CHANGE_KEPT_VERSION

    /**
     * A write is this row's first try only if its proposal is the change the
     * row kept. A row that never knew what it sent to prepare claims nothing:
     * nothing of it can have been prepared.
     */
    override fun firstTry(write: StagedWriteView, row: DidntSignRow): Boolean {
        val expected = keptOf(row)?.expectation() ?: return false
        return proposesExactly(write, expected)
    }

    override fun expectation(content: FeederContent): Expectation? = ProfileChangeKept.of(content)?.expectation()

    /** One profile change is one write: anything else is not the batch the row kept. */
    override fun adopt(writes: List<StagedWriteView>, row: DidntSignRow): FeederContent? {
        val kept = keptOf(row) ?: return null
        val expected = kept.expectation() ?: return null
        return kept.content().takeIf { writes.size == 1 && writes.all { proposesExactly(it, expected) } }
    }

    override suspend fun signAfresh(row: DidntSignRow, signing: FreshSigning): RetryAnswer {
        val kept = keptOf(row)?.takeIf { it.signable } ?: return RetryAnswer.FAILED_AGAIN
        val account = signing.account
        // The row's own account only, the one active now (SignOutConfirm.md:43).
        if (tokens.current()?.accountId != account) return RetryAnswer.FAILED_AGAIN
        // A NEWER CHANGE WAS PRESSED (jakob 2026-12-15): its press took this
        // row away. Asked here, right before the prepare (which would
        // supersede the newer change on the server) and right before the
        // signature: stopped, nothing is prepared or signed.
        val superseded = suspend { changes.superseded(account, row.pressedAt) }
        if (superseded()) return RetryAnswer.WAITING
        val pressing = StillPressing { tokens.current()?.accountId == account && !superseded() }
        val gated = BeforeThePrepare(profiles) { !superseded() }
        val progress = RowProgress(account, row.id, kept, signing)
        val outcome = if (kept.pictureOnly) {
            signPicture(kept, gated, pressing, progress)
        } else {
            signEdit(kept, account, gated, pressing, progress)
        }
        if (outcome != ProfileChangeOutcome.Taken && superseded()) return RetryAnswer.WAITING
        return when (outcome) {
            ProfileChangeOutcome.Taken -> RetryAnswer.TAKEN
            // THE SERVER REFUSED THE PICTURE: the row reads `One picture didn't
            // upload.` with no Retry (DidntSign.md:51), and nothing is signed.
            ProfileChangeOutcome.PictureRefused -> {
                rows.update(account, row.id, state = DidntSignState.PICTURE_REFUSED, retry = DidntSignRetry.None)
                RetryAnswer.WAITING
            }
            // THE RATE LIMIT STOPPED THE PICTURE AGAIN: the row reads `Limit reached
            // for now.` and keeps its Retry (DidntSign.md:77); nothing is signed.
            ProfileChangeOutcome.UploadLimited -> {
                rows.update(account, row.id, state = DidntSignState.UPLOAD_LIMITED)
                RetryAnswer.WAITING
            }
            // The approval left and no word came back: the row reads so (DidntSign.md:65).
            ProfileChangeOutcome.NoWordBack -> RetryAnswer.NO_WORD_BACK
            // NO ANSWER, or a fault that decides nothing: the writes it staged are
            // asked after (DidntSign.md:41, :65; round 88).
            ProfileChangeOutcome.Offline, ProfileChangeOutcome.NotSent, ProfileChangeOutcome.NotThrough ->
                RetryAnswer.UNANSWERED
            else -> RetryAnswer.FAILED_AGAIN
        }
    }

    private suspend fun signPicture(
        kept: ProfileChangeKept,
        repository: ProfileRepository,
        pressing: StillPressing,
        progress: ProfileChangeProgress,
    ): ProfileChangeOutcome {
        val asset = kept.asset
        val picture = kept.picture
        val upload: suspend () -> AvatarUpload = when {
            // Up already: prepared from, never sent again.
            asset != null -> { -> AvatarUpload.Done(asset.mediaId, asset.known, asset.url) }
            picture != null -> { -> sentUp(picture, media) }
            else -> return ProfileChangeOutcome.UploadFailed
        }
        val deps = AvatarSigningDeps(repository, signer, stagedWrites, head, identity)
        val act = AvatarChangeSigning(upload, { picture }, deps)
        return act.sign(pressing, progress)
    }

    private suspend fun signEdit(
        kept: ProfileChangeKept,
        account: String,
        repository: ProfileRepository,
        pressing: StillPressing,
        progress: ProfileChangeProgress,
    ): ProfileChangeOutcome {
        val profileId = kept.profileId ?: return ProfileChangeOutcome.Offline
        val keptSent = kept.sent ?: return ProfileChangeOutcome.Offline
        // THE INVARIANT: an edit row whose `sent.avatar` is Untouched with neither
        // `picture` nor `asset` is only ever an edit that changed no picture. The
        // gated press keeps its change only WITH its framed bytes
        // (`ProfileEditViewModel` `gatedKept`), so no Retry signs less than was
        // pressed; a kept new picture with no bytes and no asset is no Retry at all.
        if (keptSent.avatar is MediaFieldUpdate.Set && kept.asset == null && kept.picture == null) {
            return ProfileChangeOutcome.UploadFailed
        }
        // THE GATED EDIT'S PICTURE NEVER WENT UP (ProfileEditSeal.md:23): a fresh
        // signing sends the kept framed bytes first, once, then signs the edit naming
        // them; refused, limited or failed, it answers as the picture's own change does.
        val upload = kept.picture?.takeIf { kept.asset == null }
        val withAsset = if (upload == null) {
            kept
        } else {
            val asset = when (val up = sentUp(upload, media)) {
                is AvatarUpload.Done -> KeptAsset(up.mediaId, up.url, up.known)
                is AvatarUpload.Refused -> return ProfileChangeOutcome.PictureRefused
                is AvatarUpload.Failed ->
                    return if (up.limited) ProfileChangeOutcome.UploadLimited else ProfileChangeOutcome.UploadFailed
                else -> return ProfileChangeOutcome.UploadFailed
            }
            kept.copy(sent = keptSent.copy(avatar = MediaFieldUpdate.Set(asset.mediaId)), asset = asset)
                .also { progress.kept(it) }
        }
        val sent = withAsset.sent ?: keptSent
        val ledger = withAsset.asset?.known?.let { mapOf(withAsset.asset.mediaId to it) }.orEmpty()
        val change = ProfileChangeSigning(
            profileId,
            sent,
            ledger,
            withAsset.signedFields() ?: SignedProfileFields(),
            preparedFor = account,
            asset = withAsset.asset,
        )
        val deps = ProfileChangeDeps(repository, signer, stagedWrites, head, identity) {
            tokens.current()?.accountId
        }
        return change.sign(pressing, deps, progress)
    }

    /**
     * A fresh signing's progress, written to its row: what it learns while
     * nothing is staged is kept beside what the row already held (the asset
     * once up is never lost), and what it stages becomes the row's Retry.
     */
    private inner class RowProgress(
        private val account: String,
        private val rowId: String,
        private var current: ProfileChangeKept,
        private val signing: FreshSigning,
    ) : ProfileChangeProgress {
        override suspend fun kept(kept: ProfileChangeKept) {
            val next = kept.over(current)
            if (next == current) return
            current = next
            rows.update(account, rowId, retry = DidntSignRetry.Unstaged(next.content()))
        }

        override suspend fun staged(writeIds: List<String>, kept: ProfileChangeKept) {
            current = kept.over(current)
            signing.staged(writeIds, current.content())
        }
    }
}

/**
 * The profiles a fresh signing prepares through, asking [mayPrepare] right
 * before the prepare: refused there, nothing reaches the server and the
 * signing reads it as a prepare with no answer. The seals' signing path and
 * its order stay as they are; only what it prepares through is gated.
 */
private class BeforeThePrepare(
    private val profiles: ProfileRepository,
    private val mayPrepare: suspend () -> Boolean,
) : ProfileRepository by profiles {
    override suspend fun prepareProfileUpdate(
        displayName: String,
        bio: String?,
        websiteUrl: String?,
        avatar: MediaFieldUpdate,
    ): Outcome<List<PreparedWriteView>> = if (mayPrepare()) {
        profiles.prepareProfileUpdate(displayName, bio, websiteUrl, avatar)
    } else {
        Outcome.Failed(IOException("a newer profile change was pressed"))
    }
}

/** These parts over [earlier]'s: what this run has not learned yet keeps the earlier value. */
private fun ProfileChangeKept.over(earlier: ProfileChangeKept) = copy(
    profileId = profileId ?: earlier.profileId,
    sent = sent ?: earlier.sent,
    picture = picture ?: earlier.picture,
    asset = asset ?: earlier.asset,
)

/**
 * The profile change's landing from its row (DidntSign.md:37): the snackbar
 * the seals' own landing shows, and the act wearing its ordinary wait — the
 * head wears what the change set from the first frame, until the profile's
 * next read asked after it answers (`SignedProfile`).
 */
@Singleton
class ProfileChangeKindHooks @Inject constructor(
    private val head: SignedProfile,
    private val rows: DidntSignRows,
) : DidntSignKindHooks {
    override val kind: DidntSignKind = DidntSignKind.PROFILE_CHANGE
    override val snackbar: String = PROFILE_SIGNED

    override suspend fun landed(row: DidntSignRow, account: String) {
        // The rows of changes pressed before this one leave with its landing (jakob 2026-12-15).
        try {
            rows.supersede(account, DidntSignKind.PROFILE_CHANGE, row.pressedAt)
        } catch (e: IOException) {
            // The device's own store did not answer: the older rows stay for the next press.
            logUnanswered("the older changes' rows stay beside a landed one", e)
        }
        val kept = keptOf(row) ?: return
        val profileId = kept.profileId ?: return
        val fields = kept.signedFields() ?: return
        head.lay(head.begin(), profileId, fields)
    }
}
