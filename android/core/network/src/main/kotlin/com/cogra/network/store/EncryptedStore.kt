// The at-rest encryption layer: values sealed by a Tink AEAD whose
// master key lives in the Android Keystore, persisted as base64 strings
// in a Preferences DataStore (android/CLAUDE.md "Auth / tokens").
// Crypto rides behind [StoreCipher] so every store tests with a fake;
// the Keystore-backed path is device-only by nature and carries only
// the hand test.

package com.cogra.network.store

import android.content.Context
import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.MutablePreferences
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import com.cogra.domain.CograLog
import com.cogra.domain.faultClasses
import com.google.crypto.tink.Aead
import com.google.crypto.tink.KeyTemplates
import com.google.crypto.tink.aead.AeadConfig
import com.google.crypto.tink.integration.android.AndroidKeysetManager
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.MessageDigest
import java.util.Base64
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.map

/** Seals and opens store values; the fake in tests, Tink in production. */
interface StoreCipher {
    fun seal(plaintext: ByteArray): ByteArray

    fun open(sealed: ByteArray): ByteArray
}

/**
 * The production cipher: an AES-256-GCM Tink keyset wrapped by an
 * Android-Keystore master key, per Tink's documented Android
 * integration.
 */
class TinkStoreCipher(private val context: Context) : StoreCipher {
    private val aead: Aead by lazy {
        AeadConfig.register()
        AndroidKeysetManager.Builder()
            .withSharedPref(context, "cogra_keyset", "cogra_keyset_prefs")
            .withKeyTemplate(KeyTemplates.get("AES256_GCM"))
            .withMasterKeyUri("android-keystore://cogra_master_key")
            .build()
            .keysetHandle
            .getPrimitive(Aead::class.java)
    }

    override fun seal(plaintext: ByteArray): ByteArray = aead.encrypt(plaintext, EMPTY_AAD)

    override fun open(sealed: ByteArray): ByteArray = aead.decrypt(sealed, EMPTY_AAD)

    private companion object {
        val EMPTY_AAD = ByteArray(0)
    }
}

/**
 * What one named value reads as. Absent and unopenable are the same
 * thing to most callers — [EncryptedStore.get] collapses them — and a
 * different thing to a caller whose fallback is acting as somebody
 * else: the session read tells them apart.
 */
sealed interface StoredValue {
    class Present(val bytes: ByteArray) : StoredValue

    data object Absent : StoredValue

    data object Unreadable : StoredValue
}

private const val TAG = "SecureStore"

/**
 * What kind of value [name] holds, without whose it is: a name is `kind`,
 * `kind:<account>...` or `acct:<account>:kind...`, and the account and
 * whatever follows the kind never reach the log.
 */
private fun kindOf(name: String): String {
    val parts = name.split(':')
    return if ("${parts[0]}:" == LockCustodyStoreImpl.ACCT_PREFIX) parts.getOrElse(2) { "acct" } else parts[0]
}

private fun logUnopened(name: String, fault: Exception) {
    CograLog.w(TAG) { "a stored value of kind ${kindOf(name)} would not open: ${fault.faultClasses()}" }
}

/** A stored value of [kind] opened and did not decode. Classes only: a parser's message quotes the stored text. */
internal fun logUndecodable(kind: String, fault: Exception) {
    CograLog.w(TAG) { "a stored value of kind $kind would not decode: ${fault.faultClasses()}" }
}

