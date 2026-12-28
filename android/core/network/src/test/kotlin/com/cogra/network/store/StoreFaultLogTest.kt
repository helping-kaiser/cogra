// What the stores write down when a value will not open or decode: the kind of
// value and the fault's classes, never whose value it is nor a word of it. A
// JSON parser's message quotes its input, and a stored name carries the account.

package com.cogra.network.store

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import com.cogra.domain.CograLog
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.io.IOException

private const val SECRET = "topsecret"

/** Fails for every value, its message carrying what it was handed. */
private class QuotingCipher(private val inner: StoreCipher) : StoreCipher {
    override fun seal(plaintext: ByteArray): ByteArray = inner.seal(plaintext)

    override fun open(sealed: ByteArray): ByteArray = throw IOException(inner.open(sealed).decodeToString())
}

class StoreFaultLogTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    /** The message and the cause's own text, as a sink prints them. */
    private val lines = mutableListOf<String>()

    @Before
    fun listen() {
        CograLog.install { _, message, cause -> lines += message + (cause?.toString() ?: "") }
    }

    @After
    fun tearDown() {
        CograLog.uninstall()
        scope.cancel()
    }

    @Test
    fun aValueThatWillNotDecodeIsNamedByItsKindAndTheFaultsClassAlone() = runTest {
        val w = LockCustodyWorld(scope, tmp.newFolder())
        w.signIn(A)
        val damaged = """{"$SECRET": $SECRET""".encodeToByteArray()
        val reads = listOf<Triple<String, String, suspend () -> Any?>>(
            Triple("kept_picks", keptPicksKey(A)) { KeptPickStoreImpl(w.encrypted, w.tokens).list() },
            Triple("didnt_sign", didntSignKey(A)) { DidntSignStoreImpl(w.encrypted, w.tokens).entries(A) },
            Triple("feed_filter", "feed_default:$A") { ReaderDefaultStoreImpl(w.encrypted).watch(A).first() },
            Triple("feed_filter", "feed_filter:$A") { CommittedFilterStoreImpl(w.encrypted).committed(A) },
            Triple("compose_draft", composeDraftKey(A)) { w.drafts.draft() },
            Triple("compose_sealed", "${composeSealedPrefix(A)}$SECRET") { w.seals.sealed() },
        )
        for ((kind, name, read) in reads) {
            w.encrypted.put(name, damaged)
            lines.clear()
            read()
            assertWithMessage(kind).that(lines).isNotEmpty()
            lines.forEach {
                assertThat(it).matches("a stored value of kind $kind would not decode: [A-Za-z]+( by [A-Za-z]+)*")
            }
        }
        assertNothingPrivate()
    }

    /** The bare list an earlier build wrote reads on the second try, which is no fault to write down. */
    @Test
    fun theOlderShapeOfTheDidntSignRowsIsNotWrittenDownAsAFault() = runTest {
        val w = LockCustodyWorld(scope, tmp.newFolder())
        w.encrypted.put(didntSignKey(A), "[]".encodeToByteArray())
        assertThat(DidntSignStoreImpl(w.encrypted, w.tokens).entries(A)).isEmpty()
        assertThat(lines).isEmpty()
    }

    @Test
    fun aValueThatWillNotOpenIsNamedByItsKindAndTheFaultsClassAlone() = runTest {
        val file = File(tmp.newFolder(), "test.preferences_pb")
        val dataStore = PreferenceDataStoreFactory.create(scope = scope) { file }
        val store = EncryptedStore(dataStore, QuotingCipher(MarkingCipher()))
        val kinds = mapOf(
            "session_tokens" to "session_tokens",
            keptPicksKey(A) to "kept_picks",
            "acct:$A:actor_seed" to "actor_seed",
            "acct:$A:handshake:$SECRET" to "handshake",
            "locked:$A:acct:$A:actor_seed" to "locked",
        )
        for ((name, kind) in kinds) {
            store.put(name, SECRET.encodeToByteArray())
            lines.clear()
            assertThat(store.read(name)).isEqualTo(StoredValue.Unreadable)
            assertThat(lines).containsExactly("a stored value of kind $kind would not open: IOException")
        }
        assertNothingPrivate()
    }

    /** The read inside an edit drops the fault too, and says so in the same words. */
    @Test
    fun theReadInsideAnEditIsWrittenDownAlike() = runTest {
        val w = LockCustodyWorld(scope, tmp.newFolder())
        w.encrypted.put(keptPicksKey(A), SECRET.encodeToByteArray())
        w.cipher.failing = true
        w.encrypted.edit { assertThat(get(keptPicksKey(A))).isNull() }
        assertThat(lines).containsExactly("a stored value of kind kept_picks would not open: GeneralSecurityException")
    }

    private fun assertNothingPrivate() {
        assertThat(lines.joinToString()).doesNotContain(SECRET)
        assertThat(lines.joinToString()).doesNotContain(A)
    }
}
