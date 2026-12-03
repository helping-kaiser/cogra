// The on-device key ceremony (auth.md "Application" step 3), now a
// logged-in step: the device mints the actor key and address, sends
// only the public halves through `attachActorKey` — approval funds an
// admission burn to the applicant's own address, so the address must exist before
// approval — and the backup offer rides the same step. Nothing is kept,
// attached or uploaded until the code is typed back and `I've written it
// down` is pressed (RecoveryCode.md:33, :35); a failed upload after that
// press parks the blob for a retried flush.

package com.cogra.domain.identity

import com.cogra.crypto.ActorKey
import com.cogra.crypto.KeyBackupException
import com.cogra.crypto.RecoveryCode
import com.cogra.crypto.RecoveryCodeLengthException
import com.cogra.crypto.openKeyBackup
import com.cogra.crypto.sealKeyBackup
import com.cogra.crypto.signUpload
import com.cogra.domain.AccountState
import com.cogra.domain.ApplicationStatus
import com.cogra.domain.Outcome
import com.cogra.domain.flatMap
import com.cogra.domain.map
import com.cogra.domain.repo.AccountRepository
import com.cogra.domain.repo.OnboardingRepository
import com.cogra.domain.repo.SessionRepository
import com.cogra.domain.report.ReportWords
import com.cogra.domain.search.ExploreDeviceStore
import com.cogra.domain.store.DeviceData
import com.cogra.domain.store.IdentityStore
import com.cogra.domain.store.LockCustodyStore
import com.cogra.domain.store.TokenStore
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.util.Base64
import javax.inject.Inject

/**
 * One backup upload at a time in this process: the status poll's flush of
 * a parked blob and a Settings upload never interleave, so an older blob
 * can never land over a newer one.
 */
private val backupUploads = Mutex()

/**
 * A recovery code made on this device and not yet typed back: the key it
 * seals, the sealed blob, and the code's display form. It lives in memory
 * only — nothing of it is stored or sent before `I've written it down`
 * (RecoveryCode.md:7, :47, :49), so an app killed while the code shows
 * leaves the account exactly as it stood.
 */
class UnconfirmedBackup internal constructor(
    internal val seed: ByteArray,
    internal val blob: ByteArray,
    val code: String,
    /** The slot's key before the ceremony, put back if the ceremony must end unmade. */
    internal val before: ByteArray? = null,
) {
    /** Never prints the code, the seed or the blob. */
    override fun toString(): String = "UnconfirmedBackup"
}

/**
 * The signed upload both backup surfaces share (auth.md "Key
 * recovery"): take the server's challenge, prove possession of the
 * actor key over these exact bytes, upload. A session alone must not be
 * able to overwrite the blob.
 */
private suspend fun AccountRepository.uploadSigned(
    seed: ByteArray,
    blob: ByteArray,
): Outcome<Unit> = keyBackupChallenge().flatMap { challenge ->
    uploadKeyBackup(blob, challenge, signUpload(ActorKey.fromSeed(seed), challenge, blob))
}

/** How the ceremony's confirming press ended (RecoveryCode.md:33, :37, :39). */
enum class CeremonyBackup {
    /** Kept, attached and uploaded: the backup is on the server. */
    BACKED_UP,

    /** No answer reached the device; the code stays and the same press continues (RecoveryCode.md:39). */
    NOT_SENT,

    /** The server answered with a refusal; the code stays and the same press continues (RecoveryCode.md:41). */
    NOT_THROUGH,

    /** The application was approved meanwhile: the ceremony ends, nothing attached or uploaded. */
    APPROVED_MEANWHILE,
}

/** The public outputs of the ceremony — what `attachActorKey` carries. */
data class ActorPublicIdentity(val publicKeyBase64: String, val realizationAddress: String)

/** A seed's public key in the form the account's attached key is read in (base64). */
private fun publicKeyOf(seed: ByteArray): String =
    Base64.getEncoder().encodeToString(ActorKey.fromSeed(seed).publicKeyBytes())

/**
 * Whether this account's slot holds the key the account runs on: a key is
 * held AND (none is attached yet OR it IS the attached one), the same
 * reading as the applicant poll's. A slot key the account does not have
 * reads as the key elsewhere (auth.md "Multi-account device custody").
 */
suspend fun IdentityStore.holdsAccountKey(attachedPubkey: String?): Boolean {
    val seed = actorSeed() ?: return false
    return attachedPubkey == null || attachedPubkey == publicKeyOf(seed)
}

