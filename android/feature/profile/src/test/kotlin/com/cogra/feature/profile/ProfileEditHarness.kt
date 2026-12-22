package com.cogra.feature.profile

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
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntLandCard
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.media.CropSpec
import com.cogra.domain.media.ProcessedPicture
import com.cogra.domain.profile.SignedProfile
import com.cogra.domain.profile.over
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
import java.io.IOException

/**
 * The profile edit's test harness: the scripted repositories, the session, the
 * signing holder and the helpers both of its test classes drive the edit with.
 */
@OptIn(ExperimentalCoroutinesApi::class)
abstract class ProfileEditHarness {
    protected val dispatcher = StandardTestDispatcher()
    protected val actor = ActorKey.generate()
    protected val identity = FakeIdentityStore().apply { seed = actor.seed() }
    protected val sealer = SealingWriteRepository(actor)

    protected class ScriptedProfiles(
        private val sealer: SealingWriteRepository,
        private val writes: GatedWrites,
    ) : ThrowingProfileRepository() {
        var mine: Outcome<ProfileView?> = Outcome.Success(
            testProfile(id = TEST_PROFILE_ID, handle = "jakob", displayName = "Jakob", bio = "Old bio"),
        )
        var prepareOutcome: Outcome<List<PreparedWriteView>>? = null
        var lastUpdate: Triple<String, String?, String?>? = null
        var prepareCalls = 0

        override suspend fun myProfile(): Outcome<ProfileView?> = mine

        /** Where the last change stands, one answer per read; empty means landed. */
        val standings = ArrayDeque<Outcome<Boolean?>>()

        override suspend fun myProfileLanded(): Outcome<Boolean?> =
            standings.removeFirstOrNull() ?: Outcome.Success(true)

        var lastAvatar: MediaFieldUpdate? = null

        /** The prepare hangs until the test lets it through: a change still signing. */
        var prepareGate: CompletableDeferred<Unit>? = null

        override suspend fun prepareProfileUpdate(
            displayName: String,
            bio: String?,
            websiteUrl: String?,
            avatar: MediaFieldUpdate,
        ): Outcome<List<PreparedWriteView>> {
            prepareCalls += 1
            prepareGate?.await()
            lastUpdate = Triple(displayName, bio, websiteUrl)
            lastAvatar = avatar
            val outcome = prepareOutcome ?: Outcome.Success(
                sealer.stageFaithful(
                    faithfulProfileUpdate(TEST_PROFILE_ID, SentProfile(displayName, bio, websiteUrl, avatar)),
                ),
            )
            if (outcome is Outcome.Success) writes.serve(outcome.value)
            return outcome
        }
    }

    /** The upload half of the avatar path, scripted per test. */
    protected class ScriptedMedia : ThrowingMediaRepository() {
        var outcome: Outcome<MediaAssetView> = Outcome.Success(
            fakeUpload("m1"),
        )
        var calls = 0

        /** The upload hangs until the test lets it through. */
        var gate: CompletableDeferred<Unit>? = null

        /** How many held uploads were aborted: their coroutine cancelled, as Apollo hears it. */
        var aborted = 0

        /** An aborted upload answers all the same: the answer that was already on its way. */
        var answersLate = false

