// The Terms and the Privacy Policy over the real contract (api-spec.md
// `legalDocument`, `User.termsToAccept`, `acceptTerms`). The version in force
// is read by anyone, so no guard wraps it; the Terms as an account meets them,
// and their acceptance, are the account's own.

package com.cogra.network.repo

import com.apollographql.apollo.ApolloClient
import com.cogra.domain.ErrorCode
import com.cogra.domain.Outcome
import com.cogra.domain.UserError
import com.cogra.domain.flatMap
import com.cogra.domain.legal.AccountTerms
import com.cogra.domain.legal.LegalDocumentKind
import com.cogra.domain.legal.LegalDocumentRepository
import com.cogra.domain.legal.LegalText
import com.cogra.domain.map
import com.cogra.domain.store.TokenStore
import com.cogra.network.GraphQlFaultException
import com.cogra.network.auth.AuthGuard
import com.cogra.network.fetch
import com.cogra.network.graphql.AcceptTermsMutation
import com.cogra.network.graphql.LegalDocumentQuery
import com.cogra.network.graphql.TermsForAccountQuery
import com.cogra.network.graphql.fragment.LegalVersionFields
import com.cogra.network.graphql.type.AcceptTermsInput
import com.cogra.network.payloadOutcome
import com.cogra.network.unauthenticatedRefusal
import javax.inject.Inject
import javax.inject.Singleton
import com.cogra.network.graphql.type.LegalDocumentKind as WireKind

@Singleton
class LegalDocumentRepositoryImpl @Inject constructor(
    private val client: ApolloClient,
    private val guard: AuthGuard,
    private val tokens: TokenStore,
) : LegalDocumentRepository {

    override suspend fun inForce(kind: LegalDocumentKind): Outcome<List<LegalText>> =
        client.query(LegalDocumentQuery(kind.wire())).fetch().map { data ->
            data.legalDocument.inForce?.legalVersionFields.texts()
        }.faultAsAnswer()

    // An account the server did not resolve is a refusal, never a reader who
    // owes nothing.
    override suspend fun termsForAccount(): Outcome<AccountTerms> = guard.run {
        client.query(TermsForAccountQuery()).fetch().flatMap { data ->
            val me = data.me ?: return@flatMap unauthenticatedRefusal()
            val waiting = me.termsToAccept?.legalVersionFields
            val shown = waiting ?: data.legalDocument.inForce?.legalVersionFields
            Outcome.Success(AccountTerms(shown.texts(), toAccept = waiting?.version))
        }
    }.faultAsAnswer()

    // The guard may replay the call after a refresh. Another account active by
    // then has read no text, so nothing is accepted in its name.
    override suspend fun acceptTerms(version: Int): Outcome<Unit> {
        val owner = tokens.current()?.accountId
        return guard.run {
            if (tokens.current()?.accountId != owner) {
                Outcome.Failed(AccountChangedException())
            } else {
                client.mutation(AcceptTermsMutation(AcceptTermsInput(version = version)))
                    .payloadOutcome({ it.acceptTerms.userErrors.map { e -> e.userErrorFields } }) {
                        it.acceptTerms.user
                    }.map { }
            }
        }.faultAsAnswer()
    }
}

private fun LegalVersionFields?.texts(): List<LegalText> =
    this?.texts.orEmpty().map { LegalText(it.language, it.body) }

/**
 * A server fault rides GraphQL's errors array (api-spec.md "Errors are
 * tiered") and is an ANSWER: the page says it did not go through, and keeps
 * "didn't send" for no answer at all (TermsAccept.md:23, :25).
 */
private fun <T> Outcome<T>.faultAsAnswer(): Outcome<T> {
    val fault = (this as? Outcome.Failed)?.cause as? GraphQlFaultException ?: return this
    return Outcome.Refused(listOf(UserError(ErrorCode.INTERNAL, fault.message.orEmpty())))
}

private fun LegalDocumentKind.wire(): WireKind = when (this) {
    LegalDocumentKind.TERMS -> WireKind.TERMS
    LegalDocumentKind.PRIVACY_POLICY -> WireKind.PRIVACY_POLICY
    LegalDocumentKind.IMPRINT -> WireKind.IMPRINT
}