/** Named encrypted values over one Preferences DataStore. */
class EncryptedStore(
    private val dataStore: DataStore<Preferences>,
    private val cipher: StoreCipher,
) {
    suspend fun put(name: String, value: ByteArray) {
        val sealed = Base64.getEncoder().encodeToString(cipher.seal(value))
        dataStore.edit { it[stringPreferencesKey(name)] = sealed }
    }

    /**
     * The value, or null for either "not there" and "could not be
     * opened" — the read for callers who treat the two alike.
     *
     * Like every read here it suspends until the DataStore has finished
     * its first load: the store answers what it holds, never "nothing
     * yet".
     */
    suspend fun get(name: String): ByteArray? = (read(name) as? StoredValue.Present)?.bytes

    /** The same read, keeping absent and unopenable apart. */
    suspend fun read(name: String): StoredValue = openOrMark(dataStore.data.first(), name)

    suspend fun remove(name: String) {
        dataStore.edit { it.remove(stringPreferencesKey(name)) }
    }

    /**
     * Removes every value whose name [matches], in ONE `DataStore.edit`
     * — the documented atomic read-modify-write — so a purge either
     * happened whole or not at all. A loop of [remove]s commits each name
     * on its own, and a process death between two of them leaves an
     * account half-cleared (custody packet F3).
     *
     * The names are chosen inside the same transaction they are removed
     * in, so a value written concurrently cannot slip between the read
     * and the removal.
     */
    suspend fun removeAll(matches: (String) -> Boolean) {
        dataStore.edit { prefs ->
            prefs.asMap().keys
                .filter { matches(it.name) }
                .toList()
                .forEach { prefs.remove(it) }
        }
    }

    /**
     * Several presence checks, puts and removals as ONE `DataStore.edit`
     * — the documented atomic read-modify-write — for a change that must
     * happen whole or not at all across more than one name (the sealed
     * draft: the copy is written and the working draft dropped together).
     */
    suspend fun edit(block: Editor.() -> Unit) {
        dataStore.edit { prefs -> Editor(prefs).block() }
    }

    /** The names one [edit] may touch, inside its transaction. */
    inner class Editor internal constructor(private val prefs: MutablePreferences) {
        operator fun contains(name: String): Boolean = stringPreferencesKey(name) in prefs

        /**
         * The value as this transaction sees it, or null when it is absent or
         * will not open. A caller that must not lose an unopenable value
         * checks [contains] as well: null alone does not say which.
         */
        fun get(name: String): ByteArray? {
            val sealed = prefs[stringPreferencesKey(name)] ?: return null
            return try {
                cipher.open(Base64.getDecoder().decode(sealed))
            } catch (e: GeneralSecurityException) {
                logUnopened(name, e)
                null
            } catch (e: IllegalArgumentException) {
                logUnopened(name, e)
                null
            }
        }

        /** Every name in this transaction that starts with [prefix]. */
        fun names(prefix: String): List<String> =
            prefs.asMap().keys.map { it.name }.filter { it.startsWith(prefix) }

        fun put(name: String, value: ByteArray) {
            prefs[stringPreferencesKey(name)] = Base64.getEncoder().encodeToString(cipher.seal(value))
        }

        fun remove(name: String) {
            prefs.remove(stringPreferencesKey(name))
        }

        /**
         * Marks the loss of [name]'s value, once for the value as it stands
         * sealed: it stays in place, so every later read meets it again, and
         * the shell's notice is a one-time one. What was told is known by a
         * digest of the ciphertext, which names no account and no content.
         */
        fun markLostOnce(name: String) {
            val sealed = prefs[stringPreferencesKey(name)] ?: return
            val digest = MessageDigest.getInstance("SHA-256").digest(sealed.encodeToByteArray())
            val told = prefs[STORAGE_LOSS_TOLD_KEY].orEmpty()
            val loss = Base64.getEncoder().encodeToString(digest)
            if (loss in told) return
            prefs[STORAGE_LOSS_TOLD_KEY] = told + loss
            prefs[STORAGE_LOST_KEY] = true
        }
    }

    fun watch(name: String): Flow<ByteArray?> = dataStore.data.map { prefs ->
        (openOrMark(prefs, name) as? StoredValue.Present)?.bytes
    }

    /**
     * A value that cannot be opened (master-key loss, tampering) is
     * never fatal here: the ciphertext stays in place in case the
     * failure is transient, and the loss is marked for the shell to
     * surface ([markStorageLost]). What the caller does with the
     * failure is the caller's own call.
     */
    private suspend fun openOrMark(prefs: Preferences, name: String): StoredValue {
        val sealed = prefs[stringPreferencesKey(name)] ?: return StoredValue.Absent
        return try {
            StoredValue.Present(cipher.open(Base64.getDecoder().decode(sealed)))
        } catch (e: GeneralSecurityException) {
            logUnopened(name, e)
            markStorageLost()
            StoredValue.Unreadable
        } catch (e: IOException) {
            logUnopened(name, e)
            markStorageLost()
            StoredValue.Unreadable
        } catch (e: IllegalArgumentException) {
            logUnopened(name, e)
            markStorageLost()
            StoredValue.Unreadable
        }
    }

    /** Also the domain stores' mark for a value that decodes to garbage. */
    suspend fun markStorageLost() {
        dataStore.edit { if (it[STORAGE_LOST_KEY] != true) it[STORAGE_LOST_KEY] = true }
    }

    suspend fun names(prefix: String): Set<String> =
        dataStore.data.first().asMap().keys
            .map { it.name }
            .filter { it.startsWith(prefix) }
            .toSet()
}
