// The stores over a real (JVM) Preferences DataStore with a fake
// cipher — the Tink/Keystore path is device-only and carries the hand
// test (android/CLAUDE.md "Tests ship with the code").

package com.cogra.network.store

import androidx.datastore.core.DataStore
import androidx.datastore.preferences.core.PreferenceDataStoreFactory
import androidx.datastore.preferences.core.Preferences
import com.cogra.crypto.ActorKey
import com.cogra.crypto.decodeProposal
import com.cogra.domain.AuthTokens
import com.cogra.domain.Outcome
import com.cogra.domain.compose.ComposeDraft
import com.cogra.domain.compose.DraftAsset
import com.cogra.domain.compose.DraftBodyKind
import com.cogra.domain.compose.SealedDraft
import com.cogra.domain.compose.StagedFate
import com.cogra.domain.history.SeenWatermark
import com.cogra.domain.history.StoredSeenRecord
import com.cogra.domain.feed.FeedKind
import com.cogra.domain.identity.DeviceLock
import com.cogra.domain.identity.SignOut
import com.cogra.domain.report.ReportWords
import com.cogra.domain.search.SearchFilter
import com.cogra.domain.search.SearchOrder
import com.cogra.domain.store.SessionRead
import com.cogra.domain.store.ThemeChoice
import com.cogra.domain.testing.FakeDeviceData
import com.cogra.domain.testing.FakeDeviceLockRepository
import com.cogra.domain.testing.ThrowingSessionRepository
import com.google.common.truth.Truth.assertThat
import java.io.File
import java.io.IOException
import java.time.Instant
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.test.runTest
import org.junit.After
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

/** Invertible and visibly not a no-op: prefix marker + byte flip. */
private class FakeCipher : StoreCipher {
    override fun seal(plaintext: ByteArray): ByteArray =
        byteArrayOf(0x5A) + plaintext.map { (it.toInt() xor 0x55).toByte() }.toByteArray()

    override fun open(sealed: ByteArray): ByteArray {
        check(sealed[0] == 0x5A.toByte()) { "not sealed by this cipher" }
        return sealed.drop(1).map { (it.toInt() xor 0x55).toByte() }.toByteArray()
    }
}

class StoresTest {

    @get:Rule
    val tmp = TemporaryFolder()

    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    private fun store(): EncryptedStore {
        val file = File(tmp.newFolder(), "test.preferences_pb")
        return EncryptedStore(
            PreferenceDataStoreFactory.create(scope = scope) { file },
            FakeCipher(),
        )
    }

    @After
    fun tearDown() {
        scope.cancel()
    }

    @Test
    fun valuesAreSealedAtRestAndRoundTrip() = runTest {
        val store = store()
        store.put("k", byteArrayOf(1, 2, 3))
        assertThat(store.get("k")).isEqualTo(byteArrayOf(1, 2, 3))
        store.remove("k")
        assertThat(store.get("k")).isNull()
    }

    /** The pair of stores over one encrypted layer, as production wires them. */
    private class Stores(store: EncryptedStore) {
        val tokens = TokenStoreImpl(store)
        val identity = IdentityStoreImpl(store, tokens)
    }

    private suspend fun Stores.signIn(account: String) =
        tokens.save(AuthTokens("a-$account", "r-$account", account))

    /**
     * Erase everything from this app (EraseConfirm.md:21): every account's
     * slot, the device's choices, the tokens, and the seen record with its
     * watermark — one value under `seen_record:<account>` (PR-52) — in one edit.
     */
    @Test
    fun eraseEverythingEmptiesTheWholeStore() = runTest {
        val store = store()
        val stores = Stores(store)
        stores.signIn("u1")
        stores.identity.saveActorSeed(ActorKey.generate().seed())
        stores.signIn("u2")
        stores.identity.saveActorSeed(ActorKey.generate().seed())
        DevicePreferencesImpl(store).setTheme(ThemeChoice.DARK)
        store.put("seen_record:u2", "{\"ids\":[\"n1\"],\"watermark\":null}".encodeToByteArray())
        assertThat(store.names("")).isNotEmpty()

        DeviceDataImpl(store).eraseEverything()

        assertThat(store.names("")).isEmpty()
        assertThat(stores.tokens.current()).isNull()
        assertThat(DevicePreferencesImpl(store).theme.first()).isEqualTo(ThemeChoice.AUTO)
    }

    @Test
    fun tokensOverwriteAndClear() = runTest {
        val tokens = TokenStoreImpl(store())
        assertThat(tokens.current()).isNull()
        tokens.save(AuthTokens("a1", "r1", "u1"))
        // The rotating refresh overwrites in place.
        tokens.save(AuthTokens("a2", "r2", "u1"))
        assertThat(tokens.current()).isEqualTo(AuthTokens("a2", "r2", "u1"))
        assertThat(tokens.tokens.first()).isEqualTo(AuthTokens("a2", "r2", "u1"))
        tokens.clear()
        assertThat(tokens.current()).isNull()
        assertThat(tokens.tokens.first()).isNull()
    }

