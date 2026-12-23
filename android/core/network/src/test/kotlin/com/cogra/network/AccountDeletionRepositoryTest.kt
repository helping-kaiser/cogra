// The account deletion's calls against a MockWebServer through the real
// generated client: the standing read (path + grace), the request's
// lawful null, the confirm's opt-in-only sweep, the idempotent cancel and
// the applicant's immediate delete.

package com.cogra.network

import com.cogra.domain.AccountDeletionPath
import com.cogra.domain.AuthTokens
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.deletion.AccountDeletion
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.network.repo.AccountDeletionRepositoryImpl
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import org.junit.Rule
import org.junit.Test
import java.time.Instant

class AccountDeletionRepositoryTest {

    private val tokenStore = FakeTokenStore()

    @get:Rule
    val api = GraphQlServerRule(tokenStore)

    private fun repo() = AccountDeletionRepositoryImpl(api.client, api.guard())

    private val grace = """{"__typename":"AccountDeletion","scheduledFor":"2026-10-20T12:00:00+00:00",
        "includesContent":false}"""

    @Test
    fun theStandingReadsThePathAndTheGrace() = runTest {
        tokenStore.save(AuthTokens("a", "r", "u1"))
        api.enqueue(
            """{"data":{"me":{"__typename":"User","id":"u1","accountDeletion":$grace,"deletionPath":"BY_LINK"}}}""",
        )
        val standing = checkNotNull((repo().standing() as Outcome.Success).value)
        assertThat(standing.path).isEqualTo(AccountDeletionPath.BY_LINK)
        assertThat(standing.deletion)
            .isEqualTo(AccountDeletion(Instant.parse("2026-10-20T12:00:00Z"), includesContent = false))
    }

    @Test
    fun aPathThisBuildCannotNameReadsUnknown() = runTest {
        tokenStore.save(AuthTokens("a", "r", "u1"))
        api.enqueue("""{"data":{"me":{"__typename":"User","id":"u1","accountDeletion":null,"deletionPath":"LATER"}}}""")
        val standing = checkNotNull((repo().standing() as Outcome.Success).value)
        assertThat(standing.path).isEqualTo(AccountDeletionPath.UNKNOWN)
        assertThat(standing.deletion).isNull()
    }

    @Test
    fun noViewerIsUnauthenticated() = runTest {
        api.enqueue("""{"data":{"me":null}}""")
        val refused = repo().standing() as Outcome.Refused
        assertThat(refused.errors.single().code).isEqualTo(ErrorCode.UNAUTHENTICATED)
    }

    @Test
    fun aRequestAnswersNullAndCarriesItsChoice() = runTest {
        tokenStore.save(AuthTokens("a", "r", "u1"))
        api.enqueue(
            """{"data":{"requestAccountDeletion":{"__typename":"AccountDeletionPayload",
               "accountDeletion":null,"userErrors":[]}}}""",
        )
        assertThat(repo().request(includeContent = true)).isEqualTo(Outcome.Success(null))
        assertThat(api.server.takeRequest().body.readUtf8()).contains("\"input\":{\"includeContent\":true}")
    }

    @Test
    fun aSpentDeletionMailRateLimitIsRateLimited() = runTest {
        tokenStore.save(AuthTokens("a", "r", "u1"))
        api.enqueue("""{"data":null,"errors":[{"message":"slow down","extensions":{"code":"RATE_LIMITED"}}]}""")
        val refused = repo().request(includeContent = false) as Outcome.Refused
        assertThat(refused.errors.single().code).isEqualTo(ErrorCode.RATE_LIMITED)
    }

    @Test
    fun theConfirmLeavesAnUntickedSweepAbsentAndSendsATickedOne() = runTest {
        api.enqueue(
            """{"data":{"confirmAccountDeletion":{"__typename":"AccountDeletionPayload",
               "accountDeletion":$grace,"userErrors":[]}}}""",
        )
        val confirmed = (repo().confirm("t", includeContent = false) as Outcome.Success).value
        assertThat(confirmed?.includesContent).isFalse()
        val first = api.server.takeRequest()
        assertThat(first.body.readUtf8()).contains("\"input\":{\"deletionToken\":\"t\"}")
        // The link is the capability: the confirm goes out bare.
        assertThat(first.getHeader("Authorization")).isNull()

        api.enqueue(
            """{"data":{"confirmAccountDeletion":{"__typename":"AccountDeletionPayload",
               "accountDeletion":{"__typename":"AccountDeletion","scheduledFor":"2026-10-20T12:00:00+00:00",
               "includesContent":true},"userErrors":[]}}}""",
        )
        val added = (repo().confirm("t", includeContent = true) as Outcome.Success).value
        assertThat(added?.includesContent).isTrue()
        assertThat(api.server.takeRequest().body.readUtf8())
            .contains("\"input\":{\"deletionToken\":\"t\",\"includeContent\":true}")
    }

    @Test
    fun aDeadLinkIsTokenInvalid() = runTest {
        api.enqueue(
            """{"data":{"confirmAccountDeletion":{"__typename":"AccountDeletionPayload",
               "accountDeletion":null,"userErrors":[{"__typename":"UserError","message":"dead",
               "code":"DELETION_TOKEN_INVALID","field":["deletionToken"]}]}}}""",
        )
        val refused = repo().confirm("gone", includeContent = false) as Outcome.Refused
        assertThat(refused.errors.single().code).isEqualTo(ErrorCode.DELETION_TOKEN_INVALID)
    }

    @Test
    fun aCancelWithNothingStandingIsNoError() = runTest {
        tokenStore.save(AuthTokens("a", "r", "u1"))
        api.enqueue(
            """{"data":{"cancelAccountDeletion":{"__typename":"AccountDeletionPayload",
               "accountDeletion":null,"userErrors":[]}}}""",
        )
        assertThat(repo().cancel()).isEqualTo(Outcome.Success(Unit))
    }

    @Test
    fun theApplicantsDeleteAnswersOkOrRefuses() = runTest {
        tokenStore.save(AuthTokens("a", "r", "u1"))
        api.enqueue(
            """{"data":{"deleteApplicantAccount":{"__typename":"DeleteApplicantAccountPayload",
               "ok":true,"userErrors":[]}}}""",
        )
        assertThat(repo().deleteApplicantAccount()).isEqualTo(Outcome.Success(Unit))

        api.enqueue(
            """{"data":{"deleteApplicantAccount":{"__typename":"DeleteApplicantAccountPayload",
               "ok":null,"userErrors":[{"__typename":"UserError","message":"funded",
               "code":"FORBIDDEN","field":null}]}}}""",
        )
        val refused = repo().deleteApplicantAccount() as Outcome.Refused
        assertThat(refused.errors.single().code).isEqualTo(ErrorCode.FORBIDDEN)
    }
}
