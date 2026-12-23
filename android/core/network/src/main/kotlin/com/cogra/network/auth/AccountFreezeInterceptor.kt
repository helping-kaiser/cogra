// THE ONE PLACE A FREEZE IS LEARNED FROM (auth.md "A frozen account"): every
// answer of the API passes here before the screen that asked reads it, so the
// shell has turned to the frozen screen by the time a refusal could be drawn.
//
// - An answer that names the account says how it stands: the sign-in, the
//   refresh and the `me` read. Each is recorded against the account it names,
//   the sign-in's before its session is stored.
// - A write refused with `ACCOUNT_FROZEN` says it of the session that sent it.
//   A write that speaks for somebody else says nothing here: the device lock's
//   sign-in leg carries a token of its own, and a mailed link belongs to the
//   account it was mailed to, which need not be the one signed in.
//
// The upload's part route is no GraphQL and records its own (ChunkedUpload.kt).

package com.cogra.network.auth

import com.apollographql.apollo.api.ApolloRequest
import com.apollographql.apollo.api.ApolloResponse
import com.apollographql.apollo.api.Mutation
import com.apollographql.apollo.api.Operation
import com.apollographql.apollo.interceptor.ApolloInterceptor
import com.apollographql.apollo.interceptor.ApolloInterceptorChain
import com.cogra.domain.CograLog
import com.cogra.domain.freeze.AccountFreeze
import com.cogra.domain.freeze.AccountFreezeStore
import com.cogra.domain.store.TokenStore
import com.cogra.network.ACCOUNT_FROZEN
import com.cogra.network.graphql.ConfirmAccountDeletionMutation
import com.cogra.network.graphql.ConfirmEmailChangeMutation
import com.cogra.network.graphql.LogInMutation
import com.cogra.network.graphql.MeQuery
import com.cogra.network.graphql.RefreshSessionMutation
import com.cogra.network.graphql.VerifyEmailMutation
import com.cogra.network.graphql.fragment.AuthSessionFields
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.emitAll
import kotlinx.coroutines.flow.flow
import kotlinx.coroutines.flow.onEach
import java.io.IOException
import com.cogra.network.graphql.type.AccountFreeze as WireFreeze

class AccountFreezeInterceptor(
    private val tokens: TokenStore,
    private val freezes: AccountFreezeStore,
) : ApolloInterceptor {

    override fun <D : Operation.Data> intercept(
        request: ApolloRequest<D>,
        chain: ApolloInterceptorChain,
    ): Flow<ApolloResponse<D>> = flow {
        // Read before the send: a refusal belongs to the session that asked.
        val asking = if (request.speaksForTheSession()) sessionAccount() else null
        emitAll(chain.proceed(request).onEach { learn(it, asking) })
    }

    private suspend fun learn(response: ApolloResponse<*>, asking: String?) {
        when (val data = response.data) {
            is LogInMutation.Data -> data.logIn.auth?.authSessionFields?.let { learn(it) }
            is RefreshSessionMutation.Data -> data.refreshSession.auth?.authSessionFields?.let { learn(it) }
            is MeQuery.Data -> data.me?.let { freezes.learned(it.id, it.accountFreeze?.toDomain()) }
        }
        val refusal = response.errors?.firstOrNull { it.extensions?.get("code") == ACCOUNT_FROZEN } ?: return
        val kind = AccountFreeze.ofWire(refusal.extensions?.get("accountFreeze") as? String)
        asking?.let { freezes.learned(it, kind) }
    }

    private suspend fun learn(session: AuthSessionFields) {
        session.user?.let { freezes.learned(it.id, it.accountFreeze?.toDomain()) }
    }

    private suspend fun sessionAccount(): String? = try {
        tokens.current()?.accountId
    } catch (_: IOException) {
        null
    }
}

private fun WireFreeze.toDomain(): AccountFreeze = AccountFreeze.ofWire(rawValue)

private fun ApolloRequest<*>.speaksForTheSession(): Boolean =
    operation is Mutation<*> &&
        operation !is VerifyEmailMutation &&
        operation !is ConfirmEmailChangeMutation &&
        operation !is ConfirmAccountDeletionMutation &&
        httpHeaders.orEmpty().none { it.name == EXPLICIT_BEARER_HEADER || it.name == ANONYMOUS_HEADER }

/** Records what the server said; a disk that does not take it never costs the caller its answer. */
internal suspend fun AccountFreezeStore.learned(account: String, freeze: AccountFreeze?) {
    try {
        record(account, freeze)
    } catch (e: IOException) {
        CograLog.w("AccountFreeze", e) { "could not keep the account's freeze" }
    }
}
