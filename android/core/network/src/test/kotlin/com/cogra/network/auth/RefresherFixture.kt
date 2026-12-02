// The suites' refresher, on a clock that stands still: the retry window never
// closes by itself, so a suite that is not about the window never depends on
// how long its run takes. A factory named after its class (Kotlin coding
// conventions, "Function names") keeps every suite's call as it was;
// RefreshTest drives the clock itself through the constructor.

package com.cogra.network.auth

import com.apollographql.apollo.ApolloClient
import com.cogra.domain.identity.EndLocalSession
import com.cogra.domain.store.TokenStore
import javax.inject.Provider

internal fun SessionRefresher(
    tokens: TokenStore,
    endLocalSession: EndLocalSession,
    client: Provider<ApolloClient>,
): SessionRefresher = SessionRefresher(tokens, endLocalSession, client, ElapsedClock { 0L })
