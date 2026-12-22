/* TERMS — the page behind Settings' `Terms` row and the join form's accept
   sentence's `Terms` door (jakob 2026-12-03, question 31 (a): "draw the page
   now (a title, the text scrolling, Back) with placeholder paragraphs").

   A PLAIN READING PAGE: the back arrow and the title pinned, the text
   scrolling under them. The words are placeholder, a drawing aid replaced
   before release by jakob's text; the shape and every element of a text are
   `LegalPageBody`'s, shared with `Privacy`. The specimen has sixteen sections,
   the real Terms' count, and no table: the Terms have none.

   THREE CHIPS (jakob 2026-12-22). `load`: the text `loaded`, its read past
   200ms (`loading`), and that read with no answer (`failed`), `Can't reach the
   server — the Terms can't load right now.` over an outlined `Retry`.
   `contents`: the `Contents` row `folded`, as the page opens, or `open`.
   `language`: the `english` text, or the `german` one in its place.

   THE `from` CHIP (jakob 2026-12-22): `settings`, the arrow `Back to
   settings` and no foot line; `signed-out`, opened from the foot line of a
   signed-out screen, a plain `Back` and the line of three doors under the
   text (`LegalDoors`).

   THE BOARD IS AS TALL AS ITS TEXT AT REST and the foot line under it, so every element is seen; with
   `Contents` open the text runs on past the foot, as any scrolling page does.

   THE TITLE IS THE LAUNCH DOCUMENTS' OWN, `CoGra Terms` (jakob 2026-12-21,
   O-T5 and point 43): the rows and doors that lead here keep `Terms`.

   REGISTERED under the `terms` prefix, as `About`'s page is `about`. */
export const NODE = "terms";
export const FRAME = { width: 390, height: 3237 };
export const PROPS = { ...LEGAL_PROPS, ...LEGAL_FROM_CHIP };
export const VALS = `${LEGAL_VALS}, ${LEGAL_FROM_VALS}`;
export function Screen() {
  return <LegalPageBody title="CoGra Terms" unreachable="Can't reach the server — the Terms can't load right now." sections={16} other="/privacy" backLabel="{{pageBack}}" doors="terms" />;
}
