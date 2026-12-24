// THE CHRONICLE (Profile.md:23-35; `_shared.jsx` `ChronicleList`,
// `ContentRow variant="chronicle"`): one act to a card, newest first, each
// card leading with its act's disc, then its verb and snippet, its age on the
// trailing edge. No Show more, no page numbers, no count of what is left —
// the next page arrives as the reader keeps going.

package com.cogra.feature.profile

import androidx.annotation.StringRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ChatBubble
import androidx.compose.material.icons.filled.DynamicFeed
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.Person
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.semantics
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.atom.ContentRow
import com.cogra.core.designsystem.v2.atom.ContentRowDisc
import com.cogra.core.designsystem.v2.atom.ContentRowSecond
import com.cogra.core.designsystem.v2.atom.InlineAction
import com.cogra.core.designsystem.v2.atom.InlineSize
import com.cogra.core.designsystem.v2.atom.LoadingState
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.domain.ActFamily
import com.cogra.domain.RecordAbout
import com.cogra.domain.RecordAct
import com.cogra.domain.RecordLink
import com.cogra.domain.RecordRow
import com.cogra.domain.ageLadder
import kotlinx.coroutines.delay
import java.time.Instant

/**
 * One act (`ContentRow` chronicle), keyed by its place newest first (the
 * board's key rule: two acts can read alike). A card with somewhere to go
 * opens its post, or its comment in the thread, landed on (Profile.md:85,
 * ProfileOther.md:93); one with nowhere to go is the same card, inert.
 */
@Composable
internal fun ChronicleAct(
    row: RecordRow,
    position: Int,
    own: Boolean,
    now: Instant,
    node: DataNode,
    onOpen: (RecordLink) -> Unit,
) {
    val aside = asideOf(row)?.let { (words, handle) ->
        if (handle == null) stringResource(words) else stringResource(words, handle)
    }
    ContentRow(
        title = stringResource(verbOf(row, own)),
        titleAside = aside,
        disc = discOf(row),
        second = row.snippet?.takeIf { it.isNotBlank() }?.let { words -> { ContentRowSecond(words) } },
        // A landed act's age is its landing; a post or comment still settling
        // has none yet, so its age is its signing, `Still settling` under it
        // (Profile.md:31).
        trailing = (row.landedAt ?: row.signedAt)?.let { ageLadder(it, now) },
        pending = row.pending,
        onOpen = row.link?.let { link -> { onOpen(link) } },
        node = node.keyed(position.toString()),
        testTag = "chronicle_row",
        modifier = Modifier.padding(horizontal = Space.x4),
    )
}

/**
 * THE CHRONICLE'S VERBS, ONE PER FAMILY IT LISTS (copy-voice, the profile;
 * round 22, seam 245 ask 10), read from the record's own `act` (#324): the
 * title is the act, past tense, its actor the profile's owner and never
 * named. An opinion is the reader's word for both stance families —
 * "stance" never reaches a screen. A family with no blessed verb keeps the
 * unblessed `Did something`.
 */
internal fun verbOf(row: RecordRow, own: Boolean): Int = when (row.family) {
    ActFamily.PUBLISH -> if (row.genesis) R.string.chronicle_published else R.string.chronicle_edited_post
    ActFamily.REVIEW -> if (row.genesis) R.string.chronicle_commented else R.string.chronicle_edited_comment
    ActFamily.REGISTRATION -> registrationVerb(row, own)
    ActFamily.OPINION, ActFamily.AFFINITY -> opinionVerb(row)
    ActFamily.TAG -> tagVerb(row)
    ActFamily.REFERENCE -> citationVerb(row)
    else -> R.string.chronicle_acted
}

/** The account's own anchoring registration is `Joined`; every later one updates the profile. */
private fun registrationVerb(row: RecordRow, own: Boolean): Int = when {
    row.act == RecordAct.GENESIS -> R.string.chronicle_joined
    own -> R.string.chronicle_profile_yours
    else -> R.string.chronicle_profile_theirs
}

/** An opinion given, the one that vouched someone in, or a record a walk-back signed. */
private fun opinionVerb(row: RecordRow): Int = when (row.act) {
    RecordAct.WALK_BACK -> R.string.chronicle_walked_back
    RecordAct.VOUCH -> R.string.chronicle_vouched
    else -> R.string.chronicle_opinion
}

