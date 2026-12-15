package com.cogra.feature.profile

import com.cogra.domain.didntsign.DidntSignRows
import com.cogra.domain.didntsign.ProfileChangeNotLanded
import com.cogra.domain.repo.WriteRepository
import com.cogra.domain.store.TokenStore
import com.cogra.domain.testing.InMemoryDidntSignStore
import com.cogra.domain.testing.ThrowingWriteRepository
import kotlinx.coroutines.CoroutineScope

/** The profile change's holder over an in-memory `Didn't sign` store, for tests that read no rows. */
internal fun testProfileChanges(
    session: TokenStore,
    scope: CoroutineScope,
    store: InMemoryDidntSignStore = InMemoryDidntSignStore(),
    writes: WriteRepository = ThrowingWriteRepository(),
): ProfileChanges = ProfileChanges(session, scope, DidntSignRows(store, writes), ProfileChangeNotLanded(session))
