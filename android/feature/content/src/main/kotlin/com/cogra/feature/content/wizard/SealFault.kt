package com.cogra.feature.content.wizard

import com.cogra.domain.ErrorCode
import com.cogra.domain.UserError
import com.cogra.domain.signing.WriteResult
import com.cogra.domain.signing.answeredNo
import com.cogra.domain.signing.refusesWholeAct
import com.cogra.domain.stance.isWriteRule
import com.cogra.feature.content.ReferenceRow
import com.cogra.feature.content.referenceFieldIndex

/**
 * What became of a seal's press when it did not leave the seal — the failure
 * pack's reading of a refusal (copy-voice, *Faults by code*; SealFaultRow.md,
 * SealFaultBug.md; `_shared.jsx` `ComposeSealBody`'s `state`).
 *
 * THREE REFUSALS READ NOTHING ALIKE, so the seal tells them apart from the
 * contract's own codes and field paths rather than printing the first error's
 * sentence (the web's `lib/compose/seal-fault.ts`, one classifier for both
 * clients):
 * - the WRITE RULE (`WRITE_RULE_FAILED`): a rule working as meant, nothing
 *   failed and nothing was spent — the notice, never Retry;
 * - ONE STAGED CITATION whose target is gone (`NOT_FOUND` on
 *   `references.<index>.target`): a target that landed never stops answering,
 *   so this is a cited post or comment that never landed — said on its row;
 * - ANY OTHER refusal of a staged act: a bug the picking stage should have
 *   blocked — the notice in the bug's own words, and no row marked.
 * A refusal of the WHOLE act is none of the three: [NotThrough], its own line
 * and Retry. And [Offline]: no answer reached the seal at all.
 */
sealed interface SealFault {
    /** No answer reached the seal — the fault line and Retry take the commit's place. */
    data object Offline : SealFault

    /**
     * The server, or the signer on this device, refused the whole act: its own
     * line and Retry (NetworkError.md:7, :37-41).
     */
    data object NotThrough : SealFault

    /** The account's mail address is not verified yet: its own line and Retry (NetworkError.md:43). */
    data object UnverifiedEmail : SealFault

    /**
     * The rate limit stopped the prepare: its line stands above the commit, which
     * keeps its word, and no Retry beside it (copy-voice, *Faults by code*). The
     * seals' alone, and never the write rule's notice.
     */
    data object Limited : SealFault

    /**
     * No word back on the approval: it may have gone through, so nothing is said
     * of it and nothing is free to change (NetworkError.md:11). The edits' alone.
     */
    data object NoWordBack : SealFault

    /** The citation of [targetId] points at something that never landed. */
    data class Row(val targetId: String) : SealFault

    /** `This shouldn't have happened` — any other refusal of one staged act. */
    data object Bug : SealFault

    /** `You've reached the signing limit` — the write rule's refusal. */
    data object WriteRule : SealFault
}

/** Reads a refusal the way the seal draws it (see [SealFault]). */
fun sealFaultOf(errors: List<UserError>, references: List<ReferenceRow>): SealFault {
    if (isWriteRule(errors)) return SealFault.WriteRule
    for (error in errors) {
        val index = referenceFieldIndex(error.field) ?: continue
        val onTarget = error.field?.size == REFERENCE_TARGET_PATH && error.field?.last() == "target"
        val reference = references.getOrNull(index)
        if (error.code == ErrorCode.NOT_FOUND && onTarget && reference != null) {
            return SealFault.Row(reference.targetId)
        }
    }
    return wholeActFaultOf(errors) ?: SealFault.Bug
}

/**
 * How a refusal of the WHOLE act reads, never one staged act's: the write rule's
 * notice, the unverified address's line (NetworkError.md:43), or `That didn't go
 * through.` (NetworkError.md:37-41). Null for any other refusal.
 */
internal fun wholeActFaultOf(errors: List<UserError>): SealFault? = when {
    isWriteRule(errors) -> SealFault.WriteRule
    errors.any { it.code == ErrorCode.EMAIL_NOT_VERIFIED } -> SealFault.UnverifiedEmail
    refusesWholeAct(errors) -> SealFault.NotThrough
    else -> null
}

/** Whether the rate limit stopped a prepare, which is never the write rule's refusal (NetworkError.md:55). */
internal fun stoppedByTheRateLimit(errors: List<UserError>): Boolean =
    !isWriteRule(errors) && errors.any { it.code == ErrorCode.RATE_LIMITED }

/**
 * What a signing that did not finish reads as: a refusal by its codes, else by
 * whether anything answered at all (NetworkError.md:5, :7).
 */
internal fun signingFaultOf(results: List<WriteResult>, references: List<ReferenceRow>): SealFault {
    val refused = results.filterIsInstance<WriteResult.Refused>().flatMap { it.errors }
    return when {
        refused.isNotEmpty() -> sealFaultOf(refused, references)
        results.answeredNo() -> SealFault.NotThrough
        else -> SealFault.Offline
    }
}

/** The test tags one seal's [SealFault.Bug] notice wears (`SealBugNotice`): the panel and its three ways out. */
internal class SealBugTags(val panel: String, val tryAgain: String, val report: String, val discard: String)

/** `["references", "<i>", "target"]`. */
private const val REFERENCE_TARGET_PATH = 3

// The failure pack's words (copy-voice, *Faults by code*; `_shared.jsx`).
internal const val SEAL_UNLANDED_POST = "This post didn't land, so it can't be cited."
internal const val SEAL_UNLANDED_COMMENT = "This comment didn't land, so it can't be cited."
internal const val WRITE_RULE_FACT =
    "Only so much can be signed in a short time. " +
        "Nothing was signed — your draft is kept."
