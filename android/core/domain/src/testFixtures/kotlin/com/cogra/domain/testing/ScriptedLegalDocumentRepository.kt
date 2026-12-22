package com.cogra.domain.testing

import com.cogra.domain.Outcome
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalDocumentRepository
import com.cogra.domain.legal.LegalText

/** The legal texts, scripted: one short English text of each document unless a test sets another answer. */
class ScriptedLegalDocumentRepository(
    var answer: (LegalDocumentKind) -> Outcome<List<LegalText>> = { kind ->
        Outcome.Success(listOf(LegalText("en", "## The $kind text\n\nWords.")))
    },
) : LegalDocumentRepository {
    val reads = mutableListOf<LegalDocumentKind>()

    override suspend fun inForce(kind: LegalDocumentKind): Outcome<List<LegalText>> {
        reads += kind
        return answer(kind)
    }
}
