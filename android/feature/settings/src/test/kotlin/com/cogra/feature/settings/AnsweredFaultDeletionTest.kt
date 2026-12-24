// The account deletion's presses answered by a server fault (NetworkError.md:5):
// `That didn't go through. Try again.` above the commit, never the no-answer
// line. A read's refusal keeps its own words; these are the presses alone.

package com.cogra.feature.settings

import com.cogra.domain.AccountDeletionPath
import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.ServerFaultException
import com.cogra.domain.deletion.AccountDeletion
import com.cogra.domain.deletion.AccountDeletionState
import com.cogra.domain.deletion.DeletionStanding
import com.cogra.domain.identity.DeleteApplicantAccount
import com.cogra.domain.identity.EndLocalSession
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ScriptedAccountDeletionRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class AnsweredFaultDeletionTest {

    private val dispatcher = StandardTestDispatcher()
    private val deletions = ScriptedAccountDeletionRepository()
    private val standing = AccountDeletionState(deletions)
    private val tokens = FakeTokenStore()
    private val custody = FakeLockCustodyStore()
    private val settings = ScriptedSettings()
    private val grace = AccountDeletion(NOW.plusSeconds(7 * 86_400), includesContent = false)
    private val fault = Outcome.Failed(ServerFaultException(listOf("boom")))

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    private fun idle() = dispatcher.scheduler.advanceUntilIdle()

    private fun path(path: AccountDeletionPath, deletion: AccountDeletion? = null) {
        deletions.standing = Outcome.Success(DeletionStanding(path, deletion))
    }

    private fun request(): DeleteAccountViewModel {
        val applicant = DeleteApplicantAccount(
            deletions,
            standing,
            custody,
            tokens,
            EndLocalSession(custody, tokens),
            CoroutineScope(dispatcher),
        )
        return DeleteAccountViewModel(deletions, standing, applicant, FakeIdentityStore(), settings).also { idle() }
    }

    // DeleteAccount.md:23.
    @Test
    fun `send_answered_by_a_fault_did_not_go_through`() = runTest(dispatcher) {
        path(AccountDeletionPath.BY_LINK)
        deletions.request = fault
        val vm = request()
        vm.onToggleSweep()
        vm.onSend()
        idle()
        assertThat(vm.state.value.fault).isEqualTo(R.string.settings_not_through)
        assertThat(vm.state.value.includeContent).isTrue()
    }

    // DeleteAccount.md:41.
    @Test
    fun `the_applicants_delete_answered_by_a_fault_did_not_go_through`() = runTest(dispatcher) {
        tokens.save(AuthTokens("a", "r", "u1"))
        path(AccountDeletionPath.IMMEDIATE)
        deletions.deleteApplicant = fault
        val vm = request()
        vm.onDeleteNow()
        idle()
        assertThat(vm.state.value.fault).isEqualTo(R.string.settings_not_through)
        assertThat(tokens.current()).isNotNull()
    }

    // DeleteAccountMail.md:17.
    @Test
    fun `the_mail_screens_resend_answered_by_a_fault_did_not_go_through`() = runTest(dispatcher) {
        deletions.request = fault
        val vm = DeleteAccountMailViewModel(deletions, settings)
        vm.onResend(includeContent = false)
        idle()
        assertThat(vm.state.value.fault).isEqualTo(R.string.settings_not_through)
    }

    // DeleteAccountPending.md:15 names offline alone; NetworkError.md:5 words the answered fault.
    @Test
    fun `cancel_answered_by_a_fault_did_not_go_through_and_the_deletion_stands`() = runTest(dispatcher) {
        path(AccountDeletionPath.BY_LINK, grace)
        deletions.cancel = fault
        val vm = DeleteAccountPendingViewModel(standing).also { it.clock = { NOW } }
        vm.refresh()
        idle()
        vm.onCancel()
        idle()
        assertThat(vm.state.value.fault).isEqualTo(R.string.settings_not_through)
        assertThat(standing.standing.value?.deletion).isEqualTo(grace)
    }

    // DeleteAccountConfirmed.md:43.
    @Test
    fun `add_it_to_the_deletion_answered_by_a_fault_did_not_go_through`() = runTest(dispatcher) {
        deletions.confirm = Outcome.Success(grace)
        val vm = DeleteAccountConfirmedViewModel(deletions, standing).also { it.clock = { NOW } }
        vm.start("t", signedIn = false)
        idle()
        deletions.confirm = fault
        vm.onToggleSweep()
        vm.onAdd()
        idle()
        assertThat(vm.state.value.fault).isEqualTo(R.string.settings_not_through)
        assertThat(vm.state.value.sweepTicked).isTrue()
    }
}
