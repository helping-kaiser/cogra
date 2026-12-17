// WHAT A PICK KEPT ON THE STREAM'S CLIP WAITS ON (Reel.md:71-75; jakob
// 2026-12-16, point 5g): the stream draws no stance control, so the line a
// card's control carries under its face (`PadPending.md`, `PadPendingReview.md`)
// stands in the caption instead, directly above the title — read by the
// stance's own rule (`StanceControlRoute.kt`, `KeptFace`): a pick kept with
// the key not on this device waits for the key; with the key here, a kept
// plain pick waits for the review. The web's twin is the stance control's
// `onKept` handed to `reel-caption.tsx`.

package com.cogra.feature.content

import com.cogra.domain.stance.KeptFamily
import com.cogra.domain.stance.KeptPick
import com.cogra.domain.stance.StanceTarget
import com.cogra.domain.stance.keptFor

/** What `reel.caption.pending` reads for one clip's post. */
enum class StreamPending {
    /** `Waiting for your key` (Reel.md:71). */
    KEY,

    /** `Waiting for your review` (Reel.md:73). */
    REVIEW,
}

/**
 * The line for [postId], given the account's [kept] picks and whether the key
 * is on this device; null where no pick is kept pending on the post (Reel.md:75).
 * A post's pick is a plain opinion — the vouch-back's family keeps picks toward
 * people, never toward a post.
 */
internal fun streamPending(kept: List<KeptPick>, postId: String, keyHere: Boolean): StreamPending? {
    kept.keptFor(StanceTarget.Node(postId), KeptFamily.OPINION) ?: return null
    return if (keyHere) StreamPending.REVIEW else StreamPending.KEY
}
