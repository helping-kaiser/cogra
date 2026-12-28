// What a reader is told of an answer: a server fault is one (NetworkError.md:5),
// a lost connection is not.

package com.cogra.domain.signing

import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.ServerFaultException
import com.cogra.domain.UserError
import com.cogra.domain.faultAsAnswer
import com.google.common.truth.Truth.assertThat
import org.junit.Test
import java.io.IOException

class SigningAnswerTest {

    @Test
    fun aFaultReadsAsARefusalAndALostConnectionStaysOne() {
        val fault: Outcome<Unit> = Outcome.Failed(ServerFaultException(listOf("boom")))
        val answered = fault.faultAsAnswer() as Outcome.Refused
        assertThat(answered.errors.single().code).isEqualTo(ErrorCode.INTERNAL)

        val lost: Outcome<Unit> = Outcome.Failed(IOException("down"))
        assertThat(lost.faultAsAnswer()).isSameInstanceAs(lost)
        val taken: Outcome<Unit> = Outcome.Success(Unit)
        assertThat(taken.faultAsAnswer()).isSameInstanceAs(taken)
    }

    @Test
    fun aSigningPassWasAnsweredOnlyWhereTheServerSpoke() {
        val refused = WriteResult.Refused("w0", listOf(UserError(ErrorCode.INTERNAL, "no")))
        val faulted = WriteResult.Failed("w0", ServerFaultException(listOf("boom")))
        val lost = WriteResult.Failed("w0", IOException("down"))
        assertThat(listOf(refused).answeredNo()).isTrue()
        assertThat(listOf(faulted).answeredNo()).isTrue()
        assertThat(listOf(lost).answeredNo()).isFalse()
        assertThat(listOf(WriteResult.AwaitingSeal("w0")).answeredNo()).isFalse()
    }
}