class KeyCeremony @Inject constructor(
    private val identity: IdentityStore,
    private val onboarding: OnboardingRepository,
    private val account: AccountRepository,
) {

    /**
     * Generates and stores a fresh actor key, returning its public
     * outputs. Pre-approval only: overwrites any earlier unbound key —
     * the attached key is replaceable until approval binds the address.
     */
    suspend fun createActorKey(): ActorPublicIdentity {
        val key = ActorKey.generate()
        identity.saveActorSeed(key.seed())
        // A fresh key has no backup until one uploads (the device lock reads
        // this flag as "backup positively known", sign-out-custody §3.2).
        identity.setKeyBacked(false)
        // A blob parked under the superseded key would never upload:
        // its proof verifies against the key the account now has.
        identity.clearPendingBackupBlob()
        return ActorPublicIdentity(
            publicKeyBase64 = Base64.getEncoder().encodeToString(key.publicKeyBytes()),
            realizationAddress = key.address(),
        )
    }

    /** The stored key's public outputs; null when no key exists. */
    suspend fun publicIdentity(): ActorPublicIdentity? = identity.actorSeed()?.let { seed ->
        val key = ActorKey.fromSeed(seed)
        ActorPublicIdentity(
            publicKeyBase64 = Base64.getEncoder().encodeToString(key.publicKeyBytes()),
            realizationAddress = key.address(),
        )
    }

    /**
     * The ceremony's server half: attaches the stored key's public
     * outputs to the viewer's account (the one approvability proof the
     * server cannot see otherwise).
     */
    suspend fun attachActorKey(): Outcome<Unit> {
        val public = checkNotNull(publicIdentity()) { "the ceremony creates the key first" }
        return onboarding.attachActorKey(public.publicKeyBase64, public.realizationAddress)
    }

    /**
     * The backup offer, accepted: a fresh key sealed under a fresh code,
     * in memory only (KeyCeremony.md "no key exists until the typed-back
     * code confirms"). Declining the offer is simply not calling this.
     */
    suspend fun mintWithCode(): UnconfirmedBackup {
        val key = ActorKey.generate()
        val code = RecoveryCode.generate()
        return UnconfirmedBackup(key.seed(), sealKeyBackup(key.seed(), code), code.display(), identity.actorSeed())
    }

    /**
     * `I've written it down`, the code typed back (RecoveryCode.md:33): the
     * key is kept, attached and its sealed backup uploaded, in that order,
     * so a death after any step leaves only what the poll repairs — a kept
     * key is re-attached, a parked blob of this typed-back code flushed.
     * The blob is parked only once the key is attached: a blob under a key
     * the account refused could otherwise be signed by a later restored
     * key.
     */
    suspend fun confirmBackup(backup: UnconfirmedBackup): CeremonyBackup {
        if (identity.actorSeed()?.contentEquals(backup.seed) != true) {
            identity.clearPendingBackupBlob()
            identity.setKeyBacked(false)
            identity.saveActorSeed(backup.seed)
        }
        val attached = attachActorKey()
        if (attached !is Outcome.Success) {
            val status = (onboarding.applicationStatus() as? Outcome.Success)?.value
            when {
                // An attach that landed with its answer lost: the account runs
                // on this key now, whatever came after, so it stays and its
                // backup goes up.
                status?.actorPubkey == publicKeyOf(backup.seed) -> Unit
                status != null && status.approved() -> {
                    rollBack(backup)
                    return CeremonyBackup.APPROVED_MEANWHILE
                }
                // An unread status is not proof: the same press again stays the answer.
                else -> return attached.asCeremonyBackup()
            }
        }
        identity.savePendingBackupBlob(backup.blob)
        return flushPending().asCeremonyBackup()
    }

    /**
     * The new key was never attached and goes (RecoveryCode.md:37, :47): the
     * slot holds the key that stood before the ceremony, or nothing when
     * there was none. A slot that no longer holds the new key is left alone.
     */
    private suspend fun rollBack(backup: UnconfirmedBackup) {
        if (identity.actorSeed()?.contentEquals(backup.seed) != true) return
        val before = backup.before
        if (before != null) identity.saveActorSeed(before) else identity.clearActorSeed()
    }

    private fun Outcome<Unit>.asCeremonyBackup(): CeremonyBackup = when (this) {
        is Outcome.Success -> CeremonyBackup.BACKED_UP
        is Outcome.Refused -> CeremonyBackup.NOT_THROUGH
        is Outcome.Failed -> CeremonyBackup.NOT_SENT
    }

    /**
     * Whether a refused attach was the approval's doing: the server answers
     * that refusal as a bare FORBIDDEN, which reads as a failed call here, so
     * the status says which it was.
     */
    private fun ApplicationStatus.approved(): Boolean =
        accountState == AccountState.MEMBER || application?.approvedAt != null

    /**
     * Uploads the parked blob — at the ceremony's confirming press, and
     * retried from the status poll while it stays parked. Only a typed-back
     * code's blob is ever parked ([confirmBackup]). Failure keeps the blob;
     * true when nothing is pending.
     */
    suspend fun uploadPendingBackup(): Boolean = flushPending() is Outcome.Success

    /**
     * The parked blob's upload, its outcome kept; Success when nothing is
     * pending. Each call takes a fresh challenge and signs over it, which is
     * the retry RecoveryCode.md:43 and :45 ask after CHALLENGE_EXPIRED and
     * SIGNATURE_INVALID.
     */
    private suspend fun flushPending(): Outcome<Unit> = backupUploads.withLock {
        val blob = identity.pendingBackupBlob() ?: return@withLock Outcome.Success(Unit)
        val seed = identity.actorSeed()
            ?: return@withLock Outcome.Failed(IllegalStateException("no actor key on this device"))
        account.uploadSigned(seed, blob).also {
            if (it is Outcome.Success) {
                identity.clearPendingBackupBlob()
                identity.setKeyBacked(true)
            }
        }
    }
}

