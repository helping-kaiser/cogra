// WHAT A SEAL LEFT FREE LETS GO OF (NetworkError.md:87): the signing material of what
// it staged, so no other surface of this device can sign what the reader left without a
// new press of its commit.
//
// ONLY WHAT THE SERVER IS KNOWN TO HOLD UNSIGNED GOES. The server replaces such a write
// at the next prepare; one it holds signed refuses the next change until it is collected,
// and only this material can finish it. The signer's word covers the approval alone
// ([com.cogra.domain.signing.WriteResult.Failed]), so a read made as the seal is left
// decides, and any doubt keeps. An attempt whose approval may have left is never let go:
// it may lock a seal later, whose row then has to sign it.

package com.cogra.feature.profile

import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.store.IdentityStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.io.IOException

/**
 * The staged [writes] a free seal leaves behind, prepared for [owner] and read through
 * [reads]. [clears] runs the removal of their material, unless a press has it.
 */
internal class LeftBehind(
    val owner: String?,
    val writes: List<String>,
    val reads: WriteRepository,
    val clears: suspend (removal: suspend () -> Unit) -> Unit,
)

/**
 * WHO HAS AN ATTEMPT'S MATERIAL: its presses, or the clearing of the seal left over it.
 * The clearing comes late, after its reads, so it is refused once any press began since
 * the seal was left; and a press that begins after it finds the attempt [cleared].
 *
 * A CLEARING HAS FINISHED OR NEVER STARTS BEFORE A PRESS GOES ON: [lock] is held over its
 * claim and its removals, never over a read, and a press takes it only to count itself. So
 * no late removal takes what that press just stored. Nothing else is locked under it.
 */
internal class MaterialClaim {
    private val lock = Mutex()

    /** Changed under [lock] alone. */
    @Volatile
    private var presses = 0

    @Volatile
    var cleared = false
        private set

    /** A press takes it, once a clearing under way is over; false where it was let go before. */
    suspend fun press(): Boolean = lock.withLock {
        presses += 1
        !cleared
    }

    /** The seal is left now: the clearing its reads may lead to, which runs the removal it is handed. */
    fun left(): suspend (suspend () -> Unit) -> Unit {
        val before = presses
        return { removal ->
            lock.withLock {
                if (presses == before) {
                    cleared = true
                    removal()
                }
            }
        }
    }
}

/**
 * Clears the material of [left] where the server holds every write of it unsigned, on
 * the application scope: the seal's own is over. Custody is the active account's, so
 * only while the account that staged it is active; under any other nothing is touched.
 */
internal fun CoroutineScope.letGo(left: LeftBehind?, identity: IdentityStore, active: suspend () -> String?) {
    val owner = left?.owner ?: return
    val owners = StillPressing { active() == owner }
    launch {
        try {
            // Nothing signed yet, spent by the signer, or another account's custody: nothing to ask after.
            val held = identity.handshakeIds()
            if (left.writes.none { it in held }) return@launch
            if (left.reads.holdsUnsigned(left.writes, owners)) {
                left.clears { left.writes.forEach { identity.clearHandshake(it) } }
            }
        } catch (e: IOException) {
            // The device's own store did not answer: the material stays, as before the seal was left.
            logUnanswered("a left seal's material was not let go", e)
        }
    }
}

/**
 * This answer over an edit or a picture flow whose approval may have left before
 * ([approvalMayBeOut]): `You're offline.` says nothing left, so it never stands
 * there, and the no-answer line does (NetworkError.md:97).
 */
internal fun ProfileChangeOutcome.over(approvalMayBeOut: Boolean): ProfileChangeOutcome =
    if (this == ProfileChangeOutcome.NotSent && approvalMayBeOut) ProfileChangeOutcome.Offline else this
