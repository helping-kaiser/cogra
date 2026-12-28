// The session-authorized write orchestration: intent check → pre-sign →
// submit → (await seal) → verify → approve → observe (architecture.md "The
// write path"). A batch is checked against the gesture its user ordered
// before its first pre-signature (Intent.kt).
// Handshake material — both nonces and the pre-signature — persists in
// the IdentityStore between the two signatures so the flow survives
// process death; the server never returns a nonce, so the approve step
// recomputes from what this device holds. `resume` picks up every
// persisted handshake wherever it stopped.

package com.cogra.domain.signing

import com.cogra.crypto.ActorKey
import com.cogra.crypto.Family
import com.cogra.crypto.HandshakeException
import com.cogra.crypto.PreSignedProposal
import com.cogra.crypto.WireException
import com.cogra.crypto.decodeProposal
import com.cogra.domain.CograLog
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.StagedWriteView
import com.cogra.domain.UserError
import com.cogra.domain.WriteState
import com.cogra.domain.faultClasses
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.store.IdentityStore
import kotlinx.coroutines.delay
import java.util.concurrent.ConcurrentHashMap
import javax.inject.Inject
import javax.inject.Singleton

/** Where one write's handshake ended up after a signing pass. */
sealed interface WriteResult {
    val stagedWriteId: String

    /** Approved and relaying (or already landed) — the device's part is done. */
    data class Done(override val stagedWriteId: String, val state: WriteState) : WriteResult

    /**
     * Carried with the application: checked against its form, its verified
     * digest kept in custody (Carried.kt). Nothing is signed or spent now —
     * it signs at the landing.
     */
    data class Carried(override val stagedWriteId: String) : WriteResult

    /** Sealing hadn't returned within the polling budget; `resume` continues it. */
    data class AwaitingSeal(override val stagedWriteId: String) : WriteResult

    /**
     * The API refused. Material is cleared only when every code is
     * terminal; a backoff/fault refusal keeps it and `resume` retries.
     */
    data class Refused(override val stagedWriteId: String, val errors: List<UserError>) : WriteResult

    /** The device refused to sign — the sealed act failed verification. */
    data class RejectedByDevice(override val stagedWriteId: String, val reason: String) : WriteResult

    /**
     * Transport failed mid-handshake; material is kept and `resume` retries.
     *
     * [approvalNeverLeft] is true only when this device knows that no attempt
     * at this write ever started handing its approval to the server, so
     * nothing of it can land yet. False means the approval may have left:
     * whenever the signer cannot know, it stays false. It says nothing about
     * why the write failed ([cause] does; a server that answered with a fault
     * is a `Failed` too), and a later `resume` may still approve the write.
     */
    data class Failed(
        override val stagedWriteId: String,
        val cause: Exception,
        val approvalNeverLeft: Boolean = false,
    ) : WriteResult

    companion object {
        /**
         * Whether a signing pass signed: every write Done, and at least one
         * write. An empty pass signed nothing — a resume over cleared
         * material returns none — so it is never a success.
         */
        fun allDone(results: List<WriteResult>): Boolean =
            results.isNotEmpty() && results.all { it is WriteResult.Done }
    }
}

/** Thrown when signing is requested with no actor key on the device. */
class NoActorKeyException : Exception("no actor key on this device")

/** Why [WriteSigner.signAgain] signed nothing for a write that did read: another id of its batch did not. */
class NotReadWholeException : Exception("the batch was not read whole; nothing signed")

/**
 * Refusal codes that end a handshake for good — the material is spent.
 * Anything else (RATE_LIMITED backoff, INTERNAL fault, UNAUTHENTICATED,
 * a code this build does not know) keeps the material for `resume`.
 */
internal val TERMINAL_REFUSALS = setOf(
    ErrorCode.SIGNATURE_INVALID,
    ErrorCode.STAGED_WRITE_EXPIRED,
    ErrorCode.NOT_FOUND,
    ErrorCode.BAD_INPUT,
    ErrorCode.FORBIDDEN,
    ErrorCode.WRITE_RULE_FAILED,
)

