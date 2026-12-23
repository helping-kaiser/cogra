// WHAT THE SHELL KEEPS OF ONE ACCOUNT, MET BY THE NEXT READER, on the app's own
// graph and its own ways of ending a session: the bell's dot and the marks it
// still owes (`NotificationBell`), the targets of picks just signed
// (`StanceSignals`), the deletion standing (`AccountDeletionState`) and an
// acceptance nothing has said yet (`TermsAcceptance`).

package com.cogra.app.navigation

import android.os.Looper
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onFirst
import androidx.compose.ui.test.performSemanticsAction
import androidx.lifecycle.Lifecycle
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.ScriptedAccountRepository
import com.cogra.app.di.ScriptedContentRepository
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountDeletionPath
import com.cogra.domain.AccountState
import com.cogra.domain.AuthTokens
import com.cogra.domain.FieldStatus
import com.cogra.domain.ModeratedField
import com.cogra.domain.Outcome
import com.cogra.domain.ReaderStanding
import com.cogra.domain.UserProfile
import com.cogra.domain.deletion.AccountDeletion
import com.cogra.domain.deletion.AccountDeletionState
import com.cogra.domain.deletion.DeletionStanding
import com.cogra.domain.identity.EndLocalSession
import com.cogra.domain.identity.LockedSignOut
import com.cogra.domain.identity.SignOut
import com.cogra.domain.legal.TermsAcceptance
import com.cogra.domain.notifications.Notification
import com.cogra.domain.notifications.NotificationActor
import com.cogra.domain.notifications.NotificationBell
import com.cogra.domain.notifications.NotificationKind
import com.cogra.domain.notifications.NotificationPage
import com.cogra.domain.repo.BorrowedStanceRepository
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.signing.WriteSigner
import com.cogra.domain.stance.KeptPickStore
import com.cogra.domain.stance.StanceAttempts
import com.cogra.domain.stance.StanceSignals
import com.cogra.domain.stance.StanceStanding
import com.cogra.domain.stance.StanceTarget
import com.cogra.domain.testing.FakeDeviceLockRepository
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.RecordingNotificationsRepository
import com.cogra.domain.testing.ScriptedAccountDeletionRepository
import com.cogra.domain.testing.ScriptedLegalDocumentRepository
import com.cogra.domain.testing.ThrowingStanceRepository
import com.cogra.domain.testing.testPost
import com.cogra.feature.legal.LegalDoor
import com.cogra.feature.stance.StanceControlRoute
import com.cogra.feature.stance.StanceViewModel
import com.google.common.truth.Truth.assertThat
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.IOException
import java.time.Instant
import javax.inject.Inject

