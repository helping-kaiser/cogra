package com.cogra.feature.settings

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.release.RunningVersion
import com.cogra.domain.report.ReportWords
import com.cogra.domain.store.TokenStore
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.flow.updateAndGet
import kotlinx.coroutines.launch
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import javax.inject.Inject

/**
 * Where a report goes — a placeholder until CoGra is on a server
 * (`design/staged-surfaces.md`, *Placeholders swapped at publication*:
 * `REPORT_ADDRESS`), swapped there in one motion with the web's.
 */
const val REPORT_ADDRESS = "reports@cogra.local"

/** The report's read-back: the words, and the facts that travel with them. */
data class ReportProblemUiState(
    val words: String = "",
    val version: String = "",
    /** `Time` — the moment of the press, or now while nothing has been pressed. */
    val time: String = "",
)

/** What the press hands the reader's own mail: the address and a prefilled body. */
data class ReportMail(val to: String, val body: String)

/** The facts' names, in the page's own words, for the mail body. */
data class ReportFactNames(val version: String, val runningOn: String, val time: String)

/**
 * The report's holder. The field reads and keeps the words of the account
 * signed in now ([ReportWords]); the account is followed live, so a session
 * that ends or changes underneath the page empties the field and never hands
 * one account's words to another.
 */
@HiltViewModel
class ReportProblemViewModel @Inject constructor(
    private val kept: ReportWords,
    tokens: TokenStore,
    running: RunningVersion,
) : ViewModel() {

    /** The clock `Time` reads; a test pins it. */
    internal var clock: () -> Instant = Instant::now

    /** The reader's own zone; a test pins it. */
    internal var zone: ZoneId = ZoneId.systemDefault()

    /** The account whose words the field holds; null while none is signed in or known yet. */
    private var owner: String? = null

    private val _state = MutableStateFlow(
        ReportProblemUiState(version = running.name, time = timeLine(clock(), zone)),
    )
    val state: StateFlow<ReportProblemUiState> = _state.asStateFlow()

    init {
        viewModelScope.launch {
            tokens.tokens.map { it?.accountId }.distinctUntilChanged().collect { account ->
                owner = account
                _state.update { it.copy(words = account?.let(kept::of).orEmpty()) }
            }
        }
    }

    fun onWords(words: String) {
        owner?.let { kept.keep(it, words) }
        _state.update { it.copy(words = words) }
    }

    /** Re-reads the clock, so `Time` never stands stale while the page waits. */
    fun onTick() {
        _state.update { it.copy(time = timeLine(clock(), zone)) }
    }

    /**
     * `Send by email` (ReportProblem.md:19-:27): stamps `Time` with the moment
     * of the press and hands back the draft for the reader's own mail. Nothing
     * is sent from here, and the words stay (ReportProblem.md:29).
     */
    fun onSend(runningOn: String, names: ReportFactNames): ReportMail {
        val time = timeLine(clock(), zone)
        val state = _state.updateAndGet { it.copy(time = time) }
        return reportMail(state, runningOn, names)
    }
}

/** `Time`'s form, `01.10.2026, 14:32` (`ReportProblemBody` in `_shared.jsx`). */
private val TIME: DateTimeFormatter = DateTimeFormatter.ofPattern("dd.MM.yyyy, HH:mm")

internal fun timeLine(at: Instant, zone: ZoneId): String = TIME.format(at.atZone(zone))

/**
 * The draft's body: the reader's words, then the three facts the address
 * does not already carry, one per line under their own names. Words of only
 * spaces travel as none (ReportProblemEmpty.md:38, :42).
 */
internal fun reportMail(state: ReportProblemUiState, runningOn: String, names: ReportFactNames): ReportMail {
    val facts = listOf(
        "${names.version}: ${state.version}",
        "${names.runningOn}: $runningOn",
        "${names.time}: ${state.time}",
    ).joinToString("\n")
    val words = state.words.trim()
    val body = if (words.isEmpty()) facts else "$words\n\n$facts"
    return ReportMail(to = REPORT_ADDRESS, body = body)
}
