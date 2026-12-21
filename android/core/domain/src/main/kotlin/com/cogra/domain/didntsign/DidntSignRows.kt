// The rows' one door for every reader and feeder: the feed's door card counts
// them, the page (A-DS2) lists them, the feeders (A-DS3 on) write them, and
// the sweep on feed open lets the server's answers retire them. Nothing here
// signs or sends.

package com.cogra.domain.didntsign

import com.cogra.domain.Outcome
import com.cogra.domain.StagedWriteView
import com.cogra.domain.repo.WriteRepository
import kotlinx.coroutines.flow.Flow
import java.util.UUID
import javax.inject.Inject

/**
 * What the sweep asks before a row with nothing staged expires: the feeders
 * this build has, and the viewer's staged writes in every state.
 */
class SweepReads(
    val feeders: Collection<DidntSignFeeder>,
    val pending: suspend () -> Outcome<List<StagedWriteView>>,
)

/** This process: an in-flight entry it wrote is its own runner's, never an earlier process's. */
private val PROCESS: String = UUID.randomUUID().toString()

/** An act closed while it signs, written down at Close: what its runner holds until it answers. */
interface InFlightDidntSign {
    val id: String

    /** What the act stages as it goes on: its writes' ids once prepared, and what rebuilds them. */
    suspend fun update(retry: DidntSignRetry)

    /** The act was taken: the entry goes and nothing shows. */
    suspend fun taken()

    /**
     * The act expired unlanded: the entry goes and its did-not-land card arrives,
     * in ONE store edit (ComposeExpired.md:13; ProfileEditSeal.md:87), so no
     * process death can come between them. Nothing while the account is locked
     * or its lock pending: the entry stays with the sealed set, for the reopen.
     */
    suspend fun expired(at: Long = System.currentTimeMillis())

    /** The act did not go through: the entry becomes a row. */
    suspend fun failed(state: DidntSignState = DidntSignState.FAILED, retry: DidntSignRetry? = null)
}

