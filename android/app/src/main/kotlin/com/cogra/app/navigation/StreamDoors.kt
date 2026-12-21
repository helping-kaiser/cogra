// A POST WHOSE CLIP IS AT LEAST AS TALL AS IT IS WIDE HAS NO PAGE OF ITS OWN
// (Reel.md:5; jakob 2026-12-16, point 5d): every door that would open its page
// opens the stream on that clip instead. The doors are many — a notification,
// a reference or citing row, a comment's head row or card, a comment's target,
// Reply, Retry on the unreachable post, the landings after creating or editing
// (the round's doors table, 53 outcomes on 46 edges) — and every one of them
// navigates to the post's page, so the page itself hands on, once the post it
// holds is known to be a stream clip: no door can be missed, and a door added
// later is covered the day it lands. The web's twin is the post page's
// `streamDoorHref` hand-on.
//
// The page draws nothing while it hands on, so it never stands for a frame and
// is never seen; it leaves the back stack as the stream takes its place, so
// back from the stream closes onto where the door stood.

package com.cogra.app.navigation

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavBackStackEntry
import com.cogra.app.ui.theme.CograTheme
import com.cogra.feature.content.DoorClipViewModel
import com.cogra.feature.content.PostDetailViewModel
import com.cogra.feature.content.ReelRoute
import com.cogra.feature.content.StreamDoorAsks
import com.cogra.feature.content.StreamOrigin
import com.cogra.feature.content.StreamThread
import com.cogra.feature.content.StreamUnreadClip
import com.cogra.feature.content.handsOnToStream
import com.cogra.feature.content.rememberDoorStream

/**
 * Whether the post's page at [entry] hands on to the stream, and if so does it:
 * the post is a stream clip and any comment to land on has answered
 * (`CommentNotFound` stays the whole screen). A post of a list the stream walks
 * hands on to that list's stream ([PostDetail.listStream]); every other door to
 * the stream holding its one clip. True means the page draws nothing.
 */
@Composable
internal fun ShellScope.handsOnToTheStream(
    entry: NavBackStackEntry,
    route: PostDetail,
    page: PostDetailViewModel,
): Boolean {
    val state by page.state.collectAsStateWithLifecycle()
    val handsOn = state.handsOnToStream()
    if (handsOn) {
        LaunchedEffect(entry.id) {
            if (navController.currentBackStackEntry?.id != entry.id) return@LaunchedEffect
            // A REPLY SIGNED ON ITS WAY HERE STILL LANDS (ReplySettled.md:3, :5,
            // :9; ReplySeal.md:17): a reply whose key was restored at its seal
            // leaves onto this page ([leaveReply]) and reports what it signed to
            // it, and the page leaves the stack as it hands on. The stream's
            // thread is the one that reopens, so the report goes with it.
            val signed = entry.savedStateHandle.get<Boolean>(commentSignedKey.name) == true
            val parent = entry.savedStateHandle.get<String>(commentParentKey.name)
            navController.navigate(route.asStream()) {
                popUpTo<PostDetail> { inclusive = true }
            }
            if (signed) {
                navController.reportToCurrent(commentSignedKey, true)
                navController.reportToCurrent(commentParentKey, parent)
            }
        }
    }
    return handsOn
}

/**
 * The stream the page hands on to, asked what the page was asked: a list's
 * stream on the clip, with the thread up where the door landed on a comment
 * (`Reel.md:7`, `:19`); else the stream holding the one clip (`:13`, `:17`, `:21`,
 * `:23`). A comment's head row asks for no thread (jakob 2026-12-16, point 15).
 */
private fun PostDetail.asStream(): Reel {
    if (listStream != null) {
        return Reel(postId = postId, from = listStream, commentId = commentId, aimReply = aimReply)
    }
    return Reel(
        postId = postId,
        from = StreamOrigin.Door(from).token,
        commentId = commentId.takeUnless { headRow },
        aimReply = aimReply && !headRow,
        published = published,
        edited = edited,
        threadUp = threadUp,
    )
}

/**
 * The stream a door opened on one clip ([StreamOrigin.Door]): its clip read
 * by its own entry, the thread raised over it where the door landed on a
 * comment (`Reel.md:11`), the create landing's snackbar (`:13`), and no seeing
 * while it stands as a landing (`:163`). Drawn dark, as every stream is.
 */
@Composable
internal fun ShellScope.DoorStreamDestination(entry: NavBackStackEntry, route: Reel, origin: StreamOrigin.Door) {
    val accountId by authState.accountId.collectAsStateWithLifecycle()
    val thread = entry.threadReturn(navController)
    val door = hiltViewModel<DoorClipViewModel>(entry)
    val source = rememberDoorStream(door, route.postId)
    val clip by door.clip.collectAsStateWithLifecycle()
    val (edited, consumeEdited) = entry.navResult(streamEditedKey)
    CograTheme(darkTheme = true) {
        // Reopened on a clip whose read fails: the stream stands on it with
        // Retry, never closing onto its door (Reel.md:271).
        if (clip.failed) {
            StreamUnreadClip(origin, onBack = { navController.navigateUp() }, onRetry = door::retry)
            return@CograTheme
        }
        ReelRoute(
            postId = route.postId,
            origin = origin,
            source = source,
            viewerId = accountId,
            doors = reelDoors(),
            asks = StreamDoorAsks(
                landOn = route.commentId,
                threadUp = route.threadUp,
                aimReply = route.aimReply,
                published = route.published,
                landing = route.published || route.edited,
            ),
            thread = streamThread(thread),
            actDoors = streamActDoors(),
            edited = edited,
            onEditedConsumed = consumeEdited,
        )
    }
}

/**
 * The thread's own doors where the stream raises it (Reel.md:17, :229): the
 * composer pinned to what it answers, a comment's edit, and every door out
 * naming the thread on the way back (`Back to the comments`), the reader's
 * place handed up as it leaves ([ThreadReturn]).
 */
internal fun ShellScope.streamThread(thread: ThreadReturn) = StreamThread(
    signedIn = signedIn,
    onReply = { target -> navController.openReplyWizard(target) },
    onEditComment = { commentId, parentTitle -> navController.navigate(EditComment(commentId, parentTitle)) },
    onOpenActor = navController.commentActorDoor(),
    onOpenTopic = navController.commentTopicDoor(),
    onOpenPost = navController.commentPostDoor(),
    onReference = { id -> openComposer(ComposePost(referenceTargetId = id)) },
    onSignInOrJoin = { navController.navigate(Login) },
    onRequireAccount = { requireJoin() }.takeIf { signedIn == false },
    commentsReturn = thread.value,
    onReturnConsumed = thread.onConsumed,
    onDepart = thread.onDepart,
)
