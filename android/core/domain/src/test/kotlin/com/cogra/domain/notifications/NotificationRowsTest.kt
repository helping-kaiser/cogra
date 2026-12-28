package com.cogra.domain.notifications

import com.cogra.domain.FieldStatus
import com.cogra.domain.ModeratedField
import com.cogra.domain.ModerationState
import com.cogra.domain.RemovalAgent
import com.cogra.domain.saved.SavedNode
import com.cogra.domain.saved.ThreadPost
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import org.junit.Test
import java.time.Instant

/** What a notification row says and where it lands (Notifications.md:5-45); web's twin is `row-content.test.ts`. */
class NotificationRowsTest {
    private fun text(value: String?, status: FieldStatus = FieldStatus.NORMAL) = ModeratedField(value, status)

    private val thread = ThreadPost(
        id = "p1",
        title = text("Salt maps of the coast road"),
        content = text("words"),
        mimeTypes = emptyList(),
        authorHandle = "me",
    )

    private fun post(id: String, title: String?, content: String = "Some words") = SavedNode.Post(
        id = id,
        title = text(title),
        description = text(null),
        content = text(content),
        mimeTypes = emptyList(),
        moderation = ModerationState.NORMAL,
        sensitiveReason = null,
        authorHandle = "ada",
    )

    private fun comment(id: String, words: String) = SavedNode.Comment(
        id = id,
        content = text(words),
        mimeTypes = emptyList(),
        moderation = ModerationState.NORMAL,
        sensitiveReason = null,
        authorHandle = "tobias",
        post = thread,
    )

    private fun row(
        kind: NotificationKind,
        subject: NotificationSubject? = null,
        context: NotificationContext? = null,
        pair: NotificationPair? = null,
        actor: NotificationActor = NotificationActor("a1", "ada", text("Ada Okonkwo"), null),
    ) = Notification(
        id = "n1",
        kind = kind,
        createdAt = Instant.parse("2026-10-14T10:00:00Z"),
        readAt = null,
        actor = actor,
        subject = subject,
        context = context,
        pair = pair,
        applicationId = null,
    )

    @Test
    fun `each kind reads its drawn sentence`() {
        val sentences = mapOf(
            NotificationKind.COMMENT to "@ada commented on your post",
            NotificationKind.REPLY to "@ada replied to your comment",
            NotificationKind.PROFILE_OPINION to "@ada gave an opinion on you",
            NotificationKind.MENTION to "@ada mentioned you",
            NotificationKind.CITATION to "@ada cited your post",
            NotificationKind.APPLICATION_APPROVABLE to "@ada is ready for your approval",
            NotificationKind.INVITE_LANDED to "@ada landed through your vouch",
            NotificationKind.APPLICATION_APPROVED to "@ada approved your application",
            NotificationKind.APPLICATION_REJECTED to "@ada closed your application",
            NotificationKind.PROFILE_OPINION_WITHDRAWN to "@ada walked back their opinion on you",
        )
        sentences.forEach { (kind, sentence) -> assertThat(notificationRow(row(kind)).title).isEqualTo(sentence) }
        // NT-G3(b): a citation of the reader's comment.
        assertThat(notificationRow(row(NotificationKind.CITATION, context = NotificationContext.Comment("c9"))).title)
            .isEqualTo("@ada cited your comment")
    }

    @Test
    fun `comment and reply rows carry the words that arrived`() {
        val words = comment("c1", "The third headland light is real —\nI have a print.")
        val got = notificationRow(row(NotificationKind.REPLY, NotificationSubject.Content(words)))
        assertThat(got.second).isEqualTo("The third headland light is real — I have a print.")
        // NT-G3(c): a wordless comment carries no second line.
        val wordless = row(NotificationKind.COMMENT, NotificationSubject.Content(comment("c2", "")))
        assertThat(notificationRow(wordless).second).isNull()
    }

    @Test
    fun `mention and citation rows read in the carrying title`() {
        val carrying = NotificationSubject.Content(post("p2", "Salt maps of the coast road"))
        val titled = row(NotificationKind.MENTION, carrying)
        assertThat(notificationRow(titled).second).isEqualTo("in Salt maps of the coast road")
        val untitled = row(
            NotificationKind.CITATION,
            NotificationSubject.Content(post("p3", null, "Sunday at the tide market\nmore words")),
        )
        assertThat(notificationRow(untitled).second).isEqualTo("in Sunday at the tide market")
    }

    /** Notifications.md:25: a standing comment that carries it reads its own first words, never `in <title>`. */
    @Test
    fun `mention and citation rows a standing comment carries read its first words`() {
        listOf(NotificationKind.MENTION, NotificationKind.CITATION).forEach { kind ->
            val got = notificationRow(
                row(kind, NotificationSubject.Content(comment("c2", "Look at this, @me —\nthe third light."))),
            )
            assertWithMessage("%s", kind).that(got.second).isEqualTo("Look at this, @me — the third light.")
        }
        // NT-G3(d): a sensitive comment's reason stands in its words' place, as on the comment row.
        val sensitive = comment("c3", "words").copy(moderation = ModerationState.SENSITIVE, sensitiveReason = "Gore")
        val sensitiveRow = notificationRow(row(NotificationKind.MENTION, NotificationSubject.Content(sensitive)))
        assertThat(sensitiveRow.second).isEqualTo("Gore")
        // NT-G3(c): a wordless comment carries no second line.
        val wordless = notificationRow(row(NotificationKind.CITATION, NotificationSubject.Content(comment("c4", ""))))
        assertThat(wordless.second).isNull()
    }

