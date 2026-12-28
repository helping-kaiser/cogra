// Invites' four presses answered by a refusal or a server fault
// (NetworkError.md:5): the approval pad, the close dialog, the create sheet
// and a link's Revoke each say `didn't go through`, never `didn't send`.

package com.cogra.feature.invites

import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.ServerFaultException
import com.cogra.domain.UserError
import com.cogra.domain.UserProfile
import com.cogra.domain.invites.ApplicationInfo
import com.cogra.domain.invites.InviteLinkInfo
import com.cogra.domain.invites.QueueLink
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.stance.StancePair
import com.cogra.domain.stance.StanceSignals
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.InMemoryKeptPickStore
import com.cogra.domain.testing.ScriptedInvitesRepository
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.ThrowingAccountRepository
import com.cogra.domain.testing.testGraphId
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.advanceUntilIdle
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.time.Duration
import java.time.Instant

@OptIn(ExperimentalCoroutinesApi::class)
class AnsweredFaultInvitesTest {

    private val dispatcher = StandardTestDispatcher()
    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply {
        seed = actor.seed()
        stancePadTaught = true
    }
    private val writes = SealingWriteRepository(actor)
    private val invites = ScriptedInvitesRepository(writes)
    private val account = object : ThrowingAccountRepository() {
        override suspend fun me(): Outcome<UserProfile?> =
            Outcome.Success(UserProfile("u", "jakob", null, AccountState.MEMBER, true, null))
    }

    private val offline = Outcome.Failed(IOException("offline"))
    private val fault = Outcome.Failed(ServerFaultException(listOf("boom")))
    private fun refused(code: ErrorCode) = Outcome.Refused(listOf(UserError(code, "no")))

    /** Every answer the rules read as an answered refusal of the whole act. */
    private val answered = listOf(
        fault,
        refused(ErrorCode.INTERNAL),
        refused(ErrorCode.FORBIDDEN),
        refused(ErrorCode.SIGNATURE_INVALID),
        refused(ErrorCode.BAD_INPUT),
    )

    @Before
    fun setUp() = Dispatchers.setMain(dispatcher)

    @After
    fun tearDown() = Dispatchers.resetMain()

    private fun viewModel() = InvitesViewModel(
        invites,
        account,
        WriteSigner(writes, identity),
        identity,
        StanceSignals(),
        "https://cogra.example",
        InMemoryKeptPickStore(),
    ).also { it.now = { NOW } }

    private fun waiting(id: String) = ApplicationInfo(
        id = id,
        handle = id,
        emailVerified = true,
        keyAttached = true,
        createdAt = Instant.ofEpochSecond(1),
        graphId = testGraphId(id),
        inviteLink = QueueLink("c47b19e0", singleUse = false),
    )

    private val live = InviteLinkInfo("one", true, Instant.EPOCH, NOW.plus(Duration.ofDays(7)), null, true)

    private suspend fun approve(pick: StancePair, answer: Outcome<Nothing>): ApprovalPadState {
        invites.queue.clear()
        invites.queue += waiting("rafa")
        invites.approveAnswers += answer
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onOpenRow(vm.state.value.layout.rows.single())
        dispatcher.scheduler.advanceUntilIdle()
        val pad = checkNotNull(vm.approvalPad())
        pad.pick(pick)
        pad.commit()
        dispatcher.scheduler.advanceUntilIdle()
        return checkNotNull(vm.padState.value)
    }

    // ApprovePad.md:63.
    @Test
    fun anApprovalTheServerAnsweredKeepsThePadWithTheRefusalsLine() = runTest(dispatcher) {
        for (answer in answered) {
            val pad = approve(StancePair(0.3, 0.3), answer)
            assertThat(pad.failed).isTrue()
            assertThat(pad.refused).isTrue()
            assertThat(pad.pick).isEqualTo(StancePair(0.3, 0.3))
        }
    }

    // ApprovePad.md:61.
    @Test
    fun anApprovalWithNoAnswerIsNotARefusal() = runTest(dispatcher) {
        val pad = approve(StancePair(0.3, 0.3), offline)
        assertThat(pad.failed).isTrue()
        assertThat(pad.refused).isFalse()
    }

