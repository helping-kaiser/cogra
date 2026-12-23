// What a reader copies out of a pad's help shown in place is what was
// written: no joiner leaves with a handle it names (StanceReadouts.kt).

package com.cogra.core.designsystem

import android.content.ClipboardManager
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.Clipboard
import androidx.compose.ui.platform.LocalClipboard
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.longClick
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performKeyInput
import androidx.compose.ui.test.performTouchInput
import androidx.compose.ui.test.pressKey
import androidx.compose.ui.test.withKeyDown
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
class HelpInPlaceCopyTest {

    @get:Rule
    val compose = createComposeRule()

    private val clipboard = KeptClipboard()

    @OptIn(ExperimentalTestApi::class)
    @Test
    fun aHandleCopiedOutOfTheHelpIsTheHandleAsWritten() {
        compose.setContent {
            CompositionLocalProvider(LocalClipboard provides clipboard) {
                Cogra2PreviewTheme {
                    HelpInPlace(
                        lines = listOf("@longwalker"),
                        back = "Back",
                        onBack = {},
                        testTag = "help",
                        backTag = "help_back",
                    )
                }
            }
        }
        compose.waitForIdle()
        val line = compose.onNodeWithText("@longwalker")
        line.performTouchInput { longClick(position = Offset(60f, height / 2f)) }
        compose.waitForIdle()
        line.performKeyInput { withKeyDown(Key.CtrlLeft) { pressKey(Key.C) } }
        compose.waitForIdle()
        val copied = checkNotNull(clipboard.entry).clipData.getItemAt(0).text.toString()
        assertThat(copied).isNotEmpty()
        assertThat(copied).doesNotContain(WORD_JOINER.toString())
        assertThat("@longwalker").contains(copied)
    }

    private class KeptClipboard : Clipboard {
        var entry: ClipEntry? = null

        override suspend fun getClipEntry(): ClipEntry? = entry

        override suspend fun setClipEntry(clipEntry: ClipEntry?) {
            entry = clipEntry
        }

        override val nativeClipboard: ClipboardManager
            get() = error("the fake clipboard fronts no platform manager")
    }
}
