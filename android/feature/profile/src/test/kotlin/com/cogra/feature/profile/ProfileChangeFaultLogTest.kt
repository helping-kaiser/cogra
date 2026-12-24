// A store that does not answer while a profile change signs is swallowed on
// purpose: the act goes on. The log keeps what was left undone, by the fault's
// class and never its words.

package com.cogra.feature.profile

import com.cogra.domain.AuthTokens
import com.cogra.domain.CograLog
import com.cogra.domain.Outcome
import com.cogra.domain.StagedWriteView
import com.cogra.domain.didntsign.DidntSignKind
import com.cogra.domain.didntsign.DidntSignMark
import com.cogra.domain.didntsign.DidntSignRetry
import com.cogra.domain.didntsign.DidntSignRow
import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.didntsign.DidntSignState
import com.cogra.domain.didntsign.FeederContent
import com.cogra.domain.profile.SignedProfile
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.FaultingDidntSignStore
import com.cogra.domain.testing.InMemoryDidntSignStore
import com.cogra.domain.testing.SECRET_FAULT_WORDS
import com.cogra.domain.testing.TEST_PROFILE_ID
import com.cogra.domain.testing.ThrowingWriteRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Before
import org.junit.Test
import java.io.IOException

@OptIn(ExperimentalCoroutinesApi::class)
class ProfileChangeFaultLogTest {

    private val session = FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", TEST_PROFILE_ID) }
    private val store = FaultingDidntSignStore(InMemoryDidntSignStore())
    private val writes = object : ThrowingWriteRepository() {
        override suspend fun stagedWrite(id: String): Outcome<StagedWriteView?> =
            throw IOException(SECRET_FAULT_WORDS)
    }
    private val rows = DidntSignRows(store, writes)
    private val seed = ProfileChangeSeed("name", DidntSignMark.Person("handle", null))
    private val kept = ProfileChangeKept(false, TEST_PROFILE_ID, null, null, null)
    private val lines = mutableListOf<String>()

    @Before
    fun listen() {
        CograLog.install { _, message, cause -> lines += message + (cause?.toString() ?: "") }
    }

    @After
    fun tearDown() = CograLog.uninstall()

    private fun TestScope.changes() = ProfileChanges(session, backgroundScope, rows)

    /** One change closed while it signs, its act answering [outcome] once [beforeTheAnswer] ran. */
    private fun TestScope.closedChange(
        outcome: ProfileChangeOutcome,
        staged: List<String> = emptyList(),
        beforeTheAnswer: () -> Unit = {},
    ) {
        val changes = changes()
        val answer = CompletableDeferred<Unit>()
        backgroundScope.launch {
            changes.sign({ seed }) { _, progress ->
                if (staged.isNotEmpty()) progress.staged(staged, kept)
                answer.await()
                outcome
            }
        }
        testScheduler.runCurrent()
        changes.close()
        testScheduler.runCurrent()
        beforeTheAnswer()
        answer.complete(Unit)
        testScheduler.runCurrent()
    }

    @Test
    fun aNewerPressThatCannotBeReadSupersedesNothingAndIsWrittenDown() = runTest {
        assertThat(changes().superseded(TEST_PROFILE_ID, pressedAt = 1)).isFalse()
        assertThat(lines).containsExactly("a newer change's press was not read: IOException")
    }

    @Test
    fun anExpiryOnTheOpenSealThatRaisesNoCardIsWrittenDown() = runTest {
        val changes = changes()
        backgroundScope.launch { changes.sign({ seed }) { _, _ -> ProfileChangeOutcome.Expired } }
        testScheduler.runCurrent()
        assertThat(lines).containsExactly(
            "the older changes' rows stay: IOException",
            "an expired change raised no card: IOException",
        )
    }

    @Test
    fun aClosedChangeThatCannotBeWrittenDownIsWrittenToTheLog() = runTest {
        closedChange(ProfileChangeOutcome.NotThrough)
        assertThat(lines).containsExactly(
            "the older changes' rows stay: IOException",
            "a closed change was not written down: IOException",
        )
    }

    @Test
    fun aClosedChangeWhoseEntryCannotBeSettledIsWrittenDown() = runTest {
        val fault = store.broken
        store.broken = null
        closedChange(ProfileChangeOutcome.Expired) { store.broken = fault }
        assertThat(lines).containsExactly("a closed change's entry was not settled: IOException")
    }

    @Test
    fun aClosedChangeWhoseWritesCannotBeAskedAfterIsWrittenDown() = runTest {
        store.broken = null
        closedChange(ProfileChangeOutcome.Offline, staged = listOf("w1"))
        assertThat(lines).containsExactly("a closed change's writes were not asked after: IOException")
    }

    @Test
    fun aLandingThatCannotTakeTheOlderRowsAlongIsWrittenDown() = runTest {
        val row = DidntSignRow(
            id = "row-1",
            kind = DidntSignKind.PROFILE_CHANGE,
            name = "name",
            mark = DidntSignMark.Person("handle", null),
            pressedAt = 1,
            state = DidntSignState.FAILED,
            retry = DidntSignRetry.None,
        )
        ProfileChangeKindHooks(SignedProfile(session, backgroundScope), rows).landed(row, TEST_PROFILE_ID)
        assertThat(lines).containsExactly("the older changes' rows stay beside a landed one: IOException")
    }

    @Test
    fun aKeptChangeThisBuildCannotReadIsWrittenDown() {
        val cutShort = FeederContent(PROFILE_CHANGE_FEEDER, PROFILE_CHANGE_KEPT_VERSION, byteArrayOf(0))
        assertThat(ProfileChangeKept.of(cutShort)).isNull()
        assertThat(lines).containsExactly("a kept change could not be decoded: EOFException")
    }
}
