package com.cogra.feature.content.wizard

/**
 * Why one picked asset did not make it up.
 *
 * State names the reason; the screen resolves it to words. The copy
 * itself is blessed verbatim in `design/guidelines/copy-voice.md`
 * "Refused files" and lives in `strings.xml` like every other line the
 * app shows — carrying prose through the state layer is what made the
 * same sentence appear as a Kotlin literal in four files at once.
 *
 * **Screens say MB; the caps are MiB.** The enforced limit is the
 * binary one, so the number shown under-promises and can never turn a
 * file the product would have accepted into a refusal.
 */
enum class UploadFailure {
    /** The bytes did not decode as a picture — the client half of the decode gate (D11). */
    UNREADABLE_PICTURE,

    /** The bytes did not decode as a video. */
    UNREADABLE_VIDEO,

    /** Neither, so nothing can be done with the pick at all. */
    UNREADABLE_FILE,

    /** The chosen face did not decode. */
    UNREADABLE_COVER,

    /** The server refused the picture. */
    REFUSED_PICTURE,

    /** The server refused the clip. */
    REFUSED_VIDEO,

    /** The server refused the cover. */
    REFUSED_COVER,

    /** Over the still cap as CoGra encodes it, at the upload, never at the pick; no retry changes it. */
    PICTURE_TOO_BIG,

    /** Over a post's clip cap. */
    POST_VIDEO_TOO_BIG,

    /** Over a comment's clip cap — half a post's. */
    COMMENT_VIDEO_TOO_BIG,

    /** An eleventh picture: a post carries ten (`ComposePickedErrors`, copy-voice "Refused files"). */
    POST_PICTURE_COUNT,

    /** Pictures and a clip in one body: a post carries one or the other. */
    POST_MIXED_BODY,

    /**
     * A second clip — one more in a photos-app batch, or one picked while a
     * clip is staged: a post carries one video, the batch's first (round 22,
     * seam 245 ask 13 H; ComposePick.md).
     */
    POST_ONE_VIDEO,

    /** A fifth picture: a comment carries four (copy-voice "Refused files"). */
    COMMENT_PICTURE_COUNT,

    /**
     * A GIF with more than one frame: refused in words, never flattened to its
     * first (backlog item 33; `ComposePickedErrors.md:21`); a still GIF converts.
     */
    ANIMATED_GIF,

    /**
     * A clip picked at an edit. UNDRAWN — the edit's video path waits on the
     * cover step, so the edits refuse a new clip on the media row in the words
     * the web already says (`pick.ts` `VIDEO_AT_EDIT`); a deviation candidate
     * filed to design.
     */
    VIDEO_AT_EDIT,

    /** The upload never reached the server. */
    TRANSPORT,
}
