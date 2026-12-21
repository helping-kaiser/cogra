// THE `Didn't sign` ROWS (DidntSign.md; SigningAfterClose.md:3): a signed act
// whose surface was closed while it signed, and that did not go through,
// stands as one row on the `Didn't sign` page and nowhere else; the feed's
// head carries the door card as long as one stands (Feed.md:3, :11).
//
// - PER ACCOUNT (SignOutConfirm.md:41): an act's row stands under the
//   account that pressed it, hidden under another, there again when it
//   returns. Every write names its account; the live read follows the
//   signed-in one.
// - THE DRAFT'S CUSTODY TIER (DidntSign.md:61; SignOutConfirm.md:19, :23):
//   the rows ride the store every device value rides, beside the draft and
//   the kept picks, so a device lock seals them, the don't-remember purge
//   and the erase clear them, a remembered sign-out keeps them.
// - NO CONTROL GIVES A ROW UP (DidntSign.md:61): a row leaves when its act is
//   taken, when the server expires it, or with its key — and a profile
//   change's row when a newer profile change of its account is pressed
//   (jakob 2026-12-15: its Retry would sign the old over the new), with no
//   card. A row with nothing staged on the server leaves about an hour after
//   its press, the window of a prepared act (seam 650 point 3).
// - A ROW KEEPS WHAT ITS RETRY NEEDS (seam 650 point 2), and nothing here
//   ever signs or sends: only the row's Retry does (seam 650 point 1).
//
// web's twin is `web/src/lib/didnt-sign/rows.ts`.

package com.cogra.domain.didntsign

import com.cogra.domain.Outcome
import com.cogra.domain.StagedWriteView
import com.cogra.domain.WriteState
import kotlinx.coroutines.flow.Flow

/** What the act was (DidntSign.md:7; the kept batch is its own, KeptPicksSeal.md:65). */
enum class DidntSignKind {
    POST,
    COMMENT,
    EDIT,
    OPINION,

    /** A walk-back (DidntSign.md:15, round 87): no feeder writes one on Android yet. */
    WALK_BACK,
    VOUCH,
    PROFILE_CHANGE,
    KEPT_BATCH,
}

/**
 * The kind's word in `didntSign.unsigned.kind` (DidntSign.md:7: "the kind one
 * of Post, Comment, Edit, Opinion, Walk-back, Vouch or Profile change"). The kept batch
 * has none in the law: its row reads its age alone on the board (ds-plan G5).
 */
val DidntSignKind.word: String?
    get() = when (this) {
        DidntSignKind.POST -> "Post"
        DidntSignKind.COMMENT -> "Comment"
        DidntSignKind.EDIT -> "Edit"
        DidntSignKind.OPINION -> "Opinion"
        DidntSignKind.WALK_BACK -> "Walk-back"
        DidntSignKind.VOUCH -> "Vouch"
        DidntSignKind.PROFILE_CHANGE -> "Profile change"
        DidntSignKind.KEPT_BATCH -> null
    }

/**
 * `didntSign.unsigned.mark` (`DidntSign.jsx`): a post's cover, a person's circle,
 * a comment's glyph, the batch's tile.
 */
sealed interface DidntSignMark {
    data class Cover(val url: String?) : DidntSignMark

    data class Person(val handle: String, val avatarUrl: String?) : DidntSignMark

    data object Comment : DidntSignMark

    data object KeptBatch : DidntSignMark
}

/**
 * Where the entry stands. [IN_FLIGHT] is no row yet — an act closed while it
 * signs, written down at Close — and is never listed nor counted by the door
 * card. The rest are `didntSign.unsigned.state`'s causes (DidntSign.md:39,
 * :51, :57, :77 — [UPLOAD_LIMITED], an upload the rate limit stopped, with
 * Retry); `Signing…` is the page's own wait, never stored.
 */
enum class DidntSignState { IN_FLIGHT, FAILED, FAILED_AGAIN, NO_WORD_BACK, PICTURE_REFUSED, UPLOAD_LIMITED }

/**
 * A feeder's own bytes, read back only by the feeder that wrote them: what a
 * staged Retry rebuilds its expectation from, or what an unstaged one signs
 * afresh from. A [version] the feeder no longer reads is no Retry.
 */
