// WHAT A `Didn't sign` ROW'S RETRY DOES (DidntSign.md:33-39, :57-59; seam
// 650 point 2, jakob 2026-12-11). The page presses; this decides what is
// signed, and it signs nothing else. web's twin is
// `web/src/lib/didnt-sign/retry.ts`.
//
// BY WHAT THE ROW KEPT ([DidntSignRetry]):
// - `Staged` — the act's writes reached the server: they are asked again,
//   exactly, through `WriteSigner.signAgain`, which reads every id before it
//   signs and signs each write from the state it is in now. A write already
//   relaying or landed answers done (the row leaves as taken); an approval
//   that got no word back is re-sent, the same approval, never a second act
//   (DidntSign.md:59). Android keeps no expectation at rest: the row's
//   feeder rebuilds it from the bytes it kept (`FeederContent`).
// - `Unstaged` and `Kept` — a fresh signing only when nothing of the first
//   try is alive on the server; when something is, that SAME signing is
//   continued (seam 650 point 2). The viewer's staged writes are read first:
//   found relaying or landed, the act was taken; found in any other state,
//   the row adopts them — they become its `Staged` Retry — and they are
//   asked again; a feeder that cannot rebuild them leaves the row as it was,
//   nothing signed. Only with nothing alive does the feeder sign afresh. A
//   read that does not answer decides nothing and signs nothing.
// - `None` — no Retry (DidntSign.md:51).
//
// THE FEEDERS PLUG IN by Hilt multibinding: a later lane contributes its
// [DidntSignFeeder] and its kind's [DidntSignKindHooks] `@IntoSet`; this
// build ships none.

package com.cogra.domain.didntsign

import com.cogra.domain.CograLog
import com.cogra.domain.Outcome
import com.cogra.domain.StagedWriteView
import com.cogra.domain.WriteState
import com.cogra.domain.di.ApplicationScope
import com.cogra.domain.faultClasses
import com.cogra.domain.signing.Expectation
import com.cogra.domain.signing.WriteResult
import com.cogra.domain.signing.WriteSigner
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.sync.Mutex
import javax.inject.Inject
import javax.inject.Singleton

/**
 * How one Retry ended: the act was [TAKEN]; it is known not to have gone
 * through again ([FAILED_AGAIN]); its approval got no word back
 * ([NO_WORD_BACK], DidntSign.md:41, :65; round 88); or [WAITING] — its first
 * try is alive on the server and could be neither continued nor replaced, so
 * nothing was signed and the row stands as it was. A feeder's fresh signing
 * that ended with no answer says [UNANSWERED]: the writes it staged are then
 * asked after; the page never sees it.
 */
enum class RetryAnswer { TAKEN, FAILED_AGAIN, NO_WORD_BACK, WAITING, UNANSWERED }

/** What a feeder's fresh signing is handed. */
interface FreshSigning {
    /** The account the row is under, and the only one whose act is signed. */
    val account: String

    /**
     * Writes what the fresh signing staged to the row, BEFORE anything of it
     * is signed: from then on the row's Retry asks this same signing again
     * (`signAgain`) and never signs afresh. A feeder that prepares calls it
     * between its prepare and its first signature.
     */
    suspend fun staged(writeIds: List<String>, content: FeederContent)
}

/**
 * A feeder's part in the rows it writes: the profile change's, the kept
 * batch's, … Contributed with `@Binds @IntoSet`.
 */
interface DidntSignFeeder {
    /** The name its rows carry in [FeederContent.feeder] (the kept batch: [KEPT_BATCH_FEEDER]). */
    val feeder: String

    /** The [FeederContent.version] it reads; a row of another version has no Retry. */
    val version: Int

    /**
     * Whether a write the server holds for this account is this row's first
     * try. Recognise it by its canonical proposal against what the row kept,
     * never by its family alone: a write wrongly passed over can land beside
     * a fresh signing, and one wrongly claimed reads as this row's act.
     */
    fun firstTry(write: StagedWriteView, row: DidntSignRow): Boolean

    /** The prepare-time expectation of a staged signing, rebuilt from what it kept; null when it cannot be. */
    fun expectation(content: FeederContent): Expectation?

    /**
     * What a row keeps to adopt its first try's alive [writes] (one batch,
     * oldest first) as its staged signing, so the same signing is asked
     * again; null when it cannot be rebuilt — then nothing is adopted and the
     * row stands as it was.
     */
    fun adopt(writes: List<StagedWriteView>, row: DidntSignRow): FeederContent? = null

