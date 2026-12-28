// WHAT A SEAL LEFT FREE LETS GO OF (NetworkError.md:87): the signing material of
// every write it staged, so no other surface of this device can sign what the reader
// left without a new press of its commit. A signing under way, or an approval with no
// word back, is never let go: that seal is locked, and its row needs the material.

package com.cogra.feature.profile

import com.cogra.domain.store.IdentityStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import java.io.IOException

/**
 * The staged [writes] a free seal leaves behind, prepared for [owner]. [mayGo] is
 * asked again before each one goes, since the clearing runs after the seal is gone.
 */
internal class LeftBehind(val owner: String?, val writes: List<String>, val mayGo: () -> Boolean)

/**
 * Clears the material of [left], on the application scope: the seal's own is over.
 * Custody is the active account's, so only while the account that staged it is
 * active; under any other nothing is touched.
 */
internal fun CoroutineScope.letGo(left: LeftBehind?, identity: IdentityStore, active: suspend () -> String?) {
    if (left == null || left.owner == null) return
    launch {
        try {
            for (id in left.writes) {
                if (active() != left.owner || !left.mayGo()) return@launch
                identity.clearHandshake(id)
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
