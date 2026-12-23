// LONG TEXT A PERSON TYPED NEVER COVERS ANOTHER ELEMENT (design/readme.md §13;
// jakob 2026-12-21, long-text audit, Q1): a handle or a tag in a post's words,
// a comment's words, a description, a title, a bio or a reply seal's summary is
// one unit, whole on the next line or cut past a full one, while the node
// speaks what was written. Measured on a 360dp phone under NATIVE graphics, the
// only mode whose text metrics carry a width claim.

package com.cogra.feature.content

import android.content.ClipboardManager
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.requiredWidth
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.Clipboard
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.withKeyDown
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.height
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.NameLineHandle
import com.cogra.core.designsystem.NameUnits
import com.cogra.core.designsystem.WORD_JOINER
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.domain.FieldStatus
import com.cogra.domain.ModerationState
import com.cogra.domain.history.TagCardTopic
import com.cogra.domain.history.TaggedGlimpse
import com.cogra.domain.testing.testModeratedField
import com.cogra.domain.testing.testPost
import com.cogra.domain.testing.testProfile
import com.cogra.feature.content.reply.ReplySealStepBody
import com.cogra.feature.content.reply.ReplyStep
import com.cogra.feature.content.reply.ReplyTarget
import com.cogra.feature.content.reply.ReplyTargetKind
import com.cogra.feature.content.reply.ReplyWizardState
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.time.Instant

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w360dp-h800dp")
class LongTextContentTest {

    @get:Rule
    val compose = createComposeRule()

    private val clipboard = KeptClipboard()

