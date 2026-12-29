package com.cogra.feature.settings

import com.cogra.domain.identity.ExportActorKey
import com.cogra.domain.identity.SecretKind
import com.cogra.domain.store.ActorSeedState
import com.cogra.domain.store.IdentityStore
import com.cogra.domain.testing.FakeIdentityStore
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
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class KeyExportViewModelTest {

    private val dispatcher = StandardTestDispatcher()

    @Before
    fun setUp() = Dispatchers.setMain(dispatcher)

    @After
    fun tearDown() = Dispatchers.resetMain()

    private fun idle() = dispatcher.scheduler.advanceUntilIdle()

    @Test
    fun nothingIsHeldBeforeTheReveal() = runTest(dispatcher) {
        val vm = KeyStepDevice().holder
        idle()

        assertThat(vm.state.value.secrets.isEmpty()).isTrue()
        assertThat(vm.state.value.revealed).isFalse()
    }

    @Test
    fun theRevealCarriesTheActorKey() = runTest(dispatcher) {
        val vm = KeyStepDevice().holder

        vm.onReveal()
        idle()

        assertThat(vm.state.value.secrets.map { it.kind }).containsExactly(SecretKind.ACTOR_KEY)
        assertThat(vm.state.value.revealed).isTrue()
    }

    @Test
    fun aDeviceWithoutTheKeyRevealsAnEmptyList() = runTest(dispatcher) {
        val vm = KeyStepDevice(holdsKey = false).holder

        vm.onReveal()
        idle()

        assertThat(vm.state.value.secrets.isEmpty()).isTrue()
        // Revealed-and-empty is what tells "no key here" from "not yet".
        assertThat(vm.state.value.revealed).isTrue()
    }

    // ------------------------------------------------------- the key step

    @Test
    fun anOpenedStepAsksOnlyWhereThisDeviceHoldsTheKey() = runTest(dispatcher) {
        val with = KeyStepDevice().holder
        val without = KeyStepDevice(holdsKey = false).holder
        assertThat(with.state.value.stand).isEqualTo(KeyStepStand.NONE)

        with.onStepOpened()
        without.onStepOpened()
        idle()

        assertThat(with.state.value.stand).isEqualTo(KeyStepStand.ASKING)
        assertThat(with.state.value.secrets.isEmpty()).isTrue()
        assertThat(without.state.value.stand).isEqualTo(KeyStepStand.NONE)
        // A read that found no key says so; a kept one is not absent.
        assertThat(without.state.value.absent).isTrue()
        assertThat(with.state.value.absent).isFalse()
    }

    @Test
    fun aRefusedUnlockHoldsNoKeyAndALaterOneShowsIt() = runTest(dispatcher) {
        val vm = KeyStepDevice().holder
        vm.onStepOpened()
        idle()

        vm.onUnlockRefused()
        assertThat(vm.state.value.stand).isEqualTo(KeyStepStand.REFUSED)
        assertThat(vm.state.value.secrets.isEmpty()).isTrue()

        vm.onReveal()
        idle()
        assertThat(vm.state.value.stand).isEqualTo(KeyStepStand.SHOWN)
    }

    @Test
    fun theClosedStepLeavesNothingAndOpensSealedAgain() = runTest(dispatcher) {
        val vm = KeyStepDevice().holder
        vm.onStepOpened()
        idle()
        vm.onReveal()
        idle()

        vm.onStepClosed()
        assertThat(vm.state.value == KeyExportUiState()).isTrue()

        vm.onStepOpened()
        idle()
        assertThat(vm.state.value.stand).isEqualTo(KeyStepStand.ASKING)
    }

    @Test
    fun aRevealStillReadingWhenTheStepClosesNeverLands() = runTest(dispatcher) {
        val device = KeyStepDevice()
        val answer = CompletableDeferred<ByteArray?>()
        val slow = slowStore { answer.await() }
        val vm = KeyExportViewModel(ExportActorKey(slow), slow, device.tokens)
        idle()

        vm.onReveal()
        idle()
        vm.onStepClosed()
        answer.complete(device.identity.seed)
        idle()

        assertThat(vm.state.value == KeyExportUiState()).isTrue()
    }

    @Test
    fun anotherAccountDropsTheKeyAndAsksForItsOwn() = runTest(dispatcher) {
        val device = KeyStepDevice()
        device.holder.onStepOpened()
        idle()
        device.holder.onReveal()
        idle()
        assertThat(device.holder.state.value.stand).isEqualTo(KeyStepStand.SHOWN)

        device.tokens.save(KeyStepDevice.session("u2"))
        idle()

        assertThat(device.holder.state.value.secrets.isEmpty()).isTrue()
        assertThat(device.holder.state.value.stand).isEqualTo(KeyStepStand.ASKING)
    }

    @Test
    fun theSessionsEndDropsAKeyShownOnItsOwnPage() = runTest(dispatcher) {
        val device = KeyStepDevice()
        idle()
        device.holder.onReveal()
        idle()

        device.tokens.clear()
        idle()

        assertThat(device.holder.state.value == KeyExportUiState()).isTrue()
    }

    @Test
    fun aRotatedTokenOfTheSameAccountKeepsTheStep() = runTest(dispatcher) {
        val device = KeyStepDevice()
        device.holder.onStepOpened()
        idle()
        device.holder.onReveal()
        idle()

        device.tokens.save(KeyStepDevice.session("u1").copy(accessToken = "rotated"))
        idle()

        assertThat(device.holder.state.value.stand).isEqualTo(KeyStepStand.SHOWN)
    }

    @Test
    fun aStoreThatCannotAnswerDrawsNoStep() = runTest(dispatcher) {
        val broken = slowStore { throw IOException("disk") }
        val vm = KeyExportViewModel(ExportActorKey(broken), broken, KeyStepDevice().tokens)

        vm.onStepOpened()
        idle()

        assertThat(vm.state.value.stand).isEqualTo(KeyStepStand.NONE)
        // No answer is no finding: nothing may say the key is gone.
        assertThat(vm.state.value.absent).isFalse()
    }

    @Test
    fun aRevealThatCannotReadLeavesTheButton() = runTest(dispatcher) {
        val device = KeyStepDevice()
        var fails = false
        val store = slowStore { if (fails) throw IOException("disk") else device.identity.seed }
        val vm = KeyExportViewModel(ExportActorKey(store), store, device.tokens)
        vm.onStepOpened()
        idle()

        fails = true
        vm.onReveal()
        idle()

        assertThat(vm.state.value.stand).isEqualTo(KeyStepStand.REFUSED)
    }

    /** M12: held before the unlock, not given after it. Never held is another case, and draws no step. */
    @Test
    fun aKeptKeyThatIsNotGivenIsToldApartFromNoKey() = runTest(dispatcher) {
        val device = KeyStepDevice()
        device.holder.onStepOpened()
        idle()

        device.reading = { null }
        device.holder.onReveal()
        idle()

        assertThat(device.holder.state.value.stand).isEqualTo(KeyStepStand.NOT_GIVEN)
        assertThat(device.holder.state.value.secrets.isEmpty()).isTrue()
    }

    /** M12: the key is stored and will not open, so there is nothing to ask the unlock for. */
    @Test
    fun aStoredKeyThatWillNotOpenIsNotGivenFromTheFirst() = runTest(dispatcher) {
        val device = KeyStepDevice()
        device.reading = { null }
        val stands = mutableListOf<KeyStepStand>()
        // Unconfined, so no state in between is missed: ASKING would raise the unlock.
        val watch = launch(UnconfinedTestDispatcher(testScheduler)) {
            device.holder.state.collect { stands += it.stand }
        }

        device.holder.onStepOpened()
        idle()
        watch.cancel()

        assertThat(stands).containsExactly(KeyStepStand.NONE, KeyStepStand.NOT_GIVEN).inOrder()
        assertThat(device.holder.state.value.secrets.isEmpty()).isTrue()
    }

    // -------------------------------------------------------- Your key's page

    /** The page tells the two apart as the step does: the line for one, the notice for the other. */
    @Test
    fun aPageWhoseKeyWillNotOpenSaysTheStepsLine() = runTest(dispatcher) {
        listOf(true, false).forEach { unlocked ->
            val device = KeyStepDevice()
            device.reading = { null }
            device.holder.onPageOpened(unlocked)
            idle()
            assertThat(device.holder.state.value.stand).isEqualTo(KeyStepStand.NOT_GIVEN)
        }
    }

    /** YourKeyAbsent.md: "the key is restored from here", and it is shown behind an unlock alone. */
    @Test
    fun aPageOpenedAgainAfterARestoreAsksForTheUnlock() = runTest(dispatcher) {
        val device = KeyStepDevice(holdsKey = false)
        device.holder.onPageOpened(unlocked = false)
        idle()

        device.holder.onPageOpened(unlocked = false)
        assertThat(device.holder.state.value.revealed).isTrue()
        idle()
        assertThat(device.holder.state.value.revealed).isTrue()

        device.identity.seed = ByteArray(32)
        device.holder.onPageOpened(unlocked = false)
        idle()
        assertThat(device.holder.state.value.stand).isEqualTo(KeyStepStand.REFUSED)
        assertThat(device.holder.state.value.secrets.isEmpty()).isTrue()
    }

    @Test
    fun aPageOpenedBehindAnUnlockShowsTheKey() = runTest(dispatcher) {
        val vm = KeyStepDevice().holder
        vm.onPageOpened(unlocked = true)
        idle()
        assertThat(vm.state.value.stand).isEqualTo(KeyStepStand.SHOWN)
    }

    @Test
    fun aPageOpenedWithoutAnUnlockAsksForOne() = runTest(dispatcher) {
        val vm = KeyStepDevice().holder
        vm.onPageOpened(unlocked = false)
        idle()
        assertThat(vm.state.value.stand).isEqualTo(KeyStepStand.REFUSED)
        assertThat(vm.state.value.secrets.isEmpty()).isTrue()
    }

    @Test
    fun aPageOpenedWithNoKeyHereSaysSoAndAsksNothing() = runTest(dispatcher) {
        val vm = KeyStepDevice(holdsKey = false).holder
        vm.onPageOpened(unlocked = false)
        idle()
        assertThat(vm.state.value.revealed).isTrue()
        assertThat(vm.state.value.stand).isEqualTo(KeyStepStand.NONE)
    }

    @Test
    fun aPageWhoseStoreCannotAnswerNeverSaysTheKeyIsGone() = runTest(dispatcher) {
        listOf(true, false).forEach { unlocked ->
            val device = KeyStepDevice()
            device.reading = { throw IOException("disk") }
            device.holder.onPageOpened(unlocked)
            idle()
            assertThat(device.holder.state.value.stand).isEqualTo(KeyStepStand.REFUSED)
            assertThat(device.holder.state.value.revealed).isFalse()
        }
    }

    /** A rotation opens the page again with its unlock spent: what stands stays. */
    @Test
    fun aPageOpenedAgainKeepsWhatStands() = runTest(dispatcher) {
        val vm = KeyStepDevice().holder
        vm.onPageOpened(unlocked = true)
        vm.onPageOpened(unlocked = false)
        idle()
        vm.onPageOpened(unlocked = false)
        idle()
        assertThat(vm.state.value.stand).isEqualTo(KeyStepStand.SHOWN)
    }

    @Test
    fun aPrintedStateNamesNoKey() = runTest(dispatcher) {
        val vm = KeyStepDevice().holder
        vm.onReveal()
        idle()

        val printed = vm.state.value.toString()
        val secret = vm.state.value.secrets.single()
        assertThat(printed.contains(secret.hex)).isFalse()
        assertThat(printed.contains(secret.pem.lines()[1])).isFalse()
    }

    private fun slowStore(seed: suspend () -> ByteArray?): IdentityStore =
        object : IdentityStore by FakeIdentityStore() {
            override suspend fun actorSeed(): ByteArray? = seed()

            override suspend fun actorSeedState(): ActorSeedState =
                if (seed() != null) ActorSeedState.PRESENT else ActorSeedState.ABSENT
        }
}
