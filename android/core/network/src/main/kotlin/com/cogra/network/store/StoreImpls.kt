// The domain stores (com.cogra.domain.store contracts) over the
// encrypted layer.

package com.cogra.network.store

import com.cogra.crypto.PreSignedProposal
import com.cogra.crypto.WireException
import com.cogra.crypto.decodeProposal
import com.cogra.crypto.encodeProposal
import com.cogra.domain.AuthTokens
import com.cogra.domain.stance.StanceInputMode
import com.cogra.domain.store.ActorSeedState
import com.cogra.domain.store.IdentityStore
import com.cogra.domain.store.SessionRead
import com.cogra.domain.store.TokenStore
import java.util.Base64
import javax.inject.Inject
import javax.inject.Singleton
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.serialization.Serializable
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.coroutines.flow.map

@Serializable
private data class StoredTokens(
    val access: String,
    val refresh: String,
    // Absent in records written before multi-account custody; such a
    // record is treated as no session at all (the next login
    // overwrites it) — the accepted one-time re-login.
    val account: String? = null,
)

@Serializable
private data class StoredHandshake(
    val proposal: String,
    val authorPubkey: String,
    val contentNonce: String,
    val dependencyNonce: String,
    val preSignature: String,
)

/**
 * The field only a one-nonce handshake record carries. Such a record is
 * whole and readable — nothing was lost — but nothing this device signs
 * can approve under it, so it is deleted where it is met, without marking
 * storage.
 */
private const val ONE_NONCE_FIELD = "nonce"

private fun isOneNonceRecord(text: String): Boolean = try {
    json.parseToJsonElement(text).jsonObject.let { it.containsKey(ONE_NONCE_FIELD) && "contentNonce" !in it }
} catch (_: SerializationException) {
    false
} catch (_: IllegalArgumentException) {
    false
}

/**
 * Whether [name] holds a one-nonce record as this transaction sees it. A
 * value that cannot be opened is not one, so the listing never throws on
 * it: `Editor.get` answers null for what it catches, and this catches the
 * rest of what the store's own read path does (`EncryptedStore.openOrMark`).
 * Such a value is left in place and unmarked here; its loss is marked
 * where it is read.
 */
private fun EncryptedStore.Editor.holdsOneNonceRecord(name: String): Boolean = try {
    get(name)?.let { isOneNonceRecord(it.decodeToString()) } == true
} catch (_: java.io.IOException) {
    false
}

private val json = Json

private fun b64(bytes: ByteArray): String = Base64.getEncoder().encodeToString(bytes)

private fun unb64(s: String): ByteArray = Base64.getDecoder().decode(s)

@Singleton
class TokenStoreImpl @Inject constructor(private val store: EncryptedStore) : TokenStore {

    override val tokens: Flow<AuthTokens?> = store.watch(KEY).map { bytes ->
        bytes?.let { (decodeTokens(it) as? SessionRead.Present)?.tokens }
    }

    override suspend fun current(): AuthTokens? = (read() as? SessionRead.Present)?.tokens

    /**
     * The DataStore read suspends until the first load has finished, so
     * this answers what the device holds and never "nothing yet".
     */
    override suspend fun read(): SessionRead = when (val stored = store.read(KEY)) {
        StoredValue.Absent -> SessionRead.None
        StoredValue.Unreadable -> SessionRead.Unreadable
        is StoredValue.Present -> decodeTokens(stored.bytes)
    }

    /** A record that decodes to garbage is a fault — marked, never fatal. */
    private suspend fun decodeTokens(bytes: ByteArray): SessionRead {
        val stored = try {
            json.decodeFromString<StoredTokens>(bytes.decodeToString())
        } catch (_: SerializationException) {
            store.markStorageLost()
            return SessionRead.Unreadable
        }
        // A pre-multi-account record is deliberately no session at all,
        // not a fault: the next login overwrites it.
        val account = stored.account ?: return SessionRead.None
        return SessionRead.Present(AuthTokens(stored.access, stored.refresh, account))
    }

    override suspend fun save(tokens: AuthTokens) {
        val stored = StoredTokens(tokens.accessToken, tokens.refreshToken, tokens.accountId)
        store.put(KEY, json.encodeToString(StoredTokens.serializer(), stored).encodeToByteArray())
    }

    override suspend fun clear() {
        store.remove(KEY)
    }

    private companion object {
        const val KEY = "session_tokens"
    }
}

