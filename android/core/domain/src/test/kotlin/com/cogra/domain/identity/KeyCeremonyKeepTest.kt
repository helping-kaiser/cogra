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

    /**
     * KeyDecline.md:15, :17 (jakob 2026-12-07, point 4): a decline over the held key the account already
     * runs on ends as attached, and says whether that key reads as backed up here.
     */
    @Test
    fun aDeclineOverTheAttachedHeldKeyCarriesItsBackup() = runTest {
        val held = ActorKey.generate().seed()
        identity.seed = held
        onboarding.status = approvedElsewhere(state = AccountState.APPLICANT, attached = publicOf(held))
        assertThat(ceremony.confirmDecline(ceremony.mintDeclined())).isEqualTo(DeclineEnd.ATTACHED)

        identity.keyBacked = true
        assertThat(ceremony.confirmDecline(ceremony.mintDeclined())).isEqualTo(DeclineEnd.ATTACHED_BACKED)
        assertThat(identity.seed).isEqualTo(held)
        assertThat(onboarding.attached).isEmpty()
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

    // ----------------------------------------------------------------
    // The first keep over a held key reads its standing first
    // (A-CEREMONY-NEVER-KEEPS-OVER-UNREAD-KEY)
    // ----------------------------------------------------------------

    /** An empty slot needs no read: the first keep goes ahead at once. */
    @Test
    fun aFirstKeepOverAnEmptySlotReadsNothing() = runTest {
        assertThat(ceremony.confirmDecline(ceremony.mintDeclined())).isEqualTo(DeclineEnd.ATTACHED)
        identity.seed = null
        assertThat(ceremony.confirmBackup(ceremony.mintWithCode())).isEqualTo(CeremonyBackup.BACKED_UP)
        assertThat(onboarding.statusReads).isEqualTo(0)
    }

    /** Unknown: nothing is made, the slot untouched, the press again reads again. */
    @Test
    fun anUnreadStandingOfTheSlotKeyMakesNothingOnEitherRoad() = runTest {
        val held = ActorKey.generate().seed()
        identity.seed = held
        val declined = ceremony.mintDeclined()
        assertThat(ceremony.confirmDecline(declined)).isEqualTo(DeclineEnd.NOT_SENT)
        onboarding.status = Outcome.Refused(listOf(UserError(ErrorCode.INTERNAL, "refused", null)))
        assertThat(ceremony.confirmDecline(declined)).isEqualTo(DeclineEnd.NOT_THROUGH)
        val backup = ceremony.mintWithCode()
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.NOT_THROUGH)
        assertThat(identity.seed).isEqualTo(held)
        assertThat(onboarding.attached).isEmpty()
        assertThat(account.uploaded).isNull()
        assertThat(onboarding.statusReads).isEqualTo(3)

        // Read at last and free: the same press keeps and attaches.
        onboarding.status = openStanding()
        assertThat(ceremony.confirmDecline(declined)).isEqualTo(DeclineEnd.ATTACHED)
        assertThat(identity.seed).isEqualTo(declined.seed)
    }

    /** Free: the slot's key is neither attached nor the account approved — kept over as today. */
    @Test
    fun aFreeSlotKeyIsReplacedAsToday() = runTest {
        identity.seed = ActorKey.generate().seed()
        onboarding.status = openStanding(attached = "another")
        val backup = ceremony.mintWithCode()
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.BACKED_UP)
        assertThat(identity.seed).isEqualTo(backup.seed)
        assertThat(onboarding.attached.map { it.first }).containsExactly(publicOf(backup.seed))
    }

    /** Approved with another key bound: no keep, the ceremony ends as approved meanwhile. */
    @Test
    fun anApprovedAccountEndsWithNoKeepOnEitherRoad() = runTest {
        val held = ActorKey.generate().seed()
        identity.seed = held
        onboarding.status = approvedElsewhere(state = AccountState.MEMBER)
        assertThat(ceremony.confirmDecline(ceremony.mintDeclined())).isEqualTo(DeclineEnd.APPROVED_MEANWHILE)
        assertThat(ceremony.confirmBackup(ceremony.mintWithCode())).isEqualTo(CeremonyBackup.APPROVED_MEANWHILE)
        assertThat(identity.seed).isEqualTo(held)
        assertThat(onboarding.attached).isEmpty()
        assertThat(account.uploaded).isNull()
    }

    /** Landed: the slot's key IS the attached one — never minted over, on either road. */
    @Test
    fun aSlotKeyThatIsTheAttachedKeyIsNeverMintedOver() = runTest {
        val bound = ActorKey.generate().seed()
        identity.seed = bound
        identity.keyBacked = true
        onboarding.status = approvedElsewhere(attached = publicOf(bound))

        // The decline goes on as attached, with that key, its backup standing (KeyDecline.md:17).
        assertThat(ceremony.confirmDecline(ceremony.mintDeclined())).isEqualTo(DeclineEnd.ATTACHED_BACKED)
        // The code road: no keep, no upload.
        assertThat(ceremony.confirmBackup(ceremony.mintWithCode())).isEqualTo(CeremonyBackup.ALREADY_ATTACHED)

        assertThat(identity.seed).isEqualTo(bound)
        assertThat(identity.keyBacked).isTrue()
        assertThat(onboarding.attached).isEmpty()
        assertThat(account.uploaded).isNull()
        assertThat(identity.pendingBlob).isNull()

        // Also before any approval: the attached key is the account's.
        onboarding.status = openStanding(attached = publicOf(bound))
        assertThat(ceremony.confirmDecline(ceremony.mintDeclined())).isEqualTo(DeclineEnd.ATTACHED_BACKED)
        assertThat(identity.seed).isEqualTo(bound)
    }
}
