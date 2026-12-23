package com.cogra.domain.legal

import com.google.common.truth.Truth.assertThat
import org.junit.Test

/** Which language of a legal text the reader gets. */
class LegalDocumentsTest {

    private fun published(vararg languages: String) = languages.map { LegalText(it, "the text in $it") }

    private fun language(texts: List<LegalText>, reader: String) = texts.forReader(reader)?.language

    @Test
    fun theReadersExactTagWins() {
        assertThat(language(published("en", "de", "de-AT"), "de-AT")).isEqualTo("de-AT")
    }

    @Test
    fun anotherTextOfTheSameLanguageComesNext() {
        assertThat(language(published("en", "de"), "de-AT")).isEqualTo("de")
        assertThat(language(published("en", "de-AT"), "de")).isEqualTo("de-AT")
    }

    @Test
    fun englishStandsInForALanguageNotPublished() {
        assertThat(language(published("de", "en"), "fr-FR")).isEqualTo("en")
        assertThat(language(published("de", "en-GB"), "fr")).isEqualTo("en-GB")
    }

    @Test
    fun aTagIsReadWithoutRegardToItsCase() {
        assertThat(language(published("en", "DE-at"), "de-AT")).isEqualTo("DE-at")
    }

    @Test
    fun aLanguageThatOnlyBeginsAlikeIsAnotherLanguage() {
        assertThat(language(published("den", "en"), "de")).isEqualTo("en")
    }

    @Test
    fun neitherTheReadersLanguageNorEnglishIsNoText() {
        assertThat(published("de").forReader("fr")).isNull()
        assertThat(emptyList<LegalText>().forReader("en")).isNull()
    }

    @Test
    fun theTwoTogetherAreTheGermanThenTheEnglish() {
        fun together(texts: List<LegalText>) = texts.germanThenEnglish().map { it.language }
        assertThat(together(published("en", "fr", "de"))).containsExactly("de", "en").inOrder()
        assertThat(together(published("en-GB", "de-AT"))).containsExactly("de-AT", "en-GB").inOrder()
        assertThat(together(published("en"))).containsExactly("en")
        assertThat(together(emptyList())).isEmpty()
    }

    @Test
    fun germanAndEnglishAreEachOthersOtherLanguage() {
        fun other(texts: List<LegalText>, shown: String) = texts.inTheOtherLanguage(LegalText(shown, "shown"))?.language
        assertThat(other(published("en", "de"), "en")).isEqualTo("de")
        assertThat(other(published("en-GB", "de"), "de-AT")).isEqualTo("en-GB")
        assertThat(other(published("en"), "en")).isNull()
        assertThat(other(published("en", "fr"), "en")).isNull()
        assertThat(other(published("fr", "en", "de"), "fr")).isNull()
    }
}
