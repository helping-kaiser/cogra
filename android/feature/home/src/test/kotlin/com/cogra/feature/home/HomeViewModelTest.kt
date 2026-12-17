package com.cogra.feature.home

import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.ActorRef
import com.cogra.domain.ApplicationStatus
import com.cogra.domain.ApplicationView
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.ReaderStanding
import com.cogra.domain.UserError
import com.cogra.domain.UserProfile
import com.cogra.domain.identity.KeyCeremony
import com.cogra.domain.invites.ApplicantApplication
import com.cogra.domain.invites.MyApplication
import com.cogra.domain.signing.RegistrationFlow
import com.cogra.domain.signing.RegistrationProgress
import com.cogra.domain.signing.RegistrationSigner
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.stance.KeptFamily
import com.cogra.domain.stance.StanceKind
import com.cogra.domain.stance.StancePair
import com.cogra.domain.stance.StanceTarget
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.InMemoryKeptPickStore
import com.cogra.domain.testing.ScriptedInvitesRepository
import com.cogra.domain.testing.SealingWriteRepository
import com.cogra.domain.testing.ThrowingAccountRepository
import com.cogra.domain.testing.ThrowingOnboardingRepository
import com.cogra.domain.testing.ThrowingWriteRepository
import com.google.common.truth.Truth.assertThat
import java.time.Instant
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

private const val FAST_DELAY_MS = 1_000L
private const val SLOW_DELAY_MS = 10_000L

private fun member(
    invitedBy: ActorRef? = ActorRef("inv1", "inviter"),
    hasReciprocated: Boolean = false,
    vouchBackDismissed: Boolean = false,
) = UserProfile("u1", "joiner", "joiner", AccountState.MEMBER, hasReciprocated, invitedBy, vouchBackDismissed)

private fun applicant() =
    UserProfile("u1", "joiner", "joiner", AccountState.APPLICANT, false, invitedBy = null)

private class ScriptedAccount : ThrowingAccountRepository() {
    var profile: UserProfile? = member()
    var dismissal: Outcome<Unit> = Outcome.Success(Unit)
    var dismissals = 0

    override suspend fun me(): Outcome<UserProfile?> = Outcome.Success(profile)

    /** The server keeps the dismissal on the account, as the API does. */
    override suspend fun dismissVouchBack(): Outcome<Unit> {
        dismissals += 1
        if (dismissal is Outcome.Success) profile = profile?.copy(vouchBackDismissed = true)
        return dismissal
    }
}

private class ScriptedOnboarding : ThrowingOnboardingRepository() {
    var status: ApplicationStatus = ApplicationStatus(AccountState.APPLICANT, null, null, null)
    var resend: Outcome<Unit> = Outcome.Success(Unit)
    var polls = 0
    var resendCalls = 0

    /** Holds the resend's answer until the test lets it through. */
    var resendGate: kotlinx.coroutines.CompletableDeferred<Unit>? = null

    override suspend fun applicationStatus(): Outcome<ApplicationStatus> {
        polls += 1
        return Outcome.Success(status)
    }

