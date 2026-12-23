// A reveal lasts "for the rest of the session" (ShowSensitiveConfirm.md:13):
// it goes with the account that made it, however that account's session ends.

package com.cogra.domain.content

import com.cogra.domain.AuthTokens
import com.cogra.domain.FieldStatus
import com.cogra.domain.testing.FakeTokenStore
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class SensitiveRevealsSessionTest {

    private val session = FakeTokenStore()

    private val sensitive = SensitiveMark(
        content = FieldStatus.SENSITIVE,
        description = FieldStatus.NORMAL,
        attachments = FieldStatus.NORMAL,
    )

    /** The app's one holder, [account] signed in and "post-1" unveiled by it. */
    private fun TestScope.revealedBy(account: String): SensitiveReveals {
        session.tokens.value = AuthTokens("a", "r", account)
        return SensitiveReveals(session, backgroundScope).also {
            runCurrent()
            it.reveal("post-1", sensitive)
        }
    }

    private fun SensitiveReveals.shown() = revealed.value.isRevealed("post-1", sensitive)

    @Test
    fun aGuestMeetsTheVeilOnceTheSessionEnded() = runTest {
        val reveals = revealedBy("u1")

        session.clear()
        runCurrent()

        assertThat(reveals.shown()).isFalse()
    }

    @Test
    fun theNextAccountMeetsTheVeil() = runTest {
        val reveals = revealedBy("u1")

        session.save(AuthTokens("a2", "r2", "u2"))
        runCurrent()

        assertThat(reveals.shown()).isFalse()
    }

    @Test
    fun theSameAccountMeetsTheVeilInItsNextSession() = runTest {
        val reveals = revealedBy("u1")

        session.clear()
        runCurrent()
        session.save(AuthTokens("a2", "r2", "u1"))
        runCurrent()

        assertThat(reveals.shown()).isFalse()
    }

    /** A refresh rotates the pair and keeps the account: the same session. */
    @Test
    fun aTokenRefreshKeepsTheReveal() = runTest {
        val reveals = revealedBy("u1")

        session.save(AuthTokens("a2", "r2", "u1"))
        runCurrent()

        assertThat(reveals.shown()).isTrue()
    }

    /** The holder's first look at the store may come after the reader's first reveal. */
    @Test
    fun aRevealMadeBeforeTheStoreAnsweredStands() = runTest {
        val reveals = SensitiveReveals(session, backgroundScope)
        runCurrent()
        session.save(AuthTokens("a", "r", "u1"))
        reveals.reveal("post-1", sensitive)
        runCurrent()

        assertThat(reveals.shown()).isTrue()
    }
}
