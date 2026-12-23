// What a reader copies out of text that holds its names whole is what was
// written: no joiner, and no cut (SelectableNames.kt).

package com.cogra.core.designsystem

import com.google.common.truth.Truth.assertThat
import org.junit.Test

class SelectableNamesTest {

    private val handle = "@" + "w".repeat(30)

    /** [text] as [NameInText] draws it on a line of [width] characters. */
    private fun drawn(text: String, width: Int? = null): String =
        shapeNamesInText(text, nameUnits(text), width) { piece -> piece.count { it != WORD_JOINER } }.text

    @Test
    fun aWholeUnitLosesItsJoiners() {
        val text = "Ask $handle, about #coast-road."
        assertThat(drawn(text)).isNotEqualTo(text)
        assertThat(asWritten(drawn(text), listOf(text))).isEqualTo(text)
    }

    @Test
    fun aCutUnitIsWholeAgainWithItsPunctuation() {
        val text = "Ask $handle's friend"
        assertThat(drawn(text, width = 12)).contains(ELLIPSIS)
        assertThat(asWritten(drawn(text, width = 12), listOf(text))).isEqualTo(text)
    }

    @Test
    fun aPartOfAUnitIsThatPartAsWritten() {
        assertThat(asWritten(joined("@long").drop(2), listOf("@longwalker"))).isEqualTo("long")
    }

    @Test
    fun aCutTwoNamesCouldHaveGivenStaysCut() {
        val text = "${handle}a and ${handle}b"
        val copied = asWritten(drawn(text, width = 12), listOf(text))
        assertThat(copied).doesNotContain(handle)
        assertThat(copied).doesNotContain(WORD_JOINER.toString())
    }

    @Test
    fun anEllipsisThePersonWroteStays() {
        val text = "Well\u2026 ask @lo\u2026 or @longwalker"
        assertThat(asWritten(drawn(text), listOf(text))).isEqualTo(text)
    }
}
