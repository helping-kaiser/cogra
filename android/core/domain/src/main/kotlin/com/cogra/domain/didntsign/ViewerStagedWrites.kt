package com.cogra.domain.didntsign

import com.cogra.domain.Outcome
import com.cogra.domain.StagedWriteView

/**
 * The viewer's staged writes in every state, across devices
 * (`User.stagedWrites`; the resolver lists every state, landed ones
 * included, until a redaction or the collection takes a write's payload).
 * A `Didn't sign` row's Retry reads them before it signs afresh, so it never
 * signs a second act beside a first try that is still alive (seam 650 point
 * 2). web's twin is `writes-api.ts` `fetchViewerStagedWrites`.
 */
interface ViewerStagedWritesRepository {
    /**
     * Every staged write of the viewer, read to the last page, newest first
     * as the server lists them. A set not read whole is no answer: a caller
     * deciding that nothing is staged must never decide it from part of it.
     */
    suspend fun viewerStagedWrites(): Outcome<List<StagedWriteView>>
}
