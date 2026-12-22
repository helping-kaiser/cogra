package com.cogra.feature.content.wizard

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.provider.MediaStore
import androidx.activity.compose.LocalActivityResultRegistryOwner
import androidx.activity.result.ActivityResultRegistry
import androidx.activity.result.ActivityResultRegistryOwner
import androidx.activity.result.contract.ActivityResultContract
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.core.app.ActivityOptionsCompat
import androidx.test.core.app.ApplicationProvider
import com.cogra.crypto.ActorKey
import com.cogra.domain.LicenseChoice
import com.cogra.domain.Outcome
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.media.VideoInfo
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.InMemoryComposeDraftStore
import com.cogra.domain.testing.InMemoryDidntSignStore
import com.cogra.domain.testing.InMemorySealedDraftStore
import com.cogra.domain.testing.ScriptedSearchRepository
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.ThrowingContentRepository
import com.cogra.domain.testing.ThrowingMediaProcessor
import com.cogra.domain.testing.ThrowingMediaRepository
import com.cogra.domain.testing.ThrowingReferenceRepository
import com.cogra.domain.testing.ThrowingSettingsRepository
import com.cogra.domain.testing.ThrowingVideoProcessor
import com.cogra.domain.testing.ThrowingWriteRepository
import com.cogra.domain.testing.signedInSession
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

/**
 * What passes between the pick step and the platform's own photo picker: the
 * real route and ViewModel, with the result registry standing in for the
 * picker, which no unit test can open.
 */
@RunWith(RobolectricTestRunner::class)
class PickStepHandOverTest {

    @get:Rule
    val compose = createComposeRule()

    private val context = ApplicationProvider.getApplicationContext<Context>()

    /** The picker's stand-in: it records each launch and answers with [handsBack]. */
    private inner class Picker : ActivityResultRegistry() {
        val contracts = mutableListOf<ActivityResultContract<*, *>>()
        val intents = mutableListOf<Intent>()
        var handsBack: List<Uri> = emptyList()

        override fun <I, O> onLaunch(
            requestCode: Int,
            contract: ActivityResultContract<I, O>,
            input: I,
            options: ActivityOptionsCompat?,
        ) {
            contracts += contract
            intents += contract.createIntent(context, input)
            dispatchResult(requestCode, handsBack)
        }
    }

    private val picker = Picker()
    private val viewModel by lazy(::wizard)

    private fun wizard(): ComposeWizardViewModel {
        val actor = ActorKey.generate()
        val writes = SealingWriteRepository(actor)
        val identity = FakeIdentityStore().apply { seed = actor.seed() }
        val drafts = InMemoryComposeDraftStore()
        return ComposeWizardViewModel(
            content = ThrowingContentRepository(),
            references = ThrowingReferenceRepository(),
            media = ThrowingMediaRepository(),
            processor = object : ThrowingMediaProcessor() {
                override suspend fun aspectRatio(uri: String): Float? = 1f
            },
            video = object : ThrowingVideoProcessor() {
                override suspend fun info(uri: String): VideoInfo? =
                    VideoInfo(CLIP_MS, 1f).takeIf { "clip" in uri }
            },
            drafts = drafts,
            seals = InMemorySealedDraftStore(drafts),
            signer = WriteSigner(writes, identity),
            stagedWrites = writes,
            settings = object : ThrowingSettingsRepository() {
                override suspend fun defaultLicense(): Outcome<LicenseChoice?> = Outcome.Success(null)
            },
            search = ScriptedSearchRepository(),
            identity = identity,
            tokens = signedInSession(),
            didntSign = DidntSignRows(InMemoryDidntSignStore(), ThrowingWriteRepository()),
        )
    }

    private fun openTheStep() {
        val owner = object : ActivityResultRegistryOwner {
            override val activityResultRegistry = picker
        }
        compose.setContent {
            CompositionLocalProvider(LocalActivityResultRegistryOwner provides owner) {
                ComposeWizardRoute(
                    referenceTargetId = null,
                    onSigned = {},
                    onExpired = {},
                    onLeave = {},
                    onRestoreKey = {},
                    onOpenPost = {},
                    viewModel = viewModel,
                )
            }
        }
        compose.onNodeWithTag("wizard_pick_region").assertIsDisplayed()
    }

    private fun choose(vararg names: String) {
        picker.handsBack = names.map { Uri.parse("content://picker/$it") }
        compose.onNodeWithTag("wizard_open_picker").performClick()
        compose.waitForIdle()
    }

