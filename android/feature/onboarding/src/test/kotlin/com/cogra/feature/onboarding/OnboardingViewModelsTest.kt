package com.cogra.feature.onboarding

import com.cogra.crypto.ActorKey
import com.cogra.crypto.RecoveryCode
import com.cogra.crypto.openKeyBackup
import com.cogra.domain.AccountState
import com.cogra.domain.ApplicationStatus
import com.cogra.domain.ApplicationView
import com.cogra.domain.AuthTokens
import com.cogra.domain.BirthDate
import com.cogra.domain.ErrorCode
import com.cogra.domain.InviteCheck
import com.cogra.domain.InviterView
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.identity.KeyCeremony
import com.cogra.domain.identity.Register
import com.cogra.domain.signing.RegistrationFlow
import com.cogra.domain.signing.RegistrationSigner
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ThrowingAccountRepository
import com.cogra.domain.testing.ThrowingOnboardingRepository
import com.cogra.domain.testing.ThrowingWriteRepository
import com.google.common.truth.Truth.assertThat
import java.io.IOException
import java.time.Instant
import java.util.Base64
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

internal class ScriptedOnboarding : ThrowingOnboardingRepository() {
    var check: Outcome<InviteCheck?> =
        Outcome.Success(InviteCheck(usable = true, inviterHandle = "inviter", expiresAt = Instant.MAX))
    var registerOutcome: Outcome<AuthTokens> = Outcome.Success(AuthTokens("access", "refresh", "u1"))
    var lastRegisteredHandle: String? = null
    var lastRegisteredDateOfBirth: String? = null
    var registrations = 0
    var checks = 0
    var attachOutcome: Outcome<Unit> = Outcome.Success(Unit)
    val attachedKeys = mutableListOf<Pair<String, String>>()
    var statusPolls = 0

    override suspend fun checkInviteLink(id: String): Outcome<InviteCheck?> {
        checks += 1
        return check
    }

    override suspend fun register(
        inviteLink: String,
        handle: String,
        email: String,
        password: String,
        dateOfBirth: String,
        deviceLabel: String?,
    ): Outcome<AuthTokens> {
        lastRegisteredHandle = handle
        lastRegisteredDateOfBirth = dateOfBirth
        registrations += 1
        return registerOutcome
    }

    override suspend fun attachActorKey(actorPubkeyBase64: String, realizationAddress: String): Outcome<Unit> {
        attachedKeys += actorPubkeyBase64 to realizationAddress
        return attachOutcome
    }

    // Terminal at once, so a kicked flow loop stops after one pass.
    var status: Outcome<ApplicationStatus> = Outcome.Success(ApplicationStatus(AccountState.MEMBER, null, null, null))

    override suspend fun applicationStatus(): Outcome<ApplicationStatus> {
        statusPolls += 1
        return status
    }
}

internal class UploadingAccount : ThrowingAccountRepository() {
    var uploaded: ByteArray? = null
    var failUpload = false

    override suspend fun keyBackupChallenge(): Outcome<ByteArray> = Outcome.Success(ByteArray(32) { 0x71 })

