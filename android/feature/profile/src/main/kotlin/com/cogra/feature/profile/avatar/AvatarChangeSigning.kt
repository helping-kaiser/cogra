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
import com.cogra.domain.StagedWriteView
import com.cogra.domain.WriteState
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
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.signing.AskedAgain
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.NoActorKeyException
import com.cogra.domain.signing.SameSigning
import com.cogra.domain.signing.SentProfile
import com.cogra.domain.signing.SigningAttempt
import com.cogra.domain.signing.WriteResult
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.intentOf
import com.cogra.domain.signing.known
import com.cogra.domain.signing.profileExpectation
import com.cogra.domain.signing.profileUpdate
import com.cogra.domain.store.IdentityStore
import com.cogra.feature.profile.AttemptReading
import com.cogra.feature.profile.KeptAsset
import com.cogra.feature.profile.LeftBehind
import com.cogra.feature.profile.MaterialClaim
import com.cogra.feature.profile.ProfileChangeKept
import com.cogra.feature.profile.ProfileChangeOutcome
import com.cogra.feature.profile.ProfileChangeProgress
import com.cogra.feature.profile.Stand
import com.cogra.feature.profile.StillPressing
import com.cogra.feature.profile.approvalMayHaveLeft
import com.cogra.feature.profile.askedWithoutTheKey
import com.cogra.feature.profile.lostAnAnswer
import com.cogra.feature.profile.ofApproved
import com.cogra.feature.profile.outcomeOfUntaken
import com.cogra.feature.profile.refusalOf
import com.cogra.feature.profile.standOf
import com.cogra.feature.profile.whatBecameOf

