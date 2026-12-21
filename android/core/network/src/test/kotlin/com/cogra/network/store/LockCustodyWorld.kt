// The device lock's test world (sign-out-custody slice L2): the REAL stores
// on a JVM Preferences DataStore with a fake cipher, the domain engine over
// them, and an in-memory server that plays issue / release / discard as
// `crates/api` does — shared by the device lock's suites in this package.

package com.cogra.network.store

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import com.cogra.crypto.ActorKey
import com.cogra.crypto.Family
import com.cogra.crypto.NodeId
import com.cogra.crypto.Proposal
import com.cogra.crypto.StructuralBody
import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.compose.ComposeDraft
import com.cogra.domain.compose.DraftBodyKind
import com.cogra.domain.identity.DeviceLock
import com.cogra.domain.identity.EndLocalSession
import com.cogra.domain.identity.SignInLeg
import com.cogra.domain.identity.ensureHeld
import com.cogra.domain.repo.DeviceLockRepository
import com.cogra.domain.repo.IssuedLock
import com.cogra.domain.testing.FakeDeviceLockRepository
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.Flow
import java.io.File
import java.io.IOException
import java.security.GeneralSecurityException

internal const val A = "11111111-1111-4111-8111-111111111111"
internal const val B = "22222222-2222-4222-8222-222222222222"
internal const val PASSWORD = "correct horse battery"

/**
 * Invertible and visibly not a no-op, as `StoresTest`'s — and failing as
 * Tink's `Aead.decrypt` does (GeneralSecurityException) for bytes it did not
 * seal, and for everything while [failing] (a Keystore fault).
 */
internal class MarkingCipher : StoreCipher {
    var failing = false

    override fun seal(plaintext: ByteArray): ByteArray =
        byteArrayOf(0x5A) + plaintext.map { (it.toInt() xor 0x55).toByte() }.toByteArray()

    override fun open(sealed: ByteArray): ByteArray {
        if (failing) throw GeneralSecurityException("keystore unavailable")
        if (sealed[0] != 0x5A.toByte()) throw GeneralSecurityException("not sealed by this cipher")
        return sealed.drop(1).map { (it.toInt() xor 0x55).toByte() }.toByteArray()
    }
}

/** Counts the transactions a store commits — `edit` is `updateData`. */
internal class EditCounter(private val inner: DataStore<Preferences>) : DataStore<Preferences> {
    var edits = 0

    override val data: Flow<Preferences> get() = inner.data

    override suspend fun updateData(transform: suspend (t: Preferences) -> Preferences): Preferences {
        edits++
        return inner.updateData(transform)
    }
}

/**
 * One call that waits where a real one can: armed by [holdNext], the next
 * call says [reached] and goes on only at [release] — so a test runs another
 * writer exactly inside that window, the same way on every run.
 */
internal class HeldBack {
    private var armed = false
    private val answer = CompletableDeferred<Unit>()
    val reached = CompletableDeferred<Unit>()

    fun holdNext() {
        armed = true
    }

    fun release() {
        answer.complete(Unit)
    }

    suspend fun pass() {
        if (!armed) return
        armed = false
        reached.complete(Unit)
        answer.await()
    }
}

/** The server with an issue or a release answer that can be held back (a slow network). */
internal class HeldBackIssue(private val inner: FakeDeviceLockRepository) : DeviceLockRepository by inner {
    val hold = HeldBack()
    val releaseHold = HeldBack()

    override suspend fun issue(accessToken: String?): Outcome<IssuedLock> {
        hold.pass()
        return inner.issue(accessToken)
    }

    override suspend fun release(lock: String, password: String, accessToken: String?): Outcome<ByteArray> {
        releaseHold.pass()
        return inner.release(lock, password, accessToken)
    }
}

/**
 * A store whose next transaction can be held back before it reads anything,
 * and whose disk can fail (`updateData` throws IOException, as DataStore
 * documents for a read or write fault).
 */
internal class HeldBackEdit(private val inner: DataStore<Preferences>) : DataStore<Preferences> {
    val hold = HeldBack()
    var diskFails = false

    override val data: Flow<Preferences> get() = inner.data

    override suspend fun updateData(transform: suspend (t: Preferences) -> Preferences): Preferences {
        hold.pass()
        if (diskFails) throw IOException("disk read failed")
        return inner.updateData(transform)
    }
}

/** The real stores on a JVM DataStore, the engine over them, and the in-memory server. */
internal class LockCustodyWorld(scope: CoroutineScope, folder: File) {
    val counter = EditCounter(
        PreferenceDataStoreFactory.create(scope = scope) { File(folder, "test.preferences_pb") },
    )
    val edits = HeldBackEdit(counter)
    val cipher = MarkingCipher()
    val encrypted = EncryptedStore(edits, cipher)
    val tokens = TokenStoreImpl(encrypted)
    val identity = IdentityStoreImpl(encrypted, tokens)
    val custody = LockCustodyStoreImpl(encrypted)
    val drafts = ComposeDraftStoreImpl(encrypted, tokens)
    val seals = SealedDraftStoreImpl(encrypted, tokens)
    val server = FakeDeviceLockRepository().apply {
        passwords[A] = PASSWORD
        passwords[B] = PASSWORD
    }
    val issues = HeldBackIssue(server)
    val engine = DeviceLock(custody, tokens, issues)
    val endLocal = EndLocalSession(custody, tokens)

    suspend fun signIn(account: String) {
        tokens.save(AuthTokens("token-$account", "r-$account", account))
        server.sessionAccount = account
    }

    /** The sign-in's leg, then the pair stored when it is ready — LogIn's order. */
    suspend fun signInAgain(account: String, forget: Boolean, password: String = PASSWORD): SignInLeg {
        val leg = engine.signIn(account, password, "token-$account", forget)
        if (leg.ready) signIn(account)
        return leg
    }
}

internal fun proposalOf(actor: ActorKey) = Proposal(
    body = StructuralBody(
        author = actor.address(),
        seq = 1u,
        family = Family.OPINION,
        middle = null,
        target = NodeId.parse("prof:bob"),
        pD = 0.5,
        pI = 0.1,
        settlementRef = null,
        license = null,
        assertedParents = emptyList(),
    ),
    payload = ByteArray(0),
    deps = emptyList(),
)

/**
 * A signed-in "don't remember" account with its whole custody set: a key
 * (backed or not), a pending blob, a handshake, a flag, a sealed copy and
 * a working draft — and, unless told otherwise, a held lock.
 */
internal suspend fun LockCustodyWorld.forgetAccount(
    account: String,
    backed: Boolean = false,
    holdLock: Boolean = true,
): ByteArray {
    signIn(account)
    val actor = ActorKey.generate()
    identity.saveActorSeed(actor.seed())
    identity.setKeyBacked(backed)
    identity.savePendingBackupBlob(byteArrayOf(9))
    identity.saveHandshake("w1", actor.preSign(proposalOf(actor)))
    identity.markStancePadTaught()
    identity.setForgetOnSignOut(true)
    seals.seal(ComposeDraft(bodyKind = DraftBodyKind.Words, body = "sealed post"), "node-1", listOf("write-1"))
    drafts.save(ComposeDraft(bodyKind = DraftBodyKind.Words, body = "half a thought"))
    if (holdLock) assertThat(engine.ensureHeld(account)).isTrue()
    return actor.seed()
}

/** Every plaintext name of the account's custody set, as the store holds them. */
internal suspend fun LockCustodyWorld.plaintextCustody(account: String): Set<String> =
    encrypted.names("acct:$account:") + encrypted.names("compose_draft:$account") +
        encrypted.names("compose_sealed:$account:")
