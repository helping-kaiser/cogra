package com.cogra.feature.profile

import android.content.Context
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.assert
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onRoot
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import com.cogra.domain.ErrorCode
import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.media.CropSpec
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.fakeUpload
import com.cogra.domain.testing.testProfile
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.IOException

/**
 * THE PICTURE'S BUTTONS (ProfileEdit.md:13-27; ProfileEdit.dc.html `state` rest /
 * picture / removed): `Change picture` alone, `Change` · `Remove` while a picture
 * stands untouched, `Change` · `Undo` once its removal or a new picture is
 * staged, side by side beside the 64 disc, spoken in full; Remove stages only,
 * Undo unstages, and nothing is signed before the seal.
 */
@OptIn(ExperimentalCoroutinesApi::class)
@Config(qualifiers = "w411dp-h891dp")
@RunWith(RobolectricTestRunner::class)
class ProfileEditPictureButtonsTest : ProfileEditHarness() {

    @get:Rule
    val compose = createComposeRule()

    private var removes = 0
    private var undos = 0

    private val avatar = mutableStateOf<ProfileImageState>(ProfileImageState.Held(null))
    private var shown = false

    private fun render(picture: ProfileImageState) {
        avatar.value = picture
        if (shown) return compose.waitForIdle()
        shown = true
        compose.setContent {
            ProfileEditScreen(
                state = ProfileEditUiState(loading = false, displayName = "Sol Ferreira", avatar = avatar.value),
                actions = ProfileEditFormActions(
                    onDisplayNameChange = {},
                    onBioChange = {},
                    onWebsiteChange = {},
                    onPickAvatar = {},
                    onClearAvatar = { removes++ },
                    onSubmit = {},
                    onRetry = {},
                    onBack = {},
                    onUndoAvatar = { undos++ },
                ),
            )
        }
    }

    private fun spoken(name: String) =
        SemanticsMatcher.expectValue(SemanticsProperties.ContentDescription, listOf(name))

    private fun bounds(tag: String) =
        compose.onNodeWithTag(tag, useUnmergedTree = true).fetchSemanticsNode().boundsInRoot

    private fun absent(tag: String) = compose.onNodeWithTag(tag).assertDoesNotExist()

    // -- The words are the module's string resources, not literals in the code --

    @Test
    fun theRowsWordsAreStringResources() {
        val res = ApplicationProvider.getApplicationContext<Context>()
        assertThat(
            listOf(
                R.string.profile_edit_picture_change,
                R.string.profile_edit_picture_change_spoken,
                R.string.profile_edit_picture_remove,
                R.string.profile_edit_picture_remove_spoken,
                R.string.profile_edit_picture_undo,
                R.string.profile_edit_picture_undo_spoken,
            ).map(res::getString),
        ).containsExactly(
            "Change",
            "Change picture",
            "Remove",
            "Remove picture",
            "Undo",
            "Undo removing the picture",
        ).inOrder()
    }

    // -- Which buttons stand (:15, :19, :21) --

    @Test
    fun noPictureStandsChangePictureAlone() {
        render(ProfileImageState.Held(null))
        compose.onNodeWithTag("profileEdit.picture").assertTextEquals("Change picture").assert(spoken("Change picture"))
        absent("profileEdit.remove")
        absent("profileEdit.undo")
    }

    @Test
    fun aStandingPictureReadsChangeAndRemoveSpokenInFull() {
        render(ProfileImageState.Held("https://media.example/sol.jpg"))
        compose.onNodeWithTag("profileEdit.picture").assertTextEquals("Change").assert(spoken("Change picture"))
        compose.onNodeWithTag("profileEdit.remove").assertTextEquals("Remove").assert(spoken("Remove picture"))
        absent("profileEdit.undo")
    }

    @Test
    fun aStagedRemovalReadsChangeAndUndoWhereRemoveStood() {
        render(ProfileImageState.Held("https://media.example/sol.jpg"))
        val removeAt = bounds("profileEdit.remove")
        compose.onNodeWithTag("profileEdit.remove").performClick()
        assertThat(removes).isEqualTo(1)

        render(ProfileImageState.Cleared)
        compose.onNodeWithTag("profileEdit.picture").assertTextEquals("Change").assert(spoken("Change picture"))
        compose.onNodeWithTag("profileEdit.undo").assertTextEquals("Undo").assert(spoken("Undo removing the picture"))
        absent("profileEdit.remove")
        assertThat(bounds("profileEdit.undo").left).isEqualTo(removeAt.left)
        compose.onNodeWithTag("profileEdit.undo").performClick()
        assertThat(undos).isEqualTo(1)
    }