    @Test
    fun aLegacyTokenRecordWithoutAnAccountIsNoSession() = runTest {
        // Written by a pre-multi-account build: no account id. Treated
        // as signed out — the accepted one-time re-login.
        val store = store()
        store.put("session_tokens", """{"access":"a","refresh":"r"}""".encodeToByteArray())
        val tokens = TokenStoreImpl(store)
        assertThat(tokens.current()).isNull()
        assertThat(tokens.tokens.first()).isNull()
    }

    @Test
    fun identityValuesRoundTrip() = runTest {
        val stores = Stores(store())
        stores.signIn("u1")
        val identity = stores.identity
        val seed = ActorKey.generate().seed()
        identity.saveActorSeed(seed)
        identity.savePendingBackupBlob(byteArrayOf(7, 8))
        assertThat(identity.actorSeed()).isEqualTo(seed)
        assertThat(identity.pendingBackupBlob()).isEqualTo(byteArrayOf(7, 8))
        identity.clearPendingBackupBlob()
        assertThat(identity.pendingBackupBlob()).isNull()
        assertThat(identity.forgetOnSignOut()).isFalse()
        identity.setForgetOnSignOut(true)
        assertThat(identity.forgetOnSignOut()).isTrue()
        identity.setForgetOnSignOut(false)
        assertThat(identity.forgetOnSignOut()).isFalse()
    }

    @Test
    fun identityMaterialIsKeyedByAccount() = runTest {
        val stores = Stores(store())
        val seedA = ActorKey.generate().seed()

        stores.signIn("account-a")
        stores.identity.saveActorSeed(seedA)
        stores.identity.markStancePadTaught()

        // Account B sees none of A's material — the originating defect
        // was B repair-attaching A's device-global key.
        stores.signIn("account-b")
        assertThat(stores.identity.actorSeed()).isNull()
        assertThat(stores.identity.stancePadTaught()).isFalse()
        val seedB = ActorKey.generate().seed()
        stores.identity.saveActorSeed(seedB)

        // Both slots coexist; switching back serves A's own material.
        stores.signIn("account-a")
        assertThat(stores.identity.actorSeed()).isEqualTo(seedA)
        assertThat(stores.identity.stancePadTaught()).isTrue()
        stores.signIn("account-b")
        assertThat(stores.identity.actorSeed()).isEqualTo(seedB)
    }

    @Test
    fun withoutAnActiveAccountReadsAreEmptyAndWritesAreDropped() = runTest {
        val stores = Stores(store())
        stores.identity.saveActorSeed(ActorKey.generate().seed())
        assertThat(stores.identity.actorSeed()).isNull()
        assertThat(stores.identity.handshakeIds()).isEmpty()
        assertThat(stores.identity.pendingBackupBlob()).isNull()
        assertThat(stores.identity.stancePadTaught()).isFalse()
        assertThat(stores.identity.forgetOnSignOut()).isFalse()

        // The dropped write did not land in anyone's slot.
        stores.signIn("account-a")
        assertThat(stores.identity.actorSeed()).isNull()
    }

    // ------------------------------------------------ custody (packet §9)

    /** Counts the transactions a store commits — `edit` is `updateData`. */
    private class CountingDataStore(private val inner: DataStore<Preferences>) : DataStore<Preferences> {
        var edits = 0

        override val data: Flow<Preferences> get() = inner.data

        override suspend fun updateData(transform: suspend (t: Preferences) -> Preferences): Preferences {
            edits++
            return inner.updateData(transform)
        }
    }

    /** Runs [beforeNextEdit] once, just before the next edit reaches the store. */
    private class InterleavingDataStore(val inner: DataStore<Preferences>) : DataStore<Preferences> {
        var beforeNextEdit: (suspend () -> Unit)? = null

        override val data: Flow<Preferences> get() = inner.data

        override suspend fun updateData(transform: suspend (t: Preferences) -> Preferences): Preferences {
            beforeNextEdit?.also { beforeNextEdit = null }?.invoke()
            return inner.updateData(transform)
        }
    }

    /** Signs in, then gives the account a seed, a blob, handshakes, flags and a draft. */
    private suspend fun seedCustody(encrypted: EncryptedStore, account: String): Stores {
        val stores = Stores(encrypted)
        stores.signIn(account)
        val actor = ActorKey.generate()
        stores.identity.saveActorSeed(actor.seed())
        stores.identity.savePendingBackupBlob(byteArrayOf(9))
        stores.identity.saveHandshake("w1", actor.preSign(decodeProposal(proposalOf(actor))))
        stores.identity.markStancePadTaught()
        stores.identity.setForgetOnSignOut(true)
        ComposeDraftStoreImpl(encrypted, stores.tokens)
            .save(ComposeDraft(bodyKind = DraftBodyKind.Words, body = "half a thought"))
        SeenRecordStoreImpl(encrypted).save(account, seenOf(account))
        return stores
    }