class FeederContent(val feeder: String, val version: Int, val data: ByteArray) {
    override fun equals(other: Any?): Boolean =
        other is FeederContent && other.feeder == feeder && other.version == version && other.data.contentEquals(data)

    override fun hashCode(): Int = (feeder.hashCode() * 31 + version) * 31 + data.contentHashCode()
}

/** What the row's Retry signs again (ds-plan Part 4). */
sealed interface DidntSignRetry {
    /** The staged writes, asked first and signed from the state they are in (`WriteSigner.signAgain`). */
    data class Staged(val writeIds: List<String>, val content: FeederContent) : DidntSignRetry

    /** The kept picks' whole batch, its staged writes where any were staged. */
    data class Kept(val writeIds: List<String>) : DidntSignRetry

    /** Nothing staged: a fresh signing from the kept content (seam 650 point 2). */
    data class Unstaged(val content: FeederContent) : DidntSignRetry

    /** No Retry (DidntSign.md:51, the refused picture). */
    data object None : DidntSignRetry
}

/** The writes whose fate decides the row; none for a row with nothing staged. */
val DidntSignRetry.writeIds: List<String>
    get() = when (this) {
        is DidntSignRetry.Staged -> writeIds
        is DidntSignRetry.Kept -> writeIds
        is DidntSignRetry.Unstaged, DidntSignRetry.None -> emptyList()
    }

data class DidntSignRow(
    val id: String,
    val kind: DidntSignKind,
    /** What the act was about, `didntSign.unsigned.name`. */
    val name: String,
    val mark: DidntSignMark,
    /** When the act was pressed (ms since the epoch): the row's age and its order. */
    val pressedAt: Long,
    val state: DidntSignState,
    val retry: DidntSignRetry,
)

/** What a feeder writes; the store names the row. */
data class NewDidntSignRow(
    val kind: DidntSignKind,
    val name: String,
    val mark: DidntSignMark,
    val pressedAt: Long,
    val retry: DidntSignRetry,
)

/**
 * One stored entry as the store holds it: the row, the [rev] every change
 * bumps (a sweep removes only the entry it read, never one changed since),
 * and the [process] that wrote an in-flight entry (null on rows).
 */
data class DidntSignEntry(val row: DidntSignRow, val rev: Long, val process: String?)

/** An entry to remove: only while it is still [rev], or whatever it is with no rev. */
data class DidntSignRemoval(val id: String, val rev: Long? = null)

/**
 * One did-not-land card on the feed (ComposeExpired.md:3, :13): its family,
 * what the act was about (a post's label, a row's name; a profile change's card
 * shows none), and when it arrived (ms since the epoch). [id] is random, named by
 * the store, never derived from the account or a key.
 */
data class DidntLandCard(val id: String, val kind: DidntSignKind, val name: String, val at: Long)

/**
 * An entry that expired unlanded: it leaves as [removal] says, and its act's
 * card arrives as [kind] and [name] (ComposeExpired.md:17; DidntSign.md:31).
 */
data class DidntSignExpiry(val removal: DidntSignRemoval, val kind: DidntSignKind, val name: String)

/**
 * The kinds that stand as ONE card per account, a later one taking the
 * earlier one's place: the post's and the profile change's, as both clients
 * have it (`Open the draft` opens the one draft). Every other family's cards
 * stand side by side.
 */
val SINGLE_CARD_KINDS: Set<DidntSignKind> = setOf(DidntSignKind.POST, DidntSignKind.PROFILE_CHANGE)

/**
 * The rows at rest (`core:network`'s `DidntSignStoreImpl`). Every write names
 * its account; [watch] follows the signed-in account.
 */
@Suppress("TooManyFunctions") // the rows and the cards they turn into share one value, so one store
interface DidntSignStore {
    /** The signed-in account's rows — never an in-flight entry — newest first, live; empty for nobody. */
    fun watch(): Flow<List<DidntSignRow>>

    /** Every entry of [account], in-flight ones included, newest first. */
    suspend fun entries(account: String): List<DidntSignEntry>

    /**
     * Writes a new entry; answers its id. While the account's custody is
     * locked or its lock pending nothing is written (jakob 2026-12-15), and
     * the id names nothing: every later change to it changes nothing.
     */
    suspend fun add(account: String, row: NewDidntSignRow, state: DidntSignState, process: String?): String

