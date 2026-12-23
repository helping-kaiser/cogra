// Where an accepted Terms version leaves the reader (TermsAccept.md:15): at the
// door the page was opened from, under one `Terms accepted.`, and never moved a
// second time after going back themselves.

package com.cogra.app.navigation

import android.os.Looper
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.ExperimentalTestApi
import androidx.compose.ui.test.assertContentDescriptionEquals
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performFirstLinkClick
import androidx.compose.ui.test.performScrollTo
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.ScriptedAccountRepository
import com.cogra.core.designsystem.v2.atom.LegalDoorPage
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.UserProfile
import com.cogra.domain.legal.LegalText
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ScriptedLegalDocumentRepository
import com.cogra.feature.legal.LegalDoor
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
import java.io.IOException
import javax.inject.Inject

@OptIn(ExperimentalTestApi::class)
@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
class TermsAcceptNavigationTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var tokens: FakeTokenStore

    @Inject lateinit var identity: FakeIdentityStore

    @Inject lateinit var account: ScriptedAccountRepository

    @Inject lateinit var legal: ScriptedLegalDocumentRepository

    private lateinit var navController: TestNavHostController

    private val held = CompletableDeferred<Outcome<Unit>>()

    /** A signed-in member version 2 waits for, on the feed. */
    @Before
    fun setUp() {
        hilt.inject()
        runBlocking { tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1")) }
        identity.seed = ActorKey.generate().seed()
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
        legal.waits(2, "The announced text")
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
        waitForRoute<Feed>()
    }

    private inline fun <reified T : Any> onRoute() =
        navController.currentBackStackEntry?.destination?.hasRoute<T>() == true

    /** The answer lands from another thread, and only an idle pass runs the main looper it is posted to. */
    private inline fun <reified T : Any> waitForRoute() = compose.waitUntil(timeoutMillis = 30_000) {
        compose.waitForIdle()
        onRoute<T>()
    }

    private fun waitForTag(tag: String) = compose.waitUntil(timeoutMillis = 30_000) {
        compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
    }

    private fun open(route: Any) {
        compose.runOnUiThread { navController.navigate(route) }
        compose.waitForIdle()
    }

    private fun openFromSettings() {
        open(Settings)
        waitForTag("settings.about.terms")
        compose.onNodeWithTag("settings.about.terms").performScrollTo().performClick()
        waitForTag("terms.text.consent")
    }

    private fun accept() = compose.onNodeWithTag("terms.text.consent").performScrollTo().performClick()

    /** Time for an answer to reach the page, frame by frame, when what is held is that nothing follows it. */
    private fun letTheAnswerLand() = repeat(FRAMES_FOR_THE_ANSWER) {
        Thread.sleep(MILLIS_BETWEEN_THREADS)
        shadowOf(Looper.getMainLooper()).idle()
        compose.mainClock.advanceTimeByFrame()
    }

    private fun waitForTheWord() =
        compose.waitUntilAtLeastOneExists(hasText("Terms accepted."), timeoutMillis = 30_000)

    private fun theWordStands() = compose.onAllNodes(hasText("Terms accepted.")).fetchSemanticsNodes().isNotEmpty()

    @Test
    fun anAcceptanceReturnsToSettingsWhichSaysSoOnce() {
        openFromSettings()
        accept()
        waitForRoute<Settings>()
        waitForTheWord()
        assertThat(legal.accepted).containsExactly(2)
        // Settings' own snackbar, consumed; the shell has nothing to add.
        compose.onNodeWithTag("settings_snackbar", useUnmergedTree = true).assertExists()
        assertThat(compose.onAllNodesWithTag("shell_snackbar").fetchSemanticsNodes()).isEmpty()
        assertThat(navController.currentBackStackEntry?.savedStateHandle?.get<String?>(settingsNoticeKey.name)).isNull()
    }

    @Test
    fun theBackArrowAcceptsNothing() {
        openFromSettings()
        compose.onNodeWithTag("terms.header.back").assertContentDescriptionEquals("Back to settings").performClick()
        waitForRoute<Settings>()
        compose.waitForIdle()
        assertThat(legal.accepted).isEmpty()
        assertThat(theWordStands()).isFalse()
    }

    @Test
    fun goingBackWhileItIsSentIsTheOnlyReturnAndTheWordStillComes() {
        legal.acceptance = { held.await() }
        openFromSettings()
        accept()
        compose.onNodeWithTag("terms.header.back").performClick()
        waitForRoute<Settings>()
        waitForTag("settings.header")
        compose.waitForIdle()
        assertThat(theWordStands()).isFalse()
        held.complete(Outcome.Success(Unit))
        waitForTheWord()
        assertThat(onRoute<Settings>()).isTrue()
    }

    // Back pressed, its transition still running: the page is composed, so its
    // own return must not take Settings away as well.
    @Test
    fun anAnswerThatLandsWhileBackPlaysOutTakesNoSecondStep() {
        legal.acceptance = { held.await() }
        openFromSettings()
        accept()
        compose.waitForIdle()
        compose.mainClock.autoAdvance = false
        compose.runOnUiThread { compose.activity.onBackPressedDispatcher.onBackPressed() }
        compose.mainClock.advanceTimeByFrame()
        assertThat(onRoute<Settings>()).isTrue()
        held.complete(Outcome.Success(Unit))
        letTheAnswerLand()
        compose.mainClock.autoAdvance = true
        waitForTheWord()
        assertThat(onRoute<Settings>()).isTrue()
    }

    @Test
    fun aFailureAfterGoingBackFollowsNobody() {
        legal.acceptance = { held.await() }
        openFromSettings()
        accept()
        compose.onNodeWithTag("terms.header.back").performClick()
        waitForRoute<Settings>()
        held.complete(Outcome.Failed(IOException("offline")))
        letTheAnswerLand()
        assertThat(onRoute<Settings>()).isTrue()
        assertThat(theWordStands()).isFalse()
    }

    // TermsAccept.md:47 (jakob 2026-12-23, M1): the form can stand over a
    // signed-in account (Join.md:7), and its page is the form's all the same.
    @Test
    fun theJoinFormsTermsAreTheVersionInForceWithNothingToAccept() {
        open(Join("0b54c8ea-9f10-4c4e-8d67-2a1f3f6de901", "mira", "Mira Voss"))
        waitForTag("join.handle.input")
        open(Terms(LegalDoor.JOIN))
        waitForTag("terms.text")
        compose.onNode(hasText("Words."), useUnmergedTree = true).assertExists()
        compose.onNodeWithTag("terms.text.consent").assertDoesNotExist()
        compose.onNodeWithTag("terms.header.back").assertContentDescriptionEquals("Back").performClick()
        waitForRoute<Join>()
        assertThat(legal.accepted).isEmpty()
    }

    // Terms.md:83, Privacy.md:85, Imprint.md:53: the trip that began at the
    // form is the form's to its end, by a link in the text and by the line of
    // doors alike, with an account signed in behind it.
    @Test
    fun theTripFromTheJoinFormNeverMeetsAccept() {
        legal.answer = { Outcome.Success(listOf(LegalText("en", "[The Terms](/terms) say more."))) }
        open(Join("0b54c8ea-9f10-4c4e-8d67-2a1f3f6de901", "mira", "Mira Voss"))
        waitForTag("join.handle.input")
        open(PrivacyPolicy(LegalDoor.JOIN))
        waitForTag("privacy.text")
        compose.onNode(hasText("The Terms say more."), useUnmergedTree = true).performFirstLinkClick()
        waitForTag("terms.text")
        compose.onNodeWithTag("terms.text.consent").assertDoesNotExist()

        compose.waitForIdle()
        compose.runOnUiThread { navController.openFromLegalDoors(LegalDoorPage.IMPRINT) }
        waitForTag("imprint.text")
        compose.waitForIdle()
        compose.runOnUiThread { navController.openFromLegalDoors(LegalDoorPage.TERMS) }
        waitForRoute<Terms>()
        waitForTag("terms.text")
        compose.onNodeWithTag("terms.text.consent").assertDoesNotExist()
        assertThat(legal.accepted).isEmpty()
    }

    // The Terms opened from the Privacy Policy's text ask as from any door but
    // the join form's; the page beneath has nothing left to ask.
    @Test
    fun anAcceptanceOnTheTermsOpenedFromThePrivacyPolicyReturnsThere() {
        legal.answer = { Outcome.Success(listOf(LegalText("en", "[The Terms](/terms) say more."))) }
        openFromSettings()
        open(PrivacyPolicy(LegalDoor.LEGAL_PAGE))
        waitForTag("privacy.text")
        compose.onNode(hasText("The Terms say more."), useUnmergedTree = true).performFirstLinkClick()
        waitForTag("terms.text.consent")
        compose.onNodeWithTag("terms.header.back").assertContentDescriptionEquals("Back")
        accept()
        waitForRoute<PrivacyPolicy>()
        waitForTheWord()
        compose.onNodeWithTag("privacy.header.back").performClick()
        waitForRoute<Terms>()
        waitForTag("terms.text")
        compose.onNodeWithTag("terms.text.consent").assertDoesNotExist()
    }

    private companion object {
        const val FRAMES_FOR_THE_ANSWER = 5
        const val MILLIS_BETWEEN_THREADS = 20L
    }
}
