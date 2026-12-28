package com.cogra.feature.home

import androidx.compose.foundation.layout.Column
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsNodeInteraction
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.text.TextLayoutResult
import com.cogra.domain.AccountState
import com.cogra.domain.ActorRef
import com.cogra.domain.ErrorCode
import com.cogra.domain.UserProfile
import com.cogra.domain.invites.ApplicantApplication
import com.cogra.domain.invites.MyApplication
import com.cogra.domain.signing.RegistrationProgress
import com.google.common.truth.Truth.assertThat
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.time.Instant

@RunWith(RobolectricTestRunner::class)
class StatusBannersTest {

    @get:Rule
    val compose = createComposeRule()

    private fun render(
        state: HomeUiState,
        surface: ApplicationSurface = ApplicationSurface.FEED,
        onPutAway: () -> Unit = {},
        onResend: () -> Unit = {},
    ) {
        compose.setContent {
            StatusBanners(
                state = state,
                onResendEmailChange = {},
                onResend = onResend,
                onResumePending = {},
                onStartKeyCeremony = {},
                application = ApplicationCardActions(surface = surface, onPutAway = onPutAway),
            )
        }
    }

    /** The one-shots ride the shell's host; the harness stands in for it. */
    private fun renderOneShots(state: HomeUiState, onShown: () -> Unit = {}) {
        compose.setContent {
            val host = remember { SnackbarHostState() }
            StatusBannerOneShots(
                state = state,
                snackbarHostState = host,
                onActorRestoredShown = onShown,
                onApprovedShown = onShown,
                onWelcomeShown = onShown,
                onResentShown = onShown,
            )
            SnackbarHost(host, modifier = Modifier.testTag("home_snackbar"))
        }
    }

    private fun applicant(
        progress: RegistrationProgress?,
        putAway: Boolean = false,
        closed: Boolean = false,
    ) = HomeUiState(
        loading = false,
        applicant = true,
        profile = UserProfile("u", "joiner", null, AccountState.APPLICANT, false, null),
        progress = progress,
        application = MyApplication(
            askLink = "5d9e7a41-b062-4c38-8e5f-1a4703cbd926",
            application = ApplicantApplication(
                id = "application-1",
                approvedAt = null,
                rejectedAt = if (closed) Instant.EPOCH else null,
                landedAt = null,
                approver = ActorRef("actor-mira", "mira"),
            ),
        ),
        cardPutAway = putAway,
    )

    private fun awaiting(
        emailVerified: Boolean = true,
        keyAttached: Boolean = true,
        keyOnDevice: Boolean = true,
    ) = RegistrationProgress.AwaitingApproval(emailVerified, keyAttached, keyOnDevice)

    @Test
    fun aLoadingStateRendersNothing() {
        render(HomeUiState(loading = true, huskWarning = true))
        compose.onNodeWithTag("home_restore").assertDoesNotExist()
    }

    @Test
    fun theHuskWarningRidesTheCollapsingTopNotTheStack() {
        render(HomeUiState(loading = false, huskWarning = true))
        compose.onNodeWithTag("home_restore").assertDoesNotExist()
        compose.onNodeWithTag("feed.vouchCard").assertDoesNotExist()
    }

    @Test
    fun theKeyRestoreBannerShowsForAMemberHusk() {
        compose.setContent {
            KeyRestoreBanner(HomeUiState(loading = false, huskWarning = true), onRestoreActor = {})
        }
        compose.onNodeWithTag("home_restore").assertExists()
    }

    @Test
    fun theKeyRestoreBannerShowsForAnApplicantKeyAttachedElsewhere() {
        compose.setContent {
            KeyRestoreBanner(
                applicant(awaiting(keyAttached = true, keyOnDevice = false)),
                onRestoreActor = {},
            )
        }
        compose.onNodeWithTag("home_restore").assertExists()
    }