    /**
     * Signs the row's act afresh from what it kept; [RetryAnswer.TAKEN] when
     * it relays or landed. [RetryAnswer.WAITING] when the feeder found,
     * before signing anything, that the row must read otherwise and rewrote
     * it itself (the profile change's picture refused on its way up).
     */
    suspend fun signAfresh(row: DidntSignRow, signing: FreshSigning): RetryAnswer
}

/** What a kind's landing shows, the act's own (DidntSign.md:37). Contributed with `@Binds @IntoSet`. */
interface DidntSignKindHooks {
    val kind: DidntSignKind

    /** The snackbar the act's own landing shows (`Signed — …`); never one of the page's own. */
    val snackbar: String

    /** The act wears its ordinary wait where it lands, under [account], the one the Retry was pressed as. */
    suspend fun landed(row: DidntSignRow, account: String) = Unit
}

/** The feeder name a `Kept` row's Retry goes to: the kept batch's (KeptPicksSeal.md:65). */
const val KEPT_BATCH_FEEDER = "keptBatch"

/**
 * What the server holds of a row's first try, as its feeder recognises it:
 * nothing alive; every alive write relaying or landed (the act was taken);
 * or alive writes still to be signed, oldest first.
 */
sealed interface FirstTryReading {
    data object NoneAlive : FirstTryReading

    data object Taken : FirstTryReading

    data class Alive(val writes: List<StagedWriteView>) : FirstTryReading
}

private val TAKEN_STATES = setOf(WriteState.RELAYING, WriteState.LANDED)

/**
 * Reads a row's first try out of the viewer's staged writes (every state,
 * newest first as the server lists them): the row's own kept ids and every
 * write its feeder claims, an expired one never counting.
 */
fun readFirstTry(row: DidntSignRow, feeder: DidntSignFeeder, writes: List<StagedWriteView>): FirstTryReading {
    val own = (row.retry as? DidntSignRetry.Kept)?.writeIds.orEmpty().toSet()
    // A batch is signed in the order it was prepared, oldest first.
    val firstTry = writes
        .filter { it.state != WriteState.EXPIRED && (it.id in own || feeder.firstTry(it, row)) }
        .reversed()
    return when {
        firstTry.isEmpty() -> FirstTryReading.NoneAlive
        firstTry.all { it.state in TAKEN_STATES } -> FirstTryReading.Taken
        else -> FirstTryReading.Alive(firstTry)
    }
}

/** The feeder this build has for a row's Retry, if any. */
fun DidntSignRetry.feederIn(feeders: Collection<DidntSignFeeder>): DidntSignFeeder? = when (this) {
    is DidntSignRetry.Staged -> feeders.of(content)
    is DidntSignRetry.Unstaged -> feeders.of(content)
    is DidntSignRetry.Kept -> feeders.firstOrNull { it.feeder == KEPT_BATCH_FEEDER }
    DidntSignRetry.None -> null
}

private fun Collection<DidntSignFeeder>.of(content: FeederContent): DidntSignFeeder? =
    firstOrNull { it.feeder == content.feeder && it.version == content.version }

/** What one Retry needs from outside: the signer, the server read and the row's own write. */
class RetryDeps(
    val account: String,
    val signAgain: suspend (List<String>, Expectation) -> List<WriteResult>,
    val pending: suspend () -> Outcome<List<StagedWriteView>>,
    val restage: suspend (List<String>, FeederContent) -> Unit,
    /** What the server says of each write now; a read that does not answer is `UNKNOWN`. */
    val fates: suspend (List<String>) -> List<WriteFate> = { ids -> ids.map { WriteFate.UNKNOWN } },
    /** The row already reads that its approval got no word back (DidntSign.md:65). */
    val knownUnanswered: Boolean = false,
)

/**
 * Signs the row's act again — the same signing, or a fresh one only when
 * nothing of the first try is alive — and answers how it ended.
 */
suspend fun retryDidntSignRow(
    row: DidntSignRow,
    feeders: Collection<DidntSignFeeder>,
    deps: RetryDeps,
): RetryAnswer {
    val retry = row.retry
    val feeder = retry.feederIn(feeders) ?: return RetryAnswer.FAILED_AGAIN
    if (retry is DidntSignRetry.Staged) {
        val expected = feeder.expectation(retry.content) ?: return RetryAnswer.FAILED_AGAIN
        return askAgain(retry.writeIds, expected, deps)
    }
    val read = deps.pending() as? Outcome.Success ?: return RetryAnswer.FAILED_AGAIN
    return when (val firstTry = readFirstTry(row, feeder, read.value)) {
        // Relaying or landed, the act was taken.
        FirstTryReading.Taken -> RetryAnswer.TAKEN
        // SOMETHING OF THE FIRST TRY IS ALIVE: that same signing is continued,
        // never a second one beside it; one that cannot be rebuilt cannot be
        // asked again and must not be replaced, so the row stands as it was.
        is FirstTryReading.Alive -> {
            val content = feeder.adopt(firstTry.writes, row) ?: return RetryAnswer.WAITING
            val expected = feeder.expectation(content) ?: return RetryAnswer.WAITING
            val ids = firstTry.writes.map { it.id }
            deps.restage(ids, content)
            askAgain(ids, expected, deps)
        }
        FirstTryReading.NoneAlive -> signAfresh(row, feeder, deps)
    }
}

