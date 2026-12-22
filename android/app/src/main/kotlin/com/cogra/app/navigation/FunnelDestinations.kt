// The entry funnel and the links' landings: the screens reached from outside
// the app, which no tab owns. A link that found the app running opened its
// landing on top of where the app stood, and leaving returns exactly there; one
// that opened the app has nothing beneath it ([ShellScope.openedCold]).

package com.cogra.app.navigation

import android.app.Activity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.ui.res.stringResource
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavController
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import androidx.navigation.navDeepLink
import androidx.navigation.toRoute
import com.cogra.app.BuildConfig
import com.cogra.domain.InviterView
import com.cogra.feature.auth.LoginRoute
import com.cogra.feature.auth.PasswordResetRoute
import com.cogra.feature.auth.ResetExpiredRoute
import com.cogra.feature.auth.ResetNewRoute
import com.cogra.feature.auth.RestoreRoute
import com.cogra.feature.invites.VouchAskRoute
import com.cogra.feature.onboarding.InviteEntryRoute
import com.cogra.feature.onboarding.JoinRoute
import com.cogra.feature.onboarding.KeyCeremonyRoute
import com.cogra.feature.onboarding.VerifyEmailRoute
import com.cogra.feature.settings.ChangeEmailLinkedRoute
import com.cogra.feature.settings.DeleteAccountConfirmedRoute
import kotlinx.coroutines.launch
import com.cogra.feature.onboarding.R as OnboardingR

/** The entry funnel: the invite entry, the application, sign-in and its reset, the key's two ceremonies. */
internal fun NavGraphBuilder.funnel(shell: ShellScope) = with(shell) {
    composable<InviteEntry>(
        deepLinks = listOf(
            // The canonical /join/<id> URL (auth.md "Link URLs")
            // carries the id as a path segment, which the
            // route-derived pattern cannot express (defaulted args
            // encode as query parameters) — so the patterns are
            // explicit, plus the bare /join landing.
            navDeepLink { uriPattern = "${BuildConfig.WEB_ORIGIN}$JOIN_PATH/{inviteId}" },
            navDeepLink { uriPattern = "${BuildConfig.WEB_ORIGIN}$JOIN_PATH" },
        ),
    ) { entry -> InviteEntryDestination(entry) }
    composable<Join> { entry -> JoinDestination(entry) }
    composable<KeyCeremony> {
        KeyCeremonyRoute(
            // The reader returns where the ceremony began, and the shell's
            // snackbar outlives the popped ceremony (RecoveryCode.md:33).
            onDone = { notice ->
                navController.popBackStack()
                notice?.let { announce(it) }
            },
            onBack = { navController.popBackStack() },
        )
    }
    composable<Login> {
        LoginRoute(
            onForgotPassword = { navController.navigate(PasswordReset) },
            onJoin = { navController.navigate(InviteEntry()) },
            onBrowse = { navController.navigate(Feed) },
            // The signed-out root has nothing behind it; a visitor
            // who arrived from a read surface does.
            onBack = if (navController.previousBackStackEntry == null) {
                null
            } else {
                { navController.popBackStack() }
            },
        )
    }
    composable<PasswordReset> {
        // The header's back arrow opens SignIn (Reset.md:3), also when the
        // request was reached from a dead link with nothing beneath it.
        PasswordResetRoute(onBack = { backToSignIn() })
    }
    composable<Restore> { RestoreDestination() }
}

/**
 * The key's restore. PICKS KEPT PENDING WAIT: their review opens over the
 * surface the restore returns to, under the same snackbar, and nothing signs
 * on its own (Restore.md:39). A PROFILE SEAL'S RESTORE RETURNS TO THE PROFILE
 * the change was begun from, never the seal (Restore.md:3, :39; AvatarSeal.md:61;
 * ProfileEditSeal.md:69; jakob 2026-12-16, point 9): the seal leaves with it.
 */