/** What the picture's signing signs with. */
internal class AvatarSigningDeps(
    val profiles: ProfileRepository,
    val signer: WriteSigner,
    /** The staged writes, read where an approval may have left. */
    val stagedWrites: WriteRepository,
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
    /** The seal's memory of the signing it started; a row's fresh signing has none. */
    private val again: AvatarSameSigning? = null,
) {
    suspend fun sign(pressing: StillPressing, progress: ProfileChangeProgress): ProfileChangeOutcome = with(deps) {
        // NO WORD BACK STANDS: the server is asked first, before any upload, profile
        // read or prepare that could stand a second change beside the first (NetworkError.md:15).
        // The same signing is asked again only under its own picture; under another it is only read.
        again?.unheard?.let { first ->
            val shown = (upload() as? AvatarUpload.Done)?.mediaId
            if (!first.letGo && first.mediaId == shown) return askedAfter(first, pressing, progress)
            again.stillUnheard(first, shown, pressing, progress)?.let { return it }
        }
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
        // This picture's signing is staged already: closed from here on, the
        // change's row asks that one again too, until this device retires it.
        again?.heldFor(picture.mediaId)?.takeUnless { it.spent }
            ?.let { progress.staged(it.attempt.writes, it.kept) }
        val profile = when (val read = profiles.myProfile().faultAsAnswer()) {
            is Outcome.Success -> read.value ?: return ProfileChangeOutcome.Offline
            is Outcome.Refused -> return ProfileChangeOutcome.NotThrough
            is Outcome.Failed -> return again.unsent()
        }
        // Read after a switch the profile is another account's: never this row's fields.
        if (!pressing.holds()) return ProfileChangeOutcome.Foreign
        val profileId = profile.id
        val sent = restated(profile, picture)
        // What is sent to prepare is the row's before it is sent: a prepare
        // whose answer is lost can still be recognised on the server.
        kept = kept.copy(profileId = profileId, sent = sent)
        progress.kept(kept)
        val asPrepared = kept
        askedAgain(pressing, sent, picture, profileId) { progress.retired(asPrepared) }?.let {
            // A row written now asks after the attempt that may land, not the new gesture. One that
            // stands is always this picture's own ([noWordBack]).
            again?.unheard?.let { first -> progress.staged(first.attempt.writes, first.kept) }
            return it
        }
        // The profile's read, or the first signing's end, may have outlasted the account.
        if (!pressing.holds()) return ProfileChangeOutcome.Foreign
        val prepared = when (
            val outcome = profiles.prepareProfileUpdate(sent.displayName, sent.bio, sent.websiteUrl, sent.avatar)
                .faultAsAnswer()
        ) {
            is Outcome.Success -> outcome.value
            is Outcome.Refused -> return refusalOf(outcome.errors)
            is Outcome.Failed -> return again.unsent()
        }
        // The account may have changed while the upload or the prepare ran.
        if (!pressing.holds()) return ProfileChangeOutcome.Foreign
        // Staged BEFORE the first signature: a closed change's Retry asks this
        // same signing again, never a fresh one.
        progress.staged(prepared.map { it.id }, kept)
        again?.keep(prepared.map { it.id }, profileId, sent, picture.mediaId, kept)
        signPrepared(prepared, pressing, sent, picture, profileId)
    }

    /**
     * The Retry over no word back: the same signing again, from what the attempt
     * itself sent, whatever the profile or the framing says now. [WriteSigner.signAgain]
     * reads the server before it sends anything, and nothing is retired or prepared.
     */
    private suspend fun askedAfter(
        held: AvatarSameSigning.Held,
        pressing: StillPressing,
        progress: ProfileChangeProgress,
    ): ProfileChangeOutcome {
        // Another account's press asks nothing of it, and the line stands.
        val memory = again?.takeIf { pressing.holds() && it.owns(held) } ?: return ProfileChangeOutcome.NoWordBack
        progress.staged(held.attempt.writes, held.kept)
        val expected = held.kept.expectation() ?: return ProfileChangeOutcome.NoWordBack
        val picture = held.picture() ?: return ProfileChangeOutcome.NoWordBack
        val signing = deps.head.begin()
        val ids = held.attempt.writes
        val askAgain = suspend { deps.signer.signAgain(ids, expected) }
        val answered = try {
            if (deps.identity.actorSeed() == null) {
                null
            } else {
                val results = askAgain()
                memory.lostBefore(results)
                deps.stagedWrites.whatBecameOf(ids, results, lostBefore = true, pressing, askAgain)
            }
        } catch (_: NoActorKeyException) {
            null
        }
        // The key gone, the server is asked all the same: its notice only once a signing is owed.
        val outcome = answered ?: deps.stagedWrites.askedWithoutTheKey(ids, pressing)
        return concluded(outcome, signing, picture, held.attempt.node)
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

    /**
     * THE SEAL'S RETRY ASKS THE SAME SIGNING AGAIN (SealSigning.md:31,
     * NetworkError.md:47): what the signing this seal already started came to, or
     * null when there is none, or nothing of it can land any more, and a fresh
     * prepare may run. [retiring] hears of the first signing's end before its
     * material goes, so no row is left asking for it, and answers whether it may go.
     */
    private suspend fun askedAgain(
        pressing: StillPressing,
        sent: SentProfile,
        picture: AvatarUpload.Done,
        profileId: String,
        retiring: suspend () -> Boolean,
    ): ProfileChangeOutcome? {
        val memory = again ?: return null
        val held = memory.held ?: return null
        val signing = deps.head.begin()
        // Another account's attempt is not this press's to ask, nor to word.
        if (!memory.owns(held)) return ProfileChangeOutcome.Foreign
        // WHAT THE SERVER HOLDS IS READ BEFORE ANYTHING IS LET GO: an approval that
        // may still land is never retired, so nothing is prepared beside it.
        val reading = AttemptReading(deps.stagedWrites, held.attempt.writes, pressing)
        val asked = try {
            memory.ask(held, sent, { expectation(sent, picture, profileId) }, pressing) {
                reading.nothingMayLand() && retiring()
            }
        } catch (_: NoActorKeyException) {
            // The key is the session's to open: a session that ended says nothing of the key.
            return if (pressing.holds()) ProfileChangeOutcome.KeyAbsent else memory.noWordBack(held, picture.mediaId)
        }
        return when (asked) {
            AskedAgain.Foreign -> stoodAs(reading.stand, held, signing, picture, pressing)
            AskedAgain.Unchecked -> ProfileChangeOutcome.Foreign
            is AskedAgain.Unread -> memory.readLost(held, picture.mediaId, pressing)
            is AskedAgain.Signed -> answered(asked.results, pressing, signing, picture, profileId)
            // Read as approved, or as sent with no answer: only the first is landing.
            AskedAgain.Landing -> {
                val stand = deps.stagedWrites.standOf(held.attempt.writes, pressing).ofApproved()
                stoodAs(stand, held, signing, picture, pressing)
            }
            // A staged change that ran out closes the seal (AvatarSeal.md:95); any
            // other ended one is prepared anew.
            AskedAgain.Fresh -> {
                memory.forget()
                ProfileChangeOutcome.Expired.takeIf { memory.ranOut }
            }
        }
    }

    /**
     * What an attempt that was not let go makes of the press, by where it [stand]s.
     * Taken, it is landing: framed anew since, the new picture is a change of its
     * own, which the server holds back until this one lands (AvatarCrop.md:27-33),
     * so null, and a fresh prepare may run. With no word back the line stands, over its
     * own picture alone ([noWordBack]). Where no read said anything, or none was made
     * (null), [readLost] tells. Read as the owner's and not taken, the account changed as it was let go.
     */
    private suspend fun stoodAs(
        stand: Stand?,
        held: AvatarSameSigning.Held,
        signing: SignedProfile.Signing,
        picture: AvatarUpload.Done,
        pressing: StillPressing,
    ): ProfileChangeOutcome? = when (stand) {
        Stand.Taken -> {
            again?.forget()
            if (held.mediaId == picture.mediaId) taken(signing, picture, held.attempt.node) else null
        }
        Stand.Unheard -> again?.noWordBack(held, picture.mediaId)
        Stand.Unread, null -> again?.readLost(held, picture.mediaId, pressing)
        Stand.NotTaken, Stand.Gone -> ProfileChangeOutcome.Foreign
    }

    /**
     * One profile update on this device's own profile, its payload held to the
     * fields it re-states and the avatar this device uploaded
     * (PayloadExpectation.kt).
     */
    private fun expectation(sent: SentProfile, picture: AvatarUpload.Done, profileId: String): Expectation {
        val ledger = picture.known?.let { mapOf(picture.mediaId to it) }.orEmpty()
        return Expectation(listOf(profileUpdate(profileExpectation(profileId, sent, ledger))))
    }

    /** The prepared change, signed and — taken — laid over the head. */
    private suspend fun signPrepared(
        prepared: List<PreparedWriteView>,
        pressing: StillPressing,
        sent: SentProfile,
        picture: AvatarUpload.Done,
        profileId: String,
    ): ProfileChangeOutcome = with(deps) {
        val signing = head.begin()
        val results = try {
            signer.sign(prepared, expectation(sent, picture, profileId))
        } catch (_: NoActorKeyException) {
            // The key went between the press and the signing: nothing was signed.
            return ProfileChangeOutcome.KeyAbsent
        }
        answered(results, pressing, signing, picture, profileId)
    }

    /** What the signing's answer makes of the change. */
    private suspend fun answered(
        results: List<WriteResult>,
        pressing: StillPressing,
        signing: SignedProfile.Signing,
        picture: AvatarUpload.Done,
        profileId: String,
    ): ProfileChangeOutcome {
        val ids = results.map { it.stagedWriteId }
        val lostBefore = again?.lostBefore(results) ?: false
        val outcome = deps.stagedWrites.whatBecameOf(ids, results, lostBefore, pressing)
        return concluded(outcome, signing, picture, profileId)
    }

    /** What the signing came to: whether a word is still owed and, taken, the picture laid. */
    private suspend fun concluded(
        outcome: ProfileChangeOutcome,
        signing: SignedProfile.Signing,
        picture: AvatarUpload.Done,
        profileId: String,
    ): ProfileChangeOutcome {
        again?.heard(outcome)
        if (outcome != ProfileChangeOutcome.Taken) return outcome
        again?.forget()
        return taken(signing, picture, profileId)
    }

    /** Taken: the fields re-stated beside it are not the change's, so only the picture is laid. */
    private suspend fun taken(
        signing: SignedProfile.Signing,
        picture: AvatarUpload.Done,
        profileId: String,
    ): ProfileChangeOutcome {
        picture.url?.let {
            val fields = SignedProfileFields(avatar = Setting(SignedPicture(picture.mediaId, it)))
            deps.head.lay(signing, profileId, fields)
        }
        return ProfileChangeOutcome.Taken
    }
}

/**
 * The signing the picture's seal started, kept from press to press while the flow
 * stands ([SameSigning]): in memory only, as the picked picture itself is. A seal
 * closed on leaves it to the change's row on `Didn't sign`.
 *
 * NO PRESS SIGNS ANOTHER PICTURE THAN THE ONE THE SEAL SHOWS (NetworkError.md:31). An
 * attempt goes to the signer only under its own picture: from a free seal its intent
 * names the picture ([intentOf]), over no word back its [Held.mediaId] is compared. Under
 * another picture it is only READ, and retired or found landing. One whose material was
 * let go ([Held.letGo]) is only read under any picture.
 */
internal class AvatarSameSigning(
    private val signer: WriteSigner,
    private val writes: WriteRepository,
    private val identity: IdentityStore,
    private val account: suspend () -> String?,
) {
    /** The attempt, the picture it was made for, and what its row would keep. */
    class Held(val attempt: SigningAttempt, val mediaId: String, val kept: ProfileChangeKept) {
        /** The picture it names, as the head wears it once taken. */
        fun picture(): AvatarUpload.Done? = kept.asset?.let { AvatarUpload.Done(it.mediaId, it.known, it.url) }

        /** Some press of it lost an answer: its approval may be out, or arrive late, whatever a later press is told. */
        @Volatile
        var answerLost = false

        /**
         * Some approval of it may have left this device: the signer's own word, or a state
         * of the server's that only an approval brings. A read that got no answer never sets it.
         */
        @Volatile
        var mayHaveLeft = false

        /** Its material's: a press's, or the clearing's once the seal was left. */
        val claim = MaterialClaim()

        /** The seal was left free over it and its material went (NetworkError.md:87): only read from here on. */
        val letGo: Boolean get() = claim.cleared

        /** Let go, and known never to have left: nothing of it can land. */
        val spent: Boolean get() = letGo && !mayHaveLeft
    }

    /** The staged writes as every reading of this flow reads them: an approved state is remembered. */
    val reads: WriteRepository = object : WriteRepository by writes {
        override suspend fun stagedWrite(id: String) = writes.stagedWrite(id).also { read ->
            val state = (read as? Outcome.Success<StagedWriteView?>)?.value?.state
            if (state in ONCE_APPROVED) held?.takeIf { id in it.attempt.writes }?.let(::approvedOnce)
        }
    }

    /** Some approval of this flow may have left, whichever picture it was for: kept while the flow stands. */
    @Volatile
    var approvalMayBeOut = false
        private set

    /** A press is under way. */
    @Volatile
    private var underWay = false

    /** One press of the seal, from its start to its answer. */
    suspend fun <T> during(press: suspend () -> T): T {
        underWay = true
        return try {
            // A clearing under way is over before the press reads [Held.letGo].
            held?.claim?.press()
            press()
        } finally {
            underWay = false
        }
    }

    /** What the seal leaves behind once it is left free; null once an approval of it may have left. */
    fun leftBehind(): LeftBehind? {
        val left = held?.takeUnless { unheard != null || underWay || it.mayHaveLeft } ?: return null
        return LeftBehind(left.attempt.owner, left.attempt.writes, reads, left.claim.left())
    }

    private fun approvedOnce(attempt: Held) {
        attempt.mayHaveLeft = true
        approvalMayBeOut = true
    }

    @Volatile
    var held: Held? = null
        private set

    /** Whether the last asking found every write of the attempt expired. */
    @Volatile
    var ranOut = false
        private set

    private fun sameSigning(retiring: suspend () -> Boolean) = SameSigning(
        signAgain = { ids, expected ->
            signer.signAgain(ids, expected).also {
                ranOut = outcomeOfUntaken(it) == ProfileChangeOutcome.Expired
                // Remembered here too: an answer after the account changed is handed to nobody.
                if (it.approvalMayHaveLeft()) held?.let(::approvedOnce)
            }
        },
        read = reads::stagedWrite,
        // Custody is the active account's: read again after the wait on the row
        // ([ProfileChangeProgress.retired]), so no other account's is touched.
        retire = { id -> if (retiring()) identity.clearHandshake(id) },
    )

    /** The attempt whose approval got no word back and may still land; null where none stands. */
    @Volatile
    var unheard: Held? = null
        private set

    /** What the last asking of the attempt came to: whether it still waits for a word. */
    fun heard(outcome: ProfileChangeOutcome) {
        unheard = held.takeIf { outcome == ProfileChangeOutcome.NoWordBack }
    }

    /** Whether the attempt lost an answer before [results], which are remembered with it. */
    fun lostBefore(results: List<WriteResult>): Boolean {
        val asked = held ?: return false
        if (results.approvalMayHaveLeft()) approvedOnce(asked)
        return asked.answerLost.also { asked.answerLost = it || results.lostAnAnswer() }
    }

    /** Whether [held] is the active account's (auth.md "Multi-account device custody"). */
    suspend fun owns(held: Held): Boolean = held.attempt.owner == account()

    /** The active account's attempt at the picture [mediaId], if one is held. */
    suspend fun heldFor(mediaId: String): Held? =
        held?.takeIf { it.mediaId == mediaId && owns(it) }

    /** Kept BEFORE anything is signed: whatever comes of it, the next press asks this one. */
    suspend fun keep(
        ids: List<String>,
        profileId: String,
        sent: SentProfile,
        mediaId: String,
        kept: ProfileChangeKept,
    ) {
        val owner = account() ?: return
        held = Held(SigningAttempt(owner, profileId, ids, intentOf(sent)), mediaId, kept)
    }

    suspend fun ask(
        held: Held,
        sent: SentProfile,
        expected: suspend () -> Expectation,
        pressing: StillPressing,
        retiring: suspend () -> Boolean,
    ): AskedAgain {
        ranOut = false
        // The attempt is its account's (auth.md "Multi-account device custody").
        if (!owns(held)) return AskedAgain.Foreign
        var letGo = true
        val signing = sameSigning { retiring().also { letGo = letGo && it } }
        // Let go, it is asked as for a changed gesture: read, and retired or landing, never signed.
        val intent = if (held.letGo) LET_GO else intentOf(sent)
        val asked = signing.askAgain(held.attempt, intent, expected, pressing::holds)
        // Its material stands: the attempt is not retired, and its own account asks it again.
        return if (letGo) asked else AskedAgain.Foreign
    }

    fun forget() {
        held = null
        unheard = null
    }
}

/**
 * A press that got no answer before it sent anything of its own: nothing left the
 * device, unless an earlier press's approval may have (NetworkError.md:97).
 */
private fun AvatarSameSigning?.unsent(): ProfileChangeOutcome =
    if (this?.approvalMayBeOut == true) ProfileChangeOutcome.Offline else ProfileChangeOutcome.NotSent

/**
 * The read that decides whether [held] may be let go got no answer. An attempt whose
 * approval may have left may still land: [noWordBack] tells. One this device knows never
 * left did not work, whatever no read says (NetworkError.md:11): the seal stays free
 * and Retry reads again. Only over the very picture it was made for does a session that
 * ended meanwhile keep the line: the read was then a guest's.
 */
private suspend fun AvatarSameSigning.readLost(
    held: AvatarSameSigning.Held,
    shown: String,
    pressing: StillPressing,
): ProfileChangeOutcome =
    if (held.spent || (!held.mayHaveLeft && pressing.holds())) unsent() else noWordBack(held, shown)

/**
 * What a press that may not ask [first] again makes of it: null once a word of it came, which
 * frees the press to go on, else [noWordBack] with the picture [shown].
 */
private suspend fun AvatarSameSigning.stillUnheard(
    first: AvatarSameSigning.Held,
    shown: String?,
    pressing: StillPressing,
    progress: ProfileChangeProgress,
): ProfileChangeOutcome? {
    val stand = if (owns(first)) reads.standOf(first.attempt.writes, pressing) else Stand.Unread
    if (stand != Stand.Unheard && stand != Stand.Unread) {
        heard(ProfileChangeOutcome.Offline)
        return null
    }
    // A row written now asks after the attempt that may land, under its own picture only.
    if (first.mediaId == shown) progress.staged(first.attempt.writes, first.kept)
    return noWordBack(first, shown)
}

/**
 * [held] may still land. Under its own picture the line stands, and the next press asks it
 * first. UNDER ANOTHER PICTURE NOTHING LOCKS OVER IT AND NO ROW IS ITS: a row says nothing of
 * the picture, so its Retry would sign the one the reader replaced. The press did not send,
 * nothing is prepared beside the attempt (NetworkError.md:15), and Retry reads it again.
 */
private fun AvatarSameSigning.noWordBack(held: AvatarSameSigning.Held, shown: String?): ProfileChangeOutcome =
    (if (held.mediaId == shown) ProfileChangeOutcome.NoWordBack else unsent()).also(::heard)

/** The states only an approval brings, one this build does not know included. */
private val ONCE_APPROVED =
    setOf(WriteState.APPROVAL_UNCONFIRMED, WriteState.RELAYING, WriteState.LANDED, WriteState.UNKNOWN)

/** No gesture's intent: an attempt let go matches none. */
private const val LET_GO = ""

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