// One class per signing seam: the batch, the landing and the resume legs share
// the handshake steps and the custody they keep, and splitting them would
// split the one place every write crosses.
// One instance for the whole app: what a pass knows of an approval
// ([approvalStarted]) must hold for every surface that signs.
@Suppress("TooManyFunctions")
@Singleton
class WriteSigner @Inject constructor(
    private val writes: WriteRepository,
    private val identity: IdentityStore,
    /** The landing's precondition (PR-89(iii)); ready until one is wired. */
    private val carriedGate: CarriedLandingGate = CarriedLandingGate.AlwaysReady,
) {
    /** Seal-await polling budget: the stand-in seals synchronously, so a
     *  short bounded poll only covers the asynchronous contract. */
    internal val sealPollAttempts = 5
    internal val sealPollDelayMs = 1_000L

    /**
     * What this process knows of each write's approval, by staged-write id:
     * false once the write was pre-signed here for the first time, true from
     * the moment its approval call starts, and never back to false. A write
     * with no entry carries material an earlier process stored, whose approval
     * this one cannot know. Shared by every pass, because two may run over one
     * write at once ([resume] beside a surface still signing).
     */
    private val approvalStarted = ConcurrentHashMap<String, Boolean>()

    /** A write that failed, and whether this process knows its approval never left. */
    private fun failed(id: String, cause: Exception): WriteResult =
        WriteResult.Failed(id, cause, approvalNeverLeft = approvalStarted[id] == false)

    /**
     * Runs the two-signature handshake for every prepared write. Each
     * write is its own priced act — one result per write (api-spec.md
     * "The write flow").
     *
     * THE BATCH IS CHECKED WHOLE BEFORE ANYTHING IS SIGNED. [expected] is
     * the gesture rebuilt from its form state (Intent.kt); one write that
     * disagrees refuses every write of the batch before the first
     * pre-signature — writes are independent priced acts, so a refusal
     * midway would leave half a gesture standing. There is no overload
     * without an expectation.
     *
     * A CARRIED write in the batch — an applicant's once-each post, Opinion
     * or Affinity — is checked with the rest and then not signed: its
     * verified digest is kept for the landing (Carried.kt) and it answers
     * [WriteResult.Carried].
     */
    suspend fun sign(prepared: List<PreparedWriteView>, expected: Expectation): List<WriteResult> {
        // A family this build does not know is no verdict on the batch: the
        // whole of it waits for an updated build, as one write always has.
        if (prepared.any { it.family == Family.UNKNOWN }) {
            return prepared.map { write -> unsupported(write.id, "record family") }
        }
        val key = actorKey()
        val refusal = intentRefusal(key.address(), prepared.map { it.canonicalProposal }, expected)
        if (refusal != null) return prepared.map { write -> rejected(write.id, write.family, refusal) }
        return prepared.map { write ->
            if (write.carried) keepCarried(write.id, write.family, write.canonicalProposal) else signOne(key, write)
        }
    }

    /**
     * Asks ONE earlier signing again: the batch a surface already prepared,
     * by its staged-write ids, against the same expectation — a Retry's "the
     * same signing is asked again … AND NEVER anything else is signed"
     * (SealSigning.md:31, SigningAfterClose.md:27). Nothing is prepared. web's
     * twin is `write-signer.ts` `signAgain`.
     *
     * Every id is read back first, and the batch is then checked exactly as
     * [sign] checks it — the whole-batch intent check before anything is
     * signed — and each write signs from the state it is in now, with the
     * material this device stored for it ([signChecked], the step [signStaged]
     * and the landing use): an approved write answers Done, a pre-committed one
     * is approved from its stored nonces, an unsubmitted one re-sends them, and
     * one that never reached its pre-signature is pre-signed for the first time.
     *
     * A batch not read whole is not signed: an id that did not answer keeps its
     * result (Failed or a read refusal, material kept), one that is gone answers
     * NOT_FOUND (material spent), and every other id answers Failed with nothing
     * decided.
     */
    suspend fun signAgain(ids: List<String>, expected: Expectation): List<WriteResult> {
        val reads = ids.map { id -> current(id) }
        if (reads.any { it is Current.Ended }) {
            return reads.mapIndexed { i, read ->
                when (read) {
                    is Current.Ended -> read.result
                    is Current.Served -> failed(ids[i], NotReadWholeException())
                }
            }
        }
        val batch = reads.map { (it as Current.Served).staged }
        if (batch.isEmpty()) return emptyList()
        if (batch.any { it.family == Family.UNKNOWN }) {
            return batch.map { staged -> unsupported(staged.id, "record family") }
        }
        val key = actorKey()
        val refusal = intentRefusal(key.address(), batch.map { it.canonicalProposal }, expected)
        if (refusal != null) return batch.map { staged -> rejected(staged.id, staged.family, refusal) }
        return batch.map { staged ->
            if (staged.state == WriteState.CARRIED) {
                keepCarried(staged.id, staged.family, staged.canonicalProposal)
            } else {
                signChecked(key, staged)
            }
        }
    }

    /**
     * Signs the batch carried with this account's application, released by
     * the landing (PR-88). No form is held at the landing, so each write is
     * checked against what was verified at its prepare (Carried.kt): a write
     * this device holds an expectation for signs only if the served proposal
     * digests to it, its dependencies aside — the landing appends the ruled
     * completion, `[admission Registration, winning vouch]`. A write it
     * holds none for is a mismatch (no family is exempt), and one mismatch
     * refuses the whole batch before its first pre-signature.
     * Then the [CarriedLandingGate] is asked; a batch it holds back is not
     * signed and nothing of it is spent.
     */
    suspend fun signCarriedAtLanding(batch: List<StagedWriteView>): List<WriteResult> {
        if (batch.isEmpty()) return emptyList()
        if (batch.any { it.family == Family.UNKNOWN }) {
            return batch.map { staged -> unsupported(staged.id, "record family") }
        }
        val key = actorKey()
        // The expectations are NOT cleared by a refusal: the write stays
        // released server-side and is checked against them again on the next
        // poll.
        val refusal = carriedRefusal(key.address(), batch)
        if (refusal != null) return batch.map { staged -> rejected(staged.id, staged.family, refusal) }
        val readiness = carriedGate.readiness(batch)
        if (readiness is CarriedLandingReadiness.NotReady) {
            return batch.map { staged ->
                failed(staged.id, CarriedLandingNotReadyException(readiness.reason))
            }
        }
        return batch.map { staged ->
            signChecked(key, staged).also { result ->
                if (expectationSpent(result)) identity.clearCarriedExpectation(staged.id)
            }
        }
    }

    /**
     * The carried branch at the prepare (PR-88 (a)): the write passed the
     * batch's intent check against its form, so what was verified is kept —
     * its digest, dependencies excluded — for the landing to sign against.
     * Nothing is pre-signed.
     */
    private suspend fun keepCarried(id: String, family: Family, canonicalProposal: ByteArray): WriteResult {
        val proposal = try {
            decodeProposal(canonicalProposal)
        } catch (e: WireException) {
            // Unreachable after the check decoded the same bytes; refused
            // rather than assumed.
            return deviceRefusal(id, family, DeviceRefusal(e, "malformed proposal"))
        }
        identity.saveCarriedExpectation(id, carriedDigest(proposal))
        return WriteResult.Carried(id)
    }

    /**
     * Why the released carried batch is not what this device verified at its
     * prepare, or null when every write matches its kept expectation.
     * Dependencies are never compared: the landing completes them.
     */
    private suspend fun carriedRefusal(author: String, batch: List<StagedWriteView>): DeviceRefusal? {
        for (staged in batch) {
            val kept = identity.carriedExpectation(staged.id)
                ?: return DeviceRefusal("this device holds no prepare-time check for the released carried write")
            intentRefusal(author, listOf(staged.canonicalProposal), CarriedExpectation(kept))
                ?.let { return it }
        }
        return null
    }

    /**
     * Whether the landing's expectation for a write has served its purpose:
     * the write was pre-signed and submitted (it has left the carried batch
     * for the handshake custody), or it is gone. Anything else keeps it.
     */
    private fun expectationSpent(result: WriteResult): Boolean = when (result) {
        is WriteResult.Done, is WriteResult.AwaitingSeal -> true
        is WriteResult.Refused -> result.errors.any {
            it.code == ErrorCode.STAGED_WRITE_EXPIRED || it.code == ErrorCode.NOT_FOUND
        }
        else -> false
    }

    /**
     * Signs one staged write served mid-handshake — the staged
     * Registration's path, which the backend stages at approval and the
     * device discovers on the status poll (auth.md "Approval and
     * landing"): same two signatures, same verification, through the
     * ordinary session-authorized legs. The write is checked against
     * [intent] first — the form's expectation, or the named
     * [RegistrationExemption].
     */
    suspend fun signStaged(staged: StagedWriteView, intent: Intent): WriteResult {
        if (staged.family == Family.UNKNOWN) return unsupported(staged.id, "record family")
        val key = actorKey()
        val refusal = intentRefusal(key.address(), listOf(staged.canonicalProposal), intent)
        if (refusal != null) return rejected(staged.id, staged.family, refusal)
        return signChecked(key, staged)
    }

    /** One staged write whose intent already passed: the handshake from wherever it stands. */
    private suspend fun signChecked(key: ActorKey, staged: StagedWriteView): WriteResult {
        if (staged.family == Family.UNKNOWN) return unsupported(staged.id, "record family")
        return when (staged.state) {
            WriteState.AWAITING_PRE_SIGN -> when (val pre = identity.handshake(staged.id)) {
                // A fresh staging: pre-sign from the served proposal.
                null -> {
                    val step = try {
                        preSignStep(key, staged.canonicalProposal)
                    } catch (e: WireException) {
                        return deviceRefusal(staged.id, staged.family, DeviceRefusal(e, "malformed proposal"))
                    }
                    identity.saveHandshake(staged.id, step.pre)
                    approvalStarted.putIfAbsent(staged.id, false)
                    when (val submitted = writes.submitProposal(staged.id, step.signatureBase64)) {
                        is Outcome.Success -> approveFrom(key, step.pre, submitted.value)
                        is Outcome.Refused -> refused(staged.id, submitted.errors)
                        is Outcome.Failed -> failed(staged.id, submitted.cause)
                    }
                }
                // The submit response was lost; re-send THIS device's material.
                else -> when (val submitted = writes.submitProposal(staged.id, preCommitmentSignature(pre))) {
                    is Outcome.Success -> approveFrom(key, pre, submitted.value)
                    is Outcome.Refused -> refused(staged.id, submitted.errors)
                    is Outcome.Failed -> failed(staged.id, submitted.cause)
                }
            }
            // An unconfirmed approval is sent again: the host's approve is
            // idempotent, and its answer settles the unknown.
            WriteState.SEALING, WriteState.AWAITING_APPROVAL, WriteState.APPROVAL_UNCONFIRMED ->
                when (val pre = identity.handshake(staged.id)) {
                    // Pre-signed by a device that is not this one (or the
                    // material is gone): only the expiry re-stage recovers.
                    null -> WriteResult.Refused(
                        staged.id,
                        listOf(UserError(ErrorCode.INTERNAL, "handshake material lost — awaiting re-stage")),
                    )
                    else -> approveFrom(key, pre, staged)
                }
            WriteState.RELAYING, WriteState.LANDED -> {
                identity.clearHandshake(staged.id)
                WriteResult.Done(staged.id, staged.state)
            }
            WriteState.EXPIRED -> {
                identity.clearHandshake(staged.id)
                WriteResult.Refused(
                    staged.id,
                    listOf(UserError(ErrorCode.STAGED_WRITE_EXPIRED, "garbage-collected unlanded")),
                )
            }
            WriteState.CARRIED, WriteState.UNKNOWN -> unsupported(staged.id, "staged-write state")
        }
    }

    /**
     * Continues every persisted handshake from its server-side state —
     * the process-death and lost-response recovery path.
     */
    suspend fun resume(): List<WriteResult> {
        val ids = identity.handshakeIds()
        if (ids.isEmpty()) return emptyList()
        val key = actorKey()
        return ids.map { id -> resumeOne(key, id) }
    }

    private suspend fun actorKey(): ActorKey =
        ActorKey.fromSeed(identity.actorSeed() ?: throw NoActorKeyException())

    /** The device refused the write: nothing of it is signed, and its material is spent. */
    private suspend fun rejected(id: String, family: Family, refusal: DeviceRefusal): WriteResult {
        identity.clearHandshake(id)
        return deviceRefusal(id, family, refusal)
    }

    private suspend fun signOne(key: ActorKey, write: PreparedWriteView): WriteResult {
        if (write.family == Family.UNKNOWN) return unsupported(write.id, "record family")
        val step = try {
            preSignStep(key, write.canonicalProposal)
        } catch (e: WireException) {
            return deviceRefusal(write.id, write.family, DeviceRefusal(e, "malformed proposal"))
        }
        identity.saveHandshake(write.id, step.pre)
        approvalStarted.putIfAbsent(write.id, false)
        return when (val submitted = writes.submitProposal(write.id, step.signatureBase64)) {
            is Outcome.Success -> approveFrom(key, step.pre, submitted.value)
            is Outcome.Refused -> refused(write.id, submitted.errors)
            is Outcome.Failed -> failed(write.id, submitted.cause)
        }
    }

    /** The staged write as the server holds it now, or the result that ends [id] when it cannot be read. */
    private sealed interface Current {
        data class Served(val staged: StagedWriteView) : Current

        data class Ended(val result: WriteResult) : Current
    }

    /**
     * Reads [id] back: a read-leg refusal or fault keeps the material, a write
     * that is gone spends it.
     */
    private suspend fun current(id: String): Current = when (val read = writes.stagedWrite(id)) {
        is Outcome.Failed -> Current.Ended(failed(id, read.cause))
        is Outcome.Refused -> Current.Ended(refusedKeeping(id, read.errors))
        is Outcome.Success -> when (val staged = read.value) {
            // Gone entirely — collected long ago; nothing to continue.
            null -> {
                identity.clearHandshake(id)
                Current.Ended(WriteResult.Refused(id, listOf(UserError(ErrorCode.NOT_FOUND, "staged write is gone"))))
            }
            else -> Current.Served(staged)
        }
    }

    private suspend fun resumeOne(key: ActorKey, id: String): WriteResult {
        val pre = identity.handshake(id) ?: return failed(id, IllegalStateException("no material"))
        return when (val read = current(id)) {
            is Current.Ended -> read.result
            is Current.Served -> {
                val staged = read.staged
                if (staged.family == Family.UNKNOWN) {
                    unsupported(id, "record family")
                } else {
                    when (staged.state) {
                        // The submit response was lost before the server saw it.
                        WriteState.AWAITING_PRE_SIGN -> {
                            val sig = preCommitmentSignature(pre)
                            when (val submitted = writes.submitProposal(id, sig)) {
                                is Outcome.Success -> approveFrom(key, pre, submitted.value)
                                is Outcome.Refused -> refused(id, submitted.errors)
                                is Outcome.Failed -> failed(id, submitted.cause)
                            }
                        }
                        WriteState.SEALING, WriteState.AWAITING_APPROVAL, WriteState.APPROVAL_UNCONFIRMED ->
                            approveFrom(key, pre, staged)
                        WriteState.RELAYING, WriteState.LANDED -> {
                            identity.clearHandshake(id)
                            WriteResult.Done(id, staged.state)
                        }
                        WriteState.EXPIRED -> {
                            identity.clearHandshake(id)
                            WriteResult.Refused(
                                id,
                                listOf(UserError(ErrorCode.STAGED_WRITE_EXPIRED, "garbage-collected unlanded")),
                            )
                        }
                        WriteState.CARRIED, WriteState.UNKNOWN -> unsupported(id, "staged-write state")
                    }
                }
            }
        }
    }

    /** From a staged write in hand: await the seal if needed, verify, approve. */
    private suspend fun approveFrom(key: ActorKey, pre: PreSignedProposal, staged: StagedWriteView): WriteResult {
        var current = staged
        var attempts = 0
        while (current.verifiedAct == null) {
            if (current.state == WriteState.UNKNOWN) return unsupported(current.id, "staged-write state")
            if (current.state == WriteState.EXPIRED) {
                identity.clearHandshake(current.id)
                return WriteResult.Refused(
                    current.id,
                    listOf(UserError(ErrorCode.STAGED_WRITE_EXPIRED, "garbage-collected unlanded")),
                )
            }
            if (attempts++ >= sealPollAttempts) return WriteResult.AwaitingSeal(current.id)
            delay(sealPollDelayMs)
            current = when (val read = writes.stagedWrite(current.id)) {
                is Outcome.Success -> read.value ?: return failed(
                    current.id,
                    IllegalStateException("staged write vanished mid-seal"),
                )
                is Outcome.Refused -> return refusedKeeping(current.id, read.errors)
                is Outcome.Failed -> return failed(current.id, read.cause)
            }
        }
        val host = when (val read = writes.hostPublicKey()) {
            is Outcome.Success -> read.value
            is Outcome.Refused -> return refused(current.id, read.errors)
            is Outcome.Failed -> return failed(current.id, read.cause)
        }
        val witnessSignature = try {
            approveStep(key, pre, checkNotNull(current.verifiedAct), host)
        } catch (e: HandshakeException) {
            // The device refuses to sign; the material is spent — the
            // unapproved staging garbage-collects server-side.
            identity.clearHandshake(current.id)
            return deviceRefusal(current.id, current.family, DeviceRefusal(e, "verification failed"))
        } catch (e: WireException) {
            identity.clearHandshake(current.id)
            return deviceRefusal(current.id, current.family, DeviceRefusal(e, "malformed verified act"))
        }
        // Before the call, not after it: a call that never returns has left too.
        approvalStarted[current.id] = true
        return when (val approved = writes.approveAct(current.id, witnessSignature)) {
            is Outcome.Success -> {
                // The server holds the witness; the device's part is done.
                identity.clearHandshake(current.id)
                WriteResult.Done(current.id, approved.value.state)
            }
            is Outcome.Refused -> refused(current.id, approved.errors)
            is Outcome.Failed -> failed(current.id, approved.cause)
        }
    }

    /** A write-leg refusal: clears the material only when it is spent. */
    private suspend fun refused(id: String, errors: List<UserError>): WriteResult {
        if (errors.isNotEmpty() && errors.all { it.code in TERMINAL_REFUSALS }) {
            identity.clearHandshake(id)
        }
        return WriteResult.Refused(id, errors)
    }
}

