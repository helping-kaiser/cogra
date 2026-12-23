package com.cogra.feature.content

import com.cogra.domain.CommentView
import com.cogra.domain.Outcome
import com.cogra.domain.repo.ContentRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update

/**
 * THE THREAD OPENS LANDED ON THE COMMENT (jakob 2026-10-01; Saved.md). A
 * reply sits behind its parent's collapsed count, and its top-level ancestor
 * may be pages down the thread, so the landing walks the chain up, pages the
 * thread until the top of it arrives, unfolds each branch on the way down and
 * then the comment's own (ReplyEntry.md:41). Each step is bounded: a chain it
 * cannot finish lands on the deepest comment it could open. web's twin is the
 * sheet's landing effect (`comments-sheet.tsx`).
 *
 * A COMMENT NO PAGE SERVES IS READ BY ID AND STOOD IN ITS PLACE
 * (ReplyEntry.md:67, :69): a hidden person's is out of every page, the reached
 * comment's and the parent's it hangs from alike. Its place is the one the
 * thread's order gives it (:11, :13), so the paging stops where the order has
 * passed it. The door is written down with the chain ([ThreadDoor]): what it
 * reached stands, and that person's other comments stay out (:71).
 *
 * It writes the [CommentsViewModel]'s own state, so the thread it pages and
 * the branches it unfolds are the ones the sheet shows.
 */
internal class CommentLanding(
    private val content: ContentRepository,
    private val state: MutableStateFlow<CommentsUiState>,
    /** Runs a read of the thread bound now, in its turn among the thread's other reads. */
    private val onThread: (suspend (postId: String) -> Unit) -> Unit,
    /** Unfolds one comment's branch, within that turn. */
    private val unfold: suspend (commentId: String) -> Unit,
) {
    private var landedOn: String? = null

    fun landOn(commentId: String) {
        if (landedOn == commentId) return
        landedOn = commentId
        // In its turn: the thread's own first read lands before anything is paged on top of it.
        onThread { postId ->
            val chain = ancestry(commentId)
            state.update { it.copy(door = ThreadDoor(chain.toSet()).knowing(it.hides)) }
            if (state.value.transportFault == null && standChain(postId, chain)) {
                state.update { it.copy(landingAt = chain.first()) }
            }
        }
    }

    /** The list scrolled to the landing. */
    fun done() = state.update { it.copy(landingAt = null) }

    /**
     * Unfolds the branches down to a comment no page serves, once a fresh read
     * has replaced the thread and folded them: the reader has no other way to it,
     * its parent's count leaving it out (ReplyEntry.md:63).
     */
    suspend fun unfoldAgain() {
        val chain = state.value.door?.chain?.toList() ?: return
        if (state.value.aside.none { it.comment.id in chain }) return
        chain.dropLast(1).forEach { if (it !in state.value.replyThreads) nextBranchPage(it) }
    }

    /** Stands [chain] from the top level down; false when not even its top could stand. */
    private suspend fun standChain(postId: String, chain: List<String>): Boolean {
        if (!stand(postId, null, chain.first())) return false
        for (at in 0 until chain.size - 1) {
            if (!stand(postId, chain[at], chain[at + 1])) return true
        }
        val reached = state.value.standing(chain.last())
        if (reached != null && reached.replyCount > 0 && reached.id !in state.value.replyThreads) unfold(reached.id)
        return true
    }

    /** The comment and its ancestors, top-level first, as far up as [LANDING_DEPTH]. */
    private suspend fun ancestry(commentId: String): List<String> {
        val chain = ArrayDeque(listOf(commentId))
        var parent = (content.commentParent(commentId) as? Outcome.Success)?.value
        while (parent != null && chain.size < LANDING_DEPTH) {
            chain.addFirst(parent)
            parent = (content.commentParent(parent) as? Outcome.Success)?.value
        }
        return chain
    }

    /**
     * Stands [id] in [parentId]'s list, the top level when null: paged to where
     * it is served or where its place has been passed, and there read by id and
     * held beside the pages. False when it is neither served nor hangs there: a
     * comment is never stood where it does not belong.
     */
    private suspend fun stand(postId: String, parentId: String?, id: String): Boolean {
        fun served() = state.value.served(parentId).any { it.id == id }
        if (parentId != null && !state.value.unfolded(parentId) && nextBranchPage(parentId) == null) return false
        if (served()) return true
        val read = (content.threadComment(id, state.value.includePending) as? Outcome.Success)?.value
        val own = read?.takeIf { it.postId == postId && it.parentId == parentId }?.comment
        var pages = 1
        while (!served() && !passed(parentId, own) && pages < LANDING_PAGES) {
            pages++
            if (nextPage(postId, parentId) != true) break
        }
        if (served()) return true
        if (own == null) return false
        state.update { it.withAside(parentId, own) }
        return true
    }

    /** Whether the rows loaded under [parentId] already reach past [comment]'s place. */
    private fun passed(parentId: String?, comment: CommentView?): Boolean {
        val last = state.value.served(parentId).lastOrNull() ?: return false
        return comment != null && threadOrder(parentId).compare(comment, last) < 0
    }

    /**
     * The next page of the thread, or of [parentId]'s branch, read and appended:
     * true when one came, false when there is none left, null when it did not arrive.
     */
    private suspend fun nextPage(postId: String, parentId: String?): Boolean? =
        if (parentId == null) nextThreadPage(postId) else nextBranchPage(parentId)

    private suspend fun nextThreadPage(postId: String): Boolean? {
        val s = state.value
        if (!s.hasMore) return false
        val outcome = content.comments(postId, FEED_PAGE_SIZE, s.endCursor, s.includePending)
        val page = (outcome as? Outcome.Success)?.value?.page ?: return null
        state.update {
            it.copy(
                comments = it.comments.appendPage(page.items) { c -> c.id },
                endCursor = page.endCursor,
                hasMore = page.hasNextPage,
            )
        }
        return true
    }

    private suspend fun nextBranchPage(parentId: String): Boolean? {
        val s = state.value
        val branch = s.replyThreads[parentId]?.takeUnless { it.unread }
        if (branch != null && !branch.hasMore) return false
        val outcome = content.commentReplies(parentId, FEED_PAGE_SIZE, branch?.endCursor, s.includePending)
        val page = (outcome as? Outcome.Success)?.value ?: return null
        val longer = ReplyThread(
            items = branch?.items.orEmpty().appendPage(page.items) { c -> c.id },
            endCursor = page.endCursor,
            hasMore = page.hasNextPage,
        )
        state.update { it.copy(replyThreads = it.replyThreads + (parentId to longer)) }
        return true
    }

    private companion object {
        /** How far up a chain the landing walks. */
        const val LANDING_DEPTH = 16

        /** How many pages a landing reads, of the thread or of one branch, before it settles. */
        const val LANDING_PAGES = 10
    }
}