    /** A seen record with ids and a sync watermark, distinct per account. */
    private fun seenOf(account: String) = StoredSeenRecord(
        ids = setOf("n-$account"),
        watermark = SeenWatermark("w-$account", Instant.parse("2026-10-13T08:00:00Z")),
    )

    private fun offlineSessions() = object : ThrowingSessionRepository() {
        override suspend fun revokeSession(id: String?): Outcome<Unit> = Outcome.Failed(IOException("offline"))
    }

    /** The explicit sign-out over the real stores, its device lock over the real custody store. */
    private fun Stores.signOut(encrypted: EncryptedStore) = SignOut(
        offlineSessions(),
        identity,
        tokens,
        FakeDeviceData(),
        DeviceLock(LockCustodyStoreImpl(encrypted), tokens, FakeDeviceLockRepository()),
        ExploreDeviceStoreImpl(encrypted),
        ReportWords(),
        LockCustodyStoreImpl(encrypted),
    )

    /**
     * Explore.md:21-31: the recent searches are kept on the device, per
     * account — a guest's under its own key — ten, newest first, deduped
     * case aside; the sign-out takes the leaving account's and no one else's;
     * the committed filter is kept beside them.
     */
    @Test
    fun `explores_recents_are_per_account_and_the_sign_out_takes_only_the_leavers`() = runTest {
        val encrypted = store()
        val stores = seedCustody(encrypted, "account-a")
        val explore = ExploreDeviceStoreImpl(encrypted)
        explore.rememberSearch("account-a", "salt")
        explore.rememberSearch("account-a", "Coast")
        explore.rememberSearch("account-a", "SALT")
        explore.rememberSearch("account-b", "tide")
        explore.rememberSearch(null, "guest query")
        assertThat(explore.recents("account-a").first()).containsExactly("SALT", "Coast").inOrder()

        stores.signOut(encrypted).signOut()

        assertThat(explore.recents("account-a").first()).isEmpty()
        assertThat(explore.recents("account-b").first()).containsExactly("tide")
        assertThat(explore.recents(null).first()).containsExactly("guest query")
    }

    @Test
    fun `explores_committed_filter_round_trips_per_account`() = runTest {
        val explore = ExploreDeviceStoreImpl(store())
        val filter = SearchFilter(kinds = setOf(FeedKind.POST, FeedKind.TAG), order = SearchOrder.NEWEST)
        explore.commitFilter("account-a", filter)
        assertThat(explore.committedFilter("account-a")).isEqualTo(filter)
        assertThat(explore.committedFilter(null)).isNull()
    }

    /** Seam 296: a filter kept while search still had a seen toggle reads past it, its kinds and order kept. */
    @Test
    fun `a_committed_filter_kept_with_a_seen_toggle_still_reads`() = runTest {
        val encrypted = store()
        encrypted.put(
            "explore_filter:account-a",
            """{"kinds":["POST"],"order":"NEWEST","seen":true}""".encodeToByteArray(),
        )
        assertThat(ExploreDeviceStoreImpl(encrypted).committedFilter("account-a"))
            .isEqualTo(SearchFilter(kinds = setOf(FeedKind.POST), order = SearchOrder.NEWEST))
    }

    /**
     * jakob's ruling 2026-10-13: a don't-remember sign-out clears THAT
     * account's seen record — ids and watermark, the one value — and no other
     * account's on the device.
     */
    @Test
    fun `a_dont_remember_sign_out_clears_only_that_accounts_record`() = runTest {
        val encrypted = store()
        seedCustody(encrypted, "account-b")
        val stores = seedCustody(encrypted, "account-a")
        val seen = SeenRecordStoreImpl(encrypted)
        assertThat(seen.load("account-a")).isEqualTo(seenOf("account-a"))

        stores.signOut(encrypted).signOut()

        assertThat(seen.load("account-a")).isNull()
        assertThat(encrypted.get("seen_record:account-a")).isNull()
        // The other account's record, watermark included, is untouched.
        assertThat(seen.load("account-b")).isEqualTo(seenOf("account-b"))
    }

    @Test
    fun `a_remembered_sign_out_keeps_the_record`() = runTest {
        val encrypted = store()
        val stores = seedCustody(encrypted, "account-a")
        stores.identity.setForgetOnSignOut(false)

        stores.signOut(encrypted).signOut()

        assertThat(SeenRecordStoreImpl(encrypted).load("account-a")).isEqualTo(seenOf("account-a"))
    }

    @Test
    fun `purge_is_one_datastore_edit`() = runTest {
        val file = File(tmp.newFolder(), "test.preferences_pb")
        val counting = CountingDataStore(PreferenceDataStoreFactory.create(scope = scope) { file })
        val encrypted = EncryptedStore(counting, FakeCipher())
        val stores = seedCustody(encrypted, "account-a")

        counting.edits = 0
        stores.identity.purgeCustodySet()
        // Six names of the slot plus the draft and the seen record, gone in one transaction:
        // a process death can no longer leave the account half-cleared.
        assertThat(counting.edits).isEqualTo(1)
        assertThat(encrypted.names("acct:account-a:")).isEmpty()
        // The lock's own edit is pinned in `LockCustodyStoreTest`
        // (`purge_and_lock_are_one_datastore_edit`).
    }