    @Test
    fun `the opinion row wears the face with no digits and no second line`() {
        val opinion = notificationRow(
            row(
                NotificationKind.PROFILE_OPINION,
                pair = NotificationPair(0.4, 0.5),
                actor = NotificationActor("a1", "sol", text("Sol"), "https://media/sol.jpg"),
            ),
        )
        assertThat(opinion.disc).isEqualTo(NotificationDisc.Face(0.4, 0.5))
        assertThat(opinion.second).isNull()
        assertThat(opinion.title).doesNotContainMatch("\\d")
    }

    // Notifications.md:35: 🤷 where a picture would go, no digits, no second line —
    // even for an actor with a picture, and whatever pair the record says.
    @Test
    fun `the withdrawal row wears the walked back face with no digits and no second line`() {
        val withdrawn = notificationRow(
            row(
                NotificationKind.PROFILE_OPINION_WITHDRAWN,
                pair = NotificationPair(-0.4, -0.5),
                actor = NotificationActor("a1", "sol", text("Sol"), "https://media/sol.jpg"),
            ),
        )
        assertThat(withdrawn.title).isEqualTo("@sol walked back their opinion on you")
        assertThat(withdrawn.disc).isEqualTo(NotificationDisc.WalkedBack)
        assertThat(withdrawn.second).isNull()
        assertThat(withdrawn.title).doesNotContainMatch("\\d")
    }

    @Test
    fun `the approvable row wears the monogram never a picture`() {
        val ready = notificationRow(
            row(
                NotificationKind.APPLICATION_APPROVABLE,
                actor = NotificationActor("a1", "rafa", text("Rafa"), "https://media/rafa.jpg"),
            ),
        )
        assertThat(ready.disc).isEqualTo(NotificationDisc.Monogram("rafa"))
    }

    @Test
    fun `a deleted actor reads a deleted account with the reserved disc`() {
        val gone = notificationRow(
            row(NotificationKind.COMMENT, actor = NotificationActor("a1", "", text(null, FieldStatus.REDACTED), null)),
        )
        assertThat(gone.title).isEqualTo("A deleted account commented on your post")
        assertThat(gone.disc).isEqualTo(NotificationDisc.Redacted)
        assertThat(gone.deleted).isTrue()
    }

    /**
     * A removed post as the wire serves it: every payload field REDACTED,
     * whoever removed it (an author's `removeContent`, an account deletion's
     * sweep, a passed moderation verdict — the tombstone redacts alike); a
     * moderated one may also carry its verdict's state.
     */
    private fun removedPost(moderation: ModerationState, handle: String?, deleted: Boolean) = SavedNode.Post(
        id = "p2",
        title = text(null, FieldStatus.REDACTED),
        description = text(null, FieldStatus.REDACTED),
        content = text(null, FieldStatus.REDACTED),
        mimeTypes = emptyList(),
        moderation = moderation,
        sensitiveReason = null,
        authorHandle = handle,
        authorDeleted = deleted,
    )

    private val removers = mapOf(
        "its author" to ModerationState.NORMAL,
        "the account's deletion" to ModerationState.NORMAL,
        "moderation" to ModerationState.ILLEGAL,
    )

    private val carried = listOf(NotificationKind.MENTION, NotificationKind.CITATION)

    /** Notifications.md:31: `in @mira's removed post`, never the title; a pointer names no remover. */
    @Test
    fun `a mention or citation carried by a removed post points at its author for every remover`() {
        removers.forEach { (by, state) ->
            carried.forEach { kind ->
                val got = notificationRow(row(kind, NotificationSubject.Content(removedPost(state, "mira", false))))
                assertWithMessage("%s removed by %s", kind, by).that(got.second).isEqualTo("in @mira's removed post")
            }
        }
    }

    /** Notifications.md:15: the piece went with its deleted account. */
    @Test
    fun `a mention or citation carried by a deleted account's removed post names a deleted account`() {
        removers.forEach { (by, state) ->
            carried.forEach { kind ->
                val got = notificationRow(row(kind, NotificationSubject.Content(removedPost(state, "mira", true))))
                assertWithMessage("%s removed by %s", kind, by).that(got.second)
                    .isEqualTo("in a deleted account's removed post")
            }
        }
    }

