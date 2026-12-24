// The task flows a tab's stack carries: the composer and the post edit, the
// reply composer and the comment edit, the profile edit and its picture,
// Invites. Each owns the screen — the bar leaves for its back arrow.

package com.cogra.app.navigation

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.res.stringResource
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavController
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.NavGraphBuilder
import androidx.navigation.compose.composable
import androidx.navigation.toRoute
import com.cogra.feature.content.POST_FROM_COMMENTS
import com.cogra.feature.content.POST_FROM_DRAFT
import com.cogra.feature.content.POST_FROM_HISTORY
import com.cogra.feature.content.POST_FROM_NOTIFICATIONS
import com.cogra.feature.content.POST_FROM_OWN_PROFILE
import com.cogra.feature.content.POST_FROM_SAVED
import com.cogra.feature.content.POST_FROM_SEARCH
import com.cogra.feature.content.POST_FROM_STREAM
import com.cogra.feature.content.StreamOrigin
import com.cogra.feature.content.didntsign.DidntSignRoute
import com.cogra.feature.content.edit.PostEditRoute
import com.cogra.feature.content.postFromProfile
import com.cogra.feature.content.postFromTag
import com.cogra.feature.content.reply.CommentEditRoute
import com.cogra.feature.content.reply.ReplyTarget
import com.cogra.feature.content.reply.ReplyTargetKind
import com.cogra.feature.content.reply.ReplyWizardRoute
import com.cogra.feature.content.wizard.ComposeWizardRoute
import com.cogra.feature.invites.InvitesNotice
import com.cogra.feature.invites.InvitesRoute
import com.cogra.feature.profile.FramedPicture
import com.cogra.feature.profile.INVITES_ORIGIN
import com.cogra.feature.profile.ProfileEditRoute
import com.cogra.feature.profile.avatar.AvatarFlowRoute
import com.cogra.feature.stance.kept.KeptPicksRoute
import com.cogra.feature.content.R as ContentR

/** The task flows: what a tab's stack holds that owns the whole screen. */
internal fun NavGraphBuilder.taskFlows(shell: ShellScope) {
    composable<ComposePost> { entry -> shell.ComposeDestination(entry) }
    composable<ReplyWizard> { entry -> shell.ReplyDestination(entry) }
    with(shell) {
        composable<EditComment> { entry ->
            val route = entry.toRoute<EditComment>()
            val (restored, consumeRestored) = entry.navResult(actorRestoredKey)
            val keyHere: KeyHereViewModel = hiltViewModel()
            CommentEditRoute(
                commentId = route.commentId,
                parentTitle = route.parentTitle,
                onSaved = {
                    navController.report(commentSignedKey, true)
                    navController.navigateUp()
                },
                onLeave = { navController.navigateUp() },
                onRemoved = { removed -> navController.closeCommentOntoPostPage(route.commentId, removed.postId) },
                onReportProblem = { navController.navigate(ReportProblem) },
                onRestoreKey = { navController.navigate(Restore) },
                restored = restored,
                keyOnDevice = keyHere::keyOnDevice,
                onRestoreRead = consumeRestored,
            )
        }
    }
    composable<ProfileEdit> { entry -> shell.ProfileEditDestination(entry) }
    composable<AvatarFlow> { entry -> shell.AvatarFlowDestination(entry) }
    composable<Invites> { entry -> shell.InvitesDestination(entry) }
    with(shell) {
        // Every way out returns where the review was opened from, saying its
        // line there once (KeptPicksReview.md:31, :41, KeptPicksSeal.md:33).
        composable<KeptPicks> {
            KeptPicksRoute(
                onExit = { line ->
                    navController.popBackStack()
                    line?.let(::announce)
                },
                onOpenInvites = { navController.navigate(Invites(from = INVITES_FROM_KEPT_PICKS)) },
                onReportProblem = { navController.navigate(ReportProblem) },
            )
        }
        // The refused picture's row opens Edit profile (DidntSign.md:55); a taken
        // row's landing words ride the shell's snackbar (:37).
        composable<DidntSign> {
            DidntSignRoute(
                onBack = { navController.navigateUp() },
                onOpenEditProfile = { navController.navigate(ProfileEdit) },
                onAnnounce = ::announce,
            )
        }
    }
}

