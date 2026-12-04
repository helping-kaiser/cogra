package com.cogra.domain.identity

import com.cogra.crypto.ActorKey
import com.cogra.crypto.RecoveryCode
import com.cogra.crypto.UPLOAD_PROOF_TAG
import com.cogra.crypto.openKeyBackup
import com.cogra.crypto.sealKeyBackup
import com.cogra.crypto.sha256Tagged
import com.cogra.crypto.verify
import com.cogra.domain.AccountState
import com.cogra.domain.ApplicationStatus
import com.cogra.domain.ApplicationView
import com.cogra.domain.AuthTokens
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.repo.SessionRepository
import com.cogra.domain.report.ReportWords
import com.cogra.domain.store.DeviceData
import com.cogra.domain.store.ThemeChoice
import com.cogra.domain.testing.FakeDeviceData
import com.cogra.domain.testing.FakeDeviceLockRepository
import com.cogra.domain.testing.FakeDevicePreferences
import com.cogra.domain.testing.FakeExploreDeviceStore
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeLockCustodyStore
import com.cogra.domain.testing.FakeTokenStore
import com.cogra.domain.testing.ThrowingAccountRepository
import com.cogra.domain.testing.ThrowingOnboardingRepository
import com.cogra.domain.testing.ThrowingSessionRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import org.junit.Test
import java.io.IOException
import java.time.Instant
import java.util.Base64

private class StubAccount : ThrowingAccountRepository() {
    val challenge = ByteArray(32) { 0x71 }
    var uploaded: ByteArray? = null
    var uploadedChallenge: ByteArray? = null
    var uploadedSignature: ByteArray? = null
    var served: ByteArray? = null
    var failUpload = false
    var failChallenge = false
    var refuseUpload: ErrorCode? = null
    var challenges = 0

    override suspend fun keyBackup(): Outcome<ByteArray?> = Outcome.Success(served)

    override suspend fun keyBackupChallenge(): Outcome<ByteArray> {
        challenges += 1
        return if (failChallenge) Outcome.Failed(IOException("challenge lost")) else Outcome.Success(challenge)
    }

    override suspend fun uploadKeyBackup(
        blob: ByteArray,
        challenge: ByteArray,
        signature: ByteArray,
    ): Outcome<Unit> {
        if (failUpload) return Outcome.Failed(IOException("upload lost"))
        refuseUpload?.let { return Outcome.Refused(listOf(UserError(it, "refused", null))) }
        uploaded = blob
        uploadedChallenge = challenge
        uploadedSignature = signature
        return Outcome.Success(Unit)
    }
}

private class AttachRecorder : ThrowingOnboardingRepository() {
    val attached = mutableListOf<Pair<String, String>>()
    var outcome: Outcome<Unit> = Outcome.Success(Unit)
    var status: Outcome<ApplicationStatus> = Outcome.Failed(IOException("offline"))

    override suspend fun attachActorKey(actorPubkeyBase64: String, realizationAddress: String): Outcome<Unit> {
        attached += actorPubkeyBase64 to realizationAddress
        return outcome
    }

    override suspend fun applicationStatus(): Outcome<ApplicationStatus> = status
}

class KeyCeremonyTest {

    private val identity = FakeIdentityStore()
    private val onboarding = AttachRecorder()
    private val account = StubAccount()
    private val ceremony = KeyCeremony(identity, onboarding, account)
    private val custody = FakeLockCustodyStore()
    private val locks = FakeDeviceLockRepository()
    private val restoreTokens = FakeTokenStore()

    private fun restorer() = ActorRestorer(identity, account, restoreTokens, DeviceLock(custody, restoreTokens, locks))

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

