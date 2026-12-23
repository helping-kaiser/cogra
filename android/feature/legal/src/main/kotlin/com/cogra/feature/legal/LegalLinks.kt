// Where a link of a legal text leads (Terms.md:49-55, Privacy.md:49-55).

package com.cogra.feature.legal

import android.net.Uri
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.TextLinkStyles
import com.cogra.domain.legal.LegalDocumentKind

/** The schemes a link leaves the app by: the browser's and the mail app's. */
private val OUTSIDE = setOf("http", "https", "mailto")

/** The three pages' addresses on the web app, which is how a text names them. */
private val PAGES = mapOf(
    "/terms" to LegalDocumentKind.TERMS,
    "/privacy" to LegalDocumentKind.PRIVACY_POLICY,
    "/imprint" to LegalDocumentKind.IMPRINT,
)

/**
 * The links of the text of [page]. A place in the page is gone to, another
 * legal page opens in the app, and what else has an address leaves by it. The
 * rest (null) are plain words: a section the text does not have, another scheme.
 */
internal class LegalLinks(
    private val page: LegalDocumentKind,
    private val webOrigin: String,
    private val onOpen: (LegalDocumentKind) -> Unit,
) {
    /** [anchors]: the text's headings by their address. */
    fun of(
        target: String,
        styles: TextLinkStyles,
        anchors: Map<String, Int>,
        onJump: (Int) -> Unit,
    ): LinkAnnotation? {
        val path = pathOnTheWebApp(target)
        val document = if (target.startsWith('#')) page else PAGES[path?.substringBefore('#')?.trimEnd('/')]
        return when {
            document == page -> anchors[Uri.decode(target.substringAfter('#', ""))]?.let { anchor ->
                LinkAnnotation.Clickable(target, styles) { onJump(anchor) }
            }
            document != null -> LinkAnnotation.Clickable(target, styles) { onOpen(document) }
            path != null -> LinkAnnotation.Url(webOrigin + path, styles)
            target.substringBefore(':', "").lowercase() in OUTSIDE -> LinkAnnotation.Url(target, styles)
            else -> null
        }
    }

    /** [target]'s path where it lies on the web app itself, whether it names the origin or not. */
    private fun pathOnTheWebApp(target: String): String? = when {
        webOrigin.isEmpty() || target.startsWith("//") -> null
        target.startsWith('/') -> target
        else -> target.removePrefix(webOrigin).takeIf { it != target && it.startsWith('/') }
    }
}
