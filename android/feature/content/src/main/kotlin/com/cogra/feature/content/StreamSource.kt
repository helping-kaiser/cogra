// WHAT A STREAM NARROWS (`Reel.md:3`): "the feed it narrowed, Saved's cards,
// History's rows, the profile's posts or a tag page's list". Each origin is
// read through its own destination's ViewModel, reached by the shell through
// the origin's back-stack entry (Navigation's documented way to share a
// ViewModel with a destination above it:
// developer.android.com/training/dependency-injection/hilt-jetpack#viewmodel-navigation),
// so the stream pages through the very list the reader was reading — its
// loaded pages, its order, its own way to its next page — and no second copy
// of any list exists to drift from it. Nothing here ranks or sorts.

package com.cogra.feature.content

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.cogra.domain.PostView
import com.cogra.domain.feed.FeedCard
import com.cogra.domain.history.HistoryCard
import com.cogra.domain.saved.SavedCard
import com.cogra.feature.saved.SavedViewModel
import com.cogra.feature.saved.rememberHiddenSet
import com.cogra.feature.saved.viewState

/**
 * The origin's list as it stands now and its way to more: [posts] the list's
 * posts in the list's own order, every kind but posts left out (the stream
 * narrows them further to its clips); [hasMore] the origin holds rows past
 * what it read; [loading] a further page is on its way; [failed] the last
 * further page did not come (`Reel.md:131`); [onRetry] asks it again (`:133`).
 * A clip standing on the stage is seen whatever the origin (seam 511 G9);
 * [onSeen] and [onSeenCheckpoint] are only for an origin whose list cuts what
 * it reports — the feed's tail — and null leaves the report to the stream's
 * own call on the app's one seen tracker ([ReelViewModel.onSeen]). [waiting]:
 * the one clip a door's stream holds is still being read, so nothing is
 * offered yet ([rememberDoorStream]).
 */
class StreamSource(
    val posts: List<PostView>,
    val hasMore: Boolean = false,
    val loading: Boolean = false,
    val failed: Boolean = false,
    val onLoadMore: () -> Unit = {},
    val onRetry: () -> Unit = onLoadMore,
    val onSeen: ((postId: String) -> Unit)? = null,
    val onSeenCheckpoint: (() -> Unit)? = null,
    val waiting: Boolean = false,
)

/**
 * Where a stream was opened from: the list it narrows, and so the way back's
 * name (`Reel.md:245`). Carried on the route as [token].
 */
sealed interface StreamOrigin {
    val token: String

    /** The feed it narrowed: `Back to feed`. */
    data object Feed : StreamOrigin {
        override val token = "feed"
    }

    /** Saved's cards: `Back to Saved`. */
    data object Saved : StreamOrigin {
        override val token = "saved"
    }

    /** History's rows: `Back to History`. */
    data object History : StreamOrigin {
        override val token = "history"
    }

    /** A profile's posts: `Back to your profile` on the reader's own, `Back to the profile` on another's. */
    data class Profile(val own: Boolean) : StreamOrigin {
        override val token = if (own) OWN_PROFILE else PROFILE
    }

    /** A tag's page, its clips the ones tagged with [name]: `Back to #name` (seam 511 G2, as the web's PR 732). */
    data class Tag(val name: String) : StreamOrigin {
        override val token = "$TAG_PREFIX$name"
    }

    /**
     * EXPLORE'S POST RESULTS (`Reel.md:5`, lane F): the search's post results in
     * the results' order, its next pages the search's own: `Back to the search`.
     */
    data object Search : StreamOrigin {
        override val token = "search"
    }

    /**
     * A PROFILE'S `Everything` TAB (`Reel.md:7`, lanes F and G): the post every
     * card opens, once each at its first card, in the chronicle's order;
     * `Back to your profile` on the reader's own, `Back to the profile` on another's.
     */
    data class Everything(val own: Boolean) : StreamOrigin {
        override val token = if (own) OWN_EVERYTHING else EVERYTHING
    }

    /**
     * A DOOR IN NO LIST WHOSE MEDIA OPENS THE STREAM (`Reel.md:7`): a
     * notification, a reference or citing row, a comment's head row or card, a
     * comment's target, the landing after creating or editing. The stream holds
     * that one clip (`:9`), and `reel.backDisc` names where the door stood by
     * the post detail's origin table, [from] the `from` the post's page would
     * have carried — `Back to feed` with none (`:247`).
     */
    data class Door(val from: String?) : StreamOrigin {
        override val token = if (from == null) DOOR else "$DOOR_PREFIX$from"
    }

