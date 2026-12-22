// WHICH LANGUAGE OF A LEGAL TEXT THE READER GETS: the one this client speaks
// when the version is published in it, else English. The server hands over
// every language and picks none (api-spec.md "Legal texts").

/** The language the web app is written in, as the root layout's `<html lang>`. */
export const CLIENT_LANGUAGE = "en";

const FALLBACK_LANGUAGE = "en";

const primary = (tag: string) => tag.toLowerCase().split("-")[0];

/** The text for a BCP 47 tag: the tag itself, else any text of its language. */
function inLanguage<T extends { language: string }>(texts: readonly T[], tag: string): T | undefined {
  return (
    texts.find((text) => text.language.toLowerCase() === tag.toLowerCase()) ??
    texts.find((text) => primary(text.language) === primary(tag))
  );
}

/** The text to show, or null when neither language is published. */
export function textForReader<T extends { language: string }>(
  texts: readonly T[],
  language: string = CLIENT_LANGUAGE,
): T | null {
  return inLanguage(texts, language) ?? inLanguage(texts, FALLBACK_LANGUAGE) ?? null;
}