@Composable
private fun ShellScope.RestoreDestination() {
    val keptPicks: KeptPicksDoorViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    RestoreRoute(
        onRestored = {
            navController.report(actorRestoredKey, true)
            scope.launch {
                val waiting = keptPicks.picksWaiting()
                navController.leaveRestore()
                if (waiting) navController.navigate(KeptPicks)
            }
        },
        onBack = { navController.popBackStack() },
    )
}

/**
 * Back from a restore that brought the key: to where it began, save a profile
 * seal, which leaves with it so the profile the change was begun from stands
 * again and hears the restore (AvatarSeal.md:61, ProfileEditSeal.md:69).
 */
internal fun NavController.leaveRestore() {
    popBackStack()
    val seal = currentBackStackEntry?.destination ?: return
    if (seal.hasRoute<ProfileEdit>() || seal.hasRoute<AvatarFlow>()) {
        popBackStack()
        reportToCurrent(actorRestoredKey, true)
    }
}

/** The mailed links' and the ask link's landings, each an App Link on the web origin. */
internal fun NavGraphBuilder.linkLandings(shell: ShellScope) {
    composable<DeleteAccountConfirmed>(
        deepLinks = listOf(
            // The link the deletion mails (auth.md "Link URLs"), on the
            // same host rules as /join.
            navDeepLink { uriPattern = "${BuildConfig.WEB_ORIGIN}$DELETE_ACCOUNT_PATH?token={token}" },
        ),
    ) { entry -> shell.DeleteAccountConfirmedDestination(entry) }
    composable<ChangeEmailLinked>(
        deepLinks = listOf(
            // The link the change mails to the new address (auth.md
            // "Link URLs"; EC delta 8), on the same host rules as /join.
            navDeepLink { uriPattern = "${BuildConfig.WEB_ORIGIN}$EMAIL_CHANGE_PATH?token={token}" },
        ),
    ) { entry -> shell.ChangeEmailLinkedDestination(entry) }
    composable<VouchAsk>(
        deepLinks = listOf(
            // The ask link (auth.md "Link URLs": `/vouch/<link-id>`), on the
            // same host rules as /join; the id is a path segment.
            navDeepLink { uriPattern = "${BuildConfig.WEB_ORIGIN}$VOUCH_PATH/{askLinkId}" },
        ),
    ) { entry -> shell.VouchAskDestination(entry) }
    composable<ResetNew>(
        deepLinks = listOf(
            // The link the reset mails (auth.md "Link URLs"), on the same host rules as /join.
            navDeepLink { uriPattern = "${BuildConfig.WEB_ORIGIN}$RESET_PATH?token={token}" },
        ),
    ) { entry -> shell.ResetNewDestination(entry) }
    composable<ResetExpired> { entry -> shell.ResetExpiredDestination(entry) }
    composable<VerifyEmail>(
        deepLinks = listOf(
            // The verification mail's link (auth.md "Link URLs"), on the same
            // host rules as /join; a bare /verify matches with no token.
            navDeepLink { uriPattern = "${BuildConfig.WEB_ORIGIN}$VERIFY_PATH?token={token}" },
        ),
    ) { entry -> shell.VerifyEmailDestination(entry) }
}

/**
 * THE VERIFICATION LINK'S LANDING (VerifiedApp.md, VerifyExpired.md). The link
 * verifies whoever is signed in here, or nobody (:17): the way on is the
 * same for every session — where app-open lands for it, the applicant's feed
 * with the cards still owed or a member's feed (:9, :11, :19) — and reads
 * Sign in without one (:13, :15). System Back leaves to wherever the mail
 * link was opened from, never to a CoGra screen in its place (:23), as the
 * reset link's landing leaves.
 */
@Composable
private fun ShellScope.VerifyEmailDestination(entry: NavBackStackEntry) {
    val token = entry.toRoute<VerifyEmail>().token
    val activity = LocalActivity.current
    // Resolved before anything renders: the way on reads by the session.
    signedIn?.let { signed ->
        VerifyEmailRoute(
            token = token,
            signedIn = signed,
            onGoToFeed = { navController.startOnFeedRoot() },
            onSignIn = { backToSignIn() },
            onLeave = { leaveToTheMail(entry, activity) },
        )
    }
}