/**
 * Invites, with the door it came through and what an ask link handed over on
 * the way here (VouchAsk.md:17, :27, :31). A reader who is not a member never
 * stands here (ProfileApplicant.md:18): they go back the way they came.
 */
@Composable
private fun ShellScope.InvitesDestination(entry: NavBackStackEntry) {
    val (notice, consumeNotice) = entry.navResult(invitesNoticeKey)
    InvitesRoute(
        from = entry.toRoute<Invites>().from,
        onBack = { navController.navigateUp() },
        onNotMember = { navController.navigateUp() },
        onRestoreKey = { navController.navigate(Restore) },
        // A person let in opens over Invites, the way back naming it (Invites.md:23, :27).
        onOpenPerson = { handle -> navController.navigate(Profile(handle, from = INVITES_ORIGIN)) },
        arrival = InvitesNotice.decode(notice),
        onArrivalConsumed = consumeNotice,
        deletionBand = deletionBand(node = null),
    )
}

/**
 * An edit whose node was removed while it stood open closes onto the
 * post's page (EditCompose.md:165, CommentEdit.md:175): back onto that page
 * where the edit was opened from it, else the page opens in the edit's
 * place, its way back naming where the edit began ([postOrigin]). The mark is
 * already in `RemovedMarks`, so the page draws it.
 */
internal fun NavController.closeOntoPostPage(postId: String) {
    val fromThePostsPage = openedFromPostPage(postId)
    val began = previousBackStackEntry?.postOrigin()
    popBackStack()
    if (!fromThePostsPage) navigate(PostDetail(postId, from = began))
}

/**
 * A TAKEN EDIT OPENS THE POST WITH THE EDIT SETTLING (EditCompose.md:133),
 * whichever door opened the edit: from the post's own page the edit returns to
 * it, which re-reads as the reader's own ask; from a card's ⋮ — the feed, a
 * profile, Saved, History, a tag page — the post's page opens in the edit's
 * place, its first read the reader's own ask too, so it never holds the edit
 * behind `Edited since you opened it`. The opener is told either way, so a
 * list re-reads as before, and back from that post reaches it.
 */
internal fun NavController.openPostAfterOwnEdit(postId: String) {
    // AN EDIT BEGUN FROM THE STREAM'S MENU RETURNS TO THAT STREAM (ReelMenu.md:41;
    // Reel.md:25): as it was left, on that clip, its score settling — never a
    // second stream over it, never the post's page, and no seeing.
    if (previousBackStackEntry?.destination?.hasRoute<Reel>() == true) {
        report(streamEditedKey, postId)
        popBackStack()
        return
    }
    val fromThePostsPage = openedFromPostPage(postId)
    val began = previousBackStackEntry?.postOrigin()
    report(contentSignedKey, true)
    popBackStack()
    if (!fromThePostsPage) navigate(PostDetail(postId, from = began, edited = true))
}

/**
 * THE ORIGIN A POST OPENED OVER THIS SCREEN NAMES, by the post detail's origin
 * table (design/readme.md, "The post detail's way back names its origin";
 * PostDetail.md:75, PostDetailVideo.md:85, Reel.md:287; jakob 2026-12-17): the
 * landing after a post's edit and the page a removed post's edit closes onto.
 * The feed names none and reads `Back to feed`, as a link does. Another post's
 * page raises neither an edit nor a thread of this post, so it has no origin
 * here.
 */
private fun NavBackStackEntry.postOrigin(): String? = when {
    destination.hasRoute<History>() -> POST_FROM_HISTORY
    destination.hasRoute<Saved>() -> POST_FROM_SAVED
    destination.hasRoute<Notifications>() -> POST_FROM_NOTIFICATIONS
    destination.hasRoute<Profile>() -> toRoute<Profile>().handle?.let(::postFromProfile) ?: POST_FROM_OWN_PROFILE
    destination.hasRoute<Topic>() -> postFromTag(toRoute<Topic>().name)
    destination.hasRoute<Explore>() -> POST_FROM_SEARCH
    destination.hasRoute<Reel>() -> POST_FROM_STREAM
    else -> null
}

