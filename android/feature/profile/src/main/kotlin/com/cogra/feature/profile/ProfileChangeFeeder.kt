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
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.store.IdentityStore
import com.cogra.domain.store.TokenStore
import com.cogra.feature.profile.avatar.AvatarChangeSigning
import com.cogra.feature.profile.avatar.AvatarSigningDeps
import com.cogra.feature.profile.avatar.AvatarUpload
import com.cogra.feature.profile.avatar.sentUp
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
        val pressing = StillPressing { tokens.current()?.accountId == account }
        val progress = RowProgress(account, row.id, kept, signing)
        val outcome = if (kept.pictureOnly) {
            signPicture(kept, pressing, progress)
        } else {
            signEdit(kept, account, pressing, progress)
        }
        return when (outcome) {
            ProfileChangeOutcome.Taken -> RetryAnswer.TAKEN
            // THE SERVER REFUSED THE PICTURE: the row reads `One picture didn't
            // upload.` with no Retry (DidntSign.md:37), and nothing is signed.
            ProfileChangeOutcome.PictureRefused -> {
                rows.update(account, row.id, state = DidntSignState.PICTURE_REFUSED, retry = DidntSignRetry.None)
                RetryAnswer.WAITING
            }
            else -> RetryAnswer.FAILED_AGAIN
        }
    }

    private suspend fun signPicture(
        kept: ProfileChangeKept,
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
        val act = AvatarChangeSigning(upload, { picture }, AvatarSigningDeps(profiles, signer, head, identity))
        return act.sign(pressing, progress)
    }

    private suspend fun signEdit(
        kept: ProfileChangeKept,
        account: String,
        pressing: StillPressing,
        progress: ProfileChangeProgress,
    ): ProfileChangeOutcome {
        val profileId = kept.profileId ?: return ProfileChangeOutcome.Offline
        val sent = kept.sent ?: return ProfileChangeOutcome.Offline
        val ledger = kept.asset?.known?.let { mapOf(kept.asset.mediaId to it) }.orEmpty()
        val change = ProfileChangeSigning(
            profileId,
            sent,
            ledger,
            kept.signedFields() ?: SignedProfileFields(),
            preparedFor = account,
            asset = kept.asset,
        )
        val deps = ProfileChangeDeps(profiles, signer, head, identity) { tokens.current()?.accountId }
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

/** These parts over [earlier]'s: what this run has not learned yet keeps the earlier value. */
private fun ProfileChangeKept.over(earlier: ProfileChangeKept) = copy(
    profileId = profileId ?: earlier.profileId,
    sent = sent ?: earlier.sent,
    picture = picture ?: earlier.picture,
    asset = asset ?: earlier.asset,
)

/**
 * The profile change's landing from its row (DidntSign.md:29): the snackbar
 * the seals' own landing shows, and the act wearing its ordinary wait — the
 * head wears what the change set from the first frame, until the profile's
 * next read asked after it answers (`SignedProfile`).
 */
@Singleton
class ProfileChangeKindHooks @Inject constructor(private val head: SignedProfile) : DidntSignKindHooks {
    override val kind: DidntSignKind = DidntSignKind.PROFILE_CHANGE
    override val snackbar: String = PROFILE_SIGNED

    override suspend fun landed(row: DidntSignRow) {
        val kept = keptOf(row) ?: return
        val profileId = kept.profileId ?: return
        val fields = kept.signedFields() ?: return
        head.lay(head.begin(), profileId, fields)
    }
}