    /**
     * ProfileEdit.md:19, :113: a new picture is staged, whatever became of its
     * upload, so Remove never stands and `Undo` does, spoken as it reads.
     */
    @Test
    fun profileEditMd113ANewPictureReadsChangeAndUndoWhereRemoveStood() {
        render(ProfileImageState.Held("https://media.example/sol.jpg"))
        val removeAt = bounds("profileEdit.remove")
        listOf(
            ProfileImageState.Picked("content://pick/1"),
            ProfileImageState.Uploaded("m1", "https://media.example/m1.jpg"),
            ProfileImageState.Failed("content://pick/1", PictureUploadFault.Failed, CropSpec(targetRatio = 1f)),
            ProfileImageState.Failed("content://pick/1", PictureUploadFault.Refused, CropSpec(targetRatio = 1f)),
            ProfileImageState.Failed("content://pick/1", PictureUploadFault.Limited, CropSpec(targetRatio = 1f)),
        ).forEachIndexed { nth, picture ->
            render(picture)
            compose.onNodeWithTag("profileEdit.picture").assertTextEquals("Change").assert(spoken("Change picture"))
            compose.onNodeWithTag("profileEdit.undo").assertTextEquals("Undo").assert(spoken("Undo"))
            absent("profileEdit.remove")
            assertThat(bounds("profileEdit.undo").left).isEqualTo(removeAt.left)
            compose.onNodeWithTag("profileEdit.undo").performClick()
            assertThat(undos).isEqualTo(nth + 1)
        }
    }

    /** ProfileEdit.md:119: a new picture on its way or up has no line under its row. */
    @Test
    fun profileEditMd119NoLineStandsUnderAPictureOnItsWayOrUp() {
        render(ProfileImageState.Picked("content://pick/1"))
        absent("profileEdit.uploadError")
        render(ProfileImageState.Uploaded("m1", "https://media.example/m1.jpg"))
        absent("profileEdit.uploadError")
    }

    // -- The page's frame (ProfileEdit.jsx: `PageHeader node="header"`, then `padding: 8px 24px 24px`) --

    @Test
    fun theFormWearsItsRegisteredNodes() {
        render(ProfileImageState.Held(null))
        listOf(
            "profileEdit.header", "profileEdit.header.back", "profileEdit.header.title",
            "profileEdit.name", "profileEdit.name.input", "profileEdit.name.label",
            "profileEdit.bio", "profileEdit.bio.input", "profileEdit.bio.label",
            "profileEdit.website", "profileEdit.website.input", "profileEdit.website.label",
            "profileEdit.save",
        ).forEach { compose.onNodeWithTag(it, useUnmergedTree = true).assertExists() }
    }

    @Test
    fun thePictureRowStandsEightUnderTheHousePageHeader() {
        render(ProfileImageState.Held(null))
        val header = bounds("profileEdit.header")
        val disc = bounds("profile_edit_avatar_preview")
        with(compose.density) {
            assertThat(header.height.toDp().value).isWithin(0.5f).of(48f)
            assertThat((disc.top - header.bottom).toDp().value).isWithin(0.5f).of(8f)
            assertThat(disc.left.toDp().value).isWithin(0.5f).of(24f)
        }
    }

    // ProfileEdit.md:3 "its Save pinned in the foot"; ProfileEdit.jsx: a `flex: 1`
    // spacer over the zero foot and Save, the column's 24 under it.
    @Test
    fun saveAndItsZeroFootStandPinnedInTheFoot() {
        render(ProfileImageState.Held(null))
        val root = compose.onRoot().fetchSemanticsNode().boundsInRoot
        val acts = bounds("profileEdit.acts")
        val save = bounds("profileEdit.save")
        with(compose.density) {
            assertThat((root.bottom - save.bottom).toDp().value).isWithin(0.5f).of(24f)
            assertThat((save.top - acts.bottom).toDp().value).isWithin(0.5f).of(16f)
        }
    }

    // -- The row's geometry (:17; ProfileEdit.jsx: disc 64, gap 16, buttons 8 apart, outlined sm) --

    @Test
    fun theButtonsStandSideBySideBesideTheDisc() {
        render(ProfileImageState.Held("https://media.example/sol.jpg"))
        val disc = bounds("profile_edit_avatar_preview")
        val change = bounds("profileEdit.picture")
        val remove = bounds("profileEdit.remove")
        with(compose.density) {
            assertThat(disc.width.toDp().value).isWithin(0.5f).of(64f)
            assertThat((change.left - disc.right).toDp().value).isWithin(0.5f).of(16f)
            assertThat((remove.left - change.right).toDp().value).isWithin(0.5f).of(8f)
            // `sm`: the drawn 32, its 48 target kept by the pointer input.
            assertThat(change.height.toDp().value).isWithin(0.5f).of(32f)
        }
        // One line, centred on the disc.
        assertThat(remove.top).isEqualTo(change.top)
        assertThat(change.center.y).isWithin(1f).of(disc.center.y)
    }

    // -- The staged pair, through the edit's own ViewModel (:21, :23, :25, :63) --

    private fun withPicture() {
        profiles.mine = Outcome.Success(
            testProfile(id = TEST_PROFILE_ID, handle = "sol", displayName = "Sol").copy(avatar = fakeUpload("old")),
        )
    }

