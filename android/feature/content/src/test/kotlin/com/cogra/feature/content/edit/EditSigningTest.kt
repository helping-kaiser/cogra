// The two edit screens' one signing step, over a batch of two records: what a
// Retry does when the server took part of it (NetworkError.md:81 "NEVER a landed
// part is signed again"), and when the edit changed over an attempt still out.

package com.cogra.feature.content.edit

import com.cogra.crypto.ActorKey
import com.cogra.domain.ErrorCode
import com.cogra.domain.WriteState
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.stanceRecord
import com.cogra.domain.testing.AnswerLosingWriteRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.signedInSession
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import org.junit.Test

class EditSigningTest {

    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)
    private val answers = AnswerLosingWriteRepository(sealer)
    private val host = UnheardApprovalHost(answers)
    private val signing = EditSigning(WriteSigner(host, identity), host, identity, signedInSession())

    /** Each prepare's staged ids, in relay order. */
    private val batches = mutableListOf<List<String>>()

    private suspend fun press(intent: String): EditAnswer = signing.press("node", intent) {
        val expected = Expectation(listOf(stanceRecord("prof:a", 0.1, 0.1), stanceRecord("prof:b", 0.2, 0.2)))
        val writes = sealer.stageFaithful(expected)
        batches += writes.map { it.id }
        PreparedEdit(writes, expected)
    }

    @Test
    fun aRetrySignsOnlyWhatTheServerDidNotTake() = runTest {
        host.unheardApproves = 2
        assertThat(press("as first pressed")).isEqualTo(EditAnswer.NoWordBack)
        val (first, second) = batches.single()
        answers.hostSays(first, WriteState.LANDED)
        answers.hostSays(second, WriteState.AWAITING_APPROVAL)
        host.sent.clear()

        assertThat(press("as first pressed")).isEqualTo(EditAnswer.Taken)

        assertThat(host.sent).containsExactly(second)
        assertThat(batches).hasSize(1)
    }

    @Test
    fun aChangedEditOverAPartTakenOnePreparesNothingBesideIt() = runTest {
        host.refuseApproves = ErrorCode.RATE_LIMITED
        assertThat(press("first")).isInstanceOf(EditAnswer.NotSigned::class.java)
        answers.hostSays(batches.single().first(), WriteState.LANDED)
        host.refuseApproves = null
        host.sent.clear()

        assertThat(press("changed")).isEqualTo(EditAnswer.RestUnsigned)

        assertThat(batches).hasSize(1)
        assertThat(host.sent).isEmpty()
    }

    @Test
    fun aChangedEditOverAnUntakenOneRetiresItBeforeTheNewOneIsSigned() = runTest {
        host.refuseApproves = ErrorCode.RATE_LIMITED
        press("first")
        host.refuseApproves = null
        host.sent.clear()

        assertThat(press("changed")).isEqualTo(EditAnswer.Taken)

        assertThat(batches).hasSize(2)
        assertThat(host.sent).containsExactlyElementsIn(batches[1])
        // Nothing left on the device could approve the first batch later.
        assertThat(identity.handshakeIds()).containsNoneIn(batches[0])
    }
}
