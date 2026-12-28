package com.cogra.feature.content

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.SemanticsPropertiesAndroid
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.unit.dp
import androidx.media3.common.util.UnstableApi
import com.cogra.core.designsystem.StanceFault
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.media.VideoSound
import com.cogra.core.designsystem.v2.media.VideoStage
import com.cogra.domain.ActorRef
import com.cogra.domain.FieldStatus
import com.cogra.domain.MediaAssetView
import com.cogra.domain.PostView
import com.cogra.domain.Removal
import com.cogra.domain.RemovalAgent
import com.cogra.domain.removal.marked
import com.cogra.domain.removal.payloadRemoved
import com.cogra.domain.score.Standing
import com.cogra.domain.testing.testModeratedField
import com.cogra.domain.testing.testPost
import com.google.common.truth.Truth.assertThat
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.time.Instant

/**
 * THE STREAM'S RAIL AND MENU (`behavior/Reel.md:105-109`, `:191-249`;
 * `ReelMenu.md`), bound to the registered `reel.rail.*` and `reel.menuSheet.*`
 * ids. The opinion control is the system's own in the app; here a stand-in
 * that raises the fault a failed hold would, so the rail's own rules are what
 * is under test.
 */
@UnstableApi
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h820dp")
class ReelRailTest {

    @get:Rule
    val compose = createComposeRule()

    private val calls = Calls()

    @After
    fun tearDown() {
        VideoStage.release()
        VideoSound.reset()
    }

    /** Reel.md:105 — author, opinion, comments, share, score, ⋮, top to bottom. */
    @Test
    fun theRailReadsInItsRuledOrder() {
        render()

        val order = listOf("author", "stance", "comments", "share", "score:moved", "menu").map { top("reel.rail.$it") }
        assertThat(order).isInOrder()
    }

    /** Reel.md:229 — the comments door wears its count and raises the thread over the clip. */
    @Test
    fun theCommentsDoorCountsAndRaisesTheThread() {
        render()

        compose.onNodeWithTag("reel.rail.comments", useUnmergedTree = true)
            .assertContentDescriptionEquals("2 comments")
            .performSemanticsAction(SemanticsActions.OnClick)

        assertThat(calls.comments).containsExactly("a")
    }

    /** Reel.md:235 — the share is named for what it shares. */
    @Test
    fun theShareIsNamed() {
        render()

        compose.onNodeWithTag("reel.rail.share", useUnmergedTree = true)
            .assertContentDescriptionEquals("Share this post")
    }

    /** Reel.md:107, ReelMenu.md:3, :7, :13 — the ⋮ raises the reader's menu, no Share row, the clip stopped. */
    @Test
    fun theMenuRaisesTheReadersRowsAndStopsTheClip() {
        render()
        compose.runOnIdle { VideoStage.rendered(clipUrl("a")) }

        compose.onNodeWithTag("reel.rail.menu", useUnmergedTree = true)
            .assertContentDescriptionEquals("More on this post")
            .performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()

        assertThat(rows())
            .containsExactly("save", "cite", "hide", "citedBy", "opinions", "license", "report")
            .inOrder()
        assertThat(VideoStage.holding?.player?.playWhenReady ?: false).isFalse()
    }

    /** ReelMenu.md:9 — on the reader's own clip the own menu's rows, no Hide and no Report. */
    @Test
    fun theOwnClipsMenuCarriesTheOwnRows() {
        render(viewerId = "actor-mira")

        openMenu()

        assertThat(rows())
            .containsExactly("save", "cite", "edit", "markSensitive", "remove", "citedBy", "opinions", "license")
            .inOrder()
    }

    /** The menu sheet is a window of its own, and it surfaces its registered ids itself. */
    @Test
    fun theMenuSheetSurfacesItsIds() {
        render()

        openMenu()
        compose.onNode(
            hasTestTag("reel.menuSheet.report") and
                hasAnyAncestor(SemanticsMatcher.expectValue(SemanticsPropertiesAndroid.TestTagsAsResourceId, true)),
            useUnmergedTree = true,
        ).assertExists()
    }