    @Test
    fun `the_draft_is_in_the_explicit_sign_out_purge`() = runTest {
        val encrypted = store()
        // Another account's draft and slot must survive this account's purge.
        val other = seedCustody(encrypted, "account-b")
        val stores = seedCustody(encrypted, "account-a")
        val drafts = ComposeDraftStoreImpl(encrypted, stores.tokens)
        assertThat(drafts.draft()).isNotNull()

        stores.identity.purgeCustodySet()
        assertThat(drafts.draft()).isNull()
        assertThat(stores.identity.actorSeed()).isNull()
        assertThat(stores.identity.handshakeIds()).isEmpty()
        assertThat(stores.identity.forgetOnSignOut()).isFalse()

        other.signIn("account-b")
        assertThat(ComposeDraftStoreImpl(encrypted, other.tokens).draft()).isNotNull()
        assertThat(other.identity.actorSeed()).isNotNull()
    }

    /**
     * An install may hold a value of a retired setting that no accessor names:
     * the purge takes the account's slot by prefix, and the erase the whole store.
     */
    @Test
    fun `a_retired_settings_old_value_goes_with_the_purge_and_the_erase`() = runTest {
        val encrypted = store()
        encrypted.put("acct:account-a:confirm_multi_action_submits", byteArrayOf(0))
        encrypted.put("acct:account-b:confirm_multi_action_submits", byteArrayOf(0))
        val stores = Stores(encrypted).apply { signIn("account-a") }

        stores.identity.purgeCustodySet()
        assertThat(encrypted.names("acct:")).containsExactly("acct:account-b:confirm_multi_action_submits")

        DeviceDataImpl(encrypted).eraseEverything()
        assertThat(encrypted.names("")).isEmpty()
    }

    // -- The sealed copy of a staged post (FC-G5) --

    private val stagedPost = ComposeDraft(
        bodyKind = DraftBodyKind.Media,
        title = "Salt maps",
        description = "Three weekends at low tide.",
        assets = listOf(DraftAsset("content://media/1", "a gull on the groyne")),
    )

    @Test
    fun `a_staged_post_keeps_a_sealed_copy_until_it_lands`() = runTest {
        val encrypted = store()
        val stores = Stores(encrypted).apply { signIn("account-a") }
        val drafts = ComposeDraftStoreImpl(encrypted, stores.tokens)
        val seals = SealedDraftStoreImpl(encrypted, stores.tokens)
        drafts.save(stagedPost)

        seals.seal(stagedPost, "node-1", listOf("w1", "w2"))
        // Out of the composer, in the same edit, and whole.
        assertThat(drafts.draft()).isNull()
        assertThat(seals.sealed().single()).isEqualTo(SealedDraft("node-1", listOf("w1", "w2"), stagedPost))

        // Still relaying, or only partly landed: nothing moves.
        seals.settle { StagedFate.Alive }
        seals.settle { if (it == "w1") StagedFate.Landed else StagedFate.Unknown }
        assertThat(seals.sealed()).hasSize(1)
        assertThat(drafts.draft()).isNull()
    }

    @Test
    fun `a_landed_post_purges_its_sealed_copy`() = runTest {
        val encrypted = store()
        val stores = Stores(encrypted).apply { signIn("account-a") }
        val seals = SealedDraftStoreImpl(encrypted, stores.tokens)
        seals.seal(stagedPost, "node-1", listOf("w1", "w2"))

        seals.settle { StagedFate.Landed }
        assertThat(seals.sealed()).isEmpty()
        assertThat(ComposeDraftStoreImpl(encrypted, stores.tokens).draft()).isNull()
    }

    @Test
    fun `an_expired_post_restores_its_draft`() = runTest {
        val encrypted = store()
        val stores = Stores(encrypted).apply { signIn("account-a") }
        val drafts = ComposeDraftStoreImpl(encrypted, stores.tokens)
        val seals = SealedDraftStoreImpl(encrypted, stores.tokens)
        seals.seal(stagedPost, "node-1", listOf("w1", "w2"))

        seals.settle { if (it == "w2") StagedFate.Expired else StagedFate.Alive }
        // Words, description and the picked media's references, all back.
        assertThat(drafts.draft()).isEqualTo(stagedPost)
        assertThat(seals.sealed()).isEmpty()
    }

    @Test
    fun `an_expiry_never_overwrites_a_draft_started_since`() = runTest {
        val encrypted = store()
        val stores = Stores(encrypted).apply { signIn("account-a") }
        val drafts = ComposeDraftStoreImpl(encrypted, stores.tokens)
        val seals = SealedDraftStoreImpl(encrypted, stores.tokens)
        seals.seal(stagedPost, "node-1", listOf("w1"))
        val newer = ComposeDraft(DraftBodyKind.Words, body = "a newer draft")
        drafts.save(newer)

        seals.settle { StagedFate.Expired }
        assertThat(drafts.draft()).isEqualTo(newer)
        assertThat(seals.sealed()).hasSize(1)

        // The slot frees; the next settle hands the copy back.
        drafts.clear()
        seals.settle { StagedFate.Expired }
        assertThat(drafts.draft()).isEqualTo(stagedPost)
    }

