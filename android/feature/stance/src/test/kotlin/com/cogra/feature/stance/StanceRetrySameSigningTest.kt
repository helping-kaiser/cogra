package com.cogra.feature.stance

import com.cogra.crypto.ActorKey
import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.ReaderStanding
import com.cogra.domain.StagedWriteView
import com.cogra.domain.WriteState
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.severance
import com.cogra.domain.stance.SeveranceQuote
import com.cogra.domain.stance.StanceAttempts
import com.cogra.domain.stance.StancePair
import com.cogra.domain.stance.StanceSignals
import com.cogra.domain.stance.StanceStanding
import com.cogra.domain.stance.StanceTarget
import com.cogra.domain.testing.AnswerLosingWriteRepository
import com.cogra.domain.testing.FakeBorrowedStanceRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.InMemoryKeptPickStore
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.ThrowingAccountRepository
import com.cogra.domain.testing.ThrowingStanceRepository
import com.cogra.domain.testing.signedInSession
import com.cogra.domain.testing.testGraphId
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test

private val TARGET = StanceTarget.Node("post-1")

/**
 * A stance's Retry asks THE SAME signing again (PadFailed.md:51, RowSigning.md:23
 * "the same pick is signed again"; SigningAfterClose.md:27 "the same signing is
 * asked again … AND NEVER anything else is signed"; SeveranceConfirm.md:33-35).
 * A stance is a sum of records and every prepare stages a record of its own, so a
 * Retry that prepares afresh beside a first attempt whose answer was lost sums the
 * pick twice. web's twins: `stance-attempts.ts`, `apollo-stance-data.ts` (#676,
 * #681, #700, #702).
 */
@OptIn(ExperimentalCoroutinesApi::class)
class StanceRetrySameSigningTest {

    private val dispatcher = StandardTestDispatcher()
    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val sealer = SealingWriteRepository(actor)
    private val host = AnswerLosingWriteRepository(sealer)

    /** [host], whose staged-write reads a test can hold open. */
    private val asked = object : WriteRepository by host {
        var readGate: CompletableDeferred<Unit>? = null

        override suspend fun stagedWrite(id: String): Outcome<StagedWriteView?> {
            readGate?.await()
            return host.stagedWrite(id)
        }
    }
    private val session = signedInSession()

    /** Every attempt the device keeps, shared by every holder as the app's singleton is. */
    private val attempts = StanceAttempts()

    /** A faithful stance repository that counts its prepares: every call stages NEW records. */
    private val stances = object : ThrowingStanceRepository() {
        val staged = mutableListOf<StancePair>()
        var severanceCalls = 0
        var net = StancePair.Origin
        var records = 0

        /** For each prepare, the handshakes this device still held when it ran. */
        val heldAtPrepare = mutableListOf<Set<String>>()

        /** Holds the next prepare open until completed, then lets every later one through. */
        var gate: CompletableDeferred<Unit>? = null

        var standingFails = false
        var quoteFails = false

        /** Holds the walk-back's quotes open. */
        var quoteGate: CompletableDeferred<Unit>? = null

        override suspend fun prepareStance(target: StanceTarget, pick: StancePair): Outcome<List<PreparedWriteView>> {
            gate?.let {
                gate = null
                it.await()
            }
            staged += pick
            heldAtPrepare += identity.handshakes.keys.toSet()
            return sealer.prepareStance((target as StanceTarget.Node).id, pick.pDirected, pick.pInterest)
        }

        override suspend fun standing(target: StanceTarget, includePending: Boolean): Outcome<StanceStanding> =
            if (standingFails) {
                Outcome.Failed(IllegalStateException("offline"))
            } else {
                Outcome.Success(StanceStanding(target, net, net, records, includePending, false))
            }

        override suspend fun severanceQuote(target: StanceTarget, includePending: Boolean): Outcome<SeveranceQuote> {
            quoteGate?.await()
            if (quoteFails) return Outcome.Failed(IllegalStateException("offline"))
            return Outcome.Success(
                SeveranceQuote(
                    target = target,
                    standing = net,
                    raw = net,
                    records = records,
                    alreadySevered = records == 0,
                    bundleRecords = records,
                ),
            )
        }

        override suspend fun prepareSeverance(target: StanceTarget): Outcome<List<PreparedWriteView>> {
            severanceCalls += 1
            heldAtPrepare += identity.handshakes.keys.toSet()
            val node = testGraphId((target as StanceTarget.Node).id)
            val walkBack = severance(node, net.pDirected, net.pInterest, records)
            return Outcome.Success(sealer.stageFaithful(Expectation(emptyList(), listOf(walkBack))))
        }
    }

