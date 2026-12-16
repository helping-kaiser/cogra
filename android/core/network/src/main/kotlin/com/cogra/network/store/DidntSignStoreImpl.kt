// The `Didn't sign` rows at rest (DidntSign.md:61): one sealed value per
// account, `didnt_sign:<account>`, over the store every device value rides.
//
// THE DRAFT'S CUSTODY TIER, as the kept picks are kept (`KeptPickStoreImpl`):
// the name joins the account's custody set beside the compose draft, so a
// device lock seals the rows with the draft and an unlock puts them back
// (`LockCustodyStoreImpl`; SignOutConfirm.md:19, :37), the explicit
// sign-out's purge clears them with the key (`IdentityStoreImpl.
// purgeCustodySet`; SignOutClear.md:15, seam 650 point 5), a remembered
// sign-out never touches them, and Settings' erase takes them with
// everything else (EraseConfirm.md:21).
//
// EVERY CHANGE IS ONE `DataStore.edit`: the list is read and written in the
// same transaction, so two writes never take the same place and a process
// death leaves the list before or after a change, never between. A value
// this build cannot read back is no row at all, never a fault — the same rule
// the draft and the kept picks follow.
//
// THE NEWEST PRESS OF A KIND rides the same value (`Stored.pressed`): a newer
// profile change supersedes every older one (jakob 2026-12-15), and the mark
// that says so must live exactly as long as the rows it judges.
//
// NOTHING IS WRITTEN FOR A LOCKED ACCOUNT (jakob 2026-12-15): an act that
// answers after its account was locked — or while its lock is pending —
// writes no row and turns no entry into one. A write there would stand in
// plain text beside the locked set, and the unlock would put the sealed rows
// over it. Each write asks inside its own transaction, which DataStore
// serializes with the lock's: the lock marks the slot pending in an edit of its
// own before it seals, so a write either lands before that mark — and is
// sealed with the rest — or finds the mark and writes nothing.

package com.cogra.network.store

import com.cogra.domain.didntsign.DidntSignEntry
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignMark
import com.cogra.domain.didntsign.DidntSignRemoval
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignRow
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.didntsign.DidntSignStore
import com.cogra.domain.didntsign.FeederContent
import com.cogra.domain.didntsign.NewDidntSignRow
import com.cogra.domain.store.TokenStore
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import java.util.Base64
import java.util.UUID
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class DidntSignStoreImpl @Inject constructor(
    private val store: EncryptedStore,
    private val tokens: TokenStore,
) : DidntSignStore {

    /** Names a new row; a test pins it. */
    internal var newId: () -> String = { UUID.randomUUID().toString() }

    @OptIn(ExperimentalCoroutinesApi::class)
    override fun watch(): Flow<List<DidntSignRow>> = tokens.tokens
        .map { it?.accountId }
        .distinctUntilChanged()
        .flatMapLatest { account ->
            if (account == null) {
                flowOf(emptyList())
            } else {
                store.watch(didntSignKey(account)).map { bytes ->
                    decode(bytes).map { it.entry.row }.filter { it.state != DidntSignState.IN_FLIGHT }
                }
            }
        }
        .distinctUntilChanged()

    override suspend fun entries(account: String): List<DidntSignEntry> =
        decode(store.get(didntSignKey(account))).map { it.entry }

    override suspend fun add(account: String, row: NewDidntSignRow, state: DidntSignState, process: String?): String {
        val id = newId()
        val name = didntSignKey(account)
        store.edit {
            if (sealedAway(account)) return@edit
            val stored = decodeStored(get(name))
            val held = stored.rows
            // THE ORDER THEY WERE WRITTEN IN, strictly: the tie-break of two
            // presses in one millisecond (DidntSign.md:5).
            val order = (held.maxOfOrNull { it.order } ?: 0L) + 1
            val record = RowRecord(
                id = id,
                kind = row.kind.name,
                name = row.name,
                mark = RowMark.of(row.mark),
                pressedAt = row.pressedAt,
                order = order,
                state = state.name,
                retry = RowRetry.of(row.retry),
                rev = 0,
                process = process,
            )
            put(name, encode(stored.copy(rows = held + record)))
        }
        return id
    }

    override suspend fun update(
        account: String,
        id: String,
        state: DidntSignState?,
        retry: DidntSignRetry?,
        settled: Boolean,
    ) {
        val name = didntSignKey(account)
        store.edit {
            if (sealedAway(account)) return@edit
            val stored = decodeStored(get(name))
            if (stored.rows.none { it.id == id }) return@edit
            val changed = stored.rows.map { record ->
                if (record.id != id) {
                    record
                } else {
                    record.copy(
                        state = state?.name ?: record.state,
                        retry = retry?.let(RowRetry::of) ?: record.retry,
                        process = if (settled) null else record.process,
                        rev = record.rev + 1,
                    )
                }
            }
            put(name, encode(stored.copy(rows = changed)))
        }
    }

    override suspend fun remove(account: String, removals: List<DidntSignRemoval>) {
        val name = didntSignKey(account)
        store.edit {
            val stored = decodeStored(get(name))
            val left = stored.rows.filterNot { record ->
                removals.any { it.id == record.id && (it.rev == null || it.rev == record.rev) }
            }
            if (left.size == stored.rows.size) return@edit
            putOrRemove(name, stored.copy(rows = left))
        }
    }

    override suspend fun supersede(account: String, kind: DidntSignKind, at: Long) {
        val name = didntSignKey(account)
        store.edit {
            if (sealedAway(account)) return@edit
            val stored = decodeStored(get(name))
            val newest = maxOf(at, stored.pressed[kind.name] ?: at)
            putOrRemove(
                name,
                Stored(
                    rows = stored.rows.filterNot { it.kind == kind.name && it.pressedAt < at },
                    pressed = stored.pressed + (kind.name to newest),
                ),
            )
        }
    }

    override suspend fun newestPress(account: String, kind: DidntSignKind): Long? =
        decodeStored(store.get(didntSignKey(account))).pressed[kind.name]
}

