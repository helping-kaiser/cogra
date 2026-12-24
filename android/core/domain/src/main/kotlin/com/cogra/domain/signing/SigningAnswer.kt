// What a signing that did not go through is told as (NetworkError.md:5, :7):
// an answered refusal and no answer at all have their own words.

package com.cogra.domain.signing

import com.cogra.domain.ErrorCode
import com.cogra.domain.ServerFaultException
import com.cogra.domain.UserError

/**
 * Whether a signing pass that did not finish was ANSWERED: the server refused
 * or faulted, or the signer on the device refused the write itself, which reads
 * as an answered refusal (NetworkError.md:7). An approval whose outcome the
 * server does not know is no answer about the act, so it is not one here.
 */
fun List<WriteResult>.answeredNo(): Boolean = any {
    when (it) {
        is WriteResult.Refused -> it.errors.none { e -> e.code == ErrorCode.APPROVAL_OUTCOME_UNKNOWN }
        is WriteResult.RejectedByDevice -> true
        is WriteResult.Failed -> it.cause is ServerFaultException
        is WriteResult.Done, is WriteResult.Carried, is WriteResult.AwaitingSeal -> false
    }
}

/**
 * Whether [errors] refuse the WHOLE act rather than one staged piece of it: the
 * answers every seal reads as `That didn't go through. Try again.`
 * (NetworkError.md:37-41).
 */
fun refusesWholeAct(errors: List<UserError>): Boolean = errors.any {
    it.code in WHOLE_ACT_CODES || (it.code == ErrorCode.BAD_INPUT && it.field.isNullOrEmpty())
}

private val WHOLE_ACT_CODES = setOf(ErrorCode.FORBIDDEN, ErrorCode.INTERNAL, ErrorCode.SIGNATURE_INVALID)
