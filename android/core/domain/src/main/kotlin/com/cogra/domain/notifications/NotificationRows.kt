// WHAT A NOTIFICATION ROW SAYS AND WHERE IT LANDS (Notifications.md;
// copy-voice; packet notifications-list §6.2-§6.3). A pure reading of one row
// into the row's slots and a destination — web's twin is
// `web/src/lib/notifications/row-content.ts`, rule for rule.
//
// - THE SENTENCE, one per kind, the actor's handle its subject. A deleted
//   actor reads `A deleted account …` and wears the reserved disc (design
//   digest items 18, 56a).
// - THE SECOND LINE: a comment's or a reply's words, its removal mark by who
//   removed it once it went; `in <title>` for a mention or a citation a post
//   carries, `in @mira's removed post` once that post was removed; a carrying
//   comment's own first words, `in @tobias's removed comment` once it went;
//   nothing else.
// - THE DISC: the opinion row wears the opinion's face, the withdrawal row 🤷;
//   the approvable row the applicant's monogram, never a picture; every other
//   row the actor's picture, else their monogram.
// - THE TAP: a comment row lands on its comment in the thread (Saved's comment
//   landing); a mention or citation opens the post that carries it; a person
//   row opens that person's profile; the application rows open Invites and
//   the reader's own feed.
//
// THE NT-G3 / NT-G4 BRANCHES ship the packet's recommended defaults and are
// marked where they apply (packet §17): they are design's to confirm.

package com.cogra.domain.notifications

import com.cogra.domain.RemovalAgent
import com.cogra.domain.removal.REMOVED_BY_AUTHOR
import com.cogra.domain.removal.REMOVED_BY_THE_PLATFORM
import com.cogra.domain.removal.removalMark
import com.cogra.domain.saved.SavedNode
import com.cogra.domain.saved.oneLine
import com.cogra.domain.saved.postTitle
import com.cogra.domain.saved.redacted
import com.cogra.domain.saved.sensitiveReason
import com.cogra.domain.saved.text

/** NotificationsEmpty.md:3, verbatim. */
const val NOTIFICATIONS_EMPTY =
    "Nothing here yet. Comments, replies, citations, mentions and opinions on you arrive here as they " +
        "happen, along with what becomes of your invites and your own application."

/** The prose name a deleted actor takes inside a sentence (design digest item 18). */
const val DELETED_ACTOR_PROSE = "A deleted account"

/** The roots a bell stands on, each with the back arrow's words (Notifications.md:71). */
enum class BellRoot(val backLabel: String) {
    FEED("Back to feed"),
    EXPLORE("Back to Explore"),
    WALLET("Back to Wallet"),
    PROFILE("Back to your profile"),
}

/** What fills a row's disc, by the board's precedence for each kind. */
sealed interface NotificationDisc {
    data class Picture(val url: String, val name: String) : NotificationDisc

    data class Monogram(val name: String) : NotificationDisc

    /** The record's face; [severed] says which `(0, 0)` it would be (`Record.severed`). */
    data class Face(val directed: Double, val interest: Double, val severed: Boolean? = null) : NotificationDisc

    /** 🤷 where the opinion's face would be: a stance walked back (Notifications.md:35). */
    data object WalkedBack : NotificationDisc

    data object Redacted : NotificationDisc
}

/** Where a row's tap lands. */
sealed interface NotificationTarget {
    data class Post(val postId: String) : NotificationTarget

    /** The thread opens over [postId], landed on [commentId]. */
    data class Comment(val postId: String, val commentId: String) : NotificationTarget

    data class Person(val handle: String) : NotificationTarget

    /** Invites, as the application now stands, with no notice that it moved on. */
    data object Invites : NotificationTarget

    /** The reader's own feed (NT-G4 recommendation (a)). */
    data object OwnFeed : NotificationTarget
}

data class NotificationRowContent(
    val title: String,
    val second: String?,
    val disc: NotificationDisc,
    /** The actor's handle is gone and the sentence names a deleted account. */
    val deleted: Boolean,
    /** Null when nothing resolves to land on. */
    val target: NotificationTarget?,
)

fun notificationRow(row: Notification): NotificationRowContent {
    val deleted = row.actor.displayName.redacted()
    val subject = if (deleted) DELETED_ACTOR_PROSE else "@${row.actor.handle}"
    val name = row.actor.displayName.text().ifEmpty { row.actor.handle }
    return NotificationRowContent(
        title = "$subject ${predicate(row)}",
        second = secondLine(row),
        disc = discOf(row, deleted, name),
        deleted = deleted,
        target = destination(row),
    )
}

/** The sentence's tail per kind (Notifications.md:11). */
private fun predicate(row: Notification): String = when (row.kind) {
    NotificationKind.COMMENT -> "commented on your post"
    NotificationKind.REPLY -> "replied to your comment"
    NotificationKind.PROFILE_OPINION -> "gave an opinion on you"
    NotificationKind.PROFILE_OPINION_WITHDRAWN -> "walked back their opinion on you"
    NotificationKind.MENTION -> "mentioned you"
    // NT-G3(b): a citation of the reader's comment reads `cited your comment`.
    NotificationKind.CITATION ->
        if (row.context is NotificationContext.Comment) "cited your comment" else "cited your post"
    NotificationKind.APPLICATION_APPROVABLE -> "is ready for your approval"
    NotificationKind.INVITE_LANDED -> "landed through your vouch"
    NotificationKind.APPLICATION_APPROVED -> "approved your application"
    NotificationKind.APPLICATION_REJECTED -> "closed your application"
    NotificationKind.UNKNOWN -> "did something"
}

private fun contentOf(row: Notification): SavedNode? = (row.subject as? NotificationSubject.Content)?.node