/**
 * THE ASK LINK'S LANDING (VouchAsk.md). Who opened it decides where it lands:
 * the asker and any applicant at app-open with their own snackbar, a member
 * already holding the asker on Invites at that row, everyone else on the
 * ask. Back and `Not now` return to the state the link opened over, or the
 * feed's root when it opened the app cold (:41-47); system Back answers as
 * the arrow does (design/readme.md §4, *Navigation*).
 */
@Composable
private fun ShellScope.VouchAskDestination(entry: NavBackStackEntry) {
    val askLinkId = entry.toRoute<VouchAsk>().askLinkId
    BackHandler(enabled = rememberOpenedCold(entry)) { leaveLanding(entry) }
    VouchAskRoute(
        askLinkId = askLinkId,
        signedIn = signedIn,
        onBack = { leaveLanding(entry) },
        onAppOpen = { line ->
            navController.startOnFeedRoot()
            announce(line)
        },
        // Invites joins the Profile tab, its home (`ProfileHeader`'s Invites).
        onInvites = { notice ->
            navController.popBackStack()
            if (navController.currentBackStackEntry?.destination.tab() == null) navController.startOnFeedRoot()
            navController.selectTab(TopLevelTab.PROFILE, onReselect = {})
            navController.navigate(Invites())
            navController.reportToCurrent(invitesNoticeKey, notice.encode())
        },
        onOpenProfile = { handle -> openFromLanding(entry, Profile(handle)) },
        onRequireAccount = {
            holdAskLink(askLinkId)
            requireJoin()
        },
        onRestoreKey = { navController.navigate(Restore) },
    )
}

/**
 * THE RESET'S NEW-PASSWORD STEP (ResetNew.md). A taken password opens
 * SignIn in the landing's place, as the deletion's link does (:23). A
 * spent link — on its check before the form stands (:43), or on a press
 * while the form stood open (:41) — opens ResetExpired in the landing's
 * place. System Back leaves the app to wherever the mail link was opened
 * from, never to a CoGra screen in its place (:47): the landing goes, and
 * the task moves back.
 */
@Composable
private fun ShellScope.ResetNewDestination(entry: NavBackStackEntry) {
    val token = entry.toRoute<ResetNew>().token
    val activity = LocalActivity.current
    ResetNewRoute(
        token = token,
        onSignIn = { signInAfterReset() },
        onExpired = { replaceLanding(entry, ResetExpired) },
        onLeave = { leaveToTheMail(entry, activity) },
    )
}

/**
 * A SPENT RESET LINK (ResetExpired.md). `Reset your password` opens the
 * request in this screen's place with its field empty (:15) — a fresh
 * destination, so a fresh view model; `Sign in` opens SignIn (:17). System
 * Back leaves to wherever the mail link was opened from, as ResetNew's does
 * (:21).
 */
@Composable
private fun ShellScope.ResetExpiredDestination(entry: NavBackStackEntry) {
    val activity = LocalActivity.current
    ResetExpiredRoute(
        onReset = { navController.navigate(PasswordReset) { popUpTo<ResetExpired> { inclusive = true } } },
        onSignIn = { backToSignIn() },
        onLeave = { leaveToTheMail(entry, activity) },
    )
}