    /**
     * Changes a standing entry (state, retry, the writing process cleared);
     * nothing when it is gone, or while the account's custody is locked or its
     * lock pending — so no entry in flight turns into a row there.
     */
    suspend fun update(
        account: String,
        id: String,
        state: DidntSignState? = null,
        retry: DidntSignRetry? = null,
        settled: Boolean = false,
    )

    /** Removes entries, in one transaction, each only as [DidntSignRemoval.rev] says. */
    suspend fun remove(account: String, removals: List<DidntSignRemoval>)

    /**
     * An act of [kind] pressed at [at] supersedes every older one, in one
     * transaction: the account's newest press of the kind becomes [at] unless
     * a later one is kept already, and every entry of the kind pressed before
     * it leaves — rows of every state and in-flight entries alike. The mark is
     * kept with the rows, so it is sealed, purged and erased with them.
     */
    suspend fun supersede(account: String, kind: DidntSignKind, at: Long)

    /** The account's newest press of [kind] that superseded the older ones; null where none was kept. */
    suspend fun newestPress(account: String, kind: DidntSignKind): Long?

    /*
     * THE DID-NOT-LAND CARDS (ComposeExpired.md:23, jakob 2026-12-17) ride the
     * rows' own value: sealed with them under Sign out, keep them locked, back
     * with them at the account's next sign-in, cleared and erased with them,
     * and never read under another account.
     */

    /**
     * The signed-in account's cards, newest first, a post's before another's of
     * the same moment, then the later raised first; empty for nobody.
     */
    fun watchCards(): Flow<List<DidntLandCard>>

    /**
     * Raises [kind]'s card for [account] in one transaction ([SINGLE_CARD_KINDS]
     * replace that kind's earlier card). Nothing while the account is locked or
     * its lock pending, as [add] (jakob 2026-12-15): no card stands in plaintext
     * beside a locked set.
     */
    suspend fun raiseCard(account: String, kind: DidntSignKind, name: String, at: Long)

    /**
     * Entries that expired turn into their cards in ONE transaction: each whose
     * removal still matches takes its entry away and raises its card; one
     * changed meanwhile stays and raises none. Nothing at all while the account
     * is locked or its lock pending: the entries stay with the sealed set.
     * Answers the cards raised.
     */
    suspend fun expire(account: String, expiries: List<DidntSignExpiry>, at: Long): List<DidntLandCard>

    /**
     * `feed.didntLand.dismiss` (ComposeExpired.md:11): the card leaves for good,
     * under the same rule as [remove].
     */
    suspend fun dismissCard(account: String, id: String)
}

/**
 * What the server says of one staged write, read for a row: [TAKEN] once
 * approved and relaying or landed (DidntSign.md:37), [EXPIRED] once
 * collected — a write of this account the server no longer knows was
 * collected unlanded (`compose.fateOf`) — [UNCONFIRMED] while its approval
 * got no word back, [OPEN] while it waits on the device, [UNKNOWN] when the
 * read did not answer.
 */
enum class WriteFate { TAKEN, EXPIRED, UNCONFIRMED, OPEN, UNKNOWN }

/** A `stagedWrite(id)` read, as a write's fate. */
fun writeFateOf(outcome: Outcome<StagedWriteView?>): WriteFate = when (outcome) {
    is Outcome.Success -> when (outcome.value?.state) {
        null, WriteState.EXPIRED -> WriteFate.EXPIRED
        WriteState.LANDED, WriteState.RELAYING -> WriteFate.TAKEN
        WriteState.APPROVAL_UNCONFIRMED -> WriteFate.UNCONFIRMED
        else -> WriteFate.OPEN
    }
    else -> WriteFate.UNKNOWN
}

/**
 * The name a kept picks' batch row carries: `4 kept picks`, `1 kept pick`
 * (DidntSign.md:13). web's twin is `keptPicksName` in `lib/stance/kept-batch.ts`.
 */
fun keptPicksName(count: Int): String = if (count == 1) "1 kept pick" else "$count kept picks"

/** A row that left because its act expired: the feed's did-not-land card is its, where one is drawn. */
data class ExpiredDidntSignRow(val kind: DidntSignKind, val name: String, val at: Long)

