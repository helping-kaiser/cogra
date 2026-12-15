// A PROFILE CHANGE THAT IS STILL SIGNING AFTER ITS SEAL WAS CLOSED, and what
// became of it — the one place the profile's own head reads its wait from.
// web's twin is `web/src/lib/profile/profile-change.ts`.
//
// "WHEN press Close, the header back arrow, the header X or the system's Back
// GIVEN Sign the change was pressed and has not answered -> the seal closes AND
// the change goes on AND NEVER the act is cancelled" (ProfileEditSeal.md:77).
// The seal's ViewModel dies with the edit's back-stack entry, so the signing
// cannot run in its scope: it runs HERE, on the application scope, and the seal
// and the profile are only two readers of it. While the seal is open it owns the
// answer — its own fault states, its own landing — and nothing is written down
// (DidntSign.md:13); once the seal has closed, the head carries the wait
// (Profile.md:117) and a change taken confirms on the profile's snackbar.
//
// A CLOSED CHANGE THAT DOES NOT GO THROUGH IS A `Didn't sign` ROW, never a line
// on the head (ProfileEditSeal.md:81-83; AvatarSeal.md:73-77; Profile.md:127;
// SigningAfterClose.md:43-47). So at Close the change is written down at once
// as an in-flight entry (`DidntSignRows.markInFlight`, seam 650 point 1) — its
// write ids and what rebuilds their expectation once the prepare answered,
// else what a fresh signing needs — and when the signing ends the entry goes
// (taken; or expired, the feed's `Your profile change didn't land`,
// ProfileEditSeal.md:87) or becomes the row: `One picture didn't upload.` with
// no Retry where the picture was refused (AvatarSeal.md:77), the change with
// its Retry otherwise. A process that dies while it signs leaves the entry for
// the next start to ask after once (`DidntSignReopen`); nothing re-sends by
// itself. The refused picture's row leaves at the next profile change
// (DidntSign.md:39).
//
// ONE CHANGE AT A TIME: a profile is one record, and the seal's commit refuses a
// second press while one signs (ProfileEditSeal.md:33). A later signing takes
// the head's slot; an earlier one answering late says nothing on the head, but
// still settles its own entry.
//
// THE CHANGE IS THE CHANGING ACCOUNT'S (auth.md "Multi-account device
// custody"): the wait is bound to the account active at the press and stands
// only under that account's head, and its row is written under that account
// alone (SignOutConfirm.md:41). The act outlives the screen, so it also never
// prepares or signs for another account: it asks [StillPressing] before the
// prepare and before the signing; stopped there, a closed change is the owner's
// row.

package com.cogra.feature.profile

import com.cogra.domain.Outcome
import com.cogra.domain.ProfileView
import com.cogra.domain.di.ApplicationScope
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignMark
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.didntsign.InFlightDidntSign
import com.cogra.domain.didntsign.NewDidntSignRow
import com.cogra.domain.didntsign.ProfileChangeNotLanded
import com.cogra.domain.repo.ProfileRepository
import com.cogra.domain.store.TokenStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.CoroutineStart
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.IOException
import javax.inject.Inject
import javax.inject.Singleton

/** What one signing of a profile change came to (the failure pack's readings). */
enum class ProfileChangeOutcome {
    /** Every write taken: the profile shows the change. */
    Taken,

    /** No answer reached the seal — the fault line and Retry. */
    Offline,

    /**
     * `That didn't go through. Try again.` — a refusal the signer on this device
     * made itself, no server answer at all, which reads as an answered refusal
     * (copy-voice, *One rule for a refused or failed act*).
     */
    NotThrough,

    /** `You've reached the signing limit` — the write rule's refusal. */
    WriteRule,

    /** `This shouldn't have happened` — any other refusal. */
    Bug,

    /** CoGra reserves the display name: the edit's own field line, back on the form. */
    NameReserved,

    /** The signing key is not on this device: nothing was signed (ProfileEditSeal.md:61). */
    KeyAbsent,

    /**
     * The new picture never reached CoGra while the press waited on it: the
     * held press drops and nothing is signed (AvatarSeal.md:21).
     */
    UploadFailed,

    /**
     * The new picture was refused — by the server, or before it left — while
     * the press waited on it: nothing is signed, and asking again cannot change
     * the answer (AvatarSeal.md:17, :77).
     */
    PictureRefused,

    /**
     * Every write of the staged change was collected unlanded before its
     * signing was taken (ProfileEditSeal.md:85-87): after Close, the feed's
     * `Your profile change didn't land`, never a row.
     */
    Expired,

