// THE REPORT'S KEPT WORDS (ReportProblem.md:29, :31): Back keeps them, and
// so does the handoff to mail, until the reader clears them in the field.
// The page's ViewModel is scoped to its back-stack entry and cleared on pop,
// so the words live here, once for the app's life.
//
// KEPT BESIDE THE ACCOUNT THAT TYPED THEM, as a draft is (SignOutConfirm.md
// :19, :21; seam 504 D2): hidden under any other account, back when theirs
// returns, and kept by a remembered sign-out. They go with the custody set —
// a don't-remember sign-out (`Erase them and sign out` among it) drops the
// leaving account's, and erasing everything from the app drops every
// account's ([com.cogra.domain.identity.SignOut]). Memory only, like the
// stance attempts beside it ([com.cogra.domain.stance.StanceAttempts]): a
// process death forgets them.

package com.cogra.domain.report

import javax.inject.Inject
import javax.inject.Singleton

/** Every account's kept report words on this device, each account's apart. */
@Singleton
class ReportWords @Inject constructor() {
    private val accounts = mutableMapOf<String, String>()

    /** The words [owner] kept; empty when it kept none. */
    @Synchronized
    fun of(owner: String): String = accounts[owner].orEmpty()

    /** Keeps [words] as [owner]'s; an empty field keeps nothing (ReportProblemEmpty.md:13). */
    @Synchronized
    fun keep(owner: String, words: String) {
        if (words.isEmpty()) accounts.remove(owner) else accounts[owner] = words
    }

    /** Drops [owner]'s words — the don't-remember sign-out's. */
    @Synchronized
    fun forget(owner: String) {
        accounts.remove(owner)
    }

    /** Drops every account's words — erasing everything from the app. */
    @Synchronized
    fun forgetAll() {
        accounts.clear()
    }
}