/**
 * The same signing asked again: taken only when every write is done. A signing
 * that ended on transport faults alone, no refusal beside them, is asked after
 * ([unanswered]): its approval may have left with no word back.
 */
private suspend fun askAgain(writeIds: List<String>, expected: Expectation, deps: RetryDeps): RetryAnswer {
    if (writeIds.isEmpty()) return RetryAnswer.FAILED_AGAIN
    val results = answerOrNull { deps.signAgain(writeIds, expected) } ?: return RetryAnswer.FAILED_AGAIN
    return when {
        results.size == writeIds.size && WriteResult.allDone(results) -> RetryAnswer.TAKEN
        transportAlone(results) -> unanswered(writeIds, deps)
        else -> RetryAnswer.FAILED_AGAIN
    }
}

/** Some write failed on the way, and none was refused by the server or by this device. */
private fun transportAlone(results: List<WriteResult>): Boolean =
    results.any { it is WriteResult.Failed } &&
        results.none { it is WriteResult.Refused || it is WriteResult.RejectedByDevice }

/**
 * A signing that got no answer, its writes asked after once (DidntSign.md:39,
 * :41, :65; seam 671, 673): every write taken is the act taken; an approval
 * with no word back reads so; a row that already read so keeps it when the
 * lookup cannot reach the server either (nothing new is known); anything
 * else is known not to have gone through. web's twin is `unansweredRetry`.
 */
private suspend fun unanswered(writeIds: List<String>, deps: RetryDeps): RetryAnswer {
    val fates = answerOrNull { deps.fates(writeIds) } ?: writeIds.map { WriteFate.UNKNOWN }
    return when {
        fates.isNotEmpty() && fates.all { it == WriteFate.TAKEN } -> RetryAnswer.TAKEN
        fates.any { it == WriteFate.UNCONFIRMED } -> RetryAnswer.NO_WORD_BACK
        deps.knownUnanswered && fates.all { it == WriteFate.UNKNOWN || it == WriteFate.TAKEN } ->
            RetryAnswer.NO_WORD_BACK
        else -> RetryAnswer.FAILED_AGAIN
    }
}

private suspend fun signAfresh(row: DidntSignRow, feeder: DidntSignFeeder, deps: RetryDeps): RetryAnswer {
    var stagedIds = emptyList<String>()
    val signing = object : FreshSigning {
        override val account: String = deps.account

        override suspend fun staged(writeIds: List<String>, content: FeederContent) {
            stagedIds = writeIds
            deps.restage(writeIds, content)
        }
    }
    val answer = answerOrNull { feeder.signAfresh(row, signing) } ?: return RetryAnswer.FAILED_AGAIN
    // A fresh signing with no answer: the writes it staged, and only those, are
    // asked after; with none staged no approval left.
    if (answer != RetryAnswer.UNANSWERED) return answer
    return if (stagedIds.isEmpty()) RetryAnswer.FAILED_AGAIN else unanswered(stagedIds, deps)
}

/**
 * Whatever a signing throws is no answer, and the row reads that it did not
 * sign; only cancellation passes through. The catch is generic on purpose:
 * the signer and every feeder (later lanes' code) are behind this one call,
 * and a row's Retry must end on its row whatever any of them throws, never in
 * a crash of the page that pressed it.
 */
@Suppress("TooGenericExceptionCaught")
private suspend fun <T> answerOrNull(body: suspend () -> T): T? = try {
    body()
} catch (e: CancellationException) {
    throw e
} catch (e: Exception) {
    CograLog.w("DidntSignRetry") { "a row's Retry threw and reads as no answer: ${e.faultClasses()}" }
    null
}

/** The row whose Retry runs, under the account that pressed it. */
data class RunningRetry(val account: String, val rowId: String)

/** How a press of a row's Retry ended, for the page. */
sealed interface RetryOutcome {
    /** The row left; [snackbar] is the kind's own landing words, none where no kind registered them. */
    data class Taken(val snackbar: String?) : RetryOutcome

    /** The row reads `That didn't sign.` with its Retry again. */
    data object FailedAgain : RetryOutcome

