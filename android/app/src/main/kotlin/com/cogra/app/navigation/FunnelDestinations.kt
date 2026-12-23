// The entry funnel and the links' landings: the screens reached from outside
// the app, which no tab owns. A link that found the app running opened its
// landing on top of where the app stood, and leaving returns exactly there; one
// that opened the app has nothing beneath it ([ShellScope.openedCold]).

package com.cogra.app.navigation

import androidx.activity.compose.BackHandler
import androidx.activity.compose.LocalActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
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
import com.cogra.feature.legal.LegalDoor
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
    composable<Login> { entry -> LoginDestination(entry) }
    composable<PasswordReset> {
        // The header's back arrow opens SignIn (Reset.md:3), also when the
        // request was reached from a dead link with nothing beneath it.
        PasswordResetRoute(onBack = { backToSignIn() })
    }
    composable<Restore> { RestoreDestination() }
}

/**
 * SIGN IN (SignIn.md). Signed out, its arrow is a link to the bare view, never
 * history, and system Back opens the same (:91, :95); as the signed-out first
 * screen it has no arrow, and Back is the platform's (:97). Over a signed-in
 * state both bring back what it opened over, the join layer (:9, :93).
 *
 * A taken sign-in flips the token store. Signed out, the phase holder then
 * lands the reader. Over a session, where the phase does not change, the
 * screen lands it itself, as [JoinDestination] lands a made account (:13).
 */
@Composable
private fun ShellScope.LoginDestination(entry: NavBackStackEntry) {
    val first = standsFirst(entry)
    // Saved: a restored process composes this screen before the session is read again.
    val overSession = rememberSaveable { signedIn == true }
    // Above the route, whose own handler holds Back while a sign-in waits.
    BackHandler(enabled = !first && signedIn == false) { navController.startOnFeedRoot() }
    LoginRoute(
        onForgotPassword = { navController.navigate(PasswordReset) },
        onJoin = { navController.navigate(InviteEntry()) },
        onBrowse = { navController.navigate(Feed) },
        // An account CoGra froze has landed on its own screen by now, and keeps it.
        onSignedIn = {
            if (overSession && navController.currentBackStackEntry?.id == entry.id) navController.startOnFeedRoot()
        },
        onBack = if (first) {
            null
        } else {
            { if (signedIn == false) navController.startOnFeedRoot() else navController.popBackStack() }
        },
    )
}

/**
 * Whether nothing stands beneath sign-in. Asked only while [entry] is the
 * screen in front: a predictive Back draws it under the screen still leaving,
 * and its own way out draws it over a stack it is no longer on.
 */
@Composable
private fun ShellScope.standsFirst(entry: NavBackStackEntry): Boolean {
    fun inFront() = navController.currentBackStackEntry?.id == entry.id
    fun nothingBeneath() = navController.previousBackStackEntry == null
    val first by produceState(initialValue = !inFront() || nothingBeneath(), entry) {
        navController.currentBackStackEntryFlow.collect { if (inFront()) value = nothingBeneath() }
    }
    return first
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
 * Sign in without one (:13, :15). System Back closes onto the running app, or
 * leaves to the mail that opened it (:25, :27; [leaveToTheMail]).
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
        // A link opened it, so it names no origin (Invites.md:153).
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
 * place. System Back closes onto the running app, or leaves to the mail that
 * opened it (:63, :65; [leaveToTheMail]).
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
 * Back answers as ResetNew's does (:21, :23).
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
                backToSignIn()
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
                backToSignIn()
            },
        )
    }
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
        onJoin = { id, inviter ->
            openForm(entry, arrival, Join(id, inviter.handle, inviter.displayName, inviter.avatarUrl))
        },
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
    // A door that has already given way opens no second form.
    if (navController.currentBackStackEntry?.id != entry.id) return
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
        onTerms = { navController.navigate(Terms(LegalDoor.JOIN)) },
        onPrivacy = { navController.navigate(PrivacyPolicy(LegalDoor.JOIN)) },
        onSignIn = { navController.navigate(Login) },
        onSpent = { replaceLanding(entry, InviteEntry(invalid = true)) },
        onCreated = { if (overSignedIn) navController.startOnFeedRoot() },
    )
}
