// A MENTION IN A COMMENT'S WORDS READS IN `primary` (design/readme.md "The
// thread is two levels deep on screen"; `CommentCard.jsx` `withMentions`), at
// the label-large weight, and is the one unit the long-text law makes of it. A
// tag, and every handle outside a comment's words, keeps its text's own look.

package com.cogra.feature.content

import android.content.ClipboardManager
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.requiredWidth
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.Clipboard
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.withKeyDown
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.NameUnits
import com.cogra.core.designsystem.WORD_JOINER
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.domain.FieldStatus
import com.cogra.domain.ModerationState
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testModeratedField
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w411dp-h891dp")
class CommentMentionsTest {

    @get:Rule
    val compose = createComposeRule()

    private val clipboard = KeptClipboard()

    /** The master's look, read off the theme the content stands in. */
    private lateinit var mention: SpanStyle

    private fun show(content: @Composable () -> Unit) {
        compose.setContent {
            CompositionLocalProvider(LocalClipboard provides clipboard) {
                Cogra2PreviewTheme {
                    mention = SpanStyle(
                        color = MaterialTheme.colorScheme.primary,
                        fontWeight = MaterialTheme.typography.labelLarge.fontWeight,
                    )
                    content()
                }
            }
        }
        compose.waitForIdle()
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    /** Each run of the node's text that wears a look of its own, with that look. */
    private fun SemanticsNodeInteraction.styled(): List<Pair<String, SpanStyle>> {
        val text = fetchSemanticsNode().config[SemanticsProperties.Text].single()
        return text.spanStyles.map { text.text.substring(it.start, it.end) to it.item }
    }

    @Composable
    private fun Body(
        words: String,
        surface: BodySurface = BodySurface.Comment,
        description: String? = null,
        clampLines: Int? = null,
        selectable: Boolean = false,
    ) {
        Box(Modifier.requiredWidth(360.dp)) {
            PostBody(
                content = testModeratedField(words),
                description = description?.let(::testModeratedField),
                attachments = emptyList(),
                attachmentsStatus = FieldStatus.NORMAL,
                moderation = ModerationState.NORMAL,
                testTagPrefix = "t",
                surface = surface,
                collapsed = clampLines != null,
                wordsClampLines = clampLines ?: TEXT_BODY_CLAMP_LINES,
                selectable = selectable,
            )
        }
    }

    // The handle alone: the comma after it, a tag and an email keep the words' look.
    @Test
    fun aMentionInACommentIsPrimaryAtTheLabelWeight() {
        val words = "@ada, ask @tobias about #coast-road or mail sol@example.com"
        show { Body(words) }
        node("t_words").assertTextEquals(words)
        assertThat(node("t_words").styled()).containsExactly("@ada" to mention, "@tobias" to mention).inOrder()
        assertThat(node("t_words").fetchSemanticsNode().config[NameUnits])
            .containsExactly("@ada,", "@tobias", "#coast-road").inOrder()
    }

    @Test
    fun aReplyInTheThreadOpensWithItsMentionInPrimary() {
        show {
            CommentsSheet(
                state = CommentsUiState(loading = false, comments = listOf(testComment("c1", body = REPLY))),
                viewerId = null,
                signedIn = true,
                onDismiss = {},
                onLoadMoreComments = {},
                onAddComment = {},
                onReplyTo = {},
                onEditComment = {},
                onCommentSignedShown = {},
                onLoadMoreReplies = {},
                onReveal = { _, _ -> },
                onOpenActor = {},
                onOpenTopic = {},
                onOpenPost = {},
                onReference = {},
                onLicense = {},
                onSignInOrJoin = {},
            )
        }
        val words = compose.onNodeIn(threadCard("c1"), threadPart("body"), useUnmergedTree = true)
        words.assertTextEquals(REPLY)
        assertThat(words.styled()).containsExactly("@ada" to mention)
    }

    @Test
    fun aCommentCardInAListDrawsItsMentionInPrimary() {
        show {
            CommentFeedCard(
                comment = testComment("c1", body = REPLY),
                target = null,
                node = DataNode("history.commentCard"),
                testTagPrefix = "history_comment_c1",
                revealed = false,
                onReveal = {},
                onOpenTarget = {},
                onOpenPlace = {},
                onReply = {},
                onShare = {},
                onOpenActor = {},
                onOpenTopic = {},
                onOpenPost = {},
                onCite = {},
                onLicense = {},
                onCitedBy = {},
                onOpinions = {},
                stanceControl = { _, _, _ -> },
            )
        }
        val words = node("history.commentCard.body")
        words.assertTextEquals(REPLY)
        assertThat(words.styled()).containsExactly("@ada" to mention)
    }

    // The master colours a comment's words alone: `PostCard.jsx` draws its own through `nameInText`.
    @Test
    fun aHandleInAPostsWordsAndDescriptionKeepsTheirLook() {
        show { Body("Walked it with @ada", BodySurface.Post, description = "Drawn by @tobias") }
        assertThat(node("t_words").styled()).isEmpty()
        assertThat(node("t_description").styled()).isEmpty()
        assertThat(node("t_words").fetchSemanticsNode().config[NameUnits]).containsExactly("@ada")
    }

    @Test
    fun aCommentThatNamesNobodyIsPlain() {
        show { Body("The third headland light is real") }
        assertThat(node("t_words").styled()).isEmpty()
    }

    @Test
    fun aCardsLongCommentStillFoldsAtTwoLines() {
        show { Body(List(30) { "The light goes with @ada" }.joinToString(" "), clampLines = 2) }
        assertThat(node("t_words").getUnclippedBoundsInRoot().height.value).isWithin(1f).of(2 * LINE)
        node("t_opener").assertExists()
    }

    // What the reader copies out of the thread is what was written.
    @OptIn(ExperimentalTestApi::class)
    @Test
    fun aMentionCopiedOutOfACommentIsTheHandleAsWritten() {
        show { Body("@longwalker", selectable = true) }
        node("t_words").performTouchInput { longClick(position = Offset(60f, height / 2f)) }
        compose.waitForIdle()
        node("t_words").performKeyInput { withKeyDown(Key.CtrlLeft) { pressKey(Key.C) } }
        compose.waitForIdle()
        val copied = checkNotNull(clipboard.entry).clipData.getItemAt(0).text.toString()
        assertThat(copied).isNotEmpty()
        assertThat(copied).doesNotContain(WORD_JOINER.toString())
        assertThat("@longwalker").contains(copied)
    }

    private class KeptClipboard : Clipboard {
        var entry: ClipEntry? = null

        override suspend fun getClipEntry(): ClipEntry? = entry

        override suspend fun setClipEntry(clipEntry: ClipEntry?) {
            entry = clipEntry
        }

        override val nativeClipboard: ClipboardManager
            get() = error("the fake clipboard fronts no platform manager")
    }

    private companion object {
        const val REPLY = "@ada the light is real, I have a print of it"

        /** `body-medium`'s line height. */
        const val LINE = 20f
    }
}
