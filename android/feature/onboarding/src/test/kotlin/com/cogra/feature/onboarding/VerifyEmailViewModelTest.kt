// The verification link's check and VerifyExpired's resend (VerifiedApp.md,
// VerifyExpired.md), and the applicant's state made fresh the moment the link
// lands (jakob 2026-12-17: "without refreshing").

package com.cogra.feature.onboarding

import com.cogra.domain.AccountState
import com.cogra.domain.ApplicationStatus
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.ReaderStanding
import com.cogra.domain.UserError
import com.cogra.domain.identity.KeyCeremony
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
import kotlinx.coroutines.CompletableDeferred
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

private class VerifyOnboarding : ThrowingOnboardingRepository() {
    var verify: Outcome<Unit> = Outcome.Success(Unit)
    val verified = mutableListOf<String>()
    var resend: Outcome<Unit> = Outcome.Success(Unit)
    val resentTo = mutableListOf<String>()
    var resendGate: CompletableDeferred<Unit>? = null
    var statusPolls = 0

    override suspend fun verifyEmail(verificationToken: String): Outcome<Unit> {
        verified += verificationToken
        return verify
    }

    override suspend fun resendVerificationEmail(email: String): Outcome<Unit> {
        resentTo += email
        resendGate?.await()
        return resend
    }

    override suspend fun applicationStatus(): Outcome<ApplicationStatus> {
        statusPolls += 1
        return Outcome.Success(ApplicationStatus(AccountState.APPLICANT, null, null, null))
    }
}

private class OwnAddress : ThrowingSettingsRepository() {
    var email: String? = "noor@fieldmail.org"

    override suspend fun settingsAccount(): Outcome<SettingsAccount?> = Outcome.Success(
        SettingsAccount(
            id = "u1",
            handle = "noor",
            email = email,
            emailVerified = false,
            accountState = AccountState.APPLICANT,
            actorPubkey = null,
            passwordChangedAt = null,
            keyBackupCreatedAt = null,
            pendingEmailChange = null,
            defaultLicense = null,
            sessions = emptyList(),
        ),
    )
}

