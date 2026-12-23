/* IMPRINT, the page behind the door `Imprint`: Settings' About row and the
   line of the legal doors a signed-out reader meets (jakob 2026-12-23).

   A THIRD PLAIN READING PAGE, beside `Terms` and `Privacy`: the back arrow and
   the title pinned, the text scrolling under them, no "?", no bottom bar. The
   door reads `Imprint` and the title reads `Impressum`; the German text
   stands first and the English after it, in the one text (jakob 2026-12-22).
   So there is no language line; the page is not versioned, is accepted by
   nobody and lists no contents. The shape is `LegalPageBody`'s
   (`bothLanguages`).

   THE WORDS ARE PLACEHOLDER and name nobody: no company, address, register
   number or person, real or invented. The page goes live only with the real,
   confirmed text.

   TWO CHIPS: `load`, whose `failed` reads `Can't reach the server — the
   Imprint can't load right now.` over an outlined `Retry` (the house line,
   blessed, jakob 2026-12-23, M8); and `from`, `Terms`' own: `settings`,
   `Back to settings` and no foot line, or `signed-out`, a plain `Back` and
   the line of three doors under the text.

   REGISTERED under the `imprint` prefix. */
export const NODE = "imprint";
export const FRAME = { width: 390, height: 1144 };
export const PROPS = { load: LEGAL_PROPS.load, ...LEGAL_FROM_CHIP };
export const VALS = `textShown: this.props.load === "loading" || this.props.load === "failed" ? "none" : "flex", loadingShown: this.props.load === "loading" ? "flex" : "none", readFaultShown: this.props.load === "failed" ? "flex" : "none", ${LEGAL_FROM_VALS}`;
export function Screen() {
  return <LegalPageBody title="Impressum" unreachable="Can't reach the server — the Imprint can't load right now." bothLanguages backLabel="{{pageBack}}" doors="imprint" />;
}
