package com.cogra.core.designsystem.v2.media

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ChatBubble
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Share
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.click
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * THE RAIL'S UNSEEN 48dp TARGETS (`Reel.md:297`, jakob 2026-12-21, point 41):
 * the author, the share and the ⋮ answer through a 48dp target centred on what
 * they draw, and no item of the rail moves from its drawn place.
 *
 * The rail stands over a stage that takes a tap of its own, as the stream's
 * does: Compose widens a small target only where nothing else is hit, so a
 * press beside an item is the stage's unless the item's own target reaches it.
 */
@Config(qualifiers = "w411dp-h891dp")
@RunWith(RobolectricTestRunner::class)
class ReelRailTargetsTest {

    @get:Rule
    val compose = createComposeRule()

    private val pressed = mutableListOf<String>()

    @Test
    fun `every item stands where the master draws it`() {
        show()
        // ReelRail.jsx: a 56 column at gap 16; the disc 44, a glyph item 6 + 28 + 6.
        val rail = bounds("rail")
        assertThat(rail.width).isWithin(HALF).of(px(56f))
        assertDrawn(AUTHOR, top = 0f, width = 44f, height = 44f)
        assertDrawn(SHARE, top = 60f, width = 56f, height = 40f)
        assertDrawn(MENU, top = 116f, width = 56f, height = 40f)
        assertThat(bounds(slot(COMMENTS)).top - rail.top).isWithin(HALF).of(px(172f))
        assertThat(rail.bottom).isWithin(HALF).of(bounds(slot(COMMENTS)).bottom)
    }

    @Test
    fun `the author answers at 48 around its 44 disc`() {
        show()
        val disc = bounds(slot(AUTHOR))
        pressAt(Offset(disc.center.x, disc.top - px(1f)))
        pressAt(Offset(disc.center.x, disc.bottom + px(1f)))
        pressAt(Offset(disc.left - px(1f), disc.center.y))
        pressAt(Offset(disc.right + px(1f), disc.center.y))
        assertThat(pressed).isEqualTo(List(4) { AUTHOR })
    }

    @Test
    fun `the share answers at 48 around its 40 item`() = answersAboveAndBelow(SHARE)

    @Test
    fun `the menu answers at 48 around its 40 item`() = answersAboveAndBelow(MENU)

    @Test
    fun `a press past the 48 is the stage's`() {
        show()
        listOf(AUTHOR to 3f, SHARE to 5f, MENU to 5f).forEach { (item, past) ->
            val drawn = bounds(slot(item))
            pressAt(Offset(drawn.center.x, drawn.top - px(past)))
            pressAt(Offset(drawn.center.x, drawn.bottom + px(past)))
        }
        assertThat(pressed).isEqualTo(List(6) { STAGE })
    }

    private fun answersAboveAndBelow(item: String) {
        show()
        val drawn = bounds(slot(item))
        pressAt(Offset(drawn.center.x, drawn.top - px(3f)))
        pressAt(Offset(drawn.center.x, drawn.bottom + px(3f)))
        assertThat(pressed).isEqualTo(List(2) { item })
    }

    /** The item's place in the rail, and its control centred on that place. */
    private fun assertDrawn(item: String, top: Float, width: Float, height: Float) {
        val rail = bounds("rail")
        val place = bounds(slot(item))
        assertThat(place.top - rail.top).isWithin(HALF).of(px(top))
        assertThat(place.width).isWithin(HALF).of(px(width))
        assertThat(place.height).isWithin(HALF).of(px(height))
        assertThat(place.center.x).isWithin(HALF).of(rail.center.x)
        assertThat(bounds(item).center).isEqualTo(place.center)
    }

    private fun show() {
        compose.setContent {
            Cogra2PreviewTheme {
                Box(Modifier.fillMaxSize()) {
                    Box(Modifier.fillMaxSize().clickable { pressed += STAGE })
                    ReelRail(Modifier.align(Alignment.Center), DataNode("rail")) {
                        Slot(AUTHOR) {
                            ReelRailAuthor("Mira", null, { pressed += AUTHOR }, node = DataNode(AUTHOR))
                        }
                        Slot(SHARE) {
                            ReelRailItem("Share", Icons.Filled.Share, { pressed += SHARE }, node = DataNode(SHARE))
                        }
                        Slot(MENU) {
                            ReelRailItem("Menu", Icons.Filled.MoreVert, { pressed += MENU }, node = DataNode(MENU))
                        }
                        Slot(COMMENTS) {
                            ReelRailItem(
                                label = "3 comments",
                                glyph = Icons.Filled.ChatBubble,
                                onClick = { pressed += COMMENTS },
                                count = "3",
                                node = DataNode(COMMENTS),
                            )
                        }
                    }
                }
            }
        }
        compose.waitForIdle()
    }

    /** What the rail lays out for the item, which an unseen target never grows. */
    @Composable
    private fun Slot(item: String, content: @Composable () -> Unit) = Box(Modifier.testTag(slot(item))) { content() }

    private fun slot(item: String) = "slot.$item"

    private fun bounds(tag: String): Rect =
        compose.onNodeWithTag(tag, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot

    private fun px(dp: Float): Float = with(compose.density) { dp.dp.toPx() }

    private fun pressAt(at: Offset) {
        compose.onRoot().performTouchInput { click(at) }
        compose.waitForIdle()
    }

    private companion object {
        const val STAGE = "stage"
        const val AUTHOR = "rail.author"
        const val SHARE = "rail.share"
        const val MENU = "rail.menu"
        const val COMMENTS = "rail.comments"
        const val HALF = 0.5f
    }
}
