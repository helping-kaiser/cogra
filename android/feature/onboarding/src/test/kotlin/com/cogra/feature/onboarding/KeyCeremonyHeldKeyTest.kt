package com.cogra.feature.onboarding

import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.ApplicationStatus
import com.cogra.domain.ApplicationView
import com.cogra.domain.Outcome
import com.cogra.domain.identity.KeyCeremony
import com.cogra.domain.signing.RegistrationFlow
import com.cogra.domain.signing.RegistrationSigner
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ThrowingWriteRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.io.IOException
import java.time.Instant
import java.util.Base64

/**
 * The first keep over a held key reads that key's standing first
 * (A-CEREMONY-NEVER-KEEPS-OVER-UNREAD-KEY): the roads by which the ceremony
 * could reach a slot whose key's attach may have landed.
 */
@OptIn(ExperimentalCoroutinesApi::class)
class KeyCeremonyHeldKeyTest {

    private val dispatcher = StandardTestDispatcher()
    private val onboarding = ScriptedOnboarding()
    private val identity = FakeIdentityStore()
    private val account = UploadingAccount()
    private val ceremony = KeyCeremony(identity, onboarding, account)

    /** See HomeViewModelTest: backgroundScope parks post-idle launches. */
    private val loopScope = CoroutineScope(dispatcher + SupervisorJob())

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    @After
    fun tearDown() {
        loopScope.cancel()
        Dispatchers.resetMain()
    }

    private fun flow(): RegistrationFlow = RegistrationFlow(
        RegistrationSigner(onboarding, WriteSigner(ThrowingWriteRepository(), identity), identity, ceremony),
        loopScope,
        FakeTokenStore(),
    )

    /** Every standing a finishing test ends on is terminal (MEMBER), so the poll the finish pokes stops. */
    private fun standing(approved: Boolean, attached: String?, state: AccountState = AccountState.APPLICANT) =
        Outcome.Success(
            ApplicationStatus(
                accountState = state,
                application = ApplicationView("ada", true, attached != null, Instant.EPOCH.takeIf { approved }, null),
                stagedRegistration = null,
                actorPubkey = attached,
            ),
        )

    private fun publicOf(seed: ByteArray?) =
        Base64.getEncoder().encodeToString(ActorKey.fromSeed(checkNotNull(seed)).publicKeyBytes())

    private fun KeyCeremonyViewModel.decline() {
        onDeclineBackup()
        onConfirmDecline()
        dispatcher.scheduler.advanceUntilIdle()
    }

    /** A declined key whose attach may have landed, then Go back and the code: no keep over it unread. */
    @Test
    fun theCodeRoadAfterADeclineNeverKeepsOverTheDeclinedKeyUnread() = runTest(dispatcher) {
        onboarding.attachOutcome = Outcome.Failed(IOException("answer lost"))
        onboarding.status = Outcome.Failed(IOException("offline"))
        val vm = KeyCeremonyViewModel(ceremony, flow())
        vm.decline()
        val declined = identity.seed
        assertThat(declined).isNotNull()

        vm.onAcceptBackup()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onCodeSaved()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(identity.seed).isEqualTo(declined)
        assertThat(vm.state.value.notSent).isTrue()
        assertThat(vm.state.value.recoveryCode).isNotNull()
        assertThat(onboarding.attachedKeys.map { it.first }.distinct()).containsExactly(publicOf(declined))
        assertThat(account.uploaded).isNull()
    }

    /** The ceremony left and entered again: its new key is never kept over the held one unread. */
    @Test
    fun aReenteredDeclineNeverMintsOverTheHeldKeyUnread() = runTest(dispatcher) {
        onboarding.attachOutcome = Outcome.Failed(IOException("answer lost"))
        onboarding.status = Outcome.Failed(IOException("offline"))
        KeyCeremonyViewModel(ceremony, flow()).decline()
        val held = identity.seed

        val again = KeyCeremonyViewModel(ceremony, flow())
        again.decline()
        assertThat(identity.seed).isEqualTo(held)
        assertThat(again.state.value.attachError).isEqualTo(AttachError.NETWORK)
        assertThat(onboarding.attachedKeys.map { it.first }.distinct()).containsExactly(publicOf(held))

        // Read at last: the held key is the attached one — the decline goes on as attached.
        onboarding.status = standing(approved = true, attached = publicOf(held), state = AccountState.MEMBER)
        again.decline()
        assertThat(again.state.value.done).isTrue()
        assertThat(again.state.value.attachError).isNull()
        assertThat(identity.seed).isEqualTo(held)
    }

    /**
     * The code road over the attached key: no keep, no upload, and the snackbar where the road ends says
     * the shown code is void (RecoveryCode.md:35; ApplicantWaiting.md:33, jakob 2026-12-04, question 34).
     */
    @Test
    fun aReenteredCodeRoadOverTheAttachedKeyKeepsAndUploadsNothing() = runTest(dispatcher) {
        val bound = ActorKey.generate().seed()
        identity.seed = bound
        onboarding.status = standing(approved = true, attached = publicOf(bound), state = AccountState.MEMBER)
        val vm = KeyCeremonyViewModel(ceremony, flow())
        vm.onAcceptBackup()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onCodeSaved()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(identity.seed).isEqualTo(bound)
        assertThat(onboarding.attachedKeys).isEmpty()
        assertThat(account.uploaded).isNull()
        assertThat(vm.state.value.done).isTrue()
        assertThat(vm.state.value.backedUp).isFalse()
        assertThat(vm.state.value.ending).isEqualTo(CeremonyEnding.VOID_CODE)
    }

    /** KeyDecline.md:17 (jakob 2026-12-07, point 4): a decline over a held key that is attached and backed up. */
    @Test
    fun aDeclineOverABackedAttachedKeySaysKeyMadeAndBackedUp() = runTest(dispatcher) {
        val held = ActorKey.generate().seed()
        identity.seed = held
        identity.keyBacked = true
        // Terminal (MEMBER), as every finishing test here ends: the poll the finish pokes then stops.
        onboarding.status = standing(approved = true, attached = publicOf(held), state = AccountState.MEMBER)
        val vm = KeyCeremonyViewModel(ceremony, flow())
        vm.onDeclineBackup()
        vm.onConfirmDecline()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.done).isTrue()
        assertThat(identity.seed).isEqualTo(held)
        assertThat(vm.state.value.ending).isEqualTo(CeremonyEnding.BACKED_UP)
    }

    /**
     * The same decline before any approval (KeyDecline.md:17): the applicant's
     * standing is not terminal, so the approval poll the finish pokes waits on
     * in virtual time, as it does in real time. The test runs only what is due
     * now (`runCurrent`, never `advanceUntilIdle`) and ends the poll's scope
     * itself, so nothing spins.
     */
    @Test
    fun aDeclineOverABackedAttachedKeyBeforeApprovalSaysKeyMadeAndBackedUp() = runTest(dispatcher) {
        val held = ActorKey.generate().seed()
        identity.seed = held
        identity.keyBacked = true
        onboarding.status = standing(approved = false, attached = publicOf(held), state = AccountState.APPLICANT)
        val vm = KeyCeremonyViewModel(ceremony, flow())
        vm.onDeclineBackup()
        vm.onConfirmDecline()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.done).isTrue()
        assertThat(identity.seed).isEqualTo(held)
        assertThat(vm.state.value.ending).isEqualTo(CeremonyEnding.BACKED_UP)
        loopScope.cancel()
    }
}