/**
 * The backup settings surface, post-landing: enable late or replace the
 * code — a new code re-encrypts and re-uploads; recovery serves the
 * newest blob (auth.md "Key recovery").
 */
class BackupManager @Inject constructor(
    private val identity: IdentityStore,
    private val account: AccountRepository,
) {
    /**
     * A new code for this device's key, sealed in memory and sent nowhere:
     * the old code keeps working until the new one is confirmed
     * (RecoveryCode.md:49, SettingsBackup.md:35).
     */
    suspend fun makeCode(): Outcome<UnconfirmedBackup> {
        val seed = identity.actorSeed()
            ?: return Outcome.Failed(IllegalStateException("no actor key on this device"))
        val code = RecoveryCode.generate()
        return Outcome.Success(UnconfirmedBackup(seed, sealKeyBackup(seed, code), code.display()))
    }

    /**
     * `I've written it down`, the new code typed back (RecoveryCode.md:35,
     * SettingsBackup.md:33): the new backup uploads, and only its landing
     * marks the key backed. A ceremony blob still parked goes with the
     * landing — the poll would otherwise lay the older code over this one.
     */
    suspend fun upload(backup: UnconfirmedBackup): Outcome<Unit> = backupUploads.withLock {
        account.uploadSigned(backup.seed, backup.blob).map {
            identity.clearPendingBackupBlob()
            identity.setKeyBacked(true)
        }
    }
}

/** How a restore attempt ended. */
sealed interface RestoreResult {
    /** The seed is on this device; the actor is restored. */
    data object Restored : RestoreResult

    /** The account has no uploaded backup. */
    data object NoBackup : RestoreResult

    /** The blob would not open — mistyped code (or a tampered blob). */
    data object WrongCode : RestoreResult

    /** The input is not a recovery code's length — characters missing. */
    data class MalformedCode(val reason: String) : RestoreResult

    data class Failed(val cause: Exception) : RestoreResult
}

/**
 * Key recovery / second-device mobility — one mechanism (auth.md "Key
 * recovery"): login gives the session, the code opens the blob.
 */
class ActorRestorer @Inject constructor(
    private val identity: IdentityStore,
    private val account: AccountRepository,
    private val tokens: TokenStore,
    private val deviceLock: DeviceLock,
) {
    /**
     * [forgetOnSignOut] is the restore form's "don't remember me"
     * opt-in (auth.md "Sign-out"). Checked, it flags the account;
     * unchecked, it leaves the login-time choice standing — restore is
     * an extra chance to opt out, not a silent revocation.
     */
    suspend fun restore(codeInput: String, forgetOnSignOut: Boolean): RestoreResult {
        val code = try {
            RecoveryCode.fromInput(codeInput)
        } catch (e: RecoveryCodeLengthException) {
            return RestoreResult.MalformedCode(e.message ?: "invalid recovery code")
        } catch (e: KeyBackupException) {
            // A full-length code that will not decode is a wrong code,
            // which is what the GCM tag would have said anyway.
            return RestoreResult.WrongCode
        }
        val blob = when (val read = account.keyBackup()) {
            is Outcome.Success -> read.value ?: return RestoreResult.NoBackup
            is Outcome.Refused -> return RestoreResult.Failed(
                IllegalStateException("keyBackup refused: ${read.errors}"),
            )
            is Outcome.Failed -> return RestoreResult.Failed(read.cause)
        }
        val seed = try {
            openKeyBackup(blob, code)
        } catch (e: KeyBackupException) {
            return RestoreResult.WrongCode
        }
        identity.saveActorSeed(seed)
        // Restored from the backup: the backup is positively known.
        identity.setKeyBacked(true)
        if (forgetOnSignOut) {
            identity.setForgetOnSignOut(true)
            // The opt-in's lock (sign-out-custody §3.4). Best effort here —
            // the restore is already signed in, and a lock that did not
            // arrive is retried at the next start.
            tokens.current()?.accountId?.let { deviceLock.ensureHeld(it) }
        }
        return RestoreResult.Restored
    }
}

