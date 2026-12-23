// The kept picks at rest (PadKeyAbsent.md:31-:39): per account, sealed, one
// per target and family, kept in the order they were made, surviving a fresh
// store over the same file (a restart), and cleared with the draft by the
// explicit sign-out's purge.

package com.cogra.network.store

import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.stringPreferencesKey
import com.cogra.domain.AuthTokens
import com.cogra.domain.stance.KeptFamily
import com.cogra.domain.stance.StanceKind
import com.cogra.domain.stance.StancePair
import com.cogra.domain.stance.StanceTarget
import com.google.common.truth.Truth.assertThat
import com.google.common.truth.Truth.assertWithMessage
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File

/** Invertible and visibly not a no-op. */
private class KeptPickCipher : StoreCipher {
    override fun seal(plaintext: ByteArray): ByteArray = byteArrayOf(0x5A) + plaintext.map { (it + 3).toByte() }

    override fun open(sealed: ByteArray): ByteArray {
        check(sealed[0] == 0x5A.toByte()) { "not sealed by this cipher" }
        return sealed.drop(1).map { (it - 3).toByte() }.toByteArray()
    }
}

class KeptPickStoreTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    private val file by lazy { File(tmp.newFolder(), "test.preferences_pb") }

    private val dataStore by lazy { PreferenceDataStoreFactory.create(scope = scope) { file } }

    private val store: EncryptedStore by lazy { EncryptedStore(dataStore, KeptPickCipher()) }

    private val health by lazy { StorageHealthImpl(dataStore) }

    private val tokens by lazy { TokenStoreImpl(store) }

    private val kept by lazy { KeptPickStoreImpl(store, tokens).also { it.now = { 1_000L } } }

    private val post = StanceTarget.Node("post-1")
    private val topic = StanceTarget.Topic("saltmaps")

    @After
    fun tearDown() {
        scope.cancel()
    }

    private suspend fun signIn(account: String) = tokens.save(AuthTokens("a-$account", "r-$account", account))

    @Test
    fun nobodySignedInKeepsNothing() = runTest {
        kept.keep(post, StancePair(0.3, 0.2), KeptFamily.OPINION, StanceKind.POST)
        assertThat(kept.list()).isEmpty()
        assertThat(kept.watch().first()).isEmpty()
    }

    @Test
    fun aPickKeptOnTheSameTargetReplacesTheOldOneAndSeveralWaitInTheirOrder() = runTest {
        signIn("acct-1")
        kept.keep(post, StancePair(0.1, 0.1), KeptFamily.OPINION, StanceKind.POST)
        kept.keep(topic, StancePair(0.6, 0.35), KeptFamily.OPINION, StanceKind.TOPIC)
        kept.keep(post, StancePair(0.55, 0.2), KeptFamily.OPINION, StanceKind.POST)

        val picks = kept.list()
        assertThat(picks.map { it.target }).containsExactly(topic, post).inOrder()
        assertThat(picks.last().pick).isEqualTo(StancePair(0.55, 0.2))
        // Kept in the same millisecond, still strictly after.
        assertThat(picks.map { it.keptAt }).isInStrictOrder()
    }

    @Test
    fun aFamilyKeepsItsOwnPickBesideAnOpinionOnTheSameTarget() = runTest {
        signIn("acct-1")
        val person = StanceTarget.Node("user-1")
        kept.keep(person, StancePair(0.1, 0.1), KeptFamily.OPINION, StanceKind.PERSON)
        kept.keep(person, StancePair(0.3, 0.2), KeptFamily.VOUCH_BACK, StanceKind.PERSON)
        assertThat(kept.list().map { it.family }).containsExactly(KeptFamily.OPINION, KeptFamily.VOUCH_BACK)

        kept.drop(listOf(person), KeptFamily.VOUCH_BACK)
        assertThat(kept.list().map { it.family }).containsExactly(KeptFamily.OPINION)
    }

    @Test
    fun thePicksSurviveARestartSealedAndPerAccount() = runTest {
        signIn("acct-1")
        kept.keep(post, StancePair(-0.15, 0.15), KeptFamily.OPINION, null)

        // The value at rest is sealed, never the pair in the clear.
        val raw = file.readBytes().decodeToString()
        assertThat(raw).doesNotContain("post-1")

        val again = KeptPickStoreImpl(store, tokens)
        assertThat(again.list().single().pick).isEqualTo(StancePair(-0.15, 0.15))
        assertThat(again.list().single().kind).isNull()

        signIn("acct-2")
        assertThat(again.list()).isEmpty()
    }

    @Test
    fun theExplicitSignOutsPurgeClearsThePicksWithTheDraft() = runTest {
        signIn("acct-1")
        kept.keep(post, StancePair(0.1, 0.1), KeptFamily.OPINION, StanceKind.POST)
        IdentityStoreImpl(store, tokens).purgeCustodySet()
        assertThat(kept.list()).isEmpty()
    }

    /**
     * docs/implementation/android.md "Degrade, never crash": a value that will
     * not decode reads as absent, stays where it is, and sets the storage-loss
     * mark, whatever shape the damage has.
     */
    @Test
    fun aDamagedValueReadsAsNoPicksStaysInPlaceAndMarksTheLoss() = runTest {
        DAMAGED.forEachIndexed { i, damaged ->
            val account = "acct-$i"
            signIn(account)
            store.put(keptPicksKey(account), damaged.encodeToByteArray())

            assertWithMessage(damaged).that(kept.list()).isEmpty()
            assertWithMessage(damaged).that(health.storageLost.first()).isTrue()
            assertWithMessage(damaged).that(store.get(keptPicksKey(account))?.decodeToString()).isEqualTo(damaged)
            health.acknowledge()
        }
    }

    @Test
    fun theLiveReadOfADamagedValueMarksTheLossToo() = runTest {
        signIn("acct-1")
        store.put(keptPicksKey("acct-1"), DAMAGED.first().encodeToByteArray())
        assertThat(kept.watch().first()).isEmpty()
        assertThat(health.storageLost.first()).isTrue()
    }

    /**
     * The notice is ONE-TIME (android.md, the same lines): the value stays in
     * place, so a later read, or a fresh store over the same file, must not
     * raise a loss the reader has already acknowledged. New damage is told anew.
     */
    @Test
    fun anAcknowledgedLossIsNotToldAgainUntilTheValueIsDamagedAnew() = runTest {
        signIn("acct-1")
        store.put(keptPicksKey("acct-1"), "not json".encodeToByteArray())
        kept.list()
        assertThat(health.storageLost.first()).isTrue()
        health.acknowledge()

        kept.list()
        kept.watch().first()
        KeptPickStoreImpl(store, tokens).list()
        assertThat(health.storageLost.first()).isFalse()

        store.put(keptPicksKey("acct-1"), "damaged anew".encodeToByteArray())
        kept.list()
        assertThat(health.storageLost.first()).isTrue()
    }

    /** A keep reads the list inside its own edit: what it replaces there is marked, though nothing read it before. */
    @Test
    fun aKeepOverADamagedValueMarksTheLossAndKeepsTheNewPick() = runTest {
        signIn("acct-1")
        store.put(keptPicksKey("acct-1"), "not json".encodeToByteArray())
        kept.keep(post, StancePair(0.1, 0.1), KeptFamily.OPINION, StanceKind.POST)
        assertThat(health.storageLost.first()).isTrue()
        assertThat(kept.list().map { it.target }).containsExactly(post)
    }

    @Test
    fun aKeepOverAValueThatWillNotOpenMarksTheLoss() = runTest {
        signIn("acct-1")
        dataStore.edit { it[stringPreferencesKey(keptPicksKey("acct-1"))] = "not base64!" }
        kept.keep(post, StancePair(0.1, 0.1), KeptFamily.OPINION, StanceKind.POST)
        assertThat(health.storageLost.first()).isTrue()
        assertThat(kept.list().map { it.target }).containsExactly(post)
    }

    /** A drop that read nothing takes nothing away: the damaged value stays, and is marked. */
    @Test
    fun aDropOverADamagedValueLeavesItInPlaceAndMarksTheLoss() = runTest {
        signIn("acct-1")
        store.put(keptPicksKey("acct-1"), "not json".encodeToByteArray())
        kept.drop(listOf(post), KeptFamily.OPINION)
        assertThat(store.get(keptPicksKey("acct-1"))?.decodeToString()).isEqualTo("not json")
        assertThat(health.storageLost.first()).isTrue()
    }

    /** Nothing kept, a readable list, and a row a newer build wrote are no loss of storage. */
    @Test
    fun anAbsentAReadableAndANewerBuildsValueMarkNoLoss() = runTest {
        signIn("acct-1")
        assertThat(kept.list()).isEmpty()
        kept.drop(listOf(post), KeptFamily.OPINION)
        kept.keep(post, StancePair(0.1, 0.1), KeptFamily.OPINION, StanceKind.POST)
        assertThat(kept.list()).hasSize(1)

        store.put(
            keptPicksKey("acct-1"),
            """[{"address":"node","id":"p","pDirected":0.1,"pInterest":0.1,"family":"LATER","keptAt":1}]"""
                .encodeToByteArray(),
        )
        assertThat(kept.list()).isEmpty()
        assertThat(kept.watch().first()).isEmpty()
        assertThat(health.storageLost.first()).isFalse()
    }

    private companion object {
        /** Not JSON, cut short, empty, the wrong shape, and a row without its parts. */
        val DAMAGED = listOf(
            "not json",
            """[{"address":"node","id":"p"""",
            "",
            """{"rows":[]}""",
            "null",
            """[{"address":"node","id":"p"}]""",
        )
    }
}