/** A tag declared or taken off (a tag at `(0, 0)`), by what it was put on. */
private fun tagVerb(row: RecordRow): Int = when (row.about) {
    RecordAbout.POST -> if (row.untag) R.string.chronicle_untagged_post else R.string.chronicle_tagged_post
    RecordAbout.COMMENT -> if (row.untag) R.string.chronicle_untagged_comment else R.string.chronicle_tagged_comment
    else -> R.string.chronicle_acted
}

/**
 * A citation, by what it cites: a person is mentioned. One taken back reads
 * its own verb, the act the server reads off the counter-batch (copy-voice,
 * *A citation*).
 */
private fun citationVerb(row: RecordRow): Int = when {
    row.act == RecordAct.WITHDRAWAL -> R.string.chronicle_withdrew_citation
    row.about == RecordAbout.PERSON -> R.string.chronicle_mentioned
    row.about == RecordAbout.POST -> R.string.chronicle_cited_post
    row.about == RecordAbout.COMMENT -> R.string.chronicle_cited_comment
    else -> R.string.chronicle_acted
}

/**
 * The aside names the target (copy-voice, the profile): an opinion's or a
 * walk-back's `on @mira` · `on a post` · `on a comment` · `on #saltmaps`, a
 * vouch's or a mention's `@rafa`, a tag's `#saltmaps`. A string resource and
 * the argument it takes, if any.
 */
internal fun asideOf(row: RecordRow): Pair<Int, String?>? {
    val handle = row.targetHandle
    return when (row.family) {
        ActFamily.OPINION, ActFamily.AFFINITY -> when {
            row.act == RecordAct.VOUCH -> handle?.let { R.string.chronicle_person to it }
            handle != null -> R.string.chronicle_opinion_on to handle
            row.about == RecordAbout.POST -> R.string.chronicle_on_post to null
            row.about == RecordAbout.COMMENT -> R.string.chronicle_on_comment to null
            row.topic != null -> R.string.chronicle_on_topic to row.topic
            else -> null
        }
        ActFamily.TAG -> row.topic?.let { R.string.chronicle_topic to it }
        ActFamily.REFERENCE ->
            handle?.takeIf { row.about == RecordAbout.PERSON }?.let { R.string.chronicle_person to it }
        else -> null
    }
}

/** Each act's disc, by kind (copy-voice, the profile's chronicle verbs). */
internal fun discOf(row: RecordRow): ContentRowDisc {
    val opinion = row.opinion
    return when {
        row.family == ActFamily.PUBLISH -> ContentRowDisc.Glyph(Icons.Filled.DynamicFeed)
        row.family == ActFamily.REVIEW -> ContentRowDisc.Glyph(Icons.Filled.ChatBubble)
        row.family == ActFamily.REGISTRATION -> ContentRowDisc.Glyph(Icons.Filled.Person)
        // Every record a walk-back signs wears 🤷 — never the counter-record's
        // own face, which would read as an opinion against.
        row.act == RecordAct.WALK_BACK -> ContentRowDisc.WalkedBack
        // The stance record's own face — which (0, 0) it reads, from the
        // record's own `severed`.
        opinion != null -> ContentRowDisc.Face(opinion.directed, opinion.interest, severed = opinion.severed)
        // A tag wears the `#` mark, as Explore's `Your topics` door does.
        row.family == ActFamily.TAG -> ContentRowDisc.Letter("#")
        // A mention wears the person's own disc; a cited thing its own glyph.
        row.family == ActFamily.REFERENCE -> when (row.about) {
            RecordAbout.PERSON -> ContentRowDisc.Monogram(row.targetHandle ?: "")
            RecordAbout.POST -> ContentRowDisc.Glyph(Icons.Filled.DynamicFeed)
            RecordAbout.COMMENT -> ContentRowDisc.Glyph(Icons.Filled.ChatBubble)
            null -> ContentRowDisc.Glyph(Icons.Filled.History)
        }
        else -> ContentRowDisc.Glyph(Icons.Filled.History)
    }
}

/**
 * THE NEXT PAGE ARRIVES BECAUSE THE READER KEPT GOING (Profile.md:31): asked
 * a few rows short of the end, never by a button.
 */
