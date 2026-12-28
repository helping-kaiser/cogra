// The device's at-rest secret stores, as interfaces — core:network
// implements them over an encrypted DataStore (Tink AEAD under a
// Keystore master key; android/CLAUDE.md "Auth / tokens"). The recovery
// code is NEVER stored — displayed once at ceremony time, held only by
// the user.

package com.cogra.domain.store

import com.cogra.crypto.PreSignedProposal
import com.cogra.domain.AuthTokens
import com.cogra.domain.stance.StanceInputMode
import kotlinx.coroutines.flow.Flow
import java.time.Instant

/**
 * What the token store knows about the device's session once it has
 * finished loading. The three answers are deliberately distinct: a read
 * that could not be COMPLETED is not a reader who is signed out, and
 * collapsing the two is how a possibly-authenticated request goes out
 * anonymous while a member is signed in.
 */
sealed interface SessionRead {
    /** A usable pair. */
    data class Present(val tokens: AuthTokens) : SessionRead

    /** Loaded, and there is no session: guest browsing, onboarding, login. */
    data object None : SessionRead

    /** A record is stored and the store could not open or decode it. */
    data object Unreadable : SessionRead
}

/**
 * Session tokens — one slot, one active session at a time. The refresh
 * token rotates on every use — [save] overwrites the stored pair each
 * refresh. The pair carries the account it authenticates
 * ([AuthTokens.accountId]); that is what scopes the [IdentityStore].
 */
interface TokenStore {
    /** The current pair; null when signed out. Drives auth-state navigation. */
    val tokens: Flow<AuthTokens?>

    suspend fun current(): AuthTokens?

    /**
     * The session as this store can answer it — suspending until the
     * store has finished loading, so "not loaded yet" is never reported
     * as "signed out", and separating a fault from an absence, which
     * [current] cannot. Every possibly-authenticated request resolves
     * through this.
     *
     * The default is the answer of a store that cannot fail to read —
     * the in-memory fakes; the encrypted store overrides it.
     */
    suspend fun read(): SessionRead =
        current()?.let(SessionRead::Present) ?: SessionRead.None

    suspend fun save(tokens: AuthTokens)

    /** Sign-out: forget both tokens. */
    suspend fun clear()
}

/** What the active account's key slot holds, and nothing of the key itself. */
enum class ActorSeedState {
    /** A key is stored and opens. */
    PRESENT,

    /** The slot is empty, or no account is active. */
    ABSENT,

    /** A key is stored and will not open. */
    UNREADABLE,
}

/**
 * The device-held actor identity and the onboarding state that must
 * survive process death: the actor seed (exportable — it goes into the
 * backup blob), the sealed backup blob awaiting a retried upload, and
 * the per-write handshake material the approve step verifies against
 * (the content nonce, the dependency nonce and the pre-signature — the
 * sealed act carries no nonce, so "the device verifies what it signs"
 * rests on this copy).
 *
 * Every value is bound to the account it belongs to, never to a
 * device-global slot (auth.md "Multi-account device custody"). The
 * interface stays account-implicit: every consumer acts for the
 * signed-in account, so the implementation resolves the active account
 * from the token store — an explicit account parameter would push
 * session plumbing into every use-case and fake for no caller that
 * needs it. With no active account, reads return null/empty and writes
 * are dropped.
 */
interface IdentityStore {
    suspend fun actorSeed(): ByteArray?

    /**
     * Whether [actorSeed] has a key to give, telling a stored key that will
     * not open from none stored, which its null cannot. Reads only: no record
     * is stored, moved or removed. A store that cannot be read at all throws.
     */
    suspend fun actorSeedState(): ActorSeedState

    suspend fun saveActorSeed(seed: ByteArray)

    /**
     * Empties the active account's key slot. Only for a key the account
     * never had: the ceremony's new key when the approval came first and
     * the slot was empty before (RecoveryCode.md:37, :47).
     */
    suspend fun clearActorSeed()

    /** A sealed blob whose upload has not succeeded yet. */
    suspend fun pendingBackupBlob(): ByteArray?

    suspend fun savePendingBackupBlob(blob: ByteArray)

    suspend fun clearPendingBackupBlob()

    /**
     * The pre-signed material of one staged write, keyed by its id, or
     * null when this device holds none it can approve under — material of
     * an earlier handshake shape reads as none and is deleted.
     */
    suspend fun handshake(stagedWriteId: String): PreSignedProposal?

    suspend fun saveHandshake(stagedWriteId: String, pre: PreSignedProposal)

    suspend fun clearHandshake(stagedWriteId: String)

    /**
     * Every staged-write id with persisted material — the resume set.
     * Material of an earlier handshake shape is deleted, never listed.
     */
    suspend fun handshakeIds(): Set<String>

    /**
     * The digest a carried write was verified to at its prepare, or null when
     * this device holds none (signing/Carried.kt). Part of the account's
     * slot, so it follows the draft's fate through a lock or a purge.
     */
    suspend fun carriedExpectation(stagedWriteId: String): ByteArray?

    suspend fun saveCarriedExpectation(stagedWriteId: String, digest: ByteArray)

    suspend fun clearCarriedExpectation(stagedWriteId: String)

    /**
     * Device-local UX state: whether the tap that teaches the held
     * gesture has been spent. Set when the coach mark opens, so a
     * restart cannot swallow a second priced tap in silence
     * (design.md §8.7). Account-scoped like the rest of this store: the
     * lesson belongs to the person, not to the hardware.
     */
    suspend fun stancePadTaught(): Boolean

    suspend fun markStancePadTaught()

