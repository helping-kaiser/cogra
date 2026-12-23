// What an applicant's immediate deletion removes from this phone and what it
// leaves (DeleteAccount.md:33, :37), over the REAL stores in
// `LockCustodyWorld`. Everything is read back as the store names it, sealed or
// in the clear, never through a store that could hide what a signed-out
// account still has. The steps' own failures are `DeleteApplicantAccountTest`'s
// in core:domain.

package com.cogra.network.store

import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.deletion.AccountDeletionRepository
import com.cogra.domain.deletion.AccountDeletionState
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignMark
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.didntsign.NewDidntSignRow
import com.cogra.domain.history.StoredSeenRecord
import com.cogra.domain.identity.DeleteApplicantAccount
import com.cogra.domain.stance.KeptFamily
import com.cogra.domain.stance.StanceKind
import com.cogra.domain.stance.StancePair
import com.cogra.domain.stance.StanceTarget
import com.cogra.domain.testing.ScriptedAccountDeletionRepository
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
import java.io.IOException

class DeleteApplicantAccountCustodyTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    private val scripted = ScriptedAccountDeletionRepository()

    /** Runs while the request is out: after the server acted, before the answer is read. */
    private var meanwhile: suspend () -> Unit = {}
    private val deletions = object : AccountDeletionRepository by scripted {
        override suspend fun deleteApplicantAccount(): Outcome<Unit> {
            meanwhile()
            return scripted.deleteApplicantAccount()
        }
    }
    private val standing = AccountDeletionState(deletions)

    @After
    fun tearDown() {
        scope.cancel()
    }

    private fun world() = LockCustodyWorld(scope, tmp.newFolder())

    private suspend fun LockCustodyWorld.delete() =
        DeleteApplicantAccount(deletions, standing, custody, tokens, endLocal, scope).delete()

    private fun LockCustodyWorld.rows() = DidntSignStoreImpl(encrypted, tokens)

    private suspend fun LockCustodyWorld.addRow(account: String) {
        val row = NewDidntSignRow(DidntSignKind.COMMENT, "row", DidntSignMark.Comment, 1, DidntSignRetry.None)
        rows().add(account, row, DidntSignState.FAILED, null)
    }

    /** A signed-in don't-remember account holding every thing the phone keeps for one. */
    private suspend fun LockCustodyWorld.fill(account: String, held: Boolean = true, backed: Boolean = false) {
        forgetAccount(account, backed = backed, holdLock = held)
        identity.saveCarriedExpectation("c1", byteArrayOf(7))
        KeptPickStoreImpl(encrypted, tokens)
            .keep(StanceTarget.Node("post-1"), StancePair(0.3, 0.2), KeptFamily.OPINION, StanceKind.POST)
        addRow(account)
        rows().raiseCard(account, DidntSignKind.COMMENT, "card", 2)
        SeenRecordStoreImpl(encrypted).save(account, StoredSeenRecord(setOf("n1"), null))
    }

    /** Every name the store holds for [account], sealed or in the clear, with its value. */
    private suspend fun LockCustodyWorld.atRest(account: String): Map<String, List<Byte>> =
        encrypted.names("").filter { account in it }.associateWith { encrypted.get(it)!!.toList() }

    /** [plant] puts one thing down under [name]; a deletion takes it, whatever the lock and the backup. */
    private suspend fun removes(name: String, plant: suspend LockCustodyWorld.() -> Unit) {
        for (held in listOf(true, false)) {
            for (backed in listOf(true, false)) {
                val case = assertWithMessage("held=$held backed=$backed")
                val w = world()
                w.forgetAccount(A, backed = backed, holdLock = held)
                w.plant()
                case.that(w.atRest(A).keys).contains(name)

                case.that(w.delete()).isEqualTo(Outcome.Success(Unit))

                // Neither in the clear nor as the locked record of the same name.
                case.that(w.atRest(A).keys.filter { it.endsWith(name) }).isEmpty()
                case.that(w.tokens.current()).isNull()
                case.that(standing.accountDeleted.value).isTrue()
            }
        }
    }

    // ------------------------------------------------ the switch on (:37)

    @Test
    fun `the copy of the key goes, backed or not`() = runTest { removes("acct:$A:actor_seed") {} }

    @Test
    fun `the parked backup of the key goes with it`() = runTest { removes("acct:$A:pending_backup_blob") {} }

    @Test
    fun `the draft goes`() = runTest { removes("compose_draft:$A") {} }

    @Test
    fun `the drafts sealed copy goes`() = runTest { removes("compose_sealed:$A:write-1") {} }

    @Test
    fun `the picks kept pending go`() = runTest {
        removes("kept_picks:$A") {
            KeptPickStoreImpl(encrypted, tokens)
                .keep(StanceTarget.Node("post-1"), StancePair(0.3, 0.2), KeptFamily.OPINION, StanceKind.POST)
        }
    }

    @Test
    fun `the rows on DidntSign go`() = runTest { removes("didnt_sign:$A") { addRow(A) } }

    @Test
    fun `the did-not-land cards go`() = runTest {
        removes("didnt_sign:$A") {
            rows().raiseCard(A, DidntSignKind.COMMENT, "card", 2)
            assertThat(rows().watchCards().first()).hasSize(1)
        }
    }

    @Test
    fun `nothing of the account stays under any name, as after its own sign-out`() = runTest {
        val signedOut = world()
        signedOut.fill(A)
        signedOut.identity.purgeCustodySet()
        signedOut.tokens.clear()

        for (held in listOf(true, false)) {
            val w = world()
            w.fill(A, held = held)
            w.delete()
            assertThat(w.atRest(A)).isEmpty()
            assertThat(w.atRest(A)).isEqualTo(signedOut.atRest(A))
        }
    }

    @Test
    fun `the removal is one edit, the sealed set and the clear one together`() = runTest {
        val w = world()
        w.fill(A)
        w.engine.lock(A)
        w.addRow(B)
        w.counter.edits = 0
        w.custody.purgeIfForgets(A)
        assertThat(w.counter.edits).isEqualTo(1)
        assertThat(w.atRest(A)).isEmpty()
        assertThat(w.atRest(B)).isNotEmpty()
    }

    /** Another request that met the ended session may be halfway through its own lock (`lockHeld`). */
    @Test
    fun `a lock still on its way finds nothing to seal after the removal`() = runTest {
        val w = world()
        w.fill(A)
        w.custody.setLockPending(A, true)
        w.tokens.clear()
        w.custody.purgeIfForgets(A)
        assertThat(w.custody.lock(A)).isFalse()
        w.custody.setLockPending(A, false)
        assertThat(w.atRest(A)).isEmpty()
    }

    // ----------------------------------------------- the switch off (:37)

    @Test
    fun `a device that remembers the account keeps everything as it was`() = runTest {
        for (held in listOf(true, false)) {
            val w = world()
            w.fill(A, held = held)
            w.identity.setForgetOnSignOut(false)
            val before = w.atRest(A)
            assertThat(w.delete()).isEqualTo(Outcome.Success(Unit))
            assertThat(w.atRest(A)).isEqualTo(before)
            assertThat(w.tokens.current()).isNull()
            assertThat(standing.accountDeleted.value).isTrue()
        }
    }

    @Test
    fun `a switch turned off while the request was out keeps everything`() = runTest {
        val w = world()
        w.fill(A)
        meanwhile = { w.identity.setForgetOnSignOut(false) }
        val before = w.atRest(A) - "acct:$A:forget_on_sign_out"
        w.delete()
        assertThat(w.atRest(A)).isEqualTo(before)
    }

    @Test
    fun `the store itself removes nothing of an account it remembers`() = runTest {
        val w = world()
        w.fill(A)
        w.identity.setForgetOnSignOut(false)
        val before = w.atRest(A)
        w.custody.purgeIfForgets(A)
        assertThat(w.atRest(A)).isEqualTo(before)
    }

    // ------------------------------------------------- the other accounts

    @Test
    fun `another account in another slot keeps everything, whatever either switch says`() = runTest {
        for (otherLocked in listOf(true, false)) {
            for (forgets in listOf(true, false)) {
                val w = world()
                w.fill(B)
                if (otherLocked) w.engine.lock(B)
                w.fill(A)
                w.identity.setForgetOnSignOut(forgets)
                val before = w.atRest(B)
                w.delete()
                assertWithMessage("otherLocked=$otherLocked forgets=$forgets").that(w.atRest(B)).isEqualTo(before)
            }
        }
    }

    @Test
    fun `an account signed in by the time the answer arrives loses neither its things nor its session`() = runTest {
        val w = world()
        w.fill(B)
        w.fill(A)
        val beforeA = w.atRest(A)
        val beforeB = w.atRest(B)
        meanwhile = { w.signIn(B) }
        w.delete()
        assertThat(w.atRest(B)).isEqualTo(beforeB)
        assertThat(w.atRest(A)).isEqualTo(beforeA)
        assertThat(w.tokens.current()?.accountId).isEqualTo(B)
        // B's next sign-out must not land under `Your account is deleted.`
        assertThat(standing.accountDeleted.value).isFalse()
    }

    @Test
    fun `a session another request found ended first still leaves nothing of the account`() = runTest {
        val w = world()
        w.fill(B)
        w.fill(A)
        val beforeB = w.atRest(B)
        meanwhile = { w.endLocal.end() }
        w.delete()
        assertThat(w.atRest(A)).isEmpty()
        assertThat(w.atRest(B)).isEqualTo(beforeB)
        assertThat(standing.accountDeleted.value).isFalse()
    }

    // --------------------------------------------- no deletion, no removal

    @Test
    fun `a refused or unanswered deletion removes nothing and ends nothing`() = runTest {
        val answers = listOf(
            Outcome.Refused(listOf(UserError(ErrorCode.INTERNAL, "no"))),
            Outcome.Failed(IOException("offline")),
        )
        for (answer in answers) {
            val w = world()
            w.fill(A)
            val before = w.atRest(A)
            scripted.deleteApplicant = answer
            assertThat(w.delete()).isEqualTo(answer)
            assertThat(w.atRest(A)).isEqualTo(before)
            assertThat(w.tokens.current()?.accountId).isEqualTo(A)
            assertThat(standing.accountDeleted.value).isFalse()
        }
    }
}
