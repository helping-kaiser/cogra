package com.cogra.feature.profile.avatar

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import com.cogra.crypto.ActorKey
import com.cogra.domain.AuthTokens
import com.cogra.domain.MediaAssetView
import com.cogra.domain.MediaFieldUpdate
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.ProfileView
import com.cogra.domain.StagedWriteView
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.profile.SignedProfile
import com.cogra.domain.profile.over
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.signing.SentProfile
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.InMemoryDidntSignStore
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.ThrowingMediaProcessor
import com.cogra.domain.testing.ThrowingMediaRepository
import com.cogra.domain.testing.ThrowingProfileRepository
import com.cogra.domain.testing.ThrowingWriteRepository
import com.cogra.domain.testing.faithfulProfileUpdate
import com.cogra.domain.testing.fakeUpload
import com.cogra.domain.testing.testProfile
import com.cogra.feature.profile.ProfileChanges
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import kotlinx.coroutines.withContext
import org.junit.After
import org.junit.Before

/**
 * The avatar flow's test harness: the scripted repositories, the session, the
 * signing holder and the helpers both of its test classes drive the flow with.
 */
@OptIn(ExperimentalCoroutinesApi::class)
abstract class AvatarFlowHarness {

    protected val dispatcher = StandardTestDispatcher()
    protected val actor = ActorKey.generate()
    protected val identity = FakeIdentityStore().apply { seed = actor.seed() }
    protected val sealer = SealingWriteRepository(actor)

    /** The sealer, its submit answered by [submitOutcome] when one is scripted. */
    protected var submitOutcome: Outcome<StagedWriteView>? = null
    protected val writes = object : WriteRepository by sealer {
        override suspend fun submitProposal(stagedWriteId: String, signatureBase64: String): Outcome<StagedWriteView> =
            submitOutcome ?: sealer.submitProposal(stagedWriteId, signatureBase64)
    }

    protected class ScriptedProfiles(private val sealer: SealingWriteRepository) :
        ThrowingProfileRepository() {
        var mine: Outcome<ProfileView?> = Outcome.Success(
            testProfile(
                id = TEST_PROFILE_ID,
                handle = "jakob",
                displayName = "Jakob",
                bio = "Old bio",
                websiteUrl = "https://example.test",
            ),
        )
        var prepareOutcome: Outcome<List<PreparedWriteView>>? = null
        var lastUpdate: Triple<String, String?, String?>? = null
        var lastAvatar: MediaFieldUpdate? = null
        var prepareCalls = 0

        override suspend fun myProfile(): Outcome<ProfileView?> = mine

        /** Where the last change stands, one answer per read; empty means landed. */
        val standings = ArrayDeque<Outcome<Boolean?>>()
        var standingReads = 0

        override suspend fun myProfileLanded(): Outcome<Boolean?> {
            standingReads += 1
            return standings.removeFirstOrNull() ?: Outcome.Success(true)
        }

        override suspend fun prepareProfileUpdate(
            displayName: String,
            bio: String?,
            websiteUrl: String?,
            avatar: MediaFieldUpdate,
        ): Outcome<List<PreparedWriteView>> {
            prepareCalls += 1
            lastUpdate = Triple(displayName, bio, websiteUrl)
            lastAvatar = avatar
            return prepareOutcome ?: Outcome.Success(
                sealer.stageFaithful(
                    faithfulProfileUpdate(TEST_PROFILE_ID, SentProfile(displayName, bio, websiteUrl, avatar)),
                ),
            )
        }
    }

    protected class ScriptedMedia : ThrowingMediaRepository() {
        var outcome: Outcome<MediaAssetView> = Outcome.Success(fakeUpload("m1"))
        var calls = 0

        /** The upload hangs until the test lets it through: a picture still on its way. */
        var gate: CompletableDeferred<Unit>? = null

        /** How many held uploads were aborted: their coroutine cancelled, as Apollo hears it. */
        var aborted = 0

        /** An aborted upload answers all the same: the answer that was already on its way. */
        var answersLate = false

        override suspend fun uploadMedia(picture: ProcessedPicture): Outcome<MediaAssetView> {
            calls += 1
            val held = gate ?: return outcome
            val answer = outcome
            try {
                held.await()
            } catch (cancelled: CancellationException) {
                aborted += 1
                if (!answersLate) throw cancelled
                withContext(NonCancellable) { held.await() }
                return answer
            }
            return outcome
        }
    }

    protected class ScriptedProcessor : ThrowingMediaProcessor() {
        var processed: ProcessedPicture? = ProcessedPicture(ByteArray(4), 100, 100)
        var lastCrop: CropSpec? = null

        /** The framing hangs until the test lets it through: a picture not framed yet. */
        var gate: CompletableDeferred<Unit>? = null

        override suspend fun process(uri: String, crop: CropSpec): ProcessedPicture? {
            lastCrop = crop
            gate?.await()
            return processed
        }
    }

    protected val profiles = ScriptedProfiles(sealer)
    protected val media = ScriptedMedia()
    protected val processor = ScriptedProcessor()
    protected val session = FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", TEST_PROFILE_ID) }
    protected val signedProfile = SignedProfile(session, TestScope(dispatcher))
    protected val didntSignStore = InMemoryDidntSignStore()
    protected val rows = DidntSignRows(didntSignStore, ThrowingWriteRepository())
    protected val changes = ProfileChanges(session, TestScope(dispatcher), rows)

    protected fun viewModel() = AvatarFlowViewModel(
        profiles,
        media,
        processor,
        WriteSigner(writes, identity),
        signedProfile,
        identity,
        changes,
        TestScope(dispatcher),
    )

    /** Picked, cropped, and stepped on to the seal — the happy path's setup. */
    protected fun startedAtSeal(crop: CropSpec? = null, vm: AvatarFlowViewModel = viewModel()): AvatarFlowViewModel {
        vm.onPicked("content://pick/1")
        crop?.let { vm.onCropCommitted(it) }
        vm.onNext()
        dispatcher.scheduler.advanceUntilIdle()
        return vm
    }

    protected suspend fun line() = changes.line.first()

    protected fun laid() = signedProfile.laid.value.over(TEST_PROFILE_ID)

    @Before
    fun setDispatcher() = Dispatchers.setMain(dispatcher)

    @After
    fun resetDispatcher() = Dispatchers.resetMain()

    /** The ViewModel in a store, cleared the way a popped back-stack entry clears it. */
    protected fun stored(store: ViewModelStore): AvatarFlowViewModel =
        ViewModelProvider(
            store,
            object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T = viewModel() as T
            },
        )[AvatarFlowViewModel::class.java]

    /** Pressed, then closed while the upload still runs: the seal is gone, the act goes on. */
    protected fun closedWhileUploading(outcome: Outcome<MediaAssetView> = Outcome.Success(fakeUpload("m1"))) {
        media.gate = CompletableDeferred()
        media.outcome = outcome
        val store = ViewModelStore()
        val vm = startedAtSeal(vm = stored(store))
        vm.seal.onSign()
        dispatcher.scheduler.advanceUntilIdle()
        vm.seal.onLeave()
        store.clear()
        dispatcher.scheduler.advanceUntilIdle()
    }

    protected fun answerTheUpload() {
        media.gate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        media.gate = null
    }
}
