// The `Didn't sign` rows at rest (DidntSign.md:5, :61; SignOutConfirm.md:19,
// :23, :37, :41; SignOutClear.md:15; EraseConfirm.md:21): per account, sealed,
// newest first, surviving a restart — and kept in the draft's custody tier:
// sealed by the device lock and back after the next sign-in, cleared by the
// explicit sign-out's purge and by the erase, never touched by a remembered
// sign-out.

package com.cogra.network.store

import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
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
}