    @Test
    fun theKeyRestoreBannerShowsWhileTheSigningKeyBlocksLanding() {
        compose.setContent {
            KeyRestoreBanner(
                applicant(RegistrationProgress.AwaitingSigningKey),
                onRestoreActor = {},
            )
        }
        compose.onNodeWithTag("home_restore").assertExists()
    }

    @Test
    fun theKeyRestoreBannerStaysQuietPreCeremonyAndOnKeyedDevices() {
        compose.setContent {
            Column {
                // No key anywhere yet: the ask is the ceremony, never
                // a restore with nothing to restore.
                KeyRestoreBanner(
                    applicant(awaiting(keyAttached = false, keyOnDevice = false)),
                    onRestoreActor = {},
                )
                KeyRestoreBanner(applicant(awaiting()), onRestoreActor = {})
                KeyRestoreBanner(
                    HomeUiState(loading = false, huskWarning = false),
                    onRestoreActor = {},
                )
            }
        }
        compose.onNodeWithTag("home_restore").assertDoesNotExist()
    }

    /**
     * The vouch card is the feed's own first card (`VouchCardRoute`): the
     * banner stack — which the own profile carries too — never draws it.
     */
    @Test
    fun theBannerStackNeverCarriesTheVouchCard() {
        render(
            HomeUiState(
                loading = false,
                profile = UserProfile("u", "joiner", null, AccountState.MEMBER, false, ActorRef("i", "inviter")),
                vouchVoucher = ActorRef("i", "inviter"),
            ),
        )
        compose.onNodeWithTag("feed.vouchCard").assertDoesNotExist()
    }

    // RestoreError.md:31: the snackbar says where the key is now, in the app's words.
    @Test
    fun aFreshRestoreShowsTheConfirmationSnackbar() {
        renderOneShots(HomeUiState(loading = false, actorRestored = true))
        compose.onNodeWithTag("home_snackbar").assertExists()
        compose.onNodeWithText("Your key is in this app now.").assertExists()
    }

    @Test
    fun theSnackbarConsumesItsOneShotAfterShowing() {
        var shown = false
        renderOneShots(
            HomeUiState(loading = false, actorRestored = true),
            onShown = { shown = true },
        )
        // Consumption happens only after the snackbar's display run ends.
        assertThat(shown).isFalse()
        compose.mainClock.advanceTimeBy(10_000)
        assertThat(shown).isTrue()
    }

    @Test
    fun theApprovalAndWelcomeOneShotsShowTheSnackbar() {
        renderOneShots(HomeUiState(loading = false, approved = true))
        compose.onNodeWithTag("home_snackbar").assertExists()
    }

    @Test
    fun aResentTokenConfirmsThroughTheSnackbar() {
        renderOneShots(HomeUiState(loading = false, resent = true))
        compose.onNodeWithTag("home_snackbar").assertExists()
    }

    @Test
    fun aResentTokenLeavesNoStandingLineOnTheVerifyCard() {
        render(applicant(awaiting(emailVerified = false)).copy(resent = true))
        compose.onNodeWithTag("verify_resent").assertDoesNotExist()
    }

    @Test
    fun parkedHandshakesOfferResume() {
        render(HomeUiState(loading = false, pendingHandshakes = 2))
        compose.onNodeWithTag("home_pending").assertExists()
        compose.onNodeWithTag("home_resume").assertExists()
    }

    // ApplicantFeed.md:11 — the verify card stands while the email is not
    // verified, under the board's title, and takes NO pasted token: the
    // mail's link is opened on the web (round-3 answer 7).
    @Test
    fun anApplicantAwaitingVerificationGetsTheVerifyCardWithNoTokenField() {
        render(applicant(awaiting(emailVerified = false)))
        compose.onNodeWithTag("feed.verifyCard.title", useUnmergedTree = true).assertTextEquals("Verify your email")
        compose.onNodeWithTag("verify_resend").assertExists()
        compose.onNodeWithTag("verify_token").assertDoesNotExist()
        compose.onNodeWithTag("verify_submit").assertDoesNotExist()
    }

