// WHO STANDS IN THE THREAD (ReplyEntry.md:61-71, CommentMenu.md:11, :49). The
// holder keeps every comment it was served; what the reader sees is cut from
// it here, so a hide takes a person's comments out at the tap and its Undo
// puts them back where they stood, with no read in between. The server leaves
// a hidden person's comments out of the pages too, and the thread is read
// again behind the tap ([ThreadReread]); the two cuts say the same thing.

package com.cogra.feature.content

import com.cogra.domain.CommentView
import com.cogra.domain.hidden.HiddenStatus
import com.cogra.domain.hidden.HiddenView
import java.time.Instant

/**
 * A comment the thread holds that its pages do not carry: one a door landed on
 * that no page serves ([CommentLanding]), or a hidden person's from before the
 * pages were read without them. [parentId] is the comment it answers, null at
 * the top level.
 */
data class AsideComment(val parentId: String?, val comment: CommentView)

/**
 * THE DOOR THE THREAD WAS OPENED BY (ReplyEntry.md:67-71): [chain] is the
 * comment it reached and every comment above it, which stand whoever wrote
 * them. [hiddenThen] is who was hidden as the door opened, and since when; a
 * person hidden after that is hidden from here like anyone (CommentMenu.md:11).
 * Null until the hidden set has been read.
 */
data class ThreadDoor(val chain: Set<String>, val hiddenThen: Map<String, Instant>? = null) {
    /** Whether the door holds [comment] in the thread although [hides] leaves its author out. */
    fun holds(comment: CommentView, hides: HiddenView): Boolean {
        val author = comment.author?.id ?: return false
        val since = hiddenThen?.get(author) ?: return false
        return comment.id in chain && hides.entries.any { it.person.id == author && it.hiddenAt == since }
    }

    /** The door knowing who was hidden as it opened, once [view] can say. */
    fun knowing(view: HiddenView): ThreadDoor =
        if (hiddenThen != null || view.status != HiddenStatus.READ) {
            this
        } else {
            copy(hiddenThen = view.entries.associate { it.person.id to it.hiddenAt })
        }
}

/** The thread as the reader sees it. */
internal fun CommentsUiState.shown(): CommentsUiState = this