    /** No law names a pointer without an author: the removal's words stand. */
    @Test
    fun `a removed post whose author does not resolve keeps the removal words`() {
        val orphan = removedPost(ModerationState.NORMAL, null, false)
        val got = notificationRow(row(NotificationKind.CITATION, NotificationSubject.Content(orphan)))
        assertThat(got.second).isEqualTo("Removed by its author")
        val cogras = removedComment(RemovalAgent.PLATFORM).copy(authorHandle = null)
        assertThat(notificationRow(row(NotificationKind.MENTION, NotificationSubject.Content(cogras))).second)
            .isEqualTo("Removed under the platform's rules")
    }

    private fun removedComment(by: RemovalAgent?) =
        comment("c3", "x").copy(content = text(null, FieldStatus.REDACTED), removedBy = by)

    /** Notifications.md:21: a removed comment's or reply's row reads the mark's first line by who removed it. */
    @Test
    fun `a removed comment's row reads its mark by who removed it`() {
        val marks = mapOf(
            RemovalAgent.AUTHOR to "Removed by its author",
            RemovalAgent.ACCOUNT to "Removed by its author",
            RemovalAgent.MODERATION to "Removed under the platform's rules",
            RemovalAgent.PLATFORM to "Removed under the platform's rules",
            null to "Removed by its author",
        )
        listOf(NotificationKind.COMMENT, NotificationKind.REPLY).forEach { kind ->
            marks.forEach { (by, mark) ->
                val got = notificationRow(row(kind, NotificationSubject.Content(removedComment(by))))
                assertWithMessage("%s removed by %s", kind, by).that(got.second).isEqualTo(mark)
            }
        }
        // A removal mark served over words still standing reads the mark, never the words.
        val marked = comment("c5", "still here").copy(removedBy = RemovalAgent.MODERATION)
        assertThat(notificationRow(row(NotificationKind.COMMENT, NotificationSubject.Content(marked))).second)
            .isEqualTo("Removed under the platform's rules")
    }

    /** Notifications.md:29: `in @tobias's removed comment`, never its words, whoever removed it. */
    @Test
    fun `a mention or citation carried by a removed comment points at its author for every remover`() {
        listOf(NotificationKind.MENTION, NotificationKind.CITATION).forEach { kind ->
            (RemovalAgent.entries + null).forEach { by ->
                val got = notificationRow(row(kind, NotificationSubject.Content(removedComment(by))))
                assertWithMessage("%s removed by %s", kind, by).that(got.second)
                    .isEqualTo("in @tobias's removed comment")
            }
        }
    }

    /** Notifications.md:29: once the comment's author's account is gone, `in a deleted account's removed comment`. */
    @Test
    fun `a mention or citation carried by a deleted account's removed comment names a deleted account`() {
        val gone = removedComment(RemovalAgent.ACCOUNT).copy(authorDeleted = true)
        listOf(NotificationKind.MENTION, NotificationKind.CITATION).forEach { kind ->
            assertWithMessage("%s", kind).that(notificationRow(row(kind, NotificationSubject.Content(gone))).second)
                .isEqualTo("in a deleted account's removed comment")
        }
    }

    /** No law names a pointer without an author: the removal's words, as the post's pointer keeps them. */
    @Test
    fun `a removed comment whose author does not resolve keeps the removal words`() {
        val unknown = removedComment(RemovalAgent.AUTHOR).copy(authorHandle = null)
        assertThat(notificationRow(row(NotificationKind.MENTION, NotificationSubject.Content(unknown))).second)
            .isEqualTo("Removed by its author")
    }

    @Test
    fun `rows land where the board sends them`() {
        assertThat(notificationRow(row(NotificationKind.REPLY, NotificationSubject.Content(comment("c7", "x")))).target)
            .isEqualTo(NotificationTarget.Comment("p1", "c7"))
        assertThat(notificationRow(row(NotificationKind.MENTION, NotificationSubject.Content(post("p2", "A")))).target)
            .isEqualTo(NotificationTarget.Post("p2"))
        val people = listOf(
            NotificationKind.PROFILE_OPINION,
            // Notifications.md:59: the profile of the person who walked it back.
            NotificationKind.PROFILE_OPINION_WITHDRAWN,
            NotificationKind.INVITE_LANDED,
            NotificationKind.APPLICATION_APPROVED,
        )
        people.forEach { kind ->
            assertThat(notificationRow(row(kind)).target).isEqualTo(NotificationTarget.Person("ada"))
        }
        assertThat(notificationRow(row(NotificationKind.APPLICATION_APPROVABLE)).target)
            .isEqualTo(NotificationTarget.Invites)
        // NT-G4 (a): the reader's own feed as it stands.
        assertThat(notificationRow(row(NotificationKind.APPLICATION_REJECTED)).target)
            .isEqualTo(NotificationTarget.OwnFeed)
    }

    @Test
    fun `back returns to the bells root with its label`() {
        assertThat(BellRoot.FEED.backLabel).isEqualTo("Back to feed")
        assertThat(BellRoot.EXPLORE.backLabel).isEqualTo("Back to Explore")
        assertThat(BellRoot.WALLET.backLabel).isEqualTo("Back to Wallet")
        assertThat(BellRoot.PROFILE.backLabel).isEqualTo("Back to your profile")
    }
}