    /** The row reads `Can't reach the server — this may or may not have gone through.` with its Retry. */
    data object NoWordBack : RetryOutcome

    /** The first try is alive and could not be continued: nothing signed, the row as it was. */
    data object Waiting : RetryOutcome

    /** Another Retry runs: one at a time, so this press did nothing. */
    data object Refused : RetryOutcome

    /** The row is gone (taken by an earlier answer, or its key cleared): nothing to do. */
    data object Gone : RetryOutcome
}

/**
 * The rows' Retry: ONE AT A TIME across the app (the signer is sequential by
 * design; web refuses a second press on its page and, by a lock, in another
 * tab), and run in the application's scope, so a page closed while it runs
 * never cuts a signing in half — its answer still writes the row (the
 * external-scope pattern of the Android coroutines guidance).
 */
@Singleton
class DidntSignRetries(
    private val rows: DidntSignRows,
    private val signAgain: suspend (List<String>, Expectation) -> List<WriteResult>,
    private val staged: ViewerStagedWritesRepository,
    private val feeders: Set<DidntSignFeeder>,
    private val kinds: Set<DidntSignKindHooks>,
    private val scope: CoroutineScope,
) {
    @Inject
    constructor(
        rows: DidntSignRows,
        signer: WriteSigner,
        staged: ViewerStagedWritesRepository,
        feeders: Set<@JvmSuppressWildcards DidntSignFeeder>,
        kinds: Set<@JvmSuppressWildcards DidntSignKindHooks>,
        @ApplicationScope scope: CoroutineScope,
    ) : this(rows, signer::signAgain, staged, feeders, kinds, scope)

    private val gate = Mutex()
    private val runningRetry = MutableStateFlow<RunningRetry?>(null)

    /** The Retry that runs now, if one does. */
    val running: StateFlow<RunningRetry?> = runningRetry.asStateFlow()

    /** Whether the row carries a Retry: one whose feeder this build has, the refused picture never. */
    fun hasRetry(row: DidntSignRow): Boolean = row.retry.feederIn(feeders) != null

    /** Runs the row's Retry under [account], the one that pressed it, and writes its answer to the row. */
    suspend fun retry(account: String, rowId: String): RetryOutcome = scope.async {
        if (!gate.tryLock()) return@async RetryOutcome.Refused
        try {
            runningRetry.value = RunningRetry(account, rowId)
            // The row as custody holds it NOW: an earlier answer may have
            // taken it, or a fresh signing staged it to be asked again.
            val row = rows.rows(account).firstOrNull { it.id == rowId } ?: return@async RetryOutcome.Gone
            // A NEWER ACT OF ITS KIND TOOK ITS PLACE (the profile change, jakob
            // 2026-12-15): nothing is signed, and the row leaves.
            if (rows.superseded(account, row.kind, row.pressedAt)) {
                rows.remove(account, row.id)
                return@async RetryOutcome.Gone
            }
            answerRow(account, row)
        } finally {
            runningRetry.value = null
            gate.unlock()
        }
    }.await()

    private suspend fun answerRow(account: String, row: DidntSignRow): RetryOutcome {
        val deps = RetryDeps(
            account = account,
            signAgain = signAgain,
            pending = { staged.viewerStagedWrites() },
            restage = { ids, content -> rows.update(account, row.id, retry = DidntSignRetry.Staged(ids, content)) },
            fates = rows::fates,
            knownUnanswered = row.state == DidntSignState.NO_WORD_BACK,
        )
        val answer = retryDidntSignRow(row, feeders, deps)
        // Superseded while it ran: its feeder stopped before preparing or
        // signing over the newer act, and the newer press took the row.
        if (answer != RetryAnswer.TAKEN && rows.superseded(account, row.kind, row.pressedAt)) {
            rows.remove(account, row.id)
            return RetryOutcome.Gone
        }
        return when (answer) {
            RetryAnswer.TAKEN -> {
                rows.remove(account, row.id)
                val hooks = kinds.firstOrNull { it.kind == row.kind }
                hooks?.landed(row, account)
                RetryOutcome.Taken(hooks?.snackbar)
            }
            RetryAnswer.FAILED_AGAIN, RetryAnswer.UNANSWERED -> {
                rows.update(account, row.id, state = DidntSignState.FAILED_AGAIN)
                RetryOutcome.FailedAgain
            }
            // DidntSign.md:41, :65 (round 88): the row reads its approval got no word back.
            RetryAnswer.NO_WORD_BACK -> {
                rows.update(account, row.id, state = DidntSignState.NO_WORD_BACK)
                RetryOutcome.NoWordBack
            }
            RetryAnswer.WAITING -> RetryOutcome.Waiting
        }
    }
}
