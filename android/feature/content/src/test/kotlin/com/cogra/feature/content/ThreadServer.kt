package com.cogra.feature.content

import com.cogra.domain.ActorRef
import com.cogra.domain.AuthTokens
import com.cogra.domain.CommentPage
import com.cogra.domain.CommentView
import com.cogra.domain.Landing
import com.cogra.domain.Outcome
import com.cogra.domain.Page
import com.cogra.domain.ThreadComment
import com.cogra.domain.hidden.HiddenEntry
import com.cogra.domain.hidden.HiddenPerson
import com.cogra.domain.hidden.HiddenRepository
import com.cogra.domain.hidden.HiddenSet
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.testComment
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import java.io.IOException
import java.time.Instant

/**
 * A server holding threads and who the reader hides, as the API answers them:
 * pages in the thread's order (newest first, a branch oldest first), counts of
 * what the pages carry, any comment by id whoever wrote it.
 *
 * [leavesOut] is the one difference between the API the app meets today and
 * the one it meets next: whether a hidden person's comments, and every reply
 * under one, are in the pages and the counts.
 */
internal class ThreadServer(private val leavesOut: Boolean) : ThrowingContentRepository() {
    private data class Row(val postId: String, val parentId: String?, val comment: CommentView)

    private val rows = mutableListOf<Row>()
    private val held = linkedMapOf<String, HiddenEntry>()

    /** The next [threadDown] thread or branch reads do not answer. */
    var threadDown = 0
    var hidesDown = 0

    /** Holds every page read until it completes; null answers at once. */
    var gate: CompletableDeferred<Unit>? = null

    /** What each read asked: `thread p1`, `branch c1`, `counts a,b`. */
    val asked = mutableListOf<String>()

    /** Adds a comment, each newer than the one before it. */
    fun add(id: String, author: ActorRef, under: String? = null, postId: String = "p1"): ThreadServer = apply {
        val epoch = rows.size + 1
        val comment = testComment(id, author = author, landing = Landing.landed(epoch))
        rows += Row(postId, under, comment.copy(createdAt = Instant.ofEpochSecond(epoch.toLong())))
    }

    fun hideAlready(person: ActorRef, at: Instant = LONG_AGO) {
        held[person.id] = HiddenEntry(HiddenPerson(person.id, person.handle, null, null, redacted = false), at)
    }

    private fun out(row: Row): Boolean = leavesOut && generateSequence(row) { r ->
        rows.firstOrNull { it.comment.id == r.parentId }
    }.any { it.comment.author?.id in held }

    /** In a branch read by its parent's id the parent itself is no bar: only the row's own author is. */
    private fun under(parentId: String): List<Row> =
        rows.filter { it.parentId == parentId && !(leavesOut && it.comment.author?.id in held) }

    private fun CommentView.counted(): CommentView = copy(replyCount = under(id).size)

    private fun page(all: List<CommentView>, first: Int, after: String?): Page<CommentView> {
        val from = all.indexOfFirst { it.id == after } + 1
        val items = all.drop(from).take(first)
        return Page(items.map { it.counted() }, items.lastOrNull()?.id, hasNextPage = from + items.size < all.size)
    }

    private suspend fun answers(): Boolean {
        gate?.await()
        return if (threadDown > 0) {
            threadDown--
            false
        } else {
            true
        }
    }

    override suspend fun comments(
        postId: String,
        first: Int,
        after: String?,
        includePending: Boolean,
    ): Outcome<CommentPage?> {
        asked += "thread $postId"
        // The page is what the server held when it was asked.
        val seen = rows.filter { it.postId == postId && !out(it) }
        val page = page(seen.filter { it.parentId == null }.map { it.comment }.reversed(), first, after)
        return if (answers()) Outcome.Success(CommentPage(page, total = seen.size)) else Outcome.Failed(IOException())
    }

    override suspend fun commentReplies(
        commentId: String,
        first: Int,
        after: String?,
        includePending: Boolean,
    ): Outcome<Page<CommentView>> {
        asked += "branch $commentId"
        val page = page(under(commentId).map { it.comment }, first, after)
        return if (answers()) Outcome.Success(page) else Outcome.Failed(IOException())
    }

    override suspend fun commentParent(commentId: String): Outcome<String?> =
        Outcome.Success(rows.firstOrNull { it.comment.id == commentId }?.parentId)

    override suspend fun threadComment(commentId: String, includePending: Boolean): Outcome<ThreadComment?> =
        Outcome.Success(
            rows.firstOrNull { it.comment.id == commentId }
                ?.let { ThreadComment(it.comment.counted(), it.parentId, it.postId) },
        )

    override suspend fun threadCounts(ids: List<String>): Outcome<Map<String, Int>> {
        asked += "counts ${ids.joinToString(",")}"
        if (!answers()) return Outcome.Failed(IOException())
        return Outcome.Success(
            ids.associateWith { id ->
                rows.count { it.postId == id && !out(it) }.takeIf { it > 0 } ?: under(id).size
            },
        )
    }

    val hiding = object : HiddenRepository {
        override suspend fun hiddenActors(): Outcome<List<HiddenEntry>> = Outcome.Success(held.values.toList())

        override suspend fun hideActor(actor: String, at: Instant?): Outcome<Instant> {
            if (refused()) return Outcome.Failed(IOException())
            val since = at ?: JUST_NOW
            held[actor] = HiddenEntry(HiddenPerson(actor, null, null, null, redacted = false), since)
            return Outcome.Success(since)
        }

        override suspend fun unhideActor(actor: String): Outcome<Unit> {
            if (refused()) return Outcome.Failed(IOException())
            held -= actor
            return Outcome.Success(Unit)
        }
    }

    private fun refused(): Boolean = (hidesDown > 0).also { if (it) hidesDown-- }

    fun hiddenSet(scope: CoroutineScope): HiddenSet =
        HiddenSet(hiding, FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", "me") }, scope)

    companion object {
        val LONG_AGO: Instant = Instant.parse("2026-10-01T00:00:00Z")
        val JUST_NOW: Instant = Instant.parse("2026-12-20T00:00:00Z")
    }
}