/**
 * About one hour: `STAGED_WRITE_GC_EPOCHS = 1200` at a 3-second epoch clock
 * (docs/implementation/development.md). A row with nothing staged on the
 * server lives as long as a prepared act would (seam 650 point 3).
 */
const val UNSTAGED_ROW_WINDOW_MS: Long = 1200L * 3000L

/** The sweep's verdict on one row. */
enum class SweepVerdict { TAKEN, EXPIRED, STAY }

/**
 * The sweep's verdict (DidntSign.md:61, seam 650 point 3): a row with staged
 * writes is the server's to decide — taken once every write is, expired once
 * any is; one with nothing staged leaves after the prepared act's window.
 *
 * EVERY ROW stands about an hour from its press whether or not anything of
 * it reached the server, then turns into its act's did-not-land card
 * (DidntSign.md:31, jakob 2026-12-11, backlog 398; round 88): past the window a
 * staged row whose writes still wait (open, or an approval with no word back)
 * expires too. A write the server took, or one the read could not reach, keeps
 * the row for the server to decide, so a landed act never reads as lost.
 */
fun sweepVerdict(row: DidntSignRow, fates: List<WriteFate>, now: Long): SweepVerdict = when {
    row.retry.writeIds.isEmpty() ->
        if (now - row.pressedAt >= UNSTAGED_ROW_WINDOW_MS) SweepVerdict.EXPIRED else SweepVerdict.STAY
    fates.any { it == WriteFate.EXPIRED } -> SweepVerdict.EXPIRED
    fates.isNotEmpty() && fates.all { it == WriteFate.TAKEN } -> SweepVerdict.TAKEN
    waitedPastTheHour(row, fates, now) -> SweepVerdict.EXPIRED
    else -> SweepVerdict.STAY
}

/** A staged row past its hour, its every write still waiting. */
private fun waitedPastTheHour(row: DidntSignRow, fates: List<WriteFate>, now: Long): Boolean {
    if (now - row.pressedAt < UNSTAGED_ROW_WINDOW_MS) return false
    return fates.isNotEmpty() && fates.all { it == WriteFate.OPEN || it == WriteFate.UNCONFIRMED }
}

/**
 * What a change closed while it signed becomes when its signing ended with no
 * answer (DidntSign.md:39, :57, :65; round 88): its staged writes asked after
 * once. Every write taken is the act landing; any expired is the card; any
 * approval with no word back is the no-word-back row; anything else, a write
 * still awaiting approval or a read that did not answer, stays a plain
 * failure — never the reopen's [inFlightVerdict], which reads an unanswered
 * read as no word back. web's twin is `closedOfflineVerdict`.
 */
fun closedOfflineVerdict(fates: List<WriteFate>): InFlightVerdict = when {
    fates.isEmpty() -> InFlightVerdict.FAILED
    fates.all { it == WriteFate.TAKEN } -> InFlightVerdict.TAKEN
    fates.any { it == WriteFate.EXPIRED } -> InFlightVerdict.EXPIRED
    fates.any { it == WriteFate.UNCONFIRMED } -> InFlightVerdict.NO_WORD_BACK
    else -> InFlightVerdict.FAILED
}

/** What an in-flight entry left by an earlier process becomes. */
enum class InFlightVerdict { TAKEN, EXPIRED, NO_WORD_BACK, FAILED }

/**
 * An in-flight entry left by an earlier process, from its writes' fates
 * (seam 650 point 1): every write taken → it goes; any expired → the
 * did-not-land card's (DidntSign.md:29); an approval with no word back, or a
 * read that did not answer → `Can't reach the server — this may or may not
 * have gone through.` (DidntSign.md:57); else a plain row.
 */
fun inFlightVerdict(fates: List<WriteFate>): InFlightVerdict = when {
    fates.any { it == WriteFate.EXPIRED } -> InFlightVerdict.EXPIRED
    fates.isNotEmpty() && fates.all { it == WriteFate.TAKEN } -> InFlightVerdict.TAKEN
    fates.any { it == WriteFate.UNCONFIRMED || it == WriteFate.UNKNOWN } -> InFlightVerdict.NO_WORD_BACK
    else -> InFlightVerdict.FAILED
}
