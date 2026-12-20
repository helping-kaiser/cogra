package com.cogra.feature.content

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.size
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assertCountEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onAllNodes
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * A STREAM CLIP THAT CANNOT LOAD (Reel.md:165-173): the outlined `Retry`
 * alone on the stream's black, wearing `reel.stage.retry` with the registry's
 * key for its face, and its press asking for the clip again. Layout and
 * semantics only; the cover's own load is Coil's and is not driven here.
 */
@RunWith(RobolectricTestRunner::class)
class StageUnloadedTest {

    @get:Rule
    val compose = createComposeRule()

    /** Reel.md:171 — no cover: the bare face, `Retry` alone centred on the black. */
    @Test
    fun withNoCoverTheRetryStandsBareOnTheBlack() {
        render(cover = null)

        compose.onNodeWithTag(BARE, useUnmergedTree = true).assertExists()
        compose.onAllNodesWithTag(ON_COVER, useUnmergedTree = true).assertCountEquals(0)
        compose.onAllNodesWithTag(STAGE_COVER_TAG, useUnmergedTree = true).assertCountEquals(0)
    }

    /** Reel.md:169, :171 — NEVER a sentence stands with it: `Retry` is the face's one text. */
    @Test
    fun noSentenceStandsWithTheRetry() {
        render(cover = null)

        val texts = compose.onAllNodes(SemanticsMatcher.keyIsDefined(SemanticsProperties.Text), useUnmergedTree = true)
            .fetchSemanticsNodes()
            .flatMap { node -> node.config[SemanticsProperties.Text].map { it.text } }

        assertThat(texts).containsExactly("Retry")
    }

    /** Reel.md:169, :171 — a cover still on its way is not yet the cover face: the Retry stays bare. */
    @Test
    fun aCoverNotYetLoadedLeavesTheBareFace() {
        render(cover = "https://media/cover.jpg")

        compose.onNodeWithTag(BARE, useUnmergedTree = true).assertExists()
        compose.onAllNodesWithTag(ON_COVER, useUnmergedTree = true).assertCountEquals(0)
    }

    /** Reel.md:173 — the press asks for the clip again. */
    @Test
    fun theRetryAsksForTheClipAgain() {
        val asked = render(cover = null)

        compose.onNodeWithTag(BARE, useUnmergedTree = true).performClick()

        assertThat(asked.count).isEqualTo(1)
    }

    private class Asked {
        var count = 0
    }

    private fun render(cover: String?): Asked {
        val asked = Asked()
        compose.setContent {
            Cogra2PreviewTheme {
                Box(Modifier.size(390.dp, 700.dp)) {
                    StageUnloaded(cover = cover, onRetry = { asked.count++ })
                }
            }
        }
        return asked
    }

    private companion object {
        const val BARE = "reel.stage.retry:unloaded-bare"
        const val ON_COVER = "reel.stage.retry:unloaded"
    }
}
