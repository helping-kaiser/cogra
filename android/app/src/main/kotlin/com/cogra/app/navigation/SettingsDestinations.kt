// Settings and the pages behind its rows: credentials, the email change,
// the backup and the key, About and What's new, and the account deletion.
// Task flows all — each carries its back arrow and no bar.

package com.cogra.app.navigation

import androidx.compose.runtime.Composable
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.Lifecycle
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavController
import androidx.navigation.NavDestination
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import androidx.navigation.toRoute
import com.cogra.app.BuildConfig
import com.cogra.core.designsystem.v2.atom.LegalDoorPage
import com.cogra.core.designsystem.v2.atom.LegalDoors
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.feature.legal.LegalDoor
import com.cogra.feature.legal.LegalRoute
import com.cogra.feature.onboarding.intro.IntroRoute
import com.cogra.feature.settings.AboutScreen
import com.cogra.feature.settings.BackupRoute
import com.cogra.feature.settings.ChangeEmailConfirmRoute
import com.cogra.feature.settings.ChangeEmailRoute
import com.cogra.feature.settings.ChangeHandleRoute
import com.cogra.feature.settings.ChangePasswordRoute
import com.cogra.feature.settings.DeleteAccountMailRoute
import com.cogra.feature.settings.DeleteAccountPendingRoute
import com.cogra.feature.settings.DeleteAccountRoute
import com.cogra.feature.settings.DeletionDoor
import com.cogra.feature.settings.EmailDoor
import com.cogra.feature.settings.KeyExportRoute
import com.cogra.feature.settings.ReportProblemRoute
import com.cogra.feature.settings.SettingsDoors
import com.cogra.feature.settings.SettingsRoute
import com.cogra.feature.settings.WhatsNewRoute
import com.cogra.feature.legal.R as LegalR

/** Settings and its pages: the gear's whole subtree. */
internal fun NavGraphBuilder.settingsFlows(shell: ShellScope) {
    composable<Settings> { entry -> shell.SettingsDestination(entry) }
    // The intro stands in every tab's stack: it opens over the feed root and
    // over Settings alike, and leaves by popping back to what it opened over
    // (OnboardingSteps.md:23-27).
    composable<Intro> { IntroRoute(onLeave = { shell.navController.popBackStack() }) }
    settingsPages(shell)
    credentialChanges(shell)
    accountDeletion(shell)
}

/** The pages that only read or reveal: About, the legal texts, What's new, the key, the backup. */
private fun NavGraphBuilder.settingsPages(shell: ShellScope) = with(shell) {
    composable<About> { entry ->
        AboutScreen(
            onBack = { navController.navigateUp() },
            plainBack = entry.toRoute<About>().plainBack,
            deletionBand = deletionBand(node = null),
        )
    }
    composable<Terms> { entry -> LegalDestination(LegalDocumentKind.TERMS, entry.toRoute<Terms>().door) }
    composable<PrivacyPolicy> { entry ->
        LegalDestination(LegalDocumentKind.PRIVACY_POLICY, entry.toRoute<PrivacyPolicy>().door)
    }
    composable<Imprint> { entry -> LegalDestination(LegalDocumentKind.IMPRINT, entry.toRoute<Imprint>().door) }
    composable<KeyExport> { entry ->
        KeyExportRoute(
            // "Back to settings", from the backup page as well (YourKey.md:31-33).
            onBack = { if (!navController.popBackStack<Settings>(inclusive = false)) navController.navigateUp() },
            takeUnlock = { entry.takeResult(keyUnlockedKey) == thisProcess },
            onRestoreKey = { navController.navigate(Restore) },
            deletionBand = deletionBand(node = null),
        )
    }
    composable<WhatsNew> {
        // Back pops to Settings, which keeps its own scroll — the
        // About group the row stood in (WhatsNew.md:23).
        val context = LocalContext.current
        WhatsNewRoute(
            onBack = { navController.navigateUp() },
            onUpdateNow = { openStoreListing(context) },
        )
    }
    composable<ReportProblem> {
        // Back returns to whichever surface opened it, Settings or a seal
        // (ReportProblem.md:31).
        ReportProblemRoute(
            onBack = { navController.navigateUp() },
            deletionBand = deletionBand(node = null),
        )
    }
    composable<SettingsBackup> {
        BackupRoute(
            onBack = { navController.navigateUp() },
            onExportKey = { navController.openYourKey(unlocked = true) },
            onDone = { notice ->
                navController.report(settingsNoticeKey, notice)
                navController.popBackStack()
            },
            deletionBand = deletionBand(node = null),
        )
    }
}