/** The value goes once it holds neither a row nor a kept press. */
private fun EncryptedStore.Editor.putOrRemove(name: String, stored: Stored) {
    if (stored.rows.isEmpty() && stored.pressed.isEmpty()) remove(name) else put(name, encode(stored))
}

/**
 * Where an account's rows live. Named once, because the custody set
 * (`LockCustodyStoreImpl`, `IdentityStoreImpl.purgeCustodySet`) has to find
 * the same record this store writes.
 */
internal fun didntSignKey(account: String): String = "didnt_sign:$account"

/**
 * Whether [account]'s custody set is locked, or its lock pending, as this
 * transaction sees it: the names the device lock itself keeps
 * (`LockCustodyStoreImpl`), read, never written.
 */
private fun EncryptedStore.Editor.sealedAway(account: String): Boolean =
    names("${LockCustodyStoreImpl.LOCKED_PREFIX}$account:").isNotEmpty() ||
        "${LockCustodyStoreImpl.ACCT_PREFIX}$account:${LockCustodyStoreImpl.LOCK_PENDING}" in this

@Serializable
private data class RowMark(val kind: String, val url: String? = null, val handle: String? = null) {
    fun toDomain(): DidntSignMark? = when (kind) {
        COVER -> DidntSignMark.Cover(url)
        PERSON -> handle?.let { DidntSignMark.Person(it, url) }
        COMMENT -> DidntSignMark.Comment
        KEPT -> DidntSignMark.KeptBatch
        else -> null
    }

    companion object {
        fun of(mark: DidntSignMark) = when (mark) {
            is DidntSignMark.Cover -> RowMark(COVER, url = mark.url)
            is DidntSignMark.Person -> RowMark(PERSON, url = mark.avatarUrl, handle = mark.handle)
            DidntSignMark.Comment -> RowMark(COMMENT)
            DidntSignMark.KeptBatch -> RowMark(KEPT)
        }
    }
}

