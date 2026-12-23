// THE LANGUAGES A LEGAL TEXT IS READ IN: English and German, which the line at
// the text's top switches between (Terms.md, Privacy.md), and which the Imprint
// shows one under the other (Imprint.md). The server hands over
// every language and picks none (api-spec.md "Legal texts").

export type LegalLanguage = "en" | "de";

/** The language the web app is written in, as the root layout's `<html lang>`: the one a page opens in. */
export const CLIENT_LANGUAGE = "en" satisfies LegalLanguage;

const primary = (tag: string) => tag.toLowerCase().split("-")[0];

/** The text for a BCP 47 tag: the tag itself, else any text of its language. */
export function inLanguage<T extends { language: string }>(texts: readonly T[], tag: LegalLanguage): T | null {
  return (
    texts.find((text) => text.language.toLowerCase() === tag) ??
    texts.find((text) => primary(text.language) === tag) ??
    null
  );
}

/** A version's texts by the language the page shows them in. */
export type LegalTexts<T> = { readonly en: T; readonly de: T | null };

/** The texts a reader can be shown, or null where the one a page opens in is not published. */
export function legalTexts<T extends { language: string }>(texts: readonly T[]): LegalTexts<T> | null {
  const en = inLanguage(texts, CLIENT_LANGUAGE);
  return en === null ? null : { en, de: inLanguage(texts, "de") };
}
