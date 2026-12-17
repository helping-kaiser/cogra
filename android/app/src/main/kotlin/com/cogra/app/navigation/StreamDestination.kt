// THE STREAM OVER THE LIST IT WAS OPENED FROM (Reel.md:3, :241-247): the
// stream stands directly above its origin in the same tab's stack, so Back
// closes it onto that list exactly as it was left, and the bar lights the
// root that stack began in (Reel.md:91) — read off the graph like every
// drill-in's.

package com.cogra.app.navigation

import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavBackStackEntry
import androidx.navigation.NavController
import androidx.navigation.NavDestination.Companion.hasRoute
import androidx.navigation.toRoute
import com.cogra.app.ui.theme.CograTheme
import com.cogra.domain.RecordLink
import com.cogra.domain.TaggedNode
import com.cogra.domain.score.TraceOrigin
import com.cogra.domain.search.SearchNode
import com.cogra.feature.content.FeedViewModel
import com.cogra.feature.content.HistoryViewModel
import com.cogra.feature.content.ListStreamViewModel
import com.cogra.feature.content.POST_FROM_STREAM
import com.cogra.feature.content.ReelDoors
import com.cogra.feature.content.ReelRoute
import com.cogra.feature.content.StreamActDoors
import com.cogra.feature.content.StreamDoorAsks
import com.cogra.feature.content.StreamOrigin
import com.cogra.feature.content.StreamSource
import com.cogra.feature.content.rememberFeedStream
import com.cogra.feature.content.rememberHistoryStream
import com.cogra.feature.content.rememberListStream
import com.cogra.feature.content.rememberSavedStream
import com.cogra.feature.explore.ExploreViewModel
import com.cogra.feature.profile.ProfileTab
import com.cogra.feature.profile.ProfileViewModel
import com.cogra.feature.profile.STREAM_ORIGIN
import com.cogra.feature.saved.SavedViewModel
import com.cogra.feature.topics.TOPIC_FROM_STREAM
import com.cogra.feature.topics.TopicViewModel

/**
 * The stream over its origin. IT READS THE ORIGIN'S OWN ViewModel, scoped to
 * the origin's entry directly below the stream — Navigation's documented way
 * for two destinations to share a ViewModel
 * (developer.android.com/training/dependency-injection/hilt-jetpack#viewmodel-navigation,
 * `hiltViewModel(backStackEntry)`). The entry is the one below THIS stream's
 * own entry, not the one below the top: a detail or a profile the stream
 * opens stands above it, and the stream's origin stays the list it was opened
 * from. A stream with no such list under it (nothing reaches one today)
 * closes.
 *
 * THE STREAM IS DRAWN DARK, as its board is (`Reel.jsx:95`, `data-theme`
 * dark); the shell's bar around it keeps the app's theme (seam 513, G14).
 */
@Composable
internal fun ShellScope.ReelDestination(entry: NavBackStackEntry) {
    val route = entry.toRoute<Reel>()
    val origin = remember(route.from) { StreamOrigin.of(route.from) }
    // A door in no list opens the stream holding its one clip (StreamDoors.kt).
    if (origin is StreamOrigin.Door) {
        DoorStreamDestination(entry, route, origin)
        return
    }
    val originEntry = remember(entry) {
        navController.entryBelow(entry)?.takeIf(origin::standsOn)
    }
    if (originEntry == null) {
        LaunchedEffect(entry) { navController.navigateUp() }
        return
    }
    val accountId by authState.accountId.collectAsStateWithLifecycle()
    val source = streamSource(origin, originEntry)
    val thread = entry.threadReturn(navController)
    val (edited, consumeEdited) = entry.navResult(streamEditedKey)
    CograTheme(darkTheme = true) {
        ReelRoute(
            postId = route.postId,
            origin = origin,
            source = source,
            viewerId = accountId,
            doors = reelDoors(),
            // A list's card that opens a comment opens the list's stream with
            // the thread up, landed on it (Reel.md:19).
            asks = StreamDoorAsks(landOn = route.commentId, aimReply = route.aimReply),
            thread = streamThread(thread),
            actDoors = streamActDoors(),
            edited = edited,
            onEditedConsumed = consumeEdited,
        )
    }
}