    @Test
    fun `sealed_copies_go_with_the_explicit_sign_out`() = runTest {
        val file = File(tmp.newFolder(), "test.preferences_pb")
        val counting = CountingDataStore(PreferenceDataStoreFactory.create(scope = scope) { file })
        val encrypted = EncryptedStore(counting, FakeCipher())
        val other = seedCustody(encrypted, "account-b")
        SealedDraftStoreImpl(encrypted, other.tokens).seal(stagedPost, "node-b", listOf("wb"))
        val stores = seedCustody(encrypted, "account-a")
        val seals = SealedDraftStoreImpl(encrypted, stores.tokens)
        seals.seal(stagedPost, "node-a", listOf("wa"))
        assertThat(seals.sealed()).hasSize(1)

        counting.edits = 0
        stores.identity.purgeCustodySet()
        assertThat(counting.edits).isEqualTo(1)
        assertThat(seals.sealed()).isEmpty()

        other.signIn("account-b")
        assertThat(SealedDraftStoreImpl(encrypted, other.tokens).sealed()).hasSize(1)
    }

    /** Settings.md "Theme" / "Show exact values": the device's, never the account's. */
    @Test
    fun devicePreferencesSurviveEveryAccountsPurgeAndSignIn() = runTest {
        val encrypted = store()
        val device = DevicePreferencesImpl(encrypted)
        assertThat(device.theme.first()).isEqualTo(ThemeChoice.AUTO)
        assertThat(device.showExactValues.first()).isFalse()

        val stores = seedCustody(encrypted, "account-a")
        device.setTheme(ThemeChoice.DARK)
        device.setShowExactValues(true)
        stores.identity.purgeCustodySet()
        stores.tokens.clear()
        stores.signIn("account-b")

        assertThat(device.theme.first()).isEqualTo(ThemeChoice.DARK)
        assertThat(device.showExactValues.first()).isTrue()
        device.setShowExactValues(false)
        assertThat(device.showExactValues.first()).isFalse()
    }

    private fun proposalOf(actor: ActorKey): ByteArray = com.cogra.crypto.encodeProposal(
        com.cogra.crypto.Proposal(
            body = com.cogra.crypto.StructuralBody(
                author = actor.address(),
                seq = 1u,
                family = com.cogra.crypto.Family.OPINION,
                middle = null,
                target = com.cogra.crypto.NodeId.parse("prof:bob"),
                pD = 0.5,
                pI = 0.1,
                settlementRef = null,
                license = null,
                assertedParents = emptyList(),
            ),
            payload = ByteArray(0),
            deps = emptyList(),
        ),
    )

    @Test
    fun handshakeMaterialSurvivesExactly() = runTest {
        val stores = Stores(store())
        stores.signIn("u1")
        val identity = stores.identity
        val actor = ActorKey.generate()
        val pre = actor.preSign(decodeProposal(proposalOf(actor)))
        identity.saveHandshake("w1", pre)
        identity.saveHandshake("w2", pre)
        assertThat(identity.handshakeIds()).containsExactly("w1", "w2")

        val restored = checkNotNull(identity.handshake("w1"))
        assertThat(restored.proposal).isEqualTo(pre.proposal)
        assertThat(restored.contentNonce).isEqualTo(pre.contentNonce)
        assertThat(restored.dependencyNonce).isEqualTo(pre.dependencyNonce)
        assertThat(restored.preSignature).isEqualTo(pre.preSignature)
        assertThat(restored.authorPubkey).isEqualTo(pre.authorPubkey)
        // The whole record, so a store that swapped the two same-length
        // nonces fails here too.
        assertThat(restored).isEqualTo(pre)

        identity.clearHandshake("w1")
        assertThat(identity.handshakeIds()).containsExactly("w2")
        assertThat(identity.handshake("w1")).isNull()
    }

    @Test
    fun handshakesAreKeyedByAccount() = runTest {
        val stores = Stores(store())
        val actor = ActorKey.generate()
        val pre = actor.preSign(decodeProposal(proposalOf(actor)))
        stores.signIn("account-a")
        stores.identity.saveHandshake("w1", pre)

        stores.signIn("account-b")
        assertThat(stores.identity.handshakeIds()).isEmpty()
        assertThat(stores.identity.handshake("w1")).isNull()

        stores.signIn("account-a")
        assertThat(stores.identity.handshakeIds()).containsExactly("w1")
    }

