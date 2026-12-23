package com.cogra.feature.content

import com.cogra.domain.CommentPage
import com.cogra.domain.CommentView
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.repo.ContentRepository
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.update

/**
 * THE OPEN THREAD READ AGAIN WHERE IT STANDS, once the server has taken a hide
 * or an unhide: its pages, every branch the reader opened, and the counts on
 * them (ReplyEntry.md:61, :63; CommentMenu.md:49). Each is read as deep as it
 * was held, so the reader's place and every unfolded branch keep.
 *
 * OLD ROWS AND NEW PAGES NEVER MIX: nothing is written until every read has
 * answered, and then the whole thread is replaced at once. One read that does
 * not answer changes nothing, and the thread stays as it was held.
 */
internal class ThreadReread(
    private val content: ContentRepository,
    private val state: MutableStateFlow<CommentsUiState>,
) {
    /** Reads the thread of [postId] again; false when it stands as it did. */
    suspend fun inPlace(postId: String): Boolean {
        val held = state.value
        val seen = held.shown()
        var total = held.total
        val top = again(held, seen.comments) { after ->
            thread(postId, after, held.includePending)?.let {
                total = it.total
                it.page
            }
        } ?: return false
        val branches = mutableMapOf<String, Page<CommentView>>()
        for ((parentId, branch) in held.replyThreads) {
            // A branch whose first page never arrived has nothing to read again.
            if (branch.unread) continue
            branches[parentId] = again(held, seen.replyThreads.getValue(parentId).items) { after ->
                val read = content.commentReplies(parentId, FEED_PAGE_SIZE, after, held.includePending)
                (read as? Outcome.Success)?.value
            } ?: return false
        }
        val reached = doorsComments(content, held)
        state.update { it.replaced(top, total, branches, reached) }
        return true
    }

    private suspend fun thread(postId: String, after: String?, includePending: Boolean): CommentPage? =
        (content.comments(postId, FEED_PAGE_SIZE, after, includePending) as? Outcome.Success)?.value

    /**
     * One list from its first page down to the last of [rows], what the reader sees
     * of it now, or to its end; null when a page did not arrive. An
     * unhide puts rows between the held ones, so the walk may take
     * [EXTRA_PAGES] more than it held.
     */
    private suspend fun again(
        held: CommentsUiState,
        rows: List<CommentView>,
        read: suspend (after: String?) -> Page<CommentView>?,
    ): Page<CommentView>? {
        val last = rows.lastOrNull { it.author?.id?.let(held.hides::has) != true }?.id
        var walked = read(null) ?: return null
        var pages = 1
        val most = rows.size / FEED_PAGE_SIZE + EXTRA_PAGES
        fun covered() = last == null || walked.items.any { it.id == last }
        while (walked.hasNextPage && !covered() && pages < most) {
            pages++
            val next = read(walked.endCursor) ?: return null
            walked = next.copy(items = walked.items.appendPage(next.items) { it.id })
        }
        return walked
    }

    private companion object {
        const val EXTRA_PAGES = 10
    }
}

/** The next page of one comment's branch, in its turn: read on from the branch as it stands then. */
internal suspend fun readBranch(
    content: ContentRepository,
    state: MutableStateFlow<CommentsUiState>,
    commentId: String,
) {
    val s = state.value
    val seeded = s.replyThreads[commentId] ?: ReplyThread()
    val outcome = content.commentReplies(commentId, FEED_PAGE_SIZE, seeded.endCursor, s.includePending)
    val branch = when (outcome) {
        is Outcome.Success -> ReplyThread(
            items = seeded.items.appendPage(outcome.value.items) { c -> c.id },
            endCursor = outcome.value.endCursor,
            hasMore = outcome.value.hasNextPage,
        )
        else -> seeded.copy(loading = false, failed = true)
    }
    state.update { it.copy(replyThreads = it.replyThreads + (commentId to branch)) }
}

/**
 * The comments beside the pages that the thread's door reached, each read
 * again by id; one that did not answer stands as it was held.
 */
internal suspend fun doorsComments(content: ContentRepository, held: CommentsUiState): List<AsideComment> =
    held.aside.filter { it.comment.id in held.door?.chain.orEmpty() }.map { reached ->
        val read = content.threadComment(reached.comment.id, held.includePending)
        reached.copy(comment = (read as? Outcome.Success)?.value?.comment ?: reached.comment)
    }

/**
 * The thread as it was just read: [top] and [branches] in place of the held
 * lists. A hidden person's rows that the reads leave out stay beside the pages,
 * so an Undo has them at once and a failed one still has its row to say so on.
 */
private fun CommentsUiState.replaced(
    top: Page<CommentView>,
    total: Int,
    branches: Map<String, Page<CommentView>>,
    reached: List<AsideComment>,
): CommentsUiState {
    val threads = replyThreads.mapValues { (parentId, branch) ->
        branches[parentId]?.let {
            // A further page asked for meanwhile still comes, after this.
            ReplyThread(it.items, it.endCursor, it.hasNextPage, branch.loading, branch.failed)
        } ?: branch
    }
    val carried = (top.items + threads.values.flatMap { it.items }).mapTo(HashSet()) { it.id }
    val before = comments.map { AsideComment(null, it) } +
        replyThreads.flatMap { (parentId, branch) -> branch.items.map { AsideComment(parentId, it) } }
    val out = (aside + before).filter { it.comment.author?.id?.let(hides::has) == true }
    return copy(
        comments = top.items,
        total = total,
        transportFault = null,
        endCursor = top.endCursor,
        hasMore = top.hasNextPage,
        replyThreads = threads,
        aside = (reached + out).filter { it.comment.id !in carried }.distinctBy { it.comment.id },
    )
}
