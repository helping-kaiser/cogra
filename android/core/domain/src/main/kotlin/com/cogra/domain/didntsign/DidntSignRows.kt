// The rows' one door for every reader and feeder: the feed's door card counts
// them, the page (A-DS2) lists them, the feeders (A-DS3 on) write them, and
// the sweep on feed open lets the server's answers retire them. Nothing here
// signs or sends.

package com.cogra.domain.didntsign

import com.cogra.domain.repo.WriteRepository
import kotlinx.coroutines.flow.Flow
import java.util.UUID
import javax.inject.Inject

/** This process: an in-flight entry it wrote is its own runner's, never an earlier process's. */
private val PROCESS: String = UUID.randomUUID().toString()

/** An act closed while it signs, written down at Close: what its runner holds until it answers. */
interface InFlightDidntSign {
    val id: String

    /** What the act stages as it goes on: its writes' ids once prepared, and what rebuilds them. */
    suspend fun update(retry: DidntSignRetry)

    /** The act was taken: the entry goes and nothing shows. */
    suspend fun taken()

    /** The act did not go through: the entry becomes a row. */
    suspend fun failed(state: DidntSignState = DidntSignState.FAILED, retry: DidntSignRetry? = null)
}

class DidntSignRows @Inject constructor(
    private val store: DidntSignStore,
    private val writes: WriteRepository,
) {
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

            override suspend fun failed(state: DidntSignState, retry: DidntSignRetry?) =
                store.update(account, id, state = state, retry = retry, settled = true)
        }
    }

    /**
     * The app opened again (seam 650 point 1): every in-flight entry an
     * earlier process left is asked after ONCE and becomes what the server
     * says. Nothing is signed or sent. Answers the entries that expired, for
     * their did-not-land cards.
     */
    suspend fun resolveInFlight(account: String, now: Long = System.currentTimeMillis()): List<ExpiredDidntSignRow> {
        val left = store.entries(account)
            .filter { it.row.state == DidntSignState.IN_FLIGHT && it.process != process }
        val expired = mutableListOf<ExpiredDidntSignRow>()
        val gone = mutableListOf<DidntSignRemoval>()
        for (entry in left) {
            when (val verdict = inFlightVerdict(fatesOf(entry.row))) {
                InFlightVerdict.TAKEN -> gone += DidntSignRemoval(entry.row.id, entry.rev)
                InFlightVerdict.EXPIRED -> {
                    gone += DidntSignRemoval(entry.row.id, entry.rev)
                    expired += ExpiredDidntSignRow(entry.row.kind, entry.row.name, now)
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
        return expired
    }

    /**
     * The sweep on feed open (DidntSign.md:47, seam 650 point 3): every row is
     * asked after — one read per staged write, none for a row with nothing
     * staged — and a taken row leaves, an expired one leaves and is answered
     * for its did-not-land card. A read that did not answer decides nothing,
     * and a row changed while the sweep read stays for the next one.
     * In-flight entries are no rows: [resolveInFlight] is theirs.
     */
    suspend fun sweep(account: String, now: Long = System.currentTimeMillis()): List<ExpiredDidntSignRow> {
        val expired = mutableListOf<ExpiredDidntSignRow>()
        val gone = mutableListOf<DidntSignRemoval>()
        for (entry in store.entries(account)) {
            if (entry.row.state == DidntSignState.IN_FLIGHT) continue
            when (sweepVerdict(entry.row, fatesOf(entry.row), now)) {
                SweepVerdict.STAY -> Unit
                SweepVerdict.TAKEN -> gone += DidntSignRemoval(entry.row.id, entry.rev)
                SweepVerdict.EXPIRED -> {
                    gone += DidntSignRemoval(entry.row.id, entry.rev)
                    expired += ExpiredDidntSignRow(entry.row.kind, entry.row.name, now)
                }
            }
        }
        if (gone.isNotEmpty()) store.remove(account, gone)
        return expired
    }

    private suspend fun fatesOf(row: DidntSignRow): List<WriteFate> =
        row.retry.writeIds.map { writeFateOf(writes.stagedWrite(it)) }
}
