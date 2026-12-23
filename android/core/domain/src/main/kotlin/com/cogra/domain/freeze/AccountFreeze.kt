// THE FREEZE COGRA PUT ON AN ACCOUNT (auth.md "A frozen account"), as this
// device last learned it. It is kept per account, outside the account's custody
// slot: a frozen account opens on its frozen screen at a cold start before any
// answer, and a device that learned of a legal hold still knows it after the
// process died, so its sign-out goes on clearing nothing.

package com.cogra.domain.freeze

import com.cogra.domain.store.TokenStore
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.flatMapLatest
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.flow.map
import javax.inject.Inject

/** The two kinds of freeze (`AccountFreeze`, schema.graphql). */
enum class AccountFreeze {
    /** The holder can still reach their key. */
    ORDINARY,

    /** A legal hold: nothing of the account is cleared, on this device either. */
    HOLD,
    ;

    companion object {
        /**
         * The server's word for a freeze that stands. One this build cannot name
         * is the kind that clears nothing: a wrong hold keeps a key out of sight
         * until the next answer, a wrong ordinary freeze could clear one.
         */
        fun ofWire(word: String?): AccountFreeze = entries.firstOrNull { it.name == word } ?: HOLD
    }
}

/** What this device last learned of each account's freeze. */
interface AccountFreezeStore {
    /** The account's freeze, null while none is known; emits the stored value first. */
    fun watch(account: String): Flow<AccountFreeze?>

    /** The server's answer about [account]; null is an account that is not frozen. */
    suspend fun record(account: String, freeze: AccountFreeze?)
}

/** Whose session this device holds, and the freeze that account is under. */
data class ReaderFreeze(val account: String?, val freeze: AccountFreeze?)

/** The signed-in account's freeze, read together with whose session it is: never one without the other. */
class WatchReaderFreeze @Inject constructor(
    private val tokens: TokenStore,
    private val freezes: AccountFreezeStore,
) {
    @OptIn(ExperimentalCoroutinesApi::class)
    operator fun invoke(): Flow<ReaderFreeze> =
        tokens.tokens.map { it?.accountId }.distinctUntilChanged().flatMapLatest { account ->
            if (account == null) {
                flowOf(ReaderFreeze(account = null, freeze = null))
            } else {
                freezes.watch(account).map { ReaderFreeze(account, it) }
            }
        }.distinctUntilChanged()
}