    /** ReelMenu.md:17, :19 — the reading rows carry their totals in the post page's words. */
    @Test
    fun theReadingRowsCarryTheirCounts() {
        render(counts = StreamCounts(opinions = 6, citedBy = 3))

        openMenu()

        row("opinions").assertTextEquals("6 opinions on this post")
        row("citedBy").assertTextEquals("Cited by 3")
    }

    /** ReelMenu.md:17 — one opinion reads in the singular. */
    @Test
    fun oneOpinionReadsSingular() {
        render(counts = StreamCounts(opinions = 1, citedBy = 0))

        openMenu()

        row("opinions").assertTextEquals("1 opinion on this post")
    }

    /** ReelMenu.md:21, :23 — at zero, or before the reads answer, the rows keep their plain words. */
    @Test
    fun atZeroTheRowsKeepTheirWords() {
        render(counts = StreamCounts(opinions = 0, citedBy = 0))

        openMenu()

        row("opinions").assertTextEquals("Opinions on this")
        row("citedBy").assertTextEquals("Cited by")
    }

    /** ReelMenu.md:15-23 — the counts are read for the clip on the stage. */
    @Test
    fun theCountsAreReadForTheClipOnTheStage() {
        render()

        assertThat(calls.countsRead).containsExactly("a")
    }

