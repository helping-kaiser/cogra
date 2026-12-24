package com.cogra.feature.content

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import com.cogra.domain.PostView
import com.cogra.domain.content.SensitiveMark
import com.cogra.domain.content.SensitiveReveals
import com.cogra.domain.history.SeenTracker
import com.cogra.domain.stance.KeptPick
import com.cogra.domain.stance.KeptPickStore
import com.cogra.domain.store.IdentityStore
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import javax.inject.Inject

/** The stream as held across the reader's visits to the pages it opens: the trace, a profile, a tag. */
@HiltViewModel
class ReelViewModel @Inject constructor(
    private val reveals: SensitiveReveals,
    private val seen: SeenTracker,
    keptPicks: KeptPickStore,
    private val identity: IdentityStore,
) : ViewModel() {
    private val _session = MutableStateFlow<StreamSession?>(null)
    val session: StateFlow<StreamSession?> = _session.asStateFlow()

    /** SENSITIVE CONTENT KEEPS ITS VEIL, shared with every surface: each body the reader chose to look at. */
    val revealed: StateFlow<Map<String, SensitiveMark>> = reveals.revealed

    fun onReveal(nodeId: String, mark: SensitiveMark) = reveals.reveal(nodeId, mark)

    /**
     * A CLIP STANDING ON THE STAGE IS SEEN, once, whatever list the stream
     * narrows (seam 511 G9; History.md:5): the app's one seen tracker, which
     * ignores an id already reported this session. An origin with a cut of
     * its own — the feed's tail — reports through its own ([StreamSource.onSeen]).
     */
    fun onSeen(postId: String) = seen.saw(listOf(postId))

    /** The reading paused: the stream left. */
    fun onSeenCheckpoint() = seen.flush()

    /** The origin's list as it stands now; the first offer opens the stream on [postId]. */
    internal fun offer(origin: List<PostView>, hasMore: Boolean, postId: String) {
        _session.update { held -> held?.offered(origin, hasMore) ?: StreamSession.open(origin, postId, hasMore) }
    }

    private val _paused = MutableStateFlow<String?>(null)

    /**
     * THE CLIP THE READER PAUSED BY A TAP (`Reel.md:39`, `:41`), held with the
     * stream rather than the screen, so it stands paused when the stream comes
     * back from a page it opened or a sheet over it closes (`:169`).
     */
    val paused: StateFlow<String?> = _paused.asStateFlow()

    fun onPause(postId: String) {
        _paused.value = postId
    }

    fun onPlay(postId: String) = _paused.update { pausedAfterPlay(it, postId) }

    /** A clip took the stage: a pause never carries over to another clip (`Reel.md:47`). */
    fun onStageClip(postId: String) = _paused.update { pausedAfterStage(it, postId) }

    /** The account's kept picks, live: what `reel.caption.pending` reads (Reel.md:71-75). */
    val kept: StateFlow<List<KeptPick>> =
        keptPicks.watch().stateIn(viewModelScope, SharingStarted.WhileSubscribed(SUBSCRIBED_MS), emptyList())

    private val _keyHere = MutableStateFlow(true)

    /** Whether the key is on this device, which turns `Waiting for your key` into `Waiting for your review`. */
    val keyHere: StateFlow<Boolean> = _keyHere.asStateFlow()

    /**
     * The stream came back (ON_RESUME): whether the key is here is read again,
     * so a restore taken on its own screen turns the line (PadPending.md:15).
     */
    fun readKey() {
        viewModelScope.launch { _keyHere.value = identity.actorSeed() != null }
    }

    private val _landingSpent = MutableStateFlow(false)

    /** The reader left the stream for another page: a landing stream counts as any from here on. */
    val landingSpent: StateFlow<Boolean> = _landingSpent.asStateFlow()

    fun leftStream() {
        _landingSpent.value = true
    }
}

/** How long the kept picks stay watched once the stream stops collecting them (a configuration change). */
private const val SUBSCRIBED_MS = 5_000L
