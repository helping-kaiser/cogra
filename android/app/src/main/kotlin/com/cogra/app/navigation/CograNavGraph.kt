// The single NavHost with type-safe routes, inside the shell scaffold
// (android/CLAUDE.md "Navigation"; design.md §6): one nested graph per
// bottom-bar tab, each with its own back stack (TopLevelTab.kt); the bottom
// bar frames the read surfaces — the tabs and the read drill-ins — and the
// account-status banners ride above whichever tab is active.
// Registration returns an ordinary session, so an applicant is simply
// signed in: the applicant/member distinction lives in the shell
// banners, not in navigation (auth.md "Application").

package com.cogra.app.navigation

import android.content.Intent
import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.activity.compose.LocalActivity
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.core.util.Consumer
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import androidx.navigation.NavDestination
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavGraphBuilder
import androidx.navigation.NavHostController
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.navigation
import androidx.navigation.compose.rememberNavController
import androidx.navigation.toRoute
import com.cogra.app.BuildConfig
import com.cogra.app.R
import com.cogra.app.ui.AccountFreezeKeeper
import com.cogra.app.ui.CograBottomBar
import com.cogra.app.ui.DeviceLockKeeper
import com.cogra.app.ui.DidntSignKeeper
import com.cogra.app.ui.SecurityNoticeHost
import com.cogra.app.ui.TermsAcceptedHost
import com.cogra.core.designsystem.CograSnackbarHost
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.LocalGuestGate
import com.cogra.core.designsystem.LocalOnOpenKeptPicks
import com.cogra.core.designsystem.LocalOnRestoreKey
import com.cogra.core.designsystem.LocalPadBottomInset
import com.cogra.core.designsystem.LocalSnackbarHostState
import com.cogra.core.designsystem.v2.atom.LegalDoorsHost
import com.cogra.core.designsystem.v2.atom.LocalLegalDoors
import com.cogra.core.designsystem.v2.media.CoverKind
import com.cogra.core.designsystem.v2.media.CoversSurface
import com.cogra.core.designsystem.v2.media.LocalAlwaysUnveil
import com.cogra.core.designsystem.v2.media.LocalCoveringLayers
import com.cogra.core.designsystem.v2.media.LocalVeilFaultVoices
import com.cogra.core.designsystem.v2.media.LocalVeilGate
import com.cogra.core.designsystem.v2.media.VeilFaultVoices
import com.cogra.core.designsystem.v2.media.rememberCoveringLayers
import com.cogra.core.designsystem.v2.token.NavTransitions
import com.cogra.domain.AccountState
import com.cogra.domain.deletion.AccountDeletionState
import com.cogra.domain.freeze.WatchReaderFreeze
import com.cogra.domain.store.TokenStore
import com.cogra.feature.notifications.BellViewModel
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.Instant
import javax.inject.Inject
import com.cogra.feature.profile.R as ProfileR

/**
 * The app's coarse auth phase; each value owns a navigation graph root. FROZEN
 * is a session whose account CoGra froze: the frozen screen stands in place of
 * the whole shell until the freeze ends.
 */
enum class AuthPhase { LOADING, SIGNED_OUT, SIGNED_IN, FROZEN }

/** Whether a session exists; null while the token store has not answered. */
internal val AuthPhase.signedIn: Boolean?
    get() = when (this) {
        AuthPhase.LOADING -> null
        AuthPhase.SIGNED_IN, AuthPhase.FROZEN -> true
        AuthPhase.SIGNED_OUT -> false
    }

/**
 * The activity-scoped auth-state holder: the token store decides, and what this
 * device knows of the account's freeze, read together so a frozen account never
 * passes through the open phase on its way to the frozen one. It also
 * hands the shell the account's deletion standing, which the shell forgets
 * when a session ends and reads for why it ended.
 */
