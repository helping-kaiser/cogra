package com.cogra.domain.testing

import com.cogra.domain.removal.RemovedMarks
import com.cogra.domain.removal.RemovedMeanwhile

/**
 * The edit's removed-meanwhile read over a scripted removal: by default the
 * re-read answers a mark, so only a refusal at the edit's own id reaches it.
 */
fun removedMeanwhile(
    repository: ScriptedRemovalRepository = ScriptedRemovalRepository(),
    marks: RemovedMarks = RemovedMarks(),
): RemovedMeanwhile = RemovedMeanwhile(repository, marks)
