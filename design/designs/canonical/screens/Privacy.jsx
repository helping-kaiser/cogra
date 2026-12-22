/* PRIVACY — the page behind Settings' `Privacy` row and the join form's
   notice's `Privacy Policy` door (jakob 2026-12-03, question 31 (a): "draw
   the page now (a title, the text scrolling, Back) with placeholder
   paragraphs").

   A PLAIN READING PAGE: the back arrow and the title pinned, the text
   scrolling under them. The title is the full name, `Privacy
   Policy` (jakob 2026-12-04, q5: "the full name is better here.. it is legal
   stuff after all"; kept 2026-12-21, point 43), as the join form's door
   reads it. The words are placeholder, a drawing aid replaced before release
   by jakob's text; the shape and every element of a text are
   `LegalPageBody`'s, shared with `Terms`. The specimen has twenty-two
   sections, the real text's count, and the two elements the Terms lack: a
   table, and a second set-apart block, the notice of the right to object.

   THREE CHIPS (jakob 2026-12-22), `Terms`' own: `load`, whose `failed` reads
   `Can't reach the server — the Privacy Policy can't load right now.` over an
   outlined `Retry`; `contents`; and `language`. The board is as tall as its
   text at rest.

   REGISTERED under the `privacy` prefix, as `About`'s page is `about`. */
export const NODE = "privacy";
export const FRAME = { width: 390, height: 4473 };
export const PROPS = LEGAL_PROPS;
export const VALS = LEGAL_VALS;
export function Screen() {
  return <LegalPageBody title="Privacy Policy" unreachable="Can't reach the server — the Privacy Policy can't load right now." sections={22} tables other="/terms" />;
}
