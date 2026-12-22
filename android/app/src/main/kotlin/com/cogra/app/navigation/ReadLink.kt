// THE LINKS THAT TRAVEL, READ AS THE APP'S OWN SCREENS (auth.md "Link URLs";
// jakob 2026-12-17: every link opens the app first, the app claiming the kinds
// that travel by their listed paths). The manifest's App Links filter claims
// the paths; this file reads a claimed URL into the screen it opens and opens
// it by the layer law (design/readme.md §4, *Navigation*).
//
// NO LINK RIDES `handleDeepLink` INTO A RUNNING APP. Navigation's implicit deep
// link clears the task's back stack when the intent carries
// FLAG_ACTIVITY_NEW_TASK, as a link tapped in a mail or a chat does
// (developer.android.com/guide/navigation/design/deep-link, "Implicit deep links
// and the back stack"), and the layer law asks the opposite: a link opens ON TOP
// of the state the app was in, and back returns to exactly that state. So it
// opens with the app's ordinary `navigate`: the read links by their screens'
// routes, the invite, the ask and the mailed links by the `navDeepLink` patterns
// their landings carry ([openLandingOnTop]). Those patterns also answer the
// launch intent, the one the NavController reads itself.

package com.cogra.app.navigation

import android.content.Intent
import android.net.Uri
import androidx.navigation.NavController

/** A claimed link that opens one of the app's read screens. */
internal sealed interface ReadLink {
    /** `/posts/<id>`, and `?comment=<id>` landing the thread on that comment (design/readme.md §4). */
    data class Post(val postId: String, val commentId: String? = null) : ReadLink

    /** `/u/<handle>`: someone's profile, the reader's own the Profile tab's root (Profile.md:29). */
    data class Person(val handle: String) : ReadLink

    /**
     * `/u/<handle>/opinions` (`?tab=by` the page's Given side): the web's own
     * address for the opinions page. It does not travel, but the `/u/` claim
     * cannot leave it out, so it opens the page the web would show.
     */
    data class Opinions(val handle: String, val given: Boolean) : ReadLink

    /** `/topics/<name>`: a tag's page, owned by Explore (design/readme.md §4). */
    data class Tag(val name: String) : ReadLink
}

/**
 * The read screen [uri] names, or null for any other address — the mailed
 * links, a path this client does not draw, an address of another host.
 *
 * Segments are read DECODED ([Uri.getPathSegments]): the web writes a tag
 * name through `encodeURIComponent` and this app writes it bare, and both
 * forms read the same name. A legal tag name is ASCII `[A-Za-z0-9._-]`
 * (hashtag.md "Legality"), which neither form changes; a name outside it is
 * read as written and meets the tag page's own answer.
 *
 * Only `comment` and the opinions page's `tab` are read from the query: the
 * web's in-app parameters (`from`, `published`, `edited`, `reply`) never
 * travel as meaning, and a shared link must never fire an author's landing.
 */
internal fun readLinkOf(uri: Uri, webOrigin: String): ReadLink? {
    if (!uri.isOnOrigin(webOrigin)) return null
    val segments = uri.pathSegments.orEmpty()
    val head = segments.firstOrNull() ?: return null
    val id = segments.getOrNull(1)?.takeIf { it.isNotEmpty() } ?: return null
    val deeper = segments.drop(2)
    return when {
        head == POSTS_SEGMENT && deeper.isEmpty() ->
            ReadLink.Post(id, uri.getQueryParameter(COMMENT_PARAM)?.takeIf { it.isNotEmpty() })
        head == PROFILE_SEGMENT && deeper.isEmpty() -> ReadLink.Person(id)
        head == PROFILE_SEGMENT && deeper == listOf(OPINIONS_SEGMENT) ->
            ReadLink.Opinions(id, given = uri.getQueryParameter(OPINIONS_TAB_PARAM) == OPINIONS_GIVEN)
        head == TOPICS_SEGMENT && deeper.isEmpty() -> ReadLink.Tag(id)
        else -> null
    }
}

/**
 * [intent]'s link moved onto the web origin the app's patterns are written
 * against, or [intent] itself when it carries none of this host's links.
 *
 * The filter claims `http` beside `https`, as the App Links page asks of
 * every App Links filter (developer.android.com/training/app-links/
 * add-applinks, "Schemes"), and it claims the host on any port. Every
 * `navDeepLink` pattern is written on [webOrigin], so an `http://` or
 * port-variant address of the same host is rewritten onto it before
 * Navigation reads it — path, query and fragment kept, encoded as they came.
 */
