// ONE PROFILE CHANGE, FROM SAVE'S PREPARATION TO ITS SIGNING: what the edit's
// Save asks the server to prepare (ProfileEdit.md:53) and what the seal's commit
// then signs (ProfileEditSeal.md:33-61). Split from the ViewModel, which holds
// the form; this holds the values a signing needs, and may outlive it.

package com.cogra.feature.profile

import com.cogra.domain.Outcome
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.faultAsAnswer
import com.cogra.domain.profile.Setting
import com.cogra.domain.profile.SignedPicture
import com.cogra.domain.profile.SignedProfile
import com.cogra.domain.profile.SignedProfileFields
import com.cogra.domain.repo.ProfileRepository
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.KnownMedia
import com.cogra.domain.signing.NoActorKeyException
import com.cogra.domain.signing.SentProfile
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.profileExpectation
import com.cogra.domain.signing.profileUpdate
import com.cogra.domain.store.IdentityStore

/**
 * The change the form [s] holds, made for the account [preparedFor]: what Save
 * asks the server to prepare and what the seal's commit then signs.
 */
internal fun changeOf(s: ProfileEditUiState, preparedFor: String?): ProfileChangeSigning {
    val sent = SentProfile(
        displayName = s.displayName.trim(),
        bio = s.bio.ifBlank { null },
        websiteUrl = s.websiteUrl.trim().ifBlank { null },
        avatar = s.avatar.toUpdate(),
    )
    val avatar = s.avatar as? ProfileImageState.Uploaded
    val ledger = avatar?.known?.let { mapOf(avatar.mediaId to it) }.orEmpty()
    val asset = avatar?.let { KeptAsset(it.mediaId, it.url, it.known) }
    return ProfileChangeSigning(s.profileId, sent, ledger, sent.signedFields(s.avatar), preparedFor, asset)
}

/** What a profile change signs with: the repositories, the device's key store and the active account. */
internal class ProfileChangeDeps(
    val repository: ProfileRepository,
    val signer: WriteSigner,
    /** The staged writes, read where an approval got no word back. */
    val stagedWrites: WriteRepository,
    val head: SignedProfile,
    val identity: IdentityStore,
    val active: suspend () -> String?,
)

/**
 * One profile change: the fields it sends, the media it names, what the head
 * wears once taken, and the batch its one preparation staged. It holds values
 * only, never the ViewModel: it may outlive it, and a closed change's
 * `Didn't sign` row keeps it ([kept]) — the profile change feeder signs it
 * afresh through this same class (ProfileChangeFeeder).
 *
 * ONE PREPARATION PER CHANGE. Every preparation that passes spends one unit of
 * the server's rate limit, kept also when nothing is signed
 * (`docs/implementation/api-spec.md`, "Only prepare spends"). Save prepares
 * ([prepare]); the commit signs that batch, and every later press of the
 * commit — a Retry, `Try again` — asks the same signing again
 * ([WriteSigner.signAgain]) and prepares nothing. Only a change whose
 * preparation never passed prepares at its commit, once.
 */
