# Terms · `spec:design:behavior-terms`

ALWAYS Terms is a plain reading page, terms.header with its back arrow and the title CoGra Terms, and terms.text under it (jakob 2026-12-21, O-T5)

ALWAYS terms.text is placeholder until jakob's text replaces it before release, a drawing aid and not copy

ALWAYS the header and its back arrow stay pinned while terms.text scrolls

ALWAYS Terms carries no "?" and no bottom bar

ALWAYS the back arrow reads Back to settings GIVEN Terms was opened from settings

ALWAYS the back arrow reads a plain Back GIVEN Terms was opened from the join form's Terms door

WHEN press the header back arrow GIVEN Terms was opened from settings -> settings returns

WHEN press the header back arrow GIVEN Terms was opened from the join form's Terms door -> the join form returns with every field as the reader left it, filled, half-filled or empty

ALWAYS Accept stands at the end of terms.text, as TermsAccept draws it, GIVEN the reader is a member or an applicant who has not accepted the Terms version CoGra announced, whichever door but the join form's opened the page, and is gone once the version is accepted (jakob 2026-12-21, T2, G2; 2026-12-23, M1)

WHEN the text has not answered 200ms after the page opens -> terms.loading reads Loading… where terms.text will stand AND the header and its back arrow stand AND NEVER a spinner or a skeleton appears

WHEN the text's read reaches no server -> terms.fault reads Can't reach the server — the Terms can't load right now. in the failure voice, over an outlined terms.fault.retry AND the header and its back arrow stand (jakob 2026-12-22)

WHEN press terms.fault.retry GIVEN the read now brings the text -> terms.text stands in the fault's place

WHEN press terms.fault.retry GIVEN the read still reaches no server -> terms.fault stays in place

ALWAYS terms.text.language is one quiet line at the top of terms.text, reading Deutsch on the English text and English on the German one (jakob 2026-12-22)

WHEN press terms.text.language -> the text stands in the other language in the same place, the same version AND terms.header stays as it is (jakob 2026-12-22)

ALWAYS the version line is the text's own first paragraph, an ordinary terms.text.paragraph with nothing drawn for it (jakob 2026-12-22)

ALWAYS a block quote of the text is terms.text.quote, a block set apart by a quiet ground, in the text's own type and with no icon (jakob 2026-12-22)

ALWAYS the summary is the first terms.text.quote, under the version line (jakob 2026-12-22)

ALWAYS terms.text.contents is one row reading Contents, and Inhalt on the German text, under the summary, folded when the page opens (jakob 2026-12-22; 2026-12-23, M4)

ALWAYS terms.text.contents stands in the place of the text's own list of contents, which is not drawn a second time

WHEN press terms.text.contents.row GIVEN it is folded -> terms.text.contents.list opens under it, one terms.text.contents.list.jump for each section heading of the text, in the heading's own words (jakob 2026-12-22)

WHEN press terms.text.contents.row GIVEN it is open -> it folds

WHEN press terms.text.contents.list.jump -> the page moves to that section, its terms.text.heading at the top of the text's place under the header (jakob 2026-12-22)

WHEN press a link inside the text that points at a section of the same page -> the page moves to that section, as from terms.text.contents.list.jump (jakob 2026-12-22)

WHEN press a link in the text to an outside page -> that page opens outside the app AND the text stays where the reader left it

WHEN press a mail address in the text -> the reader's own mail opens, addressed to it

WHEN press a link in the text to the Privacy Policy -> Privacy opens AND its back arrow returns to the text where the reader left it

ALWAYS a terms.text.list has at most two levels, bulleted or numbered (jakob 2026-12-22)

ALWAYS a long heading, cell or address wraps inside the text's column, breaking a word only where it is longer than the line

ALWAYS terms.legal is one quiet line of three doors reading Imprint, Privacy Policy and Terms, under terms.text, terms.loading or terms.fault, whichever stands, GIVEN the reader is signed out, whichever door opened the page (jakob 2026-12-22)

ALWAYS no terms.legal stands GIVEN the reader is signed in

ALWAYS the back arrow reads a plain Back GIVEN Terms was opened from the foot line of a signed-out screen (jakob 2026-12-22)

WHEN press the header back arrow GIVEN Terms was opened from the foot line of a signed-out screen -> that screen returns as the reader left it (jakob 2026-12-22)

WHEN press terms.legal.imprint or terms.legal.privacy -> the page it names opens, its back arrow a plain Back AND that arrow returns Terms where the reader left it

WHEN press terms.legal.terms -> the page returns to its top AND NEVER a second copy of it opens

ALWAYS terms.text is the version in force, with no Accept at its end, GIVEN Terms was opened from the join form, also where another account is signed in behind the form (jakob 2026-12-23, M1)

WHEN press terms.text.contents.list.jump -> terms.text.contents.list stays open AND the system's Back leaves the page as the header back arrow does AND NEVER it undoes the jump (jakob 2026-12-23, M5)

ALWAYS the back arrow reads a plain Back GIVEN Terms was opened from another legal page, Privacy or Imprint (jakob 2026-12-23, M6)

WHEN the server answers the text's read with an error, at the page's opening or at a press of terms.fault.retry -> terms.fault reads That didn't go through. Try again. in the failure voice, over an outlined terms.fault.retry AND the header and its back arrow stand (jakob 2026-12-23, M7)

WHEN press the header back arrow, a plain Back, GIVEN Terms was opened by its address with nothing behind it -> the app's root opens, the landing signed out and the feed signed in (jakob 2026-12-23, M9)

ALWAYS terms.text is the version in force, with no Accept at its end, GIVEN Terms was reached from the join form by way of Privacy or Imprint, for the whole trip that began at the form, also where another account is signed in behind the form (jakob 2026-12-23, answers 137, 11)

WHEN press terms.fault.retry -> terms.fault stands until the read is 200ms late AND terms.loading, reading Loading…, then stands in its place until the answer AND NEVER a spinner appears (jakob 2026-12-23, answers 137, 8)