@HiltViewModel
class AuthStateViewModel @Inject constructor(
    tokens: TokenStore,
    watchReaderFreeze: WatchReaderFreeze,
    val deletion: AccountDeletionState,
) : ViewModel() {
    val phase: StateFlow<AuthPhase> =
        watchReaderFreeze().map { reader ->
            when {
                reader.account == null -> AuthPhase.SIGNED_OUT
                reader.freeze != null -> AuthPhase.FROZEN
                else -> AuthPhase.SIGNED_IN
            }
        }.stateIn(viewModelScope, SharingStarted.Eagerly, AuthPhase.LOADING)

    /** The signed-in account id; gates creator-only affordances. */
    val accountId: StateFlow<String?> =
        tokens.tokens.map { pair -> pair?.accountId }
            .stateIn(viewModelScope, SharingStarted.Eagerly, null)
}

/**
 * The app's one navigation graph, inside the shell scaffold.
 *
 * The shell's snackbar host is PUBLISHED here rather than by the caller.
 * It is the same composable that renders the `SnackbarHost`, so the host
 * a leaf publishes to and the host the frame draws cannot drift apart —
 * and, just as importantly, every test that composes this graph gets the
 * real wiring instead of a hand-built stand-in. Wiring it one level up
 * left the app correct and the tests blind to it.
 */
@Composable
fun CograNavGraph(
    navController: NavHostController = rememberNavController(),
    shellSnackbar: SnackbarHostState = remember { SnackbarHostState() },
) {
    // The account's sensitive-content choice reaches every veil from here
    // (`AccountPreferencesViewModel.kt`; `SensitiveVeil.kt`'s [LocalAlwaysUnveil]).
    val preferences: AccountPreferencesViewModel = hiltViewModel()
    val alwaysUnveil by preferences.alwaysUnveil.collectAsStateWithLifecycle()
    // The reader's standing, read once by the shell and handed to every
    // posting door through the shell scope (`ReaderStanding`).
    val readerState by preferences.readerState.collectAsStateWithLifecycle()
    // The reader's handle, the hint a profile opened by handle reads (Profile.md:27).
    val ownHandle by preferences.ownHandle.collectAsStateWithLifecycle()
    // THE PAD PARKS 16dp ABOVE THE BOTTOM BAR where the surface has one
    // (PadStanding.md:15): the bar's 64 plus the 16, or 16 off the edge.
    var barShown by remember { mutableStateOf(false) }
    CompositionLocalProvider(
        LocalSnackbarHostState provides shellSnackbar,
        LocalAlwaysUnveil provides alwaysUnveil,
        LocalPadBottomInset provides if (barShown) PAD_ABOVE_BAR else PAD_OFF_EDGE,
        // The pad's key notice opens the app's own restore (PadKeyAbsent.md).
        LocalOnRestoreKey provides { navController.navigate(Restore) },
        // A kept pick's face with the key here opens the kept picks' review (PadPendingReview.md:11).
        LocalOnOpenKeptPicks provides { navController.navigate(KeptPicks) },
    ) {
        CograNavGraphContent(
            navController,
            shellSnackbar,
            applicant = readerState == AccountState.APPLICANT,
            ownHandle = ownHandle,
            onBarShown = { barShown = it },
        )
    }
}

/** The parked pad's standoff over a surface with the bottom bar: `--bottom-bar-height` 64 + 16. */
private val PAD_ABOVE_BAR = 80.dp

/** …and over one without it: 16 off the bottom edge. */
private val PAD_OFF_EDGE = 16.dp