@Suppress("TooManyFunctions") // the rows' store, their sweep and reopen, and the one fate read both lookups share
class DidntSignRows @Inject constructor(
    private val store: DidntSignStore,
    private val writes: WriteRepository,
) {
    /**
     * What the server says of each of [writeIds] now, one read each, in order: the
     * close-time and Retry lookups of DidntSign.md:39-41, :57, :65 (round 88).
     */
    suspend fun fates(writeIds: List<String>): List<WriteFate> = writeIds.map { writeFateOf(writes.stagedWrite(it)) }

    /** The process an in-flight entry is marked with; a test plays a restart by changing it. */
    internal var process: String = PROCESS

    /** The signed-in account's rows, newest first, live. */
    fun watch(): Flow<List<DidntSignRow>> = store.watch()

    /** The account's rows as custody holds them now, newest first; in-flight entries are no rows. */
    suspend fun rows(account: String): List<DidntSignRow> =
        store.entries(account).map { it.row }.filter { it.state != DidntSignState.IN_FLIGHT }

    /** Writes a row for an act that did not go through after its surface closed; answers its id. */
    suspend fun add(
        account: String,
        row: NewDidntSignRow,
        state: DidntSignState = DidntSignState.FAILED,
    ): String {
        require(state != DidntSignState.IN_FLIGHT) { "an in-flight entry is written by markInFlight" }
        return store.add(account, row, state, process = null)
    }

    /** Changes a row: its cause after a Retry, or what its Retry signs now. */
    suspend fun update(account: String, id: String, state: DidntSignState? = null, retry: DidntSignRetry? = null) =
        store.update(account, id, state, retry)

    /** Removes a row whose act was taken. */
    suspend fun remove(account: String, id: String) = store.remove(account, listOf(DidntSignRemoval(id)))

    /** The signed-in account's did-not-land cards, newest first, live (ComposeExpired.md:19, :23). */
    fun watchCards(): Flow<List<DidntLandCard>> = store.watchCards()

    /**
     * An act that expired with its surface open raises its card for [account],
     * the account that pressed it (ComposeExpired.md:3, :23).
     */
    suspend fun raiseCard(account: String, kind: DidntSignKind, name: String, at: Long = System.currentTimeMillis()) =
        store.raiseCard(account, kind, name, at)

    /** `feed.didntLand.dismiss` (ComposeExpired.md:11): the card leaves for good. */
    suspend fun dismissCard(account: String, id: String) = store.dismissCard(account, id)

    /**
     * A newer act of [kind] was pressed at [at] (the profile change, jakob
     * 2026-12-15): every older entry of the kind leaves, and from now on none
     * of them can become a row or sign ([superseded]).
     */
    suspend fun supersede(account: String, kind: DidntSignKind, at: Long) = store.supersede(account, kind, at)

    /** Whether a newer act of [kind] was pressed after [pressedAt] (a row's own press). */
    suspend fun superseded(account: String, kind: DidntSignKind, pressedAt: Long): Boolean =
        store.superseded(account, kind, pressedAt)

    /**
     * Writes an act down at its Close (seam 650 point 1): an in-flight entry,
     * no row, marked with this process so no reader of it takes it for one
     * an earlier process left behind.
     */
    suspend fun markInFlight(account: String, row: NewDidntSignRow): InFlightDidntSign {
        val id = store.add(account, row, DidntSignState.IN_FLIGHT, process)
        return object : InFlightDidntSign {
            override val id: String = id

            override suspend fun update(retry: DidntSignRetry) = store.update(account, id, retry = retry)

            override suspend fun taken() = store.remove(account, listOf(DidntSignRemoval(id)))

            override suspend fun expired(at: Long) {
                store.expire(account, listOf(DidntSignExpiry(DidntSignRemoval(id), row.kind, row.name)), at)
            }

            override suspend fun failed(state: DidntSignState, retry: DidntSignRetry?) =
                store.update(account, id, state = state, retry = retry, settled = true)
        }
    }

    /**
     * The app opened again (seam 650 point 1): every in-flight entry an
     * earlier process left is asked after ONCE and becomes what the server
     * says. Nothing is signed or sent. An expired post or profile change leaves
     * and raises its did-not-land card in ONE edit (SigningAfterClose.md:41);
     * an expired entry of another kind leaves with no card, as before (Q2,
     * open with the owner). Answers the cards raised.
     */
    suspend fun resolveInFlight(account: String, now: Long = System.currentTimeMillis()): List<ExpiredDidntSignRow> {
        // Superseded by a newer act of its kind: it never becomes a row, and no card.
        val (left, gone) = store.splitSuperseded(
            account,
            store.entries(account).filter { it.row.state == DidntSignState.IN_FLIGHT && it.process != process },
        )
        val expiring = mutableListOf<DidntSignExpiry>()
        for (entry in left) {
            when (val verdict = inFlightVerdict(writes.fatesOf(entry.row))) {
                InFlightVerdict.TAKEN -> gone += DidntSignRemoval(entry.row.id, entry.rev)
                InFlightVerdict.EXPIRED -> if (entry.row.kind in REOPEN_CARD_KINDS) {
                    expiring += entry.expiry()
                } else {
                    gone += DidntSignRemoval(entry.row.id, entry.rev)
                }
                InFlightVerdict.NO_WORD_BACK -> store.update(
                    account,
                    entry.row.id,
                    state = DidntSignState.NO_WORD_BACK,
                    settled = true,
                )
                InFlightVerdict.FAILED -> store.update(
                    account,
                    entry.row.id,
                    state = DidntSignState.FAILED,
                    settled = true,
                )
            }
        }
        if (gone.isNotEmpty()) store.remove(account, gone)
        return store.expire(account, expiring, now).map(DidntLandCard::asExpired)
    }

    /**
     * The sweep on feed open (DidntSign.md:61, seam 650 point 3): a row a newer
     * act of its kind superseded leaves first, with no read and no card; every
     * other row is asked after — one read per staged write, none for a row with nothing
     * staged — and a taken row leaves, an expired one leaves and raises its
     * did-not-land card in ONE edit (ComposeExpired.md:17). A read that did not
     * answer decides nothing, and a row changed while the sweep read stays for
     * the next one, raising no card. Answers the cards raised.
     * In-flight entries are no rows: [resolveInFlight] is theirs.
     */
    suspend fun sweep(
        account: String,
        now: Long = System.currentTimeMillis(),
        reads: SweepReads? = null,
    ): List<ExpiredDidntSignRow> {
        // SUPERSEDED BY A NEWER ACT OF ITS KIND (jakob 2026-12-15): it leaves
        // with no read and no card — it did not expire, a newer change took its
        // place — decided before the hour rule could turn it into its card.
        val (live, gone) = store.splitSuperseded(
            account,
            store.entries(account).filter { it.row.state != DidntSignState.IN_FLIGHT },
        )
        val expiring = mutableListOf<DidntSignExpiry>()
        val pending = reads?.let { OnceRead(it.pending) }
        for (entry in live) {
            val clock = sweepVerdict(entry.row, writes.fatesOf(entry.row), now)
            val due = clock == SweepVerdict.EXPIRED && entry.row.retry.writeIds.isEmpty()
            val verdict = if (due && reads != null && pending != null) {
                firstTryVerdict(account, entry.row, reads.feeders, pending)
            } else {
                clock
            }
            when (verdict) {
                SweepVerdict.STAY -> Unit
                SweepVerdict.TAKEN -> gone += DidntSignRemoval(entry.row.id, entry.rev)
                SweepVerdict.EXPIRED -> expiring += entry.expiry()
            }
        }
        if (gone.isNotEmpty()) store.remove(account, gone)
        // The row leaves and its card arrives in ONE edit: no process death between them.
        return store.expire(account, expiring, now).map(DidntLandCard::asExpired)
    }

    /**
     * A row with nothing staged whose hour has passed (seam 650 points 2-3; web
     * `sweepDidntSignRows` with `pending`): before it expires, the viewer's
     * staged writes are asked whether its first try reached the server after
     * all. Taken → it leaves with no card; alive → it stays, adopted as its
     * staged signing where its feeder can rebuild it, nothing signed; none →
     * expired. A read that does not answer keeps the row. A row whose feeder
     * this build lacks expires on the clock alone, as it would have.
     */
    private suspend fun firstTryVerdict(
        account: String,
        row: DidntSignRow,
        feeders: Collection<DidntSignFeeder>,
        pending: OnceRead,
    ): SweepVerdict {
        val feeder = row.retry.feederIn(feeders) ?: return SweepVerdict.EXPIRED
        val writes = pending.get() as? Outcome.Success ?: return SweepVerdict.STAY
        return when (val firstTry = readFirstTry(row, feeder, writes.value)) {
            FirstTryReading.NoneAlive -> SweepVerdict.EXPIRED
            FirstTryReading.Taken -> SweepVerdict.TAKEN
            is FirstTryReading.Alive -> {
                val content = feeder.adopt(firstTry.writes, row)
                if (content != null && feeder.expectation(content) != null) {
                    store.update(account, row.id, retry = DidntSignRetry.Staged(firstTry.writes.map { it.id }, content))
                }
                SweepVerdict.STAY
            }
        }
    }

    /** The viewer's staged writes, read at most once per sweep and only when a row needs them. */
    private class OnceRead(private val read: suspend () -> Outcome<List<StagedWriteView>>) {
        private var answer: Outcome<List<StagedWriteView>>? = null

        suspend fun get(): Outcome<List<StagedWriteView>> = answer ?: read().also { answer = it }
    }
}

