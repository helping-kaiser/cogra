package com.cogra.feature.profile.avatar

import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/**
 * The crop stage (AvatarCrop.jsx, AvatarCrop.md): its registered nodes
 * (nodes.json `avatarCrop`), the badge's settling hold and the back arrow's
 * name by opener.
 */
@RunWith(RobolectricTestRunner::class)
class AvatarCropScreenTest {

    @get:Rule
    val compose = createComposeRule()

    private var nexts = 0

    private val picked = AvatarFlowState(uri = "content://pick/1", sourceRatio = 1f)

    private fun render(state: AvatarFlowState, fromEdit: Boolean = false) {
        compose.setContent {
            AvatarFlowScreen(
                state = state,
                fromEdit = fromEdit,
                onNext = { nexts += 1 },
                onBack = {},
                onLeave = {},
                onCropCommitted = {},
                onSign = {},
                onRetryUpload = {},
            )
        }
    }

    // AvatarCrop.jsx: the stage and the zoom alone, under the registered names.
    @Test
    fun theCropWearsItsRegisteredNodesAndNoLineUnderTheStage() {
        render(picked)
        compose.onNodeWithTag("avatarCrop.header").assertExists()
        compose.onNodeWithTag("avatarCrop.header.leave").assertContentDescriptionEquals("Leave")
        compose.onNodeWithTag("avatarCrop.viewport").assertExists()
        compose.onNodeWithTag("avatarCrop.zoom").assertExists()
        compose.onNodeWithTag("avatarCrop.next").assertTextEquals("Next").assertIsEnabled()
        compose.onNodeWithText("Drag to move, pinch to zoom.").assertDoesNotExist()
        compose.onNodeWithText("One picture, shown everywhere you appear.").assertDoesNotExist()
        compose.onNodeWithTag("avatarCrop.settling").assertDoesNotExist()
    }

    // AvatarCrop.md:29-31 — Next visible and inert, the quiet line over it.
    @Test
    fun whileTheLastChangeSettlesNextStaysInertUnderTheLine() {
        render(picked.copy(settling = true))
        compose.onNodeWithTag("avatarCrop.settling.line").assertTextEquals("Your last change is still settling.")
        compose.onNodeWithTag("avatarCrop.next").assertExists().assertIsNotEnabled().performClick()
        assertThat(nexts).isEqualTo(0)
    }

    // AvatarCrop.md:37 — from the avatar's change badge.
    @Test
    fun theBadgesArrowReadsBackToYourProfile() {
        render(picked)
        compose.onNodeWithTag("avatarCrop.header.back").assertContentDescriptionEquals("Back to your profile")
    }

    // AvatarCrop.md:35 — from Change picture on the profile edit.
    @Test
    fun theEditsArrowReadsBackToTheEdit() {
        render(picked, fromEdit = true)
        compose.onNodeWithTag("avatarCrop.header.back").assertContentDescriptionEquals("Back to the edit")
    }
}