@Composable
private fun CograNavGraphContent(
    navController: NavHostController,
    shellSnackbar: SnackbarHostState,
    applicant: Boolean,
    ownHandle: String?,
    onBarShown: (Boolean) -> Unit,
) {
    val authState: AuthStateViewModel = hiltViewModel()
    val phaseState = authState.phase.collectAsStateWithLifecycle()
    val phase by phaseState

    // The read shells (Feed, PostDetail, Profile) live on both stacks
    // and swap their write affordances for join entries when anonymous
    // (android.md "Screens"). Null while the cold phase resolves:
    // neither affordance shows, the web twin's "resolving" branch.
    val signedIn = phase.signedIn

    // Auth drives navigation: a genuine phase flip lands on the new
    // phase's root with a cleared stack (android/CLAUDE.md
    // "Navigation"). The signed-in root is the Feed tab — an applicant
    // lands there too, the application riding along as shell banners,
    // never a wall (auth.md "Application"). Two arrivals must NOT
    // navigate: the same phase re-resolving after recreation (the
    // restored stack is already right), and the cold LOADING →
    // SIGNED_OUT resolution — the start destination already IS the
    // signed-out root, carrying any invite deep link the NavController
    // applied from the launch intent, which clearing here would drop.
    // The NavHost composes inside the scaffold's subcomposition, so the
    // graph is not set yet on this scope's first side-effect pass — the
    // flip waits for the first back-stack entry.
    val backStackEntry by navController.currentBackStackEntryAsState()
    val graphReady = backStackEntry != null
    var navigatedPhase by rememberSaveable { mutableStateOf(AuthPhase.LOADING) }
    // The shell's own counts and the link a signed-out landing holds through sign-in.
    val shellState = rememberSaveable(saver = ShellState.Saver) { ShellState() }
    val accountDeletedLine = stringResource(R.string.account_deleted)
    LaunchedEffect(phase, graphReady) {
        if (!graphReady) return@LaunchedEffect
        if (phase == AuthPhase.LOADING) return@LaunchedEffect
        // A session that ended takes its account's deletion standing with it:
        // no band from one account may stand over the next one's surfaces.
        // One that ended past the standing deadline is the deletion having
        // run, and lands like the applicant's (FeedDeleting.md:23; ER-G6).
        if (phase == AuthPhase.SIGNED_OUT) authState.deletion.onSessionEnded(Instant.now())
        val from = navigatedPhase
        navigatedPhase = phase
        // The frozen screen stands alone: no ask waits over it, and no link held
        // for a sign-in opens when the freeze ends.
        if (phase == AuthPhase.FROZEN) shellState.forgetAsks()
        // A cold start that opened an email-change, deletion, verification,
        // reset or invite link signed in is already where it should be: the
        // landing is the destination (an invite link ignores sign-in,
        // Join.md:7; the verification link verifies whoever is signed in,
        // VerifiedApp.md:17). The form is the invite landing answered first.
        val entry = navController.currentBackStackEntry
        val destination = entry?.destination
        val onLinkLanding = destination?.hasRoute(ChangeEmailLinked::class) == true ||
            destination?.hasRoute(DeleteAccountConfirmed::class) == true ||
            destination?.hasRoute(VerifyEmail::class) == true ||
            destination?.hasRoute(ResetNew::class) == true ||
            destination?.hasRoute(ResetExpired::class) == true ||
            destination?.hasRoute(VouchAsk::class) == true ||
            destination?.hasRoute(Join::class) == true ||
            (destination?.hasRoute(InviteEntry::class) == true && entry?.toRoute<InviteEntry>()?.inviteId != null)
        // An applicant's account deleted from here: the session ended because
        // the account is gone, so the reader lands signed out on the bare view
        // under one snackbar, never on sign-in (DeleteAccount.md:29).
        val accountDeleted = phase == AuthPhase.SIGNED_OUT && authState.deletion.accountDeleted.value
        val root: Any = when {
            from == phase -> return@LaunchedEffect
            // Whatever stood, a link's landing included, gives way (AccountFrozen.md).
            phase == AuthPhase.FROZEN -> Frozen
            phase == AuthPhase.SIGNED_IN && from == AuthPhase.LOADING && onLinkLanding -> return@LaunchedEffect
            phase == AuthPhase.SIGNED_IN -> Feed
            accountDeleted -> Feed
            from == AuthPhase.LOADING -> return@LaunchedEffect
            else -> Login
        }
        // A new phase starts every tab fresh: the stack goes, and each tab's
        // left stack with it — none may come back carrying the last
        // session's screens.
        if (root == Feed) {
            navController.startOnFeedRoot()
        } else {
            navController.navigate(root) { popUpTo(0) { inclusive = true } }
            navController.forgetLeftStacks()
        }
        if (accountDeleted) {
            authState.deletion.consumeAccountDeleted()
            launch { shellSnackbar.showSnackbar(accountDeletedLine) }
        }
        val held = shellState.heldEmailLink
        if (root == Feed && phase == AuthPhase.SIGNED_IN && held != null) {
            shellState.heldEmailLink = null
            navController.navigate(ChangeEmailLinked(held))
        }
        // A guest who raised the gate over an ask comes back to it once
        // signed in (VouchAsk.md:23).
        val heldAsk = shellState.heldAskLink
        if (root == Feed && phase == AuthPhase.SIGNED_IN && heldAsk != null) {
            shellState.heldAskLink = null
            navController.navigate(VouchAsk(heldAsk))
        }
    }

    val activity = LocalActivity.current as? ComponentActivity

    // EVERY LINK THAT ARRIVES WITH THE APP RUNNING OPENS ON TOP OF WHERE IT
    // STANDS (jakob 2026-12-22, seam 751; design/readme.md §4, *Navigation*).
    // launchMode="singleTask" delivers it via onNewIntent; it is held until
    // the phase has resolved and its own landing has run, then opened by
    // ReadLink.kt, session or none: each link is its own capability. A cold
    // link of the shared kinds is held from the launch intent; a cold invite,
    // ask or mailed link is the NavController's own. Saved, so a held link
    // survives recreation and an opened one never opens twice.
    var heldLink by rememberSaveable {
        mutableStateOf(
            activity?.intent?.takeIf { it.action == Intent.ACTION_VIEW }?.data
                ?.takeIf { readLinkOf(it, BuildConfig.WEB_ORIGIN) != null }
                ?.toString(),
        )
    }
    var heldLinkCold by rememberSaveable { mutableStateOf(heldLink != null) }
    LaunchedEffect(heldLink, phase, graphReady, navigatedPhase) {
        val held = heldLink?.let(Uri::parse) ?: return@LaunchedEffect
        if (!graphReady || phase == AuthPhase.LOADING || navigatedPhase != phase) return@LaunchedEffect
        heldLink = null
        // A link that arrives while the account is frozen opens nothing.
        if (phase == AuthPhase.FROZEN) return@LaunchedEffect
        val link = readLinkOf(held, BuildConfig.WEB_ORIGIN)
        if (link == null) {
            navController.openLandingOnTop(held)
        } else {
            navController.openReadLink(
                link,
                ownHandle = ownHandle.takeIf { phase == AuthPhase.SIGNED_IN },
                cold = heldLinkCold,
            )
        }
    }
    // THE SYSTEM'S "MANAGE SPACE" DOOR (Settings.md: settings opens with
    // Clearing data in view, and nothing is cleared). `ManageSpaceActivity`
    // relays it here as one action, cold (the launch intent, read once) or
    // warm (a new intent). Signed in, settings opens at the group; signed
    // out there is no settings to open, and the app simply opens.
    var manageSpaceAsked by rememberSaveable {
        mutableStateOf(activity?.intent?.action == ACTION_MANAGE_SPACE)
    }
    LaunchedEffect(manageSpaceAsked, phase, graphReady) {
        if (!manageSpaceAsked || !graphReady || phase == AuthPhase.LOADING) return@LaunchedEffect
        manageSpaceAsked = false
        if (phase != AuthPhase.SIGNED_IN) return@LaunchedEffect
        navController.navigate(Settings) { launchSingleTop = true }
        navController.reportToCurrent(settingsClearingKey, true)
    }
    DisposableEffect(activity, navController) {
        val listener = Consumer<Intent> { delivered ->
            if (delivered.action == ACTION_MANAGE_SPACE) {
                manageSpaceAsked = true
                return@Consumer
            }
            val link = delivered.onWebOrigin(BuildConfig.WEB_ORIGIN).data ?: return@Consumer
            heldLinkCold = false
            heldLink = link.toString()
        }
        activity?.addOnNewIntentListener(listener)
        onDispose { activity?.removeOnNewIntentListener(listener) }
    }

    // The shell's own dialogs stand over whatever page is up, so the clip under
    // them stops as under the page's own (Feed.md:61, PostDetailVideo.md:41,
    // Reel.md:253 (design round 89 reel fill, 3872f44e6)): they announce into
    // the registry every page's stands in.
    val shellLayers = rememberCoveringLayers()
    // ONE GATE BEFORE EVERY SENSITIVE VEIL (`VeilWindow.kt`), whichever screen draws it.
    val account by authState.accountId.collectAsStateWithLifecycle()
    val veils: VeilGateViewModel = hiltViewModel()
    val veilVoices = remember { VeilFaultVoices() }
    val veilWindow = rememberVeilWindow(signedIn, account, backStackEntry?.id) { shellState.joinPrompt = true }
    VeilFailureLine(veils, veilVoices, shellSnackbar)
    CompositionLocalProvider(LocalCoveringLayers provides shellLayers) {
        CoversSurface(open = shellState.joinPrompt, kind = CoverKind.Suspend)
        VeilWindowHost(veilWindow, onAlwaysShow = veils::onAlwaysShow)
        // Above the NavHost so the login security notice shows wherever
        // the post-login navigation lands (auth.md "Reuse detection").
        if (phase != AuthPhase.FROZEN) SecurityNoticeHost()
    }
    SilenceWhileFrozen(phase == AuthPhase.FROZEN, shellSnackbar)
    // The device lock's start-time duties (sign-out-custody §3.4-§3.5).
    DeviceLockKeeper()
    // The acts an earlier process left signing, asked after once (seam 650 point 1).
    DidntSignKeeper()
    // How the account stands, asked again whenever the app comes back to the front.
    AccountFreezeKeeper()

    // The guest prompt behind an account-needing slot (design.md §6):
    // ask, never bounce — the reader picks the auth flow or stays put.
    if (shellState.joinPrompt) {
        AlertDialog(
            onDismissRequest = { shellState.joinPrompt = false },
            title = { Text(stringResource(R.string.join_prompt_title)) },
            text = { Text(stringResource(R.string.join_prompt_body)) },
            confirmButton = {
                TextButton(
                    onClick = {
                        shellState.joinPrompt = false
                        navController.navigate(Login)
                    },
                    modifier = Modifier.testTag("join_prompt_signin"),
                ) {
                    Text(stringResource(R.string.join_prompt_signin))
                }
            },
            dismissButton = {
                TextButton(
                    onClick = { shellState.joinPrompt = false },
                    modifier = Modifier.testTag("join_prompt_dismiss"),
                ) {
                    Text(stringResource(R.string.join_prompt_dismiss))
                }
            },
            modifier = Modifier.testTag("join_prompt"),
        )
    }

    val bellModel: BellViewModel = hiltViewModel()
    val bellLit by bellModel.lit.collectAsStateWithLifecycle()
    val shellScope = rememberCoroutineScope()
    val shell = Shell(
        navController = navController,
        authState = authState,
        phase = phaseState,
        applicant = signedIn == true && applicant,
        ownHandle = ownHandle.takeIf { signedIn == true },
        state = shellState,
        bellLit = bellLit,
        snackbar = shellSnackbar,
        scope = shellScope,
        postLockedLine = stringResource(ProfileR.string.profile_mention_locked),
    )
    TermsAcceptedHost(onSay = shell::announce)

    // The shell: one scaffold owning the bottom bar and the shell-level
    // snackbar host (design.md §6) — one frame for every viewer: the bar
    // rides the read surfaces signed in or out, and a slot that needs an
    // account opens the join prompt on a signed-out tap — ask, never
    // bounce. The task flows drop it for their back arrow.
    val destination = backStackEntry?.destination
    val barShown = signedIn != null && destination.isReadSurface()
    SideEffect { onBarShown(barShown) }
    // EVERY STANCE FACE A GUEST REACHES FOR RAISES THE GATE AND WEARS THE
    // BORROWED VIEW (FeedBare.md:7, :27; GuestGate.md:3, :11) — the cards' faces
    // included, which no host threads a gate to. The shell's own ask
    // ([Shell.requireJoin]), remembered per phase so the faces' effects keyed
    // on it do not restart with every recomposition of the shell.
    val guestGate: (() -> Unit)? = remember(signedIn) {
        if (signedIn == false) ({ shellState.joinPrompt = true }) else null
    }
    val legalDoors = remember(signedIn, navController) {
        LegalDoorsHost(signedOut = signedIn == false, onOpen = navController::openFromLegalDoors)
    }
    CompositionLocalProvider(
        LocalGuestGate provides guestGate,
        LocalLegalDoors provides legalDoors,
        LocalCoveringLayers provides shellLayers,
        LocalVeilGate provides veilWindow,
        LocalVeilFaultVoices provides veilVoices,
    ) {
        CograShellScaffold(navController, shell, shellState, shellSnackbar, destination, barShown)
    }
}

