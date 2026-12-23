// A held post says what its reader did with it (ReaderPostMenu.md:7), so it goes
// with the account that read it, however that account's session ends.

package com.cogra.domain.content

import com.cogra.domain.AuthTokens
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.testPost
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class SeenPostsSessionTest {

    private val session = FakeTokenStore()

    /** The app's one store, [account] signed in and "p1" held from its read. */
    private fun TestScope.filledBy(account: String): SeenPosts {
        session.tokens.value = AuthTokens("a", "r", account)
        return SeenPosts(session, backgroundScope).also {
            runCurrent()
            it.saw(testPost("p1"))
        }
    }

    @Test
    fun aGuestFindsNothingOnceTheSessionEnded() = runTest {
        val store = filledBy("u1")

        session.clear()
        runCurrent()

        assertThat(store.lastSeen("p1")).isNull()
    }

    @Test
    fun theNextAccountFindsNothing() = runTest {
        val store = filledBy("u1")

        session.save(AuthTokens("a2", "r2", "u2"))
        runCurrent()

        assertThat(store.lastSeen("p1")).isNull()
    }

    @Test
    fun theSameAccountStartsItsNextSessionEmpty() = runTest {
        val store = filledBy("u1")

        session.clear()
        runCurrent()
        session.save(AuthTokens("a2", "r2", "u1"))
        runCurrent()

        assertThat(store.lastSeen("p1")).isNull()
    }

    /** A refresh rotates the pair and keeps the account: the same session. */
    @Test
    fun aTokenRefreshKeepsWhatIsHeld() = runTest {
        val store = filledBy("u1")

        session.save(AuthTokens("a2", "r2", "u1"))
        runCurrent()

        assertThat(store.lastSeen("p1")).isNotNull()
    }

    @Test
    fun signingInKeepsWhatIsHeld() = runTest {
        val store = SeenPosts(session, backgroundScope)
        runCurrent()
        store.saw(testPost("p1"))

        session.save(AuthTokens("a", "r", "u1"))
        runCurrent()

        assertThat(store.lastSeen("p1")).isNotNull()
    }
}
