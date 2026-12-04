package com.cogra.domain.identity

import com.cogra.crypto.ActorKey
import com.cogra.domain.AccountState
import com.cogra.domain.ApplicationStatus
import com.cogra.domain.ApplicationView
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.testing.FakeIdentityStore
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException
import java.time.Instant
import java.util.Base64

/**
 * The one keep-and-attach both ceremony roads press: the key is kept once,
 * every retry attaches that same key, and a fault is read through the
 * account's standing before anything is replaced.
 */
class KeyCeremonyKeepTest {

    private val identity = FakeIdentityStore()
    private val onboarding = AttachRecorder()
    private val account = StubAccount()
    private val ceremony = KeyCeremony(identity, onboarding, account)

    private fun approvedElsewhere(state: AccountState = AccountState.APPLICANT, attached: String? = "elsewhere") =
        Outcome.Success(
            ApplicationStatus(
                accountState = state,
                application = ApplicationView("ada", true, true, Instant.EPOCH, null),
                stagedRegistration = null,
                actorPubkey = attached,
            ),
        )

    private fun publicOf(seed: ByteArray) = Base64.getEncoder().encodeToString(ActorKey.fromSeed(seed).publicKeyBytes())

    /** KeyDecline.md:15 — the declined key is kept with no backup and its public halves attached. */
    @Test
    fun theDeclineKeepsTheKeyAndAttachesItsPublicHalves() = runTest {
        val declined = ceremony.mintDeclined()
        // Minting makes nothing: the slot is untouched until the press.
        assertThat(identity.seed).isNull()
        assertThat(onboarding.attached).isEmpty()
        assertThat(declined.toString()).isEqualTo("DeclinedKey")

        assertThat(ceremony.confirmDecline(declined)).isEqualTo(DeclineEnd.ATTACHED)
        val stored = ActorKey.fromSeed(checkNotNull(identity.seed))
        assertThat(onboarding.attached)
            .containsExactly(Base64.getEncoder().encodeToString(stored.publicKeyBytes()) to stored.address())
        assertThat(identity.keyBacked).isFalse()
        val public = checkNotNull(ceremony.publicIdentity())
        assertThat(public.realizationAddress).isEqualTo(stored.address())
    }

    /** An unread standing after a fault: the same key stays kept and the press again attaches it. */
    @Test
    fun aDeclineFaultWithAnUnreadStandingKeepsTheSameKeyForThePressAgain() = runTest {
        val declined = ceremony.mintDeclined()
        onboarding.outcome = Outcome.Failed(IOException("offline"))
        assertThat(ceremony.confirmDecline(declined)).isEqualTo(DeclineEnd.NOT_SENT)
        assertThat(identity.seed).isEqualTo(declined.seed)

        onboarding.outcome = Outcome.Refused(listOf(UserError(ErrorCode.INTERNAL, "refused", null)))
        assertThat(ceremony.confirmDecline(declined)).isEqualTo(DeclineEnd.NOT_THROUGH)
        assertThat(identity.seed).isEqualTo(declined.seed)

        onboarding.outcome = Outcome.Success(Unit)
        assertThat(ceremony.confirmDecline(declined)).isEqualTo(DeclineEnd.ATTACHED)
        assertThat(onboarding.attached.map { it.first }.distinct()).containsExactly(publicOf(declined.seed))
    }

    /** Landed with its answer lost, approved since: the account runs on the key, it stays. */
    @Test
    fun aDeclineWhoseAttachLandedStaysEvenWhenApproved() = runTest {
        val declined = ceremony.mintDeclined()
        onboarding.outcome = Outcome.Failed(IOException("answer lost"))
        onboarding.status = approvedElsewhere(state = AccountState.MEMBER, attached = publicOf(declined.seed))
        assertThat(ceremony.confirmDecline(declined)).isEqualTo(DeclineEnd.ATTACHED)
        assertThat(identity.seed).isEqualTo(declined.seed)
    }

    /** Approved meanwhile with another key bound: the slot's earlier key is put back. */
    @Test
    fun aDeclineApprovedMeanwhilePutsTheEarlierKeyBack() = runTest {
        val earlier = ActorKey.generate().seed()
        identity.seed = earlier
        val declined = ceremony.mintDeclined()
        onboarding.outcome = Outcome.Failed(IOException("forbidden"))
        onboarding.status = approvedElsewhere()
        assertThat(ceremony.confirmDecline(declined)).isEqualTo(DeclineEnd.APPROVED_MEANWHILE)
        assertThat(identity.seed).isEqualTo(earlier)
    }

    /** A slot rewritten after the keep is never attached over and never put back over. */
    @Test
    fun aDeclineNeverAttachesOverASlotRewrittenSinceTheKeep() = runTest {
        val declined = ceremony.mintDeclined()
        onboarding.outcome = Outcome.Failed(IOException("offline"))
        assertThat(ceremony.confirmDecline(declined)).isEqualTo(DeclineEnd.NOT_SENT)
        val restored = ActorKey.generate().seed()
        identity.seed = restored

        onboarding.outcome = Outcome.Success(Unit)
        onboarding.status = approvedElsewhere()
        assertThat(ceremony.confirmDecline(declined)).isEqualTo(DeclineEnd.NOT_SENT)
        assertThat(identity.seed).isEqualTo(restored)
        assertThat(onboarding.attached).hasSize(1)
    }

    /** The typed-back road shares the guard: a rewritten slot is never attached over. */
    @Test
    fun theCodeRoadNeverAttachesOverASlotRewrittenSinceTheKeep() = runTest {
        val backup = ceremony.mintWithCode()
        onboarding.outcome = Outcome.Failed(IOException("offline"))
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.NOT_SENT)
        val restored = ActorKey.generate().seed()
        identity.seed = restored

        onboarding.outcome = Outcome.Success(Unit)
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.NOT_SENT)
        assertThat(identity.seed).isEqualTo(restored)
        assertThat(onboarding.attached).hasSize(1)
        assertThat(account.uploaded).isNull()
    }
}
