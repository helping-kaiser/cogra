// THE DOOR TO `Didn't sign` (Feed.md:3-:11; ApplicantFeed.md:3, :7;
// `_shared.jsx` `DidntSignCard`): one task card at the feed's head, its count
// line as the title — `1 thing didn't sign.`, `{n} things didn't sign.` — and
// `Review` at its end, the feed card's ground with the brand ring and the
// mark, never the olive. It stands as long as the account has a row, has no
// dismiss, and goes with the last row.
//
// THE SWEEP rides the door: each time the feed's head is built for an
// account, its rows are asked after once (DidntSign.md:61, seam 650 point 3)
// — a taken row leaves, an expired one leaves and hands its did-not-land card
// to the feed (`ComposeExpired`: the post's, the profile change's, and every
// other family's, ComposeExpired.md:13, :17; round 88).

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
import com.cogra.domain.didntsign.DidntSignFeeder
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.didntsign.ProfileChangeNotLanded
import com.cogra.domain.didntsign.SweepReads
import com.cogra.domain.didntsign.ViewerStagedWritesRepository
import com.cogra.domain.didntsign.keptPicksName
import com.cogra.domain.store.TokenStore
import com.cogra.feature.content.R
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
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
    private val profileChange: ProfileChangeNotLanded,
) : ViewModel() {

    /** How many rows the signed-in account has; the card stands while it is above zero. */
    val count: StateFlow<Int> = rows.watch()
        .map { it.size }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), 0)

    private val expired = MutableStateFlow<String?>(null)
    private val expiredAt = MutableStateFlow<Long?>(null)

    /** The post a swept row found expired: its `Your post didn't land` card's label, until dismissed. */
    val expiredPost: StateFlow<String?> = expired.asStateFlow()

    /** When that card arrived (ms since the epoch): did-not-land cards stand newest first (ComposeExpired.md:17). */
    val expiredPostAt: StateFlow<Long?> = expiredAt.asStateFlow()

    /** Whether the active account's `Your profile change didn't land` stands (ComposeExpired.md:13). */
    val profileChangeExpired: StateFlow<Boolean> = profileChange.standing
        .map { it != null }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), false)

    /** When the profile change's card arrived, or null while none stands (ComposeExpired.md:17). */
    val profileChangeExpiredAt: StateFlow<Long?> = profileChange.standing
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), null)

    private val acts = MutableStateFlow<List<ActNotLanded>>(emptyList())

    /**
     * The other families' cards a sweep found expired (ComposeExpired.md:13, :17):
     * a comment's, an edit's, an opinion's, a vouch's, a walk-back's or the kept
     * picks' batch's, newest first, each until dismissed. Android writes no row
     * of these kinds yet; the cards stand ready.
     */
    val actsNotLanded: StateFlow<List<ActNotLanded>> = acts.asStateFlow()

    init {
        viewModelScope.launch {
            val account = tokens.current()?.accountId ?: return@launch
            // A row with nothing staged is asked after before it expires: its
            // first try may have reached the server after all (seam 650 point 2).
            val reads = SweepReads(feeders) { staged.viewerStagedWrites() }
            val gone = try {
                rows.sweep(account, reads = reads)
            } catch (_: IOException) {
                // The device's own store did not answer: nothing is known to have left.
                return@launch
            }
            // The newest stands first (ComposeExpired.md:17).
            gone.filter { it.kind == DidntSignKind.POST }.maxByOrNull { it.at }?.let {
                expiredAt.value = it.at
                expired.value = it.name
            }
            profileChange.raiseFor(account, gone)
            acts.value = gone.filter { it.kind in ACT_CARD_KINDS }
                .map { ActNotLanded(it.kind, it.name, it.at) }
                .sortedByDescending { it.at }
        }
    }

    /** `feed.didntLand.dismiss` on one family's card: it leaves the feed (ComposeExpired.md:11). */
    fun dismissAct(card: ActNotLanded) {
        acts.value = acts.value - card
    }

    fun dismissExpired() {
        expired.value = null
        expiredAt.value = null
    }

    /** `feed.didntLand.dismiss` on the profile change's card: it leaves the feed (ComposeExpired.md:11). */
    fun dismissProfileChange() {
        viewModelScope.launch { profileChange.dismiss() }
    }

    private companion object {
        const val STOP_TIMEOUT_MS = 5_000L
    }
}

/** One family's did-not-land card: the row's kind, what the act was about, and when it arrived. */
data class ActNotLanded(val kind: DidntSignKind, val name: String, val at: Long)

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
            )
        }
    }
}
