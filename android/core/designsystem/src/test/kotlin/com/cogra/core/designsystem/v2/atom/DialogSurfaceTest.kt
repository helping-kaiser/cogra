package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.material3.Text
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/** The house dialog shell against its master (`DialogSurface`, core/JoinPrompt.jsx). */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class DialogSurfaceTest {

    @get:Rule
    val compose = createComposeRule()

    private var scrim = 0

    private fun show(node: DataNode? = null) {
        compose.setContent {
            Cogra2PreviewTheme {
                DialogSurface(
                    title = "Remove this post?",
                    paragraphs = listOf("First.", "Second."),
                    onScrimPress = { scrim++ },
                    testTag = "dialog",
                    node = node,
                    extra = { Text("Line", modifier = Modifier.testTag("line")) },
                    actions = {
                        CograButton("Remove", {}, kind = ButtonKind.Text, testTag = "remove")
                        CograButton("Keep it", {}, testTag = "keep")
                    },
                )
            }
        }
    }

    private fun widthOf(tag: String): Dp = with(compose.density) {
        compose.onNodeWithTag(tag).fetchSemanticsNode().boundsInRoot.width.toDp()
    }

    /** `min(100vw − 2 × --dialog-inset, --dialog-max-width)`: 320 at 411. */
    @Test
    fun theSurfaceStandsAtTheHouseWidth() {
        show()
        assertThat(widthOf("dialog").value).isWithin(0.5f).of(320f)
    }

    @Test
    fun theBodyStandsSixteenUnderTheTitleAndTheExtraAboveThePair() {
        show()
        val first = compose.onNodeWithText("First.").fetchSemanticsNode().boundsInRoot
        val second = compose.onNodeWithText("Second.").fetchSemanticsNode().boundsInRoot
        val line = compose.onNodeWithTag("line").fetchSemanticsNode().boundsInRoot
        val keep = compose.onNodeWithTag("keep").fetchSemanticsNode().boundsInRoot
        val remove = compose.onNodeWithTag("remove").fetchSemanticsNode().boundsInRoot
        with(compose.density) {
            assertThat((second.top - first.bottom).toDp().value).isWithin(0.5f).of(16f)
            assertThat(line.bottom).isAtMost(keep.top)
        }
        // The pair is end-aligned, the filled answer in the right-hand slot.
        assertThat(keep.left).isAtLeast(remove.right)
    }

    private fun bounds(tag: String) =
        compose.onNodeWithTag(tag, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot

    /**
     * The actions' drawn pills stand `space-6` (24) under the body and the surface's
     * padding (24) under them (JoinPrompt.jsx `DialogSurface`: `marginTop: var(--space-6)`,
     * `padding: var(--space-6)`), not Material's 48 reservation's 28.
     */
    @Test
    fun theActionsStandTwentyFourUnderTheBodyAndAboveTheEdge() {
        show(DataNode("postDetail.dialog"))
        val body = bounds("postDetail.dialog.body")
        val keep = bounds("keep")
        val surface = bounds("postDetail.dialog")
        with(compose.density) {
            assertThat(keep.height.toDp().value).isWithin(0.5f).of(40f)
            assertThat((keep.top - body.bottom).toDp().value).isWithin(0.5f).of(24f)
            assertThat((surface.bottom - keep.bottom).toDp().value).isWithin(0.5f).of(24f)
        }
    }

    /** JoinPrompt.jsx's `step`: under the body, over the line, each 16 apart, the actions still 24 under. */
    @Test
    fun aStepStandsBetweenTheBodyAndTheLine() {
        compose.setContent {
            Cogra2PreviewTheme {
                DialogSurface(
                    title = "Sign out?",
                    paragraphs = listOf("Body."),
                    onScrimPress = {},
                    node = DataNode("d"),
                    step = { Text("Step", modifier = Modifier.testTag("step")) },
                    extra = { Text("Line", modifier = Modifier.testTag("line")) },
                    actions = { CograButton("Keep it", {}, testTag = "keep") },
                )
            }
        }
        val step = bounds("step")
        val line = bounds("line")
        with(compose.density) {
            assertThat((step.top - bounds("d.body").bottom).toDp().value).isWithin(0.5f).of(16f)
            assertThat((line.top - step.bottom).toDp().value).isWithin(0.5f).of(16f)
            assertThat((bounds("keep").top - line.bottom).toDp().value).isWithin(0.5f).of(24f)
        }
    }

    /** JoinPrompt.jsx's `foot`: the last line, directly under the actions and over the padding (24). */
    @Test
    fun aFootIsTheLastLineUnderTheActions() {
        compose.setContent {
            Cogra2PreviewTheme {
                DialogSurface(
                    title = "Join?",
                    paragraphs = listOf("Body."),
                    onScrimPress = {},
                    node = DataNode("d"),
                    actions = { CograButton("Keep it", {}, testTag = "keep") },
                    foot = { Text("Foot", modifier = Modifier.testTag("foot")) },
                )
            }
        }
        val foot = bounds("foot")
        with(compose.density) {
            assertThat((foot.top - bounds("keep").bottom).toDp().value).isWithin(0.5f).of(0f)
            assertThat((bounds("d").bottom - foot.bottom).toDp().value).isWithin(0.5f).of(24f)
        }
    }

    /** `max-height: calc(100vh - 2 * --dialog-inset)`, `overflow-y: auto`: a tall step never costs an answer. */
    @Test
    fun aTallStepKeepsTheInsetAndTheAnswersInReach() {
        var kept = 0
        compose.setContent {
            Cogra2PreviewTheme {
                DialogSurface(
                    title = "Sign out?",
                    paragraphs = listOf("Body."),
                    onScrimPress = {},
                    node = DataNode("d"),
                    step = { Box(Modifier.fillMaxWidth().height(2_000.dp)) },
                    actions = { CograButton("Keep it", { kept++ }, testTag = "keep") },
                )
            }
        }
        with(compose.density) { assertThat(bounds("d").height.toDp().value).isAtMost(891f - 64f) }
        compose.onNodeWithTag("keep").performScrollTo().performClick()
        assertThat(kept).isEqualTo(1)
    }

    /** A pair that wraps keeps the master's `gap: var(--space-2)` between its lines too. */
    @Test
    fun wrappedActionsStandEightApart() {
        compose.setContent {
            Cogra2PreviewTheme {
                DialogSurface(
                    title = "Sign out of this phone?",
                    paragraphs = listOf("Body."),
                    onScrimPress = {},
                    actions = {
                        // Each a full line, so the pair wraps whatever the text measures.
                        CograButton("Make a recovery code", {}, Modifier.fillMaxWidth(), testTag = "a")
                        CograButton("Sign out", {}, Modifier.fillMaxWidth(), kind = ButtonKind.Text, testTag = "b")
                    },
                )
            }
        }
        val a = bounds("a")
        val b = bounds("b")
        with(compose.density) {
            assertThat((b.top - a.bottom).toDp().value).isWithin(0.5f).of(8f)
        }
    }

    /** The drawn box is the layout's; the 48 target stays, answered by Compose's pointer input. */
    @Test
    fun aPressJustAboveTheDrawnPillStillLands() {
        var kept = 0
        compose.setContent {
            Cogra2PreviewTheme {
                DialogSurface(
                    title = "Remove this post?",
                    paragraphs = listOf("First."),
                    onScrimPress = {},
                    actions = { CograButton("Keep it", { kept++ }, testTag = "keep") },
                )
            }
        }
        compose.onNodeWithTag("keep").performTouchInput {
            click(Offset(centerX, with(compose.density) { -3.dp.toPx() }))
        }
        compose.waitForIdle()
        assertThat(kept).isEqualTo(1)
    }

    /** `stacked`: one answer per row, end-aligned, 8 apart, in their order, even where two would share a line. */
    @Test
    fun stackedAnswersStandOnePerRowAtTheEnd() {
        compose.setContent {
            Cogra2PreviewTheme {
                DialogSurface(
                    title = "Three answers?",
                    paragraphs = emptyList(),
                    onScrimPress = {},
                    node = DataNode("d"),
                    stacked = true,
                    actions = {
                        CograButton("A", {}, kind = ButtonKind.Text, testTag = "a")
                        CograButton("B", {}, testTag = "b")
                        CograButton("C", {}, kind = ButtonKind.Text, testTag = "c")
                    },
                )
            }
        }
        val answers = listOf("a", "b", "c").map(::bounds)
        with(compose.density) {
            answers.zipWithNext { over, under ->
                assertThat((under.top - over.bottom).toDp().value).isWithin(0.5f).of(8f)
            }
            answers.forEach { answer ->
                assertThat((bounds("d").right - answer.right).toDp().value).isWithin(0.5f).of(24f)
            }
        }
    }

    /** `body` absent (ShowSensitiveConfirm.jsx): no empty body, the answers 24 under the title. */
    @Test
    fun aDialogWithoutABodyStandsItsAnswersUnderTheTitle() {
        compose.setContent {
            Cogra2PreviewTheme {
                DialogSurface(
                    title = "Title alone?",
                    paragraphs = emptyList(),
                    onScrimPress = {},
                    node = DataNode("d"),
                    actions = { CograButton("Keep it", {}, testTag = "keep") },
                )
            }
        }
        compose.onNodeWithTag("d.body", useUnmergedTree = true).assertDoesNotExist()
        with(compose.density) {
            assertThat((bounds("keep").top - bounds("d.title").bottom).toDp().value).isWithin(0.5f).of(24f)
        }
    }

    @Test
    fun aRegisteredDialogWearsItsNodeAndItsParts() {
        show(DataNode("postDetail.dialog"))
        compose.onNodeWithTag("postDetail.dialog").assertExists()
        compose.onNodeWithTag("postDetail.dialog.title").assertExists()
        compose.onNodeWithTag("postDetail.dialog.body").assertExists()
        compose.onNodeWithTag("dialog").assertDoesNotExist()
    }
}