/**
 * The stream's doors, the same over a list and over one clip: every page it
 * opens stands in its stack, its arrow reading `Back to the stream`.
 */
internal fun ShellScope.reelDoors() = ReelDoors(
    onBack = { navController.navigateUp() },
    onOpenProfile = { handle -> navController.navigate(Profile(handle, from = STREAM_ORIGIN)) },
    // The score opens the trace in the stream's stack (Reel.md:177).
    onOpenTrace = { tap -> navController.navigate(tap.route(TraceOrigin.Stream)) },
    // `postDetail.refsSheet` raised over the stream: its rows (Reel.md:87).
    onOpenTopic = { name -> navController.navigate(Topic(name, from = TOPIC_FROM_STREAM)) },
    onOpenRefActor = { handle -> navController.navigate(Profile(handle, from = STREAM_ORIGIN)) },
    onOpenRefPost = { id -> navController.navigate(PostDetail(id, from = POST_FROM_STREAM)) },
)

/**
 * THE RAIL'S ACTS' DOORS (Reel.md:105-109; ReelMenu.md): the post's edit and
 * its sensitive mark (the edit returns to this stream, `openPostAfterOwnEdit`),
 * the citing wizard (every door to it answers a guest and an applicant, as
 * New post does), the guest gate, and a reading's rows, named back to the
 * stream.
 */
internal fun ShellScope.streamActDoors() = StreamActDoors(
    onEdit = { id -> navController.navigate(ComposePost(id)) },
    onCite = { id -> openComposer(ComposePost(referenceTargetId = id)) },
    onRequireAccount = { requireJoin() }.takeIf { signedIn == false },
    onOpenCitingPost = { id -> navController.navigate(PostDetail(id, from = POST_FROM_STREAM)) },
    onOpenPerson = { handle -> navController.navigate(Profile(handle, from = STREAM_ORIGIN)) },
)

/** A stream clip's tap on a card of [origin]'s list: the stream opened on it, above the list. */
internal fun NavController.openStream(origin: StreamOrigin): (String) -> Unit =
    { postId -> navigate(Reel(postId, from = origin.token)) }

/** The entry directly below [entry] on the back stack, the graph's own root entry aside. */
private fun NavController.entryBelow(entry: NavBackStackEntry): NavBackStackEntry? {
    val stack = currentBackStack.value
    val at = stack.indexOfFirst { it.id == entry.id }
    return if (at > 0) stack[at - 1] else null
}

/** Whether [entry] is the destination this origin's list stands on. */
private fun StreamOrigin.standsOn(entry: NavBackStackEntry): Boolean = when (this) {
    StreamOrigin.Feed -> entry.destination.hasRoute<Feed>()
    StreamOrigin.Saved -> entry.destination.hasRoute<Saved>()
    StreamOrigin.History -> entry.destination.hasRoute<History>()
    is StreamOrigin.Profile -> entry.destination.hasRoute<Profile>()
    is StreamOrigin.Tag -> entry.destination.hasRoute<Topic>()
    StreamOrigin.Search -> entry.destination.hasRoute<Explore>()
    is StreamOrigin.Everything -> entry.destination.hasRoute<Profile>()
    // A door's stream stands on no list ([DoorStreamDestination]).
    is StreamOrigin.Door -> false
}

/** The origin's list, read through its own destination's ViewModel. */
@Composable
private fun streamSource(origin: StreamOrigin, entry: NavBackStackEntry): StreamSource = when (origin) {
    StreamOrigin.Feed -> rememberFeedStream(hiltViewModel<FeedViewModel>(entry))
    StreamOrigin.Saved -> rememberSavedStream(hiltViewModel<SavedViewModel>(entry))
    StreamOrigin.History -> rememberHistoryStream(hiltViewModel<HistoryViewModel>(entry))
    is StreamOrigin.Profile -> rememberProfileStream(hiltViewModel<ProfileViewModel>(entry))
    is StreamOrigin.Tag -> rememberTagStream(hiltViewModel<TopicViewModel>(entry))
    StreamOrigin.Search -> rememberSearchStream(hiltViewModel<ExploreViewModel>(entry), hiltViewModel())
    is StreamOrigin.Everything -> rememberEverythingStream(hiltViewModel<ProfileViewModel>(entry), hiltViewModel())
    is StreamOrigin.Door -> StreamSource(posts = emptyList())
}

