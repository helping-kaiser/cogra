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
// death leaves the list before or after a change, never between.
//
// A VALUE THAT WILL NOT DECODE reads as no row, no card and no kept press, stays
// in place, and marks the storage loss once (android.md "Degrade, never crash"),
// as the kept picks' does.
//
// THE DID-NOT-LAND CARDS ride the same value too (`Stored.cards`;
// ComposeExpired.md:23, jakob 2026-12-17): a card is what an act that expired
// unlanded turned into, so it is sealed, put back, cleared and erased exactly
// where the rows are, and read under the signed-in account alone. A row's
// expiry takes the row away and raises its card in ONE edit (`expire`).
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

import com.cogra.domain.didntsign.DidntLandCard
import com.cogra.domain.didntsign.DidntSignEntry
import com.cogra.domain.didntsign.DidntSignExpiry
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignMark
import com.cogra.domain.didntsign.DidntSignRemoval
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignRow
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.didntsign.DidntSignStore
import com.cogra.domain.didntsign.FeederContent
import com.cogra.domain.didntsign.NewDidntSignRow
import com.cogra.domain.didntsign.SINGLE_CARD_KINDS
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

// One function per atomic edit of the account's value, rows and cards alike:
// the cards ride the rows' value, so they share its one store (TooManyFunctions, by design).
@Suppress("TooManyFunctions")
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
                    rowsOf(read(account, bytes)).map { it.entry.row }.filter { it.state != DidntSignState.IN_FLIGHT }
                }
            }
        }
        .distinctUntilChanged()

    override suspend fun entries(account: String): List<DidntSignEntry> =
        rowsOf(read(account, store.get(didntSignKey(account)))).map { it.entry }

    /**
     * What [bytes] hold. A value that will not decode is read again inside the
     * edit that marks the loss, so one replaced since is not told as lost.
     */
    private suspend fun read(account: String, bytes: ByteArray?): Stored {
        if (bytes == null) return Stored()
        decodeOrNull(bytes)?.let { return it }
        val name = didntSignKey(account)
        store.edit { if (get(name)?.let(::decodeOrNull) == null) markLostOnce(name) }
        return Stored()
    }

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
            // A copy, so the cards the value holds stay (a newer press supersedes rows, never a card).
            putOrRemove(
                name,
                stored.copy(
                    rows = stored.rows.filterNot { it.kind == kind.name && it.pressedAt < at },
                    pressed = stored.pressed + (kind.name to newest),
                ),
            )
        }
    }

    override suspend fun newestPress(account: String, kind: DidntSignKind): Long? =
        read(account, store.get(didntSignKey(account))).pressed[kind.name]

    @OptIn(ExperimentalCoroutinesApi::class)
    override fun watchCards(): Flow<List<DidntLandCard>> = tokens.tokens
        .map { it?.accountId }
        .distinctUntilChanged()
        .flatMapLatest { account ->
            if (account == null) {
                flowOf(emptyList())
            } else {
                store.watch(didntSignKey(account)).map { bytes -> cardsOf(read(account, bytes)) }
            }
        }
        .distinctUntilChanged()

    override suspend fun raiseCard(account: String, kind: DidntSignKind, name: String, at: Long) {
        val key = didntSignKey(account)
        val id = newId()
        store.edit {
            if (sealedAway(account)) return@edit
            val stored = decodeStored(get(key))
            put(key, encode(stored.copy(cards = stored.cards.raised(CardRecord(id, kind.name, name, at)))))
        }
    }

    override suspend fun expire(account: String, expiries: List<DidntSignExpiry>, at: Long): List<DidntLandCard> {
        if (expiries.isEmpty()) return emptyList()
        val key = didntSignKey(account)
        // Named before the edit: a transform may run again, and a card's id is never derived.
        val ids = expiries.map { newId() }
        var answer = emptyList<DidntLandCard>()
        store.edit {
            answer = emptyList()
            if (sealedAway(account)) return@edit
            val stored = decodeStored(get(key))
            val taken = expiries.withIndex().mapNotNull { (index, expiry) ->
                val removal = expiry.removal
                val record = stored.rows.firstOrNull {
                    it.id == removal.id && (removal.rev == null || removal.rev == it.rev)
                } ?: return@mapNotNull null
                record to CardRecord(ids[index], expiry.kind.name, expiry.name, at)
            }
            if (taken.isEmpty()) return@edit
            val gone = taken.map { it.first.id }.toSet()
            // Raised in the rows' own order, oldest press first, whatever order the caller
            // handed: of one moment's cards the newest stands first and takes a single kind's
            // place (ComposeExpired.md:19, the rows' order as `rowsOf` reads it).
            val cards = taken
                .sortedWith(compareBy<Pair<RowRecord, CardRecord>> { it.first.pressedAt }.thenBy { it.first.order })
                .fold(stored.cards) { held, (_, card) -> held.raised(card) }
            put(key, encode(stored.copy(rows = stored.rows.filterNot { it.id in gone }, cards = cards)))
            answer = taken.mapNotNull { it.second.toDomain() }
        }
        return answer
    }

    // THE SAME RULE AS [remove]: no guard of its own. While the account is
    // locked its plaintext value is gone, so nothing matches and nothing is
    // written; while its lock is pending the value is still plaintext, and
    // the lock's own edit seals what this leaves.
    override suspend fun dismissCard(account: String, id: String) {
        val key = didntSignKey(account)
        store.edit {
            val stored = decodeStored(get(key))
            val left = stored.cards.filterNot { it.id == id }
            if (left.size == stored.cards.size) return@edit
            putOrRemove(key, stored.copy(cards = left))
        }
    }
}

