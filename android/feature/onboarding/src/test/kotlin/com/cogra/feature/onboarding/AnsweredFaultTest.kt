// The invite door, the join form and VerifyExpired's resend answered by a
// server fault (NetworkError.md:5): the fault is an answer, so each reads
// `That didn't go through. Try again.`, never its no-answer line.

package com.cogra.feature.onboarding

import com.cogra.domain.BirthDate
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.ReaderStanding
import com.cogra.domain.ServerFaultException
import com.cogra.domain.UserError
import com.cogra.domain.identity.KeyCeremony
import com.cogra.domain.identity.Register
import com.cogra.domain.settings.SettingsAccount
import com.cogra.domain.signing.RegistrationFlow
import com.cogra.domain.signing.RegistrationSigner
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ThrowingAccountRepository
import com.cogra.domain.testing.ThrowingOnboardingRepository
import com.cogra.domain.testing.ThrowingSettingsRepository
import com.cogra.domain.testing.ThrowingWriteRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.test.StandardTestDispatcher
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.resetMain
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.test.setMain
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.io.IOException

private const val LINK = "0d9e4a71-2f4b-4a1e-9c53-8d54f0a3b2c1"

/** Answers every resend with [answer] and counts them. */
private class ResendingOnboarding : ThrowingOnboardingRepository() {
    var answer: Outcome<Unit> = Outcome.Success(Unit)
    var resends = 0

    override suspend fun resendVerificationEmail(email: String): Outcome<Unit> {
        resends += 1
        return answer
    }
}

/** The account read the signed-in resend takes its address from. */
private class AddressRead : ThrowingSettingsRepository() {
    var answer: Outcome<SettingsAccount?> = Outcome.Success(null)

    override suspend fun settingsAccount(): Outcome<SettingsAccount?> = answer
}

@OptIn(ExperimentalCoroutinesApi::class)
class AnsweredFaultTest {

    private val dispatcher = StandardTestDispatcher()
    private val loopScope = CoroutineScope(dispatcher + SupervisorJob())
    private val onboarding = ScriptedOnboarding()
    private val resending = ResendingOnboarding()
    private val addressRead = AddressRead()
    private val fault = Outcome.Failed(ServerFaultException(listOf("boom")))

    @Before
    fun setUp() = Dispatchers.setMain(dispatcher)

    @After
    fun tearDown() = Dispatchers.resetMain()

    private fun answeredFaultTest(body: suspend TestScope.() -> Unit) = runTest(dispatcher) {
        try {
            body()
        } finally {
            loopScope.cancel()
        }
    }

    private fun verify(): VerifyEmailViewModel {
        val identity = FakeIdentityStore()
        val signer = RegistrationSigner(
            resending,
            WriteSigner(ThrowingWriteRepository(), identity),
            identity,
            KeyCeremony(identity, resending, ThrowingAccountRepository()),
        )
        val flow = RegistrationFlow(signer, loopScope, FakeTokenStore(), fastDelayMs = 1_000, slowDelayMs = 30_000)
        return VerifyEmailViewModel(resending, addressRead, flow, ReaderStanding()).also { it.start(null) }
    }

    // InviteEntry.md:23.
    @Test
    fun aLinkCheckAnsweredByAFaultDidNotGoThrough() = answeredFaultTest {
        onboarding.check = fault
        val vm = InviteEntryViewModel(onboarding)
        vm.onInputChange(LINK)
        vm.onContinue()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.notThrough).isTrue()
        assertThat(vm.state.value.noAnswer).isFalse()
        assertThat(vm.state.value.input).isEqualTo(LINK)
    }

    // A link opening the app is a link's check nobody pressed for: InviteEntry.md:23
    // rules `press Continue` alone, so its two answers read alike (DeleteAccountConfirmed.md:13).
    @Test
    fun anArrivingLinksCheckAnsweredByAFaultReadsAsNoAnswer() = answeredFaultTest {
        onboarding.check = fault
        val vm = InviteEntryViewModel(onboarding)
        vm.onArrival(LINK)
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.noAnswer).isTrue()
        assertThat(vm.state.value.notThrough).isFalse()
        assertThat(vm.state.value.exit).isNull()
    }

    // Join.md:85.
    @Test
    fun aRegistrationAnsweredByAFaultDidNotGoThrough() = answeredFaultTest {
        onboarding.registerOutcome = fault
        val vm = JoinViewModel(Register(onboarding, FakeTokenStore()), JoinDraft())
        vm.onHandleChange("joiner")
        vm.onEmailChange("joiner@example.com")
        vm.onPasswordChange("a strong password")
        vm.onConfirmChange("a strong password")
        vm.onBirthDateChange(BirthDate("07", "11", "1996"))
        vm.onSubmit(LINK)
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.fault).isEqualTo(JoinFault.NOT_THROUGH)
        assertThat(vm.state.value.handle).isEqualTo("joiner")
    }

    // VerifyExpired.md:29.
    @Test
    fun aResendAnsweredByAFaultDidNotGoThrough() = answeredFaultTest {
        resending.answer = fault
        val vm = verify()
        vm.onResend(signedIn = false)
        vm.onEmailChange("noor@fieldmail.org")
        vm.onResend(signedIn = false)
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.resendFault).isEqualTo(R.string.verify_not_through)
    }

    // VerifyExpired.md:27, :29, :55: signed in the press starts with the address
    // read, and what answered that read is what answered the press.
    @Test
    fun theAddressReadsOwnAnswerWordsTheSignedInResend() = answeredFaultTest {
        val answers = listOf(
            Outcome.Failed(IOException("offline")) to R.string.verify_not_sent,
            fault to R.string.verify_not_through,
            Outcome.Refused(listOf(UserError(ErrorCode.INTERNAL, "no"))) to R.string.verify_not_through,
            Outcome.Refused(listOf(UserError(ErrorCode.RATE_LIMITED, "no"))) to R.string.verify_mail_limit,
        )
        for ((answer, line) in answers) {
            addressRead.answer = answer
            val vm = verify()
            vm.onResend(signedIn = true)
            dispatcher.scheduler.runCurrent()
            assertThat(vm.state.value.resendFault).isEqualTo(line)
        }
        assertThat(resending.resends).isEqualTo(0)
    }
}
