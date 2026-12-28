package com.cogra.feature.profile.avatar

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import com.cogra.crypto.ActorKey
import com.cogra.domain.AuthTokens
import com.cogra.domain.MediaAssetView
import com.cogra.domain.Outcome
import com.cogra.domain.StagedWriteView
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.media.CropSpec
import com.cogra.domain.profile.SignedProfile
import com.cogra.domain.profile.over
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.store.IdentityStore
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.InMemoryDidntSignStore
import com.cogra.domain.testing.ScriptedMedia
import com.cogra.domain.testing.ScriptedProcessor
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.fakeUpload
import com.cogra.domain.testing.testProfile
import com.cogra.feature.profile.ProfileChanges
import com.cogra.feature.profile.ScriptedApproval
import com.cogra.feature.profile.ScriptedProfiles
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import java.io.IOException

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

    /** How many submits the server takes while their answers are lost. */
    protected var submitAnswersLost = 0

    /** A submit, and a read of a staged write, hang until the test lets them through: a signing being asked. */
    protected var writesGate: CompletableDeferred<Unit>? = null

    /** No approval reaches the server while set. */
    protected var approvesUnanswered = false

    /** How the next approvals end, once scripted. */
    protected var approval: ScriptedApproval? = null

    /** Every approval sent, by its staged write. */
    protected val approves = mutableListOf<String>()

    /** What the server holds of the one staged write now. */
    protected fun serverSays(state: WriteState) {
        val held = sealer.staged.values.single()
        sealer.staged[held.id] = held.copy(state = state)
    }

    /** No read of a staged write is answered while set. */
    protected var readsUnanswered = false

    /** Every read of a staged write. */
    protected val reads = mutableListOf<String>()

    /** What changes while a read is on its way: run as each one goes out, handed its number, from 1. */
    protected var onRead: (Int) -> Unit = {}

    /** The next reads' answers, in place of what the server holds. */
    protected val readAnswers = ArrayDeque<Outcome<StagedWriteView?>>()

    /** Whether the session a read is asked in owns the write: the server answers anyone else with null. */
    protected var askedAsOwner: () -> Boolean = { true }

    /** An approval hangs until the test lets it through. */
    protected var approveGate: CompletableDeferred<Unit>? = null
    protected val writes = object : WriteRepository by sealer {
        override suspend fun submitProposal(stagedWriteId: String, signatureBase64: String): Outcome<StagedWriteView> {
            writesGate?.await()
            submitOutcome?.let { return it }
            val taken = sealer.submitProposal(stagedWriteId, signatureBase64)
            if (submitAnswersLost == 0) return taken
            submitAnswersLost -= 1
            return Outcome.Failed(IOException("the answer was lost"))
        }

        override suspend fun approveAct(stagedWriteId: String, signatureBase64: String): Outcome<StagedWriteView> {
            approves += stagedWriteId
            approveGate?.await()
            approval?.let { scripted ->
                scripted.holds?.let(::serverSays)
                return scripted.answer
            }
            if (approvesUnanswered) return Outcome.Failed(IOException("no answer"))
            return sealer.approveAct(stagedWriteId, signatureBase64)
        }

        override suspend fun stagedWrite(id: String): Outcome<StagedWriteView?> {
            writesGate?.await()
            reads += id
            onRead(reads.size)
            if (readsUnanswered) return Outcome.Failed(IOException("no answer"))
            readAnswers.removeFirstOrNull()?.let { return it }
            if (!askedAsOwner()) return Outcome.Success(null)
            val held = sealer.stagedWrite(id)
            return if (held == Outcome.Success(null)) Outcome.Success(unsubmitted[id]) else held
        }
    }

    /** The prepared writes no submit reached, as the server serves them; empty unless [servesUnsubmitted]. */
    private val unsubmitted = mutableMapOf<String, StagedWriteView>()

    /** A write prepared and never submitted reads back as awaiting its pre-signature. */
    protected var servesUnsubmitted = false

    protected val profiles = ScriptedProfiles(
        sealer,
        testProfile(
            id = TEST_PROFILE_ID,
            handle = "jakob",
            displayName = "Jakob",
            bio = "Old bio",
            websiteUrl = "https://example.test",
        ),
    ) { prepared ->
        if (servesUnsubmitted) {
            prepared.forEach {
                unsubmitted[it.id] =
                    StagedWriteView(it.id, WriteState.AWAITING_PRE_SIGN, it.family, it.canonicalProposal, null, null)
            }
        }
    }
    protected val media = ScriptedMedia()
    protected val processor = ScriptedProcessor()
    protected val session = FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", TEST_PROFILE_ID) }
    protected val signedProfile = SignedProfile(session, TestScope(dispatcher))
    protected val didntSignStore = InMemoryDidntSignStore()
    protected val rows = DidntSignRows(didntSignStore, writes)
    protected val changes = ProfileChanges(session, TestScope(dispatcher), rows)

    /** The device itself has no network at all, as its system says. */
    protected var noNetwork = false

    protected fun viewModel(custody: IdentityStore = identity) = AvatarFlowViewModel(
        profiles,
        media,
        processor,
        WriteSigner(writes, identity),
        signedProfile,
        custody,
        changes,
        writes,
        { noNetwork },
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

    /** Another account signs in: every read of the session answers for it from here on. */
    protected fun switchedAccount() {
        session.tokens.value = AuthTokens("b", "r", "account-b")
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