    /** Reel.md:195, :197 — a hold that did not sign says so on reel.snackbar with Retry, never beside the face. */
    @Test
    fun aHoldThatDidNotSignSaysSoOnTheSnackbar() {
        render()

        tapStance()
        compose.waitUntil(timeoutMillis = 5_000) {
            compose.onAllNodes(hasText("That didn't sign."), useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
        }
        compose.onNode(hasText("Retry"), useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()

        assertThat(calls.retried).isEqualTo(1)
    }

    /** Reel.md:203 — the write rule's refusal reads the limit line, no Retry. */
    @Test
    fun theWriteRulesRefusalReadsTheLimit() {
        render(fault = StanceFault.WriteRule)

        tapStance()
        compose.waitUntil(timeoutMillis = 5_000) {
            compose.onAllNodes(hasText("Signing limit reached for now."), useUnmergedTree = true)
                .fetchSemanticsNodes().isNotEmpty()
        }
        assertThat(compose.onAllNodes(hasText("Retry"), useUnmergedTree = true).fetchSemanticsNodes()).isEmpty()
    }

    /** ReelMenu.md:71 — a removal taken stands its mark in the clip's place, the rail staying, the discs gone. */
    @Test
    fun aRemovedClipStandsItsMarkInPlace() {
        render(removed = true)

        compose.onNodeWithTag("reel.stage.removalMark", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("reel.rail.author", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("reel.soundDisc", useUnmergedTree = true).assertDoesNotExist()
        compose.onNodeWithTag("reel.seekLine", useUnmergedTree = true).assertDoesNotExist()
    }

    /** ReelMenu.md:47 — every clip hidden: the stream stays, `Nothing here yet.`, the back disc its way out. */
    @Test
    fun everyClipHiddenStandsTheEmptyStage() {
        render(clips = emptyList())

        compose.onNodeWithTag("reel.stage.empty.title", useUnmergedTree = true).assertTextEquals("Nothing here yet.")
        compose.onNodeWithTag("reel.backDisc", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("reel.rail", useUnmergedTree = true).assertDoesNotExist()
    }

    /** ReelMenu.md:43, :69, :41 — a hidden person's clips leave, a removal marks, an edit's fresh read shows. */
    @Test
    fun theHeldClipsStandAsTheyAreNow() {
        val session = StreamSession.open(listOf(clip("a"), clip("b", author = "ada"), clip("c")), "b", false)
        val now = Removal(Instant.EPOCH, RemovalAgent.AUTHOR)
        val edited = clip("c").copy(title = testModeratedField("Edited c"))

        val shown = session.shown(
            edited = mapOf("c" to edited),
            marks = mapOf("a" to now),
            hides = { author, _ -> author == "actor-ada" },
        )

        assertThat(shown.clips.map { it.id }).containsExactly("a", "c").inOrder()
        assertThat(shown.clips.first().payloadRemoved).isTrue()
        assertThat(shown.clips.last().title.value).isEqualTo("Edited c")
    }

    private class Calls {
        val comments = mutableListOf<String>()
        val countsRead = mutableListOf<String>()
        var retried = 0
    }

    private fun row(name: String) = compose.onNodeWithTag("reel.menuSheet.$name")

    private fun tapStance() {
        compose.onNodeWithTag("reel.rail.stance", useUnmergedTree = true)
            .performSemanticsAction(SemanticsActions.OnClick)
    }

    private fun openMenu() {
        compose.onNodeWithTag("reel.rail.menu", useUnmergedTree = true).performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()
    }

    /** The menu sheet's rows, by their registered names, in the order they stand. */
    private fun rows(): List<String> = compose.onAllNodes(
        SemanticsMatcher("a menu row") {
            it.config.getOrNull(SemanticsProperties.TestTag)?.startsWith("reel.menuSheet.") == true &&
                it.config.getOrNull(SemanticsProperties.TestTag) != "reel.menuSheet.dragHandle"
        },
        useUnmergedTree = true,
    ).fetchSemanticsNodes()
        .sortedBy { it.boundsInRoot.top }
        .mapNotNull { it.config.getOrNull(SemanticsProperties.TestTag)?.removePrefix("reel.menuSheet.") }

    private fun top(tag: String): Float =
        compose.onNodeWithTag(tag, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot.top

    private fun render(
        viewerId: String? = null,
        counts: StreamCounts? = null,
        fault: StanceFault? = null,
        removed: Boolean = false,
        clips: List<PostView>? = null,
    ) {
        val held = clips ?: listOf("a", "b").map { clip(it) }
        // A removal taken while the stream stands: the held clip takes its mark after the stream opened on it.
        val marks = if (removed) held.associate { it.id to Removal(Instant.EPOCH, RemovalAgent.AUTHOR) } else emptyMap()
        val session = if (held.isEmpty()) {
            StreamSession(emptyList(), start = 0, originHasMore = false)
        } else {
            StreamSession.open(held, "a", false).let { it.copy(clips = it.clips.map { clip -> clip.marked(marks) }) }
        }
        val acts = StreamActs(
            viewerId = viewerId,
            onOpenComments = { calls.comments += it },
            onEdit = {},
            onCite = {},
            onRequireAccount = null,
            onOpenCitingPost = {},
            onOpenPerson = {},
            counts = { counts },
            readCounts = { calls.countsRead += it },
            stance = { _, node, onFault ->
                Box(
                    Modifier
                        .size(48.dp)
                        .dataNode(node)
                        .clickable {
                            onFault(fault ?: StanceFault.DidntSign { calls.retried++ })
                        },
                )
            },
        )
        compose.setContent {
            ReelScreen(
                session = session,
                originBusy = false,
                standing = { Standing.Dash },
                revealed = { false },
                onReveal = {},
                onWantMore = {},
                onSeen = {},
                onSeenCheckpoint = {},
                doors = ReelDoors(onBack = {}, onOpenProfile = {}, onOpenTrace = {}),
                acts = acts,
            )
        }
        compose.waitForIdle()
    }

    private fun clip(id: String, author: String = "mira"): PostView = testPost(id).copy(
        title = testModeratedField("Clip $id"),
        content = testModeratedField(null),
        author = ActorRef(id = "actor-$author", handle = author, displayName = author),
        commentCount = 2,
        attachments = listOf(
            MediaAssetView(
                id = "m-$id",
                url = clipUrl(id),
                altText = null,
                status = FieldStatus.NORMAL,
                aspectRatio = 9f / 16f,
                mimeType = "video/mp4",
                durationMs = 8_000,
            ),
        ),
    )

    private fun clipUrl(id: String) = "https://example.invalid/$id.mp4"
}