@OptIn(ExperimentalCoroutinesApi::class)
@Singleton
class IdentityStoreImpl @Inject constructor(
    private val store: EncryptedStore,
    private val tokens: TokenStore,
) : IdentityStore {

    private suspend fun account(): String? = tokens.current()?.accountId

    private fun scoped(account: String, name: String) = "$ACCT_PREFIX$account:$name"

    /**
     * Adopt-on-sign-in (auth.md "Multi-account device custody"): a
     * record left under the flat pre-multi-account key moves into the
     * active account's slot on its first scoped access, read or write —
     * a write consumes it too, so no later account can adopt material
     * that already belongs to someone. One-shot per key kind: the move
     * removes the legacy record. An occupied slot is unreachable while
     * a legacy record still exists (nothing writes flat keys anymore),
     * so the value is only dropped where it is already superseded.
     */
    private suspend fun adopt(legacyName: String, scopedName: String) {
        val legacy = store.get(legacyName) ?: return
        if (store.get(scopedName) == null) store.put(scopedName, legacy)
        store.remove(legacyName)
    }

    /** Resolves the active account's key for [name], adopting a legacy record. */
    private suspend fun key(name: String): String? {
        val account = account() ?: return null
        val scoped = scoped(account, name)
        adopt(name, scoped)
        return scoped
    }

    override suspend fun actorSeed(): ByteArray? = key(SEED)?.let { store.get(it) }

    // Not through [key]: that adopts a legacy record, which is a write. A
    // legacy key that opens counts as the account's, for [actorSeed] would
    // adopt it; one that does not open is no account's, and counts for none.
    override suspend fun actorSeedState(): ActorSeedState {
        val account = account() ?: return ActorSeedState.ABSENT
        val own = store.read(scoped(account, SEED))
        return when {
            own is StoredValue.Present || store.read(SEED) is StoredValue.Present -> ActorSeedState.PRESENT
            own == StoredValue.Unreadable -> ActorSeedState.UNREADABLE
            else -> ActorSeedState.ABSENT
        }
    }

    override suspend fun saveActorSeed(seed: ByteArray) {
        key(SEED)?.let { store.put(it, seed) }
    }

    override suspend fun clearActorSeed() {
        key(SEED)?.let { store.remove(it) }
    }

    override suspend fun pendingBackupBlob(): ByteArray? = key(PENDING_BLOB)?.let { store.get(it) }

    override suspend fun savePendingBackupBlob(blob: ByteArray) {
        key(PENDING_BLOB)?.let { store.put(it, blob) }
    }

    override suspend fun clearPendingBackupBlob() {
        key(PENDING_BLOB)?.let { store.remove(it) }
    }

    /** The handshake set adopts as a whole: every legacy id moves at once. */
    private suspend fun handshakePrefix(): String? {
        val account = account() ?: return null
        for (legacyName in store.names(HS_PREFIX)) {
            adopt(legacyName, scoped(account, legacyName))
        }
        return scoped(account, HS_PREFIX)
    }

    override suspend fun handshake(stagedWriteId: String): PreSignedProposal? {
        val name = handshakePrefix()?.let { it + stagedWriteId } ?: return null
        return store.get(name)?.let { bytes ->
            // Garbage material reads as absent — marked, never fatal; the
            // signer treats a missing handshake as its own degraded case.
            // A one-nonce record reads as absent too, unmarked, and is
            // deleted: it is the earlier handshake's whole record, not lost
            // storage, and nothing this build signs can complete it.
            val text = bytes.decodeToString()
            try {
                val stored = json.decodeFromString<StoredHandshake>(text)
                PreSignedProposal(
                    proposal = decodeProposal(unb64(stored.proposal)),
                    authorPubkey = unb64(stored.authorPubkey),
                    contentNonce = unb64(stored.contentNonce),
                    dependencyNonce = unb64(stored.dependencyNonce),
                    preSignature = unb64(stored.preSignature),
                )
            } catch (_: SerializationException) {
                if (isOneNonceRecord(text)) removeIfOneNonce(name) else store.markStorageLost()
                null
            } catch (_: WireException) {
                store.markStorageLost()
                null
            } catch (_: IllegalArgumentException) {
                store.markStorageLost()
                null
            }
        }
    }

    override suspend fun saveHandshake(stagedWriteId: String, pre: PreSignedProposal) {
        val prefix = handshakePrefix() ?: return
        val stored = StoredHandshake(
            proposal = b64(encodeProposal(pre.proposal)),
            authorPubkey = b64(pre.authorPubkey),
            contentNonce = b64(pre.contentNonce),
            dependencyNonce = b64(pre.dependencyNonce),
            preSignature = b64(pre.preSignature),
        )
        store.put(
            prefix + stagedWriteId,
            json.encodeToString(StoredHandshake.serializer(), stored).encodeToByteArray(),
        )
    }

    override suspend fun clearHandshake(stagedWriteId: String) {
        handshakePrefix()?.let { store.remove(it + stagedWriteId) }
    }

    override suspend fun handshakeIds(): Set<String> {
        val prefix = handshakePrefix() ?: return emptySet()
        dropOneNonceRecords(prefix)
        return store.names(prefix).map { it.removePrefix(prefix) }.toSet()
    }

    /**
     * Deletes every one-nonce record under [prefix], in one transaction, so
     * none is counted, resumed or kept at rest. An unopenable value is left
     * in place and unmarked here, as the listing always left it; its loss
     * is marked where it is read.
     */
    private suspend fun dropOneNonceRecords(prefix: String) {
        store.edit {
            for (name in names(prefix)) {
                if (holdsOneNonceRecord(name)) remove(name)
            }
        }
    }

    /**
     * Removes [name] only if it still holds a one-nonce record: re-checked
     * and removed in one transaction, so a record another pass saved since
     * the read is never the one removed.
     */
    private suspend fun removeIfOneNonce(name: String) {
        store.edit { if (holdsOneNonceRecord(name)) remove(name) }
    }

    // No adoption: carried expectations arrived after multi-account custody,
    // so no flat legacy record can exist. A lock locks it with the draft and
    // the key.
    override suspend fun carriedExpectation(stagedWriteId: String): ByteArray? =
        account()?.let { store.get(scoped(it, CARRIED_PREFIX + stagedWriteId)) }

    override suspend fun saveCarriedExpectation(stagedWriteId: String, digest: ByteArray) {
        val account = account() ?: return
        store.put(scoped(account, CARRIED_PREFIX + stagedWriteId), digest)
    }

    override suspend fun clearCarriedExpectation(stagedWriteId: String) {
        val account = account() ?: return
        store.remove(scoped(account, CARRIED_PREFIX + stagedWriteId))
    }

    override suspend fun stancePadTaught(): Boolean =
        key(STANCE_PAD_TAUGHT)?.let { store.get(it) } != null

    override suspend fun markStancePadTaught() {
        key(STANCE_PAD_TAUGHT)?.let { store.put(it, byteArrayOf(1)) }
    }

    override suspend fun applicationCardPutAway(): Boolean =
        key(APPLICATION_CARD_PUT_AWAY)?.let { store.get(it) } != null

    override suspend fun putApplicationCardAway() {
        key(APPLICATION_CARD_PUT_AWAY)?.let { store.put(it, byteArrayOf(1)) }
    }

    // Under the account's own slot, so it shows only while that account is
    // active and goes with the slot in a forgetting sign-out's purge. At rest
    // it is the detection time the server gave, and nothing else; a value
    // that does not read as one is no notice.
    override val securityNotice: Flow<java.time.Instant?> =
        tokens.tokens.flatMapLatest { pair ->
            val account = pair?.accountId ?: return@flatMapLatest flowOf(null)
            store.watch(scoped(account, SECURITY_NOTICE)).map { bytes ->
                bytes?.decodeToString()?.let { runCatching { java.time.Instant.parse(it) }.getOrNull() }
            }
        }

    override suspend fun keepSecurityNotice(account: String, detectedAt: java.time.Instant) {
        store.put(scoped(account, SECURITY_NOTICE), detectedAt.toString().encodeToByteArray())
    }

    override suspend fun dropSecurityNotice() {
        account()?.let { store.remove(scoped(it, SECURITY_NOTICE)) }
    }

    // The dead lock's notice, kept as the security notice is: a mark in the
    // account's own slot, with nothing of the lost set in it.
    override val lockLostNotice: Flow<Boolean> =
        tokens.tokens.flatMapLatest { pair ->
            val account = pair?.accountId ?: return@flatMapLatest flowOf(false)
            store.watch(scoped(account, LOCK_LOST_NOTICE)).map { it != null }
        }

    override suspend fun keepLockLostNotice(account: String) {
        store.put(scoped(account, LOCK_LOST_NOTICE), byteArrayOf(1))
    }

    override suspend fun dropLockLostNotice() {
        account()?.let { store.remove(scoped(it, LOCK_LOST_NOTICE)) }
    }

    // The mark a dead lock's notice leaves behind it, beside the notice's own.
    override val keyGone: Flow<Boolean> =
        tokens.tokens.flatMapLatest { pair ->
            val account = pair?.accountId ?: return@flatMapLatest flowOf(false)
            store.watch(scoped(account, KEY_GONE)).map { it != null }
        }

    override suspend fun keepKeyGone() {
        account()?.let { store.put(scoped(it, KEY_GONE), byteArrayOf(1)) }
    }

    // Follows the active account: a Settings change has to reach controls
    // already composed on another destination, and a sign-in has to bring
    // that account's own choice with it. An unreadable or unknown value
    // is the default rather than a fault — this is a rendering
    // preference, not a secret.
    override val stanceInputMode: Flow<StanceInputMode> =
        tokens.tokens.flatMapLatest { pair ->
            val account = pair?.accountId
                ?: return@flatMapLatest flowOf(StanceInputMode.Default)
            store.watch(scoped(account, STANCE_INPUT_MODE)).map { bytes ->
                bytes?.decodeToString()?.let { name ->
                    StanceInputMode.entries.firstOrNull { it.name == name }
                } ?: StanceInputMode.Default
            }
        }

    override suspend fun setStanceInputMode(mode: StanceInputMode) {
        key(STANCE_INPUT_MODE)?.let { store.put(it, mode.name.encodeToByteArray()) }
    }

    // No adoption: the flag arrived with multi-account custody, so no
    // legacy record can exist.
    override suspend fun forgetOnSignOut(): Boolean =
        account()?.let { store.get(scoped(it, FORGET)) } != null

    override suspend fun setForgetOnSignOut(value: Boolean) {
        val account = account() ?: return
        val name = scoped(account, FORGET)
        if (value) store.put(name, byteArrayOf(1)) else store.remove(name)
    }

    override suspend fun setKeyBacked(value: Boolean) {
        val account = account() ?: return
        // Named in the lock's namespace (`LockCustodyStoreImpl.BACKED`).
        val name = scoped(account, LockCustodyStoreImpl.BACKED)
        if (value) store.put(name, byteArrayOf(1)) else store.remove(name)
    }

    override suspend fun keyBacked(): Boolean =
        account()?.let { store.get(scoped(it, LockCustodyStoreImpl.BACKED)) } != null

    override suspend fun purgeCustodySet() {
        val account = account() ?: return
        // The explicit sign-out's set: the slot AND the account's draft
        // (custody packet F2 — the draft lives under its own prefix, so a
        // walk of the slot alone left it behind), together in one edit.
        // A staged post's sealed copy is the draft it was written from,
        // held until the write lands or expires (FC-G5) — it goes too.
        // So does the account's seen record, ids and watermark in the one
        // value: the server's view log survives, and a later remembered
        // sign-in re-seeds from it.
        val slot = scoped(account, "")
        val draft = composeDraftKey(account)
        val sealed = composeSealedPrefix(account)
        val seen = seenRecordKey(account)
        // The kept picks are cleared with the draft (PadKeyAbsent.md:39).
        val kept = keptPicksKey(account)
        store.removeAll {
            it.startsWith(slot) || it == draft || it.startsWith(sealed) || it == seen || it == kept ||
                it == didntSignKey(account)
        }
    }

    private companion object {
        const val ACCT_PREFIX = "acct:"
        const val SEED = "actor_seed"
        const val PENDING_BLOB = "pending_backup_blob"
        const val STANCE_PAD_TAUGHT = "stance_pad_taught"
        const val APPLICATION_CARD_PUT_AWAY = "application_card_put_away"
        const val SECURITY_NOTICE = LockCustodyStoreImpl.SECURITY_NOTICE
        const val LOCK_LOST_NOTICE = "lock_lost_notice"
        const val KEY_GONE = "key_gone"
        const val STANCE_INPUT_MODE = LockCustodyStoreImpl.STANCE_INPUT_MODE
        const val FORGET = "forget_on_sign_out"
        const val HS_PREFIX = "handshake:"
        const val CARRIED_PREFIX = "carried:"
    }
}
