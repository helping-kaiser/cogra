// THE DOORS TO THE LEGAL PAGES, SIGNED OUT (`_shared.jsx` `LegalDoors`; jakob
// 2026-12-22): one quiet line, `Imprint`, `Privacy Policy`, `Terms`, on every
// signed-out screen. It ends a page that ends; a page whose list never ends
// carries it as the last line of its collapsing top (jakob 2026-12-23, D).

package com.cogra.core.designsystem.v2.atom

import androidx.annotation.StringRes
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.tooling.preview.Preview
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import com.cogra.core.designsystem.CollapsingTop
import com.cogra.core.designsystem.CollapsingTopBand
import com.cogra.core.designsystem.DataNode
import com.cogra.core.designsystem.R
import com.cogra.core.designsystem.dataNode
import com.cogra.core.designsystem.dataNodeSurface
import com.cogra.core.designsystem.v2.token.Cogra2PreviewTheme
import com.cogra.core.designsystem.v2.token.Space

/** The three pages, in the line's own order; [part] is a door's registered name. */
enum class LegalDoorPage(internal val part: String, @param:StringRes internal val words: Int) {
    IMPRINT("imprint", R.string.legal_door_imprint),
    PRIVACY("privacy", R.string.legal_door_privacy),
    TERMS("terms", R.string.legal_door_terms),
}

/** What the shell knows for every line: whether nobody is signed in, and the way to a page. */
@Immutable
data class LegalDoorsHost(
    /** False too while the session is still being read: the line stands once nobody is known to be signed in. */
    val signedOut: Boolean,
    val onOpen: (LegalDoorPage) -> Unit,
)

/** The shell provides it, so no screen threads the way to these pages. With none, no line is drawn. */
val LocalLegalDoors = compositionLocalOf<LegalDoorsHost?> { null }

/** Whether the line stands: [everyReader] on a screen only a signed-out reader meets, whatever the session. */
@Composable
fun legalDoorsStand(everyReader: Boolean = false): Boolean =
    LocalLegalDoors.current?.let { everyReader || it.signedOut } == true

/**
 * The line itself. [node] is null on a board that registers no name. On one of
 * the three pages, [here] is that page: its own door calls [onHere], which
 * returns the page to its top, and never opens a second copy. [held] refuses a
 * press, undimmed, with the screen's other ways out.
 */
@Composable
fun LegalDoors(
    node: DataNode?,
    modifier: Modifier = Modifier,
    everyReader: Boolean = false,
    held: Boolean = false,
    here: LegalDoorPage? = null,
    onHere: () -> Unit = {},
    alignment: Alignment.Horizontal = Alignment.CenterHorizontally,
) {
    if (!legalDoorsStand(everyReader)) return
    val host = LocalLegalDoors.current ?: return
    FlowRow(
        modifier = modifier.dataNode(node),
        horizontalArrangement = Arrangement.spacedBy(Space.x2, alignment),
    ) {
        LegalDoorPage.entries.forEach { page ->
            LegalDoor(page, node, current = page == here) {
                when {
                    held -> Unit
                    page == here -> onHere()
                    else -> host.onOpen(page)
                }
            }
        }
    }
}

@Composable
private fun LegalDoor(page: LegalDoorPage, node: DataNode?, current: Boolean, onClick: () -> Unit) {
    Box(
        contentAlignment = Alignment.Center,
        modifier = Modifier
            .clip(MaterialTheme.shapes.small)
            .clickable(role = Role.Button, onClick = onClick)
            .semantics { if (current) selected = true }
            .dataNode(node?.div(page.part))
            .defaultMinSize(minWidth = DoorTarget, minHeight = DoorTarget)
            .padding(horizontal = Space.x2),
    ) {
        Text(
            text = stringResource(page.words),
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
            textDecoration = TextDecoration.Underline,
        )
    }
}

private val DoorTarget = 48.dp

/**
 * The line as the end of a page: at the screen's bottom while the content is
 * shorter than the screen, after the last line where it is longer, scrolling
 * with it. The column it closes fills at least the screen, and has no spacing
 * of its own.
 */
@Composable
fun ColumnScope.LegalDoorsFoot(
    node: DataNode?,
    modifier: Modifier = Modifier,
    everyReader: Boolean = false,
    held: Boolean = false,
    here: LegalDoorPage? = null,
    onHere: () -> Unit = {},
    top: Dp = Space.x6,
) {
    Spacer(Modifier.weight(1f))
    LegalDoors(node, modifier.fillMaxWidth().padding(top = top), everyReader, held, here, onHere)
}

/** The line as the end of a lazy list, which is arranged by [legalDoorsArrangement] of the same [stand]. */
fun LazyListScope.legalDoorsFoot(node: DataNode?, stand: Boolean, modifier: Modifier = Modifier) {
    if (!stand) return
    item(key = "legalDoors") { LegalDoors(node, modifier.fillMaxWidth().padding(top = Space.x6)) }
}

/**
 * A lazy list that ends with the line where it [stand]s: the list's own
 * [spacing], and the last item at the bottom while there is room to spare.
 */
fun legalDoorsArrangement(stand: Boolean, spacing: Dp = 0.dp): Arrangement.Vertical =
    if (stand) LastAtTheBottom(spacing) else Arrangement.spacedBy(spacing)

/** Compose's own footer arrangement ("Lists and grids", "Custom arrangements"), with a spacing. */
private data class LastAtTheBottom(override val spacing: Dp) : Arrangement.Vertical {
    override fun Density.arrange(totalSize: Int, sizes: IntArray, outPositions: IntArray) {
        var y = 0
        sizes.forEachIndexed { index, size ->
            outPositions[index] = y
            y += size + spacing.roundToPx()
        }
        if (sizes.isEmpty()) return
        val last = sizes.lastIndex
        outPositions[last] = maxOf(outPositions[last], totalSize - sizes[last])
    }
}

/** The line as the last one of a collapsing top, leaving and returning with it. */
@Composable
fun LegalDoorsTop(top: CollapsingTop, node: DataNode) {
    CollapsingTopBand(top) {
        LegalDoors(
            node = node,
            modifier = Modifier
                .fillMaxWidth()
                .background(MaterialTheme.colorScheme.surface)
                .padding(horizontal = Space.x2),
            alignment = Alignment.Start,
        )
    }
}

/** A page with nothing on it but the line at its foot, while a mailed link's check is out. */
@Composable
fun LegalDoorsAlone(node: DataNode, modifier: Modifier = Modifier, everyReader: Boolean = false) {
    if (!legalDoorsStand(everyReader)) return
    Column(
        modifier
            .fillMaxSize()
            .dataNodeSurface()
            .verticalScroll(rememberScrollState())
            .padding(horizontal = Space.x6, vertical = Space.x8),
    ) {
        LegalDoorsFoot(node, everyReader = everyReader)
    }
}

@Preview(showBackground = true, widthDp = 390)
@Composable
private fun LegalDoorsLine() {
    Cogra2PreviewTheme {
        CompositionLocalProvider(LocalLegalDoors provides LegalDoorsHost(signedOut = true, onOpen = {})) {
            LegalDoors(DataNode("signIn.legal"), Modifier.fillMaxWidth())
        }
    }
}