    @Test
    fun removeThenUndoLeavesTheEditAtRestWithNothingSigned() = runTest(dispatcher) {
        withPicture()
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        val standing = vm.state.value

        vm.onAvatarCleared()
        assertThat(vm.state.value.avatar).isEqualTo(ProfileImageState.Cleared)
        assertThat(vm.state.value.avatar.previewUrl).isNull()
        assertThat(vm.state.value.anythingStaged).isTrue()
        assertThat(vm.state.value.avatar.toUpdate()).isEqualTo(MediaFieldUpdate.Clear)

        vm.onAvatarUndone()
        dispatcher.scheduler.advanceUntilIdle()
        // The staged pair is the standing one again: the same picture, nothing staged.
        assertThat(vm.state.value).isEqualTo(standing)
        assertThat(vm.state.value.avatar.toUpdate()).isEqualTo(MediaFieldUpdate.Untouched)
        assertThat(vm.state.value.canSubmit).isFalse()
        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(sealer.staged).isEmpty()
        assertThat(writes.submits).isEmpty()
    }

    /** ProfileEdit.md:115, :27: Undo over a new picture, its upload running, landed or failed. */
    @Test
    fun profileEditMd115UndoingANewPictureBringsBackThePictureThatStood() = runTest(dispatcher) {
        withPicture()
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        val standing = vm.state.value

        // Up.
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.avatar).isInstanceOf(ProfileImageState.Uploaded::class.java)
        vm.onAvatarUndone()
        assertThat(vm.state.value).isEqualTo(standing)

        // On its way.
        vm.onAvatarPicked("content://pick/1")
        assertThat(vm.state.value.avatar).isInstanceOf(ProfileImageState.Picked::class.java)
        vm.onAvatarUndone()
        assertThat(vm.state.value).isEqualTo(standing)

        // Failed.
        media.outcome = Outcome.Failed(IOException("offline"))
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.avatar).isInstanceOf(ProfileImageState.Failed::class.java)
        vm.onAvatarUndone()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value).isEqualTo(standing)
        assertThat(vm.state.value.canSubmit).isFalse()
        assertThat(profiles.prepareCalls).isEqualTo(0)
        assertThat(writes.submits).isEmpty()
    }

    @Test
    fun profileEditMd115UndoingANewPictureOverNoneBringsTheMonogramBack() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()

        vm.onAvatarUndone()

        assertThat(vm.state.value.avatar).isEqualTo(ProfileImageState.Held(null))
        assertThat(pictureSecond(vm.state.value.avatar)).isNull()
        assertThat(vm.state.value.anythingStaged).isFalse()
    }

    /** A staged removal stood before the pick, a newer pick and a Retry over it: the first Undo brings it back. */
    @Test
    fun profileEditMd115UndoingANewPictureOverAStagedRemovalBringsTheRemovalBack() = runTest(dispatcher) {
        withPicture()
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        val standing = vm.state.value
        vm.onAvatarCleared()
        val removed = vm.state.value
        media.outcome = Outcome.Failed(IOException("offline"))
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarUploadRetried()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarPicked("content://pick/2")
        dispatcher.scheduler.advanceUntilIdle()

        vm.onAvatarUndone()
        assertThat(vm.state.value).isEqualTo(removed)
        assertThat(pictureSecond(vm.state.value.avatar)).isEqualTo(PictureSecond.UndoRemoval)
        assertThat(vm.state.value.avatar.toUpdate()).isEqualTo(MediaFieldUpdate.Clear)
        assertThat(vm.state.value.canSubmit).isTrue()

        vm.onAvatarUndone()
        assertThat(vm.state.value).isEqualTo(standing)
    }

    /** ProfileEdit.md:63: an undoing is never a newly staged change, a staged removal coming back included. */
    @Test
    fun undoingANewPictureAfterTheWriteRuleKeepsItsLine() = runTest(dispatcher) {
        withPicture()
        profiles.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "write rule")))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarCleared()
        vm.onAvatarPicked("content://pick/1")
        dispatcher.scheduler.advanceUntilIdle()
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.writeRuleRefused).isTrue()

        vm.onAvatarUndone()

        assertThat(vm.state.value.avatar).isEqualTo(ProfileImageState.Cleared)
        assertThat(vm.state.value.writeRuleRefused).isTrue()
        assertThat(vm.state.value.canSubmit).isFalse()
    }

    /** ProfileEdit.md:63: an undoing is never a newly staged change. */
    @Test
    fun undoingAfterTheWriteRuleKeepsItsLine() = runTest(dispatcher) {
        withPicture()
        profiles.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "write rule")))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onAvatarCleared()
        vm.onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.writeRuleRefused).isTrue()

        vm.onAvatarUndone()
        assertThat(vm.state.value.writeRuleRefused).isTrue()
        assertThat(vm.state.value.canSubmit).isFalse()
        assertThat(vm.state.value.stage).isEqualTo(ProfileEditStage.Form)
    }
}