/** Your key, told whether the phone's own unlock passed on the page it opens from. */
private fun NavController.openYourKey(unlocked: Boolean) {
    navigate(KeyExport) { launchSingleTop = true }
    reportToCurrent(keyUnlockedKey, thisProcess.takeIf { unlocked })
}

/**
 * One legal text, over whichever surface opened it; back returns there
 * (Terms.md, Privacy.md, Imprint.md), and so does an accepted Terms version, said on that
 * surface's snackbar (TermsAccept.md:15).
 */
@Composable
private fun ShellScope.LegalDestination(kind: LegalDocumentKind, door: LegalDoor) {
    val accepted = stringResource(LegalR.string.legal_accepted)
    LegalRoute(
        kind = kind,
        door = door,
        webOrigin = BuildConfig.WEB_ORIGIN,
        onBack = { leaveLegalPage() },
        // Over the page that named it, which stands as the reader left it (Terms.md:55).
        onOpenDocument = { other -> navController.openLegalPage(other, LegalDoor.LEGAL_PAGE) },
        onAccepted = {
            when (door) {
                LegalDoor.SETTINGS -> navController.report(settingsNoticeKey, accepted)
                // Neither reads a result: the shell's snackbar stands over them.
                LegalDoor.JOIN, LegalDoor.LEGAL_PAGE, LegalDoor.FOOT_LINE -> announce(accepted)
            }
            leaveLegalPage()
        },
        deletionBand = deletionBand(node = null),
    )
}

private fun NavController.openLegalPage(kind: LegalDocumentKind, door: LegalDoor) {
    val route: Any = when (kind) {
        LegalDocumentKind.TERMS -> Terms(door)
        LegalDocumentKind.PRIVACY_POLICY -> PrivacyPolicy(door)
        LegalDocumentKind.IMPRINT -> Imprint(door)
    }
    navigate(route) { launchSingleTop = true }
}

/**
 * A press on the line of doors ([LegalDoors]): the page opens over the screen
 * the line stands on, which keeps everything the reader left in it. A second
 * press while the first one's page is on its way opens nothing more.
 */
internal fun NavController.openFromLegalDoors(page: LegalDoorPage) {
    val from = currentBackStackEntry?.takeIf { it.lifecycle.currentState == Lifecycle.State.RESUMED } ?: return
    val door = when {
        // The Terms of the join form are the version in force, whoever is signed in (Join.md:139).
        from.destination.hasRoute<Join>() -> LegalDoor.JOIN
        from.destination.isLegalPage() -> LegalDoor.LEGAL_PAGE
        else -> LegalDoor.FOOT_LINE
    }
    val kind = when (page) {
        LegalDoorPage.IMPRINT -> LegalDocumentKind.IMPRINT
        LegalDoorPage.PRIVACY -> LegalDocumentKind.PRIVACY_POLICY
        LegalDoorPage.TERMS -> LegalDocumentKind.TERMS
    }
    openLegalPage(kind, door)
}

private fun NavDestination.isLegalPage(): Boolean =
    hasRoute<Terms>() || hasRoute<PrivacyPolicy>() || hasRoute<Imprint>()

/**
 * Back to the surface the page was opened from; with nothing beneath it, to the
 * app's root: the feed signed in, the landing signed out (Terms.md:81).
 */
private fun ShellScope.leaveLegalPage() {
    when {
        navController.previousBackStackEntry != null -> navController.popBackStack()
        signedIn == true -> navController.startOnFeedRoot()
        else -> navController.startOnSignIn()
    }
}

/** The credential changes: password, handle, email. */
private fun NavGraphBuilder.credentialChanges(shell: ShellScope) = with(shell) {
    composable<ChangePassword> {
        ChangePasswordRoute(
            onBack = { navController.navigateUp() },
            onDone = { notice ->
                navController.report(settingsNoticeKey, notice)
                navController.popBackStack()
            },
            deletionBand = deletionBand(node = null),
        )
    }
    composable<ChangeHandle> {
        ChangeHandleRoute(
            onBack = { navController.navigateUp() },
            onDone = { notice ->
                // The profile two entries down re-reads the handle;
                // settings says it.
                navController.reportTo<Profile, _>(handleChangedKey, true)
                navController.report(settingsNoticeKey, notice)
                navController.popBackStack()
            },
            deletionBand = deletionBand(node = null),
        )
    }
    composable<ChangeEmail> { entry -> ChangeEmailDestination(entry) }
    composable<ChangeEmailConfirm> {
        ChangeEmailConfirmRoute(
            onBack = { navController.navigateUp() },
            onExit = { notice ->
                val back = navController.popBackStack<Settings>(inclusive = false)
                if (!back) navController.navigate(Settings)
                notice?.let { navController.reportToCurrent(settingsNoticeKey, it) }
            },
            deletionBand = deletionBand(node = null),
        )
    }
}

