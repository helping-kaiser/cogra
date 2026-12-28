// FROM WHO REMOVED IT TO THE WORDS: the two marks a removed thing wears in the
// system's voice (copy-voice, *Two removal marks, never interchangeable*).

package com.cogra.domain.removal

import com.cogra.domain.ModerationState
import com.cogra.domain.RemovalAgent

/** The words a removed post's or comment's row carries, in the system's voice. */
const val REMOVED_BY_AUTHOR = "Removed by its author"

/** A post removed by a passed proposal or by CoGra, in the reader's words (`RemovedPlaceholder`). */
const val REMOVED_BY_THE_PLATFORM = "Removed under the platform's rules"

/**
 * A removal's mark in the system's voice (copy-voice, *The kept picks'
 * review*): AUTHOR and ACCOUNT read `Removed by its author`, a moderation
 * verdict and CoGra's removal `Removed under the platform's rules`.
 */
fun removalMark(by: RemovalAgent?): String? = when (by) {
    null -> null
    RemovalAgent.MODERATION, RemovalAgent.PLATFORM -> REMOVED_BY_THE_PLATFORM
    else -> REMOVED_BY_AUTHOR
}

/**
 * A head row's removal line: the node's own mark first — a passed proposal's
 * and CoGra's removal read the platform's line, AUTHOR and ACCOUNT the author's (copy-voice,
 * *Two removal marks, never interchangeable*; seam 546) — then, for a removal
 * read before the mark was served, the moderation verdict.
 */
fun removalLine(by: RemovalAgent?, moderation: ModerationState): String =
    removalMark(by) ?: if (moderation == ModerationState.ILLEGAL) REMOVED_BY_THE_PLATFORM else REMOVED_BY_AUTHOR
