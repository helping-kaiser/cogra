// THE SHEETS THE STREAM'S MENU RAISES (ReelMenu.md:31-37, :57): what cites the
// post, the opinions held on it, its terms, the report's confirm and the
// think-twice dialog — each the very sheet the post's page raises, standing
// over the stream with the clip stopped beneath it, and each leaving the
// stream as it was when it closes (:79).

package com.cogra.feature.content

import androidx.compose.material3.SnackbarHostState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.NodeSnackbarVisuals
import com.cogra.core.designsystem.v2.media.CoverKind
import com.cogra.core.designsystem.v2.media.CoversSurface
import com.cogra.domain.LicenseChoice
import com.cogra.domain.PostView
import com.cogra.domain.removal.RemovalKind
import kotlinx.coroutines.launch

/** Which of the menu's sheets stands over the stream now, and the menu rows' doors into them. */
@Stable
internal class StreamMenuState {
    var reading by mutableStateOf<Pair<Reading, String>?>(null)
    var license by mutableStateOf<LicenseChoice?>(null)
    var reportFor by mutableStateOf<String?>(null)
    var removeFor by mutableStateOf<PostView?>(null)

    val sheets = StreamSheets(
        onReading = { reading, postId -> this.reading = reading to postId },
        onLicense = { license = it },
        onReport = { reportFor = it },
        onRemove = { removeFor = it },
    )
}

@Composable
internal fun rememberStreamMenuSheets(): StreamMenuState = remember { StreamMenuState() }

/**
 * The menu's sheets over the stream. A reading's rows leave for their pages
 * named back to the stream ([StreamActs.onOpenCitingPost], [StreamActs.onOpenPerson]);
 * the report's aftermath and a removal's say themselves on `reel.snackbar`.
 */
@Composable
internal fun StreamMenuSheets(
    menu: StreamMenuState,
    clips: List<PostView>,
    acts: StreamActs,
    snackbar: SnackbarHostState,
) {
    val reading = menu.reading
    ReadingSheet(
        reading = reading?.first,
        nodeId = reading?.second,
        host = postReadings(acts.onOpenCitingPost, acts.onOpenPerson, "reel", registered = true),
    ) { menu.reading = null }
    // THE POST'S TERMS, over the stream (ReelMenu.md:35).
    CoversSurface(open = menu.license != null, kind = CoverKind.Suspend)
    menu.license?.let { license ->
        LicenseSheet(license = license, onDismiss = { menu.license = null }, node = POST_DETAIL / "licenseSheet")
    }
    // THE REPORT'S CONFIRM over the stream, `Report this post?`, nothing sent
    // yet (ReelMenu.md:37); a guest meets the gate instead (:75).
    val scope = rememberCoroutineScope()
    val notify: (String) -> Unit = { text ->
        scope.launch { snackbar.showSnackbar(NodeSnackbarVisuals(text, REEL_SNACKBAR)) }
    }
    CoversSurface(open = menu.reportFor != null, kind = CoverKind.Suspend)
    val report = reportDoor(acts.onRequireAccount, "reel_report_sheet", POST_DETAIL / "reportSheet")
    menu.reportFor?.let { id -> report(ReportAsk(id, ReportKind.Post), { menu.reportFor = null }, notify) }
    // THE THINK-TWICE DIALOG over the stream (ReelMenu.md:57); taken, the clip
    // gives way to its mark in place (:69, :71).
    val removing = menu.removeFor?.takeIf { post -> clips.any { it.id == post.id } }
    CoversSurface(open = removing != null, kind = CoverKind.Suspend)
    removing?.let { post ->
        RemoveConfirm(
            kind = RemovalKind.Post,
            nodeId = post.id,
            record = post.genesisRecordId,
            onClose = { menu.removeFor = null },
            testTag = "reel_remove_confirm",
            answerKeyed = true,
        )
    }
}

/** `reel.snackbar` (nodes.json). */
internal val REEL_SNACKBAR = DataNode("reel") / "snackbar"