@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "w411dp-h1200dp")
class AccountStatesEndWithSessionTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var tokens: FakeTokenStore

    @Inject lateinit var identity: FakeIdentityStore

    @Inject lateinit var locks: FakeDeviceLockRepository

    @Inject lateinit var account: ScriptedAccountRepository

    @Inject lateinit var content: ScriptedContentRepository

    @Inject lateinit var notifications: RecordingNotificationsRepository

    @Inject lateinit var deletions: ScriptedAccountDeletionRepository

    @Inject lateinit var legal: ScriptedLegalDocumentRepository

    @Inject lateinit var signOut: SignOut

    @Inject lateinit var endLocalSession: EndLocalSession

    @Inject lateinit var bell: NotificationBell

    @Inject lateinit var signals: StanceSignals

    @Inject lateinit var deletion: AccountDeletionState

    @Inject lateinit var acceptance: TermsAcceptance

    @Inject lateinit var signer: WriteSigner

    @Inject lateinit var writes: WriteRepository

    @Inject lateinit var kept: KeptPickStore

    @Inject lateinit var standing: ReaderStanding

    @Inject lateinit var borrowed: BorrowedStanceRepository

    @Inject lateinit var attempts: StanceAttempts

    private lateinit var navController: TestNavHostController

    @Before
    fun inject() {
        hilt.inject()
        identity.seed = ActorKey.generate().seed()
        locks.sessionAccount = "u1"
        content.listing = listOf(testPost("p1"))
    }

    // The marks still owed (NotificationBell).

    @Test
    fun theNextAccountSendsNoMarkOfTheLastOneAfterASignOut() {
        theFirstAccountOwesItsMarks()
        runBlocking { signOut.signOut() }
        theNextAccountSignsIn()
        opensTheListAndSendsOnlyItsOwnMark()
    }

    @Test
    fun theNextAccountSendsNoMarkOfTheLastOneAfterAKeepLockedSignOut() {
        theFirstAccountOwesItsMarks()
        assertThat(runBlocking { signOut.signOutKeepingLocked() }).isEqualTo(LockedSignOut.SignedOut)
        theNextAccountSignsIn()
        opensTheListAndSendsOnlyItsOwnMark()
    }

    @Test
    fun theNextAccountSendsNoMarkOfTheLastOneAfterASessionEndedElsewhere() {
        theFirstAccountOwesItsMarks()
        runBlocking { endLocalSession.end() }
        theNextAccountSignsIn()
        opensTheListAndSendsOnlyItsOwnMark()
    }

    /** `Create account` over the signed-in state: the switch, then the app from Feed's root (Join.md:59). */
    @Test
    fun theNextAccountSendsNoMarkOfTheLastOneAfterASwitch() {
        theFirstAccountOwesItsMarks()
        theDeviceSwitches()
        opensTheListAndSendsOnlyItsOwnMark()
    }

    /** A refresh keeps the account, so what it owes still goes at the next checkpoint. */
    @Test
    fun aTokenRefreshKeepsTheMarksOwed() {
        theFirstAccountOwesItsMarks()
        runBlocking { tokens.save(AuthTokens("access2", "refresh2", "u1")) }
        go(Notifications())
        compose.waitUntil("the owed marks go", WAIT) { notifications.reads == listOf(OWED_ROW) }
        assertThat(notifications.seen).contains(OWED_THROUGH)
    }

    // The bell's dot (NotificationBell; FeedUnread.md:3). The next account's own
    // ask gets no answer, so what stands is what was left.

    @Test
    fun theNextAccountsBellCarriesNoDotOfTheLastOneAfterASignOut() {
        theFirstAccountsBellIsLit()
        runBlocking { signOut.signOut() }
        theNextAccountSignsIn()
        assertThat(shows(DOT)).isFalse()
    }

    @Test
    fun theNextAccountsBellCarriesNoDotOfTheLastOneAfterASwitch() {
        theFirstAccountsBellIsLit()
        theDeviceSwitches()
        assertThat(shows(DOT)).isFalse()
    }

    // The picks just signed (StanceSignals; PadPendingReview.md:21). The next
    // account's own standing gets no answer.

    @Test
    fun theNextAccountsOpinionDoesNotSettleForTheLastOneAfterASignOut() {
        theFirstAccountSignedAKeptPick()
        runBlocking { signOut.signOut() }
        runBlocking { tokens.save(AuthTokens("access", "refresh", "u2")) }
        itsOpinionControlSettlesNothing()
    }

    @Test
    fun theNextAccountsOpinionDoesNotSettleForTheLastOneAfterASwitch() {
        theFirstAccountSignedAKeptPick()
        runBlocking { tokens.save(AuthTokens("access", "refresh", "u2")) }
        itsOpinionControlSettlesNothing()
    }

    // The deletion standing (AccountDeletionState; FeedDeleting.md:3). The next
    // account's own read gets no answer.

    @Test
    fun theNextAccountWearsNoDeletionBandOfTheLastOneAfterASignOut() {
        theFirstAccountIsInItsGrace(Instant.now().plusSeconds(GRACE_SECONDS))
        runBlocking { signOut.signOut() }
        deletions.standing = Outcome.Failed(IOException("offline"))
        theNextAccountSignsIn()
        assertThat(shows(DELETION_BAND)).isFalse()
    }

    @Test
    fun theNextAccountWearsNoDeletionBandOfTheLastOneAfterASwitch() {
        theFirstAccountIsInItsGrace(Instant.now().plusSeconds(GRACE_SECONDS))
        deletions.standing = Outcome.Failed(IOException("offline"))
        theDeviceSwitches()
        assertThat(shows(DELETION_BAND)).isFalse()
    }

    /** The deadline that passed was the last account's: this one's sign-out is a sign-out (FeedDeleting.md:23). */
    @Test
    fun theNextAccountsSignOutIsNotTheLastOnesDeletion() {
        theFirstAccountIsInItsGrace(Instant.now().minusSeconds(1))
        deletions.standing = Outcome.Failed(IOException("offline"))
        theDeviceSwitches()
        locks.sessionAccount = "u2"
        runBlocking { signOut.signOut() }
        compose.waitUntil("the session's end lands", WAIT) { shows(SIGNED_OUT) || reads(DELETED) }
        assertThat(reads(DELETED)).isFalse()
    }

    // An acceptance not yet said (TermsAcceptance; TermsAccept.md:15): the answer
    // came with the app off the screen, where nothing can say it.

    @Test
    fun theWordWaitsForTheAccountThatAccepted() {
        theFirstAccountAcceptedWithTheAppOffTheScreen()
        compose.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
        compose.waitUntil("the word comes", WAIT) { reads(ACCEPTED) }
    }

    @Test
    fun aGuestIsNotToldOfTheLastAccountsAcceptance() {
        theFirstAccountAcceptedWithTheAppOffTheScreen()
        runBlocking { endLocalSession.end() }
        follow { !acceptance.unsaid.value }
        compose.activityRule.scenario.moveToState(Lifecycle.State.RESUMED)
        var told = false
        compose.waitUntil("the session's end lands", WAIT) {
            told = told || reads(ACCEPTED)
            shows(SIGNED_OUT)
        }
        repeat(FRAMES) {
            compose.waitForIdle()
            told = told || reads(ACCEPTED)
            compose.mainClock.advanceTimeByFrame()
        }
        assertThat(told).isFalse()
    }

    private fun theFirstAccountOwesItsMarks() {
        startAs("u1")
        // Down for the seen mark, for the read mark, and for the seen mark the read mark's flush retries.
        repeat(2) { notifications.seenAnswers += Outcome.Failed(IOException("down")) }
        notifications.readAnswers += Outcome.Failed(IOException("down"))
        runBlocking {
            bell.markSeen(OWED_THROUGH)
            bell.markRead(OWED_ROW)
        }
        assertThat(bell.owed()).isEqualTo(OWED_THROUGH to listOf(OWED_ROW))
        notifications.seen.clear()
        notifications.reads.clear()
    }

    private fun opensTheListAndSendsOnlyItsOwnMark() {
        notifications.pages[null] = Outcome.Success(
            NotificationPage(listOf(row("own", OWN_NEWEST)), endCursor = null, hasNextPage = false),
        )
        go(Notifications())
        compose.waitUntil("its own mark goes", WAIT) { OWN_NEWEST in notifications.seen }
        assertThat(notifications.seen).containsExactly(OWN_NEWEST)
        assertThat(notifications.reads).isEmpty()
    }

    private fun theFirstAccountsBellIsLit() {
        notifications.bellAnswers += Outcome.Success(true)
        startAs("u1")
        waitFor(DOT)
        repeat(ASKS) { notifications.bellAnswers += Outcome.Failed(IOException("offline")) }
    }

    private fun theFirstAccountSignedAKeptPick() {
        runBlocking { tokens.save(AuthTokens("access", "refresh", "u1")) }
        // The store follows the session from a thread of its own; it has to have met this account.
        Thread.sleep(MEETS_MS)
        signals.markSettling(listOf(TARGET))
    }

    private fun itsOpinionControlSettlesNothing() {
        follow { signals.settling.value.isEmpty() }
        val offline = object : ThrowingStanceRepository() {
            var asked = 0

            override suspend fun standing(target: StanceTarget, includePending: Boolean): Outcome<StanceStanding> {
                asked++
                return Outcome.Failed(IOException("offline"))
            }
        }
        val holder = StanceViewModel(
            offline, signer, identity, signals, account, kept, standing, borrowed, tokens, writes, attempts,
        )
        compose.setContent { StanceControlRoute(TARGET, testTagPrefix = "next", viewModel = holder) }
        compose.waitUntil("its standing is asked", WAIT) { offline.asked > 0 }
        compose.waitForIdle()
        assertThat(shows("next_stance_pending")).isFalse()
    }

    private fun theFirstAccountIsInItsGrace(until: Instant) {
        deletions.standing = Outcome.Success(
            DeletionStanding(AccountDeletionPath.BY_LINK, AccountDeletion(until, includesContent = false)),
        )
        startAs("u1")
        waitFor(DELETION_BAND)
    }

    private fun theFirstAccountAcceptedWithTheAppOffTheScreen() {
        val held = CompletableDeferred<Outcome<Unit>>()
        legal.waits(2, "The announced text")
        legal.acceptance = { held.await() }
        startAs("u1")
        go(Terms(LegalDoor.SETTINGS))
        tap("terms.text.consent")
        tap("terms.header.back")
        compose.waitUntil("the page is left", WAIT) { !shows("terms.text.consent") }
        compose.waitForIdle()
        compose.activityRule.scenario.moveToState(Lifecycle.State.CREATED)
        held.complete(Outcome.Success(Unit))
        follow { acceptance.unsaid.value }
        assertThat(acceptance.unsaid.value).isTrue()
    }

    private fun startAs(id: String) {
        account.profile = member(id)
        runBlocking { tokens.save(AuthTokens("access", "refresh", id)) }
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
        waitFor(BELL)
    }

    /** From the signed-out state; the phase lands it on Feed's root. */
    private fun theNextAccountSignsIn() {
        waitFor(SIGNED_OUT)
        account.profile = member("u2")
        runBlocking { tokens.save(AuthTokens("access", "refresh", "u2")) }
        waitFor(BELL)
        compose.waitForIdle()
    }

    private fun theDeviceSwitches() {
        account.profile = member("u2")
        runBlocking { tokens.save(AuthTokens("access", "refresh", "u2")) }
        follow {
            bell.owed() == (null to emptyList<String>()) && !bell.lit.value && deletion.standing.value == null
        }
        compose.runOnIdle { navController.startOnFeedRoot() }
        compose.waitForIdle()
        waitFor(BELL)
    }

    /**
     * The stores watch the session from a thread of the app's own: a moment for
     * them to follow it. It fails nothing by itself; the screen does.
     */
    private fun follow(done: () -> Boolean) {
        val until = System.nanoTime() + FOLLOW_NANOS
        while (!done() && System.nanoTime() < until) {
            shadowOf(Looper.getMainLooper()).idle()
            Thread.sleep(FOLLOW_STEP_MS)
        }
    }

    private fun go(route: Any) {
        compose.runOnIdle { navController.navigate(route) }
        compose.waitForIdle()
    }

    private fun shows(tag: String): Boolean =
        compose.onAllNodes(hasTestTag(tag), useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()

    private fun reads(words: String): Boolean =
        compose.onAllNodes(hasText(words)).fetchSemanticsNodes().isNotEmpty()

    private fun waitFor(tag: String) = compose.waitUntil("$tag shows", WAIT) { shows(tag) }

    private fun tap(tag: String) {
        waitFor(tag)
        compose.onAllNodes(hasTestTag(tag), useUnmergedTree = true).onFirst()
            .performSemanticsAction(SemanticsActions.OnClick)
        compose.waitForIdle()
    }

    private fun member(id: String) = UserProfile(id, id, null, AccountState.MEMBER, true, invitedBy = null)

    private fun row(id: String, at: Instant) = Notification(
        id = id,
        kind = NotificationKind.COMMENT,
        createdAt = at,
        readAt = null,
        actor = NotificationActor("u-ada", "ada", ModeratedField("ada", FieldStatus.NORMAL), null),
        subject = null,
        context = null,
        pair = null,
        applicationId = null,
    )

    private companion object {
        const val WAIT = 30_000L
        const val FOLLOW_NANOS = 2_000_000_000L
        const val FOLLOW_STEP_MS = 10L
        const val MEETS_MS = 200L
        const val FRAMES = 10
        const val ASKS = 5
        const val GRACE_SECONDS = 6 * 86_400L + 600
        const val OWED_ROW = "owed"
        val OWED_THROUGH: Instant = Instant.parse("2026-10-14T12:00:00Z")

        /** Older than what the last account owed, so a mark of its own is told from the other's. */
        val OWN_NEWEST: Instant = Instant.parse("2026-10-14T10:00:00Z")
        val TARGET = StanceTarget.Node("p1")
        const val SIGNED_OUT = "login_browse"
        const val BELL = "feed.band.bell"
        const val DOT = "feed.band.bell.dot"
        const val DELETION_BAND = "feed.deletionBand"
        const val DELETED = "Your account is deleted."
        const val ACCEPTED = "Terms accepted."
    }
}