    override suspend fun resendVerificationEmail(email: String): Outcome<Unit> {
        resendCalls += 1
        resendGate?.await()
        return resend
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
class HomeViewModelTest {

    private val dispatcher = StandardTestDispatcher()
    private val actor = ActorKey.generate()
    private val identity = FakeIdentityStore().apply { seed = actor.seed() }
    private val account = ScriptedAccount()
    private val writes = SealingWriteRepository(actor)
    private val onboarding = ScriptedOnboarding()
    private val invites = ScriptedInvitesRepository()

    @Before
    fun setUp() {
        Dispatchers.setMain(dispatcher)
    }

    /**
     * The flow's loop rides a test-owned scope on the test dispatcher —
     * runTest's backgroundScope parks new work once the scheduler has
     * gone idle, which would swallow every mid-test kick.
     */
    private val loopScope = CoroutineScope(dispatcher + SupervisorJob())

    @After
    fun tearDown() {
        Dispatchers.resetMain()
    }

    /**
     * runTest's cleanup drains the scheduler, and a still-alive poll
     * loop would feed it forever — so the loop scope dies with the
     * test body, not in @After.
     */
    private fun homeTest(body: suspend kotlinx.coroutines.test.TestScope.() -> Unit) =
        runTest(dispatcher) {
            try {
                body()
            } finally {
                loopScope.cancel()
            }
        }

    private fun registrationFlow() = RegistrationFlow(
        RegistrationSigner(
            onboarding,
            WriteSigner(ThrowingWriteRepository(), identity),
            identity,
            KeyCeremony(identity, onboarding, account),
        ),
        loopScope,
        FakeTokenStore(),
        fastDelayMs = FAST_DELAY_MS,
        slowDelayMs = SLOW_DELAY_MS,
    )

    private val kept = InMemoryKeptPickStore()
    private val standing = ReaderStanding()

    private fun viewModel(registration: RegistrationFlow = registrationFlow()) =
        HomeViewModel(
            account,
            WriteSigner(writes, identity),
            identity,
            onboarding,
            registration,
            invites,
            "https://cogra.example",
            kept,
            standing,
        )

    private fun applicationView(
        verified: Boolean = true,
        keyAttached: Boolean = true,
        approved: Boolean = false,
    ) = ApplicationView(
        handle = "joiner",
        emailVerified = verified,
        keyAttached = keyAttached,
        approvedAt = if (approved) Instant.EPOCH else null,
        landedAt = null,
    )

    private fun applicantStatus(application: ApplicationView? = applicationView()) =
        ApplicationStatus(AccountState.APPLICANT, application, null, null)

    // ----------------------------------------------------------------
    // Member shape
    // ----------------------------------------------------------------

    /** VouchBack.md:3 — the vouch card stands on server state alone. */
    @Test
    fun theVouchCardStandsForALandedMemberWhosePairIsIncomplete() = homeTest {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.applicant).isFalse()
        assertThat(vm.state.value.vouchVoucher?.handle).isEqualTo("inviter")
        assertThat(vm.state.value.vouchCardStands).isTrue()
        assertThat(vm.state.value.huskWarning).isFalse()
    }

    @Test
    fun aMemberNeverStartsThePollLoop() = homeTest {
        viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        // Event-driven only: no onboarding poll for a member.
        assertThat(onboarding.polls).isEqualTo(0)
    }

    /** The key gate is dropped: a husk member still has the card (VouchBack.md:3). */
    @Test
    fun theVouchCardStandsWithTheKeyElsewhere() = homeTest {
        identity.seed = null
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.huskWarning).isTrue()
        assertThat(vm.state.value.vouchCardStands).isTrue()
    }

    private fun publicOf(key: ActorKey) = java.util.Base64.getEncoder().encodeToString(key.publicKeyBytes())