/** The value goes once it holds no row, no kept press and no card. */
private fun EncryptedStore.Editor.putOrRemove(name: String, stored: Stored) {
    if (stored.rows.isEmpty() && stored.pressed.isEmpty() && stored.cards.isEmpty()) {
        remove(name)
    } else {
        put(name, encode(stored))
    }
}

/**
 * [card] joins the cards: a post's and a profile change's take their kind's
 * earlier card's place (SINGLE_CARD_KINDS), every other family's stands beside the rest.
 */
private fun List<CardRecord>.raised(card: CardRecord): List<CardRecord> {
    val kind = DidntSignKind.entries.firstOrNull { it.name == card.kind }
    val kept = if (kind != null && kind in SINGLE_CARD_KINDS) filterNot { it.kind == card.kind } else this
    return kept + card
}

/**
 * The cards as the feed stands them (ComposeExpired.md:19): newest first, a
 * post's before another's of the same moment (`postDidNotLandLeads`), then the
 * later raised first. A card this build cannot name is no card.
 */
private fun cardsOf(stored: Stored): List<DidntLandCard> = stored.cards
    .mapIndexedNotNull { index, record -> record.toDomain()?.let { index to it } }
    .sortedWith(
        compareByDescending<Pair<Int, DidntLandCard>> { it.second.at }
            .thenBy { if (it.second.kind == DidntSignKind.POST) 0 else 1 }
            .thenByDescending { it.first },
    )
    .map { it.second }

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
    /**
     * The did-not-land cards the account's acts turned into (ComposeExpired.md:23,
     * jakob 2026-12-17), in raising order: in the rows' own value, so the lock
     * seals them, the unlock puts them back, the purge and the erase clear them,
     * exactly as the rows. A value written before the cards were kept reads none.
     */
    val cards: List<CardRecord> = emptyList(),
)

/** One stored card. */
@Serializable
private data class CardRecord(
    /** Random (UUID), never derived from the account or a key. */
    val id: String,
    /** The [DidntSignKind] name. */
    val kind: String,
    /** What the act was about: a post's label, a row's name (a profile change's card shows none). */
    val name: String,
    /** When the card arrived (ms since the epoch). */
    val at: Long,
) {
    /** A card of a kind this build cannot name is no card. */
    fun toDomain(): DidntLandCard? =
        DidntSignKind.entries.firstOrNull { it.name == kind }?.let { DidntLandCard(id, it, name, at) }
}

private fun encode(stored: Stored): ByteArray = json.encodeToString(stored).encodeToByteArray()

/** What a write's own edit finds: nothing for an absent value, and for one that will not read back. */
private fun decodeStored(bytes: ByteArray?): Stored = bytes?.let(::decodeOrNull) ?: Stored()

/**
 * The value as stored, or null for one that will not decode; a bare list is
 * the shape before the mark was kept, and is read as its rows.
 */
private fun decodeOrNull(bytes: ByteArray): Stored? {
    val text = bytes.decodeToString()
    return readOrNull { json.decodeFromString<Stored>(text) }
        ?: readOrNull(onFault = { logUndecodable("didnt_sign", it) }) {
            Stored(rows = json.decodeFromString<List<RowRecord>>(text))
        }
}

private fun <T> readOrNull(onFault: (Exception) -> Unit = {}, read: () -> T): T? = try {
    read()
} catch (e: SerializationException) {
    onFault(e)
    null
} catch (e: IllegalArgumentException) {
    onFault(e)
    null
}

/** Newest first (DidntSign.md:5): the later press, and of two in one millisecond the later written. */
private fun rowsOf(stored: Stored): List<DecodedRow> = stored.rows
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
