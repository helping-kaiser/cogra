// The viewer's staged writes over the real contract (`User.stagedWrites`,
// api-spec.md "Queries"): every state, across devices, read page by page to
// the end. web's twin is `writes-api.ts` `fetchViewerStagedWrites`.

package com.cogra.network.repo

import com.apollographql.apollo.ApolloClient
import com.apollographql.apollo.api.Optional
import com.cogra.domain.Outcome
import com.cogra.domain.StagedWriteView
import com.cogra.domain.didntsign.ViewerStagedWritesRepository
import com.cogra.network.auth.AuthGuard
import com.cogra.network.fetch
import com.cogra.network.graphql.ViewerStagedWritesPageQuery
import com.cogra.network.toDomain
import com.cogra.network.unauthenticatedRefusal
import javax.inject.Inject
import javax.inject.Singleton

/** How many pages the set may take before the read gives up (50 apiece), as the web reads it. */
internal const val VIEWER_WRITES_MAX_PAGES = 20

/** Why a set longer than the read takes is no answer. */
class NotReadToTheEndException : Exception("the viewer's staged writes were not read to their end")

@Singleton
class ViewerStagedWritesRepositoryImpl @Inject constructor(
    private val client: ApolloClient,
    private val guard: AuthGuard,
) : ViewerStagedWritesRepository {

    override suspend fun viewerStagedWrites(): Outcome<List<StagedWriteView>> {
        val writes = mutableListOf<StagedWriteView>()
        var after: String? = null
        repeat(VIEWER_WRITES_MAX_PAGES) {
            val page = guard.run {
                client.query(ViewerStagedWritesPageQuery(after = Optional.presentIfNotNull(after))).fetch()
            }
            val connection = when (page) {
                // No viewer: nothing about this account's writes is known.
                is Outcome.Success -> page.value.me?.stagedWrites ?: return unauthenticatedRefusal()
                is Outcome.Refused -> return page
                is Outcome.Failed -> return page
            }
            writes += connection.edges.map { it.node.stagedWriteFields.toDomain() }
            if (!connection.pageInfo.hasNextPage) return Outcome.Success(writes)
            after = connection.pageInfo.endCursor ?: return Outcome.Failed(NotReadToTheEndException())
        }
        return Outcome.Failed(NotReadToTheEndException())
    }
}