@Serializable
private data class RowRetry(
    val kind: String,
    val writeIds: List<String> = emptyList(),
    val feeder: String? = null,
    val version: Int? = null,
    /** The feeder's bytes, base64 (RFC 4648 §4). */
    val data: String? = null,
) {
    fun toDomain(): DidntSignRetry? = when (kind) {
        STAGED -> content()?.let { DidntSignRetry.Staged(writeIds, it) }
        KEPT -> DidntSignRetry.Kept(writeIds)
        UNSTAGED -> content()?.let { DidntSignRetry.Unstaged(it) }
        NONE -> DidntSignRetry.None
        else -> null
    }

    private fun content(): FeederContent? {
        val bytes = data?.let { runCatching { Base64.getDecoder().decode(it) }.getOrNull() } ?: return null
        return FeederContent(feeder ?: return null, version ?: return null, bytes)
    }

    companion object {
        fun of(retry: DidntSignRetry) = when (retry) {
            is DidntSignRetry.Staged -> RowRetry(STAGED, retry.writeIds).with(retry.content)
            is DidntSignRetry.Kept -> RowRetry(KEPT, retry.writeIds)
            is DidntSignRetry.Unstaged -> RowRetry(UNSTAGED).with(retry.content)
            DidntSignRetry.None -> RowRetry(NONE)
        }

        private fun RowRetry.with(content: FeederContent) = copy(
            feeder = content.feeder,
            version = content.version,
            data = Base64.getEncoder().encodeToString(content.data),
        )
    }
}

@Serializable
private data class RowRecord(
    val id: String,
    val kind: String,
    val name: String,
    val mark: RowMark,
    val pressedAt: Long,
    /** Written strictly after every row before it. */
    val order: Long,
    val state: String,
    val retry: RowRetry,
    /** Bumped by every change: a sweep removes only the row it read. */
    val rev: Long,
    /** The process that wrote an in-flight entry; null on rows. */
    val process: String? = null,
)

/** A stored row read back whole, with the order it sorts by. */
private class DecodedRow(val entry: DidntSignEntry, val order: Long)

private val json = Json { ignoreUnknownKeys = true }

/**
 * An account's value: its rows, and per kind the newest press that
 * superseded the older ones (the profile change, jakob 2026-12-15). The mark
 * rides the rows' own value, so the lock seals it, the purge and the erase
 * clear it, exactly as they do the rows.
 */
@Serializable
private data class Stored(
    val rows: List<RowRecord> = emptyList(),
    /** [DidntSignKind] name → the newest press (ms since the epoch). */
    val pressed: Map<String, Long> = emptyMap(),
)

private fun encode(stored: Stored): ByteArray = json.encodeToString(stored).encodeToByteArray()

/** The value as stored; a bare list is the shape before the mark was kept, and is read as its rows. */
private fun decodeStored(bytes: ByteArray?): Stored {
    if (bytes == null) return Stored()
    val text = bytes.decodeToString()
    return readOrNull { json.decodeFromString<Stored>(text) }
        ?: readOrNull { Stored(rows = json.decodeFromString<List<RowRecord>>(text)) }
        ?: Stored()
}

private fun <T> readOrNull(read: () -> T): T? = try {
    read()
} catch (_: SerializationException) {
    null
} catch (_: IllegalArgumentException) {
    null
}

/** Newest first (DidntSign.md:5): the later press, and of two in one millisecond the later written. */
private fun decode(bytes: ByteArray?): List<DecodedRow> = decodeStored(bytes).rows
    .mapNotNull { it.toDomain() }
    .sortedWith(compareByDescending<DecodedRow> { it.entry.row.pressedAt }.thenByDescending { it.order })

/** A row this build cannot name — an unknown kind, state, mark or retry — is no row. */
private fun RowRecord.toDomain(): DecodedRow? {
    val kind = DidntSignKind.entries.firstOrNull { it.name == kind } ?: return null
    val state = DidntSignState.entries.firstOrNull { it.name == state } ?: return null
    val row = DidntSignRow(
        id = id,
        kind = kind,
        name = name,
        mark = mark.toDomain() ?: return null,
        pressedAt = pressedAt,
        state = state,
        retry = retry.toDomain() ?: return null,
    )
    return DecodedRow(DidntSignEntry(row, rev, process), order)
}

private const val COVER = "cover"
private const val PERSON = "person"
private const val COMMENT = "comment"
private const val KEPT = "kept"
private const val STAGED = "staged"
private const val UNSTAGED = "unstaged"
private const val NONE = "none"
