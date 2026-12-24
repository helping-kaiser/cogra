// THE DOOR TO `Didn't sign` (Feed.md:3-:11; ApplicantFeed.md:3, :7;
// `_shared.jsx` `DidntSignCard`): one task card at the feed's head, its count
// line as the title — `1 thing didn't sign.`, `{n} things didn't sign.` — and
// `Review` at its end, the feed card's ground with the brand ring and the
// mark, never the olive. It stands as long as the account has a row, has no
// dismiss, and goes with the last row.
//
// THE SWEEP rides the door: each time the feed's head is built for an
// account, its rows are asked after once (DidntSign.md:61, seam 650 point 3)
// — a taken row leaves, an expired one leaves and raises its did-not-land
// card in the rows' own store, in one edit (`ComposeExpired`: the post's, the
// profile change's, and every other family's, ComposeExpired.md:13, :17).
// THE CARDS ARE READ FROM THAT STORE (ComposeExpired.md:23, jakob
// 2026-12-17): sealed with the rows, back with them, cleared and erased with
// them, and never shown under another account.

package com.cogra.feature.content.didntsign

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.ButtonSize
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.TaskCard
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.domain.CograLog
import com.cogra.domain.didntsign.DidntLandCard
import com.cogra.domain.didntsign.DidntSignFeeder
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.didntsign.SweepReads
import com.cogra.domain.didntsign.ViewerStagedWritesRepository
import com.cogra.domain.didntsign.keptPicksName
import com.cogra.domain.faultClasses
import com.cogra.domain.store.TokenStore
import com.cogra.feature.content.R
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.io.IOException
import javax.inject.Inject

/** `feed.didntSign`, registered on `Feed` and `ApplicantFeed` (nodes.json). */
internal val FEED_DIDNT_SIGN = DataNode("feed") / "didntSign"

@HiltViewModel
class DidntSignDoorViewModel @Inject constructor(
    private val rows: DidntSignRows,
    private val tokens: TokenStore,
    private val feeders: Set<@JvmSuppressWildcards DidntSignFeeder>,
    private val staged: ViewerStagedWritesRepository,
) : ViewModel() {

    /** How many rows the signed-in account has; the card stands while it is above zero. */
    val count: StateFlow<Int> = rows.watch()
        .map { it.size }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), 0)

    /**
     * The signed-in account's did-not-land cards as the rows' store holds them,
     * newest first (ComposeExpired.md:19, :23): sealed, cleared and erased with
     * the rows, standing through a process death until each card's Dismiss.
     */
    private val cards: StateFlow<List<DidntLandCard>> = rows.watchCards()
        .stateIn(viewModelScope, SharingStarted.Eagerly, emptyList())

    private val post: StateFlow<DidntLandCard?> = cards
        .map { all -> all.firstOrNull { it.kind == DidntSignKind.POST } }
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    /** The post's `Your post didn't land` card's label (one per account, as today), until dismissed. */
    val expiredPost: StateFlow<String?> = post
        .map { it?.name }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), null)

    /** When that card arrived (ms since the epoch): did-not-land cards stand newest first (ComposeExpired.md:19). */
    val expiredPostAt: StateFlow<Long?> = post
        .map { it?.at }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), null)

    private val profileChange: StateFlow<DidntLandCard?> = cards
        .map { all -> all.firstOrNull { it.kind == DidntSignKind.PROFILE_CHANGE } }
        .stateIn(viewModelScope, SharingStarted.Eagerly, null)

    /** Whether the active account's `Your profile change didn't land` stands (ComposeExpired.md:13). */
    val profileChangeExpired: StateFlow<Boolean> = profileChange
        .map { it != null }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), false)

    /** When the profile change's card arrived, or null while none stands (ComposeExpired.md:17). */
    val profileChangeExpiredAt: StateFlow<Long?> = profileChange
        .map { it?.at }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), null)

    /**
     * The other families' cards (ComposeExpired.md:13, :17): a comment's, an
     * edit's, an opinion's, a vouch's, a walk-back's or the kept picks' batch's,
     * newest first, each until dismissed. Android writes no row of these kinds
     * yet; the cards stand ready.
     */
    val actsNotLanded: StateFlow<List<ActNotLanded>> = cards
        .map { all -> all.filter { it.kind in ACT_CARD_KINDS }.map { ActNotLanded(it.id, it.kind, it.name, it.at) } }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), emptyList())

    init {
        viewModelScope.launch {
            val account = tokens.current()?.accountId ?: return@launch
            // A row with nothing staged is asked after before it expires: its
            // first try may have reached the server after all (seam 650 point 2).
            val reads = SweepReads(feeders) { staged.viewerStagedWrites() }
            try {
                // An expired row leaves and raises its card in the store, in one
                // edit; the cards above follow the store.
                rows.sweep(account, reads = reads)
            } catch (e: IOException) {
                // The device's own store did not answer: nothing is known to have left.
                CograLog.w(TAG) { "the rows were not swept: ${e.faultClasses()}" }
            }
        }
    }

    /** `feed.didntLand.dismiss` on one family's card: it leaves the feed for good (ComposeExpired.md:11). */
    fun dismissAct(card: ActNotLanded) = dismiss(card.id)

    /** `feed.didntLand.dismiss` (or `Open the draft`) on the post's card. */
    fun dismissExpired() {
        post.value?.let { dismiss(it.id) }
    }

    /** `feed.didntLand.dismiss` on the profile change's card: it leaves the feed (ComposeExpired.md:11). */
    fun dismissProfileChange() {
        profileChange.value?.let { dismiss(it.id) }
    }

    /**
     * Under the account signed in at the press: a card of another account is
     * never in its value, so it is never touched. A store that did not answer
     * keeps the card standing.
     */
    private fun dismiss(id: String) {
        viewModelScope.launch {
            val account = tokens.current()?.accountId ?: return@launch
            try {
                rows.dismissCard(account, id)
            } catch (e: IOException) {
                // The card stands until a Dismiss the store answers.
                CograLog.w(TAG) { "a dismissed card stays: ${e.faultClasses()}" }
            }
        }
    }

    private companion object {
        const val STOP_TIMEOUT_MS = 5_000L
        const val TAG = "DidntSignDoor"
    }
}

