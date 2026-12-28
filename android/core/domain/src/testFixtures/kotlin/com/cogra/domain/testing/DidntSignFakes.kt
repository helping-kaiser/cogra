// The `Didn't sign` rows' fakes: an in-memory store with the real one's laws
// (per account, newest first, strictly ordered, removal by revision), a
// write read that answers what a test scripts per staged write, the viewer's
// scripted staged writes, and a test feeder and kind for the Retry's seam.

package com.cogra.domain.testing

import com.cogra.crypto.Family
import com.cogra.domain.Outcome
import com.cogra.domain.StagedWriteView
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntLandCard
import com.cogra.domain.didntsign.DidntSignEntry
import com.cogra.domain.didntsign.DidntSignExpiry
import com.cogra.domain.didntsign.DidntSignFeeder
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignKindHooks
import com.cogra.domain.didntsign.DidntSignRemoval
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignRow
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.didntsign.DidntSignStore
import com.cogra.domain.didntsign.FeederContent
import com.cogra.domain.didntsign.FreshSigning
import com.cogra.domain.didntsign.NewDidntSignRow
import com.cogra.domain.didntsign.RetryAnswer
import com.cogra.domain.didntsign.SINGLE_CARD_KINDS
import com.cogra.domain.didntsign.ViewerStagedWritesRepository
import com.cogra.domain.signing.Expectation
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.update
import java.io.IOException

class InMemoryDidntSignStore : DidntSignStore {
    /** The signed-in account [watch] follows; null for nobody. */
    val signedIn = MutableStateFlow<String?>(null)

    private class Held(val account: String, val entry: DidntSignEntry, val order: Long)

    private val held = MutableStateFlow<List<Held>>(emptyList())
    private var orders = 0L
    private var ids = 0

    /** Reads after a remove: how many removals the store was asked for, in calls. */
    var removeCalls = 0

    override fun watch(): Flow<List<DidntSignRow>> = combine(signedIn, held) { account, all ->
        if (account == null) {
            emptyList()
        } else {
            sorted(all.filter { it.account == account }).map { it.entry.row }
                .filter { it.state != DidntSignState.IN_FLIGHT }
        }
    }

    override suspend fun entries(account: String): List<DidntSignEntry> =
        sorted(held.value.filter { it.account == account }).map { it.entry }

    override suspend fun add(account: String, row: NewDidntSignRow, state: DidntSignState, process: String?): String {
        ids += 1
        orders += 1
        val id = "row-$ids"
        val stored = DidntSignRow(id, row.kind, row.name, row.mark, row.pressedAt, state, row.retry)
        held.update { it + Held(account, DidntSignEntry(stored, rev = 0, process = process), orders) }
        return id
    }

    override suspend fun update(
        account: String,
        id: String,
        state: DidntSignState?,
        retry: DidntSignRetry?,
        settled: Boolean,
    ) {
        held.update { all ->
            all.map { h ->
                if (h.account != account || h.entry.row.id != id) return@map h
                val row = h.entry.row.copy(state = state ?: h.entry.row.state, retry = retry ?: h.entry.row.retry)
                Held(
                    account,
                    DidntSignEntry(row, h.entry.rev + 1, if (settled) null else h.entry.process),
                    h.order,
                )
            }
        }
    }

    override suspend fun remove(account: String, removals: List<DidntSignRemoval>) {
        removeCalls += 1
        held.update { all ->
            all.filterNot { h ->
                h.account == account &&
                    removals.any { it.id == h.entry.row.id && (it.rev == null || it.rev == h.entry.rev) }
            }
        }
    }

    private val presses = MutableStateFlow<Map<Pair<String, DidntSignKind>, Long>>(emptyMap())

    override suspend fun supersede(account: String, kind: DidntSignKind, at: Long) {
        presses.update { all -> all + ((account to kind) to maxOf(at, all[account to kind] ?: at)) }
        held.update { all ->
            all.filterNot { it.account == account && it.entry.row.kind == kind && it.entry.row.pressedAt < at }
        }
    }

    override suspend fun newestPress(account: String, kind: DidntSignKind): Long? = presses.value[account to kind]

    private class HeldCard(val account: String, val card: DidntLandCard)

