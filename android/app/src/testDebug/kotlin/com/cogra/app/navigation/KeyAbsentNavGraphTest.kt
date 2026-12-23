// Your key with the key elsewhere, through the real NavHost: `Restore the
// key` opens Restore, and the page it comes back to is the key's own
// (YourKeyAbsent.md:13, :17).

package com.cogra.app.navigation

import androidx.compose.ui.platform.LocalContext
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
import com.cogra.app.di.ScriptedSettingsRepository
import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.AuthTokens
import com.cogra.domain.UserProfile
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import com.google.common.truth.Truth.assertThat
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import kotlinx.coroutines.runBlocking
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import java.time.Instant
import javax.inject.Inject

@HiltAndroidTest
@RunWith(RobolectricTestRunner::class)
class KeyAbsentNavGraphTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    @Inject lateinit var tokens: FakeTokenStore

    @Inject lateinit var identity: FakeIdentityStore

    @Inject lateinit var account: ScriptedAccountRepository

    @Inject lateinit var settings: ScriptedSettingsRepository

    private lateinit var navController: TestNavHostController

    @Before
    fun inject() {
        hilt.inject()
    }

    private fun waitForTag(tag: String) = compose.waitUntil(timeoutMillis = 30_000) {
        compose.onAllNodesWithTag(tag, useUnmergedTree = true).fetchSemanticsNodes().isNotEmpty()
    }

    private fun gone(tag: String) = compose.onNodeWithTag(tag, useUnmergedTree = true).assertDoesNotExist()

    private fun openYourKey() {
        runBlocking { tokens.save(AuthTokens(accessToken = "access", refreshToken = "refresh", accountId = "u1")) }
        account.profile = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, invitedBy = null)
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            CograNavGraph(navController = navController)
        }
        compose.waitForIdle()
        compose.runOnUiThread { navController.navigate(KeyExport) }
        compose.waitForIdle()
    }

    @Test
    fun restoreOpensFromTheNoticeAndTheKeysPageComesBackBehindTheUnlock() {
        settings.keyBackupCreatedAt = Instant.EPOCH
        openYourKey()
        waitForTag("yourKey.notice.restore")
        compose.onNodeWithTag("yourKey.notice.restore").performScrollTo().performClick()
        compose.waitForIdle()
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<Restore>()).isTrue()

        identity.seed = ActorKey.generate().seed()
        compose.runOnUiThread { navController.leaveRestore() }
        waitForTag("key_export_reveal")
        assertThat(navController.currentBackStackEntry?.destination?.hasRoute<KeyExport>()).isTrue()
        gone("yourKey.notice")
        gone("yourKey.exportCard")
    }

    @Test
    fun anAccountWithoutABackupIsOfferedNoRestore() {
        openYourKey()
        waitForTag("key_absent_no_backup")
        gone("yourKey.notice.restore")
    }

    /** A kept key that will not open is not the key elsewhere: the line, and never the notice. */
    @Test
    fun aKeyThatWillNotOpenReadsItsLineAndNotTheNotice() {
        identity.seed = ActorKey.generate().seed()
        identity.seedUnreadable = true
        openYourKey()
        waitForTag("key_export_no_actor")
        gone("yourKey.notice")
        gone("key_export_reveal")
    }
}