/** The shell's one scaffold: the bar, the shell snackbar host, and the one NavHost. */
@Composable
private fun CograShellScaffold(
    navController: NavHostController,
    shell: Shell,
    shellState: ShellState,
    shellSnackbar: SnackbarHostState,
    destination: NavDestination?,
    barShown: Boolean,
) {
    Scaffold(
        snackbarHost = {
            CograSnackbarHost(shellSnackbar, testTag = "shell_snackbar")
        },
        bottomBar = {
            if (barShown) ShellBottomBar(shell, shellState, destination)
        },
    ) { padding ->
        NavHost(
            navController = navController,
            // Login is the signed-out entry — signing in is the common
            // path; the invite entry hangs off it (design.md §6).
            startDestination = Login,
            // The transition layer the design defines and the app had none
            // of (`design/tokens/transitions.css`): a transition says where
            // a screen came from, and nothing else. Stock Navigation Compose
            // cross-fades, which makes back indistinguishable from forward.
            enterTransition = { NavTransitions.forwardEnter },
            exitTransition = { NavTransitions.forwardExit },
            popEnterTransition = { NavTransitions.backEnter },
            popExitTransition = { NavTransitions.backExit },
            // consumeWindowInsets rides with the padding (the documented
            // nested-scaffold pattern): without it every screen's own
            // scaffold re-applies the status inset the shell already
            // padded, doubling the space above each top bar.
            modifier = Modifier.padding(padding).consumeWindowInsets(padding),
        ) {
            // The entry funnel and the mailed links' landings belong to no
            // tab: they are reached from outside, with nothing beneath.
            frozenAccount()
            funnel(shell)
            linkLandings(shell)
            // ONE NESTED GRAPH PER DESTINATION SLOT (design/readme.md §13):
            // each tab's stack is its own, and a screen stands in the graph
            // of the tab it was opened from, whatever it is about — so every
            // tab carries every drill-in, and the slot a screen lights is
            // read off its graph ([tab]), never remembered.
            navigation<FeedTab>(startDestination = Feed) {
                feedRoot(shell)
                // The ceremony opens over the feed root alone (VouchedIn.md:35).
                vouchedIn(shell)
                tabDestinations(shell)
            }
            navigation<ExploreTab>(startDestination = Explore) {
                exploreRoot(shell)
                tabDestinations(shell)
            }
            navigation<WalletTab>(startDestination = Wallet) {
                walletRoot(shell)
                tabDestinations(shell)
            }
            navigation<ProfileTab>(startDestination = Profile::class) {
                // The tab's root is the reader's own profile — the
                // `Profile` with no handle — and the profiles stacked on
                // it are the same destination, so the one registration
                // serves both.
                tabDestinations(shell)
            }
        }
    }
}