    /** The poll's repair attach sends the slot key's public halves. */
    @Test
    fun theAttachSendsTheStoredKeysPublicHalves() = runTest {
        identity.seed = ActorKey.generate().seed()
        val public = checkNotNull(ceremony.publicIdentity())
        assertThat(ceremony.attachActorKey()).isEqualTo(Outcome.Success(Unit))
        assertThat(onboarding.attached).containsExactly(public.publicKeyBase64 to public.realizationAddress)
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

    /** RecoveryCode.md:7, :47; KeyCeremony.md "no key exists until the typed-back code confirms". */
    @Test
    fun theOfferMakesNothingBeforeTheCodeIsTypedBack() = runTest {
        val backup = ceremony.mintWithCode()
        // The blob opens under the shown code and carries the minted key…
        assertThat(openKeyBackup(backup.blob, RecoveryCode.fromInput(backup.code))).isEqualTo(backup.seed)
        // …and none of it exists anywhere yet: a kill now leaves nothing.
        assertThat(identity.seed).isNull()
        assertThat(identity.pendingBlob).isNull()
        assertThat(onboarding.attached).isEmpty()
        assertThat(account.uploaded).isNull()
        // Road 4: a poll pass while the code shows uploads nothing.
        assertThat(ceremony.uploadPendingBackup()).isTrue()
        assertThat(account.uploaded).isNull()
        assertThat(backup.toString()).doesNotContain(backup.code)
    }

    /** RecoveryCode.md:33 — at the press: kept, attached, uploaded; only the landing marks it backed. */
    @Test
    fun theConfirmingPressKeepsAttachesAndUploads() = runTest {
        val backup = ceremony.mintWithCode()
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.BACKED_UP)
        assertThat(identity.seed).isEqualTo(backup.seed)
        val key = ActorKey.fromSeed(backup.seed)
        assertThat(onboarding.attached)
            .containsExactly(Base64.getEncoder().encodeToString(key.publicKeyBytes()) to key.address())
        assertThat(openKeyBackup(checkNotNull(account.uploaded), RecoveryCode.fromInput(backup.code)))
            .isEqualTo(backup.seed)
        assertThat(identity.pendingBlob).isNull()
        assertThat(identity.keyBacked).isTrue()
    }

    /** RecoveryCode.md:39 — an attach without answer: nothing parked, nothing claimed; the press again works. */
    @Test
    fun aFailedAttachAtThePressParksNothingAndThePressAgainLands() = runTest {
        onboarding.outcome = Outcome.Failed(IOException("offline"))
        val backup = ceremony.mintWithCode()
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.NOT_SENT)
        // The key is kept, so the poll's repair attach heals a death here.
        assertThat(identity.seed).isEqualTo(backup.seed)
        assertThat(identity.pendingBlob).isNull()
        assertThat(account.uploaded).isNull()
        assertThat(identity.keyBacked).isFalse()

