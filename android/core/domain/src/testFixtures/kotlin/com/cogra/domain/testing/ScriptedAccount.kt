package com.cogra.domain.testing

import com.cogra.domain.AccountState
import com.cogra.domain.Outcome
import com.cogra.domain.UserProfile

/** The signed-in reader's own account: whoever [profile] says, a member unless a test sets another. */
class ScriptedAccount : ThrowingAccountRepository() {
    var profile: UserProfile? = UserProfile("u1", "jakob", null, AccountState.MEMBER, true, null)

    override suspend fun me(): Outcome<UserProfile?> = Outcome.Success(profile)
}
