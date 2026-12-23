// What the key slot answers about itself (DeleteAccount.md:73, :75): a key
// that opens, none, or one that is stored and will not open, over the real
// EncryptedStore. The key's bytes are never put into an assertion that
// would print them.

package com.cogra.network.store

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import com.cogra.crypto.ActorKey
import com.cogra.domain.store.ActorSeedState
import com.google.common.truth.Truth.assertThat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.IOException
import java.util.Base64

class ActorSeedStateTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    @After
    fun tearDown() {
        scope.cancel()
    }

    private val w by lazy { LockCustodyWorld(scope, tmp.newFolder()) }

    private suspend fun keepsAKey(account: String) {
        w.signIn(account)
        w.identity.saveActorSeed(ActorKey.generate().seed())
    }

    private suspend fun raw(name: String): String? = w.counter.data.first()[stringPreferencesKey(name)]

    /** The one record [name] refuses to open; every other still does. */
    private suspend fun spoil(name: String) {
        w.counter.edit { it[stringPreferencesKey(name)] = Base64.getEncoder().encodeToString(byteArrayOf(0, 1)) }
    }

    @Test
    fun `a key that opens, none, and one that will not open are three answers`() = runTest {
        w.signIn(A)
        assertThat(w.identity.actorSeedState()).isEqualTo(ActorSeedState.ABSENT)

        keepsAKey(A)
        assertThat(w.identity.actorSeedState()).isEqualTo(ActorSeedState.PRESENT)

        val sealed = checkNotNull(raw(OWN))
        spoil(OWN)
        assertThat(w.identity.actorSeedState()).isEqualTo(ActorSeedState.UNREADABLE)
        // The plain read cannot say it.
        assertThat(w.identity.actorSeed() == null).isTrue()

        // The fault passes: the key was here all along.
        w.counter.edit { it[stringPreferencesKey(OWN)] = sealed }
        assertThat(w.identity.actorSeedState()).isEqualTo(ActorSeedState.PRESENT)
    }

    @Test
    fun `only the active account's own slot answers`() = runTest {
        keepsAKey(A)
        spoil(OWN)

        w.signIn(B)
        assertThat(w.identity.actorSeedState()).isEqualTo(ActorSeedState.ABSENT)
        w.tokens.clear()
        assertThat(w.identity.actorSeedState()).isEqualTo(ActorSeedState.ABSENT)
    }

    @Test
    fun `asking changes nothing in the store`() = runTest {
        keepsAKey(A)
        w.encrypted.put(FLAT, ActorKey.generate().seed())
        val both = w.counter.data.first()
        w.identity.actorSeedState()
        // Compared without printing: the records are sealed keys.
        assertThat(w.counter.data.first() == both).isTrue()

        w.encrypted.remove(OWN)
        val legacyAlone = w.counter.data.first()
        val edits = w.counter.edits
        w.identity.actorSeedState()
        assertThat(w.counter.data.first() == legacyAlone).isTrue()
        assertThat(w.counter.edits).isEqualTo(edits)
        assertThat(raw(FLAT) != null && raw(OWN) == null).isTrue()
    }

    @Test
    fun `an unopenable key stays where it is and marks the loss as every read does`() = runTest {
        keepsAKey(A)
        spoil(OWN)
        val before = raw(OWN)

        w.identity.actorSeedState()

        assertThat(raw(OWN) == before).isTrue()
        assertThat(StorageHealthImpl(w.counter).storageLost.first()).isTrue()
    }

    /** A record from before accounts had slots: answered as the plain read would, and not adopted by asking. */
    @Test
    fun `a legacy key counts where it opens and stays unadopted`() = runTest {
        w.signIn(A)
        w.encrypted.put(FLAT, ActorKey.generate().seed())
        assertThat(w.identity.actorSeedState()).isEqualTo(ActorSeedState.PRESENT)
        assertThat(raw(OWN) == null).isTrue()
        assertThat(w.identity.actorSeed() != null).isTrue()
        assertThat(w.identity.actorSeedState()).isEqualTo(ActorSeedState.PRESENT)
    }

    @Test
    fun `a legacy key that will not open is no account's`() = runTest {
        w.signIn(A)
        spoil(FLAT)
        assertThat(w.identity.actorSeedState()).isEqualTo(ActorSeedState.ABSENT)
        assertThat(w.identity.actorSeed() == null).isTrue()
    }

    /** Storage that cannot be read at all is no answer about the key: it throws, as the plain read does. */
    @Test
    fun `a store that cannot be read throws`() = runTest {
        val broken = EncryptedStore(
            object : DataStore<Preferences> {
                override val data: Flow<Preferences> = flow { throw IOException("disk") }

                override suspend fun updateData(transform: suspend (t: Preferences) -> Preferences): Preferences =
                    throw IOException("disk")
            },
            MarkingCipher(),
        )
        val identity = IdentityStoreImpl(broken, TokenStoreImpl(broken))

        val thrown = runCatching { identity.actorSeedState() }.exceptionOrNull()

        assertThat(thrown).isInstanceOf(IOException::class.java)
    }

    private companion object {
        const val FLAT = "actor_seed"
        const val OWN = "acct:$A:actor_seed"
    }
}
