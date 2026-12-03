// The key slot's clear (KeyCeremony's approved-meanwhile roll-back on a
// device that held no key, RecoveryCode.md:37): only the active account's
// slot empties, sealed values beside it stay.

package com.cogra.network.store

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import com.cogra.crypto.ActorKey
import com.cogra.domain.AuthTokens
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/** Invertible and visibly not a no-op. */
private class SeedCipher : StoreCipher {
    override fun seal(plaintext: ByteArray): ByteArray = byteArrayOf(0x5A) + plaintext.map { (it + 7).toByte() }

    override fun open(sealed: ByteArray): ByteArray {
        check(sealed[0] == 0x5A.toByte()) { "not sealed by this cipher" }
        return sealed.drop(1).map { (it - 7).toByte() }.toByteArray()
    }
}

class ActorSeedClearTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    private val store: EncryptedStore by lazy {
        val file = File(tmp.newFolder(), "test.preferences_pb")
        EncryptedStore(PreferenceDataStoreFactory.create(scope = scope) { file }, SeedCipher())
    }

    private val tokens by lazy { TokenStoreImpl(store) }

    private val identity by lazy { IdentityStoreImpl(store, tokens) }

    @After
    fun tearDown() {
        scope.cancel()
    }

    private suspend fun signIn(account: String) = tokens.save(AuthTokens("a-$account", "r-$account", account))

    @Test
    fun clearingTheSeedEmptiesOnlyTheActiveAccountsSlot() = runTest {
        val seedA = ActorKey.generate().seed()
        signIn("account-a")
        identity.saveActorSeed(seedA)
        signIn("account-b")
        identity.saveActorSeed(ActorKey.generate().seed())
        identity.savePendingBackupBlob(byteArrayOf(7, 8))

        identity.clearActorSeed()

        assertThat(identity.actorSeed()).isNull()
        assertThat(identity.pendingBackupBlob()).isEqualTo(byteArrayOf(7, 8))
        signIn("account-a")
        assertThat(identity.actorSeed()).isEqualTo(seedA)
    }

    @Test
    fun clearingWithoutASessionDropsNothing() = runTest {
        val seed = ActorKey.generate().seed()
        signIn("account-a")
        identity.saveActorSeed(seed)
        tokens.clear()

        identity.clearActorSeed()

        signIn("account-a")
        assertThat(identity.actorSeed()).isEqualTo(seed)
    }
}