    /**
     * Adopt-on-sign-in (auth.md "Multi-account device custody"): the
     * flat records of a pre-multi-account build belong to the first
     * account that signs in after the update — once.
     */
    @Test
    fun legacyRecordsAreAdoptedByTheFirstSignedInAccount() = runTest {
        val encrypted = store()
        val seed = ActorKey.generate().seed()
        // A pre-multi-account build left flat records behind.
        encrypted.put("actor_seed", seed)
        encrypted.put("pending_backup_blob", byteArrayOf(7))
        encrypted.put("stance_pad_taught", byteArrayOf(1))

        val stores = Stores(encrypted)
        stores.signIn("account-a")
        assertThat(stores.identity.actorSeed()).isEqualTo(seed)
        assertThat(stores.identity.pendingBackupBlob()).isEqualTo(byteArrayOf(7))
        assertThat(stores.identity.stancePadTaught()).isTrue()

        // One-shot: the move consumed the flat records, so a second
        // account adopts nothing.
        stores.signIn("account-b")
        assertThat(stores.identity.actorSeed()).isNull()
        assertThat(stores.identity.pendingBackupBlob()).isNull()
        assertThat(stores.identity.stancePadTaught()).isFalse()

        stores.signIn("account-a")
        assertThat(stores.identity.actorSeed()).isEqualTo(seed)
    }

    @Test
    fun aLegacySeedIsConsumedByAWriteToo() = runTest {
        val encrypted = store()
        encrypted.put("actor_seed", ActorKey.generate().seed())

        val stores = Stores(encrypted)
        stores.signIn("account-a")
        // The ceremony overwrites without reading first; the legacy
        // record must still be consumed, not left for a later account.
        val fresh = ActorKey.generate().seed()
        stores.identity.saveActorSeed(fresh)
        assertThat(stores.identity.actorSeed()).isEqualTo(fresh)

        stores.signIn("account-b")
        assertThat(stores.identity.actorSeed()).isNull()
    }

    @Test
    fun legacyHandshakesAreAdoptedAsASet() = runTest {
        val encrypted = store()
        val actor = ActorKey.generate()
        val pre = actor.preSign(decodeProposal(proposalOf(actor)))
        // Seed the legacy records through a store wired to the flat
        // keys' shape: sign in, save, then strip the scoping by hand.
        run {
            val seeding = Stores(encrypted)
            seeding.signIn("seeder")
            seeding.identity.saveHandshake("w1", pre)
            seeding.identity.saveHandshake("w2", pre)
            for (name in encrypted.names("acct:seeder:handshake:")) {
                val bytes = checkNotNull(encrypted.get(name))
                encrypted.put(name.removePrefix("acct:seeder:"), bytes)
                encrypted.remove(name)
            }
        }

        val stores = Stores(encrypted)
        stores.signIn("account-a")
        assertThat(stores.identity.handshakeIds()).containsExactly("w1", "w2")
        assertThat(stores.identity.handshake("w1")).isNotNull()

        stores.signIn("account-b")
        assertThat(stores.identity.handshakeIds()).isEmpty()
    }

    @Test
    fun anUnopenableValueReadsAsAbsentAndMarksTheLoss() = runTest {
        val file = File(tmp.newFolder(), "test.preferences_pb")
        val dataStore = PreferenceDataStoreFactory.create(scope = scope) { file }
        val health = StorageHealthImpl(dataStore)
        // Sealed by a working cipher, opened by one whose key is gone.
        EncryptedStore(dataStore, FakeCipher()).put("k", byteArrayOf(1))
        val broken = EncryptedStore(dataStore, BrokenCipher())
        assertThat(broken.get("k")).isNull()
        assertThat(broken.watch("k").first()).isNull()
        assertThat(health.storageLost.first()).isTrue()
        // The ciphertext stays in place in case the failure is transient.
        assertThat(dataStore.data.first().asMap().keys.map { it.name }).contains("k")
        health.acknowledge()
        assertThat(health.storageLost.first()).isFalse()
    }

    @Test
    fun aGarbageTokenRecordIsNoSessionAndMarksTheLoss() = runTest {
        val file = File(tmp.newFolder(), "test.preferences_pb")
        val dataStore = PreferenceDataStoreFactory.create(scope = scope) { file }
        val encrypted = EncryptedStore(dataStore, FakeCipher())
        encrypted.put("session_tokens", "not json".encodeToByteArray())
        val tokens = TokenStoreImpl(encrypted)
        assertThat(tokens.current()).isNull()
        assertThat(tokens.tokens.first()).isNull()
        // A record nobody can decode is a fault to whoever must decide
        // whether this reader is signed in.
        assertThat(tokens.read()).isEqualTo(SessionRead.Unreadable)
        assertThat(StorageHealthImpl(dataStore).storageLost.first()).isTrue()
    }

