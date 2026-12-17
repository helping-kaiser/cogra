// The Saved list's client side (api-spec.md `User.bookmarks`, `setBookmark`,
// `removeBookmark`; saved-surface packet): the reader's private keep of
// posts, comments and people. L2 viewer state — never a graph record and
// never a signed act. web's twin is `web/src/lib/api/saved-api.ts`.

package com.cogra.domain.saved

import com.cogra.domain.CommentView
import com.cogra.domain.ModeratedField
import com.cogra.domain.ModerationState
import com.cogra.domain.Outcome
import com.cogra.domain.PostView
import com.cogra.domain.ProfileView
import com.cogra.domain.RemovalAgent
import java.time.Instant

/** The Saved list over the contract. */
interface SavedRepository {
    /**
     * Keeps [node] — now, or at [at], an Undo restoring a removed row's own
     * time. Succeeds with when it is kept; keeping a kept node changes nothing.
     */
    suspend fun setBookmark(node: String, at: Instant?): Outcome<Instant>

    /** Drops [node]; dropping one not kept is a success. */
    suspend fun removeBookmark(node: String): Outcome<Unit>

    /**
     * The page of the reader's own Saved list after [after], newest first by
     * save time. Success(null) when there is no signed-in reader.
     *
     * A non-null [query] narrows the list on the server by the one search law
     * — sectioned, people then content, newest save first inside a section —
     * and pages it on cursors of its own: [after] must come from a page read
     * with the same [query] and [peopleAlone].
     *
     * [peopleAlone] is `See all profiles`' narrowing (SavedSearch.md:17): the
     * same query over the saved people alone (`kinds: [USER]`), every one.
     */
    suspend fun savedPage(query: String?, after: String?, peopleAlone: Boolean = false): Outcome<SavedPage?>
}

/** One page of the Saved list. */
data class SavedPage(
    val entries: List<SavedEntry>,
    val endCursor: String?,
    val hasNextPage: Boolean,
    /**
     * More saved people match than the people section serves: the server
     * served three and the `See all profiles` door stands (SavedSearch.md:7).
     * False when the section stands whole.
     */
    val hasMorePeople: Boolean = false,
)

/** One kept thing, and when the reader kept it — the list's order and Undo's restore time. */
data class SavedEntry(val card: SavedCard, val bookmarkedAt: Instant) {
    val id: String get() = card.id
}

/**
 * SAVED IS A FEED (Saved.md, round 12): each kept thing as its kind's own
 * live feed card reads it — a post as the feed card's [PostView], a comment as
 * the thread's [CommentView] plus what its head row names, a person as the
 * profile's [ProfileView].
 */
sealed interface SavedCard {
    val id: String

    data class Post(val post: PostView) : SavedCard {
        override val id: String get() = post.id
    }

    data class Comment(
        val comment: CommentView,
        /** What the comment answers — its head row; null when nothing resolves. */
        val target: CommentTarget?,
        /** The thread's root post: where the card's doors land. */
        val threadPostId: String?,
        /** That post's title — what a search reads the comment through. */
        val threadPostTitle: ModeratedField?,
    ) : SavedCard {
        override val id: String get() = comment.id
    }

    data class Person(val profile: ProfileView) : SavedCard {
        override val id: String get() = profile.id
    }
}

/** What a comment answers, as its card's head row names it. */
sealed interface CommentTarget {
    val id: String

    data class Post(
        override val id: String,
        val title: ModeratedField,
        val content: ModeratedField,
        val mimeTypes: List<String>,
        /** The cover, or a clip's still; null with none to show. */
        val coverUrl: String?,
        val authorHandle: String?,
        val moderation: ModerationState,
        /** Any of the payload's fields went: the post was removed. */
        val removed: Boolean,
        /** Who removed it (`Post.removal.by`); null where no mark was served. */
        val removedBy: RemovalAgent? = null,
    ) : CommentTarget

    data class Comment(
        override val id: String,
        val content: ModeratedField,
        val authorHandle: String?,
        /** The comment was removed (`Comment.removal`, or its words went). */
        val removed: Boolean = false,
        /** Who removed it (`Comment.removal.by`); null where no mark was served. */
        val removedBy: RemovalAgent? = null,
    ) : CommentTarget
}

/** A minimal kept node — what a notification row draws from. */
sealed interface SavedNode {
    val id: String

    data class Post(
        override val id: String,
        val title: ModeratedField,
        val description: ModeratedField,
        val content: ModeratedField,
        /** The gallery's media types, in order: what names an untitled media post. */
        val mimeTypes: List<String>,
        val moderation: ModerationState,
        val sensitiveReason: String?,
        val authorHandle: String?,
        /** The author's account was deleted: a pointer names `a deleted account`, never the handle. */
        val authorDeleted: Boolean = false,
    ) : SavedNode

    data class Comment(
        override val id: String,
        val content: ModeratedField,
        val mimeTypes: List<String>,
        val moderation: ModerationState,
        val sensitiveReason: String?,
        val authorHandle: String?,
        /** The post the comment's thread hangs under (`Comment.post`); null when none resolves. */
        val post: ThreadPost?,
        /** Who removed it (`Comment.removal.by`); null where no mark was served. */
        val removedBy: RemovalAgent? = null,
        /** The author's account was deleted: a pointer names `a deleted account`, never the handle. */
        val authorDeleted: Boolean = false,
    ) : SavedNode

    data class Person(
        override val id: String,
        val handle: String,
        val displayName: ModeratedField,
        val bio: ModeratedField,
        val avatarUrl: String?,
    ) : SavedNode
}

/** A comment's thread post, as much of it as names it. */
data class ThreadPost(
    val id: String,
    val title: ModeratedField,
    val content: ModeratedField,
    val mimeTypes: List<String>,
    val authorHandle: String?,
)