    /**
     * The applicant's waiting card was put away with `Got it` on this device
     * (ApplicantWaiting.md:15: "it stays away on this device"). Account-scoped
     * and device-local, like the lesson above; the closed and landing cards
     * stand whatever it says (:17, :19).
     */
    suspend fun applicationCardPutAway(): Boolean

    suspend fun putApplicationCardAway()

    /**
     * The security notice waiting for `Got it` (FeedSecurityNotice.md: it
     * "stands until Got it is pressed … across an app restart"): the
     * detection time the sign-in carried, kept on this device in its
     * account's own slot — hidden under another account, never erased by a
     * switch (auth.md "Multi-account device custody"), and purged with the
     * slot by a forgetting sign-out. Follows the active account.
     */
    val securityNotice: Flow<Instant?>

    /**
     * Keeps [detectedAt] for [account], the account the sign-in belongs to —
     * named outright because the notice is kept before that account's tokens
     * are saved and it becomes the active one.
     */
    suspend fun keepSecurityNotice(account: String, detectedAt: Instant)

    /** `Got it`: the active account's notice goes for good. */
    suspend fun dropSecurityNotice()

    /**
     * The dead lock's notice waiting for `Got it` (FeedLockLost.md:5: it
     * stands "after leaving the feed and coming back and across an app
     * restart"), kept as the security notice is: in its account's own slot,
     * hidden under another account, following the active one.
     */
    val lockLostNotice: Flow<Boolean>

    /** Keeps the dead lock's notice for [account], before its tokens are saved. */
    suspend fun keepLockLostNotice(account: String)

    /** `Got it`: the active account's dead-lock notice goes for good. */
    suspend fun dropLockLostNotice()

    /**
     * Whether this device was told that the active account can never sign
     * again: its only key went with a dead lock here (FeedLockLost.md:41,
     * YourKeyAbsent.md:31). In the account's own slot, as the notices are.
     */
    val keyGone: Flow<Boolean>

    /** Keeps that one fact for the active account, and nothing of the key. */
    suspend fun keepKeyGone()

    /**
     * Which surface the stance control offers, everywhere (design.md
     * §8.6). A rendering preference with nothing private in it, kept
     * here because this is the device's preference store; a Flow because
     * changing it in Settings has to reach controls already composed on
     * another destination.
     */
    val stanceInputMode: Flow<StanceInputMode>

    suspend fun setStanceInputMode(mode: StanceInputMode)

    /**
     * The "don't remember me" opt-in (auth.md "Sign-out"): whether the
     * active account's material is purged when its session ends.
     */
    suspend fun forgetOnSignOut(): Boolean

    suspend fun setForgetOnSignOut(value: Boolean)

    /**
     * Whether the active account's key is positively known to be backed up
     * on the server — set when an upload succeeds or the key was restored
     * from its backup, cleared when a fresh key is minted. No custody
     * decision reads it: a session ended elsewhere locks or keeps the key
     * whatever it says, and the person's own sign-out asks the server.
     */
    suspend fun setKeyBacked(value: Boolean)

    /**
     * Whether the active account's key reads as backed up on this device
     * (RecoveryCode.md:55: only once this device saw the code typed back and
     * the upload land, or the key was restored from its backup).
     */
    suspend fun keyBacked(): Boolean

    /**
     * The explicit sign-out's purge (Settings.md "Sign out" with the
     * don't-remember switch on): the account's whole custody set — its
     * slot, its compose draft and its seen record (ids and sync watermark;
     * the server's view log is untouched) — in ONE atomic edit, so a
     * process death can never leave a half-cleared account behind. A
     * session ended elsewhere never purges this way: it locks
     * ([LockCustodyStore]), and drops the seen record beside the lock.
     */
    suspend fun purgeCustodySet()
}

/** The theme a reader picked on THIS device (Settings.md "Theme"). */
enum class ThemeChoice {
    LIGHT,
    DARK,

    /** Follows the device's own light-or-dark setting. */
    AUTO,
}

/**
 * Choices that belong to the device, never to the account (Settings.md
 * "Theme"; backlog item 53's ruling on exact values): they survive a
 * sign-out and another account's sign-in alike, and they never reach the
 * server. Flows, because a change has to repaint surfaces already
 * composed.
 */
interface DevicePreferences {
    /** [ThemeChoice.AUTO] until the reader picks one. */
    val theme: Flow<ThemeChoice>

    suspend fun setTheme(choice: ThemeChoice)

    /** Off until the reader turns it on: glyph-first is the product's default. */
    val showExactValues: Flow<Boolean>

    suspend fun setShowExactValues(value: Boolean)
}

/**
 * Everything CoGra keeps on this device (Settings.md "Clearing data";
 * EraseConfirm.md:21): every account's key and custody material, the drafts
 * and their sealed copies, the choices kept on this device, the session's
 * tokens, and the seen list's copy with its sync watermark — one value under
 * `seen_record:<account>`, so the two go together and the next sign-in
 * re-seeds the record from the server's view log.
 */
interface DeviceData {
    /**
     * Erases all of it in ONE atomic edit, so a process death can never
     * leave a half-erased device. It touches no wire.
     */
    suspend fun eraseEverything()
}

/**
 * Visibility of secure-store data loss — the store-side echo of "never
 * erase silently". Marked when the store file was replaced after
 * corruption or a stored value could not be opened or decoded; the app
 * shell surfaces the mark once, and it persists until acknowledged.
 */
interface StorageHealth {
    /** Whether an unacknowledged storage-loss mark exists. */
    val storageLost: Flow<Boolean>

    suspend fun acknowledge()
}