    /** The account's own key in the slot: no key card. */
    @Test
    fun aMemberHoldingTheAttachedKeyIsNoHusk() = homeTest {
        account.profile = member().copy(actorPubkey = publicOf(actor))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.huskWarning).isFalse()
        assertThat(vm.state.value.keyElsewhere).isFalse()
    }

    /**
     * RecoveryCode.md:37 — a slot key the account does not have (approved
     * meanwhile, the ceremony's key or an older one left behind) is the key
     * elsewhere: the member's restore card stands.
     */
    @Test
    fun aMemberHoldingAKeyTheAccountDoesNotHaveSeesTheKeyCard() = homeTest {
        account.profile = member().copy(actorPubkey = publicOf(ActorKey.generate()))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.huskWarning).isTrue()
        assertThat(vm.state.value.keyElsewhere).isTrue()
    }

    /** No key in the slot, the attached key known: the card stands. */
    @Test
    fun aMemberWithNoKeyHereSeesTheKeyCard() = homeTest {
        identity.seed = null
        account.profile = member().copy(actorPubkey = publicOf(actor))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.keyElsewhere).isTrue()
    }

    @Test
    fun aCompletedPairShowsNoCardOnAFreshDevice() = homeTest {
        account.profile = member(hasReciprocated = true)
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.vouchVoucher).isNull()
    }

    /** VouchBack.md:45 — account state, read off the server on any device. */
    @Test
    fun aPutAwayCardStaysAwayOnAFreshDevice() = homeTest {
        account.profile = member(vouchBackDismissed = true)
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.vouchCardStands).isFalse()
    }

    /** VouchBack.md:37 — away at once, silently, and kept by the server. */
    @Test
    fun gotItPutsTheCardAwaySilently() = homeTest {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.vouchCardStands).isTrue()
        vm.onPutAway()
        // Gone the moment it is pressed — before the server has answered.
        assertThat(vm.state.value.vouchCardStands).isFalse()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(account.dismissals).isEqualTo(1)
        assertThat(vm.state.value.vouchPutAway).isEqualTo(VouchPutAway.AWAY)

        // Kept by the server, still unreciprocated: no card on reload.
        val next = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(next.state.value.vouchCardStands).isFalse()
    }

    /** VouchBack.md:52 — `Got it` drops a kept vouch-back, as Cancel drops one. */
    @Test
    fun gotItDropsAKeptVouchBack() = homeTest {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        val voucher = checkNotNull(vm.state.value.vouchVoucher)
        kept.keep(StanceTarget.Node(voucher.id), StancePair(0.3, 0.2), KeptFamily.VOUCH_BACK, StanceKind.PERSON)
        vm.onPutAway()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(kept.picks.value).isEmpty()
    }

    /** VouchBack.md:39, :41 — ruling 44: the failure reverts and says so. */
    @Test
    fun aFailedGotItBringsTheCardBackWithRetry() = homeTest {
        account.dismissal = Outcome.Failed(IllegalStateException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onPutAway()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(account.dismissals).isEqualTo(1)
        assertThat(vm.state.value.vouchPutAway).isEqualTo(VouchPutAway.FAILED)
        assertThat(vm.state.value.vouchCardStands).isTrue()

        // Retry: the card steps aside and the put-away is asked again.
        account.dismissal = Outcome.Success(Unit)
        vm.onPutAway()
        assertThat(vm.state.value.vouchCardStands).isFalse()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(account.dismissals).isEqualTo(2)
        assertThat(vm.state.value.vouchPutAway).isEqualTo(VouchPutAway.AWAY)
    }

    /** VouchBack.md:3 + the backend guard: another opinion leaves the pair incomplete. */
    @Test
    fun theVouchCardStandsAfterAnOpinionOnSomeoneElse() = homeTest {
        account.profile = member(hasReciprocated = false)
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.vouchCardStands).isTrue()
    }

    /** VouchBack.md:57, :59 — the card returns with the next read, unless put away. */
    @Test
    fun anExpiredVouchBackReturnsTheCardUnlessPutAway() = homeTest {
        account.profile = member(hasReciprocated = true)
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.vouchCardStands).isFalse()

        account.profile = member(hasReciprocated = false)
        vm.refresh()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.vouchCardStands).isTrue()

        account.profile = member(hasReciprocated = false, vouchBackDismissed = true)
        vm.refresh()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.vouchCardStands).isFalse()
    }

    @Test
    fun genesisActorsGetNoCard() = homeTest {
        account.profile = member(invitedBy = null)
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.vouchVoucher).isNull()
    }

    @Test
    fun aRestoreResultRefreshesTheHuskStateAndConfirms() = homeTest {
        identity.seed = null
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.huskWarning).isTrue()

        // The Restore destination landed the seed and reported back.
        identity.seed = actor.seed()
        vm.onActorRestored()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.huskWarning).isFalse()
        assertThat(vm.state.value.actorRestored).isTrue()
    }

    @Test
    fun theRestoreConfirmationClearsOnceShown() = homeTest {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onActorRestored()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.actorRestored).isTrue()

        vm.onActorRestoredShown()
        assertThat(vm.state.value.actorRestored).isFalse()
    }

    @Test
    fun parkedHandshakesSurfaceAndResume() = homeTest {
        val pre = actor.preSign(
            com.cogra.crypto.decodeProposal(com.cogra.domain.testing.testProposalBytes(actor, 9u)),
        )
        identity.saveHandshake("w9", pre)
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.pendingHandshakes).isEqualTo(1)

        // The staged write is gone server-side; resume clears the material.
        vm.onResumePending()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.pendingHandshakes).isEqualTo(0)
    }

    @Test
    fun resumeWithoutTheKeyNeverCrashesAndKeepsTheMaterialParked() = homeTest {
        val pre = actor.preSign(
            com.cogra.crypto.decodeProposal(com.cogra.domain.testing.testProposalBytes(actor, 9u)),
        )
        identity.saveHandshake("w9", pre)
        identity.seed = null
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.pendingHandshakes).isEqualTo(1)

        // The key is elsewhere (KeyElsewhere.md): nothing signs, and the
        // handshake stays parked for the key's return.
        vm.onResumePending()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.pendingHandshakes).isEqualTo(1)
        assertThat(identity.handshakeIds()).containsExactly("w9")
    }

    @Test
    fun pullToRefreshRereadsTheProfile() = homeTest {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        account.profile = member(invitedBy = null)
        vm.onPullRefresh()
        assertThat(vm.state.value.refreshing).isTrue()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.refreshing).isFalse()
        assertThat(vm.state.value.profile?.invitedBy).isNull()
    }

    // ----------------------------------------------------------------
    // Applicant shape (auth.md "Application": read now, act after landing)
    // ----------------------------------------------------------------

    @Test
    fun anApplicantAccountPutsHomeInTheApplicantShape() = homeTest {
        account.profile = applicant()
        onboarding.status = applicantStatus(applicationView(verified = false))
        val vm = viewModel()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.applicant).isTrue()
        assertThat(vm.state.value.loading).isFalse()
        // The applicant is a logged-in account: the profile is there.
        assertThat(vm.state.value.profile?.handle).isEqualTo("joiner")
        assertThat(vm.state.value.progress).isEqualTo(
            RegistrationProgress.AwaitingApproval(emailVerified = false, keyAttached = true, keyOnDevice = true),
        )
        // No vouch card, no husk card — acting is member-gated.
        assertThat(vm.state.value.vouchVoucher).isNull()
        assertThat(vm.state.value.huskWarning).isFalse()
    }

    /**
     * ApplicantFeed.md:51 — WHEN the email is verified -> feed.verifyCard leaves
     * AND the cards still owed stay, with no refresh asked of the reader (jakob
     * 2026-12-17): verified elsewhere, behind the app's back, the next return to
     * the foreground reads it.
     */
    @Test
    fun aVerificationElsewhereIsReadOnTheNextForegroundAndTheOwedCardsStay() = homeTest {
        identity.seed = null
        account.profile = applicant()
        onboarding.status = applicantStatus(applicationView(verified = false, keyAttached = false))
        val vm = viewModel()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.progress).isEqualTo(
            RegistrationProgress.AwaitingApproval(emailVerified = false, keyAttached = false, keyOnDevice = false),
        )

        // Verified in a browser on another device: nothing here has read it yet.
        onboarding.status = applicantStatus(applicationView(verified = true, keyAttached = false))
        dispatcher.scheduler.runCurrent()
        assertThat((vm.state.value.progress as RegistrationProgress.AwaitingApproval).emailVerified).isFalse()

        vm.onForeground()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.progress).isEqualTo(
            RegistrationProgress.AwaitingApproval(emailVerified = true, keyAttached = false, keyOnDevice = false),
        )
    }

    /** The loop is onboarding-only (android.md "The actor key"): a member's return reads nothing. */
    @Test
    fun aMembersReturnToTheForegroundReadsNothing() = homeTest {
        val vm = viewModel()
        dispatcher.scheduler.advanceUntilIdle()
        vm.onForeground()
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(onboarding.polls).isEqualTo(0)
    }

    @Test
    fun resendingReportsBack() = homeTest {
        account.profile = applicant()
        onboarding.status = applicantStatus(applicationView(verified = false))
        val vm = viewModel()
        dispatcher.scheduler.runCurrent()

        vm.onResendEmailChange("joiner@example.com")
        vm.onResend()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.resent).isTrue()
        assertThat(vm.state.value.resendError).isNull()
    }

    @Test
    fun aDoubleTapResendsOnce() = homeTest {
        account.profile = applicant()
        onboarding.status = applicantStatus(applicationView(verified = false))
        val vm = viewModel()
        dispatcher.scheduler.runCurrent()

        vm.onResendEmailChange("joiner@example.com")
        vm.onResend()
        vm.onResend()
        dispatcher.scheduler.runCurrent()
        assertThat(onboarding.resendCalls).isEqualTo(1)
        assertThat(vm.state.value.resending).isFalse()
        assertThat(vm.state.value.resent).isTrue()
    }

    @Test
    fun aRateLimitedResendShowsTheRefusalNotTheOnItsWayNote() = homeTest {
        account.profile = applicant()
        onboarding.status = applicantStatus(applicationView(verified = false))
        onboarding.resend = Outcome.Refused(listOf(UserError(ErrorCode.RATE_LIMITED, "slow down")))
        val vm = viewModel()
        dispatcher.scheduler.runCurrent()

        vm.onResendEmailChange("joiner@example.com")
        vm.onResend()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.resent).isFalse()
        assertThat(vm.state.value.resendError).isEqualTo(ErrorCode.RATE_LIMITED)

        // Editing the address clears the refusal.
        vm.onResendEmailChange("other@example.com")
        assertThat(vm.state.value.resendError).isNull()
    }

    // ApplicantFeed.md:63: no answer is the card's own line with Retry, never a
    // refusal's words; Retry asks again and lifts the line.
    @Test
    fun anUnansweredResendStandsTheOfflineLineAndRetryLiftsIt() = homeTest {
        account.profile = applicant()
        onboarding.status = applicantStatus(applicationView(verified = false))
        onboarding.resend = Outcome.Failed(java.io.IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.runCurrent()

        vm.onResendEmailChange("joiner@example.com")
        vm.onResend()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.resendOffline).isTrue()
        assertThat(vm.state.value.resendError).isNull()
        assertThat(vm.state.value.resent).isFalse()

        onboarding.resend = Outcome.Success(Unit)
        vm.onResend()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.resendOffline).isFalse()
        assertThat(vm.state.value.resent).isTrue()
        assertThat(onboarding.resendCalls).isEqualTo(2)
    }

    // ApplicantFeed.md:89, :91 (jakob 2026-12-16, point 18): the line's Retry still
    // unanswered after 200ms reads `Resending the link…`, its Retry gone, until it
    // answers as Resend the link does; the first press never reads so.
    @Test
    fun aRetryUnansweredPast200msReadsResendingUntilItAnswers() = homeTest {
        account.profile = applicant()
        onboarding.status = applicantStatus(applicationView(verified = false))
        onboarding.resend = Outcome.Failed(java.io.IOException("offline"))
        val vm = viewModel()
        dispatcher.scheduler.runCurrent()
        vm.onResendEmailChange("joiner@example.com")
        onboarding.resendGate = kotlinx.coroutines.CompletableDeferred()
        vm.onResend()
        dispatcher.scheduler.advanceTimeBy(500)
        dispatcher.scheduler.runCurrent()
        // The first press is Resend the link's own: no quiet line.
        assertThat(vm.state.value.resendWaiting).isFalse()
        onboarding.resendGate?.complete(Unit)
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.resendOffline).isTrue()

        onboarding.resendGate = kotlinx.coroutines.CompletableDeferred()
        onboarding.resend = Outcome.Success(Unit)
        vm.onResend()
        dispatcher.scheduler.advanceTimeBy(199)
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.resendWaiting).isFalse()
        assertThat(vm.state.value.resendOffline).isTrue()
        dispatcher.scheduler.advanceTimeBy(2)
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.resendWaiting).isTrue()
        onboarding.resendGate?.complete(Unit)
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.resendWaiting).isFalse()
        assertThat(vm.state.value.resendOffline).isFalse()
        assertThat(vm.state.value.resent).isTrue()
    }

    @Test
    fun anApplicantReadsTheApplicationTheirCardNames() = homeTest {
        // ApplicantWaiting.md:5 — the card names the member whose approval is
        // in play, read from `User.application` with the ask link it holds.
        account.profile = applicant()
        onboarding.status = applicantStatus()
        invites.myApplication = Outcome.Success(waitingOn("mira"))
        val vm = viewModel()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.application?.application?.approver?.handle).isEqualTo("mira")
        assertThat(vm.askUrl("ask-1")).isEqualTo("https://cogra.example/vouch/ask-1")
    }

    @Test
    fun theWaitingCardStaysAwayOnThisDevice() = homeTest {
        // ApplicantWaiting.md:15 — `Got it` puts it away, and it stays away:
        // a fresh holder on this device reads the put-away back.
        account.profile = applicant()
        onboarding.status = applicantStatus()
        invites.myApplication = Outcome.Success(waitingOn("mira"))
        val vm = viewModel()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.cardPutAway).isFalse()

        vm.onPutCardAway()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.cardPutAway).isTrue()
        assertThat(identity.applicationCardPutAway).isTrue()
        // Account state, not this device's: nothing went to the server.
        assertThat(account.dismissals).isEqualTo(0)

        val again = viewModel()
        dispatcher.scheduler.runCurrent()
        assertThat(again.state.value.cardPutAway).isTrue()
    }

    private fun waitingOn(approver: String) = MyApplication(
        askLink = "ask-1",
        application = ApplicantApplication(
            id = "application-1",
            approvedAt = null,
            rejectedAt = null,
            landedAt = null,
            approver = ActorRef("actor-", approver),
        ),
    )

    @Test
    fun theApprovalTransitionFiresItsOneShotOnce() = homeTest {
        account.profile = applicant()
        onboarding.status = applicantStatus()
        val registration = registrationFlow()
        val vm = viewModel(registration)
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.approved).isFalse()

        // The inviter approved; landing is now the server's move.
        onboarding.status = applicantStatus(applicationView(approved = true))
        dispatcher.scheduler.advanceTimeBy(SLOW_DELAY_MS)
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.progress).isEqualTo(RegistrationProgress.AwaitingLanding)
        assertThat(vm.state.value.approved).isTrue()

        vm.onApprovedShown()
        assertThat(vm.state.value.approved).isFalse()
    }

    @Test
    fun aColdOpenIntoLandingShowsStateWithoutTheOneShot() = homeTest {
        account.profile = applicant()
        onboarding.status = applicantStatus(applicationView(approved = true))
        val vm = viewModel()
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.progress).isEqualTo(RegistrationProgress.AwaitingLanding)
        assertThat(vm.state.value.approved).isFalse()
    }

    @Test
    fun aWatchedLandingWelcomesExactlyOnce() = homeTest {
        account.profile = applicant()
        onboarding.status = applicantStatus(applicationView(approved = true))
        val registration = registrationFlow()
        val vm = viewModel(registration)
        dispatcher.scheduler.runCurrent()
        assertThat(vm.state.value.progress).isEqualTo(RegistrationProgress.AwaitingLanding)
        // The posting doors read the same answer, locked (ApplicantFeed.md:49).
        assertThat(standing.applicant).isTrue()

        // The Registration confirmed: the account state flips, the
        // session never changes, and the shell greets once.
        account.profile = member(invitedBy = null)
        onboarding.status = ApplicationStatus(AccountState.MEMBER, null, null, null)
        dispatcher.scheduler.advanceTimeBy(FAST_DELAY_MS)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(vm.state.value.applicant).isFalse()
        // …and the landing's re-read unlocks them without a restart.
        assertThat(standing.applicant).isFalse()
        assertThat(vm.state.value.welcome).isTrue()
        vm.onWelcomeShown()
        assertThat(vm.state.value.welcome).isFalse()

        // The landing is spent: the next member Home does not greet.
        val next = viewModel(registration)
        dispatcher.scheduler.advanceUntilIdle()
        assertThat(next.state.value.welcome).isFalse()
    }
}
