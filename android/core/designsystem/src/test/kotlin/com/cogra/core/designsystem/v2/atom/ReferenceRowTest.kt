package com.cogra.core.designsystem.v2.atom

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertHasClickAction
import androidx.compose.ui.test.assertHasNoClickAction
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.LocalShowExactValues
import com.cogra.core.designsystem.StancePoint
import com.cogra.core.designsystem.TagPoint
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** `ReferenceRow.jsx`'s citation family and its removed name (what cites a node, CitedBy.md:13). */
@RunWith(RobolectricTestRunner::class)
class ReferenceRowTest {

    @get:Rule
    val compose = createComposeRule()

    private val node = DataNode("sheet.citation").keyed("1")
    private val point = StancePoint(directed = 0.4, interest = 0.2)

    @Test
    fun aCitationIsHeardAsItsPairAloneWithNoStanceWord() {
        compose.setContent {
            ReferenceRow(MarkKind.POST, "Salt maps", edge = RowEdge.Citation(point), onOpen = {}, node = node)
        }
        // The twenty faces' glyph stands, but the word is withheld: a citation is not a stance.
        compose.onNodeWithContentDescription("+0.40 / +0.20").assertExists()
    }

    @Test
    fun aRemovedNameReadsItsMarkAndOpensNothing() {
        var opened = 0
        compose.setContent {
            ReferenceRow(
                MarkKind.POST,
                "Salt maps",
                edge = RowEdge.Citation(point),
                onOpen = { opened++ },
                node = node,
                removed = "Removed by its author",
            )
        }
        compose.onNodeWithTag("sheet.citation.name", useUnmergedTree = true).assertTextEquals("Removed by its author")
        compose.onNodeWithTag(node.tag).assertHasNoClickAction()
        assertThat(opened).isEqualTo(0)
    }

    @Test
    fun aLiveRowOpensItsDestination() {
        var opened = 0
        compose.setContent {
            ReferenceRow(
                MarkKind.COMMENT,
                "The wax-stick ones",
                edge = RowEdge.Citation(point),
                onOpen = { opened++ },
                node = node,
            )
        }
        compose.onNodeWithTag(node.tag).assertHasClickAction().performClick()
        assertThat(opened).isEqualTo(1)
    }

    // -- The tag family, the caller's mark, the spoken kind (RefsSheet's rows) --

    private val tag = TagPoint(relevance = 0.4, confidence = 0.9)

    @Test
    fun aTagIsHeardAsItsAnchorsWordAndItsPair() {
        compose.setContent {
            ReferenceRow(MarkKind.TOPIC, "photography", edge = RowEdge.Tag(tag), onOpen = {}, node = node)
        }
        compose.onNodeWithContentDescription("definitely linked, +0.40 / 0.90").assertExists()
    }

    @Test
    fun aTagsDigitsPaintOnlyInGeekMode() {
        var geek by mutableStateOf(false)
        compose.setContent {
            CompositionLocalProvider(LocalShowExactValues provides geek) {
                ReferenceRow(MarkKind.TOPIC, "photography", edge = RowEdge.Tag(tag), node = node)
            }
        }
        compose.onNodeWithText("🔗", useUnmergedTree = true).assertExists()
        compose.onNodeWithText("+0.40 / 0.90", useUnmergedTree = true).assertDoesNotExist()
        geek = true
        compose.onNodeWithText("+0.40 / 0.90", useUnmergedTree = true).assertExists()
    }

    @Test
    fun aCitationsDigitsPaintOnlyInGeekMode() {
        compose.setContent {
            ReferenceRow(MarkKind.POST, "Salt maps", edge = RowEdge.Citation(point), node = node)
        }
        compose.onNodeWithText("+0.40 / +0.20", useUnmergedTree = true).assertDoesNotExist()
    }

    @Test
    fun aCallersMarkStandsInTheMarksPlaceAndWearsItsName() {
        compose.setContent {
            ReferenceRow(
                MarkKind.POST,
                "Salt maps",
                node = node,
                mark = { modifier -> Box(modifier.size(32.dp)) { Box(Modifier.testTag("caller_mark")) } },
            )
        }
        compose.onNodeWithTag("caller_mark", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("sheet.citation.mark", useUnmergedTree = true).assertExists()
        compose.onNodeWithText("T", useUnmergedTree = true).assertDoesNotExist()
    }

    @Test
    fun theSpokenKindIsHeardAndNeverPainted() {
        compose.setContent {
            ReferenceRow(MarkKind.POST, "Salt maps", onOpen = {}, node = node, spokenKind = "Post")
        }
        compose.onNodeWithTag(node.tag).assert(
            SemanticsMatcher("heard as a post") {
                it.config.getOrNull(SemanticsProperties.ContentDescription).orEmpty().contains("Post")
            },
        )
        compose.onNodeWithText("Post", useUnmergedTree = true).assertDoesNotExist()
    }
}
