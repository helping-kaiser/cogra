// THE ASK LINK'S LANDING HOLDS THE ASKER'S HANDLE WHOLE (design/readme.md §13,
// case 3: headings and card titles; `VouchAsk.jsx`, `VouchAskUnusable.jsx`),
// and a long one stays inside the card beside its avatar.

package com.cogra.feature.invites

import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.getUnclippedBoundsInRoot
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.NameUnits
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
class VouchAskNamesTest {

    @get:Rule
    val compose = createComposeRule()

    private fun show(landing: AskLanding) {
        compose.setContent { VouchAskScreen(landing = landing, onBack = {}, onOpenProfile = {}) }
        compose.waitForIdle()
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    private fun units(tag: String) = node(tag).fetchSemanticsNode().config.getOrNull(NameUnits)

    @Test
    fun theAsksTitleHoldsTheHandleInsideTheCard() {
        show(AskLanding.Ask(ASKER))
        node("vouchAsk.ask.title").assertTextEquals("@$ASKER is asking to be vouched in")
        assertThat(units("vouchAsk.ask.title")).containsExactly("@$ASKER")
        // The card's own 16 inside the page's 16.
        assertThat(node("vouchAsk.ask.title").getUnclippedBoundsInRoot().right).isAtMost(360.dp - 32.dp)
    }

    @Test
    fun theLandedHeadingHoldsTheHandle() {
        show(AskLanding.Landed(ASKER))
        node("vouchAsk.title").assertTextEquals("@$ASKER is already in")
        assertThat(units("vouchAsk.title")).containsExactly("@$ASKER")
    }

    private companion object {
        val ASKER = "w".repeat(30)
    }
}
