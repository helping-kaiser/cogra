# Privacy · `spec:design:behavior-privacy`

ALWAYS Privacy is a plain reading page, privacy.header with its back arrow and the title Privacy Policy, and privacy.text under it (jakob 2026-12-04, q5)

ALWAYS privacy.text is placeholder until jakob's text replaces it before release, a drawing aid and not copy

ALWAYS the header and its back arrow stay pinned while privacy.text scrolls

ALWAYS Privacy carries no "?" and no bottom bar

ALWAYS the back arrow reads Back to settings GIVEN Privacy was opened from settings

ALWAYS the back arrow reads a plain Back GIVEN Privacy was opened from the join form's Privacy Policy door

WHEN press the header back arrow GIVEN Privacy was opened from settings -> settings returns

WHEN press the header back arrow GIVEN Privacy was opened from the join form's Privacy Policy door -> the join form returns with every field as the reader left it, filled, half-filled or empty

WHEN the text has not answered 200ms after the page opens -> privacy.loading reads Loading… where privacy.text will stand AND the header and its back arrow stand AND NEVER a spinner or a skeleton appears

WHEN the text's read reaches no server -> privacy.fault reads Can't reach the server — the Privacy Policy can't load right now. in the failure voice, over an outlined privacy.fault.retry AND the header and its back arrow stand (jakob 2026-12-22)

WHEN press privacy.fault.retry GIVEN the read now brings the text -> privacy.text stands in the fault's place

WHEN press privacy.fault.retry GIVEN the read still reaches no server -> privacy.fault stays in place

ALWAYS privacy.text.language is one quiet line at the top of privacy.text, reading Deutsch on the English text and English on the German one (jakob 2026-12-22)

WHEN press privacy.text.language -> the text stands in the other language in the same place, the same version AND privacy.header stays as it is (jakob 2026-12-22)

ALWAYS the version line is the text's own first paragraph, an ordinary privacy.text.paragraph with nothing drawn for it (jakob 2026-12-22)

ALWAYS a block quote of the text is privacy.text.quote, a block set apart by a quiet ground, in the text's own type and with no icon (jakob 2026-12-22)

ALWAYS the summary is the first privacy.text.quote, under the version line (jakob 2026-12-22)

ALWAYS the notice of the right to object is a privacy.text.quote like the summary, in its own section (jakob 2026-12-22)

ALWAYS privacy.text.contents is one row reading Contents, and Inhalt on the German text, under the summary, folded when the page opens (jakob 2026-12-22; 2026-12-23, M4)

ALWAYS privacy.text.contents stands in the place of the text's own list of contents, which is not drawn a second time

WHEN press privacy.text.contents.row GIVEN it is folded -> privacy.text.contents.list opens under it, one privacy.text.contents.list.jump for each section heading of the text, in the heading's own words (jakob 2026-12-22)

WHEN press privacy.text.contents.row GIVEN it is open -> it folds

WHEN press privacy.text.contents.list.jump -> the page moves to that section, its privacy.text.heading at the top of the text's place under the header (jakob 2026-12-22)

WHEN press a link inside the text that points at a section of the same page -> the page moves to that section, as from privacy.text.contents.list.jump (jakob 2026-12-22)

WHEN press a link in the text to an outside page -> that page opens outside the app AND the text stays where the reader left it

WHEN press a mail address in the text -> the reader's own mail opens, addressed to it

WHEN press a link in the text to the Terms -> Terms opens AND its back arrow returns to the text where the reader left it

ALWAYS a privacy.text.list has at most two levels, bulleted or numbered (jakob 2026-12-22)

ALWAYS a long heading, cell or address wraps inside the text's column, breaking a word only where it is longer than the line

ALWAYS privacy.text.table is stacked GIVEN the page stands on a phone, each row a block, its first cell a bold line and every other cell under its column's name (jakob 2026-12-22)

ALWAYS privacy.text.table is stacked at every width, on a wide screen as on a phone, and its columns never stand side by side (jakob 2026-12-23, M3)

ALWAYS privacy.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, under privacy.text, privacy.loading or privacy.fault, whichever stands, GIVEN the reader is signed out, whichever door opened the page (jakob 2026-12-22)

ALWAYS no privacy.legal stands GIVEN the reader is signed in

ALWAYS the back arrow reads a plain Back GIVEN Privacy was opened from the foot line of a signed-out screen (jakob 2026-12-22)

WHEN press the header back arrow GIVEN Privacy was opened from the foot line of a signed-out screen -> that screen returns as the reader left it (jakob 2026-12-22)

WHEN press privacy.legal.imprint or privacy.legal.terms -> the page it names opens, its back arrow a plain Back AND that arrow returns Privacy where the reader left it

WHEN press privacy.legal.privacy -> the page returns to its top AND NEVER a second copy of it opens

WHEN press privacy.text.contents.list.jump -> privacy.text.contents.list stays open AND the system's Back leaves the page as the header back arrow does AND NEVER it undoes the jump (jakob 2026-12-23, M5)

ALWAYS the back arrow reads a plain Back GIVEN Privacy was opened from another legal page, Terms or Imprint (jakob 2026-12-23, M6)

WHEN the server answers the text's read with an error, at the page's opening or at a press of privacy.fault.retry -> privacy.fault reads That didn't go through. Try again. in the failure voice, over an outlined privacy.fault.retry AND the header and its back arrow stand (jakob 2026-12-23, M7)

WHEN press the header back arrow, a plain Back, GIVEN Privacy was opened by its address with nothing behind it -> the app's root opens, the landing signed out and the feed signed in (jakob 2026-12-23, M9)

WHEN press privacy.legal.terms or a link in the text to the Terms GIVEN Privacy was reached from the join form, by its own door or by way of another legal page -> Terms opens on the version in force AND NEVER Accept stands on it (jakob 2026-12-23, answers 137, 11)

WHEN press privacy.fault.retry -> privacy.fault stands until the read is 200ms late AND privacy.loading, reading Loading…, then stands in its place until the answer AND NEVER a spinner appears (jakob 2026-12-23, answers 137, 8)
