// THE STREAM HOLDING ONE CLIP (Reel.md:5-9; jakob 2026-12-16, point 5d): a
// door that stands in no list whose media opens the stream — a notification, a
// reference or citing row, a comment's head row or card, a comment's target,
// the landing after creating or editing — opens the stream on that clip alone,
// and a swipe keeps it (`:9`, the list's first and last at once). Its one clip
// is the post the door named, as this device holds it: the post's page read it
// a moment before it handed on ([SeenPosts] keeps the freshest word), so the
// stream opens on it at once; a stream restored cold reads it afresh.

package com.cogra.feature.content

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.ViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewModelScope
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.atom.ButtonKind
import com.cogra.core.designsystem.v2.atom.ButtonSize
import com.cogra.core.designsystem.v2.atom.CograButton
import com.cogra.core.designsystem.v2.media.MEDIA_DISC_CORNER
import com.cogra.core.designsystem.v2.media.MediaDisc
import com.cogra.core.designsystem.v2.token.StreamOverlay
import com.cogra.domain.Outcome
import com.cogra.domain.PostView
import com.cogra.domain.content.SeenPosts
import com.cogra.domain.repo.ContentRepository
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import javax.inject.Inject

/** The one clip a door's stream holds: [post] once known; [failed] where no read could name it. */
data class DoorClip(val post: PostView? = null, val failed: Boolean = false)

/** The one-clip stream's clip, read once per opening. */
@HiltViewModel
class DoorClipViewModel @Inject constructor(
    private val content: ContentRepository,
    private val seen: SeenPosts,
) : ViewModel() {
    private val _clip = MutableStateFlow(DoorClip())
    val clip: StateFlow<DoorClip> = _clip.asStateFlow()

    private var postId: String? = null

    fun start(id: String) {
        if (postId == id) return
        postId = id
        val held = seen.lastSeen(id)
        if (held != null) {
            _clip.value = DoorClip(post = held)
            return
        }
        read(id)
    }

    /** `reel.stage.retry` on a clip no read could name: the clip is asked for again (Reel.md:173, :271). */
    fun retry() {
        val id = postId ?: return
        _clip.value = DoorClip()
        read(id)
    }

    private fun read(id: String) {
        viewModelScope.launch {
            val read = content.post(id, FEED_PAGE_SIZE, commentsAfter = null, includePending = true)
            val post = (read as? Outcome.Success)?.value?.post
            post?.let(seen::saw)
            _clip.value = DoorClip(post = post, failed = post == null)
        }
    }
}

/**
 * The one-clip stream's [StreamSource]: the clip once read, nothing offered
 * while it is still on its way. A clip that is not a stream clip after all
 * leaves an empty stream, which closes as a clip gone between the tap and the
 * open does; a clip no read could name stands as [StreamUnreadClip] instead.
 */
@Composable
fun rememberDoorStream(origin: DoorClipViewModel, postId: String): StreamSource {
    LaunchedEffect(origin, postId) { origin.start(postId) }
    val clip by origin.clip.collectAsStateWithLifecycle()
    return StreamSource(posts = listOfNotNull(clip.post), waiting = clip.post == null && !clip.failed)
}

/**
 * WHETHER THE POST'S PAGE HANDS ON TO THE STREAM (Reel.md:5): the post it
 * holds is a stream clip ([isStreamClip], the stream's own narrowing) and the
 * page has nothing of its own left to say — no answer no (`PostNotFound`,
 * `CommentNotFound` stay the whole screen) and no comment still being looked
 * up, so the thread never rises over a comment that is not there (`:11`).
 */
fun PostDetailUiState.handsOnToStream(): Boolean {
    val held = post ?: return false
    return !unresolved && !landingPending && held.isStreamClip()
}

/**
 * A ONE-CLIP STREAM WHOSE CLIP NO READ COULD NAME (Reel.md:271; jakob
 * 2026-12-17): the app reopened on it and its read failed. The stream opens
 * on that clip's place all the same — the outlined `Retry` alone, centred on
 * the stream's black, as for any clip that cannot load with no cover (`:171`),
 * its press asking for the clip again (`:173`), and the back disc its one way
 * out. NEVER the stream closes onto where its door stood, and NEVER the
 * post's page opens.
 */
@Composable
fun StreamUnreadClip(origin: StreamOrigin, onBack: () -> Unit, onRetry: () -> Unit) {
    Box(Modifier.fillMaxSize().background(StreamOverlay.Ground).dataNode(UNREAD_REEL)) {
        CograButton(
            text = stringResource(R.string.content_reel_retry),
            onClick = onRetry,
            kind = ButtonKind.Outlined,
            size = ButtonSize.Compact,
            // The bare face: no cover stands where no read could name the clip.
            testTag = (UNREAD_REEL / "stage" / "retry").keyed("unloaded-bare").tag,
            modifier = Modifier.align(Alignment.Center),
        )
        MediaDisc(
            label = origin.backLabel(),
            glyph = Icons.AutoMirrored.Filled.ArrowBack,
            onClick = onBack,
            node = UNREAD_REEL / "backDisc",
            modifier = Modifier.align(Alignment.TopStart).padding(MEDIA_DISC_CORNER),
        )
    }
}

private val UNREAD_REEL = DataNode("reel")