/** What every tab's stack can hold above its root: the read drill-ins and the task flows. */
private fun NavGraphBuilder.tabDestinations(shell: ShellScope) {
    readDrillIns(shell)
    yourTopics(shell)
    taskFlows(shell)
    settingsFlows(shell)
}

/** The read surfaces: the tab roots and the read drill-ins, which the bar frames. */
private fun NavDestination?.isReadSurface(): Boolean =
    this != null && READ_SURFACES.any { hasRoute(it) }

private val READ_SURFACES = listOf(
    Feed::class,
    Explore::class,
    Wallet::class,
    Profile::class,
    ProfileStances::class,
    PostDetail::class,
    ChatsComingSoon::class,
    Saved::class,
    History::class,
    Notifications::class,
    ScoreTrace::class,
    // `Reel.md:89`: the bottom bar stays on the stream, lighting the root its
    // list stands in, in the app's theme (seam 513, G14).
    Reel::class,
)

/**
 * The bar as the shell draws it over a read surface: the slot lit is the
 * tab the screen's stack belongs to — the originating root stays lit on a
 * drill-in (BottomNav.prompt.md; PostDetail.md:57, ProfileOther.md:17,
 * Notifications.md:31, Saved.md:119, ChatsComingSoon.md:13) — and each slot
 * climbs its ladder ([selectTab]).
 */
