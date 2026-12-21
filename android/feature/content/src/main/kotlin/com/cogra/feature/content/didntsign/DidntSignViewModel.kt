// What the `Didn't sign` page shows (DidntSign.md): the signed-in account's
// rows, newest first, each with its kind and age, the line its state says,
// whether it carries a Retry and what a tap on its body opens; and the press
// of a Retry, handed to the app's one `DidntSignRetries`.

package com.cogra.feature.content.didntsign

import androidx.annotation.StringRes
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.ageLadder
import com.cogra.domain.didntsign.DidntSignMark
import com.cogra.domain.didntsign.DidntSignRetries
import com.cogra.domain.didntsign.DidntSignRow
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.didntsign.RetryOutcome
import com.cogra.domain.didntsign.word
import com.cogra.domain.store.TokenStore
import com.cogra.feature.content.R
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.launch
import java.time.Instant
import javax.inject.Inject
import com.cogra.core.designsystem.R as DesignR

/** Where a tap on a row's body leads (DidntSign.md:41-53); a row with none opens nothing. */
enum class DidntSignDoor {
    /** The profile change whose picture the server refused (DidntSign.md:53). */
    EDIT_PROFILE,
}

/** `didntSign.unsigned.state`'s words; a row with nothing to say has none. */
enum class DidntSignLine(@param:StringRes val words: Int) {
    /** The row's own wait, past 200ms (DidntSign.md:35). */
    SIGNING(DesignR.string.row_line_signing),

    /** A Retry that did not go through again (DidntSign.md:39). */
    FAILED_AGAIN(DesignR.string.row_line_didnt_sign),

    /** Closed after its approval got no word back (DidntSign.md:57). */
    NO_WORD_BACK(R.string.content_didnt_sign_no_word_back),

    /** The server refused the change's picture after its seal was closed (DidntSign.md:51). */
    PICTURE_REFUSED(R.string.content_didnt_sign_picture_refused),

    /** The rate limit stopped an upload after its seal was closed; Retry stays (DidntSign.md:77). */
    UPLOAD_LIMITED(R.string.content_didnt_sign_upload_limited),
}

/** One row as the page draws it. */
data class DidntSignRowUi(
    val id: String,
    val name: String,
    val mark: DidntSignMark,
    /** `{Kind} · {age}`, or the age alone for the kept batch. */
    val kindLine: String,
    /** The line its state says at rest; none for a row that only failed once. */
    val line: DidntSignLine?,
    /** Whether it carries `Retry`. */
    val retry: Boolean,
    val door: DidntSignDoor?,
)

data class DidntSignUiState(
    /** The rows, newest first; null until the store answered. */
    val rows: List<DidntSignRowUi>? = null,
    /** The row whose Retry runs; inert until it answers. */
    val running: String? = null,
    /** The act's own landing snackbar, said once (DidntSign.md:37). */
    val snackbar: String? = null,
)

/**
 * `{Kind} · {age}` in the house's ladder (DidntSign.md:7; copy-voice *Ages*),
 * read against [now]. The kept batch's line is its age alone, as the board
 * draws it (`DidntSign.jsx` `DIDNT_SIGN_KEPT`, `3h`); the law names it no
 * kind word (ds-plan G5).
 */
fun kindLine(row: DidntSignRow, now: Instant): String {
    val age = ageLadder(Instant.ofEpochMilli(row.pressedAt), now)
    return row.kind.word?.let { "$it · $age" } ?: age
}

/** The line a row's state says at rest. */
fun lineOf(state: DidntSignState): DidntSignLine? = when (state) {
    DidntSignState.FAILED_AGAIN -> DidntSignLine.FAILED_AGAIN
    DidntSignState.NO_WORD_BACK -> DidntSignLine.NO_WORD_BACK
    DidntSignState.PICTURE_REFUSED -> DidntSignLine.PICTURE_REFUSED
    DidntSignState.UPLOAD_LIMITED -> DidntSignLine.UPLOAD_LIMITED
    DidntSignState.FAILED, DidntSignState.IN_FLIGHT -> null
}

/** Where a tap on the row's body leads; a reply's and an edit's open nothing (DidntSign.md:47). */
fun doorOf(row: DidntSignRow): DidntSignDoor? =
    if (row.state == DidntSignState.PICTURE_REFUSED) DidntSignDoor.EDIT_PROFILE else null

@HiltViewModel
class DidntSignViewModel @Inject constructor(
    rows: DidntSignRows,
    private val retries: DidntSignRetries,
    private val tokens: TokenStore,
) : ViewModel() {

    /** The moment the page opened: every row's age is read against it. */
    private val openedAt: Instant = Instant.now()

    /** Set at the press itself, so a second press before the Retry starts is refused too. */
    private val pressed = MutableStateFlow<String?>(null)
    private val snackbar = MutableStateFlow<String?>(null)

    val state: StateFlow<DidntSignUiState> = combine(
        rows.watch(),
        retries.running,
        pressed,
        snackbar,
    ) { list, running, pressedId, said ->
        DidntSignUiState(
            rows = list.map { row ->
                DidntSignRowUi(
                    id = row.id,
                    name = row.name,
                    mark = row.mark,
                    kindLine = kindLine(row, openedAt),
                    line = lineOf(row.state),
                    retry = retries.hasRetry(row),
                    door = doorOf(row),
                )
            },
            running = pressedId ?: running?.rowId,
            snackbar = said,
        )
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(STOP_TIMEOUT_MS), DidntSignUiState())

    /**
     * Presses a row's Retry, under the account signed in now. ONE AT A TIME:
     * a press while one runs is refused, on this row and on any other.
     */
    fun onRetry(rowId: String) {
        if (pressed.value != null || retries.running.value != null) return
        pressed.value = rowId
        viewModelScope.launch {
            try {
                val account = tokens.current()?.accountId ?: return@launch
                val outcome = retries.retry(account, rowId)
                // Taken: the act's own landing words, none where its kind registered none.
                if (outcome is RetryOutcome.Taken) snackbar.value = outcome.snackbar
            } finally {
                pressed.value = null
            }
        }
    }

    fun onSnackbarShown() {
        snackbar.value = null
    }

    private companion object {
        const val STOP_TIMEOUT_MS = 5_000L
    }
}