    private fun show(width: Int = 360, content: @Composable () -> Unit) {
        compose.setContent {
            CompositionLocalProvider(LocalClipboard provides clipboard) {
                Cogra2PreviewTheme { Box(Modifier.requiredWidth(width.dp)) { content() } }
            }
        }
        compose.waitForIdle()
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    /** The units [tag] holds whole, as written; null where its text is plain. */
    private fun units(tag: String): List<String>? = node(tag).fetchSemanticsNode().config.getOrNull(NameUnits)

    private fun assertHolds(tag: String, written: String, vararg units: String) {
        node(tag).assertTextEquals(written)
        assertThat(units(tag)).containsExactlyElementsIn(units).inOrder()
    }

    @Composable
    private fun Body(
        words: String,
        description: String? = null,
        collapsed: Boolean = true,
        selectable: Boolean = false,
    ) {
        PostBody(
            content = testModeratedField(words),
            description = description?.let(::testModeratedField),
            attachments = emptyList(),
            attachmentsStatus = FieldStatus.NORMAL,
            moderation = ModerationState.NORMAL,
            testTagPrefix = "t",
            collapsed = collapsed,
            selectable = selectable,
        )
    }

    // -- A post's and a comment's words, and the description --

    @Test
    fun aPostsWordsAndDescriptionHoldTheirHandlesAndTagsWhole() {
        show { Body("Walked it with $HANDLE, for $TAG.", "Drawn by $HANDLE") }
        assertHolds("t_words", "Walked it with $HANDLE, for $TAG.", "$HANDLE,", "$TAG.")
        assertHolds("t_description", "Drawn by $HANDLE", HANDLE)
    }

    @Test
    fun aUnitWiderThanTheLineIsCutAndTheWordsStayOnTheirLines() {
        show(width = 160) { Body("Ask $HANDLE") }
        // `Ask` and the cut handle under it: two lines, where a broken handle took three.
        assertThat(node("t_words").getUnclippedBoundsInRoot().height.value).isWithin(1f).of(2 * LINE)
        node("t_words").assertTextEquals("Ask $HANDLE")
    }

    @Test
    fun aClampStillFoldsWordsThatHoldAUnit() {
        val long = List(60) { "The road runs along the coast with $HANDLE" }.joinToString(" ")
        show { Body(long) }
        assertThat(node("t_words").getUnclippedBoundsInRoot().height.value).isWithin(1f).of(18 * LINE)
        node("t_opener").assertExists()
        assertThat(units("t_words")).isNotEmpty()
    }

    @Test
    fun wordsThatFitShowNoOpener() {
        show { Body("With $HANDLE") }
        compose.onAllNodesWithTag("t_opener", useUnmergedTree = true).assertCountEquals(0)
    }

    // What the reader copies is what was written: no joiner leaves with it.
    @OptIn(ExperimentalTestApi::class)
    @Test
    fun aHandleCopiedOutOfTheWordsIsTheHandleAsWritten() {
        show { Body("@longwalker", collapsed = false, selectable = true) }
        assertThat(units("t_words")).containsExactly("@longwalker")
        node("t_words").performTouchInput { longClick(position = Offset(60f, height / 2f)) }
        compose.waitForIdle()
        node("t_words").performKeyInput { withKeyDown(Key.CtrlLeft) { pressKey(Key.C) } }
        compose.waitForIdle()
        val copied = checkNotNull(clipboard.entry).clipData.getItemAt(0).text.toString()
        assertThat(copied).isNotEmpty()
        assertThat(copied).doesNotContain(WORD_JOINER.toString())
        assertThat("@longwalker").contains(copied)
    }

    // -- The title on the post's own page --

    @Test
    fun theDetailTitleHoldsItsHandleWhole() {
        show {
            PostDetailScreen(
                state = PostDetailUiState(loading = false, post = testPost("p1", title = "A walk with $HANDLE")),
                viewerId = null,
                onRefresh = {},
                onReveal = { _, _ -> },
                onEdit = {},
                onSwapToNewer = {},
                onOpenActor = {},
                onOpenPost = {},
                onOpenTopic = {},
                onReference = {},
                onShare = {},
                onBack = {},
            )
        }
        assertHolds("postDetail.card.title", "A walk with $HANDLE", HANDLE)
    }

    // -- The post that did not land --

    @Test
    fun thePostThatDidNotLandNamesItsTitleWithTheHandleWhole() {
        show {
            FeedScreen(
                state = FeedUiState(loading = false),
                onRefresh = {},
                onLoadMore = {},
                onOpenPost = {},
                onOpenActor = {},
                onOpenTopic = {},
                expiredLabel = "A walk with $HANDLE",
            )
        }
        assertThat(units("feed.didntLand.body").orEmpty().single()).startsWith(HANDLE)
    }

    // -- The person card's bio --

    @Test
    fun theProfileCardsBioHoldsItsHandleWholeOnTwoLines() {
        val bio = "Walks the coast road with $HANDLE and draws every map of it by hand, one headland at a time, " +
            "until the last of them is drawn"
        show {
            ProfileFeedCard(
                profile = testProfile(id = "u1", handle = "ada", bio = bio),
                node = DataNode("saved") / "profileCard",
                testTagPrefix = "saved",
                viewerId = null,
                onOpen = {},
                onShare = {},
                stanceControl = { _, _, _ -> },
            )
        }
        assertHolds("saved.profileCard.bio", bio, HANDLE)
        assertThat(node("saved.profileCard.bio").getUnclippedBoundsInRoot().height.value).isWithin(1f).of(2 * LINE)
    }

    // -- The reply seal's summary, which carries the answered thing's title --

    @Test
    fun theReplySealsSummaryHoldsTheHandleInTheTitleItAnswers() {
        val state = ReplyWizardState(
            target = ReplyTarget("post-1", ReplyTargetKind.Post, "A walk with $HANDLE", "The light", "ada"),
            body = "The light is real.",
            step = ReplyStep.Seal,
        )
        show {
            Column {
                ReplySealStepBody(
                    state = state,
                    onOpenSheet = {},
                    onAddTag = {},
                    onCite = {},
                    onTuneReference = {},
                    onRemoveReference = {},
                )
            }
        }
        assertThat(units("reply_seal_summary")).containsExactly(HANDLE)
        node("reply_seal_summary").assertTextEquals("${state.sealSummary}.")
    }

    // -- The tag card's one-line glimpse: the handle yields, the count stays --

    @Test
    fun theTagCardsGlimpseCutsTheHandleAndKeepsTheCount() {
        val now = Instant.parse("2026-10-05T10:00:00Z")
        fun thing(id: String) = TaggedGlimpse(id, false, "A long walk", null, false, HANDLE.drop(1), now)
        show {
            TagFeedCard(
                topic = TagCardTopic("h1", testModeratedField("saltmaps"), listOf(thing("p1"), thing("p2"))),
                node = DataNode("history") / "tagCard",
                actions = TagCardActions(onOpen = {}, onCompose = {}, onShare = {}, stance = { _, _ -> }),
                through = emptyList(),
                now = now,
            )
        }
        val by = node("history.tagCard.glimpse.by")
        by.assertTextEquals("$HANDLE · and 1 more")
        assertThat(by.fetchSemanticsNode().config.getOrNull(NameLineHandle)).isEqualTo(HANDLE)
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
        /** The longest handle an account can hold: 30 characters. */
        val HANDLE = "@" + "w".repeat(30)
        const val TAG = "#coast-road-and-headlands"

        /** `body-medium`'s line height. */
        const val LINE = 20f
    }
}
