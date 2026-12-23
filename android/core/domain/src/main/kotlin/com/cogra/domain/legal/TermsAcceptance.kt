// Accepting a changed Terms version (TermsAccept.md; auth.md "Accepting the
// Terms"). The press outlives the page it was made on.

package com.cogra.domain.legal

import com.cogra.domain.Outcome
import com.cogra.domain.di.ApplicationScope
import com.cogra.domain.store.TokenStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.async
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject
import javax.inject.Singleton

/**
 * The acceptance on its way to the server, on the app's own scope: a reader who
 * goes back while it is sent does not call it off.
 *
 * Who says `Terms accepted.` follows from that. The page that is still open
 * returns the reader and says it there. A page that was left hands its press
 * over ([leave]), and the shell says it wherever the reader then is ([unsaid]).
 */
@Singleton
class TermsAcceptance @Inject constructor(
    private val documents: LegalDocumentRepository,
    private val tokens: TokenStore,
    @ApplicationScope private val scope: CoroutineScope,
) {
    /** One press: the account it was made for, and its answer once there is one. */
    class Press internal constructor(internal val sent: Deferred<Pair<String?, Outcome<Unit>>>) {
        suspend fun answer(): Outcome<Unit> = sent.await().second
    }

    private val _unsaid = MutableStateFlow(false)

    /** A version was accepted after its page was left, and nothing has said so yet. */
    val unsaid: StateFlow<Boolean> = _unsaid.asStateFlow()

    private val _accepted = MutableStateFlow<Int?>(null)

    /** The last version accepted on this device for the account in session: no page still open asks for it. */
    val accepted: StateFlow<Int?> = _accepted.asStateFlow()

    init {
        // Checked when it is set ([leave]) and dropped when its account goes, so
        // a word nothing could say in time is never said to the next reader.
        scope.launch {
            var current: String? = null
            tokens.tokens.collect { pair ->
                val previous = current
                current = pair?.accountId
                if (previous != null && current != previous) {
                    said()
                    _accepted.value = null
                }
            }
        }
    }

    /** Sends the acceptance of [version]. */
    fun press(version: Int): Press = Press(
        scope.async {
            val account = tokens.current()?.accountId
            val answer = documents.acceptTerms(version)
            if (answer is Outcome.Success && tokens.current()?.accountId == account) _accepted.value = version
            account to answer
        },
    )

    /**
     * The page [press] was made on is gone. Only an acceptance is told, and only
     * to the account that made it: a press that did not go through leaves the
     * version waiting, and every door still asks.
     */
    fun leave(press: Press) {
        scope.launch {
            val (account, answer) = press.sent.await()
            if (answer is Outcome.Success && tokens.current()?.accountId == account) _unsaid.value = true
        }
    }

    /** It has been said. */
    fun said() {
        _unsaid.value = false
    }
}