/** The account deletion's request, its mail and its grace page. */
private fun NavGraphBuilder.accountDeletion(shell: ShellScope) = with(shell) {
    composable<DeleteAccount> {
        DeleteAccountRoute(
            onBack = { navController.navigateUp() },
            // The link is out: the mail screen, the request leaving the
            // stack so Back reaches settings (DeleteAccountMail.md:27).
            onMailed = { includeContent ->
                navController.navigate(DeleteAccountMail(includeContent)) {
                    popUpTo<Settings> { inclusive = false }
                }
            },
            // Neither verb answers from here: settings says why.
            onLocked = { notice ->
                navController.report(settingsNoticeKey, notice)
                navController.popBackStack()
            },
        )
    }
    composable<DeleteAccountMail> { entry ->
        DeleteAccountMailRoute(
            includeContent = entry.toRoute<DeleteAccountMail>().includeContent,
            onBack = { navController.navigateUp() },
            deletionBand = deletionBand(node = null),
        )
    }
    composable<DeleteAccountPending> {
        DeleteAccountPendingRoute(
            onBack = { navController.navigateUp() },
            // Settings returns, the band gone, with the canceled snackbar.
            onCanceled = { notice ->
                navController.report(settingsNoticeKey, notice)
                navController.popBackStack()
            },
        )
    }
}

@Composable
private fun ShellScope.SettingsDestination(entry: NavBackStackEntry) {
    val (notice, consumeNotice) = entry.navResult(settingsNoticeKey)
    val (clearing, consumeClearing) = entry.navResult(settingsClearingKey)
    // No collapsing top and no key card here: the header is
    // pinned (Settings.md) and the key card stands at the
    // feed's head (KeyElsewhere.md :3).
    SettingsRoute(
        versionName = BuildConfig.VERSION_NAME,
        notice = notice,
        onNoticeShown = consumeNotice,
        clearingInView = clearing,
        onClearingShown = consumeClearing,
        doors = SettingsDoors(
            // The own profile — or ProfileApplicant — where the gear was.
            onBack = { navController.navigateUp() },
            onOpenBackup = { navController.navigate(SettingsBackup) },
            onExportKey = { unlocked -> navController.openYourKey(unlocked) },
            onOpenKeyCeremony = { navController.navigate(KeyCeremony) },
            onChangePassword = { navController.navigate(ChangePassword) },
            onChangeHandle = { navController.navigate(ChangeHandle) },
            onOpenEmail = { door ->
                navController.navigate(
                    when (door) {
                        EmailDoor.REQUEST -> ChangeEmail()
                        EmailDoor.APPLICANT -> ChangeEmail(applicant = true)
                        EmailDoor.CONFIRM -> ChangeEmailConfirm
                    },
                )
            },
            onOpenAbout = { navController.navigate(About()) },
            onWatchIntro = { navController.navigate(Intro(fromSettings = true)) },
            onOpenWhatsNew = { navController.navigate(WhatsNew) },
            onOpenReport = { navController.navigate(ReportProblem) },
            onOpenPrivacy = { navController.navigate(PrivacyPolicy(LegalDoor.SETTINGS)) },
            onOpenTerms = { navController.navigate(Terms(LegalDoor.SETTINGS)) },
            onOpenImprint = { navController.navigate(Imprint(LegalDoor.SETTINGS)) },
            onOpenKeptPicks = { navController.navigate(KeptPicks) },
            onOpenDeletion = { door ->
                navController.navigate(
                    when (door) {
                        DeletionDoor.REQUEST -> DeleteAccount
                        DeletionDoor.PENDING -> DeleteAccountPending
                    },
                )
            },
        ),
    )
}

@Composable
private fun ShellScope.ChangeEmailDestination(entry: NavBackStackEntry) {
    val applicant = entry.toRoute<ChangeEmail>().applicant
    ChangeEmailRoute(
        applicant = applicant,
        // G1 (ruled): opened from Settings, back and success return there.
        onBack = { navController.navigateUp() },
        onRequested = { notice ->
            if (applicant) {
                navController.report(settingsNoticeKey, notice)
                navController.popBackStack()
            } else {
                // Both mails are out: the confirmation, the request
                // leaving the stack so Back reaches settings.
                navController.navigate(ChangeEmailConfirm) {
                    popUpTo<Settings> { inclusive = false }
                }
            }
        },
        deletionBand = deletionBand(node = null),
    )
}
