package com.cogra.feature.profile

import androidx.lifecycle.ViewModel
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.ViewModelStore
import com.cogra.crypto.ActorKey
import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.StagedWriteView
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntLandCard
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.profile.SignedProfile
import com.cogra.domain.profile.over
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.InMemoryDidntSignStore
import com.cogra.domain.testing.ScriptedMedia
import com.cogra.domain.testing.ScriptedProcessor
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.ThrowingWriteRepository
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
 * The profile edit's test harness: the scripted repositories, the session, the
 * signing holder and the helpers both of its test classes drive the edit with.
 */
@OptIn(ExperimentalCoroutinesApi::class)
abstract class ProfileEditHarness {
    protected val dispatcher = StandardTestDispatcher()
    protected val actor = ActorKey.generate()
    protected val identity = FakeIdentityStore().apply { seed = actor.seed() }
    protected val sealer = SealingWriteRepository(actor)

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
            if (submitAnswersLost > 0) {
                submitAnswersLost -= 1
                inner.submitProposal(stagedWriteId, signatureBase64)
                return Outcome.Failed(IOException("the answer was lost"))
            }
            return submitOutcome ?: inner.submitProposal(stagedWriteId, signatureBase64)
        }

        /** How many submits the server takes while their answers are lost. */
        var submitAnswersLost = 0

        /** The approval leaves and its answer is lost: the server holds it unconfirmed, the device hears nothing. */
        var approvalLost = false

        /** How that approval came back: no answer, or a fault that decides nothing. */
        var approvalFault: Exception = IOException("the answer was lost")

        /** How the next approvals end, once scripted. */
        var approval: ScriptedApproval? = null

        /** An approval hangs until the test lets it through. */
        var approveGate: CompletableDeferred<Unit>? = null

        /** Every approval sent, by its staged write. */
        val approves = mutableListOf<String>()

        /** No read of a staged write is answered while set. */
        var readsUnanswered = false

        /** Every read of a staged write. */
        val reads = mutableListOf<String>()

        /** What changes while a read is on its way: run as each one goes out, handed its number, from 1. */
        var onRead: (Int) -> Unit = {}

        /** The next reads' answers, in place of what the server holds. */
        val readAnswers = ArrayDeque<Outcome<StagedWriteView?>>()

        /** Whether the session a read is asked in owns the write: the server answers anyone else with null. */
        var askedAsOwner: () -> Boolean = { true }

        /** What the server holds of the one staged write now. */
        fun serverSays(state: WriteState) {
            val held = inner.staged.values.single()
            inner.staged[held.id] = held.copy(state = state)
        }

        override suspend fun approveAct(stagedWriteId: String, signatureBase64: String): Outcome<StagedWriteView> {
            approves += stagedWriteId
            approveGate?.await()
            approval?.let { scripted ->
                scripted.holds?.let(::serverSays)
                return scripted.answer
            }
            if (!approvalLost) return inner.approveAct(stagedWriteId, signatureBase64)
            val held = inner.staged[stagedWriteId]
            if (held != null) inner.staged[stagedWriteId] = held.copy(state = WriteState.APPROVAL_UNCONFIRMED)
            return Outcome.Failed(approvalFault)
        }

        override suspend fun stagedWrite(id: String): Outcome<StagedWriteView?> {
            reads += id
            onRead(reads.size)
            if (readsUnanswered) return Outcome.Failed(IOException("no answer"))
            readAnswers.removeFirstOrNull()?.let { return it }
            if (!askedAsOwner()) return Outcome.Success(null)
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
    protected val profiles = ScriptedProfiles(sealer) { writes.serve(it) }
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

    /** The device itself has no network at all, as its system says. */
    protected var noNetwork = false

    protected fun viewModel() = ProfileEditViewModel(
        profiles,
        media,
        processor,
        WriteSigner(writes, identity),
        signedProfile,
        changes,
        identity,
        writes,
        { noNetwork },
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