/**
 * A PROFILE'S POSTS (`ProfilePosts.md:69`, `:71`): the posts view's cards in
 * the order the read serves, its next page and its tail's Retry; each clip
 * that stands on the stage joins History by the stream's own report.
 */
@Composable
private fun rememberProfileStream(origin: ProfileViewModel): StreamSource {
    val profile by origin.state.collectAsStateWithLifecycle()
    // Only the posts view's cards open the stream, so only its list streams.
    val posts = if (profile.tab == ProfileTab.POSTS) profile.posts else emptyList()
    return StreamSource(
        posts = posts,
        hasMore = profile.tab == ProfileTab.POSTS && profile.hasMore,
        loading = profile.rowsLoading,
        failed = profile.pageFailed,
        onLoadMore = origin::onLoadMore,
        onRetry = origin::onRetryPage,
    )
}

/**
 * A TAG'S PAGE (`TagPage.md:71`): the tagged posts in the page's order, the
 * tag's own clips only. The page reads its list whole, so it holds no more;
 * each clip that stands on the stage joins History by the stream's own report.
 */
@Composable
private fun rememberTagStream(origin: TopicViewModel): StreamSource {
    val topic by origin.state.collectAsStateWithLifecycle()
    val posts = remember(topic.content) { topic.content.mapNotNull { (it.node as? TaggedNode.Post)?.post } }
    return StreamSource(posts = posts)
}

/**
 * EXPLORE'S POST RESULTS (Reel.md:5; ExploreSearch.md, ExplorePerson.md): the
 * post results the search shows, in its order â Ranked or Newest, full
 * matches first, the rows past the seam included â its next pages the
 * search's own; people, tags and comments are never members.
 */
@Composable
private fun rememberSearchStream(origin: ExploreViewModel, holder: ListStreamViewModel): StreamSource {
    val explore by origin.state.collectAsStateWithLifecycle()
    val results = explore.results
    val ids = remember(results) { results?.hits?.mapNotNull { (it.node as? SearchNode.Post)?.id }.orEmpty() }
    return rememberListStream(
        holder = holder,
        ids = ids,
        hasMore = results?.hasNextPage == true,
        loading = explore.loadingMore,
        failed = explore.moreFailed,
        onLoadMore = origin::loadMore,
        onRetry = origin::retryMore,
    )
}

/**
 * A PROFILE'S `Everything` TAB (Reel.md:7; Profile.md, ProfileOther.md,
 * ProfileDeleted.md, ProfileOtherHeld.md): the post every card opens â a
 * post published, edited, tagged or cited; the post whose thread a comment
 * card opens â each once at its first card, in the chronicle's order, its
 * next pages the chronicle's own.
 */
@Composable
private fun rememberEverythingStream(origin: ProfileViewModel, holder: ListStreamViewModel): StreamSource {
    val profile by origin.state.collectAsStateWithLifecycle()
    val everything = profile.tab == ProfileTab.EVERYTHING
    val ids = remember(profile.rows, everything) {
        if (everything) profile.rows.mapNotNull { it.link?.postId }.distinct() else emptyList()
    }
    return rememberListStream(
        holder = holder,
        ids = ids,
        hasMore = everything && profile.hasMore,
        loading = profile.rowsLoading,
        failed = profile.pageFailed,
        onLoadMore = origin::onLoadMore,
        onRetry = origin::onRetryPage,
    )
}

/** The post a chronicle card opens: the post itself, or the post whose thread holds the comment. */
private val RecordLink.postId: String
    get() = when (this) {
        is RecordLink.ToPost -> postId
        is RecordLink.ToComment -> postId
    }
