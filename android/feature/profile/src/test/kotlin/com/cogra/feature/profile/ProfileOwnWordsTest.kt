// THE PROFILE HEAD'S OWN WORDS (design/readme.md §13; jakob 2026-12-21,
// long-text audit, Q1 and Q5): a handle or a tag in the bio is one unit, and
// the website is one line cut with "…". Measured under NATIVE graphics, the
// only mode whose text metrics carry a width claim.

package com.cogra.feature.profile

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.requiredWidth
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.NameUnits
import com.cogra.domain.testing.testProfile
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
class ProfileOwnWordsTest {

    @get:Rule
    val compose = createComposeRule()

    private fun show(bio: String? = null, website: String? = null) {
        compose.setContent {
            Box(Modifier.requiredWidth(360.dp)) {
                ProfileHeader(
                    profile = testProfile(id = "u1", handle = "ada", bio = bio, websiteUrl = website),
                    showHandle = true,
                    node = DataNode("profile") / "identity",
                    actions = {},
                )
            }
        }
        compose.waitForIdle()
    }

    private fun node(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true)

    private fun layout(tag: String): TextLayoutResult {
        val results = mutableListOf<TextLayoutResult>()
        node(tag).fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action?.invoke(results)
        return results.single()
    }

    @Test
    fun theBioHoldsItsHandlesAndTagsWhole() {
        val bio = "Walks with $HANDLE, mostly for #coast-road."
        show(bio = bio)
        node("profile.identity.bio").assertTextEquals(bio)
        assertThat(node("profile.identity.bio").fetchSemanticsNode().config.getOrNull(NameUnits))
            .containsExactly("$HANDLE,", "#coast-road.").inOrder()
    }

    @Test
    fun aLongWebsiteIsOneLineCutAndSpokenWhole() {
        val url = "https://maps.example.org/" + "headland".repeat(20)
        show(website = url)
        val drawn = layout("profile.identity.website")
        assertThat(drawn.lineCount).isEqualTo(1)
        assertThat(drawn.isLineEllipsized(0)).isTrue()
        node("profile.identity.website").assertTextEquals(url)
    }

    private companion object {
        val HANDLE = "@" + "w".repeat(30)
    }
}
