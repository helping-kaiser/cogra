// The `Didn't sign` rows' fakes: an in-memory store with the real one's laws
// (per account, newest first, strictly ordered, removal by revision) and a
// write read that answers what a test scripts per staged write.

package com.cogra.domain.testing

import com.cogra.crypto.Family
import com.cogra.domain.Outcome
import com.cogra.domain.StagedWriteView
import com.cogra.domain.WriteState
import com.cogra.domain.didntsign.DidntSignEntry
import com.cogra.domain.didntsign.DidntSignRemoval
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignRow
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.didntsign.DidntSignStore
import com.cogra.domain.didntsign.NewDidntSignRow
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
