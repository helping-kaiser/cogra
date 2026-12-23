package com.cogra.core.designsystem.v2.media

import androidx.activity.ComponentDialog
import androidx.compose.ui.test.assertIsFocused
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowDialog

/** The window over a sensitive veil against ShowSensitiveConfirm.md and its board. */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h891dp")
class ShowSensitiveConfirmTest {

    @get:Rule
    val compose = createComposeRule()

    private val answered = mutableListOf<String>()

    private fun show() = compose.setContent {
        Cogra2PreviewTheme {
            ShowSensitiveConfirm(
                onCancel = { answered += "cancel" },
                onShow = { answered += "show" },
                onAlwaysShow = { answered += "always" },
            )
        }
    }

    private fun bounds(tag: String) =
        compose.onNodeWithTag(tag, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot

    /** :3, :5, :27 — the title, and Cancel, Show, Always show, one per row and end-aligned, with no body. */
    @Test
    fun theWordsAndTheirOrder() {
        show()
        compose.onNodeWithTag("feed.dialog.title").assertTextEquals("Show sensitive content?")
        compose.onNodeWithTag("feed.dialog.cancel").assertTextEquals("Cancel")
        compose.onNodeWithTag("feed.dialog.show").assertTextEquals("Show")
        compose.onNodeWithTag("feed.dialog.always").assertTextEquals("Always show")
        compose.onNodeWithTag("feed.dialog.body", useUnmergedTree = true).assertDoesNotExist()
        val rows = listOf("cancel", "show", "always").map { bounds("feed.dialog.$it") }
        rows.zipWithNext { over, under -> assertThat(under.top).isAtLeast(over.bottom) }
        rows.forEach { assertThat(it.right).isWithin(1f).of(rows.first().right) }
    }

    /** :11 — focus moves to the title. */
    @Test
    fun focusOpensOnTheTitle() {
        show()
        compose.waitForIdle()
        compose.onNodeWithTag("feed.dialog.title").assertIsFocused()
    }

    @Test
    fun eachAnswerAnswersForItself() {
        show()
        listOf("cancel", "show", "always").forEach { compose.onNodeWithTag("feed.dialog.$it").performClick() }
        assertThat(answered).containsExactly("cancel", "show", "always").inOrder()
    }

    /** :23 — system Back is Cancel. */
    @Test
    fun backCancels() {
        show()
        compose.runOnIdle {
            (ShadowDialog.getLatestDialog() as ComponentDialog).onBackPressedDispatcher.onBackPressed()
        }
        compose.waitForIdle()
        assertThat(answered).containsExactly("cancel")
    }
}