    /**
     * The active account is no longer the one that pressed: the act stopped
     * before it prepared or signed anything, and it ends silently — nothing
     * laid, nothing drawn under the other account's head (auth.md
     * "Multi-account device custody").
     */
    Foreign,
}

/**
 * What an act asks before it prepares and again before it signs: whether the
 * account that pressed is still the active one.
 */
fun interface StillPressing {
    suspend fun holds(): Boolean
}

/** What the profile's head reads under itself; null where nothing stands. */
sealed interface ProfileChangeLine {
    /** `Signing…`: a change closed on while it signs (Profile.md:117). */
    data object Signing : ProfileChangeLine
}

/** What a closed change's row names: the reader's own name and circle (DidntSign.md:7). */
data class ProfileChangeSeed(val name: String, val mark: DidntSignMark.Person)

/** The profile as it stands, as a closed change's row names it: its name, else its handle, and its circle. */
internal fun ProfileView.seed(): ProfileChangeSeed =
    ProfileChangeSeed(displayName.value ?: handle, DidntSignMark.Person(handle, avatar?.url))

/**
 * The reader's own profile, read now to name a closed change's row. A read
 * that does not answer names it with nothing: the row still stands, with its
 * kind and age (`Profile change · now`).
 */
internal suspend fun ProfileRepository.standingSeed(): ProfileChangeSeed =
    (myProfile() as? Outcome.Success)?.value?.seed() ?: ProfileChangeSeed("", DidntSignMark.Person("", null))

/**
 * What a signing tells the store as it goes, so a change closed on is written
 * down as it stands (seam 650 point 2).
 */
interface ProfileChangeProgress {
    /** What a fresh signing would need now: the row keeps it while nothing is staged. */
    suspend fun kept(kept: ProfileChangeKept)

    /**
     * The prepare answered: called BEFORE the first signature. From then on the
     * row's Retry asks this same signing again and never signs afresh.
     */
    suspend fun staged(writeIds: List<String>, kept: ProfileChangeKept)
}

