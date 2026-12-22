// THE STREAM'S CAPTION FOLD (behavior/Reel.md:67-79; jakob 2026-12-16, points
// 5b and 13), laid out with real glyph metrics: the legacy graphics measure
// every string at zero width, so nothing would ever be cut.

package com.cogra.core.designsystem.v2.media

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.pager.PagerState
import androidx.compose.foundation.pager.VerticalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performSemanticsAction
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.swipeUp
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w411dp-h820dp")
class ReelCaptionTest {

    @get:Rule
    val compose = createComposeRule()

    private var fold by mutableStateOf(0)

    /** :67, :69 — folded, a long title stands on one line and More stands for it, the description short. */
    @Test
    fun aCutTitleAloneRaisesMore() {
        render(title = LONG, description = "Short.")

        assertThat(lines("title")).isEqualTo(1)
        more().assertExists()
    }

    /** :69 — where the title and the description both stand whole, no More. */
    @Test
    fun wholeWordsRaiseNoMore() {
        render(title = "A canoe", description = "Short.")

        more().assertDoesNotExist()
    }

    /** :71, :77 — More unfolds the title onto its lines and reads Less; Less folds it back. */
    @Test
    fun moreUnfoldsTheTitleAndLessFoldsIt() {
        render(title = LONG, description = "Short.")

        toggle()
        assertThat(lines("title")).isGreaterThan(1)
        assertThat(moreText()).isEqualTo("Less")

        toggle()
        assertThat(lines("title")).isEqualTo(1)
        assertThat(moreText()).isEqualTo("More")
    }

    /** :73 — unfolded, the caption holds under its bound; the handle and Less stay in view. */
    @Test
    fun theUnfoldedCaptionHoldsUnderHalfTheStage() {
        render(title = LONG, description = LONG.repeat(8), bound = 200)

        toggle()

        val caption = compose.onNodeWithTag("reel.caption", useUnmergedTree = true).fetchSemanticsNode()
        val density = compose.density.density
        assertThat(caption.boundsInRoot.height).isAtMost(200 * density + 1)
        compose.onNodeWithTag("reel.caption.handle", useUnmergedTree = true).assertExists()
        more().assertExists()
    }

    /** :75 — a drag inside the unfolded caption, to its end and past it, never pages the stream. */
    @Test
    fun aDragInsideTheUnfoldedCaptionNeverPages() {
        lateinit var pager: PagerState
        compose.setContent {
            pager = rememberPagerState { 2 }
            VerticalPager(state = pager, modifier = Modifier.fillMaxSize().testTag("pager")) { at ->
                Box(Modifier.fillMaxSize()) {
                    if (at == 0) {
                        Caption(LONG, LONG.repeat(2), bound = 120, modifier = Modifier.align(Alignment.BottomStart))
                    }
                }
            }
        }
        compose.waitForIdle()
        toggle()

        // One held drag far past the text's end: whatever the column cannot
        // scroll must not move the pager, measured before the finger lifts.
        compose.onNodeWithTag("reel.caption.description", useUnmergedTree = true).performTouchInput {
            down(center)
            repeat(DRAG_STEPS) { moveBy(Offset(0f, -DRAG_STEP)) }
        }
        compose.waitForIdle()
        assertThat(pager.currentPageOffsetFraction).isEqualTo(0f)
        compose.onNodeWithTag("reel.caption.description", useUnmergedTree = true).performTouchInput { up() }
        compose.waitForIdle()
        assertThat(pager.currentPage).isEqualTo(0)

        // A swipe on the stage outside the caption still pages.
        compose.onNodeWithTag("pager").performTouchInput { swipeUp(startY = top + 100f, endY = top + 10f) }
        compose.waitForIdle()
        assertThat(pager.currentPage).isEqualTo(1)
    }

    /** :79 — a swipe to another clip folds the caption back ([ReelCaption]'s foldKey). */
    @Test
    fun anotherClipFoldsTheCaptionBack() {
        render(title = LONG, description = "Short.")
        toggle()
        assertThat(moreText()).isEqualTo("Less")

        fold++
        compose.waitForIdle()

        assertThat(moreText()).isEqualTo("More")
    }

    private fun render(title: String, description: String, bound: Int = 400) {
        compose.setContent { Caption(title, description, bound) }
        compose.waitForIdle()
    }

    @Composable
    private fun Caption(title: String, description: String, bound: Int, modifier: Modifier = Modifier) {
        ReelCaption(
            handle = "mira",
            title = title,
            description = description,
            moreLabel = "More",
            lessLabel = "Less",
            maxHeight = bound.dp,
            foldKey = fold,
            node = DataNode("reel") / "caption",
            modifier = modifier.width(319.dp),
        )
    }

    private fun more() = compose.onNodeWithTag("reel.caption.more", useUnmergedTree = true)

    private fun toggle() {
        compose.onNode(
            hasClickAction() and
                hasAnyAncestor(hasTestTag("reel.caption.more")),
            useUnmergedTree = true,
        ).performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()
    }

    private fun moreText(): String = compose.onNode(
        hasAnyAncestor(hasTestTag("reel.caption.more")) and
            hasClickAction(),
        useUnmergedTree = true,
    ).fetchSemanticsNode().config[SemanticsProperties.Text].joinToString { it.text }

    private fun lines(part: String): Int {
        val results = mutableListOf<TextLayoutResult>()
        compose.onNodeWithTag("reel.caption.$part", useUnmergedTree = true).fetchSemanticsNode()
            .config[SemanticsActions.GetTextLayoutResult].action?.invoke(results)
        return results.first().lineCount
    }

    private companion object {
        const val DRAG_STEPS = 40
        const val DRAG_STEP = 40f
        const val LONG = "The long way home across the bay, from the old pier to the lighthouse and back again"
    }
}
