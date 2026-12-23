// The sign-in form with a scripted answer, on the real NavHost: the form, its
// view model and the whole of [LogIn] are the app's own, and only the server's
// word is the test's. The app's scripted session repository answers no sign-in.

package com.cogra.app.navigation

import androidx.compose.ui.test.junit4.ComposeTestRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.lifecycle.ViewModelProvider
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavHostController
import com.cogra.domain.AuthTokens
import com.cogra.domain.LoginGrant
import com.cogra.domain.Outcome
import com.cogra.domain.identity.DeviceLock
import com.cogra.domain.identity.LogIn
import com.cogra.domain.identity.SecurityNotices
import com.cogra.domain.store.IdentityStore
import com.cogra.domain.store.TokenStore
import com.cogra.domain.testing.ThrowingSessionRepository
import com.cogra.feature.auth.LoginViewModel
import kotlinx.coroutines.CompletableDeferred
import javax.inject.Inject

/** The app's own stores behind the scripted sign-in. */
internal class SignInParts @Inject constructor(
    val tokens: TokenStore,
    val identity: IdentityStore,
    val notices: SecurityNotices,
    val deviceLock: DeviceLock,
)

/** Every sign-in screen opened from here on signs [account] in, once [answers] has completed. */
internal fun NavHostController.scriptSignIn(
    parts: SignInParts,
    account: String,
    answers: CompletableDeferred<Unit> = CompletableDeferred(Unit),
) {
    val sessions = object : ThrowingSessionRepository() {
        override suspend fun logIn(email: String, password: String, deviceLabel: String?): Outcome<LoginGrant> {
            answers.await()
            return Outcome.Success(LoginGrant(AuthTokens("access", "refresh", account), reuseDetectedAt = null))
        }
    }
    val factory = viewModelFactory {
        initializer {
            LoginViewModel(LogIn(sessions, parts.tokens, parts.identity, parts.notices, parts.deviceLock))
        }
    }
    // The screen finds the view model its entry already holds: made here, before it first draws.
    addOnDestinationChangedListener { controller, destination, _ ->
        val entry = controller.currentBackStackEntry
        if (entry != null && destination.hasRoute<Login>()) {
            ViewModelProvider(entry, factory)[LoginViewModel::class.java]
        }
    }
}

/** Fills the sign-in form in front and presses Sign in. */
internal fun ComposeTestRule.pressSignIn() {
    onNodeWithTag("login_email").performScrollTo().performTextInput("sol@example.org")
    onNodeWithTag("signIn.password.input").performScrollTo().performTextInput("a strong password")
    onNodeWithTag("signIn.commit.action").performScrollTo().performClick()
}
