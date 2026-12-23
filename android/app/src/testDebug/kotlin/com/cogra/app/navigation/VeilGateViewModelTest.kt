// `Always show` writes the account's switch and turns it on only once the
// write went through (ShowSensitiveConfirm.md:17-21).

package com.cogra.app.navigation

import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.settings.SensitiveContentChoice
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ThrowingSettingsRepository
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
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class VeilGateViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val tokens = FakeTokenStore()
    private val sensitive = SensitiveContentChoice()

    /** The writes, each held until the test answers it. */
    private val writes = mutableListOf<CompletableDeferred<Outcome<Int?>>>()
    private val settings = object : ThrowingSettingsRepository() {
        override suspend fun setAlwaysUnveil(on: Boolean): Outcome<Int?> {
            assertThat(on).isTrue()
            return CompletableDeferred<Outcome<Int?>>().also { writes += it }.await()
        }
    }

    @Before
    fun setUp() = Dispatchers.setMain(dispatcher)

    @After
    fun tearDown() = Dispatchers.resetMain()

    private fun idle() = dispatcher.scheduler.advanceUntilIdle()

    private suspend fun signedIn(): VeilGateViewModel {
        tokens.save(AuthTokens("a", "r", "u1"))
        return VeilGateViewModel(tokens, settings, sensitive).also { idle() }
    }

    @Test
    fun `the_switch_turns_on_only_once_the_write_went_through`() = runTest(dispatcher) {
        val vm = signedIn()
        vm.onAlwaysShow()
        idle()
        assertThat(sensitive.alwaysUnveil.value).isFalse()

        writes.single().complete(Outcome.Success(0))
        idle()
        assertThat(sensitive.alwaysUnveil.value).isTrue()
        assertThat(vm.failure.value).isNull()
    }

    /** "no answer or an answered refusal alike". */
    @Test
    fun `a_failure_and_a_refusal_leave_the_switch_off_and_say_so`() = runTest(dispatcher) {
        val vm = signedIn()
        val answers = listOf(Outcome.Failed(IOException("offline")), Outcome.Refused(emptyList()))
        val said = answers.map { answer ->
            vm.onAlwaysShow()
            idle()
            writes.last().complete(answer)
            idle()
            assertThat(sensitive.alwaysUnveil.value).isFalse()
            vm.failure.value
        }
        // Each failure is its own, so a retry that fails is said again.
        assertThat(said).doesNotContain(null)
        assertThat(said).containsNoDuplicates()
    }

    @Test
    fun `one_write_at_a_time`() = runTest(dispatcher) {
        val vm = signedIn()
        vm.onAlwaysShow()
        idle()
        vm.onAlwaysShow()
        idle()
        assertThat(writes).hasSize(1)
    }

    @Test
    fun `an_answer_for_the_last_account_is_nothing_to_the_next`() = runTest(dispatcher) {
        val vm = signedIn()
        vm.onAlwaysShow()
        idle()
        tokens.save(AuthTokens("b", "r", "u2"))
        writes.single().complete(Outcome.Success(0))
        idle()
        assertThat(sensitive.alwaysUnveil.value).isFalse()
        assertThat(vm.failure.value).isNull()
    }

    @Test
    fun `a_failure_goes_with_its_account_and_with_the_switch_turned_on_elsewhere`() = runTest(dispatcher) {
        val vm = signedIn()
        vm.onAlwaysShow()
        idle()
        writes.last().complete(Outcome.Failed(IOException("offline")))
        idle()
        tokens.clear()
        idle()
        assertThat(vm.failure.value).isNull()

        tokens.save(AuthTokens("a", "r", "u1"))
        idle()
        vm.onAlwaysShow()
        idle()
        writes.last().complete(Outcome.Failed(IOException("offline")))
        idle()
        assertThat(vm.failure.value).isNotNull()
        sensitive.record(0)
        idle()
        assertThat(vm.failure.value).isNull()
    }

    /** The shell's gate itself: nobody is answered while the session resolves. */
    @Test
    fun `the_window_answers_each_reader_and_a_resolving_session_with_nothing`() {
        var joins = 0
        var lifted = 0
        val windows = listOf(null, false, true).map { signedIn -> VeilWindow(signedIn) { joins++ } }
        val (resolving, guest, member) = windows

        resolving.ask({ lifted++ }, {})
        assertThat(resolving.asked).isNull()
        assertThat(joins).isEqualTo(0)

        guest.ask({ lifted++ }, {})
        assertThat(guest.asked).isNull()
        assertThat(joins).isEqualTo(1)

        member.ask({ lifted++ }, {})
        assertThat(member.asked).isNotNull()
        assertThat(joins).isEqualTo(1)
        assertThat(lifted).isEqualTo(0)
    }
}
