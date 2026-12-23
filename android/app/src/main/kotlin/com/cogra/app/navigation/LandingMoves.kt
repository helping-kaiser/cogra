// How a link's landing leaves: back to what the link found, on to the page its
// way on names, or out to the mail (design/readme.md §4, *Navigation*).

package com.cogra.app.navigation

import android.app.Activity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavController
import androidx.navigation.NavDestination.Companion.hasRoute

/** The current screen goes and SignIn stands in its place — never a second sign-in on top of one. */
internal fun ShellScope.backToSignIn() {
    navController.popBackStack()
    if (navController.currentBackStackEntry?.destination?.hasRoute(Login::class) != true) {
        navController.navigate(Login)
    }
}

/**
 * Sign-in after a taken reset, which signed every device out, this one
 * included (ResetNew.md:35): with a session's screens beneath, sign-in opens
 * alone, so its Back never reaches what the ended session left.
 */
internal fun ShellScope.signInAfterReset() {
    if (signedIn != true) return backToSignIn()
    navController.startOnSignIn()
}

/** Opens the app afresh on the signed-out landing: the whole stack goes, and every tab's left stack with it. */
internal fun NavController.startOnSignIn() {
    navigate(Login) { popUpTo(0) { inclusive = true } }
    forgetLeftStacks()
}

/**
 * Whether [entry], the landing in front, was opened by the link that opened
 * the app, so that nothing of the reader's stands beneath it. A landing on top
 * of a running app says so itself ([openedOnTopKey]); one the shell brought
 * back after a sign-in stands over Feed's root.
 */
internal fun ShellScope.openedCold(entry: NavBackStackEntry): Boolean =
    !entry.openedOnTop() && navController.previousBackStackEntry?.destination.tab() == null

internal fun NavBackStackEntry.openedOnTop(): Boolean = savedStateHandle[openedOnTopKey.name] ?: openedOnTopKey.absent

/** [openedCold] as it stood when the landing came to the front: a landing leaving the stack does not ask again. */
@Composable
internal fun ShellScope.rememberOpenedCold(entry: NavBackStackEntry): Boolean = remember(entry) { openedCold(entry) }

/**
 * Opens [route] in the place of the landing [entry], over whatever that landing
 * stood over. A landing that has already given way opens nothing: asked twice,
 * a second [route] would stand beneath the first, where Back finds it.
 */
internal fun ShellScope.replaceLanding(entry: NavBackStackEntry, route: Any) {
    if (navController.currentBackStackEntry?.id != entry.id) return
    val onTop = entry.openedOnTop()
    navController.navigate(route) { popUpTo(entry.destination.id) { inclusive = true } }
    if (onTop) navController.reportToCurrent(openedOnTopKey, true)
}

/**
 * System Back on a mailed link's landing (jakob 2026-12-22). Over a running
 * app the landing closes onto that app as it stood, and the task stays. A link
 * that opened the app leaves with the task, back to wherever the mail was
 * opened from; what stands beneath is then what the next open of the app
 * shows: for a session, Feed's root, where app-open lands for it, and never
 * sign-in.
 */
internal fun ShellScope.leaveToTheMail(entry: NavBackStackEntry, activity: Activity?) {
    if (!openedCold(entry)) {
        navController.popBackStack()
        return
    }
    if (signedIn == true) navController.startOnFeedRoot() else navController.popBackStack()
    activity?.moveTaskToBack(true)
}

/** A landing's way back: the state it opened over; cold, the feed's root. */
internal fun ShellScope.leaveLanding(entry: NavBackStackEntry) {
    if (openedCold(entry)) {
        navController.startOnFeedRoot()
    } else {
        navController.popBackStack()
    }
}

/**
 * A landing's way on into a settings page, the landing leaving the stack.
 *
 * Over a running app the page opens on the state the link found it in
 * (design/readme.md §4, *Navigation* — the layer law). Cold, it opens over the
 * reader's own profile, the gear's home, with Feed's root under that: back
 * lands on the owning tab's root, then Feed's, then leaves.
 */
internal fun ShellScope.openFromLanding(entry: NavBackStackEntry, route: Any) {
    if (openedCold(entry)) {
        navController.startOnFeedRoot()
        navController.selectTab(TopLevelTab.PROFILE, onReselect = {})
    } else {
        navController.popBackStack()
    }
    navController.navigate(route)
}
