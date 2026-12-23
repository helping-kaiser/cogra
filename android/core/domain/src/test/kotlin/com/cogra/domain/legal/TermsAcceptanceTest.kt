package com.cogra.domain.legal

import com.cogra.domain.AuthTokens
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ScriptedLegalDocumentRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException

/** Who says `Terms accepted.` once a page was left with its press on the way (TermsAccept.md). */
@OptIn(ExperimentalCoroutinesApi::class)
class TermsAcceptanceTest {

    private val session = FakeTokenStore().apply { tokens.value = AuthTokens("a", "r", "u1") }
    private val held = CompletableDeferred<Outcome<Unit>>()
    private val documents = ScriptedLegalDocumentRepository().apply { acceptance = { held.await() } }

    private fun TestScope.acceptance() = TermsAcceptance(documents, session, backgroundScope)

    @Test
    fun aPressNamesItsVersionAndHandsItsAnswerToThePage() = runTest {
        val acceptance = acceptance()
        val press = acceptance.press(2)
        held.complete(Outcome.Success(Unit))
        assertThat(press.answer()).isEqualTo(Outcome.Success(Unit))
        assertThat(documents.accepted).containsExactly(2)
        // The page is open: saying it is the page's.
        assertThat(acceptance.unsaid.value).isFalse()
    }

    @Test
    fun anAcceptanceWhosePageWasLeftIsSaidOnce() = runTest {
        val acceptance = acceptance()
        acceptance.leave(acceptance.press(2))
        runCurrent()
        assertThat(acceptance.unsaid.value).isFalse()
        held.complete(Outcome.Success(Unit))
        runCurrent()
        assertThat(acceptance.unsaid.value).isTrue()
        acceptance.said()
        assertThat(acceptance.unsaid.value).isFalse()
    }

    @Test
    fun aPageLeftAfterItsAnswerStillHasItSaid() = runTest {
        val acceptance = acceptance()
        val press = acceptance.press(2)
        held.complete(Outcome.Success(Unit))
        press.answer()
        acceptance.leave(press)
        runCurrent()
        assertThat(acceptance.unsaid.value).isTrue()
    }

    @Test
    fun aPressThatDidNotGoThroughFollowsNobody() = runTest {
        val refusal = Outcome.Refused(listOf(UserError(ErrorCode.BAD_INPUT, "a newer one", listOf("version"))))
        for (answer in listOf(refusal, Outcome.Failed(IOException("offline")))) {
            documents.acceptance = { answer }
            val acceptance = acceptance()
            acceptance.leave(acceptance.press(2))
            runCurrent()
            assertThat(acceptance.unsaid.value).isFalse()
        }
    }

    @Test
    fun anotherAccountIsNeverToldOfIt() = runTest {
        for (now in listOf(null, AuthTokens("a2", "r2", "u2"))) {
            val answer = CompletableDeferred<Outcome<Unit>>()
            documents.acceptance = { answer.await() }
            session.tokens.value = AuthTokens("a", "r", "u1")
            val acceptance = acceptance()
            acceptance.leave(acceptance.press(2))
            runCurrent()
            session.tokens.value = now
            answer.complete(Outcome.Success(Unit))
            runCurrent()
            assertThat(acceptance.unsaid.value).isFalse()
        }
    }
}