    override suspend fun uploadKeyBackup(
        blob: ByteArray,
        challenge: ByteArray,
        signature: ByteArray,
    ): Outcome<Unit> {
        if (failUpload) return Outcome.Failed(IOException("upload lost"))
        uploaded = blob
        return Outcome.Success(Unit)
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class OnboardingViewModelsTest {

    private val dispatcher = StandardTestDispatcher()
    private val onboarding = ScriptedOnboarding()
    private val identity = FakeIdentityStore()
    private val tokens = FakeTokenStore()
    private val account = UploadingAccount()
    private val ceremony = KeyCeremony(identity, onboarding, account)

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    /** See HomeViewModelTest: backgroundScope parks post-idle launches. */
    private val loopScope = CoroutineScope(dispatcher + SupervisorJob())

    @After
    fun tearDown() {
        loopScope.cancel()
        Dispatchers.resetMain()
    }

    // ----------------------------------------------------------------
    // The invite door (InviteEntry.md, JoinInvalid.md)
    // ----------------------------------------------------------------

    private val link = "0d9e4a71-2f4b-4a1e-9c53-8d54f0a3b2c1"

    @Test
    fun aLinkThatChecksOutOpensJoinHoldingItAndItsInviter() = runTest(dispatcher) {
        val vm = InviteEntryViewModel(onboarding)
        vm.onInputChange("https://cogra.social/join/$link")
        vm.onContinue()
        assertThat(vm.state.value.inFlight).isTrue()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.exit).isEqualTo(InviteEntryExit.Join(link, InviterView("inviter")))
        assertThat(vm.state.value.invalid).isFalse()
    }

    @Test
    fun anUnknownOrUnusableLinkBringsTheDoorsUnusableReadingAndKeepsWhatWasPasted() = runTest(dispatcher) {
        val answers = listOf<Outcome<InviteCheck?>>(
            Outcome.Success(null),
            Outcome.Success(InviteCheck(false, "inviter", Instant.MAX)),
            Outcome.Refused(listOf(UserError(ErrorCode.INVITE_UNUSABLE, "spent", null))),
        )
        for (answer in answers) {
            onboarding.check = answer
            val vm = InviteEntryViewModel(onboarding)
            vm.onInputChange(link)
            vm.onContinue()
            dispatcher.scheduler.advanceUntilIdle()
            // JoinInvalid.md:25 — still unusable: JoinInvalid stands AND NEVER the screen moves.
            assertThat(vm.state.value.invalid).isTrue()
            assertThat(vm.state.value.exit).isNull()
            assertThat(vm.state.value.input).isEqualTo(link)
        }
    }

    @Test
    fun aPressWithNothingThatReadsAsALinkSaysSoAndTheLineGoesOnceItDoes() = runTest(dispatcher) {
        val vm = InviteEntryViewModel(onboarding)
        vm.onInputChange("garbage")
        assertThat(vm.state.value.notALink).isFalse()
        vm.onContinue()
        assertThat(vm.state.value.notALink).isTrue()
        assertThat(vm.state.value.inFlight).isFalse()
        vm.onInputChange("garbage!")
        assertThat(vm.state.value.notALink).isTrue()
        vm.onInputChange(link)
        assertThat(vm.state.value.notALink).isFalse()
    }

    @Test
    fun anAnswerThatSaysNothingOfTheLinkNeverReadsItAsUnusable() = runTest(dispatcher) {
        // InviteEntry.md:23, JoinInvalid.md:31 — INTERNAL keeps the paste on the door as it stands.
        for (code in listOf(ErrorCode.INTERNAL, ErrorCode.UNKNOWN)) {
            onboarding.check = Outcome.Refused(listOf(UserError(code, "broke", null)))
            val vm = InviteEntryViewModel(onboarding)
            vm.onInputChange(link)
            vm.onContinue()
            dispatcher.scheduler.advanceUntilIdle()
            assertThat(vm.state.value.notThrough).isTrue()
            assertThat(vm.state.value.invalid).isFalse()
            assertThat(vm.state.value.input).isEqualTo(link)
        }
    }

    @Test
    fun noAnswerKeepsThePasteAndContinueIsTheRetry() = runTest(dispatcher) {
        onboarding.check = Outcome.Failed(IOException("offline"))
        val vm = InviteEntryViewModel(onboarding)
        vm.onInputChange(link)
        vm.onContinue()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.noAnswer).isTrue()
        assertThat(vm.state.value.input).isEqualTo(link)
        onboarding.check = Outcome.Success(InviteCheck(true, "inviter", Instant.MAX))
        vm.onContinue()
        assertThat(vm.state.value.noAnswer).isFalse()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.exit).isEqualTo(InviteEntryExit.Join(link, InviterView("inviter")))
    }

    @Test
    fun continueWaitsOnAnEmptyFieldAndRefusesASecondPressWhileItChecks() = runTest(dispatcher) {
        val vm = InviteEntryViewModel(onboarding)
        assertThat(vm.state.value.waiting).isTrue()
        vm.onContinue()
        assertThat(vm.state.value.inFlight).isFalse()
        vm.onInputChange(link)
        assertThat(vm.state.value.waiting).isFalse()
        vm.onContinue()
        vm.onContinue()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(onboarding.checks).isEqualTo(1)
        assertThat(vm.state.value.exit).isEqualTo(InviteEntryExit.Join(link, InviterView("inviter")))
    }

    // Imprint.md:23, InviteEntry.md:49: the door the reader left for a legal page is as they left it.
    @Test
    fun theSameLinkArrivingAgainKeepsWhatTheReaderTyped() = runTest(dispatcher) {
        onboarding.check = Outcome.Failed(IOException("offline"))
        val vm = InviteEntryViewModel(onboarding)
        vm.onArrival(link)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onInputChange("another")
        vm.onArrival(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.input).isEqualTo("another")
        assertThat(onboarding.checks).isEqualTo(1)
    }

    @Test
    fun aDeadArrivalNeverShowsTheUnusableReading() = runTest(dispatcher) {
        onboarding.check = Outcome.Success(InviteCheck(false, "inviter", Instant.MAX))
        val vm = InviteEntryViewModel(onboarding)
        vm.onArrival(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.exit).isEqualTo(InviteEntryExit.DeadArrival)
        assertThat(vm.state.value.invalid).isFalse()
        vm.onExitConsumed()
        assertThat(vm.state.value.exit).isNull()
    }

    // ----------------------------------------------------------------
    // The registration form (Join.md, JoinErrors.md)
    // ----------------------------------------------------------------

    private val draft = JoinDraft()

    private fun joinViewModel(): JoinViewModel = JoinViewModel(Register(onboarding, tokens), draft)

    private fun JoinViewModel.fill(
        handle: String = "Joiner",
        password: String = "a strong password",
        confirm: String = password,
        born: BirthDate = BirthDate("07", "11", "1996"),
    ) {
        onHandleChange(handle)
        onEmailChange("joiner@example.com")
        onPasswordChange(password)
        onConfirmChange(confirm)
        onBirthDateChange(born)
    }

    private fun refuse(code: ErrorCode, field: String? = null) {
        onboarding.registerOutcome = Outcome.Refused(listOf(UserError(code, "no", field?.let { listOf("input", it) })))
    }

    @Test
    fun aSuccessfulRegisterStoresTheSessionPairAndForgetsTheDraft() = runTest(dispatcher) {
        val vm = joinViewModel()
        vm.fill()
        // The handle field folds case (auth.md "Handle and email format").
        assertThat(vm.state.value.handle).isEqualTo("joiner")
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(tokens.current()).isEqualTo(AuthTokens("access", "refresh", "u1"))
        assertThat(onboarding.lastRegisteredHandle).isEqualTo("joiner")
        assertThat(onboarding.lastRegisteredDateOfBirth).isEqualTo("1996-11-07")
        assertThat(vm.state.value.created).isTrue()
        assertThat(draft.handle).isEmpty()
        assertThat(draft.email).isEmpty()
    }

    @Test
    fun typingNeverMarksAFieldBeforeThePress() {
        // Join.md:45.
        val vm = joinViewModel()
        vm.fill(handle = "a-b", password = "short")
        vm.onEmailChange("not an address")
        assertThat(vm.state.value.handleLine).isNull()
        assertThat(vm.state.value.emailLine).isNull()
        assertThat(vm.state.value.passwordLine).isNull()
    }

    @Test
    fun aPressSaysEachFieldsShapeAndNothingGoesOut() = runTest(dispatcher) {
        // Join.md:67-73.
        val vm = joinViewModel()
        vm.fill(handle = "ab", password = "short")
        vm.onEmailChange("joiner@")
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.handleLine).isEqualTo(JoinLine.HANDLE_SHAPE)
        assertThat(vm.state.value.emailLine).isEqualTo(JoinLine.EMAIL_SHAPE)
        assertThat(vm.state.value.passwordLine).isEqualTo(JoinLine.PASSWORD_SHORT)
        assertThat(onboarding.registrations).isEqualTo(0)

        vm.onPasswordChange("x".repeat(129))
        assertThat(vm.state.value.passwordLine).isEqualTo(JoinLine.PASSWORD_LONG)
    }

    @Test
    fun theHandleRuleHoldsItsCeilingAndCharset() = runTest(dispatcher) {
        val vm = joinViewModel()
        vm.fill(handle = "a".repeat(31))
        vm.onSubmit(link)
        assertThat(vm.state.value.handleLine).isEqualTo(JoinLine.HANDLE_SHAPE)
        // A local line re-checks as the text changes (Join.md:97).
        vm.onHandleChange("joiner.two")
        assertThat(vm.state.value.handleLine).isEqualTo(JoinLine.HANDLE_SHAPE)
        vm.onHandleChange("joiner_two")
        assertThat(vm.state.value.handleLine).isNull()
    }

    @Test
    fun thePasswordLineGoesOnceThePasswordReachesTwelve() = runTest(dispatcher) {
        // JoinErrors.md:21.
        val vm = joinViewModel()
        vm.fill(password = "fieldday")
        vm.onSubmit(link)
        assertThat(vm.state.value.passwordLine).isEqualTo(JoinLine.PASSWORD_SHORT)
        vm.onPasswordChange("fielddayfiel")
        assertThat(vm.state.value.passwordLine).isNull()
    }

    @Test
    fun eachServerRefusalLandsOnItsField() = runTest(dispatcher) {
        // Join.md:61, 65, 79; copy-voice, the refusals.
        val cases = listOf(
            Triple(ErrorCode.HANDLE_TAKEN, "handle", Triple(JoinLine.HANDLE_TAKEN, null, null)),
            Triple(ErrorCode.EMAIL_IN_USE, "email", Triple(null, JoinLine.EMAIL_IN_USE, null)),
            Triple(ErrorCode.WEAK_PASSWORD, "password", Triple(null, null, JoinLine.PASSWORD_BREACHED)),
            Triple(ErrorCode.BAD_INPUT, "handle", Triple(JoinLine.HANDLE_SHAPE, null, null)),
        )
        for ((code, field, expected) in cases) {
            refuse(code, field)
            val vm = joinViewModel()
            vm.fill()
            vm.onSubmit(link)
            dispatcher.scheduler.advanceUntilIdle()
            val state = vm.state.value
            assertThat(Triple(state.handleLine, state.emailLine, state.passwordLine)).isEqualTo(expected)
            assertThat(state.fault).isNull()
            assertThat(tokens.current()).isNull()
        }
    }

    @Test
    fun aServerLineStandsThroughTypingUntilTheNextPress() = runTest(dispatcher) {
        // JoinErrors.md:25, Join.md:97.
        refuse(ErrorCode.HANDLE_TAKEN, "handle")
        val vm = joinViewModel()
        vm.fill(handle = "noor")
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onHandleChange("noor2")
        assertThat(vm.state.value.handleLine).isEqualTo(JoinLine.HANDLE_TAKEN)
        onboarding.registerOutcome = Outcome.Success(AuthTokens("access", "refresh", "u1"))
        vm.onSubmit(link)
        assertThat(vm.state.value.handleLine).isNull()
    }

    @Test
    fun aLocalRefusalNeverStandsWithATakenHandleAndTheEmailNeverChanges() = runTest(dispatcher) {
        // JoinErrors.md:5, 9, 11 — the press clears the server's line and stops at the local refusals.
        refuse(ErrorCode.HANDLE_TAKEN, "handle")
        val vm = joinViewModel()
        vm.fill(handle = "noor")
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        vm.onPasswordChange("fieldday")
        vm.onConfirmChange("fielday")
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        val state = vm.state.value
        assertThat(state.handleLine).isNull()
        assertThat(state.passwordLine).isEqualTo(JoinLine.PASSWORD_SHORT)
        assertThat(state.confirmLine).isEqualTo(JoinLine.PASSWORDS_DIFFER)
        assertThat(state.emailLine).isNull()
        assertThat(state.email).isEqualTo("joiner@example.com")
        assertThat(onboarding.registrations).isEqualTo(1)

        // Put right, the next press asks the server again, and its answer stands alone.
        vm.onPasswordChange("a strong password")
        vm.onConfirmChange("a strong password")
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.handleLine).isEqualTo(JoinLine.HANDLE_TAKEN)
        assertThat(vm.state.value.passwordLine).isNull()
        assertThat(vm.state.value.confirmLine).isNull()
        assertThat(onboarding.registrations).isEqualTo(2)
    }

    @Test
    fun aPressWithTheRefusedHandleOrEmailUnchangedAsksTheServerAgain() = runTest(dispatcher) {
        // JoinErrors.md:7, 11 — the line goes on the press, and what stands is the new answer.
        val cases = listOf(ErrorCode.HANDLE_TAKEN to "handle", ErrorCode.EMAIL_IN_USE to "email")
        for ((code, field) in cases) {
            val before = onboarding.registrations
            refuse(code, field)
            val vm = joinViewModel()
            vm.fill()
            vm.onSubmit(link)
            dispatcher.scheduler.advanceUntilIdle()
            assertThat(listOfNotNull(vm.state.value.handleLine, vm.state.value.emailLine)).hasSize(1)

            onboarding.registerOutcome = Outcome.Success(AuthTokens("access", "refresh", "u1"))
            vm.onSubmit(link)
            assertThat(vm.state.value.handleLine).isNull()
            assertThat(vm.state.value.emailLine).isNull()
            dispatcher.scheduler.advanceUntilIdle()
            assertThat(vm.state.value.created).isTrue()
            assertThat(onboarding.registrations).isEqualTo(before + 2)
        }
    }

    @Test
    fun aSecondRefusalOfAnotherFieldNeverBringsTheFirstBack() = runTest(dispatcher) {
        // JoinErrors.md:11 — only the new press's answers stand.
        refuse(ErrorCode.HANDLE_TAKEN, "handle")
        val vm = joinViewModel()
        vm.fill(handle = "noor")
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        refuse(ErrorCode.EMAIL_IN_USE, "email")
        vm.onHandleChange("noor2")
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        // Back to the refused handle, with an email that no longer reads as one.
        vm.onHandleChange("noor")
        vm.onEmailChange("joiner@")
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.handleLine).isNull()
        assertThat(vm.state.value.emailLine).isEqualTo(JoinLine.EMAIL_SHAPE)
        assertThat(onboarding.registrations).isEqualTo(2)
    }

    @Test
    fun aMismatchIsSaidOnThePressAndNothingGoesOut() = runTest(dispatcher) {
        // Join.md:75 — the line on Repeat password, the field in its error state, no registration.
        val vm = joinViewModel()
        vm.fill(confirm = "a strong passwort")
        assertThat(vm.state.value.confirmLine).isNull()
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.confirmLine).isEqualTo(JoinLine.PASSWORDS_DIFFER)
        assertThat(vm.state.value.passwordLine).isNull()
        assertThat(onboarding.registrations).isEqualTo(0)
    }

    @Test
    fun theMismatchLineReChecksAsEitherPasswordChangesAndGoesOnceTheyMatch() = runTest(dispatcher) {
        // Join.md:77, JoinErrors.md:23.
        val vm = joinViewModel()
        vm.fill(confirm = "a strong passwort")
        vm.onSubmit(link)
        vm.onConfirmChange("a strong passwor")
        assertThat(vm.state.value.confirmLine).isEqualTo(JoinLine.PASSWORDS_DIFFER)
        vm.onConfirmChange("a strong password")
        assertThat(vm.state.value.confirmLine).isNull()
        // Typed apart again after the line went: never marked before the next press.
        vm.onPasswordChange("a stronger password")
        assertThat(vm.state.value.confirmLine).isNull()
        vm.onSubmit(link)
        assertThat(vm.state.value.confirmLine).isEqualTo(JoinLine.PASSWORDS_DIFFER)
        // Changing Password to meet Repeat password takes the line away too.
        vm.onPasswordChange("a strong password")
        assertThat(vm.state.value.confirmLine).isNull()
    }

    @Test
    fun typingApartNeverMarksRepeatPasswordBeforeThePress() {
        // Join.md:45.
        val vm = joinViewModel()
        vm.fill(confirm = "something else entirely")
        assertThat(vm.state.value.confirmLine).isNull()
    }

    @Test
    fun noAnswerKeepsTheFieldsAndSaysSoAboveTheCommit() = runTest(dispatcher) {
        // Join.md:83.
        onboarding.registerOutcome = Outcome.Failed(IOException("offline"))
        val vm = joinViewModel()
        vm.fill()
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        val state = vm.state.value
        assertThat(state.fault).isEqualTo(JoinFault.NO_ANSWER)
        assertThat(state.handle).isEqualTo("joiner")
        assertThat(state.password).isEqualTo("a strong password")
        assertThat(state.inFlight).isFalse()
    }

    @Test
    fun aRateLimitAndAnUnnamedRefusalAreSaidInPlace() = runTest(dispatcher) {
        refuse(ErrorCode.RATE_LIMITED)
        val limited = joinViewModel().apply { fill() }
        limited.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(limited.state.value.fault).isEqualTo(JoinFault.RATE_LIMITED)

        refuse(ErrorCode.BAD_INPUT)
        val unnamed = joinViewModel().apply { fill() }
        unnamed.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(unnamed.state.value.fault).isEqualTo(JoinFault.NOT_THROUGH)
    }

    @Test
    fun aSpentLinkTurnsTheFormIntoTheDoor() = runTest(dispatcher) {
        refuse(ErrorCode.INVITE_UNUSABLE)
        val vm = joinViewModel()
        vm.fill()
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.spent).isTrue()
    }

    @Test
    fun createAccountRefusesASecondPressWhileItWaits() = runTest(dispatcher) {
        // Join.md:47.
        val vm = joinViewModel()
        vm.fill()
        vm.onSubmit(link)
        assertThat(vm.state.value.inFlight).isTrue()
        vm.onSubmit(link)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(onboarding.registrations).isEqualTo(1)
    }

    @Test
    fun theHandleAndEmailOutliveAWayOutButThePasswordNever() {
        // Join.md:29 — the same session finds Handle and Email as typed, Password empty.
        val first = joinViewModel()
        first.fill()
        first.onLeave()
        assertThat(first.state.value.password).isEmpty()
        assertThat(first.state.value.confirm).isEmpty()
        val again = joinViewModel()
        assertThat(again.state.value.handle).isEqualTo("joiner")
        assertThat(again.state.value.email).isEqualTo("joiner@example.com")
        assertThat(again.state.value.password).isEmpty()
        assertThat(again.state.value.confirm).isEmpty()
        // Join.md:31 — a cold launch builds a fresh draft: nothing is held.
        assertThat(JoinViewModel(Register(onboarding, tokens), JoinDraft()).state.value.handle).isEmpty()
    }

    // ----------------------------------------------------------------
    // The key ceremony
    // ----------------------------------------------------------------

    private fun flow(scope: CoroutineScope = loopScope): RegistrationFlow = RegistrationFlow(
        RegistrationSigner(
            onboarding,
            WriteSigner(ThrowingWriteRepository(), identity),
            identity,
            ceremony,
        ),
        scope,
        FakeTokenStore(),
    )

    /**
     * Roads 4 and 5 (facts-63 A3, A4): RecoveryCode.md:47 — with the code on
     * screen nothing exists yet, so a kill here (a fresh ViewModel) leaves
     * the account exactly as it stood; KeyCeremony.md "no key exists until
     * the typed-back code confirms".
     */
    @Test
    fun theShownCodeMakesNothingUntilItIsTypedBack() = runTest(dispatcher) {
        val vm = KeyCeremonyViewModel(ceremony, flow())
        vm.onAcceptBackup()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(checkNotNull(vm.state.value.recoveryCode)).matches("[-0-9A-Z]{30}")
        assertThat(identity.seed).isNull()
        assertThat(onboarding.attachedKeys).isEmpty()
        assertThat(identity.pendingBlob).isNull()
        assertThat(account.uploaded).isNull()
        assertThat(identity.keyBacked).isFalse()

        // The process dies; the next open is the ask, as before the ceremony.
        val reopened = KeyCeremonyViewModel(ceremony, flow())
        assertThat(reopened.state.value.recoveryCode).isNull()
        assertThat(identity.seed).isNull()
    }

    /** RecoveryCode.md:33 — the press keeps, attaches and uploads; only the landing marks it backed. */
    @Test
    fun theConfirmingPressKeepsAttachesUploadsAndFinishes() = runTest(dispatcher) {
        val vm = KeyCeremonyViewModel(ceremony, flow())
        vm.onAcceptBackup()
        dispatcher.scheduler.advanceUntilIdle()
        val code = checkNotNull(vm.state.value.recoveryCode)

        vm.onCodeSaved()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(identity.seed).isNotNull()
        assertThat(onboarding.attachedKeys).hasSize(1)
        assertThat(openKeyBackup(checkNotNull(account.uploaded), RecoveryCode.fromInput(code)))
            .isEqualTo(identity.seed)
        assertThat(identity.pendingBlob).isNull()
        assertThat(identity.keyBacked).isTrue()
        assertThat(vm.state.value.done).isTrue()
        // The route says `Key made and backed up.` where the ceremony began.
        assertThat(vm.state.value.backedUp).isTrue()
        // Finishing kicked the app-scoped flow into an immediate poll.
        assertThat(onboarding.statusPolls).isAtLeast(1)
    }

    /** RecoveryCode.md:39 — no answer: the code stays, the line stands, the press again lands. */
    @Test
    fun aLostUploadKeepsTheCodeAndThePressRetries() = runTest(dispatcher) {
        account.failUpload = true
        val vm = KeyCeremonyViewModel(ceremony, flow())
        vm.onAcceptBackup()
        dispatcher.scheduler.advanceUntilIdle()
        val code = vm.state.value.recoveryCode
        vm.onCodeSaved()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.recoveryCode).isEqualTo(code)
        assertThat(vm.state.value.notSent).isTrue()
        assertThat(vm.state.value.done).isFalse()
        assertThat(identity.keyBacked).isFalse()
        // Only the typed-back code's blob is parked for the poll.
        assertThat(identity.pendingBlob).isNotNull()

        account.failUpload = false
        vm.onCodeSaved()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.notSent).isFalse()
        assertThat(vm.state.value.done).isTrue()
        assertThat(identity.keyBacked).isTrue()
    }

    /** RecoveryCode.md:39 — an attach without answer at the press is the same retry; nothing is parked. */
    @Test
    fun aFailedAttachAtThePressKeepsTheCodeAndThePressRetries() = runTest(dispatcher) {
        onboarding.attachOutcome = Outcome.Failed(IOException("offline"))
        val terminal = onboarding.status
        onboarding.status = Outcome.Failed(IOException("offline"))
        val vm = KeyCeremonyViewModel(ceremony, flow())
        vm.onAcceptBackup()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onCodeSaved()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.recoveryCode).isNotNull()
        assertThat(vm.state.value.notSent).isTrue()
        assertThat(identity.pendingBlob).isNull()
        assertThat(account.uploaded).isNull()

        onboarding.attachOutcome = Outcome.Success(Unit)
        onboarding.status = terminal
        vm.onCodeSaved()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.done).isTrue()
        assertThat(account.uploaded).isNotNull()
    }

    /** RecoveryCode.md:37 — approved meanwhile: the ceremony ends, no fault line, nothing uploaded. */
    @Test
    fun anApprovalMeanwhileEndsTheCeremonyWithoutAFaultLine() = runTest(dispatcher) {
        onboarding.attachOutcome = Outcome.Failed(IOException("forbidden"))
        // The status reads the account past the application (the default: a member).
        val vm = KeyCeremonyViewModel(ceremony, flow())
        vm.onAcceptBackup()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onCodeSaved()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.done).isTrue()
        assertThat(vm.state.value.notSent).isFalse()
        // No `Key made and backed up.`: nothing was made.
        assertThat(vm.state.value.backedUp).isFalse()
        assertThat(account.uploaded).isNull()
        assertThat(identity.pendingBlob).isNull()
        // The device held no key before: the never-attached one leaves the slot.
        assertThat(identity.seed).isNull()
    }

    /** RecoveryCode.md:41 — the server refused the press: its own line, the code stays, nothing claimed. */
    @Test
    fun aRefusedAttachAtThePressIsNotThrough() = runTest(dispatcher) {
        onboarding.attachOutcome = Outcome.Refused(
            listOf(UserError(code = ErrorCode.INTERNAL, message = "internal", field = null)),
        )
        onboarding.status = Outcome.Failed(IOException("offline"))
        val vm = KeyCeremonyViewModel(ceremony, flow())
        vm.onAcceptBackup()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onCodeSaved()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.recoveryCode).isNotNull()
        assertThat(vm.state.value.notThrough).isTrue()
        assertThat(vm.state.value.notSent).isFalse()
        assertThat(vm.state.value.done).isFalse()
        assertThat(identity.keyBacked).isFalse()
    }

    /** RecoveryCode.md:31 — a second press while the first runs is refused. */
    @Test
    fun aSecondPressWhileTheFirstRunsIsRefused() = runTest(dispatcher) {
        val vm = KeyCeremonyViewModel(ceremony, flow())
        vm.onAcceptBackup()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onCodeSaved()
        vm.onCodeSaved()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(onboarding.attachedKeys).hasSize(1)
    }

    @Test
    fun aKeyBoundElsewhereReadsLikeAnyOtherRefusal() = runTest(dispatcher) {
        onboarding.attachOutcome = Outcome.Refused(
            listOf(
                UserError(
                    code = ErrorCode.ACTOR_KEY_IN_USE,
                    message = "the key already belongs to another account",
                    field = listOf("actorPubkey"),
                ),
            ),
        )
        // The standing reads the application still open: the refusal is not the approval's.
        onboarding.status = standing(approved = false, attached = null)
        val vm = KeyCeremonyViewModel(ceremony, flow())
        vm.onDeclineBackup()
        vm.onConfirmDecline()
        dispatcher.scheduler.advanceUntilIdle()
        // Its own line is retired (question 71): the general failure.
        assertThat(vm.state.value.attachError).isEqualTo(AttachError.NETWORK)
        assertThat(vm.state.value.recoveryCode).isNull()

        // Any other refusal reads the same.
        onboarding.attachOutcome = Outcome.Refused(
            listOf(UserError(code = ErrorCode.BAD_INPUT, message = "bad", field = null)),
        )
        vm.onConfirmDecline()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.attachError).isEqualTo(AttachError.NETWORK)
    }

    @Test
    fun decliningRequiresTheStatedPrice() = runTest(dispatcher) {
        val vm = KeyCeremonyViewModel(ceremony, flow())
        vm.onDeclineBackup()
        assertThat(vm.state.value.confirmingDecline).isTrue()
        vm.onCancelDecline()
        assertThat(vm.state.value.confirmingDecline).isFalse()

        vm.onDeclineBackup()
        vm.onConfirmDecline()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.done).isTrue()
        // A key exists and is attached, but no code and no blob.
        assertThat(identity.seed).isNotNull()
        assertThat(onboarding.attachedKeys).hasSize(1)
        assertThat(identity.pendingBlob).isNull()
        assertThat(vm.state.value.recoveryCode).isNull()
        assertThat(vm.state.value.backedUp).isFalse()
        // KeyDecline.md:15: the snackbar where the ceremony began.
        assertThat(vm.state.value.ending).isEqualTo(CeremonyEnding.NO_BACKUP)
    }

    // ----------------------------------------------------------------
    // The decline's retry (KeyDecline.md; A-DECLINE-RETRY-REMINTS)
    // ----------------------------------------------------------------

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

    /** An unread standing after a fault: the press again attaches the SAME key, never a new one. */
    @Test
    fun aDeclineRetryAttachesTheSameKeyNeverANewOne() = runTest(dispatcher) {
        onboarding.attachOutcome = Outcome.Failed(IOException("offline"))
        onboarding.status = Outcome.Failed(IOException("offline"))
        val vm = KeyCeremonyViewModel(ceremony, flow())
        vm.decline()
        assertThat(vm.state.value.attachError).isEqualTo(AttachError.NETWORK)
        val first = identity.seed
        assertThat(first).isNotNull()

        vm.decline()
        assertThat(identity.seed).isEqualTo(first)
        assertThat(onboarding.attachedKeys.map { it.first }.distinct()).containsExactly(publicOf(first))
        assertThat(onboarding.attachedKeys).hasSize(2)
    }

    /**
     * The attach landed with its answer lost and the application was approved
     * after it: the account runs on this key, so the decline goes on as attached.
     */
    @Test
    fun aDeclineWhoseAttachLandedWithItsAnswerLostGoesOnAsAttached() = runTest(dispatcher) {
        onboarding.attachOutcome = Outcome.Failed(IOException("answer lost"))
        onboarding.status = Outcome.Failed(IOException("offline"))
        val vm = KeyCeremonyViewModel(ceremony, flow())
        vm.decline()
        val sent = publicOf(identity.seed)
        // Read at the press again: the standing names the key the first press sent.
        onboarding.status = standing(approved = true, attached = sent, state = AccountState.MEMBER)
        vm.decline()
        assertThat(vm.state.value.attachError).isNull()
        assertThat(vm.state.value.done).isTrue()
        assertThat(publicOf(identity.seed)).isEqualTo(sent)
    }

    /**
     * Approved meanwhile with another key bound: the new key was never
     * attached, so what stood before is put back and the ceremony ends with
     * no fault line (KeyDecline.md:21).
     */
    @Test
    fun aDeclineApprovedMeanwhilePutsBackWhatStoodBefore() = runTest(dispatcher) {
        val earlier = ActorKey.generate().seed()
        identity.seed = earlier
        onboarding.attachOutcome = Outcome.Failed(IOException("forbidden"))
        onboarding.status = standing(approved = true, attached = "elsewhere", state = AccountState.MEMBER)
        val vm = KeyCeremonyViewModel(ceremony, flow())
        vm.decline()
        assertThat(identity.seed).isEqualTo(earlier)
        assertThat(vm.state.value.attachError).isNull()
        assertThat(vm.state.value.done).isTrue()
    }

    /** Approved meanwhile on a device that held no key: the slot is empty again. */
    @Test
    fun aDeclineApprovedMeanwhileOnAKeylessDeviceLeavesTheSlotEmpty() = runTest(dispatcher) {
        onboarding.attachOutcome = Outcome.Failed(IOException("forbidden"))
        onboarding.status = standing(approved = true, attached = "elsewhere", state = AccountState.MEMBER)
        val vm = KeyCeremonyViewModel(ceremony, flow())
        vm.decline()
        assertThat(identity.seed).isNull()
        assertThat(vm.state.value.attachError).isNull()
        assertThat(vm.state.value.done).isTrue()
    }

    /** A slot rewritten between presses is never attached over and never minted over. */
    @Test
    fun aDeclineRetryNeverAttachesOverASlotRewrittenBetweenPresses() = runTest(dispatcher) {
        onboarding.attachOutcome = Outcome.Failed(IOException("offline"))
        onboarding.status = Outcome.Failed(IOException("offline"))
        val vm = KeyCeremonyViewModel(ceremony, flow())
        vm.decline()
        val restored = ActorKey.generate().seed()
        identity.seed = restored
        onboarding.attachOutcome = Outcome.Success(Unit)
        // Terminal, so a press that wrongly finishes ends the poll loop it starts.
        onboarding.status = standing(approved = true, attached = "elsewhere", state = AccountState.MEMBER)

        vm.decline()
        assertThat(identity.seed).isEqualTo(restored)
        assertThat(onboarding.attachedKeys.map { it.first }).doesNotContain(publicOf(restored))
        assertThat(onboarding.attachedKeys).hasSize(1)
        assertThat(vm.state.value.done).isFalse()
    }
}
