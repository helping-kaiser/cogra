// The Terms, the Privacy Policy and the Imprint, as the app reads them
// (api-spec.md "Legal texts"). The text is the server's: the app carries none of it, not even as a
// stand-in.

package com.cogra.domain.legal

import com.cogra.domain.Outcome

enum class LegalDocumentKind { TERMS, PRIVACY_POLICY, IMPRINT }

/** A document's text in one language: a BCP 47 tag, and the text as Markdown. */
data class LegalText(val language: String, val body: String)

/**
 * The Terms as one account meets them: the version waiting for its acceptance,
 * named by [toAccept], or the version in force with nothing to accept.
 */
data class AccountTerms(val texts: List<LegalText>, val toAccept: Int?)

interface LegalDocumentRepository {
    /**
     * The version in force, in every language it is published in; empty while
     * none applies. Read signed in or signed out: the join form opens both
     * documents before an account exists.
     */
    suspend fun inForce(kind: LegalDocumentKind): Outcome<List<LegalText>>

    /**
     * The Terms as the signed-in account meets them. One read, so the text and
     * the question of accepting it always agree.
     */
    suspend fun termsForAccount(): Outcome<AccountTerms>

    /**
     * The signed-in account accepts the Terms version [version], the one whose
     * text it was shown. `BAD_INPUT`: CoGra announced a newer one meanwhile.
     */
    suspend fun acceptTerms(version: Int): Outcome<Unit>
}

private const val FALLBACK_LANGUAGE = "en"
private const val GERMAN = "de"

/**
 * The text for a reader of [languageTag]: the tag itself, else any text of its
 * language, else English by the same two steps. Null when neither is published,
 * which is a failed read: the reader is never handed a language no rule gave.
 */
fun List<LegalText>.forReader(languageTag: String): LegalText? =
    inLanguage(languageTag) ?: inLanguage(FALLBACK_LANGUAGE)

/** The text a reader of [text] can swap it for: German for the English one, English for the German one. */
fun List<LegalText>.inTheOtherLanguage(text: LegalText): LegalText? = when (text.language.primary().lowercase()) {
    FALLBACK_LANGUAGE -> inLanguage(GERMAN)
    GERMAN -> inLanguage(FALLBACK_LANGUAGE)
    else -> null
}

/** The Imprint's one text for every reader: the German first, the English after it (Imprint.md:7). */
fun List<LegalText>.germanThenEnglish(): List<LegalText> =
    listOfNotNull(inLanguage(GERMAN), inLanguage(FALLBACK_LANGUAGE))

private fun List<LegalText>.inLanguage(tag: String): LegalText? =
    firstOrNull { it.language.equals(tag, ignoreCase = true) }
        ?: firstOrNull { it.language.primary().equals(tag.primary(), ignoreCase = true) }

private fun String.primary(): String = substringBefore('-')
