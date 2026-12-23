package com.cogra.feature.settings

import android.content.ClipboardManager
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.Clipboard
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import com.cogra.core.designsystem.KeyGate
import com.cogra.core.designsystem.KeyGateResult
import com.cogra.domain.AuthTokens
import com.cogra.domain.identity.ExportActorKey
import com.cogra.domain.store.ActorSeedState
import com.cogra.domain.store.IdentityStore
import com.cogra.domain.testing.FakeIdentityStore
import com.cogra.domain.testing.FakeTokenStore
import kotlinx.coroutines.channels.Channel

/** The key step's device: an all-zero test seed under one account, never a key of anyone's. */
internal class KeyStepDevice(holdsKey: Boolean = true) {
    val identity = FakeIdentityStore().apply { if (holdsKey) seed = ByteArray(SEED_BYTES) }
    val tokens = FakeTokenStore().apply { tokens.value = session("u1") }

    /** How the store answers a read of the key, by what it holds; throws where it cannot be read. */
    var reading: (ByteArray?) -> ByteArray? = { it }
    private val store = object : IdentityStore by identity {
        override suspend fun actorSeed(): ByteArray? = reading(identity.seed)

        override suspend fun actorSeedState(): ActorSeedState = when {
            reading(identity.seed) != null -> ActorSeedState.PRESENT
            identity.seed != null -> ActorSeedState.UNREADABLE
            else -> ActorSeedState.ABSENT
        }
    }
    val holder = KeyExportViewModel(ExportActorKey(store), store, tokens)

    companion object {
        private const val SEED_BYTES = 32

        fun session(account: String) = AuthTokens("access", "refresh", account)
    }
}

/** The phone's own unlock, standing until the test answers it: once per ask, in order. */
internal class HeldKeyGate : KeyGate {
    private val answers = Channel<KeyGateResult>(Channel.UNLIMITED)
    var asked = 0
        private set

    fun answer(result: KeyGateResult) {
        answers.trySend(result)
    }

    override suspend fun confirm(title: String, subtitle: String): KeyGateResult {
        asked++
        return answers.receive()
    }
}

/** A clipboard that keeps the last clip, or refuses every one. */
internal class RecordingClipboard(private val refuses: Boolean = false) : Clipboard {
    var entry: ClipEntry? = null
        private set
    var writes = 0
        private set

    override suspend fun getClipEntry(): ClipEntry? = entry

    override suspend fun setClipEntry(clipEntry: ClipEntry?) {
        writes++
        if (refuses) throw SecurityException("refused")
        entry = clipEntry
    }

    override val nativeClipboard: ClipboardManager
        get() = error("the fake clipboard fronts no platform manager")
}

/** Every string a node says or is named by, its drawn text apart. */
internal fun SemanticsNode.namesOutsideText(): String = config
    .filter { it.key != SemanticsProperties.Text }
    .joinToString { "${it.key.name}=${it.value}" }

internal fun SemanticsNode.drawnText(): String =
    config.getOrNull(SemanticsProperties.Text).orEmpty().joinToString { it.text }