/** The current screen goes and SignIn stands in its place — never a second sign-in on top of one. */
private fun ShellScope.backToSignIn() {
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
private fun ShellScope.signInAfterReset() {
    if (signedIn != true) return backToSignIn()
    navController.navigate(Login) { popUpTo(0) { inclusive = true } }
    navController.forgetLeftStacks()
}

/**
 * Whether [entry], the landing in front, was opened by the link that opened
 * the app, so that nothing of the reader's stands beneath it. A landing on top
 * of a running app says so itself ([openedOnTopKey]); one the shell brought
 * back after a sign-in stands over Feed's root.
 */
private fun ShellScope.openedCold(entry: NavBackStackEntry): Boolean =
    !entry.openedOnTop() && navController.previousBackStackEntry?.destination.tab() == null

private fun NavBackStackEntry.openedOnTop(): Boolean = savedStateHandle[openedOnTopKey.name] ?: openedOnTopKey.absent

/** [openedCold] as it stood when the landing came to the front: a landing leaving the stack does not ask again. */
@Composable
private fun ShellScope.rememberOpenedCold(entry: NavBackStackEntry): Boolean = remember(entry) { openedCold(entry) }

/** Opens [route] in the place of the landing [entry], over whatever that landing stood over. */
private fun ShellScope.replaceLanding(entry: NavBackStackEntry, route: Any) {
    val onTop = entry.openedOnTop()
    navController.navigate(route) { popUpTo(entry.destination.id) { inclusive = true } }
    if (onTop) navController.reportToCurrent(openedOnTopKey, true)
}

/**
 * System Back on a mailed link's landing: the task moves back to wherever the
 * mail was opened from, and the landing leaves the stack. What stands beneath
 * is what the next open of the app shows: where the app stood when the link
 * arrived, or, for a session the link opened the app on, Feed's root, where
 * app-open lands for it, and never sign-in.
 */
private fun ShellScope.leaveToTheMail(entry: NavBackStackEntry, activity: Activity?) {
    if (signedIn == true && openedCold(entry)) {
        navController.startOnFeedRoot()
    } else {
        navController.popBackStack()
    }
    activity?.moveTaskToBack(true)
}

/** A landing's way back: the state it opened over; cold, the feed's root. */
private fun ShellScope.leaveLanding(entry: NavBackStackEntry) {
    if (openedCold(entry)) {
        navController.startOnFeedRoot()
    } else {
        navController.popBackStack()
    }
}

@Composable
private fun ShellScope.DeleteAccountConfirmedDestination(entry: NavBackStackEntry) {
    val token = entry.toRoute<DeleteAccountConfirmed>().token
    val activity = LocalActivity.current
    // An arrowless mail landing leaves to the mail (design/readme.md §4).
    BackHandler(enabled = rememberOpenedCold(entry)) { leaveToTheMail(entry, activity) }
    // Resolved before anything renders: the two ways on differ.
    signedIn?.let { signed ->
        DeleteAccountConfirmedRoute(
            token = token,
            signedIn = signed,
            // The feed, under the deletion band (DeleteAccountConfirmed.md:39).
            onGoToFeed = { navController.startOnFeedRoot() },
            // The deletion stays confirmed; the sign-in is ordinary (:41).
            // A dead link's sign-in holds no link (DeleteLinkExpired.md:19).
            onSignIn = {
                navController.popBackStack()
                if (navController.currentBackStackEntry?.destination?.hasRoute(Login::class) != true) {
                    navController.navigate(Login)
                }
            },
            // A dead link with a session: settings, where the
            // deletion's state reads as it stands (DeleteLinkExpired.md:17).
            onBackToSettings = { openFromLanding(entry, Settings) },
            onLeaveDeadLink = { leaveToTheMail(entry, activity) },
        )
    }
}

@Composable
private fun ShellScope.ChangeEmailLinkedDestination(entry: NavBackStackEntry) {
    val token = entry.toRoute<ChangeEmailLinked>().token
    val activity = LocalActivity.current
    // An arrowless mail landing leaves to the mail (design/readme.md §4).
    BackHandler(enabled = rememberOpenedCold(entry)) { leaveToTheMail(entry, activity) }
    // Resolved before anything renders: the two readings differ.
    signedIn?.let { signed ->
        ChangeEmailLinkedRoute(
            token = token,
            signedIn = signed,
            onEnterTheCode = { openFromLanding(entry, ChangeEmailConfirm) },
            onBackToSettings = { openFromLanding(entry, Settings) },
            onSignIn = { holdsLink ->
                // Only a live link's sign-in holds it; a dead or
                // unknown one holds nothing, not even a link held
                // earlier (ChangeEmailLinkedSignedOut.md).
                holdEmailLink(token.takeIf { holdsLink })
                // Back to the signed-out root, never a second sign-in on top of it.
                navController.popBackStack()
                if (navController.currentBackStackEntry?.destination?.hasRoute(Login::class) != true) {
                    navController.navigate(Login)
                }
            },
        )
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
private fun ShellScope.openFromLanding(entry: NavBackStackEntry, route: Any) {
    if (openedCold(entry)) {
        navController.startOnFeedRoot()
        navController.selectTab(TopLevelTab.PROFILE, onReselect = {})
    } else {
        navController.popBackStack()
    }
    navController.navigate(route)
}

/**
 * THE INVITE DOOR (InviteEntry.md, JoinInvalid.md). Its arrow is a link to
 * the bare view, never history, and system Back opens the same — save where a
 * link opened the door on top of a running app: back returns to where the app
 * stood (jakob 2026-12-22, seam 751).
 *
 * A link opened from outside the app is checked at once: a live one opens
 * the form in the door's place, over whatever the link opened over — the
 * signed-in state included, since an invite link ignores sign-in (Join.md:7)
 * — and a dead one leaves that state as it was under one snackbar, never
 * the door's unusable reading (JoinInvalid.md:9-11).
 */
@Composable
private fun ShellScope.InviteEntryDestination(entry: NavBackStackEntry) {
    val route = entry.toRoute<InviteEntry>()
    val arrival = route.inviteId != null
    // An arrival is checked once the session is known: its form stands over it.
    if (arrival && signedIn == null) return
    val expired = stringResource(OnboardingR.string.invite_expired)
    val back = { if (entry.openedOnTop()) navController.popBackStack() else navController.startOnFeedRoot() }
    InviteEntryRoute(
        arrivalInviteId = route.inviteId,
        openedInvalid = route.invalid,
        onJoin = { id, inviter -> openForm(entry, arrival, Join(id, inviter.handle, inviter.name, inviter.avatarUrl)) },
        onDeadArrival = {
            leaveLanding(entry)
            announce(expired)
        },
        onSignIn = { navController.navigate(Login) },
        onBrowseFeed = { navController.startOnFeedRoot() },
        onBack = { back() },
    )
}

/**
 * The form a live link opens: over the door it was pasted at, or in the
 * arrival's place. A link that opened the app on a session has the graph's
 * start, sign-in, beneath it; the signed-in state its Back closes onto
 * (Join.md:21) is Feed's root, where app-open lands.
 */
private fun ShellScope.openForm(entry: NavBackStackEntry, arrival: Boolean, form: Join) {
    when {
        !arrival -> navController.navigate(form)
        signedIn == true && openedCold(entry) -> {
            navController.startOnFeedRoot()
            navController.navigate(form)
        }
        else -> replaceLanding(entry, form)
    }
}

/**
 * THE FORM (Join.md). Back returns to the door the link was pasted at, or
 * to the state an arrival opened it over; the "?" opens About with a plain
 * Back; a spent link turns the form into the door's unusable reading.
 *
 * A made account flips the token store. Signed out, the phase holder then
 * lands the applicant on the feed. Over a signed-in state, where the phase
 * does not change, the form lands it itself: this device switches to the
 * new account and the applicant days begin on the feed (Join.md:51).
 */
@Composable
private fun ShellScope.JoinDestination(entry: NavBackStackEntry) {
    val route = entry.toRoute<Join>()
    val overSignedIn = remember { signedIn == true }
    JoinRoute(
        inviteId = route.inviteId,
        inviter = InviterView(route.inviterHandle, route.inviterName, route.inviterAvatarUrl),
        onBack = {
            if (navController.previousBackStackEntry != null) {
                navController.popBackStack()
            } else {
                navController.startOnFeedRoot()
            }
        },
        onAbout = { navController.navigate(About(plainBack = true)) },
        onSignIn = { navController.navigate(Login) },
        onSpent = { replaceLanding(entry, InviteEntry(invalid = true)) },
        onCreated = { if (overSignedIn) navController.startOnFeedRoot() },
    )
}