@Composable
private fun ShellBottomBar(shell: ShellScope, state: ShellState, destination: NavDestination?) {
    val tab = destination.tab()
    val navController = shell.navController
    fun select(target: TopLevelTab) {
        navController.selectTab(target, onReselect = { state.reselect(target) })
    }
    CograBottomBar(
        // The bar is the shell's, but each registered board names it under
        // its own screen (`feed.bottomBar`, `postDetail.bottomBar`), so it
        // wears the name of the screen it is standing under.
        node = destination?.let { BAR_NODES.firstOrNull { (route, _) -> it.hasRoute(route) }?.second },
        feedSelected = tab == TopLevelTab.FEED,
        profileSelected = tab == TopLevelTab.PROFILE,
        searchSelected = tab == TopLevelTab.EXPLORE,
        walletSelected = tab == TopLevelTab.WALLET,
        onFeed = { select(TopLevelTab.FEED) },
        // Explore and the wallet's door are open to every reader, a guest
        // included (Explore.md:35-37; WalletComingSoon.md:5).
        onSearch = { select(TopLevelTab.EXPLORE) },
        onWallet = { select(TopLevelTab.WALLET) },
        // An applicant's New post is LOCKED, NOT GONE (ApplicantFeed.md:49-51,
        // ProfileApplicant.md:24-26; BottomNav.jsx `composeOpacity`): the slot
        // stands at the disabled opacity on every bar they meet, still
        // tappable, and the tap says so — the wizard never opens.
        composeLocked = shell.applicant,
        onCompose = { shell.openComposer(ComposePost()) },
        onProfile = {
            if (shell.signedIn == true) select(TopLevelTab.PROFILE) else shell.requireJoin()
        },
    )
}

/** The registered names the bar wears, by the screen it stands under (nodes.json `*.bottomBar`). */
private val BAR_NODES = listOf(
    Feed::class to DataNode("feed") / "bottomBar",
    Explore::class to DataNode("explore") / "bottomBar",
    // Unregistered (nodes.json has no WalletComingSoon): the evident prefix.
    Wallet::class to DataNode("wallet") / "bottomBar",
    PostDetail::class to DataNode("postDetail") / "bottomBar",
    Notifications::class to DataNode("notifications") / "bottomBar",
    Profile::class to DataNode("profile") / "bottomBar",
    ProfileStances::class to DataNode("profileStances") / "bottomBar",
    Saved::class to DataNode("saved") / "bottomBar",
    History::class to DataNode("history") / "bottomBar",
    // The trace's four levels share the `feedEntry` prefix (round 7).
    ScoreTrace::class to DataNode("feedEntry") / "bottomBar",
    Reel::class to DataNode("reel") / "bottomBar",
)