@OptIn(ExperimentalCoroutinesApi::class)
class VerifyEmailViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val loopScope = CoroutineScope(dispatcher + SupervisorJob())
    private val onboarding = VerifyOnboarding()
    private val settings = OwnAddress()
    private val standing = ReaderStanding()
    private val identity = FakeIdentityStore()

    @Before
    fun setUp() = Dispatchers.setMain(dispatcher)

    @After
    fun tearDown() = Dispatchers.resetMain()

    /** The poll loop rides a test-owned scope that dies with the test body, as HomeViewModelTest's does. */
    private fun verifyTest(body: suspend TestScope.() -> Unit) = runTest(dispatcher) {
        try {
            body()
        } finally {
            loopScope.cancel()
        }
    }

    private fun viewModel(): VerifyEmailViewModel {
        val account = ThrowingAccountRepository()
        val flow = RegistrationFlow(
            RegistrationSigner(
                onboarding,
                WriteSigner(ThrowingWriteRepository(), identity),
                identity,
                KeyCeremony(identity, onboarding, account),
            ),
            loopScope,
            FakeTokenStore(),
            fastDelayMs = 1_000,
            slowDelayMs = 30_000,
        )
        return VerifyEmailViewModel(onboarding, settings, flow, standing)
    }

    private fun refused(code: ErrorCode) = Outcome.Refused(listOf(UserError(code, "no")))

    /** VerifiedApp.md:3 — the link verifies, the link being the proof: its token is sent once. */
    @Test
    fun theLinkVerifiesOnceAndTheLandingStands() = verifyTest {
        val vm = viewModel()
        vm.start("t1")
        vm.start("t1")
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.check).isEqualTo(VerifyCheck.Verified)
        assertThat(onboarding.verified).containsExactly("t1")
    }

    /**
     * jakob 2026-12-17, "without refreshing": an applicant's loop passes at
     * once when the link lands, not after its half-minute wait.
     */
    @Test
    fun aVerificationThatLandsPassesAnApplicantsLoopAtOnce() = verifyTest {
        standing.record(AccountState.APPLICANT)
        val vm = viewModel()
        vm.start("t1")
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.check).isEqualTo(VerifyCheck.Verified)
        assertThat(onboarding.statusPolls).isEqualTo(1)
    }

    /** The loop is onboarding-only (android.md "The actor key"): a member's verification reads nothing more. */
    @Test
    fun aMembersVerificationStartsNoLoop() = verifyTest {
        standing.record(AccountState.MEMBER)
        val vm = viewModel()
        vm.start("t1")
        dispatcher.scheduler.runCurrent()
        assertThat(onboarding.statusPolls).isEqualTo(0)
    }

    /** A dead link verifies nothing, and no loop is poked. */
    @Test
    fun aSpentLinkIsVerifyExpiredAndPokesNothing() = verifyTest {
        standing.record(AccountState.APPLICANT)
        onboarding.verify = refused(ErrorCode.VERIFICATION_TOKEN_INVALID)
        val vm = viewModel()
        vm.start("spent")
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.check).isEqualTo(VerifyCheck.Expired)
        assertThat(onboarding.statusPolls).isEqualTo(0)
    }

    /** A bare `/verify` carries no token: the dead link's page, nothing sent. */
    @Test
    fun noTokenIsVerifyExpiredAndSendsNothing() = verifyTest {
        val vm = viewModel()
        vm.start(null)
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.check).isEqualTo(VerifyCheck.Expired)
        assertThat(onboarding.verified).isEmpty()
    }

    /** VerifiedApp.md:27, :31 — the rate limit's refusal leads the screen; Retry checks the same link again. */
    @Test
    fun aRateLimitedCheckIsLimitedAndRetryChecksTheSameLink() = verifyTest {
        onboarding.verify = refused(ErrorCode.RATE_LIMITED)
        val vm = viewModel()
        vm.start("t1")
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.check).isEqualTo(VerifyCheck.Limited)

        onboarding.verify = Outcome.Success(Unit)
        vm.onRetry()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.check).isEqualTo(VerifyCheck.Verified)
        assertThat(onboarding.verified).containsExactly("t1", "t1").inOrder()
    }

    /** VerifiedApp.md:29 — a check with no answer leads the screen with the reset link's own line. */
    @Test
    fun aCheckWithNoAnswerIsTheFault() = verifyTest {
        onboarding.verify = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        vm.start("t1")
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.check).isEqualTo(VerifyCheck.NoAnswer)
    }

    /** VerifyExpired.md:3 — the server faulting says nothing of the link: Retry stands, never the dead link's page. */
    @Test
    fun aServerFaultIsNeverTheDeadLinksPage() = verifyTest {
        onboarding.verify = refused(ErrorCode.INTERNAL)
        val vm = viewModel()
        vm.start("t1")
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.check).isEqualTo(VerifyCheck.NoAnswer)

        onboarding.verify = Outcome.Success(Unit)
        vm.onRetry()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.check).isEqualTo(VerifyCheck.Verified)
    }

    /** VerifyExpired.md:19, :35 — signed in, the fresh link goes to the account's own address, named. */
    @Test
    fun signedInTheResendGoesToTheAccountsAddress() = verifyTest {
        val vm = viewModel()
        vm.start(null)
        vm.onResend(signedIn = true)
        dispatcher.scheduler.runCurrent()
        assertThat(onboarding.resentTo).containsExactly("noor@fieldmail.org")
        assertThat(vm.state.value.resent).isEqualTo(ResendStatus.ToAddress("noor@fieldmail.org"))
    }

    /** VerifyExpired.md:21, :23, :37 — signed out, the first press opens the field and sends nothing. */
    @Test
    fun signedOutTheFirstPressOpensTheFieldAndTheNextSendsToIt() = verifyTest {
        val vm = viewModel()
        vm.start(null)
        vm.onResend(signedIn = false)
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.emailFieldOpen).isTrue()
        assertThat(onboarding.resentTo).isEmpty()

        vm.onEmailChange(" noor@fieldmail.org ")
        vm.onResend(signedIn = false)
        dispatcher.scheduler.runCurrent()
        assertThat(onboarding.resentTo).containsExactly("noor@fieldmail.org")
        assertThat(vm.state.value.resent).isEqualTo(ResendStatus.ToAnyone)
    }

    /** VerifyExpired.md:15 — a second press is refused until the request answers. */
    @Test
    fun aSecondPressWhileOutSendsNothing() = verifyTest {
        onboarding.resendGate = CompletableDeferred()
        val vm = viewModel()
        vm.start(null)
        vm.onResend(signedIn = true)
        dispatcher.scheduler.runCurrent()
        vm.onResend(signedIn = true)
        dispatcher.scheduler.runCurrent()
        assertThat(onboarding.resentTo).hasSize(1)
        onboarding.resendGate?.complete(Unit)
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.resending).isFalse()
    }

    /** VerifyExpired.md:25-27 — no answer and a server fault each say their own line, the press the retry. */
    @Test
    fun aResendThatFailsSaysSoAboveTheButton() = verifyTest {
        onboarding.resend = Outcome.Failed(IOException("offline"))
        val vm = viewModel()
        vm.start(null)
        vm.onResend(signedIn = true)
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.resendFault).isEqualTo(R.string.verify_not_sent)
        assertThat(vm.state.value.resent).isNull()

        onboarding.resend = refused(ErrorCode.INTERNAL)
        vm.onResend(signedIn = true)
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.resendFault).isEqualTo(R.string.verify_not_through)
    }

    /** Seam 702 — the mail limit reads the mail limit's sentence, signed in or not, the button staying. */
    @Test
    fun aResendOverTheMailLimitReadsTheLimitsLine() = verifyTest {
        onboarding.resend = refused(ErrorCode.RATE_LIMITED)
        val vm = viewModel()
        vm.start(null)
        vm.onResend(signedIn = false)
        vm.onEmailChange("noor@fieldmail.org")
        vm.onResend(signedIn = false)
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.resendFault).isEqualTo(R.string.verify_mail_limit)
        assertThat(vm.state.value.resending).isFalse()
        assertThat(vm.state.value.resent).isNull()
    }
}
