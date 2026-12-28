package com.cogra.feature.content

import com.cogra.domain.PostView
import com.cogra.domain.removal.payloadRemoved

/**
 * WHETHER A POST IS ONE OF THE STREAM'S CLIPS — the one predicate the card's
 * tap and the stream's narrowing share, so a clip whose tap opens the stream
 * is always one the stream carries, and the reverse.
 *
 * "ALWAYS the stream carries every clip at least as tall as it is wide,
 * portrait or square … a clip wider than tall staying out of the stream and
 * opening its post" (`Reel.md:3`; squares since round 35, seam 511 G1). A post
 * is one when:
 *
 * - it is a POST — the type says so: a comment's clip never streams (`:55`);
 * - its body is ONE CLIP, a single attachment that plays — "at most ten
 *   pictures, or one video" (`MediaAttachment.prompt.md:13`);
 * - nothing of it is removed: a removed body draws its mark, never a clip;
 * - its shape, width over height, is at most 1 — as tall as it is wide or
 *   taller (the attachment's `aspectRatio`, which the server derives from
 *   the stored bytes). A clip whose post states no shape streams like any
 *   other (Reel.md:37 (design round 89 reel fill, d0a3c5c6c)): it reads square
 *   here, the domain's fallback, and stands at the shape the player reports.
 */
internal fun PostView.isStreamClip(): Boolean {
    val clip = attachments.singleOrNull() ?: return false
    if (!clip.isVideo || payloadRemoved(content, attachments, attachmentsStatus)) return false
    return clip.aspectRatio <= SQUARE
}

/** A list narrowed to its stream clips, in the list's own order — never re-ordered (`Reel.md:3`). */
internal fun List<PostView>.streamClips(): List<PostView> = filter { it.isStreamClip() }

/** Width over height of a square: the widest shape the stream carries. */
private const val SQUARE = 1f

/**
 * THE CARD'S OWN TAP — its words: a stream clip's opens the list's stream on it,
 * as its media does, its post having no page of its own (`Reel.md:5`); the card
 * stands in a list whose media opens the stream, so the one-clip GIVEN of `:7`
 * does not hold (design, round 88 lane C). Every other card's tap opens its
 * post, and so does every card in a list that hands no [onOpenStream].
 */
internal fun wordsDoor(post: PostView, onOpenStream: ((String) -> Unit)?, onClick: () -> Unit): () -> Unit {
    val stream = onOpenStream?.takeIf { post.isStreamClip() } ?: return onClick
    return { stream(post.id) }
}
