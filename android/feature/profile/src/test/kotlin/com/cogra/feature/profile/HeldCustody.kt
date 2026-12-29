package com.cogra.feature.profile

import com.cogra.domain.store.IdentityStore
import kotlinx.coroutines.CompletableDeferred

/** The device's custody, one removal of which can be held open: the material stays until the test lets it go. */
internal class HeldCustody(private val custody: IdentityStore) : IdentityStore by custody {
    private var gate: CompletableDeferred<Unit>? = null

    /** Holds the next removal; every later one passes. */
    fun holdOneRemoval(): CompletableDeferred<Unit> = CompletableDeferred<Unit>().also { gate = it }

    override suspend fun clearHandshake(stagedWriteId: String) {
        val held = gate
        gate = null
        held?.await()
        custody.clearHandshake(stagedWriteId)
    }
}
