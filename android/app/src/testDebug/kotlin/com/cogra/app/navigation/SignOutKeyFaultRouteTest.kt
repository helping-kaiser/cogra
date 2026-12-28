// THE SIGN-OUT ASK IS TOLD WHAT ITS OWN KEY STEP SAYS (SignOutConfirm.md:69),
// walked on the real NavHost from the two places that raise it: Settings' row
// and the frozen screen. Where the step says the kept key is not given, the
// body stands without its first sentence; in every other state it stands
// whole. The dialog's own words beside a hosted step are SignOutKeyFaultTest's.

package com.cogra.app.navigation

import android.hardware.biometrics.BiometricManager
import androidx.activity.ComponentDialog
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithTag
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.testing.TestNavHostController
import com.cogra.app.HiltTestActivity
import com.cogra.app.di.ScriptedAccountRepository
import com.cogra.app.di.ScriptedProfileRepository
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.AuthTokens
import com.cogra.domain.UserProfile
import com.cogra.domain.freeze.AccountFreeze
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.InMemoryAccountFreezeStore
import com.cogra.domain.testing.testProfile
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.shadow.api.Shadow
import org.robolectric.shadows.ShadowBiometricManager
import org.robolectric.shadows.ShadowDialog
import javax.inject.Inject

@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
class SignOutKeyFaultRouteTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var tokens: FakeTokenStore

    @Inject lateinit var identity: FakeIdentityStore

    @Inject lateinit var freezes: InMemoryAccountFreezeStore

    @Inject lateinit var account: ScriptedAccountRepository

    @Inject lateinit var profiles: ScriptedProfileRepository

    private lateinit var navController: TestNavHostController

    /** A member who asked this phone to forget, with the only copy of an unbacked key here. */
    @Before
    fun signedIn() {
        hilt.inject()
        // A phone with no lock: the one unlock a test can answer without the system's own prompt.
        Shadow.extract<ShadowBiometricManager>(compose.activity.getSystemService(BiometricManager::class.java))
            .setCanAuthenticate(false)
        runBlocking { tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1")) }
        identity.seed = ActorKey.generate().seed()
        identity.forgetOnSignOut = true
        profiles.profile = testProfile(id = "u1", handle = "jakob")
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
    }

    private fun render() = compose.setContent {
        navController = TestNavHostController(LocalContext.current).apply {
            navigatorProvider.addNavigator(ComposeNavigator())
        }
        CograNavGraph(navController = navController)
    }

    private fun inSettings() {
        render()
        compose.waitUntil(timeoutMillis = 30_000) {
            navController.currentBackStackEntry?.destination?.hasRoute<Feed>() == true
        }
        compose.runOnUiThread { navController.navigate(Settings) }
        waitForTag(SETTINGS_LEAVE)
    }

    private fun onTheFrozenScreen() {
        runBlocking { freezes.record("u1", AccountFreeze.ORDINARY) }
        render()
        waitForTag("frozen.export.show.action")
    }

    private fun count(tag: String) = compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().size

    private fun waitForTag(tag: String) = compose.waitUntil(timeoutMillis = 30_000) { count(tag) > 0 }

    private fun press(tag: String) {
        waitForTag(tag)
        compose.onNodeWithTag(tag).performScrollTo().performClick()
    }

    /** The unlock behind [step]'s `Show my key`, passed over a kept key that will not open. */
    private fun unlockAKeyThatWillNotOpen(step: String) {
        identity.seedUnreadable = true
        press("$step.show.action")
        waitForTag("key_gate_continue")
        compose.onNodeWithTag("key_gate_continue").performClick()
        waitForTag("$step.fault")
    }

    private fun bodyReads(words: String) {
        compose.waitForIdle()
        compose.onNode(
            hasText(words) and hasAnyAncestor(hasTestTag("settings.dialog.body")),
            useUnmergedTree = true,
        ).assertExists()
    }

    @Test
    fun settingsAskOverAKeyThatWillNotOpenDropsTheFirstSentence() {
        inSettings()
        identity.seedUnreadable = true
        press(SETTINGS_LEAVE)
        waitForTag("$DIALOG_STEP.fault")
        bodyReads(REST)
    }

    @Test
    fun settingsAskDropsTheFirstSentenceOnceTheReadBehindTheUnlockFails() {
        inSettings()
        press(SETTINGS_LEAVE)
        waitForTag("$DIALOG_STEP.show.action")
        bodyReads(FIRST + REST)
        unlockAKeyThatWillNotOpen(DIALOG_STEP)
        bodyReads(REST)
    }

    /** The step's answer goes with the dialog: asked again over a key that opens, the body stands whole. */
    @Test
    fun settingsAskRaisedAgainReadsItsStepAnew() {
        inSettings()
        identity.seedUnreadable = true
        press(SETTINGS_LEAVE)
        waitForTag("$DIALOG_STEP.fault")
        compose.runOnUiThread {
            (ShadowDialog.getLatestDialog() as ComponentDialog).onBackPressedDispatcher.onBackPressed()
        }
        compose.waitUntil(timeoutMillis = 30_000) { count("settings.dialog.body") == 0 }
        identity.seedUnreadable = false
        press(SETTINGS_LEAVE)
        waitForTag("$DIALOG_STEP.show.action")
        bodyReads(FIRST + REST)
    }

    @Test
    fun theFrozenScreensAskOverAKeyThatWillNotOpenDropsTheFirstSentence() {
        onTheFrozenScreen()
        identity.seedUnreadable = true
        press("frozen.leave")
        waitForTag("$DIALOG_STEP.fault")
        bodyReads(REST)
    }

    /**
     * Two steps stand on the frozen screen, its own and the dialog's: the body
     * answers the dialog's alone, whatever the other one says.
     */
    @Test
    fun theFrozenScreensAskAnswersItsOwnStepAndNotTheScreens() {
        onTheFrozenScreen()
        unlockAKeyThatWillNotOpen("frozen.export")
        identity.seedUnreadable = false
        press("frozen.leave")
        waitForTag("$DIALOG_STEP.show.action")
        bodyReads(FIRST + REST)
        unlockAKeyThatWillNotOpen(DIALOG_STEP)
        bodyReads(REST)
    }

    private companion object {
        const val SETTINGS_LEAVE = "settings.leaving.leave"
        const val DIALOG_STEP = "settings.dialog.export"
        const val FIRST = "This app holds the only copy of your key. "
        const val REST = "Signing out leaves your key, your draft and any opinions you kept pending here, locked " +
            "until you sign in again. Erase them instead, and no one — including CoGra — can bring them back."
    }
}
