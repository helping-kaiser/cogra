// THE WRITE RULE IS A NOTICE, NOT A FAULT (PadWriteRule.md): which refusal
// codes a signing surface reads as the rule refusing — the contract's own
// `WRITE_RULE_FAILED` (the prepare pre-check: W1 solvency, W2 stamps, the
// signing rate limit), whose notice reads the signing limit's words until
// the server names its cause (WriteRuleFailed.md:13). Nothing is staged,
// signed or spent under it. `RATE_LIMITED` is not the write rule: it is a
// rate limit on things that are not a signed act (reports, the device lock,
// the mails), which the server never sends to a signing prepare, so a
// signing surface reads it as any other refusal (round 87, limits C).

package com.cogra.domain.stance

import com.cogra.domain.ErrorCode
import com.cogra.domain.UserError

/** The codes the pads answer with the write rule's notice. */
val WRITE_RULE_CODES: Set<ErrorCode> = setOf(ErrorCode.WRITE_RULE_FAILED)

/** Whether [errors] are the write rule refusing rather than a fault. */
fun isWriteRule(errors: List<UserError>): Boolean = errors.any { it.code in WRITE_RULE_CODES }