    private val account = object : ThrowingAccountRepository() {
        override suspend fun borrowedView() = Outcome.Success(null)
    }

    private fun viewModel(signals: StanceSignals = StanceSignals()) = StanceViewModel(
        stances = stances,
        signer = WriteSigner(asked, identity),
        identity = identity,
        signals = signals,
        account = account,
        keptPicks = InMemoryKeptPickStore(),
        standing = ReaderStanding(),
        borrowed = FakeBorrowedStanceRepository(),
        tokens = session,
        stagedWrites = asked,
        attempts = attempts,
    )

    @Before
    fun setUp() = Dispatchers.setMain(dispatcher)

    @After
    fun tearDown() = Dispatchers.resetMain()

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    private fun StanceViewModel.entry() = state.value.targets.getValue(TARGET)

    /** A control read and its pad opened at [pick]. */
    private fun opened(
        pick: StancePair = PICK,
        signals: StanceSignals = StanceSignals(),
    ): StanceViewModel = viewModel(signals).apply {
        observe(TARGET)
        settle()
        onOpenPad(TARGET)
        settle()
        onPick(TARGET, pick)
    }

    /** Set pressed on the pad: the first signing. */
    private fun StanceViewModel.set() {
        onCommit(TARGET)
        settle()
    }

    private fun switchTo(account: String) {
        session.tokens.value = AuthTokens("access-$account", "refresh-$account", account)
    }

    // (a) The pad's Retry after a lost answer asks the same signing: no second record.

    @Test
    fun aLostSubmitAnswerThenThePadsRetryAsksTheSameRecordAndPreparesNothing() = runTest(dispatcher) {
        host.loseSubmits = 1
        val vm = opened()
        vm.set()
        assertThat(vm.entry().failed).isTrue()

        // PadFailed.md:3 — Retry takes Set's slot; pressing it is the same Set.
        vm.set()

        assertThat(stances.staged).containsExactly(PICK)
        assertThat(host.read).containsExactly("w1")
        assertThat(host.approved).containsExactly("w1")
        assertThat(vm.entry().failed).isFalse()
        assertThat(vm.entry().confirmation).isNotNull()
    }

