// A PERSON'S ROW ON AN OPINIONS LIST IS A ONE-LINE PLACE (design/readme.md §13,
// case 2; `StanceRow.jsx` `ONE_LINE`): the name and the handle are one line
// each, cut at their end with "…", and the opinion beside them keeps its room.
// Measured on a 360dp phone under NATIVE graphics, the only mode whose text
// metrics carry a width claim.

package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.requiredWidth
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.StancePoint
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

@RunWith(RobolectricTestRunner::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@Config(qualifiers = "w360dp-h800dp")
class StanceRowLongNameTest {

    @get:Rule
    val compose = createComposeRule()

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    private fun layout(tag: String): TextLayoutResult {
        val results = mutableListOf<TextLayoutResult>()
        node(tag).fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action?.invoke(results)
        return results.single()
    }

    private fun show(name: String, handle: String) {
        compose.setContent {
            Cogra2PreviewTheme {
                Box(Modifier.requiredWidth(SCREEN)) {
                    StanceRow(
                        name = name,
                        handle = handle,
                        point = StancePoint(0.6, 0.4),
                        onOpen = {},
                        node = DataNode("row"),
                    )
                }
            }
        }
        compose.waitForIdle()
    }

    private fun assertOneLineCut(tag: String, written: String) {
        val drawn = layout(tag)
        assertThat(drawn.lineCount).isEqualTo(1)
        assertThat(drawn.isLineEllipsized(0)).isTrue()
        // The node still speaks what the cut hides.
        node(tag).assertTextEquals(written)
        val value = node("row.value").getUnclippedBoundsInRoot()
        assertThat(node(tag).getUnclippedBoundsInRoot().right).isAtMost(value.left)
        assertThat(value.right).isAtMost(SCREEN - 16.dp)
    }

    @Test
    fun aLongNameAndALongHandleAreOneLineEachAndLeaveTheOpinionItsRoom() {
        show(NAME, HANDLE)
        assertOneLineCut("row.name", NAME)
        assertOneLineCut("row.handle", "@$HANDLE")
    }

    @Test
    fun aNameThatIsOneLongWordIsCutTheSameWay() {
        show("w".repeat(80), "ada")
        assertOneLineCut("row.name", "w".repeat(80))
    }

    @Test
    fun aShortNameStandsWhole() {
        show("Ada L", "ada")
        assertThat(layout("row.name").isLineEllipsized(0)).isFalse()
        node("row.handle").assertTextEquals("@ada")
    }

    private companion object {
        val SCREEN = 360.dp
        const val NAME = "Maximiliana Wilhelmina Featherstonehaugh Okonkwo of the Coast Road"
        val HANDLE = "w".repeat(30)
    }
}
