// The Terms and the Privacy Policy over the real contract (api-spec.md
// `legalDocument`). Anonymous like every read, so no guard wraps it.

package com.cogra.network.repo

import com.apollographql.apollo.ApolloClient
import com.cogra.domain.Outcome
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalDocumentRepository
import com.cogra.domain.legal.LegalText
import com.cogra.domain.map
import com.cogra.network.fetch
import com.cogra.network.graphql.LegalDocumentQuery
import javax.inject.Inject
import javax.inject.Singleton
import com.cogra.network.graphql.type.LegalDocumentKind as WireKind

@Singleton
class LegalDocumentRepositoryImpl @Inject constructor(
    private val client: ApolloClient,
) : LegalDocumentRepository {

    override suspend fun inForce(kind: LegalDocumentKind): Outcome<List<LegalText>> =
        client.query(LegalDocumentQuery(kind.wire())).fetch().map { data ->
            data.legalDocument.inForce?.texts.orEmpty().map { LegalText(it.language, it.body) }
        }
}

private fun LegalDocumentKind.wire(): WireKind = when (this) {
    LegalDocumentKind.TERMS -> WireKind.TERMS
    LegalDocumentKind.PRIVACY_POLICY -> WireKind.PRIVACY_POLICY
}