    /** Every account's cards, in raising order (the real store's laws, without its lock). */
    private val cards = MutableStateFlow<List<HeldCard>>(emptyList())

    override fun watchCards(): Flow<List<DidntLandCard>> = combine(signedIn, cards) { account, all ->
        if (account == null) emptyList() else standing(all.filter { it.account == account })
    }

    /** [account]'s cards as the feed stands them, read now. */
    fun cardsOf(account: String): List<DidntLandCard> = standing(cards.value.filter { it.account == account })

    override suspend fun raiseCard(account: String, kind: DidntSignKind, name: String, at: Long) {
        ids += 1
        cards.update { it.raised(HeldCard(account, DidntLandCard("card-$ids", kind, name, at))) }
    }

    override suspend fun expire(account: String, expiries: List<DidntSignExpiry>, at: Long): List<DidntLandCard> {
        val taken = expiries.mapNotNull { expiry ->
            val removal = expiry.removal
            val found = held.value.firstOrNull { h ->
                h.account == account && h.entry.row.id == removal.id &&
                    (removal.rev == null || removal.rev == h.entry.rev)
            } ?: return@mapNotNull null
            ids += 1
            found to DidntLandCard("card-$ids", expiry.kind, expiry.name, at)
        }
        val gone = taken.map { it.first.entry.row.id }.toSet()
        held.update { all -> all.filterNot { it.account == account && it.entry.row.id in gone } }
        // The real store's order: raised oldest press first, whatever order the caller handed.
        val oldestFirst = compareBy<Pair<Held, DidntLandCard>> { it.first.entry.row.pressedAt }
            .thenBy { it.first.order }
        taken.sortedWith(oldestFirst).forEach { (_, card) -> cards.update { it.raised(HeldCard(account, card)) } }
        return taken.map { it.second }
    }

    override suspend fun dismissCard(account: String, id: String) {
        cards.update { all -> all.filterNot { it.account == account && it.card.id == id } }
    }

    private fun List<HeldCard>.raised(card: HeldCard): List<HeldCard> {
        val single = card.card.kind in SINGLE_CARD_KINDS
        return filterNot { single && it.account == card.account && it.card.kind == card.card.kind } + card
    }

    private fun standing(all: List<HeldCard>): List<DidntLandCard> = all
        .mapIndexed { index, h -> index to h.card }
        .sortedWith(
            compareByDescending<Pair<Int, DidntLandCard>> { it.second.at }
                .thenBy { if (it.second.kind == DidntSignKind.POST) 0 else 1 }
                .thenByDescending { it.first },
        )
        .map { it.second }

    private fun sorted(all: List<Held>): List<Held> =
        all.sortedWith(compareByDescending<Held> { it.entry.row.pressedAt }.thenByDescending { it.order })
}

/**
 * Answers a `stagedWrite(id)` read with the state a test scripts for it: a
 * scripted null is a reaped write, an unscripted id gets no answer, and
 * every read is counted.
 */
class ScriptedStagedWrites : ThrowingWriteRepository() {
    val states = mutableMapOf<String, WriteState?>()
    val reads = mutableListOf<String>()

    override suspend fun stagedWrite(id: String): Outcome<StagedWriteView?> {
        reads += id
        if (id !in states) return Outcome.Failed(IOException("no answer"))
        val state = states[id] ?: return Outcome.Success(null)
        return Outcome.Success(StagedWriteView(id, state, Family.OPINION, ByteArray(0), null, null))
    }
}

/**
 * The viewer's staged writes as a test scripts them (newest first, as the
 * server lists them); [answer] null plays a read that did not answer. Every
 * read is counted.
 */
class ScriptedViewerStagedWrites : ViewerStagedWritesRepository {
    var answer: List<StagedWriteView>? = emptyList()
    var reads = 0

    override suspend fun viewerStagedWrites(): Outcome<List<StagedWriteView>> {
        reads += 1
        return answer?.let { Outcome.Success(it) } ?: Outcome.Failed(IOException("no answer"))
    }
}

/** A staged write in [state], for a scripted list. */
fun stagedWrite(id: String, state: WriteState, proposal: ByteArray = ByteArray(0)): StagedWriteView =
    StagedWriteView(id, state, Family.OPINION, proposal, null, null)

