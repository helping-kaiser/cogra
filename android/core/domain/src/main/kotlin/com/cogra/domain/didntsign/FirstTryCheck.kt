// HOW A FEEDER RECOGNISES ITS FIRST TRY among the viewer's staged writes
// (`DidntSignFeeder.firstTry`): by its canonical proposal, held to the
// expectation the row rebuilds, exactly as the signer checks a batch before
// it signs (`checkIntent`) — never by family alone. The list is the viewer's
// own writes, so the proposal is checked under its own author: the address is
// never computed from the current key here (lane-common, "An identity
// outlives its key"). Nothing is signed. web's twin is `proposes` in
// `profile-change-feeder.ts`.

package com.cogra.domain.didntsign

import com.cogra.crypto.WireException
import com.cogra.crypto.decodeProposal
import com.cogra.domain.StagedWriteView
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.IntentMismatchException
import com.cogra.domain.signing.checkIntent

/** Whether [write]'s canonical proposal is exactly the one-write change [expected] describes. */
fun proposesExactly(write: StagedWriteView, expected: Expectation): Boolean = try {
    val proposal = decodeProposal(write.canonicalProposal)
    checkIntent(expected, proposal.body.author, listOf(proposal))
    true
} catch (_: IntentMismatchException) {
    false
} catch (_: WireException) {
    false
}
