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

/**
 * The top level's order (ReplyEntry.md:11): newest first, the comments still
 * settling at the head. The landed ones go by epoch, then by when they were
 * written: a comment carries no finer place, and the next page read has the
 * exact one.
 */
internal val THREAD_ORDER: Comparator<CommentView> =
    compareByDescending<CommentView> { it.landing.isPending }
        .thenByDescending { it.landing.epoch ?: 0 }
        .thenByDescending { it.createdAt }

/** A branch's order (ReplyEntry.md:13): the top level's reversed, oldest first, the settling ones closing it. */
internal val BRANCH_ORDER: Comparator<CommentView> = THREAD_ORDER.reversed()

/** The order [parentId]'s list stands in; null is the top level. */
internal fun threadOrder(parentId: String?): Comparator<CommentView> =
    if (parentId == null) THREAD_ORDER else BRANCH_ORDER

/** The comments served under [parentId], as the pages carried them; null is the top level. */
internal fun CommentsUiState.served(parentId: String?): List<CommentView> =
    if (parentId == null) comments else replyThreads[parentId]?.items.orEmpty()

/** Whether [parentId]'s branch has been read, its first page at least. */
internal fun CommentsUiState.unfolded(parentId: String): Boolean = replyThreads[parentId]?.unread == false

/** [id]'s comment where the thread holds it: at the top level, in an unfolded branch, or beside the pages. */
internal fun CommentsUiState.standing(id: String): CommentView? =
    comments.firstOrNull { it.id == id }
        ?: replyThreads.values.firstNotNullOfOrNull { thread -> thread.items.firstOrNull { it.id == id } }
        ?: aside.firstOrNull { it.comment.id == id }?.comment

/** Whether [comment]'s author is hidden and nothing holds it in the thread. */
private fun CommentsUiState.leaves(comment: CommentView): Boolean =
    hides.hides(comment.author?.id, comment.id) && door?.holds(comment, hides) != true

/**
 * THE THREAD AS THE READER SEES IT: the comments beside the pages each in its
 * own place in the order, and the hidden people's out, a branch leaving with
 * the comment it hangs from. The copy a page carries wins over one held beside it.
 */
internal fun CommentsUiState.shown(): CommentsUiState {
    if (aside.isEmpty() && hides.entries.isEmpty()) return this
    fun rows(parentId: String?): List<CommentView> {
        val served = served(parentId)
        val ids = served.mapTo(HashSet()) { it.id }
        val order = threadOrder(parentId)
        return aside.filter { it.parentId == parentId && it.comment.id !in ids }
            .fold(served) { rows, held -> rows.withInOrder(held.comment, order) }
            .filterNot(::leaves)
    }
    return copy(
        comments = rows(null),
        replyThreads = replyThreads.mapValues { (parentId, thread) -> thread.copy(items = rows(parentId)) },
    )
}

/** [comment] before the first row that comes after it; past the last row loaded, at the end. */
private fun List<CommentView>.withInOrder(comment: CommentView, order: Comparator<CommentView>): List<CommentView> {
    val at = indexOfFirst { order.compare(comment, it) < 0 }
    return if (at < 0) this + comment else take(at) + comment + drop(at)
}

/** [comment] held beside the pages under [parentId], in place of any copy already held. */
internal fun CommentsUiState.withAside(parentId: String?, comment: CommentView): CommentsUiState =
    copy(aside = aside.filterNot { it.comment.id == comment.id } + AsideComment(parentId, comment))
