// `Terms accepted.` waiting to be said is the accepting account's: it goes with
// that account, however its session ends.

package com.cogra.domain.legal

import com.cogra.domain.AuthTokens
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ScriptedLegalDocumentRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Test

@OptIn(ExperimentalCoroutinesApi::class)
class TermsAcceptanceSessionTest {

    private val session = FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", "u1") }

    /** "u1" accepted a version, left the page, and nothing has said so yet. */
    private fun TestScope.unsaidOfTheFirstAccount(): TermsAcceptance =
        TermsAcceptance(ScriptedLegalDocumentRepository(), session, backgroundScope).also {
            runCurrent()
            it.leave(it.press(2))
            runCurrent()
            assertThat(it.unsaid.value).isTrue()
        }

    @Test
    fun aGuestIsNotToldOnceTheSessionEnded() = runTest {
        val acceptance = unsaidOfTheFirstAccount()

        session.clear()
        runCurrent()

        assertThat(acceptance.unsaid.value).isFalse()
    }

    @Test
    fun theNextAccountIsNotTold() = runTest {
        val acceptance = unsaidOfTheFirstAccount()

        session.save(AuthTokens("a2", "r2", "u2"))
        runCurrent()

        assertThat(acceptance.unsaid.value).isFalse()
    }

    /** A refresh rotates the pair and keeps the account: the same session. */
    @Test
    fun aTokenRefreshKeepsTheWord() = runTest {
        val acceptance = unsaidOfTheFirstAccount()

        session.save(AuthTokens("a2", "r2", "u1"))
        runCurrent()

        assertThat(acceptance.unsaid.value).isTrue()
    }

    @Test
    fun anAcceptedVersionIsKnownToEveryPageOfThatAccountAlone() = runTest {
        val acceptance = TermsAcceptance(ScriptedLegalDocumentRepository(), session, backgroundScope)
        runCurrent()
        assertThat(acceptance.accepted.value).isNull()
        acceptance.press(2)
        runCurrent()
        assertThat(acceptance.accepted.value).isEqualTo(2)
        session.save(AuthTokens("a2", "r2", "u2"))
        runCurrent()
        assertThat(acceptance.accepted.value).isNull()
    }
}
