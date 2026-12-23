// SELECTABLE TEXT WHOSE NAMES ARE HELD WHOLE (design/readme.md §4 and §13).
// [NameInText] draws a handle or a tag with a word joiner between its
// characters, and cuts one wider than its line; a `SelectionContainer` copies
// what is drawn. The clip that leaves here reads as the text was written.

package com.cogra.core.designsystem

import android.content.ClipData
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.ClipEntry
import androidx.compose.ui.platform.Clipboard
import androidx.compose.ui.platform.LocalClipboard

/** A handle or a tag as [NameInText] draws it cut: its kept start, joined up to the "…". */
private val CUT_UNIT = Regex("""[@#](?:$WORD_JOINER[A-Za-z0-9._-])+$WORD_JOINER$ELLIPSIS""")

/**
 * [copied], taken out of [written] as [NameInText] drew it, as it was written:
 * the joiners gone and a cut handle or tag whole again. A cut that two of the
 * names could have given stays cut, for a copy must never name somebody else.
 */
fun asWritten(copied: String, written: List<String>): String {
    val names = written.flatMap { text -> nameUnits(text).map { text.substring(it.start, it.nameEnd) } }.distinct()
    return CUT_UNIT
        .replace(copied) { cut ->
            val start = cut.value.withoutJoiners().removeSuffix(ELLIPSIS)
            names.singleOrNull { it.startsWith(start) } ?: cut.value
        }
        .withoutJoiners()
}

private fun String.withoutJoiners(): String = replace(WORD_JOINER.toString(), "")

/** The clipboard under [SelectableNames]: a text clip leaves [asWritten], anything else untouched. */
private class WrittenNamesClipboard(
    private val inner: Clipboard,
    private val written: List<String>,
) : Clipboard by inner {
    override suspend fun setClipEntry(clipEntry: ClipEntry?) = inner.setClipEntry(clipEntry?.let(::asWrittenEntry))

    private fun asWrittenEntry(entry: ClipEntry): ClipEntry {
        val clip = entry.clipData
        val drawn = clip.takeIf { it.itemCount == 1 }?.getItemAt(0)?.text ?: return entry
        val text = asWritten(drawn.toString(), written)
        if (text == drawn.toString()) return entry
        return ClipEntry(ClipData.newPlainText(clip.description.label, text))
    }
}

/**
 * A `SelectionContainer` over [NameInText]s: [written] is every text [content]
 * draws, as it was written, and what the reader copies reads so.
 */
@Composable
fun SelectableNames(written: List<String>, content: @Composable () -> Unit) {
    val outer = LocalClipboard.current
    val clipboard = remember(outer, written) { WrittenNamesClipboard(outer, written) }
    CompositionLocalProvider(LocalClipboard provides clipboard) {
        SelectionContainer { content() }
    }
}