/**
 * AN ARROW NAMES WHERE BACK LANDS (seam 834). A door out of the comments sheet
 * hands the reader's place up to the screen beneath ([ThreadReturn]), and the
 * sheet rises there again and spends it; so where a place waits, Back lands on
 * the comments and the page reads `Back to the comments`. With none, a list's
 * comment card opened the edit and Back lands on the bare screen ([postOrigin]).
 */
private fun NavBackStackEntry.threadOrigin(): String? =
    if (savedStateHandle.get<IntArray>(commentsPlaceKey.name) != null) POST_FROM_COMMENTS else postOrigin()

/**
 * The comment's twin: from its post's page the thread returns as it was left,
 * the comment wearing its mark in place; elsewhere the post's page opens on
 * the comment, naming where Back lands ([threadOrigin]). A thread post the
 * read could not name leaves the edit back onto the thread it was opened from,
 * the mark standing there too.
 */
internal fun NavController.closeCommentOntoPostPage(commentId: String, postId: String?) {
    val reopen = postId != null && !openedFromPostPage(postId)
    val began = previousBackStackEntry?.threadOrigin()
    popBackStack()
    if (reopen) navigate(PostDetail(checkNotNull(postId), from = began, commentId = commentId))
}

private fun NavController.openedFromPostPage(postId: String): Boolean {
    val opener = previousBackStackEntry ?: return false
    return opener.destination.hasRoute<PostDetail>() && opener.toRoute<PostDetail>().postId == postId
}

/**
 * The already-published marker opens the post it names over the composer, its
 * way back named for the draft (ComposeDetailsReused.md:11, :19; PostDetail.md:81);
 * back returns to the details stage with the draft as it was.
 */
internal fun NavController.openPublishedPost(postId: String) {
    navigate(PostDetail(postId, from = POST_FROM_DRAFT))
}

/**
 * `ReplyEntry` 5 and 7 — the composer, pinned to whatever the thread
 * said it answers.
 *
 * One route for every surface that raises the thread: the sheet over the
 * feed opens the same composer the sheet over the detail does, and two
 * copies of this call would be two chances for them to drift.
 */
internal fun NavController.openReplyWizard(target: ReplyTarget) {
    navigate(
        ReplyWizard(
            targetId = target.id,
            isComment = target.kind == ReplyTargetKind.Comment,
            title = target.title,
            snippet = target.snippet,
            authorHandle = target.authorHandle,
            avatarUrl = target.avatarUrl,
            postId = target.postId,
        ),
    )
}

