// The deletion standing is one account's: another account in its place never
// meets it. A session that only ended leaves it to the shell, which reads the
// deadline to say why the session ended (FeedDeleting.md:23).

package com.cogra.domain.deletion

import com.cogra.domain.AccountDeletionPath
import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ScriptedAccountDeletionRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.test.TestScope
import kotlinx.coroutines.test.runCurrent
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.time.Instant

@OptIn(ExperimentalCoroutinesApi::class)
class AccountDeletionSessionTest {

    private val session = FakeTokenStore()
    private val grace = AccountDeletion(Instant.parse("2026-10-20T12:00:00Z"), includesContent = false)
    private val repository = ScriptedAccountDeletionRepository().apply {
        standing = Outcome.Success(DeletionStanding(AccountDeletionPath.BY_LINK, grace))
    }

    /** The app's one store, "u1" signed in and its confirmed deletion read. */
    private suspend fun TestScope.standingOfTheFirstAccount(): AccountDeletionState {
        session.tokens.value = AuthTokens("a", "r", "u1")
        val state = AccountDeletionState(repository, session, backgroundScope)
        runCurrent()
        state.refresh()
        return state
    }

    @Test
    fun anotherAccountInItsPlaceTakesTheStandingAway() = runTest {
        val state = standingOfTheFirstAccount()

        session.save(AuthTokens("a2", "r2", "u2"))
        runCurrent()

        assertThat(state.standing.value).isNull()
        assertThat(state.accountDeleted.value).isFalse()
    }

    @Test
    fun aSessionEndedPastTheDeadlineIsStillReadAsTheDeletion() = runTest {
        val state = standingOfTheFirstAccount()

        session.clear()
        runCurrent()
        state.onSessionEnded(grace.scheduledFor)

        assertThat(state.accountDeleted.value).isTrue()
    }

    @Test
    fun theNextAccountAfterAnEndedSessionMeetsNoStanding() = runTest {
        val state = standingOfTheFirstAccount()

        session.clear()
        runCurrent()
        session.save(AuthTokens("a2", "r2", "u2"))
        runCurrent()

        assertThat(state.standing.value).isNull()
    }

    /** A refresh rotates the pair and keeps the account: the same session. */
    @Test
    fun aTokenRefreshKeepsTheStanding() = runTest {
        val state = standingOfTheFirstAccount()

        session.save(AuthTokens("a2", "r2", "u1"))
        runCurrent()

        assertThat(state.standing.value?.deletion).isEqualTo(grace)
    }
}