        onboarding.outcome = Outcome.Success(Unit)
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.BACKED_UP)
        assertThat(identity.keyBacked).isTrue()
    }

    /**
     * RecoveryCode.md:37 — the attach refused because the application was
     * approved meanwhile: the ceremony ends, the new key is never attached
     * and its backup never uploads, and the slot's earlier key stands.
     */
    @Test
    fun anApprovalMeanwhileEndsTheCeremonyWithNothingMade() = runTest {
        val earlier = ActorKey.generate().seed()
        identity.seed = earlier
        val backup = ceremony.mintWithCode()
        onboarding.outcome = Outcome.Failed(IOException("forbidden"))
        onboarding.status = Outcome.Success(
            ApplicationStatus(
                accountState = AccountState.APPLICANT,
                application = ApplicationView("ada", true, true, Instant.EPOCH, null),
                stagedRegistration = null,
                actorPubkey = "elsewhere",
            ),
        )
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.APPROVED_MEANWHILE)
        assertThat(identity.seed).isEqualTo(earlier)
        assertThat(identity.pendingBlob).isNull()
        assertThat(account.uploaded).isNull()
    }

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

    /**
     * RecoveryCode.md:37, :47 — approved meanwhile on a device that held no
     * key: the never-attached new key leaves the slot, which is empty again.
     */
    @Test
    fun anApprovalMeanwhileOnAKeylessDeviceLeavesTheSlotEmpty() = runTest {
        val backup = ceremony.mintWithCode()
        onboarding.outcome = Outcome.Failed(IOException("forbidden"))
        onboarding.status = approvedElsewhere(state = AccountState.MEMBER)
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.APPROVED_MEANWHILE)
        assertThat(identity.seed).isNull()
        assertThat(identity.pendingBlob).isNull()
        assertThat(account.uploaded).isNull()
        // The member's way back: an empty slot holds no account key.
        assertThat(identity.holdsAccountKey("elsewhere")).isFalse()
    }

    /**
     * A refusal that is not the approval's (no answer, the application still
     * open) keeps the new key, so the same press again lands — also on a
     * device that held no key before.
     */
    @Test
    fun aRefusedAttachNotApprovedKeepsTheKeyForThePressAgain() = runTest {
        val backup = ceremony.mintWithCode()
        onboarding.outcome = Outcome.Refused(listOf(UserError(ErrorCode.INTERNAL, "refused", null)))
        onboarding.status = Outcome.Success(
            ApplicationStatus(
                AccountState.APPLICANT,
                ApplicationView("ada", true, false, null, null),
                null,
                null,
            ),
        )
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.NOT_THROUGH)
        assertThat(identity.seed).isEqualTo(backup.seed)

        onboarding.outcome = Outcome.Success(Unit)
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.BACKED_UP)
        assertThat(identity.seed).isEqualTo(backup.seed)
    }

    /**
     * Kill-point model: a failed press whose status read failed keeps the key
     * (NOT_SENT); the approval lands before the press again; the press again
     * reads the approval and empties the slot that was empty before.
     */
    @Test
    fun anApprovalReadOnlyAtThePressAgainStillRollsBack() = runTest {
        val backup = ceremony.mintWithCode()
        onboarding.outcome = Outcome.Failed(IOException("offline"))
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.NOT_SENT)
        assertThat(identity.seed).isEqualTo(backup.seed)

        onboarding.status = approvedElsewhere()
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.APPROVED_MEANWHILE)
        assertThat(identity.seed).isNull()
    }

    /**
     * An attach that landed with its answer lost, the approval after it: the
     * account runs on the new key, so it is never rolled back — it stays and
     * its backup uploads. Rolling back here would erase the account's only key.
     */
    @Test
    fun aLandedAttachWhoseAnswerWasLostKeepsTheKeyEvenWhenApproved() = runTest {
        val earlier = ActorKey.generate().seed()
        identity.seed = earlier
        val backup = ceremony.mintWithCode()
        onboarding.outcome = Outcome.Failed(IOException("answer lost"))
        onboarding.status = approvedElsewhere(attached = publicOf(backup.seed))
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.BACKED_UP)
        assertThat(identity.seed).isEqualTo(backup.seed)
        assertThat(openKeyBackup(checkNotNull(account.uploaded), RecoveryCode.fromInput(backup.code)))
            .isEqualTo(backup.seed)
        assertThat(identity.keyBacked).isTrue()
    }

    /** The same, on a device that held no key: the key stays, never emptied. */
    @Test
    fun aLandedAttachOnAKeylessDeviceIsNeverEmptied() = runTest {
        val backup = ceremony.mintWithCode()
        onboarding.outcome = Outcome.Failed(IOException("answer lost"))
        onboarding.status = approvedElsewhere(state = AccountState.MEMBER, attached = publicOf(backup.seed))
        account.failUpload = true
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.NOT_SENT)
        assertThat(identity.seed).isEqualTo(backup.seed)
        assertThat(identity.pendingBlob).isEqualTo(backup.blob)
    }

    /** The roll-back touches only its own key: a slot rewritten meanwhile stands. */
    @Test
    fun theRollBackLeavesASlotThatNoLongerHoldsTheNewKey() = runTest {
        val backup = ceremony.mintWithCode()
        val restored = ActorKey.generate().seed()
        val swapping = object : ThrowingOnboardingRepository() {
            override suspend fun attachActorKey(actorPubkeyBase64: String, realizationAddress: String): Outcome<Unit> {
                identity.seed = restored
                return Outcome.Failed(IOException("forbidden"))
            }

            override suspend fun applicationStatus(): Outcome<ApplicationStatus> = approvedElsewhere()
        }
        val racing = KeyCeremony(identity, swapping, account)
        assertThat(racing.confirmBackup(backup)).isEqualTo(CeremonyBackup.APPROVED_MEANWHILE)
        assertThat(identity.seed).isEqualTo(restored)
    }

    /** The husk reading: no key, the account's key, a key the account does not have. */
    @Test
    fun holdsAccountKeyComparesTheSlotWithTheAttachedKey() = runTest {
        val own = ActorKey.generate().seed()
        assertThat(identity.holdsAccountKey(publicOf(own))).isFalse()
        identity.seed = own
        assertThat(identity.holdsAccountKey(publicOf(own))).isTrue()
        assertThat(identity.holdsAccountKey(null)).isTrue()
        identity.seed = ActorKey.generate().seed()
        assertThat(identity.holdsAccountKey(publicOf(own))).isFalse()
    }

    /**
     * RecoveryCode.md:41, :43 — a refused upload (CHALLENGE_EXPIRED) reads
     * as its own answer, claims nothing, and the press again asks a fresh
     * challenge and signs over it.
     */
    @Test
    fun aRefusedUploadIsNotThroughAndThePressAgainTakesAFreshChallenge() = runTest {
        account.refuseUpload = ErrorCode.CHALLENGE_EXPIRED
        val backup = ceremony.mintWithCode()
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.NOT_THROUGH)
        assertThat(identity.keyBacked).isFalse()
        assertThat(account.challenges).isEqualTo(1)

        account.refuseUpload = null
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.BACKED_UP)
        assertThat(account.challenges).isEqualTo(2)
        assertThat(identity.keyBacked).isTrue()
    }

    /** RecoveryCode.md:39 — a lost upload: the typed-back blob stays parked, nothing claims a backup. */
    @Test
    fun aLostUploadAtThePressParksTheTypedBackBlobAndClaimsNothing() = runTest {
        account.failUpload = true
        val backup = ceremony.mintWithCode()
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.NOT_SENT)
        assertThat(identity.pendingBlob).isEqualTo(backup.blob)
        assertThat(identity.keyBacked).isFalse()

        account.failUpload = false
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.BACKED_UP)
        assertThat(account.uploaded).isEqualTo(backup.blob)
        assertThat(identity.keyBacked).isTrue()
    }

    @Test
    fun theFlushUploadsThenClearsAndAFailureKeepsTheBlob() = runTest {
        // Nothing parked: trivially done.
        assertThat(ceremony.uploadPendingBackup()).isTrue()

        identity.seed = ActorKey.generate().seed()
        identity.pendingBlob = byteArrayOf(7)
        account.failUpload = true
        assertThat(ceremony.uploadPendingBackup()).isFalse()
        assertThat(identity.pendingBlob).isEqualTo(byteArrayOf(7))

        account.failUpload = false
        assertThat(ceremony.uploadPendingBackup()).isTrue()
        assertThat(account.uploaded).isEqualTo(byteArrayOf(7))
        assertThat(identity.pendingBlob).isNull()
    }

    @Test
    fun theFlushProvesPossessionOfTheActorKey() = runTest {
        identity.seed = ActorKey.generate().seed()
        val blob = byteArrayOf(9)
        identity.pendingBlob = blob

        assertThat(ceremony.uploadPendingBackup()).isTrue()

        assertThat(account.uploadedChallenge).isEqualTo(account.challenge)
        val proof = sha256Tagged(UPLOAD_PROOF_TAG, listOf(account.challenge, blob))
        assertThat(
            verify(
                ActorKey.fromSeed(checkNotNull(identity.seed)).publicKeyBytes(),
                UPLOAD_PROOF_TAG,
                proof,
                checkNotNull(account.uploadedSignature),
            ),
        ).isTrue()
    }

    @Test
    fun aRefusedChallengeKeepsTheBlobParked() = runTest {
        identity.seed = ActorKey.generate().seed()
        identity.pendingBlob = byteArrayOf(9)
        account.failChallenge = true

        assertThat(ceremony.uploadPendingBackup()).isFalse()
        assertThat(identity.pendingBlob).isNotNull()
    }

    @Test
    fun mintingAReplacementKeyDropsABlobParkedUnderTheOldOne() = runTest {
        ceremony.confirmBackup(ceremony.mintWithCode().also { account.failUpload = true })
        assertThat(identity.pendingBlob).isNotNull()

        // Pre-approval the attached key is replaceable; the parked
        // blob's proof would never verify against the new key.
        ceremony.confirmDecline(ceremony.mintDeclined())
        assertThat(identity.pendingBlob).isNull()
    }

    /** SettingsBackup.md:35, RecoveryCode.md:49 — a code made from Settings is sent nowhere before the press. */
    @Test
    fun aSettingsCodeSendsNothingBeforeThePress() = runTest {
        identity.seed = ActorKey.generate().seed()
        val backup = (BackupManager(identity, account).makeCode() as Outcome.Success).value
        assertThat(openKeyBackup(backup.blob, RecoveryCode.fromInput(backup.code))).isEqualTo(identity.seed)
        assertThat(account.uploaded).isNull()
        assertThat(identity.keyBacked).isFalse()
    }

    /** RecoveryCode.md:35 — the press uploads a blob the new code opens; the landing marks it backed. */
    @Test
    fun theSettingsPressUploadsABlobTheNewCodeOpens() = runTest {
        identity.seed = ActorKey.generate().seed()
        val manager = BackupManager(identity, account)
        val backup = (manager.makeCode() as Outcome.Success).value
        assertThat(manager.upload(backup)).isEqualTo(Outcome.Success(Unit))
        val opened = openKeyBackup(checkNotNull(account.uploaded), RecoveryCode.fromInput(backup.code))
        assertThat(opened).isEqualTo(identity.seed)
        assertThat(identity.keyBacked).isTrue()

        val proof = sha256Tagged(UPLOAD_PROOF_TAG, listOf(account.challenge, account.uploaded!!))
        assertThat(
            verify(
                ActorKey.fromSeed(checkNotNull(identity.seed)).publicKeyBytes(),
                UPLOAD_PROOF_TAG,
                proof,
                checkNotNull(account.uploadedSignature),
            ),
        ).isTrue()
    }

    /** RecoveryCode.md:39 — a failed Settings upload claims nothing and keeps what the press needs again. */
    @Test
    fun aFailedSettingsUploadClaimsNothingAndThePressAgainLands() = runTest {
        identity.seed = ActorKey.generate().seed()
        val manager = BackupManager(identity, account)
        val backup = (manager.makeCode() as Outcome.Success).value
        account.failChallenge = true
        assertThat(manager.upload(backup)).isInstanceOf(Outcome.Failed::class.java)
        assertThat(identity.keyBacked).isFalse()
        assertThat(account.uploaded).isNull()

        account.failChallenge = false
        assertThat(manager.upload(backup)).isEqualTo(Outcome.Success(Unit))
        assertThat(identity.keyBacked).isTrue()
    }

    @Test
    fun aSettingsCodeWithoutAKeyFails() = runTest {
        assertThat(BackupManager(identity, account).makeCode())
            .isInstanceOf(Outcome.Failed::class.java)
    }

    /** Road 6 (facts-63 A10): a Settings code's landing drops a parked ceremony blob the poll would lay over it. */
    @Test
    fun aSettingsCodeClearsTheParkedCeremonyBlob() = runTest {
        identity.seed = ActorKey.generate().seed()
        identity.pendingBlob = byteArrayOf(7)
        val manager = BackupManager(identity, account)
        val backup = (manager.makeCode() as Outcome.Success).value
        manager.upload(backup)
        assertThat(identity.pendingBlob).isNull()

        // The poll's next pass has nothing to lay over the new code.
        assertThat(ceremony.uploadPendingBackup()).isTrue()
        assertThat(account.uploaded).isEqualTo(backup.blob)
    }

    /** Uploads are single-flight: the poll's flush and a Settings upload never run at once. */
    @Test
    fun backupUploadsNeverInterleave() = runTest {
        val gate = CompletableDeferred<Unit>()
        var inFlight = 0
        var most = 0
        val slow = object : ThrowingAccountRepository() {
            override suspend fun keyBackupChallenge(): Outcome<ByteArray> = Outcome.Success(ByteArray(32))

            override suspend fun uploadKeyBackup(
                blob: ByteArray,
                challenge: ByteArray,
                signature: ByteArray,
            ): Outcome<Unit> {
                inFlight += 1
                most = maxOf(most, inFlight)
                gate.await()
                inFlight -= 1
                return Outcome.Success(Unit)
            }
        }
        identity.seed = ActorKey.generate().seed()
        identity.pendingBlob = byteArrayOf(7)
        val manager = BackupManager(identity, slow)
        val backup = (manager.makeCode() as Outcome.Success).value
        val flush = launch { KeyCeremony(identity, onboarding, slow).uploadPendingBackup() }
        val settings = launch { manager.upload(backup) }
        testScheduler.advanceUntilIdle()
        gate.complete(Unit)
        flush.join()
        settings.join()
        assertThat(most).isEqualTo(1)
    }

    @Test
    fun restoreRoundTripsTheActor() = runTest {
        val seed = ActorKey.generate().seed()
        val code = RecoveryCode.generate()
        account.served = sealKeyBackup(seed, code)
        val result = restorer().restore(code.display(), forgetOnSignOut = false)
        assertThat(result).isEqualTo(RestoreResult.Restored)
        assertThat(identity.seed).isEqualTo(seed)
        assertThat(identity.forgetOnSignOut).isFalse()
    }

    @Test
    fun restoreDistinguishesItsFailures() = runTest {
        val restorer = restorer()

        // Not a code at all.
        assertThat(restorer.restore("nope", forgetOnSignOut = false))
            .isInstanceOf(RestoreResult.MalformedCode::class.java)

        // No backup uploaded.
        val valid = RecoveryCode.generate()
        assertThat(restorer.restore(valid.display(), forgetOnSignOut = false))
            .isEqualTo(RestoreResult.NoBackup)

        // A well-formed but wrong code.
        account.served = sealKeyBackup(ActorKey.generate().seed(), RecoveryCode.generate())
        assertThat(restorer.restore(valid.display(), forgetOnSignOut = false))
            .isEqualTo(RestoreResult.WrongCode)
        assertThat(identity.seed).isNull()

        // One mistyped character — including the last, which the pad
        // bits refuse before the blob is fetched — is a wrong code, not
        // an input the reader should be told isn't a code at all.
        assertThat(restorer.restore(valid.display().dropLast(1) + "Z", forgetOnSignOut = false))
            .isEqualTo(RestoreResult.WrongCode)
    }

    @Test
    fun restoreCheckedFlagsTheAccountUncheckedLeavesTheChoiceStanding() = runTest {
        val seed = ActorKey.generate().seed()
        val code = RecoveryCode.generate()
        account.served = sealKeyBackup(seed, code)
        val restorer = restorer()

        // The login-time opt-in survives an unchecked restore.
        identity.forgetOnSignOut = true
        restorer.restore(code.display(), forgetOnSignOut = false)
        assertThat(identity.forgetOnSignOut).isTrue()

        // Checked, it opts the account out.
        identity.forgetOnSignOut = false
        restorer.restore(code.display(), forgetOnSignOut = true)
        assertThat(identity.forgetOnSignOut).isTrue()
    }

    private fun signOutOf(
        sessions: SessionRepository,
        tokens: FakeTokenStore,
        device: DeviceData,
        explore: FakeExploreDeviceStore = FakeExploreDeviceStore(),
        reportWords: ReportWords = ReportWords(),
    ) = SignOut(sessions, identity, tokens, device, DeviceLock(custody, tokens, locks), explore, reportWords)

    private fun offlineSessions() = object : ThrowingSessionRepository() {
        override suspend fun revokeSession(id: String?): Outcome<Unit> =
            Outcome.Failed(IOException("offline"))
    }

    @Test
    fun signOutClearsTokensEvenWhenRevocationFails() = runTest {
        val tokens = FakeTokenStore().apply { save(AuthTokens("a", "r", "u1")) }
        identity.seed = ActorKey.generate().seed()
        signOutOf(offlineSessions(), tokens, FakeDeviceData()).signOut()
        assertThat(tokens.current()).isNull()
        // Not opted out: the actor stays in its slot.
        assertThat(identity.seed).isNotNull()
        assertThat(identity.custodyPurges).isEqualTo(0)
    }

    /** EraseConfirm.md:21 — revoked first, everything on the device gone, the session ended. */
    @Test
    fun eraseEverythingRevokesWipesTheDeviceAndEndsTheSession() = runTest {
        val tokens = FakeTokenStore().apply { save(AuthTokens("a", "r", "u1")) }
        val prefs = FakeDevicePreferences().apply { setTheme(ThemeChoice.DARK) }
        val device = FakeDeviceData(tokens, identity, prefs)
        identity.seed = ActorKey.generate().seed()
        var revokedWithSession = false
        val sessions = object : ThrowingSessionRepository() {
            override suspend fun revokeSession(id: String?): Outcome<Unit> {
                revokedWithSession = id == null && tokens.current() != null
                return Outcome.Success(Unit)
            }
        }
        signOutOf(sessions, tokens, device).eraseEverything()
        assertThat(revokedWithSession).isTrue()
        assertThat(device.erases).isEqualTo(1)
        assertThat(tokens.current()).isNull()
        assertThat(identity.seed).isNull()
        assertThat(prefs.theme.value).isEqualTo(ThemeChoice.AUTO)
    }

    @Test
    fun eraseEverythingEndsTheSessionEvenOffline() = runTest {
        val tokens = FakeTokenStore().apply { save(AuthTokens("a", "r", "u1")) }
        val device = FakeDeviceData()
        signOutOf(offlineSessions(), tokens, device).eraseEverything()
        assertThat(device.erases).isEqualTo(1)
        assertThat(tokens.current()).isNull()
    }

    /** Explore.md:31 — the recent searches are per account and cleared at sign-out. */
    @Test
    fun signOutForgetsTheLeavingAccountsRecentSearchesAndNoOneElses() = runTest {
        val tokens = FakeTokenStore().apply { save(AuthTokens("a", "r", "u1")) }
        val explore = FakeExploreDeviceStore().apply {
            rememberSearch("u1", "salt")
            rememberSearch("u2", "coast")
            rememberSearch(null, "tide")
        }
        signOutOf(offlineSessions(), tokens, FakeDeviceData(), explore).signOut()
        assertThat(explore.recentsNow("u1")).isEmpty()
        assertThat(explore.recentsNow("u2")).containsExactly("coast")
        assertThat(explore.recentsNow(null)).containsExactly("tide")
    }

    /** Seam 504 D2 — a remembered sign-out keeps the report's words, the account's own. */
    @Test
    fun aRememberedSignOutKeepsTheReportWords() = runTest {
        val tokens = FakeTokenStore().apply { save(AuthTokens("a", "r", "u1")) }
        val words = ReportWords().apply {
            keep("u1", "The seal said no.")
            keep("u2", "Mine.")
        }
        signOutOf(offlineSessions(), tokens, FakeDeviceData(), reportWords = words).signOut()
        assertThat(words.of("u1")).isEqualTo("The seal said no.")
        assertThat(words.of("u2")).isEqualTo("Mine.")
    }

    /** SignOutConfirm.md:21, seam 504 D2 — `Erase them and sign out` erases the leaver's words only. */
    @Test
    fun aDontRememberSignOutErasesTheLeavingAccountsReportWords() = runTest {
        val tokens = FakeTokenStore().apply { save(AuthTokens("a", "r", "u1")) }
        identity.forgetOnSignOut = true
        val words = ReportWords().apply {
            keep("u1", "The seal said no.")
            keep("u2", "Mine.")
        }
        signOutOf(offlineSessions(), tokens, FakeDeviceData(), reportWords = words).signOut()
        assertThat(words.of("u1")).isEmpty()
        assertThat(words.of("u2")).isEqualTo("Mine.")
    }

    /** EraseConfirm.md:21 — erasing everything takes every account's report words. */
    @Test
    fun eraseEverythingErasesEveryAccountsReportWords() = runTest {
        val tokens = FakeTokenStore().apply { save(AuthTokens("a", "r", "u1")) }
        val words = ReportWords().apply {
            keep("u1", "The seal said no.")
            keep("u2", "Mine.")
        }
        signOutOf(offlineSessions(), tokens, FakeDeviceData(), reportWords = words).eraseEverything()
        assertThat(words.of("u1")).isEmpty()
        assertThat(words.of("u2")).isEmpty()
    }

    @Test
    fun signOutPurgesTheAccountThatOptedOut() = runTest {
        val tokens = FakeTokenStore().apply { save(AuthTokens("a", "r", "u1")) }
        identity.seed = ActorKey.generate().seed()
        identity.pendingBlob = byteArrayOf(7)
        identity.stancePadTaught = true
        identity.forgetOnSignOut = true
        signOutOf(offlineSessions(), tokens, FakeDeviceData()).signOut()
        assertThat(tokens.current()).isNull()
        assertThat(identity.seed).isNull()
        assertThat(identity.pendingBlob).isNull()
        assertThat(identity.stancePadTaught).isFalse()
        assertThat(identity.handshakes).isEmpty()
        // The explicit path clears the whole custody set, draft included.
        assertThat(identity.custodyPurges).isEqualTo(1)
    }

    /**
     * The person's own sign-out on this phone is unchanged by the remote rule
     * (jakob 2026-12-03): a ticked box erases a backed key, and nothing locks.
     */
    @Test
    fun theOwnSignOutStillErasesABackedKeyAndLocksNothing() = runTest {
        val tokens = FakeTokenStore().apply { save(AuthTokens("a", "r", "u1")) }
        locks.sessionAccount = "u1"
        identity.seed = ActorKey.generate().seed()
        identity.keyBacked = true
        identity.forgetOnSignOut = true
        custody.forget += "u1"
        custody.holdLock("u1", com.cogra.domain.store.HeldLock("lock-1", ByteArray(32)))
        signOutOf(offlineSessions(), tokens, FakeDeviceData()).signOut()
        assertThat(identity.seed).isNull()
        assertThat(identity.custodyPurges).isEqualTo(1)
        assertThat(custody.isLocked("u1")).isFalse()
        assertThat(custody.lockId("u1")).isNull()
    }

    @Test
    fun aForgottenSignOutDiscardsTheLockBeforeItPurges() = runTest {
        val tokens = FakeTokenStore().apply { save(AuthTokens("a", "r", "u1")) }
        locks.sessionAccount = "u1"
        identity.forgetOnSignOut = true
        DeviceLock(custody, tokens, locks).ensureHeld("u1")
        val id = custody.lockId("u1")!!
        signOutOf(offlineSessions(), tokens, FakeDeviceData()).signOut()
        assertThat(locks.rows).doesNotContainKey(id)
        assertThat(custody.lockId("u1")).isNull()
    }

    @Test
    fun `erase_discards_the_device_lock`() = runTest {
        val tokens = FakeTokenStore().apply { save(AuthTokens("a", "r", "u1")) }
        locks.sessionAccount = "u1"
        DeviceLock(custody, tokens, locks).ensureHeld("u1")
        val id = custody.lockId("u1")!!
        signOutOf(offlineSessions(), tokens, FakeDeviceData()).eraseEverything()
        assertThat(locks.rows).doesNotContainKey(id)
    }

    /**
     * The remote path never purges an only copy (sign-out-custody §3.6): a
     * forget account holding its lock is LOCKED. The pins over the real
     * stores are `LockCustodyStoreTest`'s.
     */
    @Test
    fun theRemoteEndLocksAForgetAccountHoldingItsLock() = runTest {
        val tokens = FakeTokenStore().apply { save(AuthTokens("a", "r", "u1")) }
        custody.forget += "u1"
        custody.custodyOf("u1")["key-seed"] = byteArrayOf(1)
        custody.holdLock("u1", com.cogra.domain.store.HeldLock("lock-1", ByteArray(32)))
        assertThat(EndLocalSession(custody, tokens).end()).isEqualTo(LocalSessionEnd.LOCKED)
        assertThat(tokens.current()).isNull()
        assertThat(custody.custodyOf("u1")).isEmpty()
        assertThat(custody.isLocked("u1")).isTrue()
        assertThat(custody.isLockPending("u1")).isFalse()
    }

    @Test
    fun theBackedFlagFollowsTheKeysBackup() = runTest {
        val backup = ceremony.mintWithCode()
        assertThat(identity.keyBacked).isFalse()
        assertThat(ceremony.confirmBackup(backup)).isEqualTo(CeremonyBackup.BACKED_UP)
        assertThat(identity.keyBacked).isTrue()
        // A fresh key has no backup until one uploads.
        ceremony.confirmDecline(ceremony.mintDeclined())
        assertThat(identity.keyBacked).isFalse()
    }

    @Test
    fun aRestoreIsBackedAndATickedRestoreObtainsItsLock() = runTest {
        val seed = ActorKey.generate().seed()
        val code = RecoveryCode.generate()
        account.served = sealKeyBackup(seed, code)
        restoreTokens.save(AuthTokens("token-u1", "r", "u1"))
        locks.sessionAccount = "u1"
        val restorer = restorer()
        restorer.restore(code.display(), forgetOnSignOut = true)
        assertThat(identity.keyBacked).isTrue()
        assertThat(custody.heldLock("u1")).isNotNull()
    }
}