    // RejectConfirm.md:25, RejectAllConfirm.md:33.
    @Test
    fun aClosingTheServerAnsweredKeepsTheDialogWithTheRefusalsLine() = runTest(dispatcher) {
        for (answer in answered) {
            invites.queue.clear()
            invites.queue += listOf(waiting("imke"), waiting("vora"))
            invites.rejectAnswers += answer
            invites.sweepAnswers += answer
            val vm = viewModel()
            advanceUntilIdle()
            vm.onCloseRow(vm.state.value.layout.rows.first())
            vm.onConfirmClose()
            advanceUntilIdle()
            assertThat(vm.state.value.closing?.failed).isTrue()
            assertThat(vm.state.value.closing?.refused).isTrue()
            vm.onKeep()
            vm.onCloseAll(vm.state.value.layout.groups.single())
            vm.onConfirmClose()
            advanceUntilIdle()
            assertThat(vm.state.value.closing?.failed).isTrue()
            assertThat(vm.state.value.closing?.refused).isTrue()
            assertThat(vm.state.value.layout.rows).hasSize(2)
        }
    }

    // InviteNew.md:25, then :23: the next press's own answer words the line.
    @Test
    fun aCreateTheServerAnsweredKeepsTheSheetWithTheRefusalsLine() = runTest(dispatcher) {
        val vm = viewModel()
        advanceUntilIdle()
        vm.onOpenSheet()
        vm.onSingleUseChange(false)
        for (answer in answered) {
            invites.createAnswers += answer
            vm.onCreate()
            advanceUntilIdle()
            val sheet = checkNotNull(vm.state.value.sheet)
            assertThat(sheet.failed).isTrue()
            assertThat(sheet.refused).isTrue()
            assertThat(sheet.singleUse).isFalse()
        }
        invites.createAnswers += offline
        vm.onCreate()
        advanceUntilIdle()
        assertThat(vm.state.value.sheet?.failed).isTrue()
        assertThat(vm.state.value.sheet?.refused).isFalse()
    }

    // Invites.md:109: whether no answer came or a refusal, the line is that link's own.
    @Test
    fun aRevokeThatDidNotGoThroughNamesItsLinkWhateverAnswered() = runTest(dispatcher) {
        for (answer in answered + offline) {
            invites.links.clear()
            invites.links += live
            invites.revokeAnswers += answer
            val vm = viewModel()
            advanceUntilIdle()
            vm.onRevoke(vm.state.value.links.single())
            advanceUntilIdle()
            assertThat(vm.state.value.revokeFailed("one")).isTrue()
            assertThat(vm.state.value.snack).isNull()
        }
    }

    // Invites.md:111: the line stands while the retry is out and leaves once it answers.
    @Test
    fun theRevokesLineLeavesOnceTheRetryAnswers() = runTest(dispatcher) {
        invites.links += live
        invites.revokeAnswers += offline
        val vm = viewModel()
        advanceUntilIdle()
        vm.onRevoke(vm.state.value.links.single())
        advanceUntilIdle()
        vm.onRevoke(vm.state.value.links.single())
        assertThat(vm.state.value.revoking).isEqualTo("one")
        assertThat(vm.state.value.revokeFailed("one")).isTrue()
        advanceUntilIdle()
        assertThat(vm.state.value.revokeFailed("one")).isFalse()
        assertThat(vm.state.value.snack).isEqualTo(InvitesSnack.Revoked)
    }

    // Invites.md:109, :111: each line stands on its own link's card until that link's revoke is answered.
    @Test
    fun twoFailedRevokesEachKeepTheirOwnLine() = runTest(dispatcher) {
        invites.links += listOf(live, live.copy(id = "two"))
        invites.revokeAnswers += offline
        invites.revokeAnswers += offline
        val vm = viewModel()
        advanceUntilIdle()
        val (one, two) = vm.state.value.links
        vm.onRevoke(one)
        advanceUntilIdle()
        vm.onRevoke(two)
        advanceUntilIdle()
        assertThat(vm.state.value.revokeFailed(one.id)).isTrue()
        assertThat(vm.state.value.revokeFailed(two.id)).isTrue()
        vm.onRevoke(two)
        advanceUntilIdle()
        assertThat(vm.state.value.revokeFailed(one.id)).isTrue()
        assertThat(vm.state.value.revokeFailed(two.id)).isFalse()
    }

    private companion object {
        val NOW: Instant = Instant.parse("2026-09-15T10:00:00Z")
    }
}