/**
 * A feeder a test scripts — the seam proven with no production feeder:
 * it recognises its first try by the proposal bytes its rows kept, rebuilds
 * an expectation from any content it wrote, and answers a fresh signing as
 * [afresh] says, staging [freshIds] first when they are set.
 */
class TestDidntSignFeeder(
    override val feeder: String = "test",
    override val version: Int = 1,
) : DidntSignFeeder {
    /** The expectation every content of this feeder rebuilds to; null plays one that cannot be rebuilt. */
    var expected: Expectation? = Expectation(emptyList())

    /** Whether [adopt] can rebuild an alive first try. */
    var adopts = true

    var afresh: RetryAnswer = RetryAnswer.TAKEN
    var freshIds: List<String> = emptyList()
    var throwsAfresh: Exception? = null
    val freshRows = mutableListOf<DidntSignRow>()
    val adopted = mutableListOf<List<String>>()

    override fun firstTry(write: StagedWriteView, row: DidntSignRow): Boolean {
        val kept = (row.retry as? DidntSignRetry.Unstaged)?.content?.data ?: return false
        return kept.isNotEmpty() && write.canonicalProposal.contentEquals(kept)
    }

    override fun expectation(content: FeederContent): Expectation? = expected

    override fun adopt(writes: List<StagedWriteView>, row: DidntSignRow): FeederContent? {
        if (!adopts) return null
        adopted += writes.map { it.id }
        return FeederContent(feeder, version, byteArrayOf(9))
    }

    override suspend fun signAfresh(row: DidntSignRow, signing: FreshSigning): RetryAnswer {
        freshRows += row
        throwsAfresh?.let { throw it }
        if (freshIds.isNotEmpty()) signing.staged(freshIds, FeederContent(feeder, version, byteArrayOf(7)))
        return afresh
    }
}

/** A kind's landing a test registers: its snackbar words, and every row it landed. */
class TestKindHooks(override val kind: DidntSignKind, override val snackbar: String) : DidntSignKindHooks {
    val landedRows = mutableListOf<DidntSignRow>()
    val landedAs = mutableListOf<String>()

    override suspend fun landed(row: DidntSignRow, account: String) {
        landedRows += row
        landedAs += account
    }
}

/**
 * The rows' store while the device's own storage does not answer: with [broken]
 * set, every read and write throws it. The message plays a value a log line
 * must never carry.
 */
class FaultingDidntSignStore(private val inner: InMemoryDidntSignStore) : DidntSignStore by inner {
    var broken: IOException? = IOException(SECRET_FAULT_WORDS)

    private fun answers() {
        broken?.let { throw it }
    }

    override suspend fun entries(account: String): List<DidntSignEntry> {
        answers()
        return inner.entries(account)
    }

    override suspend fun add(account: String, row: NewDidntSignRow, state: DidntSignState, process: String?): String {
        answers()
        return inner.add(account, row, state, process)
    }

    override suspend fun update(
        account: String,
        id: String,
        state: DidntSignState?,
        retry: DidntSignRetry?,
        settled: Boolean,
    ) {
        answers()
        inner.update(account, id, state, retry, settled)
    }

    override suspend fun remove(account: String, removals: List<DidntSignRemoval>) {
        answers()
        inner.remove(account, removals)
    }

    override suspend fun supersede(account: String, kind: DidntSignKind, at: Long) {
        answers()
        inner.supersede(account, kind, at)
    }

    override suspend fun newestPress(account: String, kind: DidntSignKind): Long? {
        answers()
        return inner.newestPress(account, kind)
    }

    override suspend fun raiseCard(account: String, kind: DidntSignKind, name: String, at: Long) {
        answers()
        inner.raiseCard(account, kind, name, at)
    }

    override suspend fun expire(account: String, expiries: List<DidntSignExpiry>, at: Long): List<DidntLandCard> {
        answers()
        return inner.expire(account, expiries, at)
    }

    override suspend fun dismissCard(account: String, id: String) {
        answers()
        inner.dismissCard(account, id)
    }
}

/** What a scripted fault says: a log line that carries it carries a fault's words. */
const val SECRET_FAULT_WORDS = "topsecret"