    companion object {
        private const val PROFILE = "profile"
        private const val OWN_PROFILE = "own-profile"
        private const val TAG_PREFIX = "tag:"
        private const val DOOR = "door"
        private const val DOOR_PREFIX = "door:"
        private const val EVERYTHING = "everything"
        private const val OWN_EVERYTHING = "own-everything"

        /**
         * The origin a route's token names; one no origin carries names the
         * feed, the stream's home root (`Reel.md:93`).
         */
        fun of(token: String): StreamOrigin = when {
            token == DOOR -> Door(null)
            token.startsWith(DOOR_PREFIX) -> Door(token.removePrefix(DOOR_PREFIX))
            token == Saved.token -> Saved
            token == Search.token -> Search
            token == EVERYTHING -> Everything(own = false)
            token == OWN_EVERYTHING -> Everything(own = true)
            token == History.token -> History
            token == PROFILE -> Profile(own = false)
            token == OWN_PROFILE -> Profile(own = true)
            token.startsWith(TAG_PREFIX) -> Tag(token.removePrefix(TAG_PREFIX))
            else -> Feed
        }
    }
}

/** `reel.backDisc`'s name: where the stream was opened from (`Reel.md:245`, `:247`). */
@Composable
internal fun StreamOrigin.backLabel(): String = when (this) {
    StreamOrigin.Feed -> stringResource(R.string.content_reel_back_feed)
    StreamOrigin.Saved -> stringResource(R.string.content_back_saved)
    StreamOrigin.History -> stringResource(R.string.content_back_history)
    is StreamOrigin.Profile -> stringResource(
        if (own) R.string.content_back_own_profile else R.string.content_back_profile,
    )
    is StreamOrigin.Tag -> stringResource(R.string.content_reel_back_tag, name)
    StreamOrigin.Search -> stringResource(R.string.content_back_search)
    is StreamOrigin.Everything -> stringResource(
        if (own) R.string.content_back_own_profile else R.string.content_back_profile,
    )
    // The draft is named on the post's page alone: no label is ruled for a clip its marker opens.
    is StreamOrigin.Door -> postOriginBack(from.takeUnless { it == POST_FROM_DRAFT })
        ?: stringResource(R.string.content_reel_back_feed)
}

/**
 * THE FEED AS IT IS DRAWN (FeedScreen's own cut): the hidden people's rows
 * out, its next window asked with no ranking call, a failed window
 * (`TransportFault.APPEND`) asked again by the feed's own Retry, and its
 * seen reports through the feed's own tracker, which never reports the tail
 * (FeedSeenTail.md).
 */
@Composable
fun rememberFeedStream(origin: FeedViewModel): StreamSource {
    val feed by origin.state.collectAsStateWithLifecycle()
    val hidden = rememberHiddenSet().viewState()
    val posts = remember(feed.cards, hidden) {
        feed.cards.filterNot { hidden.hides(it.authorId, it.id) }.mapNotNull { (it as? FeedCard.Post)?.post }
    }
    return StreamSource(
        posts = posts,
        hasMore = feed.hasNextPage,
        loading = feed.loadingMore,
        failed = feed.transportFault == TransportFault.APPEND,
        onLoadMore = origin::loadMore,
        onSeen = { id -> origin.seenCards.onCardsSeen(listOf(id)) },
        onSeenCheckpoint = origin.seenCards::onSeenCheckpoint,
    )
}

/**
 * SAVED'S CARDS (`Saved.md:41`): its posts in its order, a hidden account's
 * things kept as Saved keeps them (ruling 49d); its next page and its Retry.
 */
@Composable
fun rememberSavedStream(origin: SavedViewModel): StreamSource {
    val saved by origin.state.collectAsStateWithLifecycle()
    val posts = remember(saved.entries) { saved.entries.mapNotNull { (it.card as? SavedCard.Post)?.post } }
    return StreamSource(
        posts = posts,
        hasMore = saved.hasNextPage,
        loading = saved.loadingMore,
        failed = saved.moreFailed,
        onLoadMore = origin::loadMore,
        onRetry = origin::retryMore,
    )
}

/**
 * HISTORY'S ROWS (`History.md:67`): its posts in its order, already cut of
 * the hidden people as History draws them; its next page asked again on
 * Retry.
 */
@Composable
fun rememberHistoryStream(origin: HistoryViewModel): StreamSource {
    val history by origin.state.collectAsStateWithLifecycle()
    val posts = remember(history.entries) { history.entries.mapNotNull { (it.card as? HistoryCard.Post)?.post } }
    return StreamSource(
        posts = posts,
        hasMore = history.hasNextPage,
        loading = history.loadingMore,
        failed = history.moreFailed,
        onLoadMore = origin::loadMore,
    )
}
