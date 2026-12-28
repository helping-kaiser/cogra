// WHAT WAS LOCKED HERE IS GONE (FeedLockLost.jsx, FeedLockLost.md; auth.md
// "Device lock"): a sign-in found this account's locked set dead — the lock's
// release answering it is gone, the device holding the set but no lock id, or
// the released secret not opening it — and what the lock held was deleted.
// The account is told so here, once, in the security notice's vehicle: the
// olive `TaskCard` at the feed's head, after the security notice, `Got it` its
// one control, outlined, standing until it is pressed, across leaving the
// feed and an app restart (SecurityNotices.kt keeps it).
//
// TWO BODIES, BY THE RECOVERY CODE (the board's `code` chip, the app's
// wording): with none, the app held the only copy of the key and it went with
// the lock; with one, the key went with the rest and the key card under the
// notice still says how to restore it.

package com.cogra.feature.home

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.res.stringResource
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.atom.TaskCard
import com.cogra.domain.Outcome
import com.cogra.domain.identity.SecurityNotices
import com.cogra.domain.settings.SettingsRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import javax.inject.Inject

/** The notice's two bodies, by whether the account has a recovery code (FeedLockLost.md:9-15). */
enum class LockLostCode {
    /** No recovery code: the key went with the lock, for good. */
    NONE,

    /** A recovery code is made: the key can be restored; the draft and the kept picks are gone. */
    MADE,
}

/**
 * Whether the active account's dead-lock notice stands, and in which words.
 * The words wait for the account's own read of its recovery code: the notice
 * never guesses which body is true, and stays kept until that read answers.
 */
@OptIn(kotlinx.coroutines.ExperimentalCoroutinesApi::class)
@HiltViewModel
class LockLostNoticeViewModel @Inject constructor(
    private val notices: SecurityNotices,
    private val settings: SettingsRepository,
) : ViewModel() {

    /** The notice's body to draw; null while none stands or its words are not known yet. */
    val code: StateFlow<LockLostCode?> = notices.lockLost
        .distinctUntilChanged()
        .flatMapLatest { pending ->
            flow {
                emit(null)
                if (pending) emit(readCode())
            }
        }
        .stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), null)

    private suspend fun readCode(): LockLostCode? = when (val read = settings.settingsAccount()) {
        is Outcome.Success -> read.value?.let {
            if (it.keyBackupCreatedAt != null) LockLostCode.MADE else LockLostCode.NONE
        }
        is Outcome.Refused, is Outcome.Failed -> null
    }

    /** `Got it`: the notice goes for good, and that the only key is gone stays known here (FeedLockLost.md:21, :41). */
    fun onGotIt() {
        val onlyKeyGone = code.value == LockLostCode.NONE
        viewModelScope.launch { notices.dismissLockLost(onlyKeyGone) }
    }

    private companion object {
        const val STOP_TIMEOUT_MS = 5_000L
    }
}

@Composable
fun LockLostNoticeRoute(viewModel: LockLostNoticeViewModel = hiltViewModel()) {
    val code by viewModel.code.collectAsStateWithLifecycle()
    code?.let { LockLostNotice(it, onGotIt = viewModel::onGotIt) }
}

@Composable
fun LockLostNotice(code: LockLostCode, onGotIt: () -> Unit) {
    TaskCard(
        title = stringResource(
            if (code == LockLostCode.MADE) R.string.feed_lock_lost_title_made else R.string.feed_lock_lost_title_none,
        ),
        body = stringResource(
            if (code == LockLostCode.MADE) R.string.feed_lock_lost_body_made else R.string.feed_lock_lost_body_none,
        ),
        node = LOCK_LOST_NOTICE,
    ) {
        // `Got it` alone, outlined, and no other control (FeedLockLost.md:17).
        CograButton(
            text = stringResource(R.string.feed_security_notice_got_it),
            onClick = onGotIt,
            kind = ButtonKind.Outlined,
            testTag = (LOCK_LOST_NOTICE / "dismiss").tag,
        )
    }
}

/** `feed.lockLostNotice`, registered on `FeedLockLost` under `Feed`'s prefix. */
private val LOCK_LOST_NOTICE = DataNode("feed") / "lockLostNotice"
