/* PRIVACY — the page behind Settings' `Privacy` row and the join form's
   notice's `Privacy Policy` door (jakob 2026-12-03, question 31 (a): "draw
   the page now (a title, the text scrolling, Back) with placeholder
   paragraphs").

   A PLAIN READING PAGE: the back arrow and the title pinned, the text
   scrolling under them, nothing else. The title is the Settings row's word;
   the join form's door reads `Privacy Policy` (the difference is listed for
   jakob, round 83). The paragraphs are placeholder, a drawing aid replaced
   before release by jakob's text; the shape is `LegalPageBody`, shared with
   `Terms`.

   REGISTERED under the `privacy` prefix, as `About`'s page is `about`. */
export const NODE = "privacy";
export function Screen() {
  return <LegalPageBody title="Privacy" />;
}
