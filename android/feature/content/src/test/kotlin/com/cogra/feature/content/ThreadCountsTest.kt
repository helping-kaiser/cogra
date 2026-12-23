// The comment counts of the cards on screen after a hide (ReplyEntry.md:63).

package com.cogra.feature.content

import android.os.Looper
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import com.cogra.core.designsystem.DataNode
import com.cogra.domain.ActorRef
import com.cogra.domain.hidden.HiddenEntry
import com.cogra.domain.hidden.HiddenPerson
import com.cogra.domain.testing.testComment
import com.cogra.domain.testing.testPost
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import java.time.Duration

@RunWith(RobolectricTestRunner::class)
class ThreadCountsTest {

    @get:Rule
    val compose = createComposeRule()

    private val ada = ActorRef("ada", "ada")
    private val bo = ActorRef("bo", "bo")
    private val person = HiddenPerson(ada.id, ada.handle, null, null, redacted = false)
    private val server = ThreadServer(leavesOut = true).add("c1", bo).add("r1", ada, under = "c1").add("c2", ada)
    private val hidden = server.hiddenSet(CoroutineScope(Dispatchers.Unconfined))
    private val counts by lazy { ThreadCountsViewModel(server, hidden) }

    private val post = testPost("p1").copy(commentCount = 3)
    private val comment = testComment("c1", author = bo).copy(replyCount = 1)

    private fun render(content: @Composable () -> Unit) {
        compose.setContent { ProvideThreadCounts(counts, content) }
        compose.waitForIdle()
    }

    private fun settle(what: () -> Unit) {
        what()
        // The read waits for the cards on screen to settle, on the main looper.
        compose.mainClock.advanceTimeBy(SETTLED_MS)
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(SETTLED_MS))
        compose.waitForIdle()
    }

    private fun hide() = settle { hidden.hide(person, origin = "c2") }

    @Composable
    private fun Count(id: String, served: Int) =
        Text(rememberThreadCount(id, served).toString(), Modifier.testTag("count_$id"))

    /** The stream's rail and a listed comment's branch line move with the hide and back with its Undo. */
    @Test
    fun theCountsOnScreenFollowAHideAndItsUndo() {
        render {
            RailComments(post, DataNode("rail")) {}
            ListedCommentCard(comment, DataNode("replies"), "listed", onOpenReplies = {}) {}
        }
        compose.onNodeWithTag("rail").assertContentDescriptionEquals("3 comments")
        compose.onNodeWithTag("listed_replies", useUnmergedTree = true).assertExists()

        hide()
        compose.onNodeWithTag("rail").assertContentDescriptionEquals("1 comment")
        compose.onNodeWithTag("listed_replies", useUnmergedTree = true).assertDoesNotExist()
        // Every card on screen in one read.
        assertThat(server.asked).hasSize(1)

        settle { hidden.unhide(HiddenEntry(person, ThreadServer.JUST_NOW), origin = "c2") }
        compose.onNodeWithTag("rail").assertContentDescriptionEquals("3 comments")
        compose.onNodeWithTag("listed_replies", useUnmergedTree = true).assertExists()
    }

    /** A post card's count, the feed's and every list's that draws it. */
    @Test
    fun aPostCardsCountFollowsTheHide() {
        render {
            PostCard(
                post = post,
                onClick = {},
                onOpenComments = {},
                onOpenPost = {},
                onOpenActor = {},
                onOpenTopic = {},
                onShare = {},
                viewerId = null,
                onEdit = {},
                onCite = {},
                onReport = {},
                revealed = false,
                onReveal = {},
                stanceControl = { _, _, _ -> },
            )
        }
        hide()
        compose.onNodeWithTag("feed.card.actionRow.comments", useUnmergedTree = true)
            .assertContentDescriptionEquals("1 comment")
    }

    /** The detail's count, over the same post. */
    @Test
    fun theDetailsCountFollowsTheHide() {
        render {
            PostDetailScreen(
                state = PostDetailUiState(loading = false, post = post),
                viewerId = null,
                onRefresh = {},
                onReveal = { _, _ -> },
                onEdit = {},
                onOpenActor = {},
                onOpenPost = {},
                onOpenTopic = {},
                onReference = {},
                onShare = {},
                onBack = {},
            )
        }
        hide()
        compose.onNodeWithTag("postDetail.card.actionRow.comments", useUnmergedTree = true)
            .assertContentDescriptionEquals("1 comment")
    }

    /** Nothing is asked while nothing has changed. */
    @Test
    fun noHideNoRead() {
        render { Count("p1", served = 3) }
        settle {}
        assertThat(server.asked).isEmpty()
    }

    /** A card that comes on screen after the hide, from a list read before it, is counted as it appears. */
    @Test
    fun aCardScrolledInAfterTheHideIsCountedToo() {
        var cards by mutableIntStateOf(0)
        render { if (cards > 0) Count("p1", served = 3) }
        hide()
        assertThat(server.asked).isEmpty()
        cards = 1
        // The card stands first; its read waits for the cards to settle.
        compose.waitForIdle()
        settle {}
        compose.onNodeWithTag("count_p1").assertTextEquals("1")
    }

    /** The list read again serves its own count, which stands over the one read in between. */
    @Test
    fun aLaterReadOfTheListWins() {
        var served by mutableIntStateOf(3)
        render { Count("p1", served) }
        hide()
        compose.onNodeWithTag("count_p1").assertTextEquals("1")
        served = 2
        compose.waitForIdle()
        compose.onNodeWithTag("count_p1").assertTextEquals("2")
    }

    /** A read that does not answer leaves the count as it stood. */
    @Test
    fun anUnansweredReadLeavesTheCount() {
        render { Count("p1", served = 3) }
        server.threadDown = 1
        hide()
        compose.onNodeWithTag("count_p1").assertTextEquals("3")
    }

    private companion object {
        const val SETTLED_MS = 500L
    }
}