        override suspend fun uploadMedia(
            picture: ProcessedPicture,
        ): Outcome<MediaAssetView> {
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

    /** The pipeline, scripted: null is "these bytes are not a picture". */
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

    /**
     * The signing legs over [sealer], scriptable: the submit can hang until the
     * test lets it through (a change still signing) or fail with no answer, and
     * every submit is counted. A staged write the server prepared but nothing
     * submitted yet reads back as awaiting its pre-signature, as the server
     * serves it, so a Retry's [WriteSigner.signAgain] finds it.
     */
    protected class GatedWrites(private val inner: SealingWriteRepository) : ThrowingWriteRepository() {
        var submitGate: CompletableDeferred<Unit>? = null
        var submitOutcome: Outcome<StagedWriteView>? = null
        val submits = mutableListOf<String>()
        private val served = mutableMapOf<String, PreparedWriteView>()

        fun serve(views: List<PreparedWriteView>) = views.onEach { served[it.id] = it }

        override suspend fun hostPublicKey(): Outcome<ByteArray> = inner.hostPublicKey()

        override suspend fun submitProposal(stagedWriteId: String, signatureBase64: String): Outcome<StagedWriteView> {
            submits += stagedWriteId
            submitGate?.await()
            return submitOutcome ?: inner.submitProposal(stagedWriteId, signatureBase64)
        }

        /** The approval leaves and its answer is lost: the server holds it unconfirmed, the device hears nothing. */
        var approvalLost = false

        override suspend fun approveAct(stagedWriteId: String, signatureBase64: String): Outcome<StagedWriteView> {
            if (!approvalLost) return inner.approveAct(stagedWriteId, signatureBase64)
            val held = inner.staged[stagedWriteId]
            if (held != null) inner.staged[stagedWriteId] = held.copy(state = WriteState.APPROVAL_UNCONFIRMED)
            return Outcome.Failed(IOException("the answer was lost"))
        }

        override suspend fun stagedWrite(id: String): Outcome<StagedWriteView?> {
            inner.staged[id]?.let { return Outcome.Success(it) }
            val view = served[id] ?: return Outcome.Success(null)
            return Outcome.Success(
                StagedWriteView(
                    id = id,
                    state = WriteState.AWAITING_PRE_SIGN,
                    family = view.family,
                    canonicalProposal = view.canonicalProposal,
                    verifiedAct = null,
                    recordId = null,
                ),
            )
        }
    }

    protected val writes = GatedWrites(sealer)
    protected val profiles = ScriptedProfiles(sealer, writes)
    protected val media = ScriptedMedia()
    protected val processor = ScriptedProcessor()
    protected val session = FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", TEST_PROFILE_ID) }
    protected val signedProfile = SignedProfile(session, TestScope(dispatcher))

    /** The `Didn't sign` rows a closed change writes, over an in-memory store with the real one's laws. */
    protected val didntSignStore = InMemoryDidntSignStore()
    protected val rows = DidntSignRows(didntSignStore, writes)
    protected val changes = ProfileChanges(session, TestScope(dispatcher), rows)

    /**
     * The active account's `Your profile change didn't land`, as the rows' store holds it
     * (ComposeExpired.md:23), or null while none stands under that account.
     */
    protected suspend fun profileChangeCard(): DidntLandCard? = session.current()?.accountId?.let { account ->
        didntSignStore.cardsOf(account).firstOrNull { it.kind == DidntSignKind.PROFILE_CHANGE }
    }

    /** The account's rows as custody holds them now (in-flight entries are no rows). */
    protected suspend fun rowsOf(account: String = TEST_PROFILE_ID) = rows.rows(account)

    /** Every entry of the account, in-flight ones included. */
    protected suspend fun entriesOf(account: String = TEST_PROFILE_ID) = didntSignStore.entries(account)

    protected fun viewModel() = ProfileEditViewModel(
        profiles,
        media,
        processor,
        WriteSigner(writes, identity),
        signedProfile,
        changes,
        identity,
        TestScope(dispatcher),
    )

    /** Save asks the server to prepare and opens the seal; its commit signs. */
    protected fun ProfileEditViewModel.save() {
        onSubmit()
        dispatcher.scheduler.advanceUntilIdle()
        seal.onSign()
    }

    @Before
    fun setDispatcher() = Dispatchers.setMain(dispatcher)

    @After
    fun resetDispatcher() = Dispatchers.resetMain()

    protected fun laid() = signedProfile.laid.value.over(TEST_PROFILE_ID)

    protected suspend fun line() = changes.line.first()

    /** The ViewModel in a store, cleared the way a popped back-stack entry clears it. */
    protected fun storedViewModel(store: ViewModelStore): ProfileEditViewModel =
        ViewModelProvider(
            store,
            object : ViewModelProvider.Factory {
                @Suppress("UNCHECKED_CAST")
                override fun <T : ViewModel> create(modelClass: Class<T>): T = viewModel() as T
            },
        )[ProfileEditViewModel::class.java]

    protected fun switchTo(account: String?) {
        session.tokens.value = account?.let { AuthTokens("a2", "r2", it) }
    }
}
