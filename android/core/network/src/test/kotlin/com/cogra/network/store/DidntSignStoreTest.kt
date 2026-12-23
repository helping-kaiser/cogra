// The `Didn't sign` rows at rest (DidntSign.md:5, :61; SignOutConfirm.md:19,
// :23, :37, :41; SignOutClear.md:15; EraseConfirm.md:21): per account, sealed,
// newest first, surviving a restart — and kept in the draft's custody tier:
// sealed by the device lock and back after the next sign-in, cleared by the
// explicit sign-out's purge and by the erase, never touched by a remembered
// sign-out.

package com.cogra.network.store

import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.didntsign.DidntSignExpiry
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignMark
import com.cogra.domain.didntsign.DidntSignRemoval
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignRow
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.didntsign.FeederContent
import com.cogra.domain.didntsign.NewDidntSignRow
import com.cogra.domain.identity.LocalSessionEnd
import com.cogra.domain.identity.LockedSignOut
import com.cogra.domain.identity.SignOut
import com.cogra.domain.report.ReportWords
import com.cogra.domain.testing.FakeDeviceData
import com.cogra.domain.testing.FakeExploreDeviceStore
import com.cogra.domain.testing.ThrowingSessionRepository
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class DidntSignStoreTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    @After
    fun tearDown() {
        scope.cancel()
    }

    private fun world() = LockCustodyWorld(scope, tmp.newFolder())

    private fun LockCustodyWorld.rows() = DidntSignStoreImpl(encrypted, tokens)

    private val words = FeederContent("reply", 1, "the reply's words".encodeToByteArray())

    private fun row(name: String, pressedAt: Long, retry: DidntSignRetry = DidntSignRetry.Unstaged(words)) =
        NewDidntSignRow(DidntSignKind.COMMENT, name, DidntSignMark.Comment, pressedAt, retry)

    private suspend fun DidntSignStoreImpl.names(account: String) = entries(account).map { it.row.name }

    @Test
    fun rowsAreSealedAtRestAndSurviveARestartWithEveryPartOfTheirShape() = runTest {
        val w = world()
        w.signIn(A)
        val store = w.rows()
        val retries = listOf(
            DidntSignRetry.Staged(listOf("w1", "w2"), words),
            DidntSignRetry.Kept(listOf("w3")),
            DidntSignRetry.Unstaged(words),
            DidntSignRetry.None,
        )
        val marks = listOf(
            DidntSignMark.Cover("https://media/cover.jpg"),
            DidntSignMark.Person("sol", null),
            DidntSignMark.Comment,
            DidntSignMark.KeptBatch,
        )
        retries.zip(marks).forEachIndexed { i, (retry, mark) ->
            val new = NewDidntSignRow(DidntSignKind.entries[i], "row $i", mark, i.toLong(), retry)
            store.add(A, new, DidntSignState.FAILED, null)
        }

        // The value at rest is sealed, never the reply's words in the clear.
        val raw = tmp.root.walk().filter { it.isFile }.joinToString { it.readBytes().decodeToString() }
        assertThat(raw).doesNotContain("the reply")
        assertThat(raw).doesNotContain("row 0")

        val again = w.rows().entries(A).map { it.row }.reversed()
        assertThat(again.map { it.retry }).containsExactlyElementsIn(retries).inOrder()
        assertThat(again.map { it.mark }).containsExactlyElementsIn(marks).inOrder()
        assertThat(again.map { it.kind }).containsExactlyElementsIn(DidntSignKind.entries.take(4)).inOrder()
    }

    /** DidntSign.md:77: a row the rate limit stopped is stored by its state's name and reads back, its Retry kept. */
    @Test
    fun aLimitStoppedRowReadsBackWithItsStateAndItsRetry() = runTest {
        val w = world()
        w.signIn(A)
        val id = w.rows().add(A, row("limited", 1), DidntSignState.IN_FLIGHT, "p1")
        w.rows().update(A, id, state = DidntSignState.UPLOAD_LIMITED, settled = true)

        val again = w.rows().entries(A).single().row
        assertThat(again.state).isEqualTo(DidntSignState.UPLOAD_LIMITED)
        assertThat(again.retry).isEqualTo(DidntSignRetry.Unstaged(words))
        assertThat(w.rows().watch().first().map(DidntSignRow::name)).containsExactly("limited")
    }

    @Test
    fun rowsStandNewestFirstAndTiesInTheOrderTheyWereWritten() = runTest {
        val w = world()
        val store = w.rows()
        store.add(A, row("old", 1), DidntSignState.FAILED, null)
        store.add(A, row("tie-1", 5), DidntSignState.FAILED, null)
        store.add(A, row("tie-2", 5), DidntSignState.NO_WORD_BACK, null)
        assertThat(store.names(A)).containsExactly("tie-2", "tie-1", "old").inOrder()
    }

    @Test
    fun theLiveReadFollowsTheSignedInAccountAndNeverCountsAnInFlightEntry() = runTest {
        val w = world()
        val store = w.rows()
        store.add(A, row("mine", 1), DidntSignState.FAILED, null)
        store.add(A, row("closing", 2), DidntSignState.IN_FLIGHT, "this process")
        store.add(B, row("theirs", 1), DidntSignState.FAILED, null)
        assertThat(store.watch().first()).isEmpty()
        w.signIn(A)
        assertThat(store.watch().first().map(DidntSignRow::name)).containsExactly("mine")
        w.signIn(B)
        assertThat(store.watch().first().map(DidntSignRow::name)).containsExactly("theirs")
    }

    @Test
    fun anUpdateBumpsTheRevisionAndARemovalByAnOldRevisionLeavesTheRowStanding() = runTest {
        val w = world()
        val store = w.rows()
        val id = store.add(A, row("racing", 1), DidntSignState.IN_FLIGHT, "p1")
        store.update(A, id, state = DidntSignState.FAILED_AGAIN, settled = true)
        val entry = store.entries(A).single()
        assertThat(entry.rev).isEqualTo(1)
        assertThat(entry.process).isNull()
        assertThat(entry.row.state).isEqualTo(DidntSignState.FAILED_AGAIN)

        store.remove(A, listOf(DidntSignRemoval(id, rev = 0)))
        assertThat(store.names(A)).containsExactly("racing")
        store.remove(A, listOf(DidntSignRemoval(id, rev = 1)))
        assertThat(store.entries(A)).isEmpty()
        assertThat(w.encrypted.names("didnt_sign:")).isEmpty()
    }

    @Test
    fun aValueThisBuildCannotReadIsNoRowNeverAFault() = runTest {
        val w = world()
        w.encrypted.put("didnt_sign:$A", "not json".encodeToByteArray())
        assertThat(w.rows().entries(A)).isEmpty()
        val shapeless = """[{"id":"x","kind":"NO_SUCH_KIND","name":"n","mark":{"kind":"comment"},"pressedAt":1,""" +
            """"order":1,"state":"FAILED","retry":{"kind":"none"},"rev":0}]"""
        w.encrypted.put("didnt_sign:$A", shapeless.encodeToByteArray())
        assertThat(w.rows().entries(A)).isEmpty()
    }

    // ------------------------- the newest press of a kind (jakob 2026-12-15)

    private fun change(name: String, pressedAt: Long) = NewDidntSignRow(
        DidntSignKind.PROFILE_CHANGE,
        name,
        DidntSignMark.Person("sol", null),
        pressedAt,
        DidntSignRetry.None,
    )

    @Test
    fun aPressTakesEveryOlderEntryOfItsKindAndItsMarkOutlivesTheLastRowAndARestart() = runTest {
        val w = world()
        val store = w.rows()
        store.add(A, change("failed", 10), DidntSignState.FAILED, null)
        store.add(A, change("closed", 11), DidntSignState.IN_FLIGHT, "p")
        store.add(A, change("newer", 30), DidntSignState.FAILED, null)
        store.add(A, row("reply", 10), DidntSignState.FAILED, null)
        store.add(B, change("theirs", 10), DidntSignState.FAILED, null)

        store.supersede(A, DidntSignKind.PROFILE_CHANGE, 20)
        assertThat(store.names(A)).containsExactly("newer", "reply").inOrder()
        assertThat(store.names(B)).containsExactly("theirs")

        // The mark stays when no row is left, and a restart reads it.
        store.supersede(A, DidntSignKind.PROFILE_CHANGE, 40)
        store.remove(A, store.entries(A).map { DidntSignRemoval(it.row.id) })
        assertThat(w.encrypted.names("didnt_sign:$A")).isNotEmpty()
        assertThat(w.rows().newestPress(A, DidntSignKind.PROFILE_CHANGE)).isEqualTo(40)
        // An older press never moves it back; another kind and account have none.
        store.supersede(A, DidntSignKind.PROFILE_CHANGE, 35)
        assertThat(store.newestPress(A, DidntSignKind.PROFILE_CHANGE)).isEqualTo(40)
        assertThat(store.newestPress(A, DidntSignKind.COMMENT)).isNull()
        assertThat(store.newestPress(B, DidntSignKind.PROFILE_CHANGE)).isNull()
    }

    @Test
    fun theRowsOfTheShapeBeforeTheMarkStillReadAndKeepTheirPlaceUnderIt() = runTest {
        val w = world()
        val bare = """[{"id":"x","kind":"PROFILE_CHANGE","name":"old","mark":{"kind":"comment"},"pressedAt":50,""" +
            """"order":1,"state":"FAILED","retry":{"kind":"none"},"rev":0}]"""
        w.encrypted.put("didnt_sign:$A", bare.encodeToByteArray())
        val store = w.rows()
        assertThat(store.names(A)).containsExactly("old")
        store.supersede(A, DidntSignKind.PROFILE_CHANGE, 20)
        assertThat(store.names(A)).containsExactly("old")
        assertThat(store.newestPress(A, DidntSignKind.PROFILE_CHANGE)).isEqualTo(20)
    }

    // ---------------------------------------------- custody (SignOutConfirm.md)

    @Test
    fun theNewestPressIsSealedByTheLockAndBackAfterTheNextSignIn() = runTest {
        val w = world()
        w.forgetAccount(A)
        val store = w.rows()
        store.supersede(A, DidntSignKind.PROFILE_CHANGE, 20)

        assertThat(w.engine.lock(A)).isTrue()
        assertThat(w.encrypted.names("didnt_sign:")).isEmpty()
        assertThat(store.newestPress(A, DidntSignKind.PROFILE_CHANGE)).isNull()

        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        assertThat(store.newestPress(A, DidntSignKind.PROFILE_CHANGE)).isEqualTo(20)
    }

    /** A change taken after the lock supersedes nothing there: no mark stands unsealed beside the set. */
    @Test
    fun aSupersedeAfterTheLockWritesNoMarkBesideTheLockedSet() = runTest {
        val w = world()
        w.forgetAccount(A)
        val store = w.rows()
        store.add(A, change("older", 10), DidntSignState.FAILED, null)
        assertThat(w.engine.lock(A)).isTrue()

        store.supersede(A, DidntSignKind.PROFILE_CHANGE, 20)

        assertThat(w.encrypted.names("didnt_sign:")).isEmpty()
        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        assertThat(store.names(A)).containsExactly("older")
        assertThat(store.newestPress(A, DidntSignKind.PROFILE_CHANGE)).isNull()
    }

    @Test
    fun theNewestPressIsForgottenWhereTheRowsAreThePurgeAndTheErase() = runTest {
        val w = world()
        val store = w.rows()
        store.supersede(B, DidntSignKind.PROFILE_CHANGE, 20)
        w.forgetAccount(A, backed = true)
        store.supersede(A, DidntSignKind.PROFILE_CHANGE, 20)
        w.identity.purgeCustodySet()
        assertThat(store.newestPress(A, DidntSignKind.PROFILE_CHANGE)).isNull()
        assertThat(store.newestPress(B, DidntSignKind.PROFILE_CHANGE)).isEqualTo(20)

        DeviceDataImpl(w.encrypted).eraseEverything()
        assertThat(store.newestPress(B, DidntSignKind.PROFILE_CHANGE)).isNull()
    }

    @Test
    fun signOutKeepThemLockedSealsTheRowsAndTheNextSignInPutsTheSameRowsBack() = runTest {
        val w = world()
        w.forgetAccount(A)
        val store = w.rows()
        store.add(A, row("reply", 10), DidntSignState.FAILED, null)
        store.add(A, row("edit", 20, DidntSignRetry.Staged(listOf("w9"), words)), DidntSignState.NO_WORD_BACK, null)
        val before = store.entries(A)

        // `Sign out, keep them locked` (SignOutConfirm.md:19): the explicit lock.
        assertThat(w.engine.lock(A)).isTrue()
        assertThat(w.encrypted.names("didnt_sign:")).isEmpty()
        assertThat(w.encrypted.names("locked:$A:")).contains("locked:$A:didnt_sign:$A")
        assertThat(store.entries(A)).isEmpty()

        // A restart while locked erases nothing (DeviceLock.recover).
        w.engine.recover()
        assertThat(w.encrypted.names("locked:$A:")).contains("locked:$A:didnt_sign:$A")

        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        assertThat(store.entries(A)).isEqualTo(before)
        assertThat(store.watch().first().map(DidntSignRow::name)).containsExactly("edit", "reply").inOrder()
    }

    /**
     * jakob 2026-12-15: a failure that answers after the account was locked
     * writes NO row, and no entry turns into one — nothing stands unsealed
     * beside the locked set, and the next sign-in finds the set as it was sealed.
     */
    @Test
    fun aFailureArrivingAfterTheLockWritesNoRowAndLeavesNothingUnsealed() = runTest {
        val w = world()
        w.forgetAccount(A)
        val store = w.rows()
        val closed = store.add(A, row("closed", 10), DidntSignState.IN_FLIGHT, "p")
        assertThat(w.engine.lock(A)).isTrue()

        store.add(A, row("late", 20), DidntSignState.FAILED, null)
        store.update(A, closed, state = DidntSignState.FAILED, settled = true)

        assertThat(w.encrypted.names("didnt_sign:")).isEmpty()
        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        val back = store.entries(A).single()
        assertThat(back.row.name).isEqualTo("closed")
        assertThat(back.row.state).isEqualTo(DidntSignState.IN_FLIGHT)
        // Unlocked, the rows are written as before.
        store.add(A, row("after", 30), DidntSignState.FAILED, null)
        store.update(A, closed, state = DidntSignState.FAILED, settled = true)
        assertThat(store.watch().first().map(DidntSignRow::name)).containsExactly("after", "closed").inOrder()
    }

    @Test
    fun whileTheLockIsPendingNothingIsWrittenAndNoEntryTurnsIntoARow() = runTest {
        val w = world()
        w.signIn(A)
        val store = w.rows()
        val closed = store.add(A, row("closed", 10), DidntSignState.IN_FLIGHT, "p")
        w.custody.setLockPending(A, true)
        // B's pending lock stops B's rows alone.
        w.custody.setLockPending(B, true)
        store.add(B, row("theirs", 10), DidntSignState.FAILED, null)

        store.add(A, row("late", 20), DidntSignState.FAILED, null)
        store.update(A, closed, state = DidntSignState.FAILED, settled = true)
        assertThat(store.entries(A).map { it.row.name to it.row.state })
            .containsExactly("closed" to DidntSignState.IN_FLIGHT)

        w.custody.setLockPending(A, false)
        store.add(A, row("after", 20), DidntSignState.FAILED, null)
        store.update(A, closed, state = DidntSignState.FAILED, settled = true)
        assertThat(store.entries(A).map { it.row.name to it.row.state }).containsExactly(
            "after" to DidntSignState.FAILED,
            "closed" to DidntSignState.FAILED,
        ).inOrder()
        assertThat(store.names(B)).isEmpty()
    }

    /**
     * SignOutConfirm.md:19 through the dialog's own path ([SignOut.signOutKeepingLocked]):
     * `didnt_sign:<account>` is among the sealed names, unreadable until this
     * account signs in here again, and the same rows stand from that sign-in.
     */
    @Test
    fun theKeepLockedSignOutSealsTheRowsUntilTheNextSignIn() = runTest {
        val w = world()
        w.forgetAccount(A)
        val store = w.rows()
        store.add(A, row("reply", 10), DidntSignState.FAILED, null)
        val before = store.entries(A)
        val signOut = SignOut(
            object : ThrowingSessionRepository() {
                override suspend fun revokeSession(id: String?): Outcome<Unit> = Outcome.Success(Unit)
            },
            w.identity,
            w.tokens,
            FakeDeviceData(),
            w.engine,
            FakeExploreDeviceStore(),
            ReportWords(),
            w.custody,
        )

        assertThat(signOut.signOutKeepingLocked()).isEqualTo(LockedSignOut.SignedOut)

        assertThat(w.encrypted.names("didnt_sign:")).isEmpty()
        assertThat(w.encrypted.names("locked:$A:")).contains("locked:$A:didnt_sign:$A")
        assertThat(store.entries(A)).isEmpty()
        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        assertThat(store.entries(A)).isEqualTo(before)
    }

    @Test
    fun aSessionEndedElsewhereSealsTheRowsAndNeverPurgesThem() = runTest {
        val w = world()
        w.forgetAccount(A, backed = true)
        val store = w.rows()
        store.add(A, row("reply", 10), DidntSignState.FAILED, null)
        // SignOutConfirm.md:37: "the rows on DidntSign stay on this device, sealed".
        assertThat(w.endLocal.end()).isEqualTo(LocalSessionEnd.LOCKED)
        assertThat(w.encrypted.names("didnt_sign:")).isEmpty()
        assertThat(w.encrypted.names("locked:$A:")).contains("locked:$A:didnt_sign:$A")
        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        assertThat(store.names(A)).containsExactly("reply")
    }

    @Test
    fun theExplicitSignOutsPurgeDropsTheRowsWithTheKeyAndNoOtherAccountsRows() = runTest {
        val w = world()
        val store = w.rows()
        store.add(B, row("theirs", 10), DidntSignState.FAILED, null)
        w.forgetAccount(A, backed = true)
        store.add(A, row("mine", 10), DidntSignState.FAILED, null)
        // SignOutClear.md:15, seam 650 point 5: a backed key's sign-out drops the rows with it.
        w.identity.purgeCustodySet()
        assertThat(store.entries(A)).isEmpty()
        assertThat(store.names(B)).containsExactly("theirs")
    }

    @Test
    fun aRememberedSignOutNeverTouchesTheRows() = runTest {
        val w = world()
        w.signIn(A)
        val store = w.rows()
        store.add(A, row("reply", 10), DidntSignState.FAILED, null)
        // A remembered sign-out ends the session alone (`SignOut`: no purge).
        w.tokens.clear()
        assertThat(store.watch().first()).isEmpty()
        w.tokens.save(AuthTokens("token-$A", "r-$A", A))
        assertThat(store.watch().first().map(DidntSignRow::name)).containsExactly("reply")
    }

    @Test
    fun eraseTakesTheRowsOfEveryAccount() = runTest {
        val w = world()
        val store = w.rows()
        store.add(A, row("mine", 10), DidntSignState.FAILED, null)
        store.add(B, row("theirs", 10), DidntSignState.FAILED, null)
        // EraseConfirm.md:21.
        DeviceDataImpl(w.encrypted).eraseEverything()
        assertThat(store.entries(A)).isEmpty()
        assertThat(store.entries(B)).isEmpty()
    }

    // ------------------------------------------------ the did-not-land cards
    //
    // ComposeExpired.md:23 (jakob 2026-12-17): a card stands under the account
    // whose act it was, sealed with the rows under Sign out, keep them locked,
    // back on the feed from that account's next sign-in, erased or cleared with
    // them, and never shown under another account. The cards ride the rows'
    // own value, so every clearing path below is the rows' path.

    private suspend fun DidntSignStoreImpl.cardNames() = watchCards().first().map { it.name }

    /** Mutation: cards held in memory again, or written beside the value, turn this red. */
    @Test
    fun cardsAreSealedAtRestAndSurviveARestart() = runTest {
        val w = world()
        w.signIn(A)
        w.rows().raiseCard(A, DidntSignKind.POST, "Salt maps of the coast road", at = 10)
        w.rows().raiseCard(A, DidntSignKind.COMMENT, "the reply to sol", at = 20)

        val raw = tmp.root.walk().filter { it.isFile }.joinToString { it.readBytes().decodeToString() }
        assertThat(raw).doesNotContain("Salt maps")
        assertThat(raw).doesNotContain("the reply to sol")

        // A fresh store over the same file: what a process death leaves.
        val again = w.rows().watchCards().first()
        assertThat(again.map { it.kind to it.name }).containsExactly(
            DidntSignKind.COMMENT to "the reply to sol",
            DidntSignKind.POST to "Salt maps of the coast road",
        ).inOrder()
        assertThat(again.map { it.id }.toSet()).hasSize(2)
    }

    /** Mutation: `putOrRemove` without `cards.isEmpty()`, or a Dismiss in memory alone, turns this red. */
    @Test
    fun aCardOutlivesTheLastRowAndADismissTakesItForGood() = runTest {
        val w = world()
        w.signIn(A)
        val store = w.rows()
        val id = store.add(A, row("reply", 10), DidntSignState.FAILED, null)
        store.raiseCard(A, DidntSignKind.OPINION, "a take on sol", at = 30)
        store.remove(A, listOf(DidntSignRemoval(id)))
        assertThat(w.encrypted.names("didnt_sign:")).containsExactly("didnt_sign:$A")
        assertThat(w.rows().cardNames()).containsExactly("a take on sol")

        w.rows().dismissCard(A, w.rows().watchCards().first().single().id)
        assertThat(w.rows().watchCards().first()).isEmpty()
        assertThat(w.encrypted.names("didnt_sign:")).isEmpty()
    }

    /** One post card and one profile change card per account (as today, Q1); every other family side by side. */
    @Test
    fun aPostAndAProfileChangeCardReplaceTheirKindsEarlierOneAndOthersStandSideBySide() = runTest {
        val w = world()
        w.signIn(A)
        val store = w.rows()
        store.raiseCard(A, DidntSignKind.POST, "first post", at = 10)
        store.raiseCard(A, DidntSignKind.POST, "second post", at = 20)
        store.raiseCard(A, DidntSignKind.PROFILE_CHANGE, "", at = 11)
        store.raiseCard(A, DidntSignKind.PROFILE_CHANGE, "", at = 21)
        store.raiseCard(A, DidntSignKind.EDIT, "one edit", at = 12)
        store.raiseCard(A, DidntSignKind.EDIT, "another edit", at = 22)
        // Newest first, a post's before another's of the same moment.
        store.raiseCard(A, DidntSignKind.VOUCH, "a vouch", at = 20)

        assertThat(store.watchCards().first().map { it.kind to it.at }).containsExactly(
            DidntSignKind.EDIT to 22L,
            DidntSignKind.PROFILE_CHANGE to 21L,
            DidntSignKind.POST to 20L,
            DidntSignKind.VOUCH to 20L,
            DidntSignKind.EDIT to 12L,
        ).inOrder()
    }

    /** Mutation: `expire` that does not check the revision, or splits removal and card into two edits. */
    @Test
    fun anExpiryTakesTheRowAndRaisesItsCardInOneEditAndARowChangedMeanwhileRaisesNone() = runTest {
        val w = world()
        w.signIn(A)
        val store = w.rows()
        val gone = store.add(A, row("expired reply", 10), DidntSignState.FAILED, null)
        val changed = store.add(A, row("retried reply", 11), DidntSignState.FAILED, null)
        val read = store.entries(A).associateBy { it.row.id }
        store.update(A, changed, state = DidntSignState.FAILED_AGAIN)

        val before = w.counter.edits
        val raised = store.expire(
            A,
            listOf(gone, changed).map { id ->
                val entry = read.getValue(id)
                DidntSignExpiry(DidntSignRemoval(id, entry.rev), entry.row.kind, entry.row.name)
            },
            at = 99,
        )
        assertThat(w.counter.edits - before).isEqualTo(1)
        assertThat(raised.map { it.name }).containsExactly("expired reply")
        assertThat(store.names(A)).containsExactly("retried reply")
        assertThat(store.cardNames()).containsExactly("expired reply")
    }

    /** SignOutConfirm.md:19. Mutation: cards stored under a name outside the custody set turn this red. */
    @Test
    fun signOutKeepThemLockedSealsTheCardsWithTheRowsAndTheNextSignInPutsThemBack() = runTest {
        val w = world()
        w.forgetAccount(A)
        val store = w.rows()
        store.add(A, row("reply", 10), DidntSignState.FAILED, null)
        store.raiseCard(A, DidntSignKind.PROFILE_CHANGE, "", at = 15)
        store.raiseCard(A, DidntSignKind.POST, "Salt maps of the coast road", at = 20)
        val before = store.watchCards().first()

        assertThat(w.engine.lock(A)).isTrue()
        assertThat(w.encrypted.names("didnt_sign:")).isEmpty()
        assertThat(w.encrypted.names("locked:$A:")).contains("locked:$A:didnt_sign:$A")
        assertThat(store.watchCards().first()).isEmpty()

        w.engine.recover()
        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        assertThat(w.rows().watchCards().first()).isEqualTo(before)
        assertThat(w.rows().names(A)).containsExactly("reply")
    }

    /**
     * jakob 2026-12-15, ComposeExpired.md:23. Mutation: the `sealedAway` guard
     * dropped from `raiseCard` or `expire` turns this red.
     */
    @Test
    fun aCardRaisedAfterTheLockOrWhileItIsPendingWritesNothingUnsealed() = runTest {
        val w = world()
        w.forgetAccount(A)
        val store = w.rows()
        val closed = store.add(A, row("closed", 10), DidntSignState.IN_FLIGHT, "p")
        assertThat(w.engine.lock(A)).isTrue()

        store.raiseCard(A, DidntSignKind.POST, "late post", at = 20)
        val late = DidntSignExpiry(DidntSignRemoval(closed), DidntSignKind.COMMENT, "closed")
        assertThat(store.expire(A, listOf(late), at = 21)).isEmpty()
        assertThat(w.encrypted.names("didnt_sign:")).isEmpty()

        // B's pending lock: its plaintext still stands, and nothing is raised for B, nor
        // does an expiry take B's row (the lock's edit will seal it as it is).
        w.signIn(B)
        val bRow = store.add(B, row("b reply", 10), DidntSignState.FAILED, null)
        w.custody.setLockPending(B, true)
        store.raiseCard(B, DidntSignKind.POST, "pending post", at = 22)
        val bExpiry = DidntSignExpiry(DidntSignRemoval(bRow), DidntSignKind.COMMENT, "b reply")
        assertThat(store.expire(B, listOf(bExpiry), at = 23)).isEmpty()
        assertThat(store.names(B)).containsExactly("b reply")
        assertThat(store.watchCards().first()).isEmpty()
        w.custody.setLockPending(B, false)

        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        // The sealed set comes back as it was sealed: the in-flight entry, and no card.
        assertThat(store.entries(A).single().row.name).isEqualTo("closed")
        assertThat(store.watchCards().first()).isEmpty()
    }

    /**
     * Condition 1 (seam): a Dismiss follows `remove`'s rule. Locked, nothing
     * matches the absent plaintext and nothing is written; the sealed card is
     * back at the next sign-in.
     */
    @Test
    fun aDismissWhileLockedWritesNothingAndTheSealedCardComesBack() = runTest {
        val w = world()
        w.forgetAccount(A)
        val store = w.rows()
        store.raiseCard(A, DidntSignKind.OPINION, "a take", at = 10)
        val card = store.watchCards().first().single()
        assertThat(w.engine.lock(A)).isTrue()

        store.dismissCard(A, card.id)
        assertThat(w.encrypted.names("didnt_sign:")).isEmpty()

        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        assertThat(store.watchCards().first()).containsExactly(card)
    }

    /**
     * SignOutConfirm.md:37, SignInExpired.md:9, DeleteAccount.md:37 (an immediate
     * deletion ends as a session ended elsewhere): sealed where it can be, otherwise
     * kept, never purged.
     */
    @Test
    fun aSessionEndedElsewhereSealsTheCardsOrKeepsThemAndNeverPurgesThem() = runTest {
        val w = world()
        w.forgetAccount(A, backed = true)
        val store = w.rows()
        store.raiseCard(A, DidntSignKind.POST, "sealed post", at = 10)
        assertThat(w.endLocal.end()).isEqualTo(LocalSessionEnd.LOCKED)
        assertThat(w.encrypted.names("didnt_sign:")).isEmpty()
        assertThat(w.encrypted.names("locked:$A:")).contains("locked:$A:didnt_sign:$A")
        assertThat(w.signInAgain(A, forget = true).ready).isTrue()
        assertThat(store.cardNames()).containsExactly("sealed post")

        // No lock held (PR-61's residual): kept in place, hidden while signed out.
        w.forgetAccount(B, backed = true, holdLock = false)
        store.raiseCard(B, DidntSignKind.POST, "kept post", at = 11)
        assertThat(w.endLocal.end()).isEqualTo(LocalSessionEnd.REFUSED)
        assertThat(w.encrypted.names("didnt_sign:")).contains("didnt_sign:$B")
        assertThat(store.watchCards().first()).isEmpty()
        w.signIn(B)
        assertThat(store.cardNames()).containsExactly("kept post")
    }

    /** SignOutClear.md:15, SignOutConfirm.md:23. Mutation: cards keyed outside `didnt_sign:<account>`. */
    @Test
    fun theExplicitSignOutsPurgeDropsTheCardsWithTheRowsAndNoOtherAccountsCards() = runTest {
        val w = world()
        val store = w.rows()
        store.raiseCard(B, DidntSignKind.POST, "theirs", at = 10)
        w.forgetAccount(A, backed = true)
        store.raiseCard(A, DidntSignKind.POST, "mine", at = 10)
        w.identity.purgeCustodySet()
        assertThat(store.cardNames()).isEmpty()
        w.signIn(B)
        assertThat(store.cardNames()).containsExactly("theirs")
    }

    /** Settings.md:187, SignOutConfirm.md:41. Mutation: a watch not gated by the tokens. */
    @Test
    fun aRememberedSignOutNeverTouchesTheCards() = runTest {
        val w = world()
        w.signIn(A)
        val store = w.rows()
        store.raiseCard(A, DidntSignKind.EDIT, "an edit", at = 10)
        w.tokens.clear()
        assertThat(store.watchCards().first()).isEmpty()
        w.tokens.save(AuthTokens("token-$A", "r-$A", A))
        assertThat(store.cardNames()).containsExactly("an edit")
    }

    /** EraseConfirm.md:21. */
    @Test
    fun eraseTakesTheCardsOfEveryAccount() = runTest {
        val w = world()
        val store = w.rows()
        store.raiseCard(A, DidntSignKind.POST, "mine", at = 10)
        store.raiseCard(B, DidntSignKind.PROFILE_CHANGE, "", at = 10)
        DeviceDataImpl(w.encrypted).eraseEverything()
        w.signIn(A)
        assertThat(store.watchCards().first()).isEmpty()
        w.signIn(B)
        assertThat(store.watchCards().first()).isEmpty()
    }

    /** ComposeExpired.md:23 "never shown under another account". Mutation: `watchCards` reading every account. */
    @Test
    fun aCardIsNeverShownUnderAnotherAccount() = runTest {
        val w = world()
        val store = w.rows()
        store.raiseCard(A, DidntSignKind.POST, "A's post", at = 10)
        w.signIn(B)
        assertThat(store.watchCards().first()).isEmpty()
        w.signIn(A)
        assertThat(store.cardNames()).containsExactly("A's post")
    }

    /** A newer profile change press supersedes rows, never a card. Mutation: `supersede` building a fresh `Stored`. */
    @Test
    fun aSupersedeKeepsTheCards() = runTest {
        val w = world()
        w.signIn(A)
        val store = w.rows()
        store.raiseCard(A, DidntSignKind.PROFILE_CHANGE, "", at = 10)
        store.supersede(A, DidntSignKind.PROFILE_CHANGE, at = 20)
        assertThat(store.watchCards().first().map { it.kind }).containsExactly(DidntSignKind.PROFILE_CHANGE)
    }

    /**
     * ComposeExpired.md:19: of one moment's cards the newest press stands first, and of
     * two posts expiring together only the newer one's card stands, whatever order the
     * caller hands the expiries in. Mutation: raising in the caller's order (no sort).
     */
    @Test
    fun cardsRaisedTogetherFollowTheRowsPressesInWhateverOrderTheyAreHanded() = runTest {
        val w = world()
        w.signIn(A)
        val store = w.rows()
        fun new(kind: DidntSignKind, name: String, pressedAt: Long) =
            NewDidntSignRow(kind, name, DidntSignMark.Comment, pressedAt, DidntSignRetry.Unstaged(words))
        store.add(A, new(DidntSignKind.POST, "older post", 10), DidntSignState.FAILED, null)
        store.add(A, new(DidntSignKind.COMMENT, "a reply", 15), DidntSignState.FAILED, null)
        store.add(A, new(DidntSignKind.POST, "newer post", 20), DidntSignState.FAILED, null)
        store.add(A, new(DidntSignKind.VOUCH, "a vouch", 5), DidntSignState.FAILED, null)
        // Handed scrambled, neither the rows' own order nor its reverse.
        val rows = store.entries(A)
        val expiries = listOf(rows[0], rows[2], rows[3], rows[1]).map {
            DidntSignExpiry(DidntSignRemoval(it.row.id, it.rev), it.row.kind, it.row.name)
        }

        store.expire(A, expiries, at = 99)

        assertThat(store.entries(A)).isEmpty()
        assertThat(store.cardNames()).containsExactly("newer post", "a reply", "a vouch").inOrder()
    }

    /**
     * docs/implementation/android.md "Degrade, never crash": a value that will
     * not decode reads as absent, stays where it is, and sets the storage-loss
     * mark, on every read of it.
     */
    @Test
    fun aDamagedValueReadsAsNothingStaysInPlaceAndMarksTheLossOnEveryRead() = runTest {
        val w = world()
        w.signIn(A)
        val store = w.rows()
        val health = StorageHealthImpl(w.counter)
        val reads = listOf<suspend () -> Any?>(
            { store.entries(A).ifEmpty { null } },
            { store.watch().first().ifEmpty { null } },
            { store.watchCards().first().ifEmpty { null } },
            { store.newestPress(A, DidntSignKind.PROFILE_CHANGE) },
        )
        val damaged = listOf("not json", "", "null", """{"rows":[{"id":"r1"}]}""", """[{"id":"r1"}]""")
        reads.forEachIndexed { i, read ->
            damaged.forEach { text ->
                // Padded, so each read meets a value of its own.
                val value = text + " ".repeat(i)
                w.encrypted.put(didntSignKey(A), value.encodeToByteArray())
                assertWithMessage("read $i of $text").that(read()).isNull()
                assertWithMessage("read $i of $text").that(health.storageLost.first()).isTrue()
                assertThat(w.encrypted.get(didntSignKey(A))?.decodeToString()).isEqualTo(value)
                health.acknowledge()
            }
        }
    }

    /** The notice is one-time (android.md, the same lines), though the value stays in place. */
    @Test
    fun anAcknowledgedLossIsNotToldAgain() = runTest {
        val w = world()
        w.signIn(A)
        val health = StorageHealthImpl(w.counter)
        w.encrypted.put(didntSignKey(A), "not json".encodeToByteArray())
        w.rows().entries(A)
        assertThat(health.storageLost.first()).isTrue()
        health.acknowledge()

        w.rows().entries(A)
        w.rows().watch().first()
        w.rows().watchCards().first()
        assertThat(health.storageLost.first()).isFalse()
    }

    /** Each write reads inside its own edit: what it replaces there is marked, though nothing read it before. */
    @Test
    fun aWriteOverADamagedValueMarksTheLossAndLands() = runTest {
        val writes = listOf<suspend (DidntSignStoreImpl) -> Unit>(
            { it.add(A, row("new", 1), DidntSignState.FAILED, null) },
            { it.raiseCard(A, DidntSignKind.POST, "a post", at = 10) },
            { it.supersede(A, DidntSignKind.PROFILE_CHANGE, at = 20) },
        )
        val w = world()
        val health = StorageHealthImpl(w.counter)
        writes.forEachIndexed { i, write ->
            w.encrypted.put(didntSignKey(A), "not json $i".encodeToByteArray())
            write(w.rows())
            assertWithMessage("write $i").that(health.storageLost.first()).isTrue()
            assertWithMessage("write $i").that(w.encrypted.get(didntSignKey(A))?.decodeToString()).startsWith("{")
            health.acknowledge()
        }
    }

    /** Nothing stored, a readable value, the older bare list, and a kind a newer build wrote are no loss of storage. */
    @Test
    fun anAbsentAReadableAndANewerBuildsValueMarkNoLoss() = runTest {
        val w = world()
        w.signIn(A)
        val store = w.rows()
        val health = StorageHealthImpl(w.counter)
        assertThat(store.entries(A)).isEmpty()
        store.add(A, row("mine", 1), DidntSignState.FAILED, null)
        assertThat(store.names(A)).containsExactly("mine")

        val later = """[{"id":"r1","kind":"LATER","name":"n","mark":{"kind":"comment"},"pressedAt":1,""" +
            """"order":1,"state":"FAILED","retry":{"kind":"none"},"rev":0}]"""
        w.encrypted.put(didntSignKey(A), later.encodeToByteArray())
        assertThat(store.entries(A)).isEmpty()
        assertThat(store.watch().first()).isEmpty()
        assertThat(health.storageLost.first()).isFalse()
    }
}