    @Test
    fun aLostApprovalAnswerThenTheRowsRetryFindsItTakenAndSignsNothingTwice() = runTest(dispatcher) {
        host.loseApproves = 1
        val vm = viewModel().apply {
            observe(TARGET)
            settle()
        }
        // RowSigning.md:15 — the hold's signing did not go through.
        vm.onHoldDefault(TARGET)
        settle()
        assertThat(vm.entry().failed).isTrue()

        // RowSigning.md:23 — the same hold is signed again.
        vm.onRetrySigning(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(StancePair.TapDefault)
        assertThat(host.approved).containsExactly("w1")
        assertThat(vm.entry().failed).isFalse()
        assertThat(vm.entry().confirmation).isNotNull()
    }

    // (b) A changed pick over a first attempt already approved closes as taken.

    @Test
    fun aChangedPickOverAnApprovedFirstAttemptClosesAsTakenAndSignsNothingNew() = runTest(dispatcher) {
        host.loseApproves = 1
        val vm = opened()
        vm.set()
        assertThat(vm.entry().failed).isTrue()

        // PadFailed.md:15 — the pick moves while the fault stands.
        vm.onPick(TARGET, OTHER)
        vm.set()

        assertThat(stances.staged).containsExactly(PICK)
        assertThat(host.approved).containsExactly("w1")
        assertThat(vm.entry().pad).isEqualTo(PadMode.CLOSED)
        assertThat(vm.entry().failed).isFalse()
    }

    // (c) A changed pick over an unapproved first attempt retires it before preparing.

    @Test
    fun aChangedPickRetiresTheFirstAttemptBeforeTheNewOneIsPrepared() = runTest(dispatcher) {
        host.loseSubmits = 1
        val vm = opened()
        vm.set()
        assertThat(identity.handshakes.keys).contains("w1")

        vm.onPick(TARGET, OTHER)
        vm.set()

        assertThat(stances.staged).containsExactly(PICK, OTHER).inOrder()
        // The first attempt's material was gone when the second was prepared.
        assertThat(stances.heldAtPrepare[1]).doesNotContain("w1")
        assertThat(host.approved).doesNotContain("w1")
        assertThat(vm.entry().confirmation).isNotNull()
    }

    // (d) An expired first attempt is asked, then a fresh one is prepared.

    @Test
    fun anExpiredFirstAttemptIsAskedFirstAndThenPreparedAfresh() = runTest(dispatcher) {
        host.loseSubmits = 1
        val vm = opened()
        vm.set()
        host.hostSays("w1", WriteState.EXPIRED)

        vm.set()

        assertThat(host.read).contains("w1")
        assertThat(stances.staged).containsExactly(PICK, PICK)
        assertThat(vm.entry().confirmation).isNotNull()
    }

    // (e) A Retry under another account runs nothing; under its own it asks again.

    @Test
    fun aRetryUnderAnotherAccountRunsNothingAndTheAttemptStandsAgainUnderItsOwn() = runTest(dispatcher) {
        host.loseSubmits = 1
        val vm = opened()
        vm.set()
        assertThat(vm.entry().failed).isTrue()
        val before = vm.entry()

        // The fault's Retry is acct-a's: under acct-b it reads, retires,
        // prepares and signs nothing, and the fault line, the pad, its pick
        // and the sent act stand exactly as they were.
        switchTo("acct-b")
        vm.set()
        assertThat(host.read).isEmpty()
        assertThat(identity.handshakes.keys).contains("w1")
        assertThat(stances.staged).containsExactly(PICK)
        assertThat(vm.entry()).isEqualTo(before)
        assertThat(vm.entry().pad).isEqualTo(PadMode.STICKY)
        assertThat(vm.entry().sent).isEqualTo(PICK)

        // The row's Retry under acct-b is the same no.
        vm.onRetrySigning(TARGET)
        settle()
        assertThat(stances.staged).containsExactly(PICK)
        assertThat(vm.entry()).isEqualTo(before)

        // Back under acct-a, the Retry asks acct-a's first attempt again.
        switchTo("acct-a")
        vm.set()

        assertThat(stances.staged).containsExactly(PICK)
        assertThat(host.read).containsExactly("w1")
        assertThat(host.approved).containsExactly("w1")
        assertThat(vm.entry().confirmation).isNotNull()
    }

    @Test
    fun anotherAccountsOwnGestureNeverAsksOrRetiresTheAttempt() = runTest(dispatcher) {
        host.loseSubmits = 1
        val first = opened()
        first.set()

        // acct-b's own pick on a fresh control is acct-b's act: it reads and
        // retires nothing of acct-a's attempt.
        switchTo("acct-b")
        val other = opened()
        other.set()
        assertThat(host.read).isEmpty()
        assertThat(identity.handshakes.keys).contains("w1")
        assertThat(stances.staged).containsExactly(PICK, PICK)

        switchTo("acct-a")
        first.set()
        assertThat(stances.staged).containsExactly(PICK, PICK)
        assertThat(host.read).containsExactly("w1")
    }

    @Test
    fun aPressWhoseAccountChangesBeforeItsSigningSignsNothingUnderTheOther() = runTest(dispatcher) {
        val gate = CompletableDeferred<Unit>()
        stances.gate = gate
        val vm = opened()
        // The press is taken as acct-a; the account changes while it prepares.
        vm.onCommit(TARGET)
        settle()
        switchTo("acct-b")
        gate.complete(Unit)
        settle()

        assertThat(host.submitted).isEmpty()
        assertThat(vm.entry().confirmation).isNull()
        assertThat(vm.entry().busy).isFalse()
    }

    // (f) A pick's attempt and a walk-back's attempt never ask each other.

    @Test
    fun aWalkBackNeverAsksAPicksAttemptAndAPickNeverAsksAWalkBacks() = runTest(dispatcher) {
        stances.net = StancePair(0.4, 0.2)
        stances.records = 2
        // The pick's signing loses its answer.
        host.loseSubmits = 1
        val vm = opened()
        vm.set()
        assertThat(vm.entry().failed).isTrue()

        // The walk-back is its own gesture: it prepares its own batch and reads
        // nothing of the pick's.
        host.loseSubmits = 1
        vm.onOpenSeverance(TARGET)
        settle()
        vm.onConfirmSeverance(TARGET)
        settle()
        assertThat(stances.severanceCalls).isEqualTo(1)
        assertThat(host.read).isEmpty()
        assertThat(vm.entry().severance?.failed).isTrue()

        // SeveranceConfirm.md:33 — Walk it back reads Retry: the same batch.
        val walkBackIds = listOf("w2", "w3")
        vm.onConfirmSeverance(TARGET)
        settle()
        assertThat(stances.severanceCalls).isEqualTo(1)
        assertThat(host.read).containsExactlyElementsIn(walkBackIds)
        assertThat(vm.entry().walkedBack).isEqualTo(2)

        // The pick's Retry asks the pick's own record, never the walk-back's.
        vm.onRetrySigning(TARGET)
        settle()
        assertThat(stances.staged).containsExactly(PICK)
        assertThat(host.read).containsExactlyElementsIn(walkBackIds + "w1")
    }

    @Test
    fun theWalkBacksRetryAfterALostAnswerPreparesNoSecondBatch() = runTest(dispatcher) {
        stances.net = StancePair(0.4, 0.2)
        stances.records = 2
        host.loseApproves = 1
        val vm = viewModel().apply {
            observe(TARGET)
            settle()
        }
        vm.onOpenPad(TARGET)
        vm.onOpenSeverance(TARGET)
        settle()
        vm.onConfirmSeverance(TARGET)
        settle()
        assertThat(vm.entry().severance?.failed).isTrue()

        vm.onConfirmSeverance(TARGET)
        settle()

        assertThat(stances.severanceCalls).isEqualTo(1)
        assertThat(host.approved).containsExactly("w1", "w2")
        assertThat(vm.entry().walkedBack).isEqualTo(2)
    }

    // The empty sign's Retry is a pick's (EmptySignConfirm.md:35).

    @Test
    fun theEmptySignsRetryAsksTheSameRecord() = runTest(dispatcher) {
        host.loseSubmits = 1
        val vm = opened(StancePair.Origin)
        vm.set()
        assertThat(vm.entry().emptySign).isNotNull()
        vm.onConfirmEmptySign(TARGET)
        settle()
        assertThat(vm.entry().emptySign?.failed).isTrue()

        vm.onConfirmEmptySign(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(StancePair.Origin)
        assertThat(vm.entry().emptySign).isNull()
    }

    // An attempt in flight is not a failed attempt: another holder's commit is its own act.

    @Test
    fun aCommitWhileTheTargetsFirstIsStillSigningIsAnActOfItsOwn() = runTest(dispatcher) {
        val first = opened()
        val second = opened()
        val gate = CompletableDeferred<Unit>()
        stances.gate = gate
        // The first holds the target's slot while its prepare is open.
        first.onCommit(TARGET)
        settle()
        second.onCommit(TARGET)
        settle()
        gate.complete(Unit)
        settle()

        assertThat(stances.staged).containsExactly(PICK, PICK)
        assertThat(first.entry().confirmation).isNotNull()
        assertThat(second.entry().confirmation).isNotNull()
    }

    // -- A Retry never stages afresh while its first try may have landed (PadFailed.md:57
    // "the server is asked what became of the attempt before anything is signed AND NEVER a
    // second pick is signed"), whichever other holder pressed the same target --

    /**
     * Two holders press the same target at once: the first is still preparing, and the
     * second's approval lost its answer. [preparing] lets the first go on.
     */
    private class Pressed(
        val first: StanceViewModel,
        val second: StanceViewModel,
        val preparing: CompletableDeferred<Unit>,
    )

    private fun pressedAtOnce(): Pressed {
        val pressed = Pressed(opened(), opened(), CompletableDeferred())
        stances.gate = pressed.preparing
        pressed.first.set()
        host.loseApproves = 1
        pressed.second.set()
        assertThat(pressed.second.entry().failed).isTrue()
        assertThat(stances.staged).containsExactly(PICK)
        return pressed
    }

    @Test
    fun theRetryOfAPressBesideOneStillSigningAsksItsOwnRecord() = runTest(dispatcher) {
        val pressed = pressedAtOnce()

        pressed.second.set()

        assertThat(stances.staged).containsExactly(PICK)
        assertThat(host.read).containsExactly("w1")
        assertThat(host.approved).containsExactly("w1")
        assertThat(pressed.second.entry().failed).isFalse()
        pressed.preparing.complete(Unit)
        settle()
        assertThat(host.approved).containsExactly("w1", "w2")
    }

    @Test
    fun theRetryOfAPressBesideOneThatLandedSinceAsksItsOwnRecord() = runTest(dispatcher) {
        val pressed = pressedAtOnce()
        pressed.preparing.complete(Unit)
        settle()
        assertThat(pressed.first.entry().confirmation).isNotNull()

        pressed.second.set()

        assertThat(stances.staged).containsExactly(PICK, PICK)
        assertThat(host.approved).containsExactly("w1", "w2")
        assertThat(pressed.second.entry().failed).isFalse()
    }

    @Test
    fun ofTwoPressesThatBothFailedEachRetryAsksItsOwnRecord() = runTest(dispatcher) {
        val pressed = pressedAtOnce()
        host.loseSubmits = 1
        pressed.preparing.complete(Unit)
        settle()
        assertThat(pressed.first.entry().failed).isTrue()

        pressed.second.set()
        assertThat(host.approved).containsExactly("w1")
        pressed.first.set()

        assertThat(stances.staged).containsExactly(PICK, PICK)
        assertThat(host.approved).containsExactly("w1", "w2")
        assertThat(pressed.first.entry().failed).isFalse()
        assertThat(pressed.second.entry().failed).isFalse()
    }

    // SigningAfterClose.md:27: the first pick is what landed, and nothing else is signed.
    @Test
    fun aChangedPickOverAnApprovedPressBesideAnotherLandsAsThatPress() = runTest(dispatcher) {
        val pressed = pressedAtOnce()

        pressed.second.onPick(TARGET, OTHER)
        pressed.second.set()

        assertThat(stances.staged).containsExactly(PICK)
        assertThat(host.approved).containsExactly("w1")
        assertThat(pressed.second.entry().pad).isEqualTo(PadMode.CLOSED)
        pressed.preparing.complete(Unit)
        settle()
    }

    // Remembered like any other once the slot is free: a third holder's same pick asks it too.
    @Test
    fun aPressBesideAnotherThatFailedIsAskedByTheNextHolderToo() = runTest(dispatcher) {
        val first = opened()
        val second = opened()
        val firsts = CompletableDeferred<Unit>()
        val seconds = CompletableDeferred<Unit>()
        stances.gate = firsts
        first.set()
        stances.gate = seconds
        second.set()
        firsts.complete(Unit)
        settle()
        host.loseApproves = 1
        seconds.complete(Unit)
        settle()
        assertThat(second.entry().failed).isTrue()

        val third = opened()
        third.set()

        assertThat(stances.staged).containsExactly(PICK, PICK)
        assertThat(host.approved).containsExactly("w1", "w2")
        // And the second's own Retry finds it taken.
        second.set()
        assertThat(stances.staged).containsExactly(PICK, PICK)
        assertThat(second.entry().failed).isFalse()
    }

    // PadFailed.md:59: "the server answers that the attempt was taken … -> the pad closes".
    @Test
    fun aRetryWhosePickAnotherHolderLandedSinceSignsNothingMore() = runTest(dispatcher) {
        host.loseApproves = 1
        val first = opened()
        first.set()
        val second = opened()
        second.set()
        assertThat(second.entry().confirmation).isNotNull()

        first.set()

        assertThat(stances.staged).containsExactly(PICK)
        assertThat(host.approved).containsExactly("w1")
        assertThat(first.entry().failed).isFalse()
        assertThat(first.entry().pad).isEqualTo(PadMode.CLOSED)
        assertThat(first.entry().confirmation).isNotNull()
    }

    @Test
    fun aRetryWhileAnotherHolderAsksTheSameRecordStagesNothingBesideIt() = runTest(dispatcher) {
        host.loseSubmits = 1
        val first = opened()
        first.set()
        val second = opened()
        val reading = CompletableDeferred<Unit>().also { asked.readGate = it }
        second.set()
        val before = first.entry()

        first.set()
        assertThat(stances.staged).containsExactly(PICK)
        assertThat(identity.handshakes.keys).contains("w1")
        assertThat(first.entry()).isEqualTo(before)

        asked.readGate = null
        reading.complete(Unit)
        settle()
        first.set()
        assertThat(stances.staged).containsExactly(PICK)
        assertThat(host.approved).containsExactly("w1")
        assertThat(first.entry().failed).isFalse()
    }

    // PadFailed.md:61: the attempt was not taken, for the other holder let go of it.
    @Test
    fun aRetryWhosePickAnotherHolderRetiredSinceSignsItAfresh() = runTest(dispatcher) {
        host.loseSubmits = 1
        val first = opened()
        first.set()
        val second = opened(OTHER)
        second.set()
        assertThat(stances.staged).containsExactly(PICK, OTHER).inOrder()

        first.set()

        assertThat(stances.staged).containsExactly(PICK, OTHER, PICK).inOrder()
        assertThat(host.approved).containsExactly("w2", "w3")
        assertThat(first.entry().failed).isFalse()
    }

    // Nothing decided, nothing signed: the attempt is still the one the next Retry asks.
    @Test
    fun aRetryThatCannotReadItsOwnRecordKeepsItAndStagesNothing() = runTest(dispatcher) {
        val pressed = pressedAtOnce()
        host.readsFail = true
        pressed.second.set()
        assertThat(pressed.second.entry().failed).isTrue()
        host.readsFail = false

        pressed.second.set()

        assertThat(stances.staged).containsExactly(PICK)
        assertThat(host.approved).containsExactly("w1")
        assertThat(pressed.second.entry().failed).isFalse()
        pressed.preparing.complete(Unit)
        settle()
    }

    // A pad opened anew shows no fault, so its Set is no Retry: another opinion, signed as one.
    @Test
    fun aNewPickOverOneAnotherHolderLandedIsAnActOfItsOwn() = runTest(dispatcher) {
        host.loseApproves = 1
        val first = opened()
        first.set()
        val second = opened()
        second.set()
        first.onDismissPad(TARGET)
        first.onOpenPad(TARGET)
        first.onPick(TARGET, OTHER)

        first.set()

        assertThat(stances.staged).containsExactly(PICK, OTHER).inOrder()
        assertThat(host.approved).containsExactly("w1", "w2")
        assertThat(first.entry().failed).isFalse()
    }

    /**
     * [pick]'s signing lost its answer in one holder, another holder landed it, and
     * what stands by then ([net], [records]) makes the first one's Retry ask before it signs.
     */
    private fun retryThatAsks(pick: StancePair, net: StancePair, records: Int): StanceViewModel {
        host.loseApproves = 1
        val signals = StanceSignals()
        val first = opened(pick, signals)
        first.set()
        assertThat(first.entry().failed).isTrue()
        val second = opened(pick)
        second.set()
        assertThat(second.entry().confirmation).isNotNull()
        stances.net = net
        stances.records = records
        signals.announceSigned()
        settle()
        first.set()
        return first
    }

    // The dialog a Retry meets on its way is still that Retry (PadFailed.md:57, :59).
    @Test
    fun aRetryThatMeetsTheWalkBackDialogStillAsksItsOwnRecord() = runTest(dispatcher) {
        val pick = StancePair(-0.3, -0.2)
        stances.net = StancePair(0.6, 0.4)
        stances.records = 1
        val vm = retryThatAsks(pick, StancePair(0.3, 0.2), records = 2)
        assertThat(vm.entry().severance).isNotNull()

        vm.onConfirmSeverance(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(pick)
        assertThat(host.approved).containsExactly("w1")
        assertThat(vm.entry().severance).isNull()
        assertThat(vm.entry().failed).isFalse()
        assertThat(vm.entry().confirmation).isEqualTo(StancePair(0.3, 0.2))
    }

    @Test
    fun aRetryThatMeetsTheEmptySignsDialogStillAsksItsOwnRecord() = runTest(dispatcher) {
        stances.net = StancePair(0.3, 0.2)
        stances.records = 1
        val vm = retryThatAsks(StancePair.Origin, StancePair.Origin, records = 0)
        assertThat(vm.entry().emptySign).isNotNull()

        vm.onConfirmEmptySign(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(StancePair.Origin)
        assertThat(host.approved).containsExactly("w1")
        assertThat(vm.entry().emptySign).isNull()
        assertThat(vm.entry().failed).isFalse()
    }

    // -- An attempt is asked by the Retry of the fault it stands for, never by another act's --

    /**
     * One holder's [PICK] lost its approval's answer, and another holder landed it since:
     * nothing is left in the slot, and the first one's fault still stands on its open pad.
     */
    private fun landedElsewhere(signals: StanceSignals = StanceSignals()): StanceViewModel {
        host.loseApproves = 1
        val first = opened(signals = signals)
        first.set()
        assertThat(first.entry().failed).isTrue()
        val second = opened()
        second.set()
        assertThat(second.entry().confirmation).isNotNull()
        return first
    }

    /** The pad closed and opened again at [OTHER]: no fault stands on it. */
    private fun StanceViewModel.reopenedAtOther() {
        onDismissPad(TARGET)
        onOpenPad(TARGET)
        onPick(TARGET, OTHER)
        assertThat(entry().failed).isFalse()
    }

    /** Set pressed while the standing has to be read again and cannot be. */
    private fun StanceViewModel.setUnread(signals: StanceSignals) {
        signals.announceSigned()
        settle()
        stances.standingFails = true
        set()
        assertThat(entry().failed).isTrue()
        stances.standingFails = false
    }

    @Test
    fun aNewPickThatFailedOnItsReadIsSignedByItsRetry() = runTest(dispatcher) {
        val signals = StanceSignals()
        val vm = landedElsewhere(signals)
        vm.reopenedAtOther()
        vm.setUnread(signals)

        vm.set()

        assertThat(stances.staged).containsExactly(PICK, OTHER).inOrder()
        assertThat(host.approved).containsExactly("w1", "w2").inOrder()
        assertThat(vm.entry().failed).isFalse()
    }

    @Test
    fun aNewPickThatFailedOnItsQuoteIsSignedByItsRetry() = runTest(dispatcher) {
        stances.net = StancePair(-0.6, 0.1)
        stances.records = 1
        val vm = landedElsewhere()
        vm.reopenedAtOther()
        stances.quoteFails = true
        vm.set()
        assertThat(vm.entry().failed).isTrue()
        stances.quoteFails = false

        vm.set()
        vm.onConfirmSeverance(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(PICK, OTHER).inOrder()
        assertThat(host.approved).containsExactly("w1", "w2").inOrder()
    }

    @Test
    fun aHoldOverAnotherPicksFaultSignsTheHoldsPick() = runTest(dispatcher) {
        val vm = landedElsewhere()
        vm.onDismissPad(TARGET)

        vm.onHoldDefault(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(PICK, StancePair.TapDefault).inOrder()
        assertThat(host.approved).containsExactly("w1", "w2").inOrder()
    }

    @Test
    fun aHoldThatAsksOverAnotherPicksFaultSignsTheHoldsPick() = runTest(dispatcher) {
        stances.net = StancePair(-0.1, -0.1)
        stances.records = 1
        val vm = landedElsewhere()
        vm.onDismissPad(TARGET)

        vm.onHoldDefault(TARGET)
        settle()
        assertThat(vm.entry().severance).isNotNull()
        vm.onConfirmSeverance(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(PICK, StancePair.TapDefault).inOrder()
        assertThat(host.approved).containsExactly("w1", "w2").inOrder()
    }

    // A hold whose dialog never opened is no act: the fault that stood stands again, with its attempt.
    @Test
    fun aHoldDroppedOnItsWayLeavesTheFaultsRetryItsOwnRecord() = runTest(dispatcher) {
        stances.net = StancePair(-0.1, -0.1)
        stances.records = 1
        val vm = landedElsewhere()
        vm.onDismissPad(TARGET)
        val quote = CompletableDeferred<Unit>().also { stances.quoteGate = it }
        vm.onHoldDefault(TARGET)
        settle()
        vm.onDismissPad(TARGET)
        quote.complete(Unit)
        settle()
        assertThat(vm.entry().severance).isNull()

        vm.onRetrySigning(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(PICK)
        assertThat(host.approved).containsExactly("w1")
        assertThat(vm.entry().failed).isFalse()
    }

    // The same fault through every Retry of it, one that could not read the standing included.
    @Test
    fun aRetryAfterOneThatCouldNotReadTheStandingStillFindsItsPickLanded() = runTest(dispatcher) {
        val signals = StanceSignals()
        val vm = landedElsewhere(signals)
        vm.setUnread(signals)

        vm.set()

        assertThat(stances.staged).containsExactly(PICK)
        assertThat(host.approved).containsExactly("w1")
        assertThat(vm.entry().failed).isFalse()
        assertThat(vm.entry().pad).isEqualTo(PadMode.CLOSED)
    }

    // Nobody else remembers an attempt staged beside another: it is asked before anything is signed.
    @Test
    fun aNewPickOverAnAttemptOnlyItsHolderRemembersAsksThatOneFirst() = runTest(dispatcher) {
        val signals = StanceSignals()
        val first = opened()
        val second = opened(signals = signals)
        val preparing = CompletableDeferred<Unit>().also { stances.gate = it }
        first.set()
        host.loseApproves = 1
        second.set()
        assertThat(second.entry().failed).isTrue()
        second.reopenedAtOther()
        second.setUnread(signals)
        assertThat(stances.staged).containsExactly(PICK)

        second.set()

        assertThat(stances.staged).containsExactly(PICK)
        assertThat(host.read).containsExactly("w1")
        assertThat(second.entry().pad).isEqualTo(PadMode.CLOSED)
        preparing.complete(Unit)
        settle()
    }

    private companion object {
        val PICK = StancePair(0.3, 0.2)
        val OTHER = StancePair(0.6, -0.1)
    }
}
