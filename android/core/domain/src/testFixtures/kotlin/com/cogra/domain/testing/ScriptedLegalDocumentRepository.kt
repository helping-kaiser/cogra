package com.cogra.domain.testing

import com.cogra.domain.Outcome
import com.cogra.domain.legal.AccountTerms
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalDocumentRepository
import com.cogra.domain.legal.LegalText
import com.cogra.domain.map

/**
 * The legal texts, scripted: one short English text of each document unless a
 * test sets another answer, nothing waiting for the account, and every
 * acceptance taken.
 */
class ScriptedLegalDocumentRepository(
    var answer: (LegalDocumentKind) -> Outcome<List<LegalText>> = { kind ->
        Outcome.Success(listOf(LegalText("en", "## The $kind text\n\nWords.")))
    },
) : LegalDocumentRepository {
    /** The reads anyone can make, in order. */
    val reads = mutableListOf<LegalDocumentKind>()

    /** How often the account's own read was made. */
    var accountReads = 0

    /** The versions an acceptance named, in order. */
    val accepted = mutableListOf<Int>()

    var accountTerms: suspend () -> Outcome<AccountTerms> = {
        answer(LegalDocumentKind.TERMS).map { AccountTerms(it, toAccept = null) }
    }

    /** What a press answers; suspends for as long as a test holds the answer back. */
    var acceptance: suspend (version: Int) -> Outcome<Unit> = { Outcome.Success(Unit) }

    /** [version] waits for the account, with [body] as its English text. */
    fun waits(version: Int, body: String) {
        accountTerms = { Outcome.Success(AccountTerms(listOf(LegalText("en", body)), version)) }
    }

    override suspend fun inForce(kind: LegalDocumentKind): Outcome<List<LegalText>> {
        reads += kind
        return answer(kind)
    }

    override suspend fun termsForAccount(): Outcome<AccountTerms> {
        accountReads += 1
        return accountTerms()
    }

    override suspend fun acceptTerms(version: Int): Outcome<Unit> {
        accepted += version
        return acceptance(version)
    }
}
