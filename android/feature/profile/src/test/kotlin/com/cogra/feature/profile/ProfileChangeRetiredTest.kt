// What a closed change's row holds once this device retires its staged writes:
// what a fresh signing needs, and only for the account that pressed. A row never
// offers a fresh signing beside material the device still holds (DidntSign.md:33).

package com.cogra.feature.profile

import com.cogra.domain.AuthTokens
import com.cogra.domain.didntsign.DidntSignMark
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.didntsign.DidntSignStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.InMemoryDidntSignStore
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.ThrowingWriteRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class ProfileChangeRetiredTest {

    private val session = FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", TEST_PROFILE_ID) }
    private val memory = InMemoryDidntSignStore()

    /** Another account signs in while the store writes a retired row down. */
    private var switchesAsTheRowIsWritten = false
    private val store = object : DidntSignStore by memory {
        override suspend fun update(
            account: String,
            id: String,
            state: DidntSignState?,
            retry: DidntSignRetry?,
            settled: Boolean,
        ) {
            memory.update(account, id, state, retry, settled)
            if (switchesAsTheRowIsWritten && retry is DidntSignRetry.Unstaged) switchAccount()
        }
    }
    private val rows = DidntSignRows(store, ThrowingWriteRepository())
    private val seed = ProfileChangeSeed("Jakob", DidntSignMark.Person("jakob", null))
    private val asset = KeptAsset("m1", null, null)
    private val kept =
        ProfileChangeKept(pictureOnly = true, TEST_PROFILE_ID, sent = null, picture = null, asset = asset)

    private fun switchAccount() {
        session.tokens.value = AuthTokens("b", "r", "account-b")
    }

    /** One change closed with [staged] as its row's, then retired with [fresh] in their place, ending as [outcome]. */
    private fun TestScope.closedThenRetired(
        staged: List<String> = listOf("w1"),
        fresh: ProfileChangeKept = kept,
        outcome: ProfileChangeOutcome,
        beforehand: () -> Unit = {},
    ) {
        val changes = ProfileChanges(session, backgroundScope, rows)
        val closed = CompletableDeferred<Unit>()
        backgroundScope.launch {
            changes.sign({ seed }) { _, progress ->
                progress.staged(staged, kept)
                closed.await()
                progress.retired(fresh)
                outcome
            }
        }
        runCurrent()
        changes.close()
        runCurrent()
        beforehand()
        closed.complete(Unit)
        runCurrent()
    }

    private suspend fun retry(): DidntSignRetry = rows.rows(TEST_PROFILE_ID).single().retry

    @Test
    fun aRetirementUnderAnotherAccountLeavesTheRowAskingTheStagedWrites() = runTest {
        closedThenRetired(outcome = ProfileChangeOutcome.Foreign, beforehand = ::switchAccount)
        assertThat((retry() as DidntSignRetry.Staged).writeIds).containsExactly("w1")
    }

    @Test
    fun anAccountChangedAsTheRowIsWrittenPutsTheStagedWritesBack() = runTest {
        switchesAsTheRowIsWritten = true
        closedThenRetired(outcome = ProfileChangeOutcome.Foreign)
        assertThat((retry() as DidntSignRetry.Staged).writeIds).containsExactly("w1")
    }

    @Test
    fun aRetirementOfEveryStagedWriteLeavesAFreshSigning() = runTest {
        closedThenRetired(staged = listOf("w1", "w2"), outcome = ProfileChangeOutcome.Bug)
        assertThat(retry()).isInstanceOf(DidntSignRetry.Unstaged::class.java)
    }

    // Nothing left to sign from: the row says so rather than ask a write that is gone.
    @Test
    fun aRetirementWithNothingToSignFromLeavesNoRetry() = runTest {
        closedThenRetired(fresh = kept.copy(asset = null), outcome = ProfileChangeOutcome.Bug)
        assertThat(retry()).isEqualTo(DidntSignRetry.None)
    }

    // ProfileEditSeal.md:87: ran out, it is the feed's card, and never a row.
    @Test
    fun aRetiredChangeThatRanOutIsACardAndNoRow() = runTest {
        closedThenRetired(outcome = ProfileChangeOutcome.Expired)
        assertThat(memory.entries(TEST_PROFILE_ID)).isEmpty()
        assertThat(memory.cardsOf(TEST_PROFILE_ID)).hasSize(1)
    }
}
