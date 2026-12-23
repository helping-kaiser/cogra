// THE BELL'S DOT AND THE TWO READ MARKS (FeedUnread.md; notifications.md
// "Read state has two levels"; packet notifications-list §6.1, §6.4). web's
// twin is `web/src/lib/notifications/bell.ts` and `marks.ts`.
//
// One state for the whole shell, so every root band shows the same dot:
//
// - IT LIGHTS ONLY ON A FRESH ROOT LOAD. A root's own load asks the server
//   once ([freshRootLoad]) and the answer is the dot. Nothing listens in
//   between: an arrival while the reader sits on a root never lights it live,
//   and a return by back or the bar is not a fresh load — the root's
//   ViewModel survives on the back stack and does not load again.
// - IT CLEARS LOCALLY WHEN THE LIST OPENS ([listOpened]), at once.
//
// THE MARKS GO SILENTLY. Seeing has no surface: a mark that does not go
// through stays owed and is sent again at the next checkpoint (the list
// opening again), never shown. The pointer only moves forward on the server,
// so the latest `through` alone is kept; reads are a set, each sent until it
// lands.
//
// THE DOT AND THE MARKS ARE THE ACCOUNT'S. What one account has not sent is
// dropped when it signs out, when its session ends elsewhere or when another
// account takes its place, never sent under another session. A token refresh
// keeps the account and with it all of it.

package com.cogra.domain.notifications

import com.cogra.domain.Outcome
import com.cogra.domain.di.ApplicationScope
import com.cogra.domain.store.TokenStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import java.time.Instant
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class NotificationBell(private val repository: NotificationsRepository) {

    @Inject constructor(
        repository: NotificationsRepository,
        tokens: TokenStore,
        @ApplicationScope scope: CoroutineScope,
    ) : this(repository) {
        // Signing IN clears nothing, as in `RegistrationFlow`.
        scope.launch {
            var current: String? = null
            tokens.tokens.collect { pair ->
                val previous = current
                current = pair?.accountId
                if (previous != null && current != previous) reset()
            }
        }
    }

    private val litState = MutableStateFlow(false)

    /** Whether the bell's dot is lit. */
    val lit: StateFlow<Boolean> = litState.asStateFlow()

    private val sending = Mutex()

    /** Held in one piece, so [reset] can drop it while a send is on its way. */
    private val owing = MutableStateFlow(Owed())

    /** A root loaded fresh: the server's answer is the dot. A failed ask changes nothing. */
    suspend fun freshRootLoad() {
        (repository.hasUnread() as? Outcome.Success)?.let { answer -> litState.value = answer.value == true }
    }

    /** The list opened: the dot goes at once, and whatever is still owed is sent. */
    suspend fun listOpened() {
        litState.value = false
        flush()
    }

    /** Everything at or before [through] — the newest row the opened list holds — is seen. */
    suspend fun markSeen(through: Instant) {
        owing.update { if (it.through == null || through.isAfter(it.through)) it.copy(through = through) else it }
        flush()
    }

    /** A row was opened. */
    suspend fun markRead(id: String) {
        owing.update { it.copy(reads = it.reads + id) }
        flush()
    }

    /** What the queue still owes, for tests. */
    fun owed(): Pair<Instant?, List<String>> = owing.value.let { it.through to it.reads.toList() }

    /** A checkpoint: send whatever is still owed. */
    suspend fun flush() {
        sending.withLock {
            owing.value.through?.let { through ->
                if (repository.markSeen(through) is Outcome.Success) {
                    owing.update { if (it.through == through) it.copy(through = null) else it }
                }
            }
            for (id in owing.value.reads) {
                // Asked again before each send: the account may have gone during the last one.
                if (id !in owing.value.reads) continue
                if (repository.markRead(id) is Outcome.Success) owing.update { it.copy(reads = it.reads - id) }
            }
        }
    }

    /** Forget the dot and what is owed — a sign-out or an account switch. */
    private fun reset() {
        litState.value = false
        owing.value = Owed()
    }

    private data class Owed(val through: Instant? = null, val reads: Set<String> = emptySet())
}