/** One family's did-not-land card: its id in the store, the row's kind, what the act was about, and when it arrived. */
data class ActNotLanded(val id: String, val kind: DidntSignKind, val name: String, val at: Long)

/** The families whose expired row turns into its own card here (ComposeExpired.md:13, :17). */
internal val ACT_CARD_KINDS = setOf(
    DidntSignKind.COMMENT,
    DidntSignKind.EDIT,
    DidntSignKind.OPINION,
    DidntSignKind.VOUCH,
    DidntSignKind.WALK_BACK,
    DidntSignKind.KEPT_BATCH,
)

/**
 * `feed.didntLand`, registered on `ComposeExpired` (nodes.json), keyed by the
 * card's place among the did-not-land cards, newest first, counted from 1
 * (round 88 lane H); its parts wear the bare path, as `didntSign.unsigned`'s do.
 */
internal val FEED_DIDNT_LAND = DataNode("feed") / "didntLand"

/**
 * `Your profile change didn't land` (ComposeExpired.md:13, :15; copy-voice
 * *A post that didn't land*): the post's notice, named for its family, its
 * body naming what the act was about, with `Dismiss` alone — no draft is
 * promised. The feed card's ground, not the olive (`TaskCard`).
 */
@Composable
fun ProfileChangeDidntLandCard(onDismiss: () -> Unit, position: Int = 1) {
    TaskCard(
        title = stringResource(R.string.content_profile_change_didnt_land_title),
        body = stringResource(R.string.content_profile_change_didnt_land_body),
        node = FEED_DIDNT_LAND.keyed("$position"),
        notice = false,
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(Space.x2, Alignment.End),
        ) {
            CograButton(
                text = stringResource(R.string.content_expired_dismiss),
                onClick = onDismiss,
                kind = ButtonKind.Text,
                size = ButtonSize.Compact,
                testTag = (FEED_DIDNT_LAND / "dismiss").tag,
                drawnBox = true,
            )
        }
    }
}

/**
 * A comment's, an edit's, an opinion's, a vouch's, a walk-back's or the kept picks' did-not-land card
 * (ComposeExpired.md:13, :15; `ComposeExpired.jsx` `kind`, round 88): the
 * post's card titled for its family, its body naming what the act was about —
 * the row's own name (DidntSign.md:7) — with `Dismiss` alone. The same
 * registered paths, the words swapped. Nothing stands for a kind with no words.
 */
@Composable
fun ActDidntLandCard(card: ActNotLanded, onDismiss: () -> Unit, position: Int = 1) {
    val (title, plural) = actWords(card.kind) ?: return
    // One kept pick reads the ruled singular (ComposeExpired.md:13; jakob 2026-12-16, point 19).
    val body = if (card.kind == DidntSignKind.KEPT_BATCH && card.name == keptPicksName(1)) {
        R.string.content_picks_didnt_land_body_one
    } else {
        plural
    }
    TaskCard(
        title = stringResource(title),
        body = stringResource(body, card.name),
        node = FEED_DIDNT_LAND.keyed("$position"),
        notice = false,
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(Space.x2, Alignment.End),
        ) {
            CograButton(
                text = stringResource(R.string.content_expired_dismiss),
                onClick = onDismiss,
                kind = ButtonKind.Text,
                size = ButtonSize.Compact,
                testTag = (FEED_DIDNT_LAND / "dismiss").tag,
                drawnBox = true,
            )
        }
    }
}

/** A family's title and body (ComposeExpired.md:13; copy-voice *A post that didn't land*). */
private fun actWords(kind: DidntSignKind): Pair<Int, Int>? = when (kind) {
    DidntSignKind.COMMENT -> R.string.content_comment_didnt_land_title to R.string.content_comment_didnt_land_body
    DidntSignKind.EDIT -> R.string.content_edit_didnt_land_title to R.string.content_edit_didnt_land_body
    DidntSignKind.OPINION -> R.string.content_opinion_didnt_land_title to R.string.content_opinion_didnt_land_body
    DidntSignKind.VOUCH -> R.string.content_vouch_didnt_land_title to R.string.content_vouch_didnt_land_body
    // The walk-back's and the picks' bodies are ruled (jakob 2026-12-16, point 19).
    DidntSignKind.WALK_BACK -> R.string.content_walk_back_didnt_land_title to R.string.content_walk_back_didnt_land_body
    // The row's name is the batch's, `4 kept picks` (DidntSign.md:13; web `keptPicksName`).
    DidntSignKind.KEPT_BATCH -> R.string.content_picks_didnt_land_title to R.string.content_picks_didnt_land_body
    else -> null
}

/** The door card, drawn only while [count] is above zero. */
@Composable
fun DidntSignCard(count: Int, onReview: () -> Unit) {
    if (count <= 0) return
    TaskCard(
        title = pluralStringResource(R.plurals.content_didnt_sign_title, count, count),
        body = null,
        node = FEED_DIDNT_SIGN,
        notice = false,
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(Space.x2, Alignment.End),
        ) {
            CograButton(
                text = stringResource(R.string.content_didnt_sign_review),
                onClick = onReview,
                size = ButtonSize.Compact,
                testTag = (FEED_DIDNT_SIGN / "review").tag,
                drawnBox = true,
            )
        }
    }
}
