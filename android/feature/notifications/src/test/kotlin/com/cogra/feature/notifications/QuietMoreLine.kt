// THE NEXT PAGE THAT DID NOT ARRIVE, AS EVERY LIST SAYS IT (the shared
// `MoreFault`): `Couldn't load more` with its inline `Retry`, body-medium in
// the secondary ink, never the failure colour.

package com.cogra.feature.notifications

import androidx.compose.material3.Typography
import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.test.SemanticsNodeInteractionsProvider
import androidx.compose.ui.test.assertTextEquals
import androidx.compose.ui.test.filterToOne
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.onChildren
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.text.TextLayoutResult
import com.google.common.truth.Truth.assertThat

/** The row at [tag] is the quiet line, read off its laid-out text under the unthemed test composition. */
internal fun SemanticsNodeInteractionsProvider.assertQuietMoreLine(tag: String) {
    val words = onNodeWithTag(tag, useUnmergedTree = true)
        .onChildren()
        .filterToOne(hasText("Couldn't load more"))
        .fetchSemanticsNode()
    val laid = mutableListOf<TextLayoutResult>()
    words.config[SemanticsActions.GetTextLayoutResult].action?.invoke(laid)
    val style = laid.single().layoutInput.style
    assertThat(style.color).isEqualTo(lightColorScheme().onSurfaceVariant)
    assertThat(style.fontSize).isEqualTo(Typography().bodyMedium.fontSize)
    onNodeWithTag("${tag.substringBefore(':')}.retry", useUnmergedTree = true).assertTextEquals("Retry")
}
