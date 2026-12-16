package com.cogra.core.designsystem

/**
 * The [RowLine]'s three states, one master:
 * - [Signing] — a hold's signature past 200ms: `Signing…`, the pending
 *   marker's quiet register, announced politely;
 * - [Removing] — an author's removal whose dialog was closed while it is out:
 *   `Removing…`, the same quiet register (FeedRemoveConfirm.md:23,
 *   RemoveConfirm.md:23, CommentRemoveConfirm.md:23);
 * - [DidntSign] — the hold did not sign: `That didn't sign.` in the failure
 *   voice and `Retry`, which asks the same hold again;
 * - [DidntGoThrough] — a read-side comfort (save, unsave, hide, undo,
 *   unhide) reverted: `That didn't go through.` and `Retry`, which asks the
 *   comfort again and signs nothing.
 * - [Waiting] — a Retry past 200ms that signs nothing, in its own words
 *   (`Resending the link…`, ApplicantFeed.md:89): the quiet register.
 */
sealed interface RowLineState {
    data object Signing : RowLineState

    data object Removing : RowLineState

    data class DidntSign(val onRetry: () -> Unit) : RowLineState

    data class DidntGoThrough(val onRetry: () -> Unit) : RowLineState

    data class Waiting(val words: String) : RowLineState
}