/**
 * The second line. A comment's or a reply's row (Notifications.md:19, :21): a
 * removed comment reads the removal mark's first line by who removed it —
 * AUTHOR and ACCOUNT `Removed by its author`, a passed proposal or CoGra
 * `Removed under the platform's rules`; with no mark served, the author's
 * line. A standing one carries its words.
 */
private fun secondLine(row: Notification): String? = when (row.kind) {
    NotificationKind.COMMENT, NotificationKind.REPLY -> (contentOf(row) as? SavedNode.Comment)?.let { comment ->
        if (comment.removed) removalMark(comment.removedBy) ?: REMOVED_BY_AUTHOR else commentWords(comment)
    }
    NotificationKind.MENTION, NotificationKind.CITATION -> contentOf(row)?.let(::carryingLine)
    else -> null
}

/** The comment was removed: its words went, or a removal mark was served (`Comment.removal`). */
private val SavedNode.Comment.removed: Boolean get() = content.redacted() || removedBy != null

/**
 * A standing comment's words as a second line: one line of them, a sensitive
 * comment's reason in their place (NT-G3(d)), and nothing for a wordless one
 * (NT-G3(c)).
 */
private fun commentWords(comment: SavedNode.Comment): String? =
    sensitiveReason(comment.moderation, comment.sensitiveReason)
        ?: oneLine(comment.content.text()).takeIf { it.isNotEmpty() }

/** `in <title>` of the piece that carries a mention or a citation. */
private fun carryingLine(node: SavedNode): String? = when (node) {
    is SavedNode.Post -> if (node.title.redacted() || node.content.redacted()) {
        removedPostPointer(node)
    } else {
        "in ${postTitle(node.title, node.content, node.mimeTypes, node.authorHandle)}"
    }
    is SavedNode.Comment -> commentCarryingLine(node)
    else -> null
}

/**
 * The pointer to a removed post that carries a mention or a citation: its
 * author by handle, or a deleted account once the account is gone, and never
 * its title (Notifications.md:15, :31; copy-voice *Naming a removed or deleted
 * thing*). A pointer names no remover, so an author's, an account's and a
 * moderator's removal read alike. A post whose author does not resolve keeps
 * the removal's words: the law names no pointer without an author.
 */
private fun removedPostPointer(post: SavedNode.Post): String = when {
    post.authorDeleted -> "in a deleted account's removed post"
    post.authorHandle != null -> "in @${post.authorHandle}'s removed post"
    else -> REMOVED_BY_AUTHOR
}

/**
 * A comment carrying a mention or a citation (Notifications.md:25, :29): a
 * standing one reads its own first words; a removed one points at its author
 * by handle, or a deleted account once the account is gone, never its words,
 * whoever removed it. A removed comment whose author does not resolve keeps
 * the removal's words, as the post's pointer does: CoGra's removal the
 * platform's line, never the author's.
 */
private fun commentCarryingLine(node: SavedNode.Comment): String? = when {
    !node.removed -> commentWords(node)
    node.authorDeleted -> "in a deleted account's removed comment"
    node.authorHandle != null -> "in @${node.authorHandle}'s removed comment"
    node.removedBy == RemovalAgent.PLATFORM -> REMOVED_BY_THE_PLATFORM
    else -> REMOVED_BY_AUTHOR
}

private fun destination(row: Notification): NotificationTarget? = when (row.kind) {
    NotificationKind.COMMENT, NotificationKind.REPLY -> when (val node = contentOf(row)) {
        is SavedNode.Comment -> commentTarget(node)
        // A comment that no longer resolves: the reader's own post, which carries the thread.
        else -> (row.context as? NotificationContext.Post)?.let { NotificationTarget.Post(it.id) }
    }
    NotificationKind.MENTION, NotificationKind.CITATION -> when (val node = contentOf(row)) {
        is SavedNode.Post -> NotificationTarget.Post(node.id)
        // NT-G3(a): the citing comment, in its thread.
        is SavedNode.Comment -> commentTarget(node)
        else -> null
    }
    NotificationKind.PROFILE_OPINION,
    NotificationKind.PROFILE_OPINION_WITHDRAWN,
    NotificationKind.INVITE_LANDED,
    NotificationKind.APPLICATION_APPROVED,
    -> NotificationTarget.Person(row.actor.handle)
    // Invites has no per-application focus yet: it opens on the reader's queue.
    NotificationKind.APPLICATION_APPROVABLE -> NotificationTarget.Invites
    // NT-G4 (a): the reader's own feed as it now stands, with no notice.
    NotificationKind.APPLICATION_REJECTED -> NotificationTarget.OwnFeed
    NotificationKind.UNKNOWN -> null
}

private fun commentTarget(node: SavedNode.Comment): NotificationTarget =
    node.post?.let { NotificationTarget.Comment(it.id, node.id) } ?: NotificationTarget.Post(node.id)

private fun discOf(row: Notification, deleted: Boolean, name: String): NotificationDisc {
    if (deleted) return NotificationDisc.Redacted
    if (row.kind == NotificationKind.PROFILE_OPINION && row.pair != null) {
        return NotificationDisc.Face(row.pair.directed, row.pair.interest, row.pair.severed)
    }
    // The opinion row's sibling: 🤷 where the opinion's face would be.
    if (row.kind == NotificationKind.PROFILE_OPINION_WITHDRAWN) return NotificationDisc.WalkedBack
    // The applicant has no Profile to carry a picture until the approval lands.
    if (row.kind == NotificationKind.APPLICATION_APPROVABLE) return NotificationDisc.Monogram(row.actor.handle)
    return row.actor.avatarUrl?.let { NotificationDisc.Picture(it, name) } ?: NotificationDisc.Monogram(name)
}