    @Test
    fun theSessionReadTellsAFaultApartFromAnAbsence() = runTest {
        val file = File(tmp.newFolder(), "test.preferences_pb")
        val dataStore = PreferenceDataStoreFactory.create(scope = scope) { file }
        // Nothing stored: signed out, and every caller may act on it.
        assertThat(TokenStoreImpl(EncryptedStore(dataStore, FakeCipher())).read())
            .isEqualTo(SessionRead.None)

        EncryptedStore(dataStore, FakeCipher()).put(
            "session_tokens",
            """{"access":"a1","refresh":"r1","account":"u1"}""".encodeToByteArray(),
        )
        assertThat(TokenStoreImpl(EncryptedStore(dataStore, FakeCipher())).read())
            .isEqualTo(SessionRead.Present(AuthTokens("a1", "r1", "u1")))

        // The same record through a cipher that cannot open it.
        assertThat(TokenStoreImpl(EncryptedStore(dataStore, BrokenCipher())).read())
            .isEqualTo(SessionRead.Unreadable)
    }

    @Test
    fun aPreMultiAccountRecordIsNoSessionRatherThanAFault() = runTest {
        val file = File(tmp.newFolder(), "test.preferences_pb")
        val dataStore = PreferenceDataStoreFactory.create(scope = scope) { file }
        val encrypted = EncryptedStore(dataStore, FakeCipher())
        // No account id: the accepted one-time re-login, not a fault —
        // failing every request on it would strand the reader.
        encrypted.put("session_tokens", """{"access":"a1","refresh":"r1"}""".encodeToByteArray())
        assertThat(TokenStoreImpl(encrypted).read()).isEqualTo(SessionRead.None)
    }

    @Test
    fun garbageHandshakeMaterialReadsAsAbsentAndMarksTheLoss() = runTest {
        val file = File(tmp.newFolder(), "test.preferences_pb")
        val dataStore = PreferenceDataStoreFactory.create(scope = scope) { file }
        val encrypted = EncryptedStore(dataStore, FakeCipher())
        val stores = Stores(encrypted)
        stores.signIn("u1")
        encrypted.put("acct:u1:handshake:w1", "not json".encodeToByteArray())
        assertThat(stores.identity.handshake("w1")).isNull()
        assertThat(StorageHealthImpl(dataStore).storageLost.first()).isTrue()
    }

    /** A record as the one-nonce handshake wrote it: whole, readable, and one `nonce`. */
    private fun oneNonceRecord(actor: ActorKey): ByteArray {
        val b64 = java.util.Base64.getEncoder()
        val oneNonce = """{"proposal":"${b64.encodeToString(proposalOf(actor))}",""" +
            """"authorPubkey":"${b64.encodeToString(actor.publicKeyBytes())}",""" +
            """"nonce":"${b64.encodeToString(ByteArray(32) { 1 })}",""" +
            """"preSignature":"${b64.encodeToString(ByteArray(64) { 2 })}"}"""
        return oneNonce.encodeToByteArray()
    }

    /**
     * A record the one-nonce handshake wrote — whole and readable, but
     * nothing the device signs now can approve under it. It reads as
     * absent, so the signer takes its no-material path; it is deleted, so
     * it is not kept at rest; and it is no loss of storage to report.
     */
    @Test
    fun aOneNonceHandshakeRecordReadsAsAbsentIsDeletedAndMarksNoLoss() = runTest {
        val file = File(tmp.newFolder(), "test.preferences_pb")
        val dataStore = PreferenceDataStoreFactory.create(scope = scope) { file }
        val encrypted = EncryptedStore(dataStore, FakeCipher())
        val stores = Stores(encrypted)
        stores.signIn("u1")
        encrypted.put("acct:u1:handshake:w1", oneNonceRecord(ActorKey.generate()))
        assertThat(stores.identity.handshake("w1")).isNull()
        assertThat(encrypted.get("acct:u1:handshake:w1")).isNull()
        assertThat(stores.identity.handshakeIds()).isEmpty()
        assertThat(StorageHealthImpl(dataStore).storageLost.first()).isFalse()
    }

    // Another pass saves fresh material for the same id after this read saw
    // the one-nonce record and before its removal: the removal re-checks in
    // its own transaction, so the fresh record survives.
    @Test
    fun aRecordSavedBetweenTheReadAndTheRemovalSurvivesIt() = runTest {
        val file = File(tmp.newFolder(), "test.preferences_pb")
        val interleaving = InterleavingDataStore(PreferenceDataStoreFactory.create(scope = scope) { file })
        val encrypted = EncryptedStore(interleaving, FakeCipher())
        val stores = Stores(encrypted)
        stores.signIn("u1")
        val actor = ActorKey.generate()
        val fresh = actor.preSign(decodeProposal(proposalOf(actor)))
        stores.identity.saveHandshake("staging", fresh)
        val freshBytes = checkNotNull(encrypted.get("acct:u1:handshake:staging"))
        encrypted.put("acct:u1:handshake:w1", oneNonceRecord(actor))

        val otherPass = EncryptedStore(interleaving.inner, FakeCipher())
        interleaving.beforeNextEdit = { otherPass.put("acct:u1:handshake:w1", freshBytes) }
        assertThat(stores.identity.handshake("w1")).isNull()

        assertThat(interleaving.beforeNextEdit).isNull()
        assertThat(stores.identity.handshake("w1")).isEqualTo(fresh)
        assertThat(StorageHealthImpl(interleaving.inner).storageLost.first()).isFalse()
    }

