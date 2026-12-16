// Whether the active account's key is on this device now — read again when a
// restore begun at the composer's or the reply's seal returns there
// (Restore.md:39; jakob 2026-12-16, point 20), so the seal's Sign stands once
// the key is here. It reads, and signs nothing.

package com.cogra.app.navigation

import androidx.lifecycle.ViewModel
import com.cogra.domain.store.IdentityStore
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject

@HiltViewModel
class KeyHereViewModel @Inject constructor(private val identity: IdentityStore) : ViewModel() {

    /** The active account's actor seed is held on this device. */
    suspend fun keyOnDevice(): Boolean = identity.actorSeed() != null
}
