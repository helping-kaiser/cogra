// WHERE A RESTORE RETURNS (Restore.md:3, :39; AvatarSeal.md:61;
// ProfileEditSeal.md:69; jakob 2026-12-16, round 88 point 9): to where it
// began, save a profile seal, which leaves with it, so the profile the change
// was begun from stands again and hears the restore.
//
// HiltTestActivity rather than createComposeRule()'s bare ComponentActivity:
// testDebug's robolectric.properties runs the whole source set under
// HiltTestApplication, so the module's Compose host is the Hilt one.

package com.cogra.app.navigation

import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.compose.ComposeNavigator
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.testing.TestNavHostController
import com.cogra.app.HiltTestActivity
import com.google.common.truth.Truth.assertThat
import dagger.hilt.android.testing.HiltAndroidRule
import dagger.hilt.android.testing.HiltAndroidTest
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
@HiltAndroidTest
class RestoreReturnTest {

    @get:Rule(order = 0)
    val hilt = HiltAndroidRule(this)

    @get:Rule(order = 1)
    val compose = createAndroidComposeRule<HiltTestActivity>()

    private lateinit var navController: TestNavHostController

    private fun host() {
        compose.setContent {
            navController = TestNavHostController(LocalContext.current).apply {
                navigatorProvider.addNavigator(ComposeNavigator())
            }
            NavHost(navController = navController, startDestination = Profile()) {
                composable<Profile> {}
                composable<ProfileEdit> {}
                composable<AvatarFlow> {}
                composable<EditComment> {}
                composable<Restore> {}
            }
        }
        compose.waitForIdle()
    }

    private fun go(route: Any) {
        compose.runOnIdle { navController.navigate(route) }
        compose.waitForIdle()
    }

    private fun leave() {
        compose.runOnIdle { navController.leaveRestore() }
        compose.waitForIdle()
    }

    private fun current() = checkNotNull(navController.currentBackStackEntry)

    @Test
    fun aProfileEditSealsRestoreReturnsToTheProfileNeverTheSeal() {
        host()
        go(ProfileEdit)
        go(Restore)
        leave()
        assertThat(current().destination.hasRoute<Profile>()).isTrue()
        assertThat(current().savedStateHandle.get<Boolean>(actorRestoredKey.name)).isTrue()
    }

    @Test
    fun theAvatarSealsRestoreReturnsToTheProfileNeverTheSeal() {
        host()
        go(AvatarFlow(uri = "content://picked", fromEdit = false))
        go(Restore)
        leave()
        assertThat(current().destination.hasRoute<Profile>()).isTrue()
    }

    @Test
    fun anyOtherRestoreReturnsToWhereItBegan() {
        host()
        go(EditComment(commentId = "c1", parentTitle = "Salt maps"))
        go(Restore)
        leave()
        assertThat(current().destination.hasRoute<EditComment>()).isTrue()
    }
}
