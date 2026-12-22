package com.cogra.core.designsystem.v2.compose

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.core.designsystem.v2.token.Space
import com.cogra.core.designsystem.v2.token.ThemePreviews

/*
 * The two upload notices (`design/components/compose/UploadNotice.jsx`).
 *
 * Upload runs in the background from the moment a picture has its crop —
 * the crop happens on the device and only the cropped export is ever
 * uploaded — so **most posts never show either**. These appear only when
 * the author outruns the network.
 */

/**
 * The seal's gate: nothing signs until the content it signs exists. The
 * commit stays enabled beside it — a press is held until the bytes land
 * (`SealFooter.jsx`).
 *
 * The words are fixed by the component prompt and carry the count, so the
 * ring beside them is decoration rather than the message — which is why it
 * is not separately described to a screen reader.
 */
@Composable
fun UploadStatusLine(
    done: Int,
    total: Int,
    modifier: Modifier = Modifier,
    media: UploadMedia = UploadMedia.Pictures,
    testTag: String? = null,
    /** The gate's data-node on a registered screen: the line's words wear its `line`. */
    node: DataNode? = null,
) {
    // Strictly the in-flight gate (component prompt lines 1, 11): nothing
    // is uploading when there is nothing to upload, so the line never
    // draws "Uploading 0 of 0" — a caller's own gate is the first line of
    // defence, this is the component's own.
    if (total <= 0) return
    Row(
        modifier = modifier
            .then(if (node == null && testTag != null) Modifier.testTag(testTag) else Modifier)
            .dataNode(node)
            // The count changes while the author reads the seal; a polite
            // region announces it without interrupting them.
            .semantics { liveRegion = LiveRegionMode.Polite },
        horizontalArrangement = Arrangement.spacedBy(Space.x2, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        CircularProgressIndicator(
            progress = { if (total == 0) 0f else done.toFloat() / total },
            modifier = Modifier.size(RingSize),
            color = MaterialTheme.colorScheme.primary,
            trackColor = MaterialTheme.colorScheme.outlineVariant,
            strokeWidth = RingStroke,
            strokeCap = StrokeCap.Round,
            gapSize = 0.dp,
        )
        Text(
            // The pictures' noun counts: one picture is `the picture`
            // (jakob 2026-10-05); a clip is one thing already.
            text = "Uploading $done of $total — signing waits for the ${gateNoun(media, total)}.",
            style = MaterialTheme.typography.bodyMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            modifier = Modifier.dataNode(node?.div("line")),
        )
    }
}

/**
 * The noun the gate waits on: `the video`, an edit's new `cover`, `the
 * picture` at one, `the pictures` (UploadNotice.jsx).
 */
internal fun gateNoun(media: UploadMedia, total: Int): String = when {
    media == UploadMedia.Video -> "video"
    media == UploadMedia.Cover -> "cover"
    total == 1 -> "picture"
    else -> "pictures"
}

/**
 * The gate's fault reading in words: the fact, then what the gate waits for —
 * `it` for one thing, `them` from two pictures up (copy-voice, ask 13 G).
 */
internal fun gateFaultLines(media: UploadMedia, failed: Int, limited: Boolean = false): Pair<String, String> = when {
    // The rate limit: one line whatever the media and the count
    // (ComposeSealUploading.md:45, ReplySealUploadFailed.md:29).
    limited -> UPLOAD_LIMIT_LINE to "Signing waits for it."
    media == UploadMedia.Video -> "The video didn't upload." to "Signing waits for it."
    // The cover being one picture, its fault keeps the one-picture line.
    media == UploadMedia.Cover -> failedPicturesLine(1) to "Signing waits for it."
    failed > 1 -> failedPicturesLine(failed) to "Signing waits for them."
    else -> failedPicturesLine(1) to "Signing waits for it."
}

/**
 * THE GATE'S FAULT READING (`UploadStatusLine` `failed`, jakob 2026-10-01):
 * an upload failed while the seal waits on it, so the ring and the count
 * give way to the failure's fact in the error ink, the gate's consequence
 * in the quiet voice, and `Retry` — the commit is disabled at this reading
 * only, and this line says why. No `Remove it`: the seal reads back, and
 * what the post carries is changed one stage back. [failed] counts the
 * pictures that failed: from two up the line is the plural, `3 pictures
 * didn't upload. Signing waits for them.` [limited] is every failure being
 * the rate limit's: the gate reads `Limit reached for now. Signing waits for
 * it.` with Retry (AvatarSeal.md:85, ComposeSealUploading.md:45).
 */
@Composable
fun UploadGateFailedLine(
    onRetry: () -> Unit,
    modifier: Modifier = Modifier,
    media: UploadMedia = UploadMedia.Pictures,
    failed: Int = 1,
    limited: Boolean = false,
    testTag: String? = null,
    /**
     * The gate's data-node on a registered screen. Its fact, its consequence and
     * its Retry are spans of one line, so only the line wears it.
     */
    node: DataNode? = null,
) {
    val retry = TextLinkStyles(style = SpanStyle(color = MaterialTheme.colorScheme.primary))
    val (message, consequence) = gateFaultLines(media, failed, limited)
    val text = buildAnnotatedString {
        withStyle(SpanStyle(color = MaterialTheme.colorScheme.error)) { append(message) }
        append(" ")
        withStyle(SpanStyle(color = MaterialTheme.colorScheme.onSurfaceVariant)) { append(consequence) }
        append(" ")
        withStyle(MaterialTheme.typography.labelLarge.toSpanStyle()) {
            withLink(LinkAnnotation.Clickable("retry", retry) { onRetry() }) { append("Retry") }
        }
    }
    Text(
        text = text,
        style = MaterialTheme.typography.bodyMedium,
        textAlign = TextAlign.Center,
        modifier = modifier
            .then(if (node == null && testTag != null) Modifier.testTag(testTag) else Modifier)
            .dataNode(node)
            .semantics { liveRegion = LiveRegionMode.Polite },
    )
}

/**
 * THE GATE'S REFUSED READING (`UploadStatusLine` `refused`, round 51 act 2):
 * the server refused the picture at upload, so the failure's fact stands alone
 * in the error ink — no `Signing waits for it.`, which would wait for ever, and
 * no `Retry`, which cannot change the answer. The commit stays disabled and the
 * way out is one stage back. The fact is the whole line, so the gate's node
 * names it; there is no separate `message` part to tag.
 */
@Composable
fun UploadGateRefusedLine(
    modifier: Modifier = Modifier,
    media: UploadMedia = UploadMedia.Pictures,
    testTag: String? = null,
    /** The gate's data-node on a registered screen, worn by the line. */
    node: DataNode? = null,
) {
    Text(
        text = gateFaultLines(media, failed = 1).first,
        style = MaterialTheme.typography.bodyMedium,
        color = MaterialTheme.colorScheme.error,
        textAlign = TextAlign.Center,
        modifier = modifier
            .then(if (node == null && testTag != null) Modifier.testTag(testTag) else Modifier)
            .dataNode(node)
            .semantics { liveRegion = LiveRegionMode.Polite },
    )
}

/**
 * The failure's words and its ways out.
 *
 * **Direction by words, never by colour alone**: the `error` tint marks the
 * fact, and Retry / Remove it are ordinary primary actions. The failed tile
 * itself wears [com.cogra.core.designsystem.v2.media.ThumbBadge.Failed];
 * tile and line always appear together, because retry does not fit in 48dp.
 *
 * [onRetry] is null where retrying is not a way out. A file the step
 * refused when it was offered — too big, or a format nothing here reads
 * — cannot be made smaller or readable by asking again, so
 * `ComposePickedErrors` draws only Remove it. [removeLabel] is `Remove them`
 * where the line counts more than one failure ([removeFailedLabel]).
 *
 * [onRemove] is null where the host's own way back stands elsewhere: the
 * profile edit's `Undo` in the picture's row (the master's `removable={false}`,
 * ProfileEdit.md:37). With neither, the fact is the whole line.
 */
@Composable
fun UploadErrorLine(
    onRemove: (() -> Unit)?,
    modifier: Modifier = Modifier,
    onRetry: (() -> Unit)? = null,
    message: String = "One picture didn't upload.",
    removeLabel: String = "Remove it",
    testTag: String? = null,
    /**
     * The line's data-node on a registered screen. Its message and its ways out
     * are spans of one line, so only the line wears it.
     */
    node: DataNode? = null,
) {
    val linkStyles = TextLinkStyles(
        style = SpanStyle(color = MaterialTheme.colorScheme.primary),
    )
    val text = buildAnnotatedString {
        withStyle(SpanStyle(color = MaterialTheme.colorScheme.error)) { append(message) }
        if (onRetry != null) {
            append(" ")
            withLink(LinkAnnotation.Clickable("retry", linkStyles) { onRetry() }) { append("Retry") }
        }
        if (onRemove != null) {
            if (onRetry == null) {
                append(" ")
            } else {
                withStyle(SpanStyle(color = MaterialTheme.colorScheme.onSurfaceVariant)) { append(" · ") }
            }
            withLink(LinkAnnotation.Clickable("remove", linkStyles) { onRemove() }) { append(removeLabel) }
        }
    }
    Text(
        text = text,
        style = MaterialTheme.typography.labelSmall,
        modifier = modifier
            .then(if (node == null && testTag != null) Modifier.testTag(testTag) else Modifier)
            .dataNode(node)
            // A refusal has to reach a reader who is not looking at it.
            .semantics { liveRegion = LiveRegionMode.Assertive },
    )
}

private val RingSize = 18.dp
private val RingStroke = 3.dp

@ThemePreviews
@Composable
private fun UploadNoticePreview() {
    Cogra2PreviewTheme {
        Column(
            modifier = Modifier.padding(Space.x4),
            verticalArrangement = Arrangement.spacedBy(Space.x4),
        ) {
            UploadStatusLine(done = 2, total = 4)
            UploadErrorLine(onRetry = {}, onRemove = {})
        }
    }
}