@Composable
private fun ShellScope.ComposeDestination(entry: NavBackStackEntry) {
    val editing = entry.toRoute<ComposePost>().postId != null
    // THE WIZARD NEVER OPENS FOR AN APPLICANT (ApplicantFeed.md:77): every
    // door answers in place ([ShellScope.openComposer]), and an entry that
    // reached the stack another way — a restored stack — leaves it, saying
    // the line once, as Invites sends a non-member back (ProfileApplicant.md:18).
    if (!editing && applicant) {
        LaunchedEffect(entry.id) {
            if (navController.currentBackStackEntry?.id == entry.id) navController.popBackStack()
            announce(postLockedLine)
        }
        return
    }
    // Creating a post runs the wizard (D19); editing one runs
    // the post edit, one screen and one batch (EditCompose).
    // Both live behind the same destination so the bottom
    // bar's centre action and the post menu's Edit keep their
    // routes.
    if (!editing) {
        val (restored, consumeRestored) = entry.navResult(actorRestoredKey)
        val keyHere: KeyHereViewModel = hiltViewModel()
        ComposeWizardRoute(
            referenceTargetId = entry.toRoute<ComposePost>().referenceTargetId,
            stagedTag = entry.toRoute<ComposePost>().tag,
            // `ComposeLanded` lands on the post itself, not on
            // the feed: the author's next question is what
            // they just made, and a feed landing answers a
            // different one. The wizard leaves the stack
            // first, so back from the post reaches the feed
            // (ComposeLanded.md:11) rather than the composer
            // that made it — the feed's root, whichever tab the
            // wizard was opened over; that tab keeps its stack.
            onSigned = { nodeId ->
                navController.popBackStack()
                navController.landOnFeedRoot(keepLeaving = true)
                navController.reportToCurrent(contentSignedKey, true)
                navController.navigate(PostDetail(nodeId, published = true))
            },
            // "Nothing was signed — your draft is saved": the
            // notice belongs on the feed, which is where the
            // canonical `ComposeExpired` board draws it. The
            // card was kept with the pressing account's rows
            // (ComposeExpired.md:23), so the feed reads it there.
            onExpired = {
                navController.popBackStack()
                navController.landOnFeedRoot(keepLeaving = true)
            },
            onLeave = { navController.navigateUp() },
            onRestoreKey = { navController.navigate(Restore) },
            onOpenPost = navController::openPublishedPost,
            keyBanner = keyBanner(node = null),
            deletionBand = deletionBand(node = null),
            // The seal's bug notice opens the report over the wizard; back
            // returns to the seal with the draft as it was.
            onReportProblem = { navController.navigate(ReportProblem) },
            restored = restored,
            keyOnDevice = keyHere::keyOnDevice,
            onRestoreRead = consumeRestored,
        )
        return
    }
    // The post edit, one screen and one batch (EditCompose). A
    // taken edit opens the post, the edit settling, whichever door
    // opened it (`openPostAfterOwnEdit`).
    val postId = checkNotNull(entry.toRoute<ComposePost>().postId)
    val (restored, consumeRestored) = entry.navResult(actorRestoredKey)
    val keyHere: KeyHereViewModel = hiltViewModel()
    PostEditRoute(
        postId = postId,
        onSaved = { navController.openPostAfterOwnEdit(postId) },
        onBack = { navController.navigateUp() },
        // The post was removed while the edit stood open: the edit closes
        // onto the post's page, its mark standing (EditCompose.md:165).
        onRemoved = { navController.closeOntoPostPage(postId) },
        keyCard = keyBanner(node = null),
        deletionBand = deletionBand(node = null),
        // The bug notice opens the report over the edit; back returns to the
        // edit with its changes as they were (ReportProblem.md:39).
        onReportProblem = { navController.navigate(ReportProblem) },
        // A restore begun at the edit's key-absent seal returns to it, the
        // edit intact (Restore.md:39, point e).
        restored = restored,
        keyOnDevice = keyHere::keyOnDevice,
        onRestoreRead = consumeRestored,
    )
}

@Composable
private fun ShellScope.ReplyDestination(entry: NavBackStackEntry) {
    val route = entry.toRoute<ReplyWizard>()
    // THE COMPOSER NEVER OPENS FOR AN APPLICANT (ReplyEntry.md:25): the thread's
    // doors answer in place, and an entry that reached the stack past them
    // leaves it, saying the line once — the post wizard's own guard above.
    if (applicant) {
        val line = stringResource(ContentR.string.content_comment_locked)
        LaunchedEffect(entry.id) {
            if (navController.currentBackStackEntry?.id == entry.id) navController.popBackStack()
            announce(line)
        }
        return
    }
    val (restored, consumeRestored) = entry.navResult(actorRestoredKey)
    val keyHere: KeyHereViewModel = hiltViewModel()
    val overPost = { entry.savedStateHandle.get<Boolean>(REPLY_RESTORED_HERE) == true }
    ReplyWizardRoute(
        target = ReplyTarget(
            id = route.targetId,
            kind = if (route.isComment) {
                ReplyTargetKind.Comment
            } else {
                ReplyTargetKind.Post
            },
            title = route.title,
            snippet = route.snippet,
            authorHandle = route.authorHandle,
            avatarUrl = route.avatarUrl,
        ),
        // Signed lands back on the thread it answers, which
        // re-reads and shows the comment settling — and, for
        // a reply, unfolds the branch it settled into. The
        // wizard's own target IS that branch's comment, so
        // the parent is known here and nowhere else.
        onSigned = {
            navController.leaveReply(route, overPost())
            navController.reportToCurrent(commentSignedKey, true)
            navController.reportToCurrent(commentParentKey, route.targetId.takeIf { route.isComment })
        },
        // Leaving keeps nothing: comments have no drafts
        // (jakob 2026-09-01).
        onLeave = { navController.leaveReply(route, overPost()) },
        onRestoreKey = { navController.navigate(Restore) },
        keyBanner = keyBanner(node = null),
        // The bug notice opens the report over the seal; back returns to the
        // seal with the reply as it was (ReportProblem.md:39).
        onReportProblem = { navController.navigate(ReportProblem) },
        restored = restored,
        keyOnDevice = keyHere::keyOnDevice,
        // A key restored here: the reply now stands over its post (ReplySealKeyAbsent.md:7).
        onRestoreRead = {
            entry.savedStateHandle[REPLY_RESTORED_HERE] = true
            consumeRestored()
        },
    )
}