internal fun Intent.onWebOrigin(webOrigin: String): Intent {
    val link = data ?: return this
    if (!link.isOnHost(webOrigin) || link.isOnOrigin(webOrigin)) return this
    val moved = Uri.parse(webOrigin).buildUpon()
        .encodedPath(link.encodedPath)
        .encodedQuery(link.encodedQuery)
        .encodedFragment(link.encodedFragment)
        .build()
    return Intent(this).setData(moved)
}

/**
 * Opens [link] by the layer law (design/readme.md §4, *Navigation*).
 *
 * WARM, IT OPENS ON TOP OF WHATEVER STOOD, and back returns to exactly that:
 * a tab's screen, and equally sign-in, a funnel screen such as a half-filled
 * Join form, or a mail landing — "Following a link never costs the reader
 * what they were doing" (design's reading, seam 702). The screen beneath
 * keeps its state as any screen under a drill-in does: its back-stack entry,
 * its view model and its saved state stay. [cold] — the app opened by the
 * link, with no prior state — back lands on the owning tab's root: Feed for
 * a post, a comment and a profile, Explore for a tag.
 *
 * The reader's own profile is the Profile tab's root, never a drill-in
 * (Profile.md:27, :29), so a link to the handle the shell knows as theirs
 * opens that root at once; a handle not yet known as theirs opens as a
 * profile, which hands itself over once its read answers.
 */
internal fun NavController.openReadLink(link: ReadLink, ownHandle: String?, cold: Boolean) {
    val own = ownHandle != null && (link as? ReadLink.Person)?.handle == ownHandle
    if (cold) {
        startOnFeedRoot()
        if (link is ReadLink.Tag) selectTab(TopLevelTab.EXPLORE, onReselect = {})
    }
    when (link) {
        is ReadLink.Post -> navigate(PostDetail(link.postId, commentId = link.commentId))
        is ReadLink.Tag -> navigate(Topic(link.name))
        is ReadLink.Person -> if (own) openTabRoot(TopLevelTab.PROFILE) else navigate(Profile(link.handle))
        is ReadLink.Opinions -> {
            // The page stands in the profile's stack, over the profile it counts
            // (ProfileStances.md): back returns to that profile.
            if (ownHandle != null && link.handle == ownHandle) {
                openTabRoot(TopLevelTab.PROFILE)
                navigate(ProfileStances(handle = null, given = link.given))
            } else {
                navigate(Profile(link.handle))
                navigate(ProfileStances(link.handle, given = link.given))
            }
        }
    }
}

/**
 * Opens the invite's, the ask's or a mailed link's landing on top of a running
 * app, where nothing beneath it moves (jakob 2026-12-22, seam 751). An address
 * no landing takes changes nothing.
 *
 * The entry carries [openedOnTopKey]: a stack whose bottom is sign-in looks the
 * same whether a link opened over sign-in or opened the app, and only the first
 * has a place to return to.
 */
internal fun NavController.openLandingOnTop(link: Uri) {
    if (!graph.hasDeepLink(link)) return
    navigate(link)
    reportToCurrent(openedOnTopKey, true)
}

private fun Uri.isOnHost(webOrigin: String): Boolean {
    val origin = Uri.parse(webOrigin)
    return (scheme == "https" || scheme == "http") && host.equals(origin.host, ignoreCase = true)
}

private fun Uri.isOnOrigin(webOrigin: String): Boolean {
    val origin = Uri.parse(webOrigin)
    return scheme == origin.scheme && host.equals(origin.host, ignoreCase = true) && port == origin.port
}

private const val POSTS_SEGMENT = "posts"
private const val PROFILE_SEGMENT = "u"
private const val OPINIONS_SEGMENT = "opinions"
private const val TOPICS_SEGMENT = "topics"
private const val COMMENT_PARAM = "comment"
private const val OPINIONS_TAB_PARAM = "tab"

/** The web's `?tab=by`, the opinions page's Given side (web `opinions-route.ts` `directionOf`). */
private const val OPINIONS_GIVEN = "by"
