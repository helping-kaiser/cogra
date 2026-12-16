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
// to the feed where Android draws one (the post's, `ComposeExpired`).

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

    /** When that card arrived (ms since the epoch): the did-not-land cards stand newest first (ComposeExpired.md:17). */
    val expiredPostAt: StateFlow<Long?> = expiredAt.asStateFlow()

    /** Whether the active account's `Your profile change didn't land` stands (ComposeExpired.md:13). */
    val profileChangeExpired: StateFlow<Boolean> = profileChange.standing
        .map { it != null }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), false)

    /** When the profile change's card arrived, or null while none stands (ComposeExpired.md:17). */
    val profileChangeExpiredAt: StateFlow<Long?> = profileChange.standing
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), null)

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
        }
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

/** `feed.didntLand`, registered on `ComposeExpired` (nodes.json). */
internal val FEED_DIDNT_LAND = DataNode("feed") / "didntLand"

/**
 * `Your profile change didn't land` (ComposeExpired.md:13, :15; copy-voice
 * *A post that didn't land*): the post's notice, named for its family, its
 * body naming what the act was about, with `Dismiss` alone — no draft is
 * promised. The feed card's ground, not the olive (`TaskCard`).
 */
@Composable
fun ProfileChangeDidntLandCard(onDismiss: () -> Unit) {
    TaskCard(
        title = stringResource(R.string.content_profile_change_didnt_land_title),
        body = stringResource(R.string.content_profile_change_didnt_land_body),
        node = FEED_DIDNT_LAND,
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