@Composable
internal fun LoadNextAtTheTail(list: LazyListState, rows: Int, ready: Boolean, onLoadMore: () -> Unit) {
    LaunchedEffect(list, ready, rows) {
        snapshotFlow { list.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: -1 }
            .collect { last ->
                // The list's last items are the header's; the acts follow.
                val nearEnd = last >= list.layoutInfo.totalItemsCount - TAIL_DISTANCE
                if (ready && nearEnd) onLoadMore()
            }
    }
}

/**
 * A card tab whose first page is the one asked for (`ProfileTabFirstPage`):
 * the view's node, whose `loading` and `moreFault` it wears, and the
 * first-page family's words for a page that did not arrive.
 */
internal data class TabFirstPage(val view: DataNode, @param:StringRes val fault: Int)

/**
 * What stands where the next page will: `Loading…` once it is 200ms late
 * (Profile.md:33 — never a spinner), or the quiet failure line with Retry
 * (Profile.md:35 — never the error colour; copy-voice.md `Couldn't load
 * more` · `Retry`). On a card tab still waiting for its first page
 * ([firstPage]) the same wait wears the view's `loading`, and a first page
 * that did not arrive reads the first-page line ([TabFirstPageFault]).
 *
 * The wait belongs to the read it was started for ([read], the tab asked):
 * a tab switched mid-read, a Retry or a first page turning into a next one
 * starts its own 200ms, never inheriting an older read's clock.
 */
@Composable
internal fun ChronicleTail(
    paging: Boolean,
    failed: Boolean,
    onRetry: () -> Unit,
    read: ProfileTab? = null,
    firstPage: TabFirstPage? = null,
) {
    val first = firstPage != null
    var late by remember(paging, read, first) { mutableStateOf(false) }
    LaunchedEffect(paging, read, first) {
        if (paging) {
            delay(LOADING_AFTER_MS)
            late = true
        }
    }
    when {
        failed && firstPage != null -> TabFirstPageFault(firstPage, onRetry)
        paging && late && firstPage != null -> LoadingState(
            testTag = (firstPage.view / "loading").tag,
            modifier = Modifier.padding(horizontal = Space.x4),
        )
        failed -> Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(Space.x3),
            modifier = Modifier.padding(horizontal = Space.x4, vertical = Space.x2),
        ) {
            Text(
                text = stringResource(R.string.profile_more_failed),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.testTag("profile_rows_failed"),
            )
            InlineAction(stringResource(R.string.profile_more_retry), onRetry, testTag = "profile_rows_retry")
        }
        paging && late -> LoadingState(
            testTag = "profile_rows_loading",
            modifier = Modifier.padding(horizontal = Space.x4, vertical = Space.x2),
        )
    }
}

/**
 * A CARD TAB'S FIRST PAGE THAT DID NOT ARRIVE (ProfilePosts.md:23,
 * ProfileComments.md:27; `_shared.jsx` `ProfileTabFirstPage`): one quiet
 * line where the list would stand — body-medium in the secondary ink, never
 * the error colour, never a full-tab fault — ending in its inline Retry
 * (`InlineAction size="sm"`), which asks the first page again. The list's
 * own 8dp top stands above it; the board's `16px` gutter and `16px` foot
 * around it.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun TabFirstPageFault(firstPage: TabFirstPage, onRetry: () -> Unit) {
    val fault = firstPage.view / "moreFault"
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(Space.x1),
        itemVerticalAlignment = Alignment.CenterVertically,
        modifier = Modifier
            .fillMaxWidth()
            .padding(start = Space.x4, end = Space.x4, bottom = Space.x4)
            .semantics(mergeDescendants = true) {}
            .dataNode(fault),
    ) {
        Text(
            text = stringResource(firstPage.fault),
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
        InlineAction(
            stringResource(R.string.profile_more_retry),
            onRetry,
            size = InlineSize.Small,
            node = fault / "retry",
        )
    }
}

/** How close to the end of the list the next page is asked for. */
private const val TAIL_DISTANCE = 5

/** How long a next page may take before `Loading…` stands for it (Profile.md:33). */
internal const val LOADING_AFTER_MS = 200L
