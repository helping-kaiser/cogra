/* TERMS — the page behind Settings' `Terms` row and the join form's accept
   sentence's `Terms` door (jakob 2026-12-03, question 31 (a): "draw the page
   now (a title, the text scrolling, Back) with placeholder paragraphs").

   A PLAIN READING PAGE: the back arrow and the title pinned, the text
   scrolling under them, nothing else. The paragraphs are placeholder, a
   drawing aid replaced before release by jakob's text; the shape is
   `LegalPageBody`, shared with `Privacy`.

   REGISTERED under the `terms` prefix, as `About`'s page is `about`. */
export const NODE = "terms";
export function Screen() {
  return <LegalPageBody title="Terms" />;
}