private suspend fun WriteRepository.fatesOf(row: DidntSignRow): List<WriteFate> =
    row.retry.writeIds.map { writeFateOf(stagedWrite(it)) }

private suspend fun DidntSignStore.superseded(account: String, kind: DidntSignKind, pressedAt: Long): Boolean =
    newestPress(account, kind)?.let { pressedAt < it } == true

/** Splits [entries] into those that live on and the removals, by revision, of those a newer press superseded. */
private suspend fun DidntSignStore.splitSuperseded(
    account: String,
    entries: List<DidntSignEntry>,
): Pair<List<DidntSignEntry>, MutableList<DidntSignRemoval>> {
    val (gone, live) = entries.partition { superseded(account, it.row.kind, it.row.pressedAt) }
    return live to gone.mapTo(mutableListOf()) { DidntSignRemoval(it.row.id, it.rev) }
}

/**
 * The kinds whose in-flight entry, found expired on opening again, stands as
 * its card (SigningAfterClose.md:41: "the act is a post or a profile change").
 */
private val REOPEN_CARD_KINDS = setOf(DidntSignKind.POST, DidntSignKind.PROFILE_CHANGE)

/** This entry's expiry: it leaves only while it is still the revision read, and its card is its row's. */
private fun DidntSignEntry.expiry() = DidntSignExpiry(DidntSignRemoval(row.id, rev), row.kind, row.name)

/** A raised card, as the answer the callers and their tests read. */
private fun DidntLandCard.asExpired() = ExpiredDidntSignRow(kind, name, at)
