package com.cogra.feature.stance

import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.ActorRef
import com.cogra.domain.AuthTokens
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.PreparedWriteView
import com.cogra.domain.ReaderStanding
import com.cogra.domain.ServerFaultException
import com.cogra.domain.UserError
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.signing.severance
import com.cogra.domain.stance.KeptFamily
import com.cogra.domain.stance.KeptPickStore
import com.cogra.domain.stance.SeveranceQuote
import com.cogra.domain.stance.StanceAttempts
import com.cogra.domain.stance.StanceInputMode
import com.cogra.domain.stance.StancePair
import com.cogra.domain.stance.StanceProjection
import com.cogra.domain.stance.StanceSignals
import com.cogra.domain.stance.StanceStanding
import com.cogra.domain.stance.StanceTarget
import com.cogra.domain.stance.localLanding
import com.cogra.domain.testing.FakeBorrowedStanceRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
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
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.UnconfinedTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test

private val TARGET = StanceTarget.Node("post-1")

@OptIn(ExperimentalCoroutinesApi::class)
class StanceViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val writes = SealingWriteRepository(actor)
    private val signals = StanceSignals()

    /** Records exactly what the control asked for; nothing is derived. */
    private val stances = object : ThrowingStanceRepository() {
        val staged = mutableListOf<StancePair>()
        val projected = mutableListOf<StancePair>()
        var net = StancePair.Origin

        /**
         * The sums behind [net], before the clip. They default to the
         * fold, which is the truth for any bundle inside `±1`; a test
         * about clipping sets them apart deliberately.
         */
        var raw: StancePair? = null
        var records = 0

        /** `StanceBundle.severed`: walked back to nothing — never true of an empty sign's (0, 0). */
        var severed = false
        var prepareOutcome: Outcome<List<PreparedWriteView>>? = null
        var severanceOutcome: Outcome<List<PreparedWriteView>>? = null
        var severanceCalls = 0

        /** Holds the write open, so the pending answer is observable. */
        var gate: CompletableDeferred<Unit>? = null

        override suspend fun prepareStance(
            target: StanceTarget,
            pick: StancePair,
        ): Outcome<List<PreparedWriteView>> {
            gate?.await()
            staged += pick
            return prepareOutcome ?: when (target) {
                is StanceTarget.Node -> writes.prepareStance(target.id, pick.pDirected, pick.pInterest)
                is StanceTarget.Topic -> writes.prepareTopicStance(target.name, pick.pDirected, pick.pInterest)
            }
        }

        var standingCalls = 0
        var standingFails = false

        /** Holds the standing's read open. */
        var standingGate: CompletableDeferred<Unit>? = null
        val standingPending = mutableListOf<Boolean>()

        /** The next standing reads, each held until its own answer; after them, what stands. */
        val standings = ArrayDeque<CompletableDeferred<Outcome<StanceStanding>>>()

        override suspend fun standing(target: StanceTarget, includePending: Boolean): Outcome<StanceStanding> {
            standingCalls += 1
            standingPending += includePending
            standings.removeFirstOrNull()?.let { return it.await() }
            standingGate?.await()
            if (standingFails) return Outcome.Failed(IllegalStateException("no route to host"))
            return Outcome.Success(
                StanceStanding(target, net, raw ?: net, records, includePending, severed),
            )
        }

        /**
         * Kept only to catch a regression: the pad folds locally now, so
         * a drag that reaches this at all has put a round trip back
         * under the thumb (design.md §8.3). Tests assert [projected]
         * stays empty.
         */
        override suspend fun projection(
            target: StanceTarget,
            pick: StancePair,
            includePending: Boolean,
        ): Outcome<StanceProjection> {
            projected += pick
            return Outcome.Success(localLanding(raw ?: net, pick))
        }

        /** The sums the last quote was read at — what the server's batch walks back. */
        var quoted: StancePair? = null
        var quoteOutcome: Outcome<SeveranceQuote>? = null
        var quoteCalls = 0

        /** The next quotes, each held until its own answer; null answers what stands. */
        val quotes = ArrayDeque<CompletableDeferred<Outcome<SeveranceQuote>?>>()

        override suspend fun severanceQuote(target: StanceTarget, includePending: Boolean): Outcome<SeveranceQuote> {
            quoteCalls += 1
            val slow = quotes.removeFirstOrNull()
            return (if (slow != null) slow.await() else quoteOutcome) ?: Outcome.Success(
                SeveranceQuote(
                    target = target,
                    standing = net,
                    raw = (raw ?: net).also { quoted = it },
                    records = records,
                    alreadySevered = records == 0 || severed,
                    bundleRecords = records,
                ),
            )
        }

        /** Holds the walk-back's batch open. */
        var severanceGate: CompletableDeferred<Unit>? = null

        override suspend fun prepareSeverance(target: StanceTarget): Outcome<List<PreparedWriteView>> {
            severanceCalls += 1
            severanceGate?.await()
            // A faithful walk-back: the quoted raw sums, netted in the
            // quoted number of records, toward the node the read named.
            val node = when (target) {
                is StanceTarget.Node -> testGraphId(target.id)
                is StanceTarget.Topic -> "name:${target.name}"
            }
            val sums = quoted ?: raw ?: net
            val walkBack = severance(node, sums.pDirected, sums.pInterest, records)
            return severanceOutcome ?: Outcome.Success(writes.stageFaithful(Expectation(emptyList(), listOf(walkBack))))
        }
    }

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    /** Whether the reader still borrows a view: `borrowedView`'s lender, or null. */
    private val account = object : ThrowingAccountRepository() {
        var lender: ActorRef? = null
        override suspend fun borrowedView(): Outcome<ActorRef?> = Outcome.Success(lender)
    }

    private val kept = InMemoryKeptPickStore()

    /** Holds the store open while a signed pick is dropped from it. */
    private var dropGate: CompletableDeferred<Unit>? = null
    private val keptStore = object : KeptPickStore by kept {
        override suspend fun drop(targets: List<StanceTarget>, family: KeptFamily) {
            dropGate?.await()
            kept.drop(targets, family)
        }
    }
    private val standing = ReaderStanding()

    private fun viewModel(tokens: FakeTokenStore = signedInSession()) = StanceViewModel(
        stances,
        WriteSigner(writes, identity),
        identity,
        signals,
        account,
        keptStore,
        standing,
        FakeBorrowedStanceRepository(),
        tokens,
        writes,
        StanceAttempts(),
    )

    private fun entry(vm: StanceViewModel) = vm.state.value.targets.getValue(TARGET)

    // -- Reading (design.md §8.1: everything about the bundle is read-side) --

    @Test
    fun observingATargetReadsTheStandingBehindIt() = runTest(dispatcher) {
        stances.net = StancePair(0.4, 0.2)
        stances.records = 3
        val vm = viewModel()

        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).standing).isEqualTo(StancePair(0.4, 0.2))
        assertThat(entry(vm).standingRecords).isEqualTo(3)
    }

    @Test
    fun aTargetIsOnlyObservedOnce() = runTest(dispatcher) {
        // A feed recomposes constantly; the standing behind a control is
        // read when it first appears and not once per frame.
        val vm = viewModel()

        vm.observe(TARGET)
        vm.observe(TARGET)
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(stances.standingCalls).isEqualTo(1)
    }

    @Test
    fun aBundleWithNoRecordsIsNoStandingAtAll() = runTest(dispatcher) {
        // The difference between the labelled affordance and a folded
        // pair on the target: the origin is a place, not a silence.
        stances.net = StancePair.Origin
        stances.records = 0
        val vm = viewModel()

        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).standing).isNull()
        assertThat(entry(vm).standingRead).isTrue()
    }

    @Test
    fun aBundleFoldingToTheOriginIsStillAStanding() = runTest(dispatcher) {
        stances.net = StancePair.Origin
        stances.records = 4
        val vm = viewModel()

        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).standing).isEqualTo(StancePair.Origin)
    }

    @Test
    fun theStandingIsReadPendingInclusive() = runTest(dispatcher) {
        // A stance still settling is one the author already made.
        val vm = viewModel()

        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(stances.standingPending).containsExactly(true)
    }

    @Test
    fun aFailedStandingReadIsAskedAgainWhenTheControlComesBack() = runTest(dispatcher) {
        // One transport blip must not leave that card a mystery button
        // for the rest of the session.
        stances.standingFails = true
        stances.net = StancePair(0.4, 0.2)
        stances.records = 1
        val vm = viewModel()

        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(entry(vm).standing).isNull()
        assertThat(entry(vm).standingRead).isFalse()

        stances.standingFails = false
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).standing).isEqualTo(StancePair(0.4, 0.2))
        assertThat(stances.standingCalls).isEqualTo(2)
    }

    // -- Announcing: the borrowed-view band hears every signing (VouchBack.md:21) --

    @Test
    fun aTakenSigningIsAnnouncedAndMarkedTaken() = runTest(dispatcher) {
        val heard = mutableListOf<Unit>()
        val listening = backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) {
            signals.signed.collect {
                heard +=
                    it
            }
        }
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onHoldDefault(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(heard).hasSize(1)
        // The one-shot a host routes on (the vouch-back's ceremony).
        assertThat(entry(vm).taken).isTrue()
        vm.onTakenShown(TARGET)
        assertThat(entry(vm).taken).isFalse()
        listening.cancel()
    }

    @Test
    fun aSigningThatDidNotGoThroughIsNeitherAnnouncedNorTaken() = runTest(dispatcher) {
        val heard = mutableListOf<Unit>()
        val listening = backgroundScope.launch(UnconfinedTestDispatcher(testScheduler)) {
            signals.signed.collect {
                heard +=
                    it
            }
        }
        stances.prepareOutcome = Outcome.Failed(IllegalStateException("offline"))
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onHoldDefault(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(heard).isEmpty()
        assertThat(entry(vm).taken).isFalse()
        assertThat(entry(vm).failed).isTrue()
        listening.cancel()
    }

    // -- Writing: the raw-edge rule (design.md §8.1) --

    @Test
    fun aHoldStagesTheModestPositiveVerbatim() = runTest(dispatcher) {
        // stance-control.md "The gesture": press and hold 500ms commits
        // (+0.1, +0.1), and nothing gates it.
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onHoldDefault(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(stances.staged).containsExactly(StancePair(0.1, 0.1))
    }

    @Test
    fun aCommitStagesThePickedPairEvenWhenTheBundleAlreadyHoldsSomething() = runTest(dispatcher) {
        // The whole point of the raw edge: a standing of (+0.8, +0.8)
        // does NOT turn a pick of (-0.3, +0.2) into a delta. The record
        // carries what was picked.
        stances.net = StancePair(0.8, 0.8)
        stances.records = 2
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onOpenPad(TARGET)
        vm.onPick(TARGET, StancePair(-0.3, 0.2))
        dispatcher.scheduler.advanceUntilIdle()
        vm.onCommit(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(stances.staged).containsExactly(StancePair(-0.3, 0.2))
    }

    @Test
    fun aCommittedPickClosesThePadAndRereadsTheStanding() = runTest(dispatcher) {
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        vm.onPick(TARGET, StancePair(0.5, 0.5))
        dispatcher.scheduler.advanceUntilIdle()

        stances.net = StancePair(0.5, 0.5)
        stances.records = 1
        vm.onCommit(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)
        assertThat(entry(vm).pick).isEqualTo(StancePair.Origin)
        assertThat(entry(vm).standing).isEqualTo(StancePair(0.5, 0.5))
        assertThat(entry(vm).failed).isFalse()
    }

    @Test
    fun aRefusedPrepareIsReportedWithoutOpeningAPad() = runTest(dispatcher) {
        stances.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.FORBIDDEN, "no")))
        identity.stancePadTaught = true
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onHoldDefault(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).failed).isTrue()
        assertThat(entry(vm).needsKey).isFalse()
        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)
    }

    // -- The hold answers immediately (design.md §8.3) --

    @Test
    fun aHoldMovesTheTargetOnlyOnceItsSignatureIsTaken() = runTest(dispatcher) {
        // The failure pack: signed acts are pessimistic. "The resting target
        // moves to the new opinion when the signature is taken … if it is
        // not taken, the face never moved" (StanceControl.jsx).
        identity.stancePadTaught = true
        stances.net = StancePair(0.5, 0.5)
        stances.records = 2
        val gate = CompletableDeferred<Unit>()
        stances.gate = gate
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onHoldDefault(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        // The write is still open: the target waits, where it stood.
        assertThat(entry(vm).busy).isTrue()
        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).standing).isEqualTo(StancePair(0.5, 0.5))
        assertThat(entry(vm).standingPending).isFalse()

        stances.net = StancePair(0.6, 0.6)
        stances.records = 3
        gate.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()

        // Taken: it moves, and the landed read is the authority.
        assertThat(entry(vm).busy).isFalse()
        assertThat(entry(vm).standing).isEqualTo(StancePair(0.6, 0.6))
        assertThat(entry(vm).standingPending).isFalse()
        assertThat(entry(vm).standingRecords).isEqualTo(3)
    }

    @Test
    fun theRecordCarriesThePickWhileOnlyTheDisplayFoldsIt() = runTest(dispatcher) {
        // The fold the reader SEES is local arithmetic (design.md §8.3),
        // but the record staged behind it carries the picked pair
        // verbatim — the client never writes a delta (design.md §8.1).
        identity.stancePadTaught = true
        stances.net = StancePair(0.5, 0.5)
        stances.records = 2
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onHoldDefault(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(stances.staged).containsExactly(StancePair.TapDefault)
    }

    @Test
    fun theLocalFoldSumsTheRawHistoryRatherThanTheClippedStanding() = runTest(dispatcher) {
        // A bundle already past the clip: its fold reads +1.00 while its
        // history sums to +6.00. Adding a pick to the CLIPPED number
        // would say a −0.5 leaves the reader at +0.5, when it actually
        // leaves them at +5.5 — still clipped to +1.00.
        stances.net = StancePair(1.0, 1.0)
        stances.raw = StancePair(6.0, 4.0)
        stances.records = 9
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onOpenPad(TARGET)
        vm.onPick(TARGET, StancePair(-0.5, -0.5))

        assertThat(entry(vm).landing?.net).isEqualTo(StancePair(1.0, 1.0))
    }

    @Test
    fun aSignedStanceLeavesOneConfirmationCarryingTheNewStanding() = runTest(dispatcher) {
        identity.stancePadTaught = true
        stances.net = StancePair(0.3, 0.2)
        stances.records = 1
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onHoldDefault(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).confirmation).isEqualTo(StancePair(0.3, 0.2))

        vm.onConfirmationShown(TARGET)

        assertThat(entry(vm).confirmation).isNull()
    }

    @Test
    fun aFailedWriteLeavesNoConfirmationAndNoPendingAnswer() = runTest(dispatcher) {
        identity.stancePadTaught = true
        stances.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.FORBIDDEN, "no")))
        stances.net = StancePair(0.4, 0.4)
        stances.records = 1
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onHoldDefault(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).confirmation).isNull()
        assertThat(entry(vm).failed).isTrue()
        assertThat(entry(vm).standingPending).isFalse()
        // The promise the pending answer made was not kept, so the fold
        // is asked again rather than left showing it.
        assertThat(entry(vm).standing).isEqualTo(StancePair(0.4, 0.4))
    }

    // -- The pad's own states (design.md §8.3) --

    @Test
    fun theTapParksThePadOpenAtTheDefaultAndStagesNothing() = runTest(dispatcher) {
        // stance-control.md "The gesture" (jakob 2026-10-05): the pad
        // opens at +0.10 / +0.10, so Set on a pick never moved signs
        // exactly what the hold would.
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onOpenPad(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).pick).isEqualTo(StancePair.TapDefault)
        assertThat(entry(vm).pad).isEqualTo(PadMode.STICKY)
        assertThat(stances.staged).isEmpty()
    }

    @Test
    fun setOnAnUnmovedPickSignsExactlyWhatTheHoldWould() = runTest(dispatcher) {
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onOpenPad(TARGET)
        vm.onCommit(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(stances.staged).containsExactly(StancePair.TapDefault)
    }

    @Test
    fun everyPickLandsAtOnceAndNoneOfThemCostsARead() = runTest(dispatcher) {
        // The device symptom: the landing arrived about a second behind
        // the face, because every pick was a round trip. It is now local
        // arithmetic — no read, no debounce, no frame of "working out".
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        stances.projected.clear()

        // No scheduler advance between these: a drifting thumb is
        // answered in the same breath it moves.
        vm.onPick(TARGET, StancePair(0.1, 0.1))
        assertThat(entry(vm).landing?.net).isEqualTo(StancePair(0.1, 0.1))
        vm.onPick(TARGET, StancePair(0.2, 0.2))
        assertThat(entry(vm).landing?.net).isEqualTo(StancePair(0.2, 0.2))
        vm.onPick(TARGET, StancePair(0.3, 0.3))
        assertThat(entry(vm).landing?.net).isEqualTo(StancePair(0.3, 0.3))

        assertThat(stances.projected).isEmpty()
    }

    @Test
    fun anOpenedPadAlreadyKnowsWhereItsDefaultPickLands() = runTest(dispatcher) {
        // Nothing to wait for at the moment of blooming either: the pad
        // opens at the default and the landing for it is already known.
        stances.net = StancePair(0.4, 0.2)
        stances.records = 2
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onOpenPad(TARGET)

        val landing = entry(vm).landing?.net
        assertThat(landing?.pDirected).isWithin(1e-9).of(0.5)
        assertThat(landing?.pInterest).isWithin(1e-9).of(0.3)
        assertThat(stances.projected).isEmpty()
    }

    @Test
    fun dismissingAShutPadLeavesItsTargetAlone() = runTest(dispatcher) {
        // Leaving a screen asks this of every control on it, and a feed
        // holds many: a dismissal that touched state would churn the
        // whole map and throw away standings that were already read.
        stances.net = StancePair(0.4, 0.2)
        stances.records = 2
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        val before = entry(vm)

        vm.onDismissPad(TARGET)

        assertThat(entry(vm)).isEqualTo(before)
    }

    @Test
    fun dismissingAnUnknownTargetCreatesNothing() = runTest(dispatcher) {
        val vm = viewModel()

        vm.onDismissPad(StanceTarget.Node("never-seen"))

        assertThat(vm.state.value.targets).doesNotContainKey(StanceTarget.Node("never-seen"))
    }

    @Test
    fun aParkedPadIsShutAndStagesNothingWhenTheScreenGoesAway() = runTest(dispatcher) {
        // What the route asks on its way out (design.md §8.3): the pad
        // is a window of its own, so one left open drew over the next
        // destination and was still standing on the way back.
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        vm.onPick(TARGET, StancePair(0.6, 0.6))
        assertThat(entry(vm).pad).isEqualTo(PadMode.STICKY)

        vm.onDismissPad(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)
        assertThat(entry(vm).pick).isEqualTo(StancePair.Origin)
        assertThat(stances.staged).isEmpty()
    }

    @Test
    fun aHoldOpensNoPad() = runTest(dispatcher) {
        // The shortcut signs without opening anything.
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onHoldDefault(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)
        assertThat(stances.staged).containsExactly(StancePair.TapDefault)
    }

    @Test
    fun dismissingThePadForgetsThePick() = runTest(dispatcher) {
        val vm = viewModel()
        vm.observe(TARGET)
        vm.onOpenPad(TARGET)
        vm.onPick(TARGET, StancePair(0.9, 0.9))

        vm.onDismissPad(TARGET)

        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)
        assertThat(entry(vm).pick).isEqualTo(StancePair.Origin)
    }

    // -- The alternates (StanceControl.jsx:601-614; stance-control.md) --

    @Test
    fun chooseYourOpinionOpensTheAlternatesAtTheDefault() = runTest(dispatcher) {
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onOpenAlternates(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).pad).isEqualTo(PadMode.ALTERNATES)
        assertThat(entry(vm).pick).isEqualTo(StancePair.TapDefault)
        assertThat(stances.staged).isEmpty()
    }

    @Test
    fun aReaderWhoChoseAnAlternateMeetsItOnTheTap() = runTest(dispatcher) {
        identity.setStanceInputMode(StanceInputMode.SLIDERS)
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onOpenPad(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).pad).isEqualTo(PadMode.ALTERNATES)
        // The first open's line is the pad's; the alternates carry none.
        assertThat(vm.state.value.coachingTarget).isNull()
    }

    // -- The notices (PadWriteRule.md, PadKeyAbsent.md) --

    @Test
    fun aWriteRuleRefusedSigningIsTheNoticeNotAFault() = runTest(dispatcher) {
        identity.stancePadTaught = true
        stances.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "spent")))
        stances.net = StancePair(0.4, 0.4)
        stances.records = 1
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        vm.onCommit(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        // A notice: the pad stays open at the pick, nothing staged or spent,
        // and no fault line.
        assertThat(entry(vm).writeRule).isTrue()
        assertThat(entry(vm).failed).isFalse()
        assertThat(entry(vm).busy).isFalse()
        assertThat(entry(vm).pad).isEqualTo(PadMode.STICKY)

        // Leaving and opening again starts clean.
        vm.onDismissPad(TARGET)
        assertThat(entry(vm).writeRule).isFalse()
    }

    @Test
    fun aRateLimitedSigningIsNeverTheSigningLimitsNotice() = runTest(dispatcher) {
        // `RATE_LIMITED` is a rate limit on things that are not a signed act
        // (round 87, limits C): the server never sends it to a signing
        // prepare, and the pad never reads it as the write rule's notice.
        identity.stancePadTaught = true
        stances.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.RATE_LIMITED, "slow down")))
        stances.net = StancePair(0.4, 0.4)
        stances.records = 1
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        vm.onCommit(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).writeRule).isFalse()
        assertThat(entry(vm).failed).isTrue()
    }

    @Test
    fun aHoldWithTheKeyElsewhereOpensThePadAndSignsNothing() = runTest(dispatcher) {
        identity.stancePadTaught = true
        identity.seed = null
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onHoldDefault(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.keyAbsent).isTrue()
        assertThat(entry(vm).pad).isEqualTo(PadMode.STICKY)
        assertThat(stances.staged).isEmpty()
    }

    // -- The borrowed view (the master's `borrowed`, seam 240) --

    @Test
    fun anOpenAsksWhetherTheReaderStillBorrowsAView() = runTest(dispatcher) {
        account.lender = ActorRef(id = "genesis", handle = "genesismod")
        val vm = viewModel()
        vm.observe(TARGET)
        vm.onOpenPad(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.borrowed).isTrue()

        account.lender = null
        vm.onDismissPad(TARGET)
        vm.onOpenPad(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.borrowed).isFalse()
    }

    // -- Severance (design.md §8.2, §8.5) --

    @Test
    fun aPickThatLandsOnZeroAsksInsteadOfCommitting() = runTest(dispatcher) {
        stances.net = StancePair(0.8, 0.8)
        stances.records = 2
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        // Exactly cancels the bundle: a single pick can reach severance
        // against a short history (design.md §8.2).
        vm.onPick(TARGET, StancePair(-0.8, -0.8))
        dispatcher.scheduler.advanceUntilIdle()

        vm.onCommit(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(stances.staged).isEmpty()
        val open = entry(vm).severance
        assertThat(open).isNotNull()
        assertThat(open?.fromPick).isTrue()
        assertThat(open?.quote?.records).isEqualTo(2)
    }

    @Test
    fun confirmingAPickThatNetsToZeroSignsThePickAloneAsOneRecord() = runTest(dispatcher) {
        // The pick route signs exactly one record (jakob 2026-10-05, P5;
        // PadStanding.md:59 "its cost of 1 thing") — never the walk-back batch.
        identity.stancePadTaught = true
        stances.net = StancePair(0.8, 0.8)
        stances.records = 2
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        vm.onPick(TARGET, StancePair(-0.8, -0.8))
        vm.onCommit(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        stances.net = StancePair.Origin
        stances.records = 3
        stances.severed = true
        vm.onConfirmSeverance(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(stances.severanceCalls).isEqualTo(0)
        assertThat(stances.staged).containsExactly(StancePair(-0.8, -0.8))
        assertThat(entry(vm).severance).isNull()
        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)
        // Confirmed as the walk-back of one thing it was, never as a face.
        assertThat(entry(vm).walkedBack).isEqualTo(1)
        assertThat(entry(vm).confirmation).isNull()
    }

    @Test
    fun aTakenWalkBackConfirmsWithTheNumberOfThingsItSigned() = runTest(dispatcher) {
        stances.net = StancePair(0.5, 0.5)
        stances.records = 3
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        vm.onOpenSeverance(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        stances.net = StancePair.Origin
        vm.onConfirmSeverance(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).walkedBack).isEqualTo(3)
        vm.onConfirmationShown(TARGET)
        assertThat(entry(vm).walkedBack).isNull()
    }

    @Test
    fun theRouteOpensTheSameConfirmationWithoutAPick() = runTest(dispatcher) {
        stances.net = StancePair(0.5, 0.5)
        stances.records = 4
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onOpenPad(TARGET)
        vm.onOpenSeverance(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        val open = entry(vm).severance
        assertThat(open?.fromPick).isFalse()
        assertThat(open?.quote?.standing).isEqualTo(StancePair(0.5, 0.5))
        assertThat(open?.quote?.alreadySevered).isFalse()
    }

    @Test
    fun confirmingSeveranceSignsTheWholeBatch() = runTest(dispatcher) {
        stances.net = StancePair(0.5, 0.5)
        stances.records = 3
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        vm.onOpenSeverance(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        stances.net = StancePair.Origin
        vm.onConfirmSeverance(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(stances.severanceCalls).isEqualTo(1)
        // Three counter-records, three signed acts.
        assertThat(writes.staged).hasSize(3)
        assertThat(entry(vm).severance).isNull()
        assertThat(entry(vm).standing).isEqualTo(StancePair.Origin)
    }

    @Test
    fun aRefusedSeveranceKeepsTheConfirmationOpenAndSaysSo() = runTest(dispatcher) {
        stances.net = StancePair(0.5, 0.5)
        stances.records = 2
        stances.severanceOutcome = Outcome.Refused(listOf(UserError(ErrorCode.INTERNAL, "not yet")))
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        vm.onOpenSeverance(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onConfirmSeverance(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        val open = entry(vm).severance
        assertThat(open?.failed).isTrue()
        assertThat(open?.working).isFalse()
    }

    // PadFailed.md:5, SeveranceConfirm.md:35, EmptySignConfirm.md:37: what the
    // server answered with is an answered refusal, a fault the network layer
    // hands over included.
    private val wholeActAnswers = listOf(
        Outcome.Failed(ServerFaultException(listOf("boom"))),
        Outcome.Refused(listOf(UserError(ErrorCode.INTERNAL, "no"))),
        Outcome.Refused(listOf(UserError(ErrorCode.FORBIDDEN, "no"))),
        Outcome.Refused(listOf(UserError(ErrorCode.SIGNATURE_INVALID, "no"))),
        Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "no"))),
    )

    @Test
    fun aSetTheServerAnsweredIsARefusalNotAMissingAnswer() = runTest(dispatcher) {
        for (answer in wholeActAnswers) {
            stances.prepareOutcome = answer
            val vm = viewModel()
            pressSetAt(vm, StancePair(0.3, 0.3))
            assertThat(entry(vm).failed).isTrue()
            assertThat(entry(vm).refused).isTrue()
            assertThat(entry(vm).pad).isEqualTo(PadMode.STICKY)
        }
        // PadFailed.md:3: no answer at all keeps the other line.
        stances.prepareOutcome = Outcome.Failed(IllegalStateException("offline"))
        val vm = viewModel()
        pressSetAt(vm, StancePair(0.3, 0.3))
        assertThat(entry(vm).failed).isTrue()
        assertThat(entry(vm).refused).isFalse()
    }

    @Test
    fun aWalkBackTheServerAnsweredIsARefusalNotAMissingAnswer() = runTest(dispatcher) {
        stances.net = StancePair(0.5, 0.5)
        stances.records = 2
        for (answer in wholeActAnswers) {
            stances.severanceOutcome = answer
            val vm = viewModel()
            vm.observe(TARGET)
            dispatcher.scheduler.advanceUntilIdle()
            vm.onOpenPad(TARGET)
            vm.onOpenSeverance(TARGET)
            dispatcher.scheduler.advanceUntilIdle()
            vm.onConfirmSeverance(TARGET)
            dispatcher.scheduler.advanceUntilIdle()
            assertThat(entry(vm).severance?.failed).isTrue()
            assertThat(entry(vm).severance?.refused).isTrue()
        }
    }

    // ResetNew.md:11 "a read's two answers reading alike": the quote only opens
    // the dialog (SeveranceConfirm.md:5), so a fault answering it is still a read
    // that brought nothing, from the pad's row and from a pick landing at zero.
    @Test
    fun aQuoteTheServerAnsweredWithAFaultReadsAsNoAnswer() = runTest(dispatcher) {
        stances.net = StancePair(0.8, 0.8)
        stances.records = 2
        for (answer in wholeActAnswers) {
            stances.quoteOutcome = answer
            val tapped = viewModel()
            tapped.observe(TARGET)
            dispatcher.scheduler.advanceUntilIdle()
            tapped.onOpenPad(TARGET)
            tapped.onOpenSeverance(TARGET)
            dispatcher.scheduler.advanceUntilIdle()
            val atZero = viewModel()
            pressSetAt(atZero, StancePair(-0.8, -0.8))
            for (vm in listOf(tapped, atZero)) {
                assertThat(entry(vm).severance).isNull()
                assertThat(entry(vm).failed).isTrue()
                assertThat(entry(vm).refused).isFalse()
            }
        }
    }

    @Test
    fun anEmptySignTheServerAnsweredIsARefusalNotAMissingAnswer() = runTest(dispatcher) {
        stances.records = 0
        for (answer in wholeActAnswers) {
            stances.prepareOutcome = answer
            val vm = viewModel()
            pressSetAt(vm, StancePair.Origin)
            vm.onConfirmEmptySign(TARGET)
            dispatcher.scheduler.advanceUntilIdle()
            assertThat(entry(vm).emptySign).isEqualTo(EmptySignState(failed = true, refused = true))
        }
    }

    @Test
    fun dismissingTheConfirmationLeavesTheBundleAlone() = runTest(dispatcher) {
        stances.net = StancePair(0.5, 0.5)
        stances.records = 2
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        vm.onOpenSeverance(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onDismissSeverance(TARGET)

        assertThat(entry(vm).severance).isNull()
        assertThat(stances.severanceCalls).isEqualTo(0)
    }

    // -- The empty sign (jakob 2026-10-21, seam 242/243; PadStanding.md:71) --

    /** Opens the pad over the scripted bundle and presses Set on [pick]. */
    private fun pressSetAt(vm: StanceViewModel, pick: StancePair) {
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        vm.onPick(TARGET, pick)
        vm.onCommit(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
    }

    @Test
    fun aZeroLandingOverNothingAsksTheEmptySignNeverTheWalkBack() = runTest(dispatcher) {
        stances.records = 0
        val vm = viewModel()

        pressSetAt(vm, StancePair.Origin)

        assertThat(entry(vm).emptySign).isEqualTo(EmptySignState())
        assertThat(entry(vm).severance).isNull()
        assertThat(stances.staged).isEmpty()
        // An ask, never a block: the pad stays parked beneath it at the pick.
        assertThat(entry(vm).pad).isEqualTo(PadMode.STICKY)
        assertThat(entry(vm).pick).isEqualTo(StancePair.Origin)
    }

    @Test
    fun aZeroLandingOverABundleAlreadyWalkedBackAsksTheEmptySign() = runTest(dispatcher) {
        stances.net = StancePair.Origin
        stances.records = 3
        stances.severed = true
        val vm = viewModel()

        pressSetAt(vm, StancePair.Origin)

        assertThat(entry(vm).emptySign).isNotNull()
        assertThat(entry(vm).severance).isNull()
    }

    @Test
    fun aZeroLandingOverAnEmptySignsStandingIsTheWalkBack() = runTest(dispatcher) {
        // Records > 0 and not severed: something stands, so (0, 0) is
        // severance — the ruling's "landing (0,0) over anything standing".
        stances.net = StancePair.Origin
        stances.records = 1
        stances.severed = false
        val vm = viewModel()

        pressSetAt(vm, StancePair.Origin)

        assertThat(entry(vm).emptySign).isNull()
        assertThat(entry(vm).severance?.fromPick).isTrue()
        assertThat(entry(vm).severance?.quote?.alreadySevered).isFalse()
    }

    @Test
    fun aZeroLandingOverAStandingOpinionIsTheWalkBack() = runTest(dispatcher) {
        stances.net = StancePair(0.4, 0.3)
        stances.records = 2
        val vm = viewModel()

        pressSetAt(vm, StancePair(-0.4, -0.3))

        assertThat(entry(vm).emptySign).isNull()
        assertThat(entry(vm).severance?.fromPick).isTrue()
    }

    @Test
    fun aZeroPickOverAStandingIsLegalAndOrdinary() = runTest(dispatcher) {
        // jakob: "a funny thing to do. i think it is fine" — no ask, no block.
        identity.stancePadTaught = true
        stances.net = StancePair(0.5, 0.5)
        stances.records = 2
        val vm = viewModel()

        pressSetAt(vm, StancePair.Origin)

        assertThat(entry(vm).emptySign).isNull()
        assertThat(entry(vm).severance).isNull()
        assertThat(stances.staged).containsExactly(StancePair.Origin)
    }

    @Test
    fun setItAnywaySignsTheOneEmptyRecordAndConfirmsTheOrdinaryWay() = runTest(dispatcher) {
        identity.stancePadTaught = true
        stances.records = 0
        val vm = viewModel()
        pressSetAt(vm, StancePair.Origin)

        // What the API answers after an empty sign: the record counts, the
        // fold stays at (0, 0), and the bundle is not severed.
        stances.records = 1
        stances.severed = false
        vm.onConfirmEmptySign(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(stances.staged).containsExactly(StancePair.Origin)
        assertThat(entry(vm).emptySign).isNull()
        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)
        assertThat(entry(vm).standing).isEqualTo(StancePair.Origin)
        assertThat(entry(vm).standingRecords).isEqualTo(1)
        assertThat(entry(vm).standingSevered).isFalse()
        // The ordinary snackbar, never the walk-back's.
        assertThat(entry(vm).confirmation).isEqualTo(StancePair.Origin)
        assertThat(entry(vm).walkedBack).isNull()
        assertThat(entry(vm).taken).isTrue()
    }

    @Test
    fun theEmptySignWaitsForItsSignatureAndAsksOnlyOnce() = runTest(dispatcher) {
        identity.stancePadTaught = true
        stances.records = 0
        val vm = viewModel()
        pressSetAt(vm, StancePair.Origin)
        stances.gate = CompletableDeferred()

        vm.onConfirmEmptySign(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(entry(vm).emptySign?.working).isTrue()
        // A second press and the ways out wait for the answer.
        vm.onConfirmEmptySign(TARGET)
        vm.onDismissEmptySign(TARGET)
        assertThat(entry(vm).emptySign?.working).isTrue()

        stances.gate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(stances.staged).containsExactly(StancePair.Origin)
        assertThat(entry(vm).emptySign).isNull()
    }

    @Test
    fun aFailedEmptySignKeepsTheAskUpWithTheFault() = runTest(dispatcher) {
        stances.records = 0
        stances.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.INTERNAL, "not now")))
        val vm = viewModel()
        pressSetAt(vm, StancePair.Origin)

        vm.onConfirmEmptySign(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).emptySign).isEqualTo(EmptySignState(failed = true, refused = true))
        assertThat(entry(vm).pad).isEqualTo(PadMode.STICKY)
        assertThat(entry(vm).confirmation).isNull()
    }

    // EmptySignConfirm.md (round 21): the write rule's no keeps the dialog up,
    // dims the act and offers no Retry — never a fault.
    @Test
    fun theWriteRulesNoOnTheEmptySignIsANoticeNotAFault() = runTest(dispatcher) {
        stances.records = 0
        stances.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "spent")))
        val vm = viewModel()
        pressSetAt(vm, StancePair.Origin)

        vm.onConfirmEmptySign(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(entry(vm).emptySign).isEqualTo(EmptySignState(writeRule = true))

        // The act is dimmed: pressing it again asks nothing.
        stances.prepareOutcome = null
        vm.onConfirmEmptySign(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(stances.staged).hasSize(1)
        // Keep it returns to the pick on the pad.
        vm.onDismissEmptySign(TARGET)
        assertThat(entry(vm).emptySign).isNull()
        assertThat(entry(vm).pad).isEqualTo(PadMode.STICKY)
    }

    // SeveranceConfirm.md (round 21): the write rule's no on the walk-back.
    @Test
    fun theWriteRulesNoOnTheWalkBackIsANoticeNotAFault() = runTest(dispatcher) {
        stances.net = StancePair(0.5, 0.5)
        stances.records = 3
        stances.severanceOutcome = Outcome.Refused(listOf(UserError(ErrorCode.WRITE_RULE_FAILED, "spent")))
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        vm.onOpenSeverance(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onConfirmSeverance(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        val open = entry(vm).severance
        assertThat(open?.writeRule).isTrue()
        assertThat(open?.failed).isFalse()
        assertThat(open?.working).isFalse()

        vm.onConfirmSeverance(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(stances.severanceCalls).isEqualTo(1)
    }

    // PadFailed.md (round 21): Cancel while Set signs closes the pad, never the
    // act; the wait passes to the row, and the row's Retry signs the same pick.
    @Test
    fun cancelWhileSetSignsLeavesTheSigningToTheRowWhoseRetrySignsTheSentPick() = runTest(dispatcher) {
        identity.stancePadTaught = true
        stances.net = StancePair(0.4, 0.4)
        stances.records = 1
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        val picked = StancePair(0.3, 0.2)
        vm.onPick(TARGET, picked)
        stances.gate = CompletableDeferred()
        stances.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.INTERNAL, "not now")))
        vm.onCommit(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onDismissPad(TARGET)
        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)
        assertThat(entry(vm).busy).isTrue()
        // The anchor refuses a second hold while the sent act signs.
        vm.onHoldDefault(TARGET)

        stances.gate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(entry(vm).failed).isTrue()
        assertThat(entry(vm).standing).isEqualTo(StancePair(0.4, 0.4))

        stances.gate = null
        stances.prepareOutcome = null
        vm.onRetrySigning(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(stances.staged).containsExactly(picked, picked).inOrder()
        assertThat(entry(vm).failed).isFalse()
    }

    @Test
    fun aHoldsRetrySignsTheHoldsDefault() = runTest(dispatcher) {
        identity.stancePadTaught = true
        stances.net = StancePair(0.4, 0.4)
        stances.records = 1
        stances.prepareOutcome = Outcome.Refused(listOf(UserError(ErrorCode.INTERNAL, "not now")))
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onHoldDefault(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        stances.prepareOutcome = null
        vm.onRetrySigning(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(stances.staged).containsExactly(StancePair.TapDefault, StancePair.TapDefault).inOrder()
    }

    // SeveranceConfirm.md: Keep it, the scrim and Back wait while Walk it back signs.
    @Test
    fun theWalkBacksWaysOutWaitWhileItSigns() = runTest(dispatcher) {
        identity.stancePadTaught = true
        stances.net = StancePair(0.8, 0.8)
        stances.records = 2
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        vm.onPick(TARGET, StancePair(-0.8, -0.8))
        vm.onCommit(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        stances.gate = CompletableDeferred()

        vm.onConfirmSeverance(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onDismissSeverance(TARGET)
        assertThat(entry(vm).severance?.working).isTrue()

        stances.gate?.complete(Unit)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(entry(vm).severance).isNull()
    }

    @Test
    fun keepItReturnsToThePickAsItWas() = runTest(dispatcher) {
        stances.records = 0
        val vm = viewModel()
        pressSetAt(vm, StancePair.Origin)

        vm.onDismissEmptySign(TARGET)

        assertThat(entry(vm).emptySign).isNull()
        assertThat(entry(vm).pad).isEqualTo(PadMode.STICKY)
        assertThat(entry(vm).pick).isEqualTo(StancePair.Origin)
        assertThat(stances.staged).isEmpty()
    }

    @Test
    fun aHoldThatNetsTheBundleToZeroAsksTheWalkBackInsteadOfSigning() = runTest(dispatcher) {
        // The master's hold is `commitChecked(TAP_DEFAULT)`: checked like Set.
        stances.net = StancePair(-0.1, -0.1)
        stances.records = 1
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onHoldDefault(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).severance?.fromPick).isTrue()
        assertThat(entry(vm).pick).isEqualTo(StancePair.TapDefault)
        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)
    }

    @Test
    fun aPendingWalkBackIsSeveredAndAPendingEmptySignIsNot() = runTest(dispatcher) {
        identity.stancePadTaught = true
        stances.net = StancePair(0.5, 0.5)
        stances.records = 2
        stances.standingFails = false
        val vm = viewModel()
        pressSetAt(vm, StancePair(-0.5, -0.5))
        // The read after the signature fails: the pending fold stands, and it
        // has to say which zero it is by the API's own rule.
        stances.standingFails = true
        vm.onConfirmSeverance(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(entry(vm).standingSevered).isTrue()
        assertThat(entry(vm).walkedBack).isEqualTo(1)

        // Now an empty sign over that walked-back bundle.
        vm.onConfirmationShown(TARGET)
        vm.onOpenPad(TARGET)
        vm.onPick(TARGET, StancePair.Origin)
        vm.onCommit(TARGET)
        assertThat(entry(vm).emptySign).isNotNull()
        vm.onConfirmEmptySign(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(entry(vm).standingSevered).isFalse()
        assertThat(entry(vm).confirmation).isEqualTo(StancePair.Origin)
    }

    // -- The chosen input surface (design.md §8.6) --

    @Test
    fun thePadIsTheInputUntilAnAlternateIsChosen() = runTest(dispatcher) {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.inputMode).isEqualTo(StanceInputMode.PAD)
    }

    @Test
    fun choosingAnAlternateReachesControlsAlreadyOnScreen() = runTest(dispatcher) {
        // The choice replaces the pad everywhere, not per-screen, so a
        // control composed before the change still has to follow it.
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        identity.setStanceInputMode(StanceInputMode.SLIDERS)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.inputMode).isEqualTo(StanceInputMode.SLIDERS)
    }

    // -- Teaching it: the pad is the teacher (stance-control.md) --

    @Test
    fun noControlCarriesTheCoachingUntilAPadOpens() = runTest(dispatcher) {
        // The lines belong to the open that carries them, not to
        // whichever card happened to render first.
        val vm = viewModel()

        vm.observe(TARGET)
        vm.observe(StanceTarget.Node("post-2"))
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.coachingTarget).isNull()
    }

    @Test
    fun theFirstOpenEverCarriesTheCoachingAndStagesNothing() = runTest(dispatcher) {
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onOpenPad(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.coachingTarget).isEqualTo(TARGET)
        assertThat(stances.staged).isEmpty()
        // Spent at the open, so a restart cannot teach twice.
        assertThat(identity.stancePadTaught).isTrue()
    }

    @Test
    fun theOpenAfterTheTeachingOneCarriesNoCoaching() = runTest(dispatcher) {
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onDismissPad(TARGET)

        vm.onOpenPad(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.coachingTarget).isNull()
        assertThat(entry(vm).pad).isEqualTo(PadMode.STICKY)
    }

    @Test
    fun anOpenBeforeTheStoreHasAnsweredStillTeaches() = runTest(dispatcher) {
        // The very first tap on a freshly opened screen: the flag read is
        // still in flight. The pad opens at once; the lines join it.
        val vm = viewModel()

        vm.onOpenPad(TARGET)
        assertThat(entry(vm).pad).isEqualTo(PadMode.STICKY)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.coachingTarget).isEqualTo(TARGET)
        assertThat(stances.staged).isEmpty()
    }

    @Test
    fun aLateAnswerDoesNotTeachAPadAlreadyClosed() = runTest(dispatcher) {
        // The lines close with the pad: an answer that arrives after it
        // shut has no open to ride, and spends nothing.
        val vm = viewModel()

        vm.onOpenPad(TARGET)
        vm.onDismissPad(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.coachingTarget).isNull()
        assertThat(identity.stancePadTaught).isFalse()
    }

    @Test
    fun anOpenOnADeviceAlreadyTaughtCarriesNoCoaching() = runTest(dispatcher) {
        identity.stancePadTaught = true
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onOpenPad(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.coachingTarget).isNull()
        assertThat(stances.staged).isEmpty()
    }

    @Test
    fun theCoachingStaysForAsLongAsItsPadDoes() = runTest(dispatcher) {
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        // Reading, picking, scrolling: none of it closes the lesson.
        vm.onPick(TARGET, StancePair(0.4, 0.2))
        vm.observe(StanceTarget.Node("post-2"))
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.coachingTarget).isEqualTo(TARGET)

        // Closing the pad does.
        vm.onDismissPad(TARGET)
        assertThat(vm.state.value.coachingTarget).isNull()
    }

    @Test
    fun aHoldNeverSpendsTheTeaching() = runTest(dispatcher) {
        // A hold opens nothing, so there is nothing for the lines to ride:
        // the account's first open is still to come.
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onHoldDefault(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(identity.stancePadTaught).isFalse()
        assertThat(stances.staged).containsExactly(StancePair.TapDefault)

        vm.onOpenPad(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.coachingTarget).isEqualTo(TARGET)
    }

    @Test
    fun aSetThatSignsClosesTheCoachingWithItsPad() = runTest(dispatcher) {
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onCommit(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)
        assertThat(vm.state.value.coachingTarget).isNull()
    }

    // -- The Set pressed before the standing has loaded (seam 244 item 9) --

    /** Opens the pad on a control whose standing has NOT been read, picks, presses Set. */
    private fun pressSetBeforeTheStandingLoads(vm: StanceViewModel, pick: StancePair) {
        vm.onOpenPad(TARGET)
        vm.onPick(TARGET, pick)
        vm.onCommit(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
    }

    @Test
    fun aSetBeforeTheStandingLoadsStillAsksTheEmptySignOverNothing() = runTest(dispatcher) {
        stances.records = 0
        val vm = viewModel()

        pressSetBeforeTheStandingLoads(vm, StancePair.Origin)

        assertThat(entry(vm).emptySign).isEqualTo(EmptySignState())
        assertThat(stances.staged).isEmpty()
    }

    @Test
    fun aSetBeforeTheStandingLoadsStillAsksTheWalkBackOverAStanding() = runTest(dispatcher) {
        stances.net = StancePair(0.5, 0.5)
        stances.records = 2
        val vm = viewModel()

        pressSetBeforeTheStandingLoads(vm, StancePair(-0.5, -0.5))

        assertThat(entry(vm).severance?.fromPick).isTrue()
        assertThat(entry(vm).emptySign).isNull()
        assertThat(stances.staged).isEmpty()
    }

    @Test
    fun aSetBeforeTheStandingLoadsSignsAnOrdinaryPickOnceItHas() = runTest(dispatcher) {
        stances.net = StancePair(0.5, 0.5)
        stances.records = 2
        val vm = viewModel()

        pressSetBeforeTheStandingLoads(vm, StancePair(0.1, 0.1))

        assertThat(stances.staged).containsExactly(StancePair(0.1, 0.1))
    }

    @Test
    fun aSetWhoseStandingCannotBeReadSignsNothingAndSaysItDidNotSend() = runTest(dispatcher) {
        stances.standingFails = true
        val vm = viewModel()

        pressSetBeforeTheStandingLoads(vm, StancePair.Origin)

        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).failed).isTrue()
        assertThat(entry(vm).busy).isFalse()
    }

    // -- Leaving the screen takes the asks with the pad (design.md §8.3) --

    @Test
    fun leavingTheScreenDismissesTheEmptySignsAskWithThePad() = runTest(dispatcher) {
        stances.records = 0
        val vm = viewModel()
        pressSetAt(vm, StancePair.Origin)
        assertThat(entry(vm).emptySign).isNotNull()

        vm.onDismissPad(TARGET)

        assertThat(entry(vm).emptySign).isNull()
        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)
    }

    @Test
    fun leavingTheScreenDismissesTheWalkBacksAskWithThePad() = runTest(dispatcher) {
        stances.net = StancePair(0.5, 0.5)
        stances.records = 2
        val vm = viewModel()
        pressSetAt(vm, StancePair(-0.5, -0.5))
        assertThat(entry(vm).severance).isNotNull()

        vm.onDismissPad(TARGET)

        assertThat(entry(vm).severance).isNull()
        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)
    }

    // A dialog with no pad under it is the row's: here the Retry of an unread walk-back.
    @Test
    fun leavingTheScreenDismissesTheRoutesWalkBackAskThoughNoPadIsOpen() = runTest(dispatcher) {
        val vm = walkBackUnread()
        vm.onDismissPad(TARGET)
        stances.quoteOutcome = null
        vm.onRetrySigning(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(entry(vm).severance).isNotNull()
        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)

        vm.onDismissPad(TARGET)

        assertThat(entry(vm).severance).isNull()
    }

    // -- The applicant's locked face (ApplicantFeed.md:43-53, ProfileOther.md:45-49; PR-103) --

    @Test
    fun anApplicantsTapBloomsNoPad() = runTest(dispatcher) {
        standing.record(AccountState.APPLICANT)
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onOpenPad(TARGET)
        vm.onOpenAlternates(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)
        assertThat(vm.locked(TARGET)).isTrue()
    }

    @Test
    fun anApplicantsHoldSignsAndStagesNothing() = runTest(dispatcher) {
        standing.record(AccountState.APPLICANT)
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onHoldDefault(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).busy).isFalse()
    }

    @Test
    fun anApplicantWithoutTheKeyKeepsNoPick() = runTest(dispatcher) {
        identity.seed = null
        standing.record(AccountState.APPLICANT)
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onHoldDefault(TARGET)
        vm.onOpenPad(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.kept).isEmpty()
        assertThat(stances.staged).isEmpty()
    }

    // A landing watched live unlocks the faces already composed, without a restart.
    @Test
    fun aLiveLandingUnlocksTheFace() = runTest(dispatcher) {
        standing.record(AccountState.APPLICANT)
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)

        standing.record(AccountState.MEMBER)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(vm.state.value.applicant).isFalse()
        assertThat(entry(vm).pad).isEqualTo(PadMode.STICKY)
    }

    // The vouch flow's own pad stays open (PR-103's carve-out; VouchBackPad.md).
    @Test
    fun theVouchBacksPadIsNotLocked() = runTest(dispatcher) {
        standing.record(AccountState.APPLICANT)
        val vm = viewModel()
        vm.setFamily(TARGET, KeptFamily.VOUCH_BACK)
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        vm.onOpenPad(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(entry(vm).pad).isEqualTo(PadMode.STICKY)
    }

    // -- A Retry asks the act that failed, never another (PadFailed.md:27 "opens as its own act") --

    /** `Walk it back` pressed on the open pad while its quote's read gets no answer. */
    private fun walkBackUnread(tokens: FakeTokenStore = signedInSession()): StanceViewModel {
        stances.net = StancePair(0.8, 0.8)
        stances.records = 2
        stances.quoteOutcome = Outcome.Failed(IllegalStateException("offline"))
        val vm = viewModel(tokens)
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenPad(TARGET)
        vm.onOpenSeverance(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(entry(vm).failed).isTrue()
        return vm
    }

    @Test
    fun thePadsRetryAfterAnUnreadWalkBackAsksTheWalkBackAndSignsNoPick() = runTest(dispatcher) {
        val vm = walkBackUnread()
        stances.quoteOutcome = null

        vm.onCommit(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).severance?.fromPick).isFalse()
        // Asked and answered: the fault is gone, and Keep it finds the pick with Set.
        vm.onDismissSeverance(TARGET)
        assertThat(entry(vm).failed).isFalse()
        assertThat(entry(vm).pad).isEqualTo(PadMode.STICKY)
        vm.onCommit(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(stances.staged).containsExactly(StancePair.TapDefault)
    }

    // PadFailed.md:17 "Retry refuses a second press until the signing answers".
    @Test
    fun aSecondPressOfAnUnreadWalkBacksRetryAsksNothingMore() = runTest(dispatcher) {
        val vm = walkBackUnread()

        vm.onCommit(TARGET)
        vm.onCommit(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(stances.staged).isEmpty()
        assertThat(stances.quoteCalls).isEqualTo(2)
        assertThat(entry(vm).failed).isTrue()
    }

    // The pad closed over the fault: the row's Retry asks the same act.
    @Test
    fun theRowsRetryAfterAnUnreadWalkBackAsksTheWalkBackAndSignsNoPick() = runTest(dispatcher) {
        val vm = walkBackUnread()
        vm.onDismissPad(TARGET)
        stances.quoteOutcome = null

        vm.onRetrySigning(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).severance?.fromPick).isFalse()
        assertThat(entry(vm).failed).isFalse()
    }

    // A hold landing at zero whose dialog could not open: its Retry is that hold's,
    // never an earlier Set's pick.
    @Test
    fun theRowsRetryAfterAnUnreadZeroHoldAsksThatHoldNotAnEarlierPick() = runTest(dispatcher) {
        stances.net = StancePair(-0.6, -0.6)
        stances.records = 1
        val vm = viewModel()
        vm.observe(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        stances.net = StancePair(-0.1, -0.1)
        stances.records = 2
        pressSetAt(vm, StancePair(0.5, 0.5))
        stances.quoteOutcome = Outcome.Failed(IllegalStateException("offline"))
        vm.onHoldDefault(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(entry(vm).failed).isTrue()
        stances.quoteOutcome = null

        vm.onRetrySigning(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(stances.staged).containsExactly(StancePair(0.5, 0.5))
        assertThat(entry(vm).severance?.fromPick).isTrue()
    }

    // A Set whose standing never arrived: the row asks that pick, never the hold's default,
    // and checks where it lands as Set does (SeveranceConfirm.md:3).
    @Test
    fun theRowsRetryAfterASetWithNoStandingAsksThatPick() = runTest(dispatcher) {
        stances.standingFails = true
        stances.net = StancePair(-0.5, -0.5)
        stances.records = 1
        val vm = viewModel()
        pressSetAt(vm, StancePair(0.5, 0.5))
        assertThat(entry(vm).failed).isTrue()
        vm.onDismissPad(TARGET)
        stances.standingFails = false

        vm.onRetrySigning(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).severance?.fromPick).isTrue()
        vm.onConfirmSeverance(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(stances.staged).containsExactly(StancePair(0.5, 0.5))
    }

    // "untouched by the failed one": a pick's own fault stands beneath the dialog.
    @Test
    fun aWalkBackOpenedOverAFailedPickLeavesThatPicksFault() = runTest(dispatcher) {
        stances.net = StancePair(0.8, 0.8)
        stances.records = 2
        stances.prepareOutcome = Outcome.Failed(IllegalStateException("offline"))
        val vm = viewModel()
        pressSetAt(vm, StancePair(0.2, 0.2))
        vm.onOpenSeverance(TARGET)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(entry(vm).severance?.fromPick).isFalse()

        vm.onDismissSeverance(TARGET)
        assertThat(entry(vm).failed).isTrue()
        stances.prepareOutcome = null
        vm.onCommit(TARGET)
        dispatcher.scheduler.advanceUntilIdle()

        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2), StancePair(0.2, 0.2))
        assertThat(stances.severanceCalls).isEqualTo(0)
    }

    // -- A quote's answer belongs to the ask that made it, a Retry to a standing fault --

    private val offline = Outcome.Failed(IllegalStateException("offline"))

    private fun settle() = dispatcher.scheduler.advanceUntilIdle()

    /** The open pad over a standing of [net], ready for a pick. */
    private fun padOver(net: StancePair): StanceViewModel {
        stances.net = net
        stances.records = 1
        val vm = viewModel()
        vm.observe(TARGET)
        settle()
        vm.onOpenPad(TARGET)
        return vm
    }

    /** Set at [pick], or the pad's Retry on it. */
    private fun setAt(vm: StanceViewModel, pick: StancePair) {
        vm.onPick(TARGET, pick)
        vm.onCommit(TARGET)
        settle()
    }

    /** The next quote waits here: null answers what stands, anything else is the answer. */
    private fun slowQuote() = CompletableDeferred<Outcome<SeveranceQuote>?>().also { stances.quotes += it }

    private fun CompletableDeferred<Outcome<SeveranceQuote>?>.answer(with: Outcome<SeveranceQuote>?) {
        complete(with)
        settle()
    }

    /** Presses the dialog's `Walk it back`, if one is open. */
    private fun confirmWalkBack(vm: StanceViewModel) {
        vm.onConfirmSeverance(TARGET)
        settle()
    }

    /** The one batch signed walks [net] back in [things] records, and no pick was staged. */
    private fun onlyTheWalkBackSigned(net: StancePair, things: Int) {
        assertThat(stances.severanceCalls).isEqualTo(1)
        assertThat(stances.quoted).isEqualTo(net)
        assertThat(writes.staged).hasSize(things)
        assertThat(stances.staged).isEmpty()
    }

    @Test
    fun aSecondPressOfTheRowsRetryWhileTheWalkBackIsReadSignsNothing() = runTest(dispatcher) {
        val vm = walkBackUnread()
        vm.onDismissPad(TARGET)
        stances.quoteOutcome = null
        val quote = slowQuote()

        vm.onRetrySigning(TARGET)
        settle()
        vm.onRetrySigning(TARGET)
        settle()
        assertThat(stances.staged).isEmpty()
        assertThat(stances.quoteCalls).isEqualTo(2)

        quote.answer(null)
        confirmWalkBack(vm)
        onlyTheWalkBackSigned(StancePair(0.8, 0.8), things = 2)
    }

    // The stream keeps its error snackbar while the pad opens and closes under it.
    @Test
    fun aRetryLeftOverFromAFaultThatNoLongerStandsSignsAndAsksNothing() = runTest(dispatcher) {
        val vm = walkBackUnread()
        vm.onDismissPad(TARGET)
        vm.onOpenPad(TARGET)
        vm.onDismissPad(TARGET)
        stances.quoteOutcome = null

        vm.onRetrySigning(TARGET)
        settle()

        assertThat(stances.staged).isEmpty()
        assertThat(stances.quoteCalls).isEqualTo(1)
        assertThat(entry(vm).severance).isNull()
    }

    // The pick whose dialog could not open, asked again and signed: its fault is answered.
    @Test
    fun aPicksFaultIsGoneOnceItsDialogSignsIt() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        stances.quoteOutcome = offline
        setAt(vm, StancePair(-0.5, -0.5))
        stances.quoteOutcome = null
        vm.onCommit(TARGET)
        settle()
        stances.net = StancePair.Origin
        stances.severed = true
        confirmWalkBack(vm)
        assertThat(stances.staged).containsExactly(StancePair(-0.5, -0.5))

        vm.onRetrySigning(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(StancePair(-0.5, -0.5))
        assertThat(entry(vm).failed).isFalse()
    }

    @Test
    fun aQuoteThatFailsAfterAnotherPickSignedLeavesNoFaultAndNoRetry() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        val quote = slowQuote()
        setAt(vm, StancePair(-0.5, -0.5))
        stances.net = StancePair(0.7, 0.7)
        setAt(vm, StancePair(0.2, 0.2))
        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2))

        quote.answer(offline)
        assertThat(entry(vm).failed).isFalse()
        vm.onRetrySigning(TARGET)
        settle()
        confirmWalkBack(vm)

        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2))
        assertThat(stances.severanceCalls).isEqualTo(0)
    }

    // SeveranceConfirm.md:5 "WHEN tap Walk it back on the pad -> the same dialog opens": a Set
    // pressed before it can open neither signs beside it nor takes it away.
    @Test
    fun aSetWhileTheWalkBackIsBeingReadSignsNothingAndTheWalkBackStillOpens() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        val quote = slowQuote()
        vm.onOpenSeverance(TARGET)
        settle()
        setAt(vm, StancePair(0.2, 0.2))
        assertThat(stances.staged).isEmpty()

        quote.answer(null)
        confirmWalkBack(vm)

        onlyTheWalkBackSigned(StancePair(0.5, 0.5), things = 1)
    }

    @Test
    fun aFailedPicksRetryIsThePicksWhenAWalkBackWasAskedWhileItSigned() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        val gate = CompletableDeferred<Unit>().also { stances.gate = it }
        stances.prepareOutcome = offline
        setAt(vm, StancePair(0.2, 0.2))
        stances.quoteOutcome = offline
        vm.onOpenSeverance(TARGET)
        settle()
        gate.complete(Unit)
        settle()

        stances.prepareOutcome = null
        stances.quoteOutcome = null
        vm.onCommit(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2), StancePair(0.2, 0.2))
        assertThat(entry(vm).severance).isNull()
    }

    // PadFailed.md:27 "untouched by the failed one", when the walk-back's quote fails too.
    @Test
    fun aWalkBackThatCannotOpenLeavesTheFailedPicksOwnRetry() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        stances.prepareOutcome = offline
        setAt(vm, StancePair(0.2, 0.2))
        stances.quoteOutcome = offline
        vm.onOpenSeverance(TARGET)
        settle()

        stances.prepareOutcome = null
        stances.quoteOutcome = null
        vm.onCommit(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2), StancePair(0.2, 0.2))
        assertThat(entry(vm).severance).isNull()
    }

    @Test
    fun anOlderPicksQuoteNeverSpeaksOverTheWalkBackAskedAfterIt() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        val picks = slowQuote()
        setAt(vm, StancePair(-0.5, -0.5))
        vm.onPick(TARGET, StancePair(0.2, 0.2))
        val walkBacks = slowQuote()
        vm.onOpenSeverance(TARGET)
        settle()
        walkBacks.answer(offline)
        picks.answer(offline)

        vm.onCommit(TARGET)
        settle()
        assertThat(stances.staged).isEmpty()
        confirmWalkBack(vm)

        onlyTheWalkBackSigned(StancePair(0.5, 0.5), things = 1)
    }

    @Test
    fun aQuoteAnsweredAfterCancelOpensNothingAndSignsNothing() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        val quote = slowQuote()
        setAt(vm, StancePair(-0.5, -0.5))
        vm.onDismissPad(TARGET)

        quote.answer(null)
        val opened = entry(vm).severance
        confirmWalkBack(vm)

        assertThat(stances.staged).isEmpty()
        assertThat(opened).isNull()
    }

    @Test
    fun aQuoteAnsweredAfterADragOpensNothingAndTheDraggedPickIsSetsAlone() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        val quote = slowQuote()
        setAt(vm, StancePair(-0.5, -0.5))
        vm.onPick(TARGET, StancePair(0.2, 0.2))

        quote.answer(null)
        confirmWalkBack(vm)
        assertThat(stances.staged).isEmpty()

        vm.onCommit(TARGET)
        settle()
        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2))
    }

    // The pad opened between two answers: the pick on it is not the one that was asked.
    @Test
    fun aHoldsQuoteAnsweredOverAPadOpenedMeanwhileOpensNothing() = runTest(dispatcher) {
        val vm = padOver(StancePair(-0.1, -0.1))
        vm.onDismissPad(TARGET)
        val quote = slowQuote()
        vm.onHoldDefault(TARGET)
        settle()
        vm.onOpenPad(TARGET)

        quote.answer(offline)
        assertThat(entry(vm).failed).isFalse()
        setAt(vm, StancePair(0.4, 0.4))

        assertThat(stances.staged).containsExactly(StancePair(0.4, 0.4))
    }

    // Set landed and closed the pad: a walk-back asked while it signed was quoted before it.
    @Test
    fun aWalkBackQuotedBeforeSetLandedOpensNothingAfterIt() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        val gate = CompletableDeferred<Unit>().also { stances.gate = it }
        setAt(vm, StancePair(0.2, 0.2))
        val quote = slowQuote()
        vm.onOpenSeverance(TARGET)
        settle()
        gate.complete(Unit)
        settle()

        quote.answer(null)
        confirmWalkBack(vm)

        assertThat(stances.severanceCalls).isEqualTo(0)
        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2))
    }

    // PadFailed.md:35 "ALWAYS nothing cancels the act GIVEN Set was pressed": the pick pressed is
    // the one signed, never the pick of a pad opened since.
    @Test
    fun aSetStillReadingItsStandingSignsItsOwnPickThoughAPadOpenedSince() = runTest(dispatcher) {
        val read = CompletableDeferred<Unit>().also { stances.standingGate = it }
        val vm = viewModel()
        vm.onOpenPad(TARGET)
        setAt(vm, StancePair(0.5, 0.5))
        vm.onDismissPad(TARGET)
        vm.onOpenPad(TARGET)

        read.complete(Unit)
        settle()

        assertThat(stances.staged).containsExactly(StancePair(0.5, 0.5))
        assertThat(entry(vm).busy).isFalse()
    }

    // -- The row's signing waits for the standing as Set does --

    /** A control whose standing was asked once and never came. */
    private fun standingUnread(net: StancePair, tokens: FakeTokenStore = signedInSession()): StanceViewModel {
        stances.net = net
        stances.records = 1
        stances.standingFails = true
        val vm = viewModel(tokens)
        vm.observe(TARGET)
        settle()
        stances.standingFails = false
        return vm
    }

    // SeveranceConfirm.md:3 "NEVER the pick is refused", and never unasked.
    @Test
    fun aHoldOverAnUnreadStandingItNetsToZeroAsksFirst() = runTest(dispatcher) {
        val vm = standingUnread(StancePair(-0.1, -0.1))

        vm.onHoldDefault(TARGET)
        settle()
        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).severance?.fromPick).isTrue()
        confirmWalkBack(vm)

        assertThat(stances.staged).containsExactly(StancePair.TapDefault)
        assertThat(stances.severanceCalls).isEqualTo(0)
    }

    // EmptySignConfirm.md:3, reached from the row.
    @Test
    fun aRowsRetryOfAnEmptyPickOverAnUnreadNothingAsksTheEmptySign() = runTest(dispatcher) {
        val vm = standingUnread(StancePair.Origin)
        stances.records = 0
        stances.standingFails = true
        vm.onOpenPad(TARGET)
        setAt(vm, StancePair.Origin)
        vm.onDismissPad(TARGET)
        stances.standingFails = false

        vm.onRetrySigning(TARGET)
        settle()
        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).emptySign).isNotNull()
        vm.onConfirmEmptySign(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(StancePair.Origin)
    }

    @Test
    fun aHoldWhoseStandingStaysUnreadSignsNothingAndKeepsItsRetry() = runTest(dispatcher) {
        val vm = standingUnread(StancePair(0.4, 0.4))
        stances.standingFails = true

        vm.onHoldDefault(TARGET)
        settle()
        assertThat(entry(vm).failed).isTrue()
        vm.onRetrySigning(TARGET)
        settle()

        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).failed).isTrue()
        assertThat(entry(vm).busy).isFalse()
    }

    @Test
    fun anOrdinaryHoldOverAnUnreadStandingSignsOnceTheStandingIsRead() = runTest(dispatcher) {
        val vm = standingUnread(StancePair(0.4, 0.4))
        val read = CompletableDeferred<Unit>().also { stances.standingGate = it }

        vm.onHoldDefault(TARGET)
        settle()
        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).busy).isTrue()
        vm.onHoldDefault(TARGET)
        read.complete(Unit)
        settle()

        assertThat(stances.staged).containsExactly(StancePair.TapDefault)
        assertThat(entry(vm).failed).isFalse()
    }

    /** A signing runs only for the account that pressed, the read before it included. */
    @Test
    fun aSetWhoseStandingIsReadUnderAnotherAccountSignsNothing() = runTest(dispatcher) {
        val session = signedInSession()
        val vm = standingUnread(StancePair(0.4, 0.4), session)
        val read = CompletableDeferred<Unit>().also { stances.standingGate = it }
        vm.onOpenPad(TARGET)
        setAt(vm, StancePair(0.2, 0.2))
        session.tokens.value = AuthTokens("access-b", "refresh-b", "acct-b")

        read.complete(Unit)
        settle()

        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).busy).isFalse()
    }

    // -- A pad already closed takes no act (its buttons are still drawn for the closing fade) --

    // PadFailed.md:29: Cancel "-> the pad closes AND nothing is signed".
    @Test
    fun aSetThatReachesAPadAlreadyClosedSignsNothing() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        vm.onDismissPad(TARGET)

        vm.onCommit(TARGET)
        settle()

        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).busy).isFalse()
    }

    @Test
    fun aSetThatReachesAClosedPadBeforeTheStandingIsReadSignsNothing() = runTest(dispatcher) {
        val vm = standingUnread(StancePair(0.5, 0.5))
        vm.onOpenPad(TARGET)
        vm.onDismissPad(TARGET)

        vm.onCommit(TARGET)
        settle()

        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).emptySign).isNull()
        assertThat(entry(vm).severance).isNull()
    }

    @Test
    fun aSecondSetAfterTheFirstLandedSignsNothingMore() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        setAt(vm, StancePair(0.2, 0.2))

        vm.onCommit(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2))
    }

    @Test
    fun aWalkBackPressedOnAClosedPadAsksAndSignsNothing() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        vm.onDismissPad(TARGET)

        vm.onOpenSeverance(TARGET)
        settle()
        confirmWalkBack(vm)

        assertThat(stances.quoteCalls).isEqualTo(0)
        assertThat(stances.severanceCalls).isEqualTo(0)
    }

    // PadKeyAbsent.md:33 "the pad closes AND the pick waits on this device": the pick, not (0, 0).
    @Test
    fun aSecondPressOfKeepItPendingLeavesTheKeptPickAsItWas() = runTest(dispatcher) {
        identity.seed = null
        val vm = padOver(StancePair(0.5, 0.5))
        settle()
        vm.onPick(TARGET, StancePair(0.55, 0.2))

        vm.onKeepPending(TARGET)
        vm.onKeepPending(TARGET)
        settle()

        assertThat(kept.picks.value.map { it.pick }).containsExactly(StancePair(0.55, 0.2))
        assertThat(stances.staged).isEmpty()
    }

    // -- A dialog signs the pick it was asked for (SeveranceConfirm.md:3 "Your pick") --

    /** The pick the walk-back dialog shows the reader. */
    private fun shownInTheDialog(vm: StanceViewModel) =
        entry(vm).toControlState(coaching = false, inputMode = StanceInputMode.PAD).severance?.pick?.toPair()

    /** A pick at [pick] whose walk-back dialog is signing, held open; its answer will not arrive. */
    private fun dialogSigning(pick: StancePair): Pair<StanceViewModel, CompletableDeferred<Unit>> {
        val vm = padOver(StancePair(-pick.pDirected, -pick.pInterest))
        setAt(vm, pick)
        val gate = CompletableDeferred<Unit>().also { stances.gate = it }
        stances.prepareOutcome = offline
        confirmWalkBack(vm)
        assertThat(entry(vm).severance?.working).isTrue()
        return vm to gate
    }

    @Test
    fun theDialogsRetrySignsItsPickThoughTheScreenStoppedWhileItSigned() = runTest(dispatcher) {
        val (vm, gate) = dialogSigning(StancePair(-0.8, -0.8))
        vm.onDismissPad(TARGET)
        gate.complete(Unit)
        settle()
        assertThat(entry(vm).severance?.failed).isTrue()
        assertThat(shownInTheDialog(vm)).isEqualTo(StancePair(-0.8, -0.8))

        stances.prepareOutcome = null
        confirmWalkBack(vm)

        assertThat(stances.staged).containsExactly(StancePair(-0.8, -0.8), StancePair(-0.8, -0.8))
        assertThat(entry(vm).severance).isNull()
    }

    @Test
    fun theDialogsRetrySignsItsPickThoughThePadOpenedAgainUnderIt() = runTest(dispatcher) {
        val (vm, gate) = dialogSigning(StancePair(-0.8, -0.8))
        vm.onDismissPad(TARGET)
        vm.onOpenPad(TARGET)
        gate.complete(Unit)
        settle()
        assertThat(shownInTheDialog(vm)).isEqualTo(StancePair(-0.8, -0.8))

        stances.prepareOutcome = null
        confirmWalkBack(vm)

        assertThat(stances.staged).containsExactly(StancePair(-0.8, -0.8), StancePair(-0.8, -0.8))
    }

    @Test
    fun aPickMovedUnderTheOpenDialogIsNotWhatItsWalkItBackSigns() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.8, 0.8))
        setAt(vm, StancePair(-0.8, -0.8))

        vm.onPick(TARGET, StancePair(0.4, 0.4))
        assertThat(shownInTheDialog(vm)).isEqualTo(StancePair(-0.8, -0.8))
        confirmWalkBack(vm)

        assertThat(stances.staged).containsExactly(StancePair(-0.8, -0.8))
    }

    // EmptySignConfirm.md:35 "Set it anyway reads Retry": of the empty sign, never the pad's default.
    @Test
    fun theEmptySignsRetrySignsTheEmptyPickThoughThePadOpenedAgainUnderIt() = runTest(dispatcher) {
        val vm = viewModel()
        pressSetAt(vm, StancePair.Origin)
        val gate = CompletableDeferred<Unit>().also { stances.gate = it }
        stances.prepareOutcome = offline
        vm.onConfirmEmptySign(TARGET)
        settle()
        vm.onDismissPad(TARGET)
        vm.onOpenPad(TARGET)
        gate.complete(Unit)
        settle()
        assertThat(entry(vm).emptySign?.failed).isTrue()

        stances.prepareOutcome = null
        vm.onConfirmEmptySign(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(StancePair.Origin, StancePair.Origin)
    }

    // -- Set signs nothing beside a dialog of its target (SeveranceConfirm.md:3, :5) --

    // The gap before the dialog is drawn: the pad's button still reads Retry.
    @Test
    fun aSecondRetryOnceTheWalkBacksDialogOpenedSignsNoPickBesideIt() = runTest(dispatcher) {
        val vm = walkBackUnread()
        stances.quoteOutcome = null
        vm.onCommit(TARGET)
        settle()
        assertThat(entry(vm).severance?.fromPick).isFalse()

        vm.onCommit(TARGET)
        settle()
        assertThat(stances.staged).isEmpty()
        confirmWalkBack(vm)

        onlyTheWalkBackSigned(StancePair(0.8, 0.8), things = 2)
    }

    @Test
    fun aSecondSetWhileItsDialogIsAskedForOrOpenAsksOnceAndSignsOnce() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.8, 0.8))
        val quote = slowQuote()
        setAt(vm, StancePair(-0.8, -0.8))
        vm.onCommit(TARGET)
        settle()
        quote.answer(null)
        vm.onCommit(TARGET)
        settle()
        assertThat(stances.quoteCalls).isEqualTo(1)
        assertThat(stances.staged).isEmpty()

        confirmWalkBack(vm)

        assertThat(stances.staged).containsExactly(StancePair(-0.8, -0.8))
        assertThat(entry(vm).severance).isNull()
    }

    @Test
    fun aSetOverTheOpenEmptySignsAskSignsNoMovedPickBesideIt() = runTest(dispatcher) {
        val vm = viewModel()
        pressSetAt(vm, StancePair.Origin)
        setAt(vm, StancePair(0.4, 0.4))
        assertThat(stances.staged).isEmpty()

        vm.onConfirmEmptySign(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(StancePair.Origin)
    }

    // -- Nothing of a target is free to change while it signs (NetworkError.md:11) --

    // The alternates' sliders stay live while `Sign it` waits for the standing.
    @Test
    fun aPickMovedWhileSignItWaitsForTheStandingLeavesThePressedPickToSign() = runTest(dispatcher) {
        val vm = standingUnread(StancePair(0.4, 0.4))
        val read = CompletableDeferred<Unit>().also { stances.standingGate = it }
        vm.onOpenAlternates(TARGET)
        setAt(vm, StancePair(0.2, 0.2))
        vm.onPick(TARGET, StancePair(0.7, 0.7))
        assertThat(entry(vm).pick).isEqualTo(StancePair(0.2, 0.2))

        read.complete(Unit)
        settle()

        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2))
    }

    // PadFailed.md:21 "the pad stays open at the pick".
    @Test
    fun aPickMovedWhileSetSignsIsNotWhatItsRetrySigns() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.4, 0.4))
        val gate = CompletableDeferred<Unit>().also { stances.gate = it }
        stances.prepareOutcome = offline
        setAt(vm, StancePair(0.2, 0.2))
        vm.onPick(TARGET, StancePair(0.7, 0.7))
        gate.complete(Unit)
        settle()

        stances.prepareOutcome = null
        vm.onCommit(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2), StancePair(0.2, 0.2))
    }

    // RowSigning.md:39 "one act never shows a failure line and a wait at once".
    @Test
    fun aWalkBackPressedWhileSetSignsLeavesNoFaultOnceThePickLanded() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        val gate = CompletableDeferred<Unit>().also { stances.gate = it }
        setAt(vm, StancePair(0.2, 0.2))
        stances.quoteOutcome = offline
        vm.onOpenSeverance(TARGET)
        settle()
        gate.complete(Unit)
        settle()

        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2))
        assertThat(stances.quoteCalls).isEqualTo(0)
        assertThat(entry(vm).failed).isFalse()
    }

    @Test
    fun aWalkBackPressedWhileSetSignsCannotBeConfirmedBesideIt() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        val gate = CompletableDeferred<Unit>().also { stances.gate = it }
        setAt(vm, StancePair(0.2, 0.2))
        vm.onOpenSeverance(TARGET)
        settle()
        confirmWalkBack(vm)
        gate.complete(Unit)
        settle()

        assertThat(stances.severanceCalls).isEqualTo(0)
        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2))
    }

    // RowSigning.md:3 "the anchor refuses a second hold until the signing answers".
    @Test
    fun aHoldWhileTheDialogsActSignsSignsNothingBesideIt() = runTest(dispatcher) {
        val (vm, gate) = dialogSigning(StancePair(-0.8, -0.8))
        stances.prepareOutcome = null
        vm.onDismissPad(TARGET)

        vm.onHoldDefault(TARGET)
        settle()
        gate.complete(Unit)
        settle()

        assertThat(stances.staged).containsExactly(StancePair(-0.8, -0.8))
    }

    // -- A drag after an unread walk-back gives Retry back to the pick (PadFailed.md:15) --

    // "the pick moves AND the landing line follows it AND Retry will sign the pick the pad shows".
    @Test
    fun aPickMovedAfterAnUnreadWalkBackIsWhatThePadsRetrySigns() = runTest(dispatcher) {
        val vm = walkBackUnread()

        setAt(vm, StancePair(0.15, 0.05))

        assertThat(stances.staged).containsExactly(StancePair(0.15, 0.05))
        assertThat(stances.quoteCalls).isEqualTo(1)
        assertThat(entry(vm).failed).isFalse()
    }

    // The moved pick was never pressed: with its pad cancelled, the row's Retry is the walk-back's.
    @Test
    fun aMovedPickNeverPressedIsNotWhatTheRowsRetrySigns() = runTest(dispatcher) {
        val vm = walkBackUnread()
        vm.onPick(TARGET, StancePair(0.15, 0.05))
        vm.onDismissPad(TARGET)
        stances.quoteOutcome = null

        vm.onRetrySigning(TARGET)
        settle()
        confirmWalkBack(vm)

        onlyTheWalkBackSigned(StancePair(0.8, 0.8), things = 2)
    }

    // PadFailed.md:27: `Walk it back` pressed again after the drag is its own act again.
    @Test
    fun aWalkBackPressedAgainAfterTheDragTakesRetryBack() = runTest(dispatcher) {
        val vm = walkBackUnread()
        vm.onPick(TARGET, StancePair(0.15, 0.05))
        vm.onOpenSeverance(TARGET)
        settle()
        stances.quoteOutcome = null

        vm.onCommit(TARGET)
        settle()
        assertThat(stances.staged).isEmpty()
        confirmWalkBack(vm)

        onlyTheWalkBackSigned(StancePair(0.8, 0.8), things = 2)
    }

    // -- A press whose read is dropped leaves the control as it was (RowSigning.md:31) --

    // "ALWAYS a row line stands until its own Retry is pressed": pressed, and dropped with the screen.
    @Test
    fun aRowsWalkBackRetryDroppedWithTheScreenPutsItsLineBack() = runTest(dispatcher) {
        val vm = walkBackUnread()
        vm.onDismissPad(TARGET)
        stances.quoteOutcome = null
        val quote = slowQuote()
        vm.onRetrySigning(TARGET)
        settle()
        assertThat(entry(vm).failed).isFalse()

        vm.onDismissPad(TARGET)
        quote.answer(null)
        assertThat(entry(vm).severance).isNull()
        assertThat(entry(vm).failed).isTrue()

        // The line's Retry is still the walk-back's.
        vm.onRetrySigning(TARGET)
        settle()
        confirmWalkBack(vm)
        onlyTheWalkBackSigned(StancePair(0.8, 0.8), things = 2)
    }

    @Test
    fun aRowsPickRetryDroppedBeforeItsDialogOpensPutsItsLineAndItsPickBack() = runTest(dispatcher) {
        val vm = standingUnread(StancePair(-0.5, -0.5))
        stances.standingFails = true
        vm.onOpenPad(TARGET)
        setAt(vm, StancePair(0.5, 0.5))
        vm.onDismissPad(TARGET)
        stances.standingFails = false
        val quote = slowQuote()
        vm.onRetrySigning(TARGET)
        settle()

        vm.onDismissPad(TARGET)
        quote.answer(null)
        assertThat(entry(vm).severance).isNull()
        assertThat(entry(vm).failed).isTrue()

        vm.onRetrySigning(TARGET)
        settle()
        assertThat(stances.staged).isEmpty()
        confirmWalkBack(vm)
        assertThat(stances.staged).containsExactly(StancePair(0.5, 0.5))
    }

    // -- A Set waiting on its standing goes on after Close (PadFailed.md:41, :45) --

    /** Set at [pick] on a pad whose standing is still being read, then Close. */
    private fun setThenClose(net: StancePair, pick: StancePair): Pair<StanceViewModel, CompletableDeferred<Unit>> {
        val vm = standingUnread(net)
        val read = CompletableDeferred<Unit>().also { stances.standingGate = it }
        vm.onOpenPad(TARGET)
        setAt(vm, pick)
        vm.onDismissPad(TARGET)
        assertThat(entry(vm).busy).isTrue()
        return vm to read
    }

    // "tap Close GIVEN Set is waiting on its signing -> the pad closes AND the act goes on".
    @Test
    fun aSetClosedWhileItsStandingIsReadStillSignsThePressedPick() = runTest(dispatcher) {
        val (vm, read) = setThenClose(StancePair(0.4, 0.4), StancePair(0.2, 0.2))
        // A press on the closed pad is a new one, and nothing.
        vm.onCommit(TARGET)

        read.complete(Unit)
        settle()

        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2))
        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)
        assertThat(entry(vm).busy).isFalse()
    }

    // SeveranceConfirm.md:3: it asks over the row, as a hold that nets to zero does.
    @Test
    fun aSetClosedWhileItsStandingIsReadAsksFirstWhereItNetsToZero() = runTest(dispatcher) {
        val (vm, read) = setThenClose(StancePair(0.5, 0.5), StancePair(-0.5, -0.5))

        read.complete(Unit)
        settle()
        assertThat(stances.staged).isEmpty()
        assertThat(shownInTheDialog(vm)).isEqualTo(StancePair(-0.5, -0.5))
        confirmWalkBack(vm)

        assertThat(stances.staged).containsExactly(StancePair(-0.5, -0.5))
        assertThat(stances.severanceCalls).isEqualTo(0)
    }

    // PadFailed.md:51 "the same pick is signed again".
    @Test
    fun aSetClosedWhoseStandingStaysUnreadLeavesItsOwnRetryOnTheRow() = runTest(dispatcher) {
        val (vm, read) = setThenClose(StancePair(0.4, 0.4), StancePair(0.2, 0.2))
        stances.standingFails = true
        read.complete(Unit)
        settle()
        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).failed).isTrue()

        stances.standingFails = false
        vm.onRetrySigning(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2))
    }

    // -- The standing a pick is checked against is current --

    // SeveranceConfirm.md:31 "the bundle goes to nothing": known before any read says so, so an
    // empty pick after it asks (EmptySignConfirm.md:3).
    @Test
    fun anEmptyPickAfterAWalkBackWhoseReReadFailedAsksTheEmptySign() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        vm.onOpenSeverance(TARGET)
        settle()
        stances.standingFails = true
        confirmWalkBack(vm)
        assertThat(entry(vm).walkedBack).isEqualTo(1)
        assertThat(entry(vm).standing).isEqualTo(StancePair.Origin)

        vm.onOpenPad(TARGET)
        setAt(vm, StancePair.Origin)
        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).emptySign).isNotNull()
        vm.onConfirmEmptySign(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(StancePair.Origin)
    }

    // SeveranceConfirm.md:3, over a standing another screen's signing moved.
    @Test
    fun aPickThatNetsToZeroOnlySinceAnotherScreensSigningAsksFirst() = runTest(dispatcher) {
        val feed = padOver(StancePair(0.5, 0.5))
        feed.onDismissPad(TARGET)
        val post = viewModel()
        pressSetAt(post, StancePair(-0.25, -0.25))
        assertThat(stances.staged).containsExactly(StancePair(-0.25, -0.25))
        stances.net = StancePair(0.25, 0.25)
        stances.records = 2

        feed.onOpenPad(TARGET)
        setAt(feed, StancePair(-0.25, -0.25))
        assertThat(stances.staged).hasSize(1)
        confirmWalkBack(feed)

        assertThat(stances.staged).containsExactly(StancePair(-0.25, -0.25), StancePair(-0.25, -0.25))
        assertThat(stances.severanceCalls).isEqualTo(0)
    }

    // A signing taken on this very screen is folded here: its other controls stay read.
    @Test
    fun aSigningTakenHereAsksForNoOtherStandingAgain() = runTest(dispatcher) {
        val other = StanceTarget.Node("post-2")
        val vm = viewModel()
        vm.observe(TARGET)
        vm.observe(other)
        settle()
        vm.onHoldDefault(TARGET)
        settle()
        val reads = stances.standingCalls

        vm.observe(other)
        vm.onHoldDefault(other)
        val read = CompletableDeferred<Unit>().also { stances.standingGate = it }
        settle()

        // Staged with no read before it; the one read held here is the one after it.
        assertThat(stances.staged).containsExactly(StancePair.TapDefault, StancePair.TapDefault)
        assertThat(stances.standingCalls).isEqualTo(reads + 1)
        read.complete(Unit)
        settle()
    }

    // -- What each guard keeps from being signed --

    // SeveranceConfirm.md:5: one press opens one dialog, whose one confirm is its whole act.
    @Test
    fun noSecondQuoteIsAskedOverAnOpenOrAWorkingDialog() = runTest(dispatcher) {
        val (vm, gate) = dialogSigning(StancePair(-0.8, -0.8))
        vm.onOpenSeverance(TARGET)
        gate.complete(Unit)
        settle()
        assertThat(entry(vm).severance?.failed).isTrue()
        vm.onOpenSeverance(TARGET)
        settle()
        assertThat(stances.quoteCalls).isEqualTo(1)

        stances.prepareOutcome = null
        confirmWalkBack(vm)

        // The pick's own act each time, and no dialog of a second press left over it.
        assertThat(stances.staged).containsExactly(StancePair(-0.8, -0.8), StancePair(-0.8, -0.8))
        assertThat(stances.severanceCalls).isEqualTo(0)
        assertThat(entry(vm).severance).isNull()
    }

    // PadKeyAbsent.md:33 "the pad closes AND the pick waits on this device": no dialog follows it.
    @Test
    fun aPickKeptWhileItsDialogIsOnItsWayOpensNone() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        val quote = slowQuote()
        setAt(vm, StancePair(-0.5, -0.5))
        identity.seed = null
        vm.onResume()
        settle()

        vm.onKeepPending(TARGET)
        quote.answer(null)

        assertThat(entry(vm).severance).isNull()
        assertThat(kept.picks.value.map { it.pick }).containsExactly(StancePair(-0.5, -0.5))
        assertThat(stances.staged).isEmpty()
    }

    // PadKeyAbsent.md:5: with the key elsewhere the row's Retry opens the pad with its notice.
    @Test
    fun theRowsWalkBackRetryWithTheKeyElsewhereAsksNothing() = runTest(dispatcher) {
        val vm = walkBackUnread()
        vm.onDismissPad(TARGET)
        identity.seed = null
        vm.onResume()
        settle()

        vm.onRetrySigning(TARGET)
        settle()

        assertThat(entry(vm).pad).isEqualTo(PadMode.STICKY)
        assertThat(entry(vm).severance).isNull()
        assertThat(stances.quoteCalls).isEqualTo(1)
        assertThat(stances.staged).isEmpty()
    }

    // The failed pick's line under a dialog that signs (PadFailed.md:27): one act at a time.
    @Test
    fun theRowsRetryWhileTheWalkBackSignsSignsNoPickBesideIt() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        stances.prepareOutcome = offline
        setAt(vm, StancePair(0.2, 0.2))
        stances.prepareOutcome = null
        vm.onOpenSeverance(TARGET)
        settle()
        val batch = CompletableDeferred<Unit>().also { stances.severanceGate = it }
        confirmWalkBack(vm)
        assertThat(entry(vm).severance?.working).isTrue()

        vm.onRetrySigning(TARGET)
        vm.onHoldDefault(TARGET)
        settle()
        batch.complete(Unit)
        settle()

        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2))
        assertThat(stances.severanceCalls).isEqualTo(1)
    }

    /** No session: a press runs for nobody (`SlottedSigning.press`). */
    private fun FakeTokenStore.signedOut(run: () -> Unit) {
        val session = tokens.value
        tokens.value = null
        run()
        tokens.value = session
    }

    @Test
    fun aPressWithNoSessionBeforeTheStandingIsReadSignsNothingAndPutsTheFaultBack() = runTest(dispatcher) {
        val session = signedInSession()
        val vm = standingUnread(StancePair(0.4, 0.4), session)
        stances.standingFails = true
        vm.onOpenPad(TARGET)
        setAt(vm, StancePair(0.2, 0.2))
        vm.onDismissPad(TARGET)
        assertThat(entry(vm).failed).isTrue()
        stances.standingFails = false

        session.signedOut {
            vm.onHoldDefault(TARGET)
            settle()
        }
        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).busy).isFalse()
        assertThat(entry(vm).failed).isTrue()

        // The line's Retry is still the pick's, never the hold's that ran for nobody.
        vm.onRetrySigning(TARGET)
        settle()
        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2))
    }

    @Test
    fun aHoldWithNoSessionLeavesAnUnreadWalkBacksRetryTheWalkBacks() = runTest(dispatcher) {
        val session = signedInSession()
        stances.standingFails = true
        val vm = walkBackUnread(session)
        vm.onDismissPad(TARGET)
        stances.standingFails = false
        stances.quoteOutcome = null

        session.signedOut {
            // The first reads the standing before it can sign, the second already has it.
            vm.onHoldDefault(TARGET)
            settle()
            vm.onHoldDefault(TARGET)
            settle()
        }
        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).failed).isTrue()

        vm.onRetrySigning(TARGET)
        settle()
        confirmWalkBack(vm)
        onlyTheWalkBackSigned(StancePair(0.8, 0.8), things = 2)
    }

    // PadFailed.md:19: a signing that went through leaves no fault, by its dialog too.
    @Test
    fun aPickSignedThroughItsDialogAnswersTheFaultUnderIt() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        stances.prepareOutcome = offline
        setAt(vm, StancePair(0.2, 0.2))
        stances.prepareOutcome = null

        setAt(vm, StancePair(-0.5, -0.5))
        assertThat(entry(vm).failed).isTrue()
        confirmWalkBack(vm)

        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2), StancePair(-0.5, -0.5))
        assertThat(entry(vm).failed).isFalse()
        vm.onRetrySigning(TARGET)
        settle()
        assertThat(stances.staged).hasSize(2)
    }

    // The fault's Retry is its account's (`SlottedSigning`), a standing read again first or not.
    @Test
    fun aRetryUnderAnotherAccountOverAStandingReadAgainSignsNothing() = runTest(dispatcher) {
        val session = signedInSession()
        val vm = standingUnread(StancePair(0.4, 0.4), session)
        vm.onOpenPad(TARGET)
        stances.prepareOutcome = offline
        setAt(vm, StancePair(0.2, 0.2))
        vm.onDismissPad(TARGET)
        stances.prepareOutcome = null
        signals.announceSigned()
        settle()

        val own = session.tokens.value
        session.tokens.value = signedInSession("acct-other").tokens.value
        vm.onRetrySigning(TARGET)
        settle()
        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2))
        assertThat(entry(vm).failed).isTrue()

        session.tokens.value = own
        vm.onRetrySigning(TARGET)
        settle()
        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.2), StancePair(0.2, 0.2))
        assertThat(entry(vm).failed).isFalse()
    }

    // -- The sums a pick is checked against are the newest this device knows --

    /** The next standing read waits here for its own answer. */
    private fun slowRead() = CompletableDeferred<Outcome<StanceStanding>>().also { stances.standings += it }

    /** This read answers that [net] stands. */
    private fun CompletableDeferred<Outcome<StanceStanding>>.stands(net: StancePair) {
        complete(Outcome.Success(StanceStanding(TARGET, net, net, 1, true, false)))
        settle()
    }

    private fun CompletableDeferred<Outcome<StanceStanding>>.fails() {
        complete(offline)
        settle()
    }

    /** Set at [pick] on a pad opened for it. */
    private fun openAndSetAt(vm: StanceViewModel, pick: StancePair) {
        vm.onOpenPad(TARGET)
        setAt(vm, pick)
    }

    /** `Walk it all back?` stands open for [pick], and nothing was staged past [before]. */
    private fun asksFirst(vm: StanceViewModel, pick: StancePair, before: List<StancePair> = emptyList()) {
        assertThat(stances.staged).containsExactlyElementsIn(before).inOrder()
        assertThat(shownInTheDialog(vm)).isEqualTo(pick)
    }

    // SeveranceConfirm.md:3: the answer was already on its way when another screen signed.
    @Test
    fun aSetWhoseReadMissedAnotherScreensSigningReadsAgainAndAsksFirst() = runTest(dispatcher) {
        val vm = standingUnread(StancePair(0.5, 0.5))
        val behind = slowRead()
        val current = slowRead()
        openAndSetAt(vm, StancePair(-0.25, -0.25))
        vm.onDismissPad(TARGET)
        signals.announceSigned()
        settle()

        behind.stands(StancePair(0.5, 0.5))
        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).busy).isTrue()
        current.stands(StancePair(0.25, 0.25))

        asksFirst(vm, StancePair(-0.25, -0.25))
        confirmWalkBack(vm)
        assertThat(stances.staged).containsExactly(StancePair(-0.25, -0.25))
    }

    @Test
    fun aSecondSigningElsewhereDuringTheSecondReadIsReadForToo() = runTest(dispatcher) {
        val vm = standingUnread(StancePair(0.5, 0.5))
        val reads = List(3) { slowRead() }
        openAndSetAt(vm, StancePair(-0.25, -0.25))
        signals.announceSigned()
        settle()
        reads[0].stands(StancePair(0.5, 0.5))
        signals.announceSigned()
        settle()
        reads[1].stands(StancePair(0.4, 0.4))
        assertThat(stances.staged).isEmpty()

        reads[2].stands(StancePair(0.3, 0.3))

        // PadFailed.md:35: the act goes on, with the pressed pick, once.
        assertThat(stances.staged).containsExactly(StancePair(-0.25, -0.25))
        assertThat(entry(vm).busy).isFalse()
    }

    @Test
    fun aReadAgainThatFailsIsThePressesFault() = runTest(dispatcher) {
        val vm = standingUnread(StancePair(0.5, 0.5))
        val behind = slowRead()
        val current = slowRead()
        openAndSetAt(vm, StancePair(-0.25, -0.25))
        signals.announceSigned()
        settle()
        behind.stands(StancePair(0.5, 0.5))

        current.fails()

        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).failed).isTrue()
        vm.onCommit(TARGET)
        settle()
        assertThat(stances.staged).containsExactly(StancePair(-0.25, -0.25))
    }

    /** Two picks taken over 0.50, down to 0.30; the read after each is still on its way. */
    private fun twoPicksTaken(): Triple<
        StanceViewModel,
        CompletableDeferred<Outcome<StanceStanding>>,
        CompletableDeferred<Outcome<StanceStanding>>,
        > {
        val vm = padOver(StancePair(0.5, 0.5))
        val first = slowRead()
        val second = slowRead()
        setAt(vm, StancePair(-0.1, -0.1))
        openAndSetAt(vm, StancePair(-0.1, -0.1))
        return Triple(vm, first, second)
    }

    @Test
    fun anOlderReadAnsweringLastLeavesTheNewerSums() = runTest(dispatcher) {
        val (vm, first, second) = twoPicksTaken()
        second.stands(StancePair(0.3, 0.3))
        first.stands(StancePair(0.4, 0.4))

        openAndSetAt(vm, StancePair(-0.3, -0.3))

        asksFirst(vm, StancePair(-0.3, -0.3), listOf(StancePair(-0.1, -0.1), StancePair(-0.1, -0.1)))
    }

    @Test
    fun aReadAskedBeforeThePickThatLandedLeavesTheSumsThatCountIt() = runTest(dispatcher) {
        val (vm, first, second) = twoPicksTaken()
        first.stands(StancePair(0.4, 0.4))
        second.fails()

        openAndSetAt(vm, StancePair(-0.3, -0.3))

        asksFirst(vm, StancePair(-0.3, -0.3), listOf(StancePair(-0.1, -0.1), StancePair(-0.1, -0.1)))
    }

    @Test
    fun aReadAskedBeforeAWalkBackLeavesTheSumsItLeft() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        val first = slowRead()
        val second = slowRead()
        setAt(vm, StancePair(-0.1, -0.1))
        stances.net = StancePair(0.4, 0.4)
        vm.onOpenPad(TARGET)
        vm.onOpenSeverance(TARGET)
        settle()
        confirmWalkBack(vm)
        assertThat(entry(vm).walkedBack).isEqualTo(1)
        second.fails()
        first.stands(StancePair(0.4, 0.4))

        openAndSetAt(vm, StancePair.Origin)

        assertThat(stances.staged).containsExactly(StancePair(-0.1, -0.1))
        assertThat(entry(vm).emptySign).isNotNull()
    }

    // The server counts the pick before this device hears that it landed.
    @Test
    fun aReadThatAnswersWhileAPickSignsNeverCountsItTwice() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        val gate = CompletableDeferred<Unit>().also { stances.gate = it }
        setAt(vm, StancePair(-0.25, -0.25))
        signals.announceSigned()
        settle()
        val during = slowRead()
        val after = slowRead()
        vm.observe(TARGET)
        settle()
        during.stands(StancePair(0.25, 0.25))
        gate.complete(Unit)
        settle()
        after.fails()
        stances.net = StancePair(0.25, 0.25)

        openAndSetAt(vm, StancePair(-0.25, -0.25))

        asksFirst(vm, StancePair(-0.25, -0.25), listOf(StancePair(-0.25, -0.25)))
    }

    // The same, where the first signing failed and a read since may count it.
    @Test
    fun aRetryThatLandsAfterAReadCountedItIsNotCountedTwice() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        stances.prepareOutcome = offline
        setAt(vm, StancePair(-0.1, -0.1))
        vm.onDismissPad(TARGET)
        stances.prepareOutcome = null
        signals.announceSigned()
        settle()
        stances.net = StancePair(0.4, 0.4)
        vm.observe(TARGET)
        settle()
        val after = slowRead()
        vm.onRetrySigning(TARGET)
        settle()
        after.fails()

        openAndSetAt(vm, StancePair(-0.4, -0.4))

        asksFirst(vm, StancePair(-0.4, -0.4), listOf(StancePair(-0.1, -0.1), StancePair(-0.1, -0.1)))
    }

    // A read dropped because the target was signing is asked again where nothing landed.
    @Test
    fun aReadThatAnswersWhileAFailingPickSignsStillReachesTheFace() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        val gate = CompletableDeferred<Unit>().also { stances.gate = it }
        stances.prepareOutcome = offline
        setAt(vm, StancePair(-0.25, -0.25))
        signals.announceSigned()
        settle()
        val during = slowRead()
        vm.observe(TARGET)
        settle()
        stances.net = StancePair(0.4, 0.4)
        during.stands(StancePair(0.4, 0.4))
        gate.complete(Unit)
        settle()

        assertThat(entry(vm).failed).isTrue()
        assertThat(entry(vm).standing).isEqualTo(StancePair(0.4, 0.4))
        assertThat(entry(vm).standingRead).isTrue()
    }

    // The same for a walk-back that did not go through (SeveranceConfirm.md:33 "nothing is walked back").
    @Test
    fun aReadThatAnswersWhileAFailingWalkBackSignsStillReachesTheFace() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        vm.onOpenSeverance(TARGET)
        settle()
        val batch = CompletableDeferred<Unit>().also { stances.severanceGate = it }
        stances.severanceOutcome = offline
        confirmWalkBack(vm)
        signals.announceSigned()
        settle()
        val during = slowRead()
        vm.observe(TARGET)
        settle()
        stances.net = StancePair(0.4, 0.4)
        during.stands(StancePair(0.4, 0.4))
        batch.complete(Unit)
        settle()

        assertThat(entry(vm).severance?.failed).isTrue()
        assertThat(entry(vm).standing).isEqualTo(StancePair(0.4, 0.4))
        assertThat(entry(vm).standingRead).isTrue()
    }

    // The server adds decimals: 0.10 + 0.20 - 0.30 is nothing there, and must be here.
    @Test
    fun aPickThatCancelsSumsAddedUpHereAsksFirst() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.1, 0.1))
        stances.standingFails = true
        setAt(vm, StancePair(0.2, 0.2))
        assertThat(entry(vm).standing).isEqualTo(StancePair(0.3, 0.3))

        openAndSetAt(vm, StancePair(-0.3, -0.3))

        asksFirst(vm, StancePair(-0.3, -0.3), listOf(StancePair(0.2, 0.2)))
    }

    // -- A taken walk-back leaves nothing (SeveranceConfirm.md:31 "the bundle goes to nothing") --

    /** `Walk it all back?` open on a pad whose standing, 0.80, was asked for and has not answered. */
    private fun walkBackOverAnUnreadStanding(): Pair<StanceViewModel, CompletableDeferred<Outcome<StanceStanding>>> {
        stances.net = StancePair(0.8, 0.8)
        stances.records = 1
        val first = slowRead()
        val vm = viewModel()
        vm.observe(TARGET)
        vm.onOpenPad(TARGET)
        vm.onOpenSeverance(TARGET)
        settle()
        assertThat(entry(vm).severance).isNotNull()
        assertThat(entry(vm).standing).isNull()
        return vm to first
    }

    private fun showsNothingStanding(vm: StanceViewModel) {
        val face = entry(vm).toControlState(coaching = false, inputMode = StanceInputMode.PAD)
        assertThat(face.standing).isEqualTo(StancePair.Origin.toPoint())
        assertThat(face.severed).isTrue()
        assertThat(entry(vm).standingRaw).isEqualTo(StancePair.Origin)
    }

    @Test
    fun aWalkBackWhoseStandingAnsweredWhileItSignedShowsNothingStanding() = runTest(dispatcher) {
        val (vm, first) = walkBackOverAnUnreadStanding()
        val batch = CompletableDeferred<Unit>().also { stances.severanceGate = it }
        val after = slowRead()
        confirmWalkBack(vm)
        first.stands(StancePair(0.8, 0.8))
        batch.complete(Unit)
        settle()
        assertThat(entry(vm).walkedBack).isEqualTo(1)
        showsNothingStanding(vm)

        after.fails()

        showsNothingStanding(vm)
        // The next press still reads first, and is checked against what that read says.
        stances.net = StancePair(0.3, 0.3)
        openAndSetAt(vm, StancePair(-0.3, -0.3))
        asksFirst(vm, StancePair(-0.3, -0.3))
    }

    @Test
    fun aStandingThatAnswersAfterTheWalkBackLandedLeavesNothingStanding() = runTest(dispatcher) {
        val (vm, first) = walkBackOverAnUnreadStanding()
        val after = slowRead()
        confirmWalkBack(vm)
        after.fails()
        first.stands(StancePair(0.8, 0.8))

        showsNothingStanding(vm)
        assertThat(entry(vm).standingRead).isFalse()
    }

    // -- The newest act's line stands, and is said once --

    @Test
    fun aPicksLateAnswerSaysNothingOverALaterWalkBack() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.8, 0.8))
        val first = slowRead()
        val second = slowRead()
        setAt(vm, StancePair(-0.1, -0.1))
        stances.net = StancePair(0.7, 0.7)
        stances.records = 2
        vm.onOpenPad(TARGET)
        vm.onOpenSeverance(TARGET)
        settle()
        confirmWalkBack(vm)
        assertThat(entry(vm).walkedBack).isEqualTo(2)

        first.stands(StancePair(0.7, 0.7))

        assertThat(entry(vm).walkedBack).isEqualTo(2)
        assertThat(entry(vm).confirmation).isNull()
        // Said and spent, it is not said again.
        vm.onConfirmationShown(TARGET)
        second.fails()
        assertThat(entry(vm).walkedBack).isNull()
        assertThat(entry(vm).confirmation).isNull()
        showsNothingStanding(vm)
    }

    @Test
    fun ofTwoPicksOnlyTheNewerSaysWhereTheReaderStands() = runTest(dispatcher) {
        val (vm, first, second) = twoPicksTaken()

        first.stands(StancePair(0.4, 0.4))
        assertThat(entry(vm).confirmation).isNull()
        second.stands(StancePair(0.3, 0.3))

        assertThat(entry(vm).confirmation).isEqualTo(StancePair(0.3, 0.3))
        assertThat(entry(vm).standing).isEqualTo(StancePair(0.3, 0.3))
    }

    // A snackbar still up keeps the next line waiting: the newer act's takes its place.
    @Test
    fun aLineNotYetSaidGivesWayToTheNewerActs() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        setAt(vm, StancePair(0.2, 0.2))
        assertThat(entry(vm).confirmation).isNotNull()

        vm.onOpenPad(TARGET)
        vm.onOpenSeverance(TARGET)
        settle()
        confirmWalkBack(vm)
        assertThat(entry(vm).walkedBack).isEqualTo(1)
        assertThat(entry(vm).confirmation).isNull()

        stances.net = StancePair(0.2, 0.2)
        openAndSetAt(vm, StancePair(0.2, 0.2))
        assertThat(entry(vm).walkedBack).isNull()
        assertThat(entry(vm).confirmation).isEqualTo(StancePair(0.2, 0.2))
    }

    // -- A kept vouch-back's landing line stands until its pad closes (PadFailed.md:37) --

    /** A vouch-back kept at [pick] over [net], pressed on its own pad, up to its dialog. */
    private suspend fun keptVouchBackAsked(net: StancePair, records: Int, pick: StancePair): StanceViewModel {
        stances.net = net
        stances.records = records
        kept.keep(TARGET, pick, KeptFamily.VOUCH_BACK, null)
        val vm = viewModel()
        vm.setFamily(TARGET, KeptFamily.VOUCH_BACK)
        vm.observe(TARGET)
        settle()
        vm.onOpenPad(TARGET)
        assertThat(entry(vm).pick).isEqualTo(pick)
        vm.onCommit(TARGET)
        settle()
        return vm
    }

    private fun landingLine(vm: StanceViewModel) =
        entry(vm).toControlState(coaching = false, inputMode = StanceInputMode.PAD).landing

    @Test
    fun aKeptVouchBackThatNetsToZeroKeepsItsLandingLineWhileItsLandingIsStored() = runTest(dispatcher) {
        val vm = keptVouchBackAsked(StancePair(0.5, 0.5), records = 1, pick = StancePair(-0.5, -0.5))
        val line = landingLine(vm)
        assertThat(line?.empty).isFalse()
        val stored = CompletableDeferred<Unit>().also { dropGate = it }

        confirmWalkBack(vm)
        assertThat(entry(vm).pad).isEqualTo(PadMode.STICKY)
        assertThat(landingLine(vm)).isEqualTo(line)
        stored.complete(Unit)
        settle()

        assertThat(stances.staged).containsExactly(StancePair(-0.5, -0.5))
        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)
        assertThat(kept.picks.value).isEmpty()
    }

    @Test
    fun aKeptEmptyVouchBackKeepsItsLandingLineWhileItsLandingIsStored() = runTest(dispatcher) {
        val vm = keptVouchBackAsked(StancePair.Origin, records = 0, pick = StancePair.Origin)
        val line = landingLine(vm)
        assertThat(line?.empty).isTrue()
        val stored = CompletableDeferred<Unit>().also { dropGate = it }

        vm.onConfirmEmptySign(TARGET)
        settle()
        assertThat(landingLine(vm)).isEqualTo(line)
        stored.complete(Unit)
        settle()

        assertThat(stances.staged).containsExactly(StancePair.Origin)
        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)
    }

    // A standing read meanwhile already counts the pick: the line does not add it again.
    @Test
    fun aReadWhileAKeptVouchBacksLandingIsStoredLeavesItsLandingLine() = runTest(dispatcher) {
        val vm = keptVouchBackAsked(StancePair(0.5, 0.5), records = 1, pick = StancePair(-0.5, -0.5))
        val line = landingLine(vm)
        val stored = CompletableDeferred<Unit>().also { dropGate = it }
        confirmWalkBack(vm)
        signals.announceSigned()
        settle()
        val read = slowRead()
        vm.observe(TARGET)
        settle()
        read.stands(StancePair.Origin)

        assertThat(landingLine(vm)).isEqualTo(line)
        stored.complete(Unit)
        settle()
    }

    // -- A pad opened over an act that signs shows that act's pick (PadFailed.md:21, :37) --

    @Test
    fun theAlternatesOpenedOverARunningPickShowItAndTheirRetrySignsIt() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.4, 0.4))
        val gate = CompletableDeferred<Unit>().also { stances.gate = it }
        stances.prepareOutcome = offline
        setAt(vm, StancePair(0.2, 0.3))
        vm.onDismissPad(TARGET)

        vm.onOpenAlternates(TARGET)
        assertThat(entry(vm).pick).isEqualTo(StancePair(0.2, 0.3))
        gate.complete(Unit)
        settle()
        assertThat(entry(vm).failed).isTrue()
        assertThat(entry(vm).pick).isEqualTo(StancePair(0.2, 0.3))
        stances.prepareOutcome = null
        vm.onCommit(TARGET)
        settle()

        assertThat(stances.staged).containsExactly(StancePair(0.2, 0.3), StancePair(0.2, 0.3))
    }

    @Test
    fun aPadOpenedOverAWorkingDialogShowsTheDialogsPick() = runTest(dispatcher) {
        val (vm, gate) = dialogSigning(StancePair(-0.8, -0.8))
        vm.onDismissPad(TARGET)

        vm.onOpenPad(TARGET)

        assertThat(entry(vm).pick).isEqualTo(StancePair(-0.8, -0.8))
        gate.complete(Unit)
        settle()
    }

    // -- The orderings around a read that answers late --

    @Test
    fun aLateReadsAnswerIsWhereTheLineSaysTheReaderStands() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        val after = slowRead()
        setAt(vm, StancePair(-0.1, -0.1))
        assertThat(entry(vm).standing).isEqualTo(StancePair(0.4, 0.4))
        assertThat(entry(vm).confirmation).isNull()

        after.stands(StancePair(0.35, 0.35))

        assertThat(entry(vm).confirmation).isEqualTo(StancePair(0.35, 0.35))
        assertThat(entry(vm).standing).isEqualTo(StancePair(0.35, 0.35))
    }

    // A later act that only signs has not moved anything yet: the taken one still says its line.
    @Test
    fun aLateReadBesideALaterSigningStillSaysTheTakenPicksLine() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        val first = slowRead()
        setAt(vm, StancePair(-0.1, -0.1))
        val gate = CompletableDeferred<Unit>().also { stances.gate = it }
        openAndSetAt(vm, StancePair(-0.2, -0.2))

        first.stands(StancePair(0.4, 0.4))
        assertThat(entry(vm).confirmation).isEqualTo(StancePair(0.4, 0.4))
        assertThat(entry(vm).busy).isTrue()
        stances.net = StancePair(0.2, 0.2)
        gate.complete(Unit)
        settle()

        assertThat(entry(vm).confirmation).isEqualTo(StancePair(0.2, 0.2))
        assertThat(entry(vm).standing).isEqualTo(StancePair(0.2, 0.2))
    }

    @Test
    fun theReadAFailedSigningAskedForIsAskedAgainWhenTheRetryOvertakesIt() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        stances.prepareOutcome = offline
        val gate = CompletableDeferred<Unit>().also { stances.gate = it }
        setAt(vm, StancePair(-0.25, -0.25))
        signals.announceSigned()
        settle()
        val during = slowRead()
        vm.observe(TARGET)
        settle()
        val own = slowRead()
        during.stands(StancePair(0.4, 0.4))
        gate.complete(Unit)
        settle()
        assertThat(entry(vm).failed).isTrue()

        // This press reads the standing first; its own signing then waits.
        val pressed = slowRead()
        val retry = CompletableDeferred<Unit>().also { stances.gate = it }
        vm.onCommit(TARGET)
        settle()
        pressed.stands(StancePair(0.5, 0.5))
        assertThat(entry(vm).busy).isTrue()
        own.stands(StancePair(0.4, 0.4))
        assertThat(entry(vm).standing).isEqualTo(StancePair(0.5, 0.5))
        stances.net = StancePair(0.4, 0.4)
        retry.complete(Unit)
        settle()

        assertThat(entry(vm).failed).isTrue()
        assertThat(entry(vm).pick).isEqualTo(StancePair(-0.25, -0.25))
        assertThat(entry(vm).standing).isEqualTo(StancePair(0.4, 0.4))
    }

    // auth.md "Multi-account device custody": the press is the account's that pressed, every round of it.
    @Test
    fun anAccountChangeWhileTheStandingIsReadAgainSignsAndAsksNothing() = runTest(dispatcher) {
        val session = signedInSession()
        val vm = standingUnread(StancePair(0.5, 0.5), session)
        val behind = slowRead()
        val current = slowRead()
        vm.onOpenPad(TARGET)
        setAt(vm, StancePair(-0.25, -0.25))
        signals.announceSigned()
        settle()
        behind.stands(StancePair(0.5, 0.5))
        assertThat(entry(vm).busy).isTrue()

        val own = session.tokens.value
        session.tokens.value = signedInSession("acct-other").tokens.value
        current.stands(StancePair(0.25, 0.25))
        assertThat(stances.staged).isEmpty()
        assertThat(entry(vm).busy).isFalse()
        assertThat(entry(vm).failed).isFalse()
        assertThat(entry(vm).severance).isNull()

        session.tokens.value = own
        stances.net = StancePair(0.25, 0.25)
        vm.onCommit(TARGET)
        settle()
        asksFirst(vm, StancePair(-0.25, -0.25))
    }

    // An older act's line that no snackbar has said yet is not said over a newer pick either.
    @Test
    fun aPicksLineNotYetSaidIsNeverSaidOnceANewerPickIsTaken() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        setAt(vm, StancePair(0.2, 0.2))
        assertThat(entry(vm).confirmation).isNotNull()
        val after = slowRead()

        openAndSetAt(vm, StancePair(-0.1, -0.1))
        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)
        assertThat(entry(vm).confirmation).isNull()
        after.stands(StancePair(0.4, 0.4))

        assertThat(entry(vm).confirmation).isEqualTo(StancePair(0.4, 0.4))
    }

    @Test
    fun aWalkBacksLineNotYetSaidIsNeverSaidOnceANewerPickIsTaken() = runTest(dispatcher) {
        val vm = padOver(StancePair(0.5, 0.5))
        vm.onOpenSeverance(TARGET)
        settle()
        confirmWalkBack(vm)
        assertThat(entry(vm).walkedBack).isEqualTo(1)
        val after = slowRead()

        openAndSetAt(vm, StancePair(0.2, 0.2))
        assertThat(entry(vm).pad).isEqualTo(PadMode.CLOSED)
        assertThat(entry(vm).walkedBack).isNull()
        after.stands(StancePair(0.2, 0.2))

        assertThat(entry(vm).walkedBack).isNull()
        assertThat(entry(vm).confirmation).isEqualTo(StancePair(0.2, 0.2))
    }
}