    @Test
    fun aRateLimitedResendShowsTheDeliberateRefusalCopy() {
        // copy-voice RATE_LIMITED: a spent mail rate limit, not sign-in's backoff.
        render(
            applicant(awaiting(emailVerified = false))
                .copy(resendError = ErrorCode.RATE_LIMITED),
        )
        compose.onNodeWithTag("resend_error")
            .assertTextEquals("Too many tries. Wait a little, then try again.")
        compose.onNodeWithTag("verify_resent").assertDoesNotExist()
    }

    // ApplicantFeed.md:63 (jakob 2026-12-11; 2026-12-15): offline, the card stays and
    // That didn't go through. with Retry stands last on it in the place of Resend the
    // link, in the card's own ink, never the error colour.
    @Test
    fun anOfflineResendStandsTheCardsLineWithRetryInResendsPlaceInTheCardsInk() {
        var resends = 0
        render(
            applicant(awaiting(emailVerified = false)).copy(resendEmail = "joiner@example.com", resendOffline = true),
            onResend = { resends++ },
        )
        compose.onNodeWithTag("verify_resend").assertDoesNotExist()
        val line = compose.onNodeWithText("That didn't go through.", useUnmergedTree = true)
        assertThat(line.ink()).isEqualTo(lightColorScheme().onTertiaryContainer)
        compose.onNodeWithTag("feed.verifyCard.resendLine.retry:failed", useUnmergedTree = true)
            .assertTextEquals("Retry")
            .performClick()
        assertThat(resends).isEqualTo(1)
    }