@Singleton
class ProfileChanges @Inject constructor(
    private val tokens: TokenStore,
    @ApplicationScope private val scope: CoroutineScope,
    private val rows: DidntSignRows,
    private val notLanded: ProfileChangeNotLanded,
) {
    private class Held(val owner: String?, val line: ProfileChangeLine)

    /** An act signs only for [owner], the account that pressed. */
    private inner class Owner(val owner: String?) : StillPressing {
        override suspend fun holds(): Boolean = owner != null && tokens.current()?.accountId == owner
    }

    private val lock = Any()
    private var signings = 0L
    private var latest: Signing? = null
    private val held = MutableStateFlow<Held?>(null)
    private val _landed = MutableSharedFlow<Unit>(extraBufferCapacity = 1)

    /**
     * The line under the active account's head, or null. The wait is BOUND to
     * the account that pressed: hidden while another account is active, it
     * stands again under its own head until the change answers.
     */
    val line: Flow<ProfileChangeLine?> =
        combine(held, tokens.tokens.map { it?.accountId }) { now, account ->
            now?.takeIf { it.owner == account }?.line
        }

    /** One event per change taken after its seal closed: the profile's cue for the snackbar. */
    val landed: SharedFlow<Unit> = _landed.asSharedFlow()

    /**
     * Runs one signing of a profile change on the application scope and answers
     * what it came to. The caller may stop waiting — its seal closed — and the
     * signing goes on: its answer is then the head's and the row's. [act] is
     * handed the pressing account's guard, which it asks before it prepares and
     * before it signs, and the progress it reports as it goes; [seed] names the
     * row, read only if the seal is closed.
     */
    suspend fun sign(
        seed: suspend () -> ProfileChangeSeed,
        act: suspend (StillPressing, ProfileChangeProgress) -> ProfileChangeOutcome,
    ): ProfileChangeOutcome = start(tokens.current()?.accountId, seed, act).await()

    /**
     * The account active now: the one a Save's preparation is made for, so its
     * signing can refuse to run under any other.
     */
    suspend fun active(): String? = tokens.current()?.accountId

    private fun start(
        owner: String?,
        seed: suspend () -> ProfileChangeSeed,
        act: suspend (StillPressing, ProfileChangeProgress) -> ProfileChangeOutcome,
    ): Deferred<ProfileChangeOutcome> {
        val signing = Signing(owner, System.currentTimeMillis(), seed)
        val mine = synchronized(lock) {
            latest = signing
            held.value = Held(owner, ProfileChangeLine.Signing)
            ++signings
        }
        // The next profile change: the refused picture's row leaves (DidntSign.md:39).
        if (owner != null) scope.launch { dropRefusedPictureRows(owner) }
        // UNDISPATCHED (kotlinx.coroutines `CoroutineStart`): the act starts at the
        // press itself, so its owner check sees the account that pressed with no
        // dispatch between; it continues on the application scope from its first
        // suspension and outlives the seal.
        return scope.async(start = CoroutineStart.UNDISPATCHED) {
            val outcome = act(Owner(owner), signing.progress)
            settle(mine, signing, outcome)
            outcome
        }
    }

    private suspend fun settle(mine: Long, signing: Signing, outcome: ProfileChangeOutcome) {
        val owner = signing.owner
        val stillOwners = owner != null && tokens.current()?.accountId == owner
        val land = synchronized(lock) {
            // A later change was pressed meanwhile: the head's slot is that change's.
            if (mine != signings) return@synchronized false
            held.value = null
            // Taken after Close: the snackbar confirms only to the owner.
            signing.closed && outcome == ProfileChangeOutcome.Taken && stillOwners
        }
        if (land) _landed.tryEmit(Unit)
        // THE CLOSED CHANGE'S ENTRY, whichever change holds the head's slot now.
        signing.settle(outcome)
    }

    /**
     * The seal closed while its change signs: the head takes the wait, and the
     * change is written down at once, so neither a failure nor a process death
     * loses it.
     */
    fun close() {
        val signing = synchronized(lock) {
            latest?.takeIf { held.value?.line == ProfileChangeLine.Signing && !it.closed }
        } ?: return
        signing.closed = true
        scope.launch { signing.writeDown() }
    }

    private suspend fun dropRefusedPictureRows(account: String) {
        val refused = try {
            rows.rows(account).filter {
                it.kind == DidntSignKind.PROFILE_CHANGE && it.state == DidntSignState.PICTURE_REFUSED
            }
        } catch (_: IOException) {
            return
        }
        for (row in refused) rows.remove(account, row.id)
    }

    /** One signing of a change, and what is known of it for its row. */
    private inner class Signing(
        val owner: String?,
        val pressedAt: Long,
        private val seed: suspend () -> ProfileChangeSeed,
    ) {
        @Volatile var closed = false

        /** The entry's writes, one at a time, in the order they were asked for. */
        private val ops = Mutex()
        private var retry: DidntSignRetry = DidntSignRetry.None
        private var entry: InFlightDidntSign? = null
        private var written = false

        val progress = object : ProfileChangeProgress {
            override suspend fun kept(kept: ProfileChangeKept) =
                keep(if (kept.signable) DidntSignRetry.Unstaged(kept.content()) else DidntSignRetry.None)

            override suspend fun staged(writeIds: List<String>, kept: ProfileChangeKept) =
                keep(DidntSignRetry.Staged(writeIds, kept.content()))
        }

        private suspend fun keep(next: DidntSignRetry) = ops.withLock {
            // ONCE STAGED, ALWAYS ASKED AGAIN: nothing later turns the row back
            // into a fresh signing beside writes the server holds.
            if (retry is DidntSignRetry.Staged && next !is DidntSignRetry.Staged) return@withLock
            retry = next
            entry?.update(next)
        }

        /** Writes the closed change down at once, as far as it has come. */
        suspend fun writeDown() {
            ops.withLock { entryOrNull() }
        }

        private suspend fun entryOrNull(): InFlightDidntSign? {
            if (written) return entry
            written = true
            val account = owner ?: return null
            val named = seed()
            entry = try {
                rows.markInFlight(
                    account,
                    NewDidntSignRow(DidntSignKind.PROFILE_CHANGE, named.name, named.mark, pressedAt, retry),
                )
            } catch (_: IOException) {
                // The device's own store did not answer: nothing to write down into.
                null
            }
            return entry
        }

        /** Taken or expired, the entry goes; anything else, it becomes the change's row. */
        suspend fun settle(outcome: ProfileChangeOutcome) = ops.withLock {
            if (!closed) return@withLock
            val entry = entryOrNull() ?: return@withLock
            try {
                when (outcome) {
                    ProfileChangeOutcome.Taken -> entry.taken()
                    // The feed's card for the signing account, never a row (ProfileEditSeal.md:87).
                    ProfileChangeOutcome.Expired -> {
                        entry.taken()
                        owner?.let { notLanded.raise(it) }
                    }
                    ProfileChangeOutcome.PictureRefused ->
                        entry.failed(DidntSignState.PICTURE_REFUSED, DidntSignRetry.None)
                    else -> entry.failed(DidntSignState.FAILED, retry)
                }
            } catch (_: IOException) {
                // Left as an in-flight entry: the next start asks after it once.
            }
        }
    }
}