/**
 * The local half of a session ended from ELSEWHERE — the refresh
 * machinery's token clear (`REFRESH_TOKEN_INVALID`: sign out everywhere
 * else, a password changed or reset, a reused token caught). It never
 * asks, and it never purges an only copy (sign-out-custody §3.2, §3.6;
 * SignOutConfirm.md:23):
 * - a remembered account: the tokens go, nothing else;
 * - a "don't remember" account holding its device lock: the custody set
 *   is LOCKED — the key, the draft and its sealed copies, unusable until
 *   this account signs in here again, online, with its current password
 *   (a backed key is purged instead, as it survives in its backup);
 * - a "don't remember" account that never obtained its lock (PR-61's
 *   residual): the material is KEPT, refused by the app until the next
 *   sign-in — NEVER destroyed. A backed key is still purged.
 * Either "don't remember" branch also drops the account's seen record: a
 * cache of the server's view log, never part of the lock set (PR-69).
 *
 * The account is read before anything clears, because every step names it.
 */
class EndLocalSession @Inject constructor(
    private val custody: LockCustodyStore,
    private val tokens: TokenStore,
) {
    suspend fun end(): LocalSessionEnd {
        val account = tokens.current()?.accountId
        if (account == null || !custody.forgetOnSignOut(account)) {
            tokens.clear()
            return LocalSessionEnd.KEPT
        }
        val end = if (custody.heldLock(account) != null) {
            lockHeld(custody, tokens, account)
            LocalSessionEnd.LOCKED
        } else {
            tokens.clear()
            custody.purgeBackedKeyMaterial(account)
            LocalSessionEnd.REFUSED
        }
        // The seen record is never locked: a forget-on end drops it either
        // way, as the explicit don't-remember sign-out does (PR-69).
        custody.forgetSeenRecord(account)
        return end
    }
}

/**
 * The explicit sign-out (Settings.md "Sign out"): revoke the current
 * session server-side (best effort — a dead network must not trap the
 * reader signed in), then end it locally. The actor key stays in its
 * account's slot — signing out is not losing the actor — unless the
 * account opted into "don't remember me", which clears the account's
 * whole custody set: the key, the draft and every other piece of its
 * slot, in one edit.
 *
 * Whether a forgetting sign-out may run without asking first — the only
 * copy of an unbacked key — is the caller's question (SignOutConfirm);
 * by the time this runs, the reader has answered it.
 */
class SignOut @Inject constructor(
    private val sessions: SessionRepository,
    private val identity: IdentityStore,
    private val tokens: TokenStore,
    private val device: DeviceData,
    private val deviceLock: DeviceLock,
    private val explore: ExploreDeviceStore,
    private val reportWords: ReportWords,
) {
    suspend fun signOut() {
        val forget = identity.forgetOnSignOut()
        val account = tokens.current()?.accountId
        // The leaving account's recent searches go with its session
        // (Explore.md:31): a shared device never shows the next reader what
        // the last one looked for.
        account?.let { explore.forgetRecents(it) }
        // The opt-in's lock ends with the slot it guarded (sign-out-custody
        // §3.3): its server half discarded while a session still names it.
        if (forget) discardLock()
        sessions.revokeSession(null)
        if (forget) {
            identity.purgeCustodySet()
            // The report's kept words go as the draft goes (seam 504 D2); a
            // remembered sign-out keeps them, hidden until the account is back.
            account?.let { reportWords.forget(it) }
        }
        tokens.clear()
    }

    private suspend fun discardLock() {
        tokens.current()?.accountId?.let { deviceLock.discard(it) }
    }

    /**
     * Erase everything from this app (EraseConfirm.md:21), the answer the
     * dialog asked for: the session is revoked first — best effort, while a
     * token still names it — then everything on this device goes in one
     * edit ([DeviceData]), every account's custody set, the device's
     * choices and the seen record with its watermark among it, so the shell
     * lands on sign-in with nothing remembered. It touches no other wire.
     */
    suspend fun eraseEverything() {
        // The erase gains one step (sign-out-custody §3.5 ERASE): the lock's
        // server half goes first, while a session still exists to name it.
        discardLock()
        sessions.revokeSession(null)
        // The report's kept words live in memory, beside the store: every
        // account's go with the rest, before the edit that could fail.
        reportWords.forgetAll()
        device.eraseEverything()
        // Already gone with the rest; said again so a wipe that failed
        // still ends the session.
        tokens.clear()
    }
}