    // ApplicantFeed.md:89: the Retry unanswered past 200ms reads `Resending the link…`
    // quietly on the resend line, its Retry gone.
    @Test
    fun aRetryStillRunningReadsResendingTheLinkWithNoRetry() {
        render(
            applicant(awaiting(emailVerified = false))
                .copy(resendEmail = "joiner@example.com", resendOffline = true, resending = true, resendWaiting = true),
        )
        compose.onNodeWithTag("feed.verifyCard.resendLine:retrying", useUnmergedTree = true).assertExists()
        compose.onNodeWithText("Resending the link…", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("feed.verifyCard.resendLine.retry:failed", useUnmergedTree = true).assertDoesNotExist()
        compose.onNodeWithTag("verify_resend").assertDoesNotExist()
    }

    // ApplicantFeed.md:55: the attach fault reads in the card's own ink, never the error colour.
    @Test
    fun theAttachFaultReadsInTheCardsOwnInk() {
        render(applicant(awaiting(keyAttached = false, keyOnDevice = true)))
        val line = compose.onNodeWithText("That didn't go through.", useUnmergedTree = true)
        assertThat(line.ink()).isEqualTo(lightColorScheme().onTertiaryContainer)
    }

    @Test
    fun aKeyHereTheRepairAttachDidNotLandGetsTheAttachCardNotTheWaitingHint() {
        // keyOnDevice without keyAttached: this account's slot holds a
        // key the repair-attach did not land — the attach card
        // (ApplicantFeed.md:37), whatever the refusal.
        render(applicant(awaiting(keyAttached = false, keyOnDevice = true)))
        compose.onNodeWithTag("home_attach_fault", useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("feed.application").assertDoesNotExist()
        compose.onNodeWithTag("home_create_key").assertDoesNotExist()
    }

    @Test
    fun aMissingKeyShowsTheCeremonyCardAlongsideTheVerifyCard() {
        // The two proofs are independent (auth.md "Application"): both
        // cards can show at once.
        render(applicant(awaiting(emailVerified = false, keyAttached = false, keyOnDevice = false)))
        compose.onNodeWithTag("feed.verifyCard").assertExists()
        compose.onNodeWithTag("home_create_key").assertExists()
    }

    @Test
    fun aKeyAttachedElsewhereLeavesRestoreToTheCollapsingTop() {
        render(applicant(awaiting(keyAttached = true, keyOnDevice = false)))
        compose.onNodeWithTag("home_restore").assertDoesNotExist()
        compose.onNodeWithTag("home_create_key").assertDoesNotExist()
        compose.onNodeWithTag("feed.application").assertDoesNotExist()
    }

    @Test
    fun theWaitingCardNamesTheApproverAndHoldsTheAskLink() {
        // ApplicantWaiting.md:5, :11 — the member whose approval is in play,
        // never the role inviter; the ask link whole with its caption.
        var putAway = 0
        render(applicant(awaiting()), onPutAway = { putAway++ })
        compose.onNodeWithTag("feed.application.title").assertTextEquals("All set — waiting on @mira")
        compose.onNodeWithText("inviter", substring = true).assertDoesNotExist()
        compose.onNodeWithTag("feed.application.link.address")
            .assertTextEquals("https://cogra.social/vouch/5d9e7a41-b062-4c38-8e5f-1a4703cbd926")
        compose.onNodeWithTag("feed.application.link.caption").assertTextEquals("It does not expire.")
        compose.onNodeWithContentDescription("Copy your ask link").assertExists()
        // :15 — Got it puts it away.
        compose.onNodeWithTag("feed.application.dismiss").performClick()
        assertThat(putAway).isEqualTo(1)
    }

    @Test
    fun aPutAwayWaitingCardLeavesTheBannerAreaQuiet() {
        render(applicant(awaiting(), putAway = true))
        compose.onNodeWithTag("feed.application").assertDoesNotExist()
    }

    @Test
    fun theWaitingCardWaitsForEveryOwedStep() {
        // ApplicantWaiting.md:3 — every owed step done.
        render(applicant(awaiting(emailVerified = false)))
        compose.onNodeWithTag("feed.application").assertDoesNotExist()
    }

    @Test
    fun theClosedCardStandsWhateverWasPutAwayOrOwed() {
        // ApplicantWaiting.md:19; ApplicantRejected.md:5-9 — titled by the
        // member who closed it, no way to put it away.
        render(applicant(awaiting(emailVerified = false), putAway = true, closed = true))
        compose.onNodeWithTag("feed.application.title").assertTextEquals("@mira closed your application")
        compose.onNodeWithTag("feed.application.link.label")
            .assertTextEquals("Ask someone you know to vouch for you")
        compose.onNodeWithTag("feed.application.dismiss").assertDoesNotExist()
    }

    @Test
    fun theProfileCardSaysItInTheProfilesWordsAndIsNeverPutAway() {
        // ProfileApplicant.md:5, :9, :14.
        render(applicant(awaiting(), putAway = true), surface = ApplicationSurface.PROFILE)
        compose.onNodeWithTag("profile.application.title").assertTextEquals("Waiting on @mira")
        compose.onNodeWithTag("profile.application.link.caption")
            .assertTextEquals(
                "It does not expire. Anyone who holds your ask can let you in — the first vouch lands it.",
            )
        compose.onNodeWithTag("profile.application.dismiss").assertDoesNotExist()
    }

    @Test
    fun landingRendersItsStatusLine() {
        render(applicant(RegistrationProgress.AwaitingLanding))
        compose.onNodeWithTag("feed.application").assertExists()
    }

    @Test
    fun applicantErrorsRender() {
        render(applicant(RegistrationProgress.RejectedByDevice("seal mismatch")))
        compose.onNodeWithTag("home_application_rejected").assertExists()
    }
}

/** The colour a text node was laid out in — what the reader sees. */
private fun SemanticsNodeInteraction.ink() = mutableListOf<TextLayoutResult>().let { results ->
    fetchSemanticsNode().config[SemanticsActions.GetTextLayoutResult].action?.invoke(results)
    results.single().layoutInput.style.color
}