/** A read-leg refusal: the handshake is intact server-side — keep the material. */
private fun refusedKeeping(id: String, errors: List<UserError>): WriteResult = WriteResult.Refused(id, errors)

/**
 * A server value this app version does not know — refused WITHOUT
 * clearing the handshake material, so an updated build can resume.
 */
private fun unsupported(id: String, what: String): WriteResult = WriteResult.Refused(
    id,
    listOf(UserError(ErrorCode.UNKNOWN, "$what this app version does not know — update the app")),
)

private fun preCommitmentSignature(pre: PreSignedProposal): String =
    java.util.Base64.getEncoder().encodeToString(com.cogra.crypto.encodePreCommitmentOf(pre))

/**
 * Why the device refuses a write: the [reason] its result carries, and what of
 * it the log may say. An exception's words can quote the served proposal (an
 * author's address, an identifier), so its classes stand in for them.
 */
internal class DeviceRefusal private constructor(val reason: String, val logged: String) {
    /** A refusal in this file's own fixed words. */
    constructor(reason: String) : this(reason, reason)

    constructor(fault: Exception, step: String) : this(fault.message ?: step, "$step (${fault.faultClasses()})")
}

/** Ends write [id] as refused by this device, and writes down why. */
private fun deviceRefusal(id: String, family: Family, refusal: DeviceRefusal): WriteResult {
    CograLog.w("WriteSigner") { "this device refused a write of family ${family.name}: ${refusal.logged}" }
    return WriteResult.RejectedByDevice(id, refusal.reason)
}

/**
 * Why the batch is not what [intent] says it must be, or null when it is.
 * A proposal that does not parse is a refusal too — the device cannot check
 * what it cannot read. [author] is this device's address.
 */
internal fun intentRefusal(author: String, proposals: List<ByteArray>, intent: Intent): DeviceRefusal? = try {
    val batch = proposals.map { decodeProposal(it) }
    when (intent) {
        RegistrationExemption ->
            if (batch.all { it.body.family == Family.REGISTRATION }) {
                null
            } else {
                DeviceRefusal("only a Registration is exempt from the intent check")
            }
        is Expectation -> {
            checkIntent(intent, author, batch)
            null
        }
        // The landing's carried intent (Carried.kt): the digest kept at the
        // prepare, dependencies excluded.
        is CarriedExpectation ->
            if (batch.all { carriedDigest(it).contentEquals(intent.digest) }) {
                null
            } else {
                DeviceRefusal("the released carried write is not the one this device verified at its prepare")
            }
    }
} catch (e: IntentMismatchException) {
    DeviceRefusal(e, "the batch is not the gesture ordered")
} catch (e: WireException) {
    DeviceRefusal(e, "malformed proposal")
}
