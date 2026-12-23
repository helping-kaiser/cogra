// The dot and the marks still owed are one account's: they go with it, however
// its session ends, and no mark of it goes under another session.

package com.cogra.domain.notifications

import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.RecordingNotificationsRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException
import java.time.Instant

@OptIn(ExperimentalCoroutinesApi::class)
class NotificationBellSessionTest {

    private val session = FakeTokenStore()
    private val repository = RecordingNotificationsRepository()

    /** The app's one bell, [account] signed in, its dot lit and both marks owed. */
    private suspend fun TestScope.owedBy(account: String): NotificationBell {
        session.tokens.value = AuthTokens("a", "r", account)
        val bell = NotificationBell(repository, session, backgroundScope)
        runCurrent()
        fill(bell)
        return bell
    }

    private suspend fun fill(bell: NotificationBell) {
        repository.bellAnswers += Outcome.Success(true)
        repeat(2) { repository.seenAnswers += Outcome.Failed(IOException("down")) }
        repository.readAnswers += Outcome.Failed(IOException("down"))
        bell.freshRootLoad()
        bell.markSeen(THROUGH)
        bell.markRead("n1")
        assertThat(bell.lit.value).isTrue()
        assertThat(bell.owed()).isEqualTo(THROUGH to listOf("n1"))
    }

    private fun assertNothingLeft(bell: NotificationBell) {
        assertThat(bell.lit.value).isFalse()
        assertThat(bell.owed()).isEqualTo(null to emptyList<String>())
    }

    private fun assertAllKept(bell: NotificationBell) {
        assertThat(bell.lit.value).isTrue()
        assertThat(bell.owed()).isEqualTo(THROUGH to listOf("n1"))
    }

    @Test
    fun nothingIsLeftOnceTheSessionEnded() = runTest {
        val bell = owedBy("u1")

        session.clear()
        runCurrent()

        assertNothingLeft(bell)
    }

    @Test
    fun nothingIsLeftForTheNextAccount() = runTest {
        val bell = owedBy("u1")

        session.save(AuthTokens("a2", "r2", "u2"))
        runCurrent()

        assertNothingLeft(bell)
    }

    @Test
    fun theSameAccountStartsItsNextSessionEmpty() = runTest {
        val bell = owedBy("u1")

        session.clear()
        runCurrent()
        session.save(AuthTokens("a2", "r2", "u1"))
        runCurrent()

        assertNothingLeft(bell)
    }

    /** A refresh rotates the pair and keeps the account: the same session. */
    @Test
    fun aTokenRefreshKeepsTheDotAndTheMarks() = runTest {
        val bell = owedBy("u1")

        session.save(AuthTokens("a2", "r2", "u1"))
        runCurrent()

        assertAllKept(bell)
    }

    @Test
    fun signingInKeepsTheDotAndTheMarks() = runTest {
        val bell = NotificationBell(repository, session, backgroundScope)
        runCurrent()
        fill(bell)

        session.save(AuthTokens("a", "r", "u1"))
        runCurrent()

        assertAllKept(bell)
    }

    /** The account goes while its first read mark is on its way: the second never leaves. */
    @Test
    fun aMarkQueuedBehindASendIsNotSentForTheNextAccount() = runTest {
        val answer = CompletableDeferred<Outcome<Instant>>()
        val sent = mutableListOf<String>()
        val slow = object : NotificationsRepository by repository {
            override suspend fun markRead(id: String): Outcome<Instant> {
                sent += id
                return if (sent.size <= 3) Outcome.Failed(IOException("down")) else answer.await()
            }
        }
        session.tokens.value = AuthTokens("a", "r", "u1")
        val bell = NotificationBell(slow, session, backgroundScope)
        runCurrent()
        bell.markRead("n1")
        bell.markRead("n2")
        assertThat(bell.owed().second).containsExactly("n1", "n2").inOrder()
        val before = sent.toList()
        // The next checkpoint asks n1 again, which waits, with n2 behind it.
        backgroundScope.launch { bell.flush() }
        runCurrent()
        backgroundScope.launch { bell.markRead("n3") }
        runCurrent()

        session.save(AuthTokens("a2", "r2", "u2"))
        runCurrent()
        answer.complete(Outcome.Failed(IOException("down")))
        runCurrent()

        assertThat(sent).isEqualTo(before + "n1")
        assertNothingLeft(bell)
    }

    private companion object {
        val THROUGH: Instant = Instant.parse("2026-10-14T10:00:00Z")
    }
}