    private fun tray() = viewModel.state.value.picked.map { it.uri.substringAfterLast('/') }

    @Test
    @Config(sdk = [36])
    fun theButtonOpensThePlatformsPickerAndNothingElseDoes() {
        openTheStep()
        assertThat(picker.contracts).isEmpty()

        choose("a")

        assertThat(picker.contracts.single())
            .isInstanceOf(ActivityResultContracts.PickMultipleVisualMedia::class.java)
        val intent = picker.intents.single()
        assertThat(intent.action).isEqualTo(MediaStore.ACTION_PICK_IMAGES)
        // No one type named: pictures and clips alike.
        assertThat(intent.type).isNull()
        assertThat(intent.getIntExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, 0))
            .isEqualTo(ComposeWizardState.MAX_POST_ASSETS)
    }

    /** A device without the picker: the contract falls back to the system file chooser. */
    @Test
    @Config(sdk = [26])
    fun aDeviceWithoutThePickerOpensTheSystemsFileChooser() {
        openTheStep()
        choose("a")

        val intent = picker.intents.single()
        assertThat(intent.action).isEqualTo(Intent.ACTION_OPEN_DOCUMENT)
        assertThat(intent.getStringArrayExtra(Intent.EXTRA_MIME_TYPES)).asList()
            .containsExactly("image/*", "video/*")
        assertThat(tray()).containsExactly("a")
    }

    @Test
    fun whatWasChosenLandsInTheTrayInOrderAndGoesOnToTheCrop() {
        openTheStep()
        choose("a", "b")

        assertThat(tray()).containsExactly("a", "b").inOrder()
        compose.onNodeWithTag("wizard_tray_1").assertIsDisplayed()
        compose.onNodeWithTag("wizard_pick_next").performClick()
        compose.waitForIdle()
        assertThat(viewModel.state.value.step).isEqualTo(WizardStep.Crop)
    }

    @Test
    fun aChosenClipIsTheWholeBody() {
        openTheStep()
        choose("clip")

        assertThat(viewModel.state.value.isVideoPost).isTrue()
        compose.onNodeWithTag("wizard_open_picker").assertDoesNotExist()
    }

    // ComposePick.md:21: left with nothing, the step stands as it was.
    @Test
    fun aPickerLeftWithNothingLeavesTheStepAsItWas() {
        openTheStep()
        choose()

        assertThat(tray()).isEmpty()
        assertThat(viewModel.state.value.refused).isEmpty()
        compose.onNodeWithTag("wizard_open_picker").assertIsDisplayed()
        compose.onNodeWithTag("wizard_pick_next").assertIsNotEnabled()
    }

    // ComposePick.md:41: the picker cannot know what the tray holds, so the
    // pictures past ten come back refused in words, never dropped.
    @Test
    fun picturesPastTheTenthAreRefusedInWords() {
        openTheStep()
        choose("a", "b")
        choose(*(1..ComposeWizardState.MAX_POST_ASSETS).map { "n$it" }.toTypedArray())

        assertThat(tray()).hasSize(ComposeWizardState.MAX_POST_ASSETS)
        assertThat(viewModel.state.value.refused.map { it.reason })
            .containsExactly(UploadFailure.POST_PICTURE_COUNT, UploadFailure.POST_PICTURE_COUNT)
    }

    /** A kept draft outlives the picker's own grant, so the step persists it. */
    @Test
    fun readAccessToWhatWasChosenIsKept() {
        openTheStep()
        choose("a", "b")

        val kept = context.contentResolver.persistedUriPermissions
        assertThat(kept.filter { it.isReadPermission }.map { it.uri.lastPathSegment }).containsExactly("a", "b")
    }

    @Test
    fun aPickerThatOffersNoLastingAccessStillHandsItsPicksOver() {
        val asked = mutableListOf<Uri>()
        val refusing = object : ContentResolver(context) {
            override fun takePersistableUriPermission(uri: Uri, modeFlags: Int) {
                asked += uri
                throw SecurityException("no persistable grant")
            }
        }
        val uris = listOf(Uri.parse("content://picker/a"), Uri.parse("content://picker/b"))

        refusing.keepReadAccess(uris)

        assertThat(asked).isEqualTo(uris)
    }

    private companion object {
        const val CLIP_MS = 42_000
    }
}