internal class ProfileChangeSigning(
    val profileId: String,
    val sent: SentProfile,
    val ledger: Map<String, KnownMedia>,
    val fields: SignedProfileFields,
    /** The account Save prepared for: the commit never signs under another. */
    val preparedFor: String?,
    /** The new picture this change names, as its row keeps it; null where it names none. */
    val asset: KeptAsset? = null,
) {
    /** This change as a `Didn't sign` row keeps it (ProfileChangeKept). */
    val kept: ProfileChangeKept
        get() = ProfileChangeKept(pictureOnly = false, profileId = profileId, sent = sent, picture = null, asset)

    @Volatile private var batch: List<PreparedWriteView>? = null

    /** The batch went to [WriteSigner.sign] once: from then on it is asked again, never signed anew. */
    @Volatile private var signedOnce = false

    /** Its approval got no word back and may still land: the next press asks the server first (NetworkError.md:15). */
    @Volatile private var unheard = false

    /** Some press of it lost an answer: its approval may be out, or arrive late, whatever a later press is told. */
    @Volatile private var answerLost = false

    /** Some approval of it may have left this device with no word back, whatever was read since. */
    @Volatile var approvalMayHaveLeft = false
        private set

    /** A press of it is under way. */
    @Volatile private var underWay = false

    /** Its material's: a press's, or the clearing's once the seal was left. */
    private val claim = MaterialClaim()

    /**
     * The change this edit's seal was left over before this one, if any: where the server
     * still holds it signed and it says the same, it is this change ([takesOver]).
     */
    @Volatile var leftBefore: ProfileChangeSigning? = null

    /** The change to remember once a newer Save makes its own: this one once signed, else the one before it. */
    val askable: ProfileChangeSigning? get() = if (signedOnce) this else leftBefore

    /** What the seal leaves behind once it is left free; null once an approval of it may have left. */
    fun leftBehind(writes: WriteRepository): LeftBehind? {
        val staged = batch?.takeUnless { underWay || unheard || approvalMayHaveLeft } ?: return null
        return LeftBehind(preparedFor, staged.map { it.id }, writes, claim.left())
    }

    /**
     * ONE CHANGE IS IN FLIGHT, AND IT MAY BE THIS VERY ONE: left free with its
     * pre-signature on the server, it refuses every further prepare, and only signing it
     * finishes it. Where [leftBefore] says exactly what this change says, for the same
     * account, and is read as not taken, its batch and all that is known of it become this
     * change's, and the commit asks that same signing again. Another change's is never taken over.
     */
    private suspend fun takesOver(writes: WriteRepository, pressing: StillPressing): Boolean {
        val first = leftBefore?.takeIf {
            it.preparedFor == preparedFor && it.profileId == profileId && it.sent == sent
        } ?: return false
        val staged = first.batch ?: return false
        if (writes.standOf(staged.map { it.id }, pressing) != Stand.NotTaken) return false
        // From here on a clearing still on its way for the first one is refused.
        if (!first.claim.press()) return false
        signedOnce = first.signedOnce
        answerLost = first.answerLost
        approvalMayHaveLeft = first.approvalMayHaveLeft
        batch = staged
        return true
    }

    /**
     * Asks the server to prepare this change: null once it passed, or once the change in
     * flight that refused it is this one left before ([takesOver]); else the refusal's reading.
     */
    suspend fun prepare(
        repository: ProfileRepository,
        writes: WriteRepository,
        pressing: StillPressing,
    ): ProfileChangeOutcome? = when (
        val outcome = repository.prepareProfileUpdate(
            displayName = sent.displayName,
            bio = sent.bio,
            websiteUrl = sent.websiteUrl,
            avatar = sent.avatar,
        ).faultAsAnswer()
    ) {
        is Outcome.Success -> {
            batch = outcome.value
            null
        }
        is Outcome.Refused -> refusalOf(outcome.errors)
            .takeUnless { it == ProfileChangeOutcome.RefusedAtInput && takesOver(writes, pressing) }
        is Outcome.Failed -> ProfileChangeOutcome.NotSent
    }

    suspend fun sign(
        pressing: StillPressing,
        deps: ProfileChangeDeps,
        progress: ProfileChangeProgress,
    ): ProfileChangeOutcome {
        underWay = true
        return try {
            // Let go before or not, the same batch is asked: where its material went, it is pre-signed
            // afresh, and the claim answers only once every removal of the old one is over.
            claim.press()
            pressed(pressing, deps, progress)
        } finally {
            underWay = false
        }
    }

    private suspend fun pressed(
        pressing: StillPressing,
        deps: ProfileChangeDeps,
        progress: ProfileChangeProgress,
    ): ProfileChangeOutcome = with(deps) {
        // Prepared for one account, signed only by it (auth.md "Multi-account
        // device custody"; the device would refuse it anyway, IntentCheck.kt).
        if (!pressing.holds() || active() != preparedFor) {
            // Over no word back nothing is asked under another account, and the line stands.
            return if (unheard) ProfileChangeOutcome.NoWordBack else ProfileChangeOutcome.Foreign
        }
        progress.kept(kept)
        // Pressed GIVEN the key is not on this device: the notice, and nothing
        // signed (ProfileEditSeal.md:65; the post edit's twin check).
        if (identity.actorSeed() == null) {
            val asked = batch?.takeIf { unheard } ?: return ProfileChangeOutcome.KeyAbsent
            return withoutTheKey(asked.map { it.id }, pressing, deps, progress)
        }
        val prepared = batch ?: run {
            prepare(repository, stagedWrites, pressing)?.let { return it }
            // The account may have changed while the prepare ran.
            if (!pressing.holds()) return ProfileChangeOutcome.Foreign
            batch ?: return ProfileChangeOutcome.Offline
        }
        // What the server staged is the row's BEFORE the first signature: a
        // closed change's Retry asks this same signing again, never a fresh one.
        progress.staged(prepared.map { it.id }, kept)
        signPrepared(prepared, pressing, deps, progress)
    }

    /** The staged batch signed, or — asked before — the same signing again. */
    private suspend fun signPrepared(
        prepared: List<PreparedWriteView>,
        pressing: StillPressing,
        deps: ProfileChangeDeps,
        progress: ProfileChangeProgress,
    ): ProfileChangeOutcome {
        // One profile update on this device's own profile, its payload held
        // to the fields this form sent and the avatar this device uploaded
        // (PayloadExpectation.kt).
        val expected = Expectation(listOf(profileUpdate(profileExpectation(profileId, sent, ledger))))
        val signing = deps.head.begin()
        val ids = prepared.map { it.id }
        val again = suspend { deps.signer.signAgain(ids, expected) }
        val outcome = try {
            val results = if (signedOnce) again() else deps.signer.sign(prepared, expected).also { signedOnce = true }
            val lostBefore = unheard || answerLost
            answerLost = answerLost || results.lostAnAnswer()
            approvalMayHaveLeft = approvalMayHaveLeft || results.approvalMayHaveLeft()
            deps.stagedWrites.whatBecameOf(ids, results, lostBefore, pressing, again.takeIf { unheard })
        } catch (_: NoActorKeyException) {
            // The key went between the press and the signing: nothing was signed now, and a
            // first signing that may land is still asked after. The key is the session's to
            // open: a session that ended over a signing already sent says nothing of the key.
            return if (unheard || (signedOnce && !pressing.holds())) {
                withoutTheKey(ids, pressing, deps, progress)
            } else {
                ProfileChangeOutcome.KeyAbsent
            }
        }
        return concluded(outcome, signing, deps)
    }

    /** The Retry over no word back, the key gone ([askedWithoutTheKey]): its row asks the same writes. */
    private suspend fun withoutTheKey(
        ids: List<String>,
        pressing: StillPressing,
        deps: ProfileChangeDeps,
        progress: ProfileChangeProgress,
    ): ProfileChangeOutcome {
        progress.staged(ids, kept)
        val signing = deps.head.begin()
        return concluded(deps.stagedWrites.askedWithoutTheKey(ids, pressing), signing, deps)
    }

    /** What the signing came to: whether a word is still owed and, taken, the change laid over the head. */
    private suspend fun concluded(
        outcome: ProfileChangeOutcome,
        signing: SignedProfile.Signing,
        deps: ProfileChangeDeps,
    ): ProfileChangeOutcome {
        unheard = outcome == ProfileChangeOutcome.NoWordBack
        approvalMayHaveLeft = approvalMayHaveLeft || unheard
        // Taken: the profile shows the change from the return's first frame
        // (ProfileEditSeal.md:45) — exactly the fields it set.
        if (outcome == ProfileChangeOutcome.Taken) deps.head.lay(signing, profileId, fields)
        return outcome
    }
}

/**
 * What this form's change set, as the head wears it: the form states its full
 * field set, so name, bio and website always; the picture only where the form
 * changed it — a new one or the explicit clear.
 */
private fun SentProfile.signedFields(picture: ProfileImageState) = SignedProfileFields(
    displayName = displayName,
    bio = Setting(bio),
    websiteUrl = Setting(websiteUrl),
    avatar = when (picture) {
        ProfileImageState.Cleared -> Setting(null)
        is ProfileImageState.Uploaded -> Setting(SignedPicture(picture.mediaId, picture.url))
        is ProfileImageState.Held, is ProfileImageState.Picked, is ProfileImageState.Failed -> null
    },
)