/** The reply's entry holds this once a key was restored at its seal ([leaveReply]). */
private const val REPLY_RESTORED_HERE = "reply_restored_here"

/**
 * THE REPLY'S WAYS OUT. As built, back to the page the thread was raised over.
 * After a key was restored at its seal ([overPost]) the reply stands over its
 * post instead, whatever page the thread was raised over (ReplySealKeyAbsent.md:7,
 * Restore.md:39; jakob 2026-12-16, point 30): its ways out land on the post's
 * own page with the thread up — on the answered comment for a reply to one —
 * which hands a clip at least as tall as it is wide on to the stream holding
 * it, its way back naming the comments, which rise again there ([threadOrigin]).
 * A thread already raised over that post's page or its one clip stays.
 */
internal fun NavController.leaveReply(route: ReplyWizard, overPost: Boolean) {
    popBackStack()
    val postId = route.postId ?: return
    if (!overPost || standsOverPost(postId)) return
    navigate(
        PostDetail(
            postId,
            from = currentBackStackEntry?.threadOrigin(),
            commentId = route.targetId.takeIf { route.isComment },
            threadUp = !route.isComment,
        ),
    )
}

/** The page now on top is [postId]'s own page, or the stream holding its one clip. */
private fun NavController.standsOverPost(postId: String): Boolean {
    val top = currentBackStackEntry ?: return false
    return when {
        top.destination.hasRoute<PostDetail>() -> top.toRoute<PostDetail>().postId == postId
        top.destination.hasRoute<Reel>() -> top.toRoute<Reel>().let { reel ->
            reel.postId == postId && StreamOrigin.of(reel.from) is StreamOrigin.Door
        }
        else -> false
    }
}

@Composable
private fun ShellScope.ProfileEditDestination(entry: NavBackStackEntry) {
    val (framedUri, consumeFramedUri) = entry.navResult(framedPictureUriKey)
    val (framedWindow, consumeFramedWindow) = entry.navResult(framedPictureWindowKey)
    ProfileEditRoute(
        onSaved = {
            navController.report(profileSavedKey, true)
            navController.popBackStack()
        },
        onPicturePicked = { uri -> navController.navigate(AvatarFlow(uri, fromEdit = true)) },
        onBack = { navController.navigateUp() },
        onRestoreKey = { navController.navigate(Restore) },
        framedPicture = framedUri?.let { FramedPicture(it, framedWindow?.toCropWindow()) },
        onFramedPictureConsumed = {
            consumeFramedUri()
            consumeFramedWindow()
        },
        onReportProblem = { navController.navigate(ReportProblem) },
    )
}

@Composable
private fun ShellScope.AvatarFlowDestination(entry: NavBackStackEntry) {
    val route = entry.toRoute<AvatarFlow>()
    AvatarFlowRoute(
        uri = route.uri,
        onSigned = {
            navController.reportTo<Profile, _>(profileSavedKey, true)
            navController.popBackStack()
        },
        onLeave = { navController.popBackStack() },
        onRestoreKey = { navController.navigate(Restore) },
        onReportProblem = { navController.navigate(ReportProblem) },
        onFramed = if (route.fromEdit) {
            { window ->
                navController.report(framedPictureWindowKey, window?.toFractions())
                navController.report(framedPictureUriKey, route.uri)
                navController.popBackStack()
            }
        } else {
            null
        },
    )
}