    // The listing decrypts each record to find the one-nonce ones; a record
    // it cannot open is simply not one. It is listed, kept and not marked
    // by the listing, as before the listing looked inside — and the listing
    // answers rather than throws.
    @Test
    fun anUnopenableRecordIsListedKeptAndUnmarkedByTheListing() = runTest {
        val file = File(tmp.newFolder(), "test.preferences_pb")
        val dataStore = PreferenceDataStoreFactory.create(scope = scope) { file }
        val stores = Stores(EncryptedStore(dataStore, IoFailingCipher()))
        stores.signIn("u1")
        EncryptedStore(dataStore, PoisonCipher()).put("acct:u1:handshake:w1", "unopenable".encodeToByteArray())

        assertThat(stores.identity.handshakeIds()).containsExactly("w1")
        assertThat(dataStore.data.first().asMap().keys.map { it.name }).contains("acct:u1:handshake:w1")
        assertThat(StorageHealthImpl(dataStore).storageLost.first()).isFalse()
    }

    // Listed before anything reads it, the record is still never counted:
    // the home card's count and the resume set both come from this list.
    @Test
    fun aOneNonceHandshakeRecordIsNeverListedAndTheListingDeletesIt() = runTest {
        val file = File(tmp.newFolder(), "test.preferences_pb")
        val dataStore = PreferenceDataStoreFactory.create(scope = scope) { file }
        val encrypted = EncryptedStore(dataStore, FakeCipher())
        val stores = Stores(encrypted)
        stores.signIn("u1")
        val actor = ActorKey.generate()
        encrypted.put("acct:u1:handshake:old", oneNonceRecord(actor))
        stores.identity.saveHandshake("current", actor.preSign(decodeProposal(proposalOf(actor))))
        assertThat(stores.identity.handshakeIds()).containsExactly("current")
        assertThat(encrypted.get("acct:u1:handshake:old")).isNull()
        assertThat(stores.identity.handshake("current")).isNotNull()
        assertThat(StorageHealthImpl(dataStore).storageLost.first()).isFalse()
    }

    // The wedge this closes: a resume over a store holding only such a
    // record has nothing to continue, so it ends with no result at all —
    // never a Failed one for a record no build can complete.
    @Test
    fun aResumeOverOnlyAOneNonceRecordHasNothingPending() = runTest {
        val file = File(tmp.newFolder(), "test.preferences_pb")
        val dataStore = PreferenceDataStoreFactory.create(scope = scope) { file }
        val encrypted = EncryptedStore(dataStore, FakeCipher())
        val stores = Stores(encrypted)
        stores.signIn("u1")
        val actor = ActorKey.generate()
        stores.identity.saveActorSeed(actor.seed())
        encrypted.put("acct:u1:handshake:w1", oneNonceRecord(actor))
        val signer = com.cogra.domain.signing.WriteSigner(
            com.cogra.domain.testing.ThrowingWriteRepository(),
            stores.identity,
        )
        assertThat(signer.resume()).isEmpty()
        assertThat(stores.identity.handshakeIds()).isEmpty()
        assertThat(StorageHealthImpl(dataStore).storageLost.first()).isFalse()
    }

    @Test
    fun aCorruptFileIsReplacedWithTheLossMark() = runTest {
        // Not a preferences proto: the serializer throws
        // CorruptionException and the handler replaces the file with the
        // marked contents (NetworkModule wires the same factory).
        val file = File(tmp.newFolder(), "test.preferences_pb")
        file.writeBytes("garbage".encodeToByteArray())
        val dataStore = secureDataStore(scope = scope) { file }
        val health = StorageHealthImpl(dataStore)
        assertThat(health.storageLost.first()).isTrue()
        assertThat(EncryptedStore(dataStore, FakeCipher()).get("k")).isNull()
        health.acknowledge()
        assertThat(health.storageLost.first()).isFalse()
    }
}

/** Throws like Tink does when the master key can no longer open a value. */
private class BrokenCipher : StoreCipher {
    override fun seal(plaintext: ByteArray): ByteArray = plaintext

    override fun open(sealed: ByteArray): ByteArray =
        throw java.security.GeneralSecurityException("decryption failed")
}

/**
 * [FakeCipher], except that a value [PoisonCipher] sealed throws on open
 * as Tink's lazy keyset load can: an `IOException`, which `Editor.get`
 * itself does not catch.
 */
private class IoFailingCipher : StoreCipher {
    private val fake = FakeCipher()

    override fun seal(plaintext: ByteArray): ByteArray = fake.seal(plaintext)

    override fun open(sealed: ByteArray): ByteArray =
        if (sealed[0] == 0.toByte()) throw java.io.IOException("keyset unavailable") else fake.open(sealed)
}

/** Seals with the leading byte [IoFailingCipher] will not open. */
private class PoisonCipher : StoreCipher {
    override fun seal(plaintext: ByteArray): ByteArray = byteArrayOf(0) + plaintext

    override fun open(sealed: ByteArray): ByteArray = sealed.drop(1).toByteArray()
}
